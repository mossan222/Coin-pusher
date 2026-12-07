import { CONFIG } from '../core/Config.ts';
import type { GameState, JpHistoryRecord, QualityPreset } from '../core/GameState.ts';

const SAVE_STORAGE_KEY = 'coin_pusher_save_v1';
const SAVE_SCHEMA_VERSION = 1;
const BGM_DEFAULT_MIGRATION_VERSION = 2;

export interface PersistedSettings {
  soundEnabled: boolean;
  volume: number;
  bgmEnabled: boolean;
  bgmVolume: number;
  bgmDefaultVersion?: number;
  seEnabled: boolean;
  seVolume: number;
  quality: QualityPreset;
  autoSwing: boolean;
  autoDrop: boolean;
}

export interface SavePayload {
  version: number;
  credits: number;
  jpProgressive: number;
  highScore: number;
  jpStep: number;
  feverMode: boolean;
  stats: {
    totalInserted: number;
    totalWon: number;
    totalLost: number;
    totalJackpots: number;
    maxCombo: number;
  };
  jpHistory: JpHistoryRecord[];
  settings: PersistedSettings;
}

/**
 * localStorage を用いたセーブ／ロード、破損フォールバック、自動デバウンス保存を行うクラス
 */
export class SaveManager {
  private debounceTimerId: number | null = null;

  /**
   * デフォルトの初期セーブデータを返す
   */
  public createDefaultPayload(): SavePayload {
    return {
      version: SAVE_SCHEMA_VERSION,
      credits: CONFIG.GAME.INITIAL_CREDITS,
      jpProgressive: CONFIG.JP.INITIAL_PROGRESSIVE,
      highScore: CONFIG.GAME.INITIAL_CREDITS,
      jpStep: 0,
      feverMode: false,
      stats: {
        totalInserted: 0,
        totalWon: 0,
        totalLost: 0,
        totalJackpots: 0,
        maxCombo: 0,
      },
      jpHistory: [],
      settings: {
        soundEnabled: true,
        volume: CONFIG.AUDIO.DEFAULT_SE_VOLUME,
        bgmEnabled: true,
        bgmVolume: CONFIG.AUDIO.DEFAULT_BGM_VOLUME,
        bgmDefaultVersion: BGM_DEFAULT_MIGRATION_VERSION,
        seEnabled: true,
        seVolume: CONFIG.AUDIO.DEFAULT_SE_VOLUME,
        quality: 'auto',
        autoSwing: false,
        autoDrop: false,
      },
    };
  }

