import { CONFIG } from '../core/Config.ts';
import type { EventBus } from '../core/EventBus.ts';
import type { GameState, SlotWinKind, StockColor } from '../core/GameState.ts';
import { SLOT_SYMBOLS, type SlotSymbol, type SlotUnitRefs } from '../render/AssetRegistry.ts';

type ReachType = 'none' | 'normal' | 'long' | 'sp_blackout';

interface SpinOutcome {
  readonly symbols: [SlotSymbol, SlotSymbol, SlotSymbol];
  readonly isWin: boolean;
  readonly winKind: SlotWinKind | null;
  readonly payout: number;
  readonly reachType: ReachType;
  readonly nextFever: boolean;
}

interface StockEntry {
  readonly outcome: SpinOutcome;
  readonly color: StockColor;
}

type SlotInternalState =
  | 'IDLE'
  | 'SPINNING_LR'
  | 'REACH_WAIT'
  | 'BLACKOUT'
  | 'RESULT_HOLD';

const EVEN_SYMBOLS: readonly SlotSymbol[] = ['2', '4', '6'];
const ODD_SYMBOLS: readonly SlotSymbol[] = ['1', '3', '5'];

/**
 * スロット保留ストック、確率抽選、3Dドラムリール回転・リーチ・ブラックアウト制御を担うクラス
 */
export class SlotSystem {
  private readonly eventBus: EventBus;
  private readonly gameState: GameState;
  private readonly unitRefs: SlotUnitRefs;

  private readonly stockQueue: StockEntry[] = [];
  private state: SlotInternalState = 'IDLE';
  private stateTimer = 0;
  private currentOutcome: SpinOutcome | null = null;

  private leftStopped = false;
  private rightStopped = false;
  private centerStopped = false;
  private tickAccumulator = 0;
  private onReelTickCallback: (() => void) | null = null;

  private readonly reelSpinning: [boolean, boolean, boolean] = [false, false, false];
  private readonly reelAngles: [number, number, number] = [0, 0, 0];

  constructor(eventBus: EventBus, gameState: GameState, unitRefs: SlotUnitRefs) {
    this.eventBus = eventBus;
    this.gameState = gameState;
    this.unitRefs = unitRefs;

    // 初期表示は 7 - 7 - 7 ではなく落ち着いた 1 - 2 - 3 にセット
    this.snapReelToSymbol(0, '1');
    this.snapReelToSymbol(1, '2');
    this.snapReelToSymbol(2, '3');
  }

  /**
   * 回転中のクリック音用コールバックを設定する
   */
  public setReelTickHandler(handler: () => void): void {
    this.onReelTickCallback = handler;
  }

  /**
   * チャッカー通過時に保留ストックを追加する（最大8個、満タン時はボーナス）
   */
  public handleChuckerPass(): void {
    if (this.stockQueue.length >= CONFIG.SLOT.MAX_STOCK) {
      this.gameState.recordWin(CONFIG.SLOT.STOCK_FULL_BONUS);
      this.eventBus.emit('chucker:hit', {
        stockCount: this.stockQueue.length,
        overflowBonus: CONFIG.SLOT.STOCK_FULL_BONUS,
      });
      return;
    }

    const outcome = this.rollOutcome(this.gameState.feverMode);
    const color = this.pickStockColor(outcome);
    this.stockQueue.push({ outcome, color });
    this.syncStockState();

    this.eventBus.emit('chucker:hit', {
      stockCount: this.stockQueue.length,
      overflowBonus: 0,
    });
  }

