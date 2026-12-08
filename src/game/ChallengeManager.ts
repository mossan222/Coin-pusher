import { CONFIG } from '../core/Config.ts';
import type { GameState } from '../core/GameState.ts';

export type ChallengeEndReason = 'timeup' | 'out_of_medals';
export type ChallengeRank = 'S' | 'A' | 'B' | 'C';

export interface ChallengeResult {
  readonly reason: ChallengeEndReason;
  readonly totalScore: number;
  readonly rank: ChallengeRank;
  readonly wonMedals: number;
  readonly remainSec: number;
  readonly jackpots: number;
  readonly justCount: number;
  readonly maxCombo: number;
  readonly wonPoints: number;
  readonly remainPoints: number;
  readonly jackpotPoints: number;
  readonly justPoints: number;
  readonly comboPoints: number;
}

export interface ChallengeTickContext {
  readonly credits: number;
  readonly stockCount: number;
  readonly pendingPayout: number;
  readonly isRouletteActive: boolean;
  readonly isSlotActive: boolean;
}

export interface ChallengeTickCallbacks {
  readonly onCountdownTick?: (remainWholeSec: number) => void;
  readonly onFinish: (reason: ChallengeEndReason) => void;
}

/**
 * 3分間チャレンジモードのタイマー進行・手詰まり終了判定・スコア計算を担うクラス
 */
export class ChallengeManager {
  private active = false;
  private remainingSec: number = CONFIG.CHALLENGE.DURATION_SEC;
  private stallSec = 0;
  private lastWarnWholeSec = -1;

  /**
   * チャレンジタイマーを開始する（180秒）
   */
  public start(): void {
    this.active = true;
    this.remainingSec = CONFIG.CHALLENGE.DURATION_SEC;
    this.stallSec = 0;
    this.lastWarnWholeSec = -1;
  }

  /**
   * チャレンジタイマーを停止する
   */
  public stop(): void {
    this.active = false;
    this.stallSec = 0;
    this.lastWarnWholeSec = -1;
  }

  /**
   * チャレンジ進行中か返す
   */
  public isActive(): boolean {
    return this.active;
  }

  /**
   * 残り秒数を返す
   */
  public getRemainingSec(): number {
    return this.remainingSec;
  }

  /**
   * メダル獲得時に早期終了用無獲得タイマーをリセットする
   */
  public recordMedalWon(): void {
    this.stallSec = 0;
  }

  /**
   * デバッグ用：残り秒数を指定値へジャンプさせる
   */
  public setDebugRemainingSec(sec: number): void {
    if (!this.active) return;
    this.remainingSec = Math.max(0.1, Math.min(CONFIG.CHALLENGE.DURATION_SEC, sec));
    this.lastWarnWholeSec = Math.ceil(this.remainingSec);
    this.stallSec = 0;
  }

  /**
   * 毎フレーム残り時間と完全手詰まり判定を更新する
   */
  public update(
    dtSec: number,
    ctx: ChallengeTickContext,
    callbacks: ChallengeTickCallbacks
  ): void {
    if (!this.active) return;

    this.remainingSec = Math.max(0, this.remainingSec - dtSec);

    if (this.remainingSec <= CONFIG.CHALLENGE.WARN_SEC && this.remainingSec > 0) {
      const whole = Math.ceil(this.remainingSec);
      if (whole !== this.lastWarnWholeSec && whole >= 1 && whole <= CONFIG.CHALLENGE.WARN_SEC) {
        this.lastWarnWholeSec = whole;
        callbacks.onCountdownTick?.(whole);
      }
    }

    if (this.remainingSec <= 0) {
      this.active = false;
      callbacks.onFinish('timeup');
      return;
    }

    const isStalled =
      ctx.credits <= 0 &&
      ctx.stockCount <= 0 &&
      ctx.pendingPayout <= 0 &&
      !ctx.isRouletteActive &&
      !ctx.isSlotActive;

    if (isStalled) {
      this.stallSec += dtSec;
      if (this.stallSec >= CONFIG.CHALLENGE.STALL_GAMEOVER_SEC) {
        this.active = false;
        callbacks.onFinish('out_of_medals');
      }
    } else {
      this.stallSec = 0;
    }
  }

  /**
   * 現在の GameState と残り時間から最終スコアおよびランクを算出する
   */
  public computeResult(state: GameState, reason: ChallengeEndReason): ChallengeResult {
    const wonMedals = state.totalWon;
    const remainSec = reason === 'timeup' ? 0 : Math.floor(this.remainingSec);
    const jackpots = state.totalJackpots;
    const justCount = state.justInsertCount;
    const maxCombo = state.maxCombo;

    const wonPoints = wonMedals * CONFIG.CHALLENGE.SCORE_PER_WON_MEDAL;
    const remainPoints = remainSec * CONFIG.CHALLENGE.SCORE_PER_REMAIN_SEC;
    const jackpotPoints = jackpots * CONFIG.CHALLENGE.SCORE_PER_JACKPOT;
    const justPoints = justCount * CONFIG.CHALLENGE.SCORE_PER_JUST;
    const comboPoints = maxCombo * CONFIG.CHALLENGE.SCORE_PER_MAX_COMBO;

    const totalScore = wonPoints + remainPoints + jackpotPoints + justPoints + comboPoints;
    const rank: ChallengeRank =
      totalScore >= CONFIG.CHALLENGE.RANK_S_MIN
        ? 'S'
        : totalScore >= CONFIG.CHALLENGE.RANK_A_MIN
          ? 'A'
          : totalScore >= CONFIG.CHALLENGE.RANK_B_MIN
            ? 'B'
            : 'C';

    return {
      reason,
      totalScore,
      rank,
      wonMedals,
      remainSec,
      jackpots,
      justCount,
      maxCombo,
      wonPoints,
      remainPoints,
      jackpotPoints,
      justPoints,
      comboPoints,
    };
  }
}
