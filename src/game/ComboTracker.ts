import { CONFIG } from '../core/Config.ts';
import type { EventBus } from '../core/EventBus.ts';

/**
 * 連続メダル獲得のコンボ数計測とマイルストーン判定を行うクラス
 */
export class ComboTracker {
  private readonly eventBus: EventBus;
  private count = 0;
  private remainingWindowSec = 0;

  constructor(eventBus: EventBus) {
    this.eventBus = eventBus;
  }

  /**
   * 現在の連続獲得コンボ数を返す
   */
  public getCount(): number {
    return this.count;
  }

  /**
   * メダル獲得時にコンボを更新し、マイルストーン達成ならラベル付きで通知する
   */
  public recordHit(): number {
    this.count += 1;
    this.remainingWindowSec = CONFIG.COMBO.WINDOW_SEC;

    let milestoneLabel: string | null = null;
    if (this.count === 10) {
      milestoneLabel = '10 コンボ！';
    } else if (this.count === 30) {
      milestoneLabel = '30 コンボ達成!!';
    } else if (this.count === 50) {
      milestoneLabel = '50 コンボ フィーバー!!';
    } else if (this.count >= 100 && this.count % 50 === 0) {
      milestoneLabel = `${this.count} コンボ 雪崩フィーバー!!!`;
    }

    this.eventBus.emit('combo:updated', { count: this.count, milestoneLabel });
    return this.count;
  }

  /**
   * コンボ数を即時リセットする
   */
  public reset(): void {
    if (this.count === 0 && this.remainingWindowSec === 0) return;
    this.count = 0;
    this.remainingWindowSec = 0;
    this.eventBus.emit('combo:updated', { count: 0, milestoneLabel: null });
  }

  /**
   * コンボ有効時間ウィンドウを経過時間で減算する
   */
  public update(dtSeconds: number): void {
    if (this.count <= 0) return;
    this.remainingWindowSec -= dtSeconds;
    if (this.remainingWindowSec <= 0) {
      this.count = 0;
      this.remainingWindowSec = 0;
      this.eventBus.emit('combo:updated', { count: 0, milestoneLabel: null });
    }
  }
}