  /**
   * localStorage からセーブデータを安全に読み込む（破損時はデフォルト値に復旧）
   */
  public load(): SavePayload {
    const fallback = this.createDefaultPayload();
    try {
      const raw = window.localStorage.getItem(SAVE_STORAGE_KEY);
      if (!raw) return fallback;

      const parsed = JSON.parse(raw) as Partial<SavePayload>;
      if (!parsed || typeof parsed !== 'object' || parsed.version !== SAVE_SCHEMA_VERSION) {
        return fallback;
      }

      const num = (v: unknown, def: number, min = 0): number =>
        typeof v === 'number' && Number.isFinite(v) && v >= min ? v : def;

      const quality: QualityPreset =
        parsed.settings?.quality === 'high' ||
        parsed.settings?.quality === 'low' ||
        parsed.settings?.quality === 'auto'
          ? parsed.settings.quality
          : 'auto';

      const history: JpHistoryRecord[] = Array.isArray(parsed.jpHistory)
        ? parsed.jpHistory
            .filter(
              (item): item is JpHistoryRecord =>
                Boolean(item) &&
                typeof item.type === 'string' &&
                typeof item.amount === 'number' &&
                typeof item.timestamp === 'number'
            )
            .slice(0, 20)
        : [];

      const rawBgmVol = Math.min(
        1,
        Math.max(0, num(parsed.settings?.bgmVolume, CONFIG.AUDIO.DEFAULT_BGM_VOLUME))
      );
      // 旧デフォルト値 (0.45) のまま保存されていた場合は新デフォルト (0.65) へ引き上げ
      const migratedBgmVol =
        parsed.settings?.bgmDefaultVersion !== BGM_DEFAULT_MIGRATION_VERSION &&
        Math.abs(rawBgmVol - 0.45) < 0.001
          ? CONFIG.AUDIO.DEFAULT_BGM_VOLUME
          : rawBgmVol;

      return {
        version: SAVE_SCHEMA_VERSION,
        credits: Math.floor(num(parsed.credits, fallback.credits)),
        jpProgressive: Math.min(
          CONFIG.JP.MAX_PROGRESSIVE,
          num(parsed.jpProgressive, fallback.jpProgressive, CONFIG.JP.INITIAL_PROGRESSIVE)
        ),
        highScore: Math.floor(num(parsed.highScore, fallback.highScore)),
        jpStep: Math.min(
          CONFIG.BALL.STEPS_FOR_JP - 1,
          Math.floor(num(parsed.jpStep, 0))
        ),
        feverMode: Boolean(parsed.feverMode),
        stats: {
          totalInserted: Math.floor(num(parsed.stats?.totalInserted, 0)),
          totalWon: Math.floor(num(parsed.stats?.totalWon, 0)),
          totalLost: Math.floor(num(parsed.stats?.totalLost, 0)),
          totalJackpots: Math.floor(num(parsed.stats?.totalJackpots, 0)),
          maxCombo: Math.floor(num(parsed.stats?.maxCombo, 0)),
        },
        jpHistory: history,
        settings: {
          soundEnabled:
            typeof parsed.settings?.soundEnabled === 'boolean'
              ? parsed.settings.soundEnabled
              : true,
          volume: Math.min(
            1,
            Math.max(0, num(parsed.settings?.volume, CONFIG.AUDIO.DEFAULT_SE_VOLUME))
          ),
          bgmEnabled:
            typeof parsed.settings?.bgmEnabled === 'boolean'
              ? parsed.settings.bgmEnabled
              : true,
          bgmVolume: migratedBgmVol,
          bgmDefaultVersion: BGM_DEFAULT_MIGRATION_VERSION,
          seEnabled:
            typeof parsed.settings?.seEnabled === 'boolean'
              ? parsed.settings.seEnabled
              : true,
          seVolume: Math.min(
            1,
            Math.max(
              0,
              num(
                parsed.settings?.seVolume,
                num(parsed.settings?.volume, CONFIG.AUDIO.DEFAULT_SE_VOLUME)
              )
            )
          ),
          quality,
          autoSwing: Boolean(parsed.settings?.autoSwing),
          autoDrop: Boolean(parsed.settings?.autoDrop),
        },
      };
    } catch {
      return fallback;
    }
  }

  /**
   * 読み込んだデータを GameState へ反映する
   */
  public applyToGameState(payload: SavePayload, state: GameState): void {
    state.credits = payload.credits;
    state.jpProgressive = payload.jpProgressive;
    state.highScore = Math.max(payload.highScore, payload.credits);
    state.jpStep = payload.jpStep;
    state.feverMode = payload.feverMode;
    state.totalInserted = payload.stats.totalInserted;
    state.totalWon = payload.stats.totalWon;
    state.totalLost = payload.stats.totalLost;
    state.totalJackpots = payload.stats.totalJackpots;
    state.maxCombo = payload.stats.maxCombo;
    state.jpHistory = [...payload.jpHistory];
  }

  /**
   * 即時保存を実行する
   */
  public saveNow(state: GameState, settings: PersistedSettings): void {
    if (this.debounceTimerId !== null) {
      window.clearTimeout(this.debounceTimerId);
      this.debounceTimerId = null;
    }

    const payload: SavePayload = {
      version: SAVE_SCHEMA_VERSION,
      credits: state.credits,
      jpProgressive: Number(state.jpProgressive.toFixed(1)),
      highScore: state.highScore,
      jpStep: state.jpStep,
      feverMode: state.feverMode,
      stats: {
        totalInserted: state.totalInserted,
        totalWon: state.totalWon,
        totalLost: state.totalLost,
        totalJackpots: state.totalJackpots,
        maxCombo: state.maxCombo,
      },
      jpHistory: state.jpHistory.slice(0, 20),
      settings,
    };

    try {
      window.localStorage.setItem(SAVE_STORAGE_KEY, JSON.stringify(payload));
    } catch {
      // プライベートブラウズや容量制限時は無視してゲーム続行
    }
  }

  /**
   * デバウンス付きで保存をスケジュールする（連続投入時の負荷回避）
   */
  public scheduleSave(state: GameState, settings: PersistedSettings, delayMs = 3000): void {
    if (this.debounceTimerId !== null) return;
    this.debounceTimerId = window.setTimeout(() => {
      this.debounceTimerId = null;
      this.saveNow(state, settings);
    }, delayMs);
  }

  /**
   * セーブデータを削除し初期状態へ戻す
   */
  public resetAll(): SavePayload {
    try {
      window.localStorage.removeItem(SAVE_STORAGE_KEY);
    } catch {
      // ignore
    }
    return this.createDefaultPayload();
  }
}