  /**
   * デバッグ用：強制演出テストを起動する
   */
  public forceDebugSpin(mode: 'blackout_fever' | 'normal_win'): void {
    const outcome: SpinOutcome =
      mode === 'blackout_fever'
        ? {
            symbols: ['3', '3', '3'],
            isWin: true,
            winKind: 'odd',
            payout: CONFIG.SLOT.PAYOUT_ODD,
            reachType: 'sp_blackout',
            nextFever: true,
          }
        : {
            symbols: ['2', '2', '2'],
            isWin: true,
            winKind: 'even',
            payout: CONFIG.SLOT.PAYOUT_EVEN,
            reachType: 'normal',
            nextFever: false,
          };

    this.startSpinWithOutcome(outcome);
  }

  /**
   * 毎フレーム更新：保留消費・リール回転・停止・リーチ・ブラックアウト進行
   */
  public update(dtSeconds: number): void {
    if (this.state === 'IDLE') {
      const next = this.stockQueue.shift();
      if (next) {
        this.syncStockState();
        this.startSpinWithOutcome(next.outcome);
      }
      return;
    }

    this.stateTimer += dtSeconds;

    // 回転中のドラムを上から下へ回す
    const anySpinning =
      this.reelSpinning[0] || this.reelSpinning[1] || this.reelSpinning[2];
    if (anySpinning) {
      const baseSpeed = this.state === 'REACH_WAIT' ? 9.5 : 16.5;
      for (let i = 0; i < 3; i++) {
        if (!this.reelSpinning[i]) continue;
        const speed = i === 1 && this.state === 'REACH_WAIT' ? baseSpeed * 0.72 : baseSpeed;
        this.reelAngles[i] = (this.reelAngles[i] + speed * dtSeconds) % (Math.PI * 2);
        this.unitRefs.reels[i].rotation.x = this.reelAngles[i];
      }

      if (this.state !== 'BLACKOUT') {
        this.tickAccumulator += dtSeconds;
        if (this.tickAccumulator >= 0.11) {
          this.tickAccumulator = 0;
          this.onReelTickCallback?.();
        }
      }
    }

    const outcome = this.currentOutcome;
    if (!outcome) return;

    if (this.state === 'SPINNING_LR') {
      if (!this.leftStopped && this.stateTimer >= 0.50) {
        this.leftStopped = true;
        this.stopReel(0, outcome.symbols[0]);
      }
      if (!this.rightStopped && this.stateTimer >= 0.98) {
        this.rightStopped = true;
        this.stopReel(2, outcome.symbols[2]);

        if (outcome.symbols[0] === outcome.symbols[2]) {
          // リーチ成立
          this.state = 'REACH_WAIT';
          this.stateTimer = 0;
          this.gameState.setPhase('REACH');
          const reachKind = outcome.reachType === 'none' ? 'normal' : outcome.reachType;
          this.eventBus.emit('slot:reach', {
            reachType: reachKind,
            target: outcome.symbols[0],
          });
        }
      }

      // リーチ不成立時の通常ハズレ停止
      if (
        this.leftStopped &&
        this.rightStopped &&
        outcome.symbols[0] !== outcome.symbols[2] &&
        !this.centerStopped &&
        this.stateTimer >= 1.38
      ) {
        this.centerStopped = true;
        this.stopReel(1, outcome.symbols[1]);
        this.finishResult(outcome);
      }
      return;
    }

    if (this.state === 'REACH_WAIT') {
      if (outcome.reachType === 'sp_blackout') {
        if (this.stateTimer >= 0.65) {
          this.state = 'BLACKOUT';
          this.stateTimer = 0;
          this.gameState.setPhase('BLACKOUT');
          this.eventBus.emit('slot:blackout', { durationSec: CONFIG.GAME.BLACKOUT_DURATION_SEC });
        }
        return;
      }

      const waitDuration = outcome.reachType === 'long' ? 2.0 : 1.15;
      if (this.stateTimer >= waitDuration) {
        this.centerStopped = true;
        this.stopReel(1, outcome.symbols[1]);
        this.finishResult(outcome);
      }
      return;
    }

    if (this.state === 'BLACKOUT') {
      if (this.stateTimer >= CONFIG.GAME.BLACKOUT_DURATION_SEC) {
        this.centerStopped = true;
        this.stopReel(1, outcome.symbols[1]);
        this.finishResult(outcome);
      }
      return;
    }

    if (this.state === 'RESULT_HOLD') {
      const holdDuration = outcome.isWin ? 1.35 : 0.45;
      if (this.stateTimer >= holdDuration) {
        this.state = 'IDLE';
        this.stateTimer = 0;
        this.currentOutcome = null;
        this.gameState.setPhase('PLAYING');
      }
    }
  }

