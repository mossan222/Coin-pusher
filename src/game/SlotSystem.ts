import { CONFIG, type BetMultiplier } from '../core/Config.ts';
import type { EventBus } from '../core/EventBus.ts';
import type { GameState, SlotWinKind, StockColor } from '../core/GameState.ts';
import { SLOT_SYMBOLS, type SlotSymbol, type SlotUnitRefs } from '../render/AssetRegistry.ts';

type ReachType = 'none' | 'normal' | 'long' | 'sp_blackout';
type StockLevel = 1 | 2 | 3 | 4;

interface SpinOutcome {
  readonly symbols: [SlotSymbol, SlotSymbol, SlotSymbol];
  readonly isWin: boolean;
  readonly winKind: SlotWinKind | null;
  readonly payout: number;
  readonly reachType: ReachType;
  readonly nextFever: boolean;
  readonly betValue: BetMultiplier;
}

interface StockEntry {
  outcome: SpinOutcome;
  color: StockColor;
  level: StockLevel;
  betValue: BetMultiplier;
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
  private debugReachHighNext = false;
  private blueBallBuffTimerSec = 0;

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
   * チャッカー通過時に保留ストックを追加する（最大8個、満タン時は既存保留を昇格）
   */
  public handleChuckerPass(medalBetValue: BetMultiplier = 1): StockColor | null {
    if (this.stockQueue.length >= CONFIG.SLOT.MAX_STOCK) {
      const upgradeIdx = this.stockQueue.findIndex(
        (item) => item.color === 'blue' || item.color === 'green' || item.color === 'red'
      );

      if (upgradeIdx >= 0) {
        const entry = this.stockQueue[upgradeIdx];
        const fromColor = entry.color;
        const nextLevel: StockLevel =
          fromColor === 'blue' ? 2 : fromColor === 'green' ? 3 : 4;
        const toColor: StockColor =
          nextLevel === 2 ? 'green' : nextLevel === 3 ? 'red' : 'gold';
        const mergedBet = Math.max(entry.betValue, medalBetValue) as BetMultiplier;

        entry.level = nextLevel;
        entry.color = toColor;
        entry.betValue = mergedBet;
        entry.outcome = this.upgradeOutcome(
          entry.outcome,
          this.gameState.feverMode,
          mergedBet,
          nextLevel
        );

        this.syncStockState();
        this.eventBus.emit('slot:stockUpgraded', {
          index: upgradeIdx,
          from: fromColor,
          to: toColor,
        });
        this.eventBus.emit('chucker:hit', {
          stockCount: this.stockQueue.length,
          overflowBonus: 0,
          upgradedTo: toColor,
        });
        return toColor;
      }

      // 全8個が gold / rainbow の場合のみ満タンボーナスを付与
      const overflowBonus = CONFIG.SLOT.STOCK_FULL_BONUS_V2 * medalBetValue;
      this.gameState.recordWin(overflowBonus);
      this.eventBus.emit('chucker:hit', {
        stockCount: this.stockQueue.length,
        overflowBonus,
        upgradedTo: null,
      });
      return null;
    }

    const outcome = this.rollOutcome(this.gameState.feverMode, medalBetValue, 1);
    const color = this.pickStockColor(outcome, 1);
    this.stockQueue.push({
      outcome,
      color,
      level: 1,
      betValue: medalBetValue,
    });
    this.syncStockState();

    this.eventBus.emit('chucker:hit', {
      stockCount: this.stockQueue.length,
      overflowBonus: 0,
      upgradedTo: null,
    });
    return null;
  }

