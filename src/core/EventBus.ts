import type {
  BetMultiplier,
  FieldBallType,
  JpCourseId,
  JpPocketKind,
  RouletteForceMode,
} from './Config.ts';
import type { GamePhase, SlotWinKind, StockColor } from './GameState.ts';
import type { SlotSymbol } from '../render/AssetRegistry.ts';

/**
 * ゲーム内イベント定義マップ
 */
export interface GameEventMap {
  'medal:inserted': {
    totalInserted: number;
    x: number;
    cost: number;
    isHeavy: boolean;
    isJust: boolean;
  };
  'medal:won': { totalWon: number };
  'medal:lost': { totalLost: number };
  'credits:changed': { credits: number; delta: number };
  'bet:changed': { multiplier: BetMultiplier };
  'shooter:moved': { x: number };
  'state:changed': { phase: GamePhase };
  'chucker:hit': {
    stockCount: number;
    overflowBonus: number;
    upgradedTo: StockColor | null;
  };
  'slot:stockChanged': { stock: readonly StockColor[] };
  'slot:stockUpgraded': { index: number; from: StockColor; to: StockColor };
  'slot:spinStart': { symbols: readonly [SlotSymbol, SlotSymbol, SlotSymbol] };
  'slot:reelStop': { reelIndex: 0 | 1 | 2; symbol: SlotSymbol };
  'slot:reach': { reachType: 'normal' | 'long' | 'sp_blackout'; target: SlotSymbol; isFever: boolean };
  'slot:blackout': { durationSec: number };
  'slot:win': {
    kind: SlotWinKind;
    symbols: readonly [SlotSymbol, SlotSymbol, SlotSymbol];
    payout: number;
    feverChangedTo: boolean;
    wasFever: boolean;
  };
  'slot:lose': void;
  'fever:changed': { active: boolean };
  'combo:updated': { count: number; milestoneLabel: string | null };
  'payout:spawn': { remaining: number };
  'ball:won': { step: number; bonus: number; triggerJp: boolean; ballType: FieldBallType };
  'ball:respawned': void;
  'jp:progressiveChanged': { amount: number };
  'jp:start': { mode: RouletteForceMode; forceGrand: boolean; course: JpCourseId };
  'jp:miniPreview': { amount: number };
  'jp:result': {
    kind: JpPocketKind;
    label: string;
    amount: number;
    isUpgrade: boolean;
    course: JpCourseId;
    doubleUpState?: 'none' | 'won' | 'lost';
  };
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
