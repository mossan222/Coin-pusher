import { CONFIG } from './Config.ts';
import type { EventBus } from './EventBus.ts';

/** v0.1.0 における基本ゲームフェーズ */
export type GamePhase = 'LOADING' | 'PLAYING';

/**
 * クレジット・統計・ゲームフェーズの一元管理クラス
 */
export class GameState {
  public phase: GamePhase = 'LOADING';
  public credits: number = CONFIG.GAME.INITIAL_CREDITS;
  public totalInserted = 0;
  public totalWon = 0;
  public totalLost = 0;
  public activeMedals = 0;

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
    this.eventBus.emit('state:changed', { phase: nextPhase });
  }

  /**
   * メダル投入時のクレジット消費を試みる
   */
  public trySpendCredit(x: number): boolean {
    if (this.phase !== 'PLAYING' || this.credits <= 0) {
      return false;
    }
    this.credits -= 1;
    this.totalInserted += 1;
    this.eventBus.emit('credits:changed', { credits: this.credits, delta: -1 });
    this.eventBus.emit('medal:inserted', { totalInserted: this.totalInserted, x });
    return true;
  }

  /**
   * メダル獲得時の加算処理を行う
   */
  public recordWin(amount = 1): void {
    this.credits += amount;
    this.totalWon += amount;
    this.eventBus.emit('credits:changed', { credits: this.credits, delta: amount });
    this.eventBus.emit('medal:won', { totalWon: this.totalWon });
  }

  /**
   * メダルロスト時の統計更新を行う
   */
  public recordLost(): void {
    this.totalLost += 1;
    this.eventBus.emit('medal:lost', { totalLost: this.totalLost });
  }
}