  /**
   * デバッグ用：保留を8個まで埋めて1段階昇格テストを実行する
   */
  public forceDebugStockUpgrade(): StockColor | null {
    const bet = this.gameState.betMultiplier;
    while (this.stockQueue.length < CONFIG.SLOT.MAX_STOCK) {
      const outcome = this.rollOutcome(this.gameState.feverMode, bet, 1);
      this.stockQueue.push({
        outcome,
        color: 'blue',
        level: 1,
        betValue: bet,
      });
    }
    this.syncStockState();
    return this.handleChuckerPass(bet);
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
            payout: CONFIG.SLOT.PAYOUT_ODD * this.gameState.betMultiplier,
            reachType: 'sp_blackout',
            nextFever: true,
            betValue: this.gameState.betMultiplier,
          }
        : {
            symbols: ['2', '2', '2'],
            isWin: true,
            winKind: 'even',
            payout: CONFIG.SLOT.PAYOUT_EVEN * this.gameState.betMultiplier,
            reachType: 'normal',
            nextFever: false,
            betValue: this.gameState.betMultiplier,
          };

    this.startSpinWithOutcome(outcome);
  }

  /**
   * デバッグ用：リーチ注目カメラ強制テスト（通常リーチ ⇔ ロング強リーチを交互起動）
   */
  public forceDebugReachTest(): 'normal' | 'long' {
    const useLong = this.debugReachHighNext;
    this.debugReachHighNext = !this.debugReachHighNext;

    const outcome: SpinOutcome = useLong
      ? {
          symbols: ['7', '1', '7'],
          isWin: false,
          winKind: null,
          payout: 0,
          reachType: 'long',
          nextFever: this.gameState.feverMode,
          betValue: this.gameState.betMultiplier,
        }
      : {
          symbols: ['2', '5', '2'],
          isWin: false,
          winKind: null,
          payout: 0,
          reachType: 'normal',
          nextFever: this.gameState.feverMode,
          betValue: this.gameState.betMultiplier,
        };

    this.startSpinWithOutcome(outcome);
    return useLong ? 'long' : 'normal';
  }

  /**
   * スロット側ブラックアウト中の経過秒数を返す（非ブラックアウト時は null）
   */
  public getBlackoutElapsedSec(): number | null {
    return this.state === 'BLACKOUT' ? this.stateTimer : null;
  }

  /**
   * 青ボール効果：強制 red 保留の割り込み追加＋15秒間確変・当選率ブーストを発動する
   */
  public activateBlueBallBoost(durationSec: number = CONFIG.BALL.BLUE_BUFF_SEC): void {
    const bet = this.gameState.betMultiplier;
    const outcome = this.rollOutcome(this.gameState.feverMode, bet, 3);
    this.stockQueue.unshift({
      outcome,
      color: 'red',
      level: 3,
      betValue: bet,
    });
    if (this.stockQueue.length > CONFIG.SLOT.MAX_STOCK) {
      this.stockQueue.length = CONFIG.SLOT.MAX_STOCK;
    }
    this.blueBallBuffTimerSec = Math.max(this.blueBallBuffTimerSec, durationSec);
    this.syncStockState();
  }

  /**
   * 青ボールブーストの残り秒数を返す
   */
  public getBlueBuffRemainingSec(): number {
    return this.blueBallBuffTimerSec;
  }

  /**
   * 青ボールブーストをリセットする
   */
  public resetBlueBuff(): void {
    this.blueBallBuffTimerSec = 0;
  }

  /**
   * スロット回転中または保留が存在するか返す
   */
  public isBusy(): boolean {
    return this.state !== 'IDLE' || this.stockQueue.length > 0;
  }

  /**
   * モード切替時に保留・リール状態・バフを完全初期化する
   */
  public resetAll(): void {
    this.stockQueue.length = 0;
    this.state = 'IDLE';
    this.stateTimer = 0;
    this.currentOutcome = null;
    this.leftStopped = false;
    this.rightStopped = false;
    this.centerStopped = false;
    this.tickAccumulator = 0;
    this.blueBallBuffTimerSec = 0;
    this.reelSpinning[0] = false;
    this.reelSpinning[1] = false;
    this.reelSpinning[2] = false;
    this.snapReelToSymbol(0, '1');
    this.snapReelToSymbol(1, '2');
    this.snapReelToSymbol(2, '3');
    this.syncStockState();
  }

  /**
   * 毎フレーム更新：保留消費・リール回転・停止・リーチ・ブラックアウト進行
   */
  public update(dtSeconds: number): void {
    if (this.blueBallBuffTimerSec > 0) {
      this.blueBallBuffTimerSec = Math.max(0, this.blueBallBuffTimerSec - dtSeconds);
    }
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
            isFever: this.gameState.feverMode,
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
   * 既存保留の昇格時、当選済み保留をハズレへ降格させずに上位化する
   */
  private upgradeOutcome(
    current: SpinOutcome,
    isFever: boolean,
    betValue: BetMultiplier,
    nextLevel: StockLevel
  ): SpinOutcome {
    if (!current.isWin || !current.winKind) {
      return this.rollOutcome(isFever, betValue, nextLevel);
    }

    let nextKind: SlotWinKind = current.winKind;
    let nextSymbols: [SlotSymbol, SlotSymbol, SlotSymbol] = [...current.symbols];
    let nextPayoutBase =
      nextKind === 'seven'
        ? CONFIG.SLOT.PAYOUT_SEVEN
        : nextKind === 'odd'
          ? CONFIG.SLOT.PAYOUT_ODD
          : nextKind === 'ball'
            ? CONFIG.SLOT.PAYOUT_BALL
            : CONFIG.SLOT.PAYOUT_EVEN;
    let nextFever = current.nextFever;
    let nextReach: ReachType = current.reachType;

    // すでに当たりなら恩恵を段階的に引き上げる（降格なし）
    if (nextKind === 'even' && Math.random() < 0.5) {
      nextKind = 'odd';
      const sym = ODD_SYMBOLS[Math.floor(Math.random() * ODD_SYMBOLS.length)];
      nextSymbols = [sym, sym, sym];
      nextPayoutBase = CONFIG.SLOT.PAYOUT_ODD;
      nextFever = true;
    } else if (nextKind === 'odd' && nextLevel >= 4 && Math.random() < 0.35) {
      nextKind = 'seven';
      nextSymbols = ['7', '7', '7'];
      nextPayoutBase = CONFIG.SLOT.PAYOUT_SEVEN;
      nextFever = true;
    }

    if (nextLevel >= 4) {
      nextReach = nextKind === 'seven' || nextKind === 'odd' ? 'sp_blackout' : 'long';
    } else if (nextLevel >= 3 && nextReach === 'normal') {
      nextReach = Math.random() < 0.5 ? 'sp_blackout' : 'long';
    }

    return {
      symbols: nextSymbols,
      isWin: true,
      winKind: nextKind,
      payout: nextPayoutBase * betValue,
      reachType: nextReach,
      nextFever,
      betValue,
    };
  }

  /**
   * 通常時／確変時・BET倍率・保留レベルに応じたスロット抽選を実行する
   */
  private rollOutcome(
    isFever: boolean,
    betValue: BetMultiplier = 1,
    stockLevel: StockLevel = 1
  ): SpinOutcome {
    const betRateFactor = betValue === 5 ? 1.18 : betValue === 3 ? 1.08 : 1.0;
    const baseRate = isFever ? CONFIG.SLOT.WIN_RATE_FEVER : CONFIG.SLOT.WIN_RATE_NORMAL;
    let winRate: number;
    if (stockLevel >= 4) {
      winRate = isFever ? 0.62 : 0.50;
    } else if (stockLevel === 3) {
      winRate = Math.min(isFever ? 0.48 : CONFIG.SLOT.MAX_WIN_RATE_NORMAL, baseRate * 2.6 * betRateFactor);
    } else if (stockLevel === 2) {
      winRate = Math.min(isFever ? 0.45 : CONFIG.SLOT.MAX_WIN_RATE_NORMAL, baseRate * 1.5 * betRateFactor);
    } else {
      winRate = Math.min(
        isFever ? 0.38 : CONFIG.SLOT.MAX_WIN_RATE_NORMAL,
        baseRate * betRateFactor
      );
    }
    if (this.blueBallBuffTimerSec > 0 && stockLevel < 4) {
      winRate = Math.min(
        isFever ? 0.48 : CONFIG.SLOT.MAX_WIN_RATE_NORMAL,
        winRate + 0.07
      );
    }

    const hit = Math.random() < winRate;

    if (hit) {
      let winKind: SlotWinKind;
      let symbol: SlotSymbol;
      let basePayout: number;
      let nextFever = isFever;

      if (isFever) {
        const blueKeepBonus = this.blueBallBuffTimerSec > 0 ? 0.06 : 0;
        const keepRate = Math.min(
          CONFIG.SLOT.MAX_FEVER_KEEP_RATE,
          CONFIG.SLOT.FEVER_KEEP_RATE +
            (betValue === 5 ? 0.06 : betValue === 3 ? 0.03 : 0) +
            blueKeepBonus
        );
        const r = Math.random();
        if (r < keepRate * 0.78) {
          winKind = 'odd';
          symbol = ODD_SYMBOLS[Math.floor(Math.random() * ODD_SYMBOLS.length)];
          basePayout = CONFIG.SLOT.PAYOUT_ODD;
          nextFever = true;
        } else if (r < keepRate * 0.93) {
          winKind = 'seven';
          symbol = '7';
          basePayout = CONFIG.SLOT.PAYOUT_SEVEN;
          nextFever = true;
        } else if (r < keepRate) {
          winKind = 'ball';
          symbol = 'BALL';
          basePayout = CONFIG.SLOT.PAYOUT_BALL;
          nextFever = true;
        } else {
          winKind = 'even';
          symbol = EVEN_SYMBOLS[Math.floor(Math.random() * EVEN_SYMBOLS.length)];
          basePayout = CONFIG.SLOT.PAYOUT_EVEN;
          nextFever = false;
        }
      } else {
        const r = Math.random();
        const evenThreshold = stockLevel >= 4 ? 0.35 : 0.55;
        const oddThreshold = stockLevel >= 4 ? 0.78 : 0.85;
        const ballThreshold = stockLevel >= 4 ? 0.92 : 0.97;
        if (r < evenThreshold) {
          winKind = 'even';
          symbol = EVEN_SYMBOLS[Math.floor(Math.random() * EVEN_SYMBOLS.length)];
          basePayout = CONFIG.SLOT.PAYOUT_EVEN;
          nextFever = false;
        } else if (r < oddThreshold) {
          winKind = 'odd';
          symbol = ODD_SYMBOLS[Math.floor(Math.random() * ODD_SYMBOLS.length)];
          basePayout = CONFIG.SLOT.PAYOUT_ODD;
          nextFever = true;
        } else if (r < ballThreshold) {
          winKind = 'ball';
          symbol = 'BALL';
          basePayout = CONFIG.SLOT.PAYOUT_BALL;
          nextFever = false;
        } else {
          winKind = 'seven';
          symbol = '7';
          basePayout = CONFIG.SLOT.PAYOUT_SEVEN;
          nextFever = true;
        }
      }

      let reachType: ReachType = 'normal';
      const reachRoll = Math.random();
      if (winKind === 'seven' || (winKind === 'odd' && (reachRoll < 0.5 || stockLevel >= 3))) {
        reachType = 'sp_blackout';
      } else if (reachRoll < 0.55 || stockLevel >= 3) {
        reachType = 'long';
      }

      return {
        symbols: [symbol, symbol, symbol],
        isWin: true,
        winKind,
        payout: basePayout * betValue,
        reachType,
        nextFever,
        betValue,
      };
    }

    // ハズレ時のリーチ有無（金保留なら必ず強リーチ）
    const reachLoseChance = stockLevel >= 4 ? 1.0 : stockLevel === 3 ? 0.55 : stockLevel === 2 ? 0.35 : 0.22;
    if (Math.random() < reachLoseChance) {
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
        reachType: stockLevel >= 4 || Math.random() < 0.35 ? 'long' : 'normal',
        nextFever: isFever,
        betValue,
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
      betValue,
    };
  }

  /**
   * 抽選結果・保留レベルに応じた保留ランプの表示色を決定する
   */
  private pickStockColor(outcome: SpinOutcome, stockLevel: StockLevel): StockColor {
    if (stockLevel >= 4) return 'gold';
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
