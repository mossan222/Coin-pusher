/**
 * 演出別バイブレーションパターン識別子
 */
export type HapticPatternKey =
  | 'blackoutStart'
  | 'blackoutRumble'
  | 'grandJpRelease'
  | 'upgradeGrandRelease'
  | 'miniJpWin'
  | 'slotWin'
  | 'reachSuper'
  | 'tiltNudge'
  | 'tiltPenalty'
  | 'daipanLight'
  | 'daipanHeavy'
  | 'bombExplode'
  | 'guardActivate';

const HAPTIC_PATTERNS: Record<HapticPatternKey, readonly number[]> = {
  blackoutStart: [90],
  blackoutRumble: [25, 95, 35, 85, 45, 70, 60],
  grandJpRelease: [140, 50, 100, 40, 220],
  upgradeGrandRelease: [160, 45, 120, 45, 280],
  miniJpWin: [70, 40, 90],
  slotWin: [60, 35, 80],
  reachSuper: [35, 50, 35],
  tiltNudge: [45, 30, 55],
  tiltPenalty: [120, 60, 120, 60, 180],
  daipanLight: [50, 25, 65],
  daipanHeavy: [110, 35, 150],
  bombExplode: [130, 40, 160],
  guardActivate: [40, 25, 65],
};

/**
 * navigator.vibrate() の安全なラッパークラス
 * iOS Safari や PC 等の非対応環境では例外を出さず静かにスキップする
 */
export class HapticsManager {
  private readonly isSupported: boolean;
  private enabled = true;
  private hasTriggeredVibration = false;

  constructor(initialEnabled = true) {
    this.isSupported =
      typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function';
    this.enabled = initialEnabled;
  }

  /**
   * 端末が Vibration API に対応しているか返す
   */
  public isVibrationSupported(): boolean {
    return this.isSupported;
  }

  /**
   * バイブレーションの有効／無効を切り替える（無効時は即座に停止）
   */
  public setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    if (!enabled) {
      this.cancel();
    }
  }

  /**
   * 現在の有効状態を返す
   */
  public isEnabled(): boolean {
    return this.enabled;
  }

  /**
   * 指定された演出パターンのバイブレーションを実行する
   */
  public vibrate(key: HapticPatternKey): void {
    if (!this.enabled || !this.isSupported) return;
    if (typeof document !== 'undefined' && document.hidden) return;

    // Chrome 等でユーザー操作前に navigator.vibrate() を呼ぶとコンソール警告/エラーになるのを防止
    const nav = navigator as Navigator & { userActivation?: { hasBeenActive: boolean } };
    if (nav.userActivation && !nav.userActivation.hasBeenActive) return;

    try {
      this.hasTriggeredVibration = true;
      navigator.vibrate([...HAPTIC_PATTERNS[key]]);
    } catch {
      // 非対応ブラウザや権限エラー時は例外を出さずスキップ
    }
  }

  /**
   * 実行中のバイブレーションを即座にキャンセルする
   */
  public cancel(): void {
    if (!this.isSupported || !this.hasTriggeredVibration) return;
    this.hasTriggeredVibration = false;

    const nav = navigator as Navigator & { userActivation?: { hasBeenActive: boolean } };
    if (nav.userActivation && !nav.userActivation.hasBeenActive) return;

    try {
      navigator.vibrate(0);
    } catch {
      // 非対応ブラウザ時は無視
    }
  }
}