  /**
   * 抽選結果を決定して回転を開始する
   */
  private startSpinWithOutcome(outcome: SpinOutcome): void {
    this.currentOutcome = outcome;
    this.state = 'SPINNING_LR';
    this.stateTimer = 0;
    this.tickAccumulator = 0;
    this.leftStopped = false;
    this.rightStopped = false;
    this.centerStopped = false;
    this.reelSpinning[0] = true;
    this.reelSpinning[1] = true;
    this.reelSpinning[2] = true;

    this.gameState.setPhase('SLOT_SPIN');
    this.eventBus.emit('slot:spinStart', { symbols: outcome.symbols });
  }

  /**
   * 全リール停止後の勝敗確定処理を行う
   */
  private finishResult(outcome: SpinOutcome): void {
    this.state = 'RESULT_HOLD';
    this.stateTimer = 0;

    if (outcome.isWin && outcome.winKind) {
      const wasFever = this.gameState.feverMode;
      this.gameState.setFeverMode(outcome.nextFever);
      this.gameState.setPhase('WIN_PAYOUT');
      this.eventBus.emit('slot:win', {
        kind: outcome.winKind,
        symbols: outcome.symbols,
        payout: outcome.payout,
        feverChangedTo: outcome.nextFever,
        wasFever,
      });
    } else {
      this.eventBus.emit('slot:lose', undefined);
    }
  }

  /**
   * 指定リールを目標絵柄へ停止しイベントを通知する
   */
  private stopReel(index: 0 | 1 | 2, symbol: SlotSymbol): void {
    this.reelSpinning[index] = false;
    this.snapReelToSymbol(index, symbol);
    this.eventBus.emit('slot:reelStop', { reelIndex: index, symbol });
  }

  /**
   * リール円柱の回転角を該当絵柄の正面位置へ合わせる
   */
  private snapReelToSymbol(index: 0 | 1 | 2, symbol: SlotSymbol): void {
    const symIdx = SLOT_SYMBOLS.indexOf(symbol);
    const angle = ((symIdx + 0.5) / SLOT_SYMBOLS.length) * Math.PI * 2;
    this.reelAngles[index] = angle;
    this.unitRefs.reels[index].rotation.x = angle;
  }

  /**
   * 保留ストック配列を GameState へ同期する
   */
  private syncStockState(): void {
    this.gameState.setSlotStock(this.stockQueue.map((item) => item.color));
  }

