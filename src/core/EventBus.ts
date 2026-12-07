import type { GamePhase } from './GameState.ts';

/**
 * ゲーム内イベント定義マップ
 */
export interface GameEventMap {
  'medal:inserted': { totalInserted: number; x: number };
  'medal:won': { totalWon: number };
  'medal:lost': { totalLost: number };
  'credits:changed': { credits: number; delta: number };
  'shooter:moved': { x: number };
  'state:changed': { phase: GamePhase };
}

type EventListener<K extends keyof GameEventMap> = (payload: GameEventMap[K]) => void;

/**
 * モジュール間を疎結合に繋ぐ型安全なイベントバス
 */
export class EventBus {
  private readonly listeners = new Map<keyof GameEventMap, Set<EventListener<never>>>();

  /**
   * イベントリスナーを登録する
   */
  public on<K extends keyof GameEventMap>(event: K, listener: EventListener<K>): () => void {
    let set = this.listeners.get(event);
    if (!set) {
      set = new Set();
      this.listeners.set(event, set);
    }
    set.add(listener as EventListener<never>);
    return () => this.off(event, listener);
  }

  /**
   * イベントリスナーを解除する
   */
  public off<K extends keyof GameEventMap>(event: K, listener: EventListener<K>): void {
    const set = this.listeners.get(event);
    if (set) {
      set.delete(listener as EventListener<never>);
    }
  }

  /**
   * イベントを発火する
   */
  public emit<K extends keyof GameEventMap>(event: K, payload: GameEventMap[K]): void {
    const set = this.listeners.get(event);
    if (!set) return;
    for (const listener of set) {
      (listener as EventListener<K>)(payload);
    }
  }
}
