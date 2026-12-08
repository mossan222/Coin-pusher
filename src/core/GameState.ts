import { CONFIG, getUpgradeCost, type BetMultiplier, type UpgradeId } from './Config.ts';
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
  | 'JP_COURSE_SELECT'
  | 'JP_ROULETTE'
  | 'JP_PAYOUT';

/** スロット保留ランプの色期待度 */
export type StockColor = 'blue' | 'green' | 'red' | 'gold' | 'rainbow';

/** ゲームモード */
export type GameMode = 'free' | 'challenge';

/** 筐体強化ショップのレベル定義 */
export interface UpgradeLevels {
  chuckerWidth: number;
  pusherSpeed: number;
  gutterNarrow: number;
  ballUpgrade: number;
  skillMastery: number;
}

/** チャレンジモード記録サマリー */
export interface ChallengeBestRecord {
  bestScore: number;
  bestRank: string;
  bestWonMedals: number;
  playCount: number;
}

/** フリーモード状態の退避スナップショット */
export interface FreeModeSnapshot {
  readonly credits: number;
  readonly jpProgressive: number;
  readonly highScore: number;
  readonly jpStep: number;
  readonly feverMode: boolean;
  readonly totalInserted: number;
  readonly totalWon: number;
  readonly totalLost: number;
  readonly totalJackpots: number;
  readonly maxCombo: number;
  readonly jpHistory: JpHistoryRecord[];
  readonly upgrades: UpgradeLevels;
  readonly betMultiplier: BetMultiplier;
  readonly guardGauge: number;
  readonly justInsertCount: number;
}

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
  public activeMode: GameMode = 'free';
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
  public tutorialCompleted = false;
  public pendingPayout = 0;
  public betMultiplier: BetMultiplier = 1;
  public guardGauge = 0;
  public justInsertCount = 0;
  public slotStock: StockColor[] = [];
  public jpHistory: JpHistoryRecord[] = [];
  public upgrades: UpgradeLevels = {
    chuckerWidth: 0,
    pusherSpeed: 0,
    gutterNarrow: 0,
    ballUpgrade: 0,
    skillMastery: 0,
  };
  public challengeRecord: ChallengeBestRecord = {
    bestScore: 0,
    bestRank: '-',
    bestWonMedals: 0,
    playCount: 0,
  };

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
   * BET 倍率を切り替える
   */
  public setBetMultiplier(next: BetMultiplier): void {
    if (this.betMultiplier === next) return;
    this.betMultiplier = next;
    this.eventBus.emit('bet:changed', { multiplier: next });
  }

  /**
   * メダル投入時のクレジット消費（BET/ヘビー対応）とプログレッシブJP加算を行う
   */
  public trySpendCredits(
    cost: number,
    x: number,
    isHeavy: boolean,
    isJust: boolean
  ): boolean {
    if (this.phase === 'LOADING' || cost <= 0 || this.credits < cost) {
      return false;
    }
    this.credits -= cost;
    this.totalInserted += cost;
    this.jpProgressive = Math.min(
      CONFIG.JP.MAX_PROGRESSIVE,
      this.jpProgressive + CONFIG.JP.ADD_PER_INSERT * cost
    );
    if (isJust) {
      this.justInsertCount += 1;
    }

    this.eventBus.emit('credits:changed', { credits: this.credits, delta: -cost });
    this.eventBus.emit('jp:progressiveChanged', { amount: this.jpProgressive });
    this.eventBus.emit('medal:inserted', {
      totalInserted: this.totalInserted,
      x,
      cost,
      isHeavy,
      isJust,
    });
    return true;
  }

  /**
   * 互換用：通常1枚投入時のクレジット消費を行う
   */
  public trySpendCredit(x: number): boolean {
    return this.trySpendCredits(1, x, false, false);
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
   * 筐体強化ショップでアップグレードを購入する
   */
  public tryPurchaseUpgrade(id: UpgradeId): boolean {
    const currentLv = this.upgrades[id];
    const cost = getUpgradeCost(id, currentLv);
    if (cost === null || this.credits < cost) {
      return false;
    }
    this.credits -= cost;
    this.upgrades[id] = currentLv + 1;
    this.eventBus.emit('credits:changed', { credits: this.credits, delta: -cost });
    return true;
  }

  /**
   * デバッグ用：強化テスト用にクレジットを加算する
   */
  public addDebugCredits(amount: number): void {
    if (amount <= 0) return;
    this.credits += amount;
    if (this.credits > this.highScore) {
      this.highScore = this.credits;
    }
    this.eventBus.emit('credits:changed', { credits: this.credits, delta: amount });
  }

  /**
   * 現在のフリーモード状態をスナップショットとして退避する
   */
  public captureFreeSnapshot(): FreeModeSnapshot {
    return {
      credits: this.credits,
      jpProgressive: this.jpProgressive,
      highScore: this.highScore,
      jpStep: this.jpStep,
      feverMode: this.feverMode,
      totalInserted: this.totalInserted,
      totalWon: this.totalWon,
      totalLost: this.totalLost,
      totalJackpots: this.totalJackpots,
      maxCombo: this.maxCombo,
      jpHistory: [...this.jpHistory],
      upgrades: { ...this.upgrades },
      betMultiplier: this.betMultiplier,
      guardGauge: this.guardGauge,
      justInsertCount: this.justInsertCount,
    };
  }

  /**
   * 退避していたフリーモード状態を復元する
   */
  public restoreFreeSnapshot(snap: FreeModeSnapshot): void {
    this.activeMode = 'free';
    this.credits = snap.credits;
    this.jpProgressive = snap.jpProgressive;
    this.highScore = snap.highScore;
    this.jpStep = snap.jpStep;
    this.feverMode = snap.feverMode;
    this.totalInserted = snap.totalInserted;
    this.totalWon = snap.totalWon;
    this.totalLost = snap.totalLost;
    this.totalJackpots = snap.totalJackpots;
    this.maxCombo = snap.maxCombo;
    this.jpHistory = [...snap.jpHistory];
    this.upgrades = { ...snap.upgrades };
    this.betMultiplier = snap.betMultiplier;
    this.guardGauge = snap.guardGauge;
    this.justInsertCount = snap.justInsertCount;
    this.pendingPayout = 0;

    this.eventBus.emit('credits:changed', { credits: this.credits, delta: 0 });
    this.eventBus.emit('jp:progressiveChanged', { amount: this.jpProgressive });
    this.eventBus.emit('fever:changed', { active: this.feverMode });
    this.eventBus.emit('bet:changed', { multiplier: this.betMultiplier });
  }

  /**
   * 3分間チャレンジモード用の公平な初期状態をセットする
   */
  public initChallengeState(): void {
    this.activeMode = 'challenge';
    this.credits = CONFIG.CHALLENGE.INITIAL_CREDITS;
    this.jpProgressive = CONFIG.CHALLENGE.INITIAL_JP_PROGRESSIVE;
    this.highScore = CONFIG.CHALLENGE.INITIAL_CREDITS;
    this.jpStep = 0;
    this.feverMode = false;
    this.totalInserted = 0;
    this.totalWon = 0;
    this.totalLost = 0;
    this.totalJackpots = 0;
    this.maxCombo = 0;
    this.jpHistory = [];
    this.upgrades = {
      chuckerWidth: 0,
      pusherSpeed: 0,
      gutterNarrow: 0,
      ballUpgrade: 0,
      skillMastery: 0,
    };
    this.betMultiplier = 1;
    this.guardGauge = 0;
    this.justInsertCount = 0;
    this.pendingPayout = 0;
    this.slotStock = [];

    this.eventBus.emit('credits:changed', { credits: this.credits, delta: 0 });
    this.eventBus.emit('jp:progressiveChanged', { amount: this.jpProgressive });
    this.eventBus.emit('fever:changed', { active: false });
    this.eventBus.emit('bet:changed', { multiplier: 1 });
  }

  /**
   * メダルロスト時の統計更新を行う
   */
  public recordLost(): void {
    this.totalLost += 1;
    this.eventBus.emit('medal:lost', { totalLost: this.totalLost });
  }
}