  /**
   * 通常時／確変時に応じたスロット抽選を実行する
   */
  private rollOutcome(isFever: boolean): SpinOutcome {
    const winRate = isFever ? CONFIG.SLOT.WIN_RATE_FEVER : CONFIG.SLOT.WIN_RATE_NORMAL;
    const hit = Math.random() < winRate;

    if (hit) {
      let winKind: SlotWinKind;
      let symbol: SlotSymbol;
      let payout: number;
      let nextFever = isFever;

      if (isFever) {
        const r = Math.random();
        if (r < 0.58) {
          winKind = 'odd';
          symbol = ODD_SYMBOLS[Math.floor(Math.random() * ODD_SYMBOLS.length)];
          payout = CONFIG.SLOT.PAYOUT_ODD;
          nextFever = true;
        } else if (r < 0.68) {
          winKind = 'seven';
          symbol = '7';
          payout = CONFIG.SLOT.PAYOUT_SEVEN;
          nextFever = true;
        } else if (r < 0.72) {
          winKind = 'ball';
          symbol = 'BALL';
          payout = CONFIG.SLOT.PAYOUT_BALL;
          nextFever = true;
        } else {
          winKind = 'even';
          symbol = EVEN_SYMBOLS[Math.floor(Math.random() * EVEN_SYMBOLS.length)];
          payout = CONFIG.SLOT.PAYOUT_EVEN;
          nextFever = false;
        }
      } else {
        const r = Math.random();
        if (r < 0.55) {
          winKind = 'even';
          symbol = EVEN_SYMBOLS[Math.floor(Math.random() * EVEN_SYMBOLS.length)];
          payout = CONFIG.SLOT.PAYOUT_EVEN;
          nextFever = false;
        } else if (r < 0.85) {
          winKind = 'odd';
          symbol = ODD_SYMBOLS[Math.floor(Math.random() * ODD_SYMBOLS.length)];
          payout = CONFIG.SLOT.PAYOUT_ODD;
          nextFever = true;
        } else if (r < 0.97) {
          winKind = 'ball';
          symbol = 'BALL';
          payout = CONFIG.SLOT.PAYOUT_BALL;
          nextFever = false;
        } else {
          winKind = 'seven';
          symbol = '7';
          payout = CONFIG.SLOT.PAYOUT_SEVEN;
          nextFever = true;
        }
      }

      let reachType: ReachType = 'normal';
      const reachRoll = Math.random();
      if (winKind === 'seven' || (winKind === 'odd' && reachRoll < 0.5)) {
        reachType = 'sp_blackout';
      } else if (reachRoll < 0.55) {
        reachType = 'long';
      }

      return {
        symbols: [symbol, symbol, symbol],
        isWin: true,
        winKind,
        payout,
        reachType,
        nextFever,
      };
    }

    // ハズレ時のリーチ有無（約22%でリーチハズレ）
    if (Math.random() < 0.22) {
      const target = SLOT_SYMBOLS[Math.floor(Math.random() * SLOT_SYMBOLS.length)];
      let center = target;
      while (center === target) {
        center = SLOT_SYMBOLS[Math.floor(Math.random() * SLOT_SYMBOLS.length)];
      }
      return {
        symbols: [target, center, target],
        isWin: false,
        winKind: null,
        payout: 0,
        reachType: Math.random() < 0.35 ? 'long' : 'normal',
        nextFever: isFever,
      };
    }

    // 通常バラケ目ハズレ
    const s0 = SLOT_SYMBOLS[Math.floor(Math.random() * SLOT_SYMBOLS.length)];
    let s2 = s0;
    while (s2 === s0) {
      s2 = SLOT_SYMBOLS[Math.floor(Math.random() * SLOT_SYMBOLS.length)];
    }
    const s1 = SLOT_SYMBOLS[Math.floor(Math.random() * SLOT_SYMBOLS.length)];
    return {
      symbols: [s0, s1, s2],
      isWin: false,
      winKind: null,
      payout: 0,
      reachType: 'none',
      nextFever: isFever,
    };
  }

  /**
   * 抽選結果に応じた保留ランプの先読み期待度色を決定する
   */
  private pickStockColor(outcome: SpinOutcome): StockColor {
    if (outcome.isWin) {
      if (outcome.winKind === 'seven' || outcome.reachType === 'sp_blackout') {
        return Math.random() < 0.75 ? 'rainbow' : 'red';
      }
      if (outcome.winKind === 'odd' || outcome.winKind === 'ball') {
        return Math.random() < 0.65 ? 'red' : 'green';
      }
      return Math.random() < 0.55 ? 'green' : 'red';
    }
    if (outcome.reachType !== 'none') {
      return Math.random() < 0.25 ? 'red' : 'green';
    }
    return Math.random() < 0.15 ? 'green' : 'blue';
  }
}
