import { CONFIG } from './Config.ts';
import type { EventBus } from './EventBus.ts';

/** ゲーム全体フェーズ */
export type GamePhase =
  | 'LOADING'
  | 'TITLE'
  | 'PLAYING'
  | 'SLOT_SPIN'
  | 'REACH'
  | 'BLACKOUT'
  | 'WIN_PAYOUT'
  | 'JP_ROULETTE'
  | 'JP_PAYOUT';

/** スロット保留ランプの色期待度 */
export type StockColor = 'blue' | 'green' | 'red' | 'rainbow';

/** スロット当選種別 */
export type SlotWinKind = 'even' | 'odd' | 'seven' | 'ball';

/** 品質プリセット */
export type QualityPreset = 'auto' | 'high' | 'low';

/** JP 獲得履歴レコード */
export interface JpHistoryRecord {
  readonly type: string;
  readonly amount: number;
  readonly timestamp: number;
}

/**
 * クレジット・統計・確変状態・プログレッシブJP・履歴の一元管理クラス
 */
export class GameState {
  public phase: GamePhase = 'LOADING';
  public credits: number = CONFIG.GAME.INITIAL_CREDITS;
  public jpProgressive: number = CONFIG.JP.INITIAL_PROGRESSIVE;
  public highScore: number = CONFIG.GAME.INITIAL_CREDITS;
  public jpStep = 0;

  public totalInserted = 0;
  public totalWon = 0;
  public totalLost = 0;
  public totalJackpots = 0;
  public maxCombo = 0;
  public activeMedals = 0;
  public feverMode = false;
  public pendingPayout = 0;
  public slotStock: StockColor[] = [];
  public jpHistory: JpHistoryRecord[] = [];

  private readonly eventBus: EventBus;

  constructor(eventBus: EventBus) {
    this.eventBus = eventBus;
  }

  /**
   * ゲームフェーズを更新し通知する
   */
  public setPhase(nextPhase: GamePhase): void {
    if (this.phase === nextPhase) return;
    this.phase = nextPhase;
    document.documentElement.dataset.gamePhase = nextPhase;
    this.eventBus.emit('state:changed', { phase: nextPhase });
  }

  /**
   * 確変（FEVER）モードを切り替える
   */
  public setFeverMode(active: boolean): void {
    if (this.feverMode === active) return;
    this.feverMode = active;
    this.eventBus.emit('fever:changed', { active });
  }

  /**
   * 保留ストック配列を同期しHUDへ通知する
   */
  public setSlotStock(colors: readonly StockColor[]): void {
    this.slotStock = [...colors];
    this.eventBus.emit('slot:stockChanged', { stock: this.slotStock });
  }

  /**
   * メダル投入時のクレジット消費とプログレッシブJP加算を行う
   */
  public trySpendCredit(x: number): boolean {
    if (this.phase === 'LOADING' || this.credits <= 0) {
      return false;
    }
    this.credits -= 1;
    this.totalInserted += 1;
    this.jpProgressive = Math.min(
      CONFIG.JP.MAX_PROGRESSIVE,
      this.jpProgressive + CONFIG.JP.ADD_PER_INSERT
    );

    this.eventBus.emit('credits:changed', { credits: this.credits, delta: -1 });
    this.eventBus.emit('jp:progressiveChanged', { amount: this.jpProgressive });
    this.eventBus.emit('medal:inserted', { totalInserted: this.totalInserted, x });
    return true;
  }

  /**
   * メダル獲得時の加算処理・ハイスコア更新を行う
   */
  public recordWin(amount = 1): void {
    this.credits += amount;
    this.totalWon += amount;
    if (this.credits > this.highScore) {
      this.highScore = this.credits;
    }
    this.eventBus.emit('credits:changed', { credits: this.credits, delta: amount });
    this.eventBus.emit('medal:won', { totalWon: this.totalWon });
  }

  /**
   * 無料リチャージでクレジットを補充する
   */
  public applyRecharge(amount: number = CONFIG.GAME.RECHARGE_AMOUNT): void {
    this.credits += amount;
    if (this.credits > this.highScore) {
      this.highScore = this.credits;
    }
    this.eventBus.emit('credits:changed', { credits: this.credits, delta: amount });
  }

  /**
   * JP獲得履歴と統計を記録する
   */
  public recordJackpotWin(type: string, amount: number, resetProgressive: boolean): void {
    this.totalJackpots += 1;
    this.jpHistory.unshift({
      type,
      amount,
      timestamp: Date.now(),
    });
    if (this.jpHistory.length > 20) {
      this.jpHistory.length = 20;
    }
    if (resetProgressive) {
      this.jpProgressive = CONFIG.JP.INITIAL_PROGRESSIVE;
      this.eventBus.emit('jp:progressiveChanged', { amount: this.jpProgressive });
    }
  }

  /**
   * メダルロスト時の統計更新を行う
   */
  public recordLost(): void {
    this.totalLost += 1;
    this.eventBus.emit('medal:lost', { totalLost: this.totalLost });
  }
}
