import { CONFIG } from '../core/Config.ts';
import type {
  ChallengeBestRecord,
  GameState,
  JpHistoryRecord,
  QualityPreset,
  UpgradeLevels,
} from '../core/GameState.ts';

const SAVE_STORAGE_KEY_V2 = 'coin_pusher_save_v2';
const SAVE_STORAGE_KEY_V1 = 'coin_pusher_save_v1';
const SAVE_SCHEMA_VERSION = 2;
const AUDIO_DEFAULT_MIGRATION_VERSION = 3;

export interface PersistedSettings {
  soundEnabled: boolean;
  volume: number;
  bgmEnabled: boolean;
  bgmVolume: number;
  bgmDefaultVersion?: number;
  audioDefaultVersion?: number;
  seEnabled: boolean;
  seVolume: number;
  quality: QualityPreset;
  autoSwing: boolean;
  autoDrop: boolean;
  shakeAndVibrateEnabled: boolean;
  effectCameraEnabled: boolean;
  firstPersonArmsEnabled: boolean;
}

export interface FreeSaveData {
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
  upgrades: UpgradeLevels;
}

export interface ChallengeSaveRecord {
  score: number;
  rank: string;
  wonMedals: number;
  timestamp: number;
}

export interface ChallengeSaveData extends ChallengeBestRecord {
  history: ChallengeSaveRecord[];
}

export interface SavePayload {
  version: number;
  tutorialCompleted: boolean;
  free: FreeSaveData;
  challenge: ChallengeSaveData;
  settings: PersistedSettings;
}

interface LegacySavePayloadV1 {
  version?: number;
  credits?: number;
  jpProgressive?: number;
  highScore?: number;
  jpStep?: number;
  feverMode?: boolean;
  tutorialCompleted?: boolean;
  stats?: {
    totalInserted?: number;
    totalWon?: number;
    totalLost?: number;
    totalJackpots?: number;
    maxCombo?: number;
  };
  jpHistory?: JpHistoryRecord[];
  settings?: Partial<PersistedSettings>;
}

/**
 * localStorage を用いた v2 セーブ／ロード（v1 自動マイグレーション・破損フォールバック）管理クラス
 */
export class SaveManager {
  private debounceTimerId: number | null = null;
  private cachedPayload: SavePayload | null = null;

  /**
   * localStorage に v2 または v1 の有効なセーブデータが存在するか返す
   */
  public hasSavedData(): boolean {
    try {
      return (
        window.localStorage.getItem(SAVE_STORAGE_KEY_V2) !== null ||
        window.localStorage.getItem(SAVE_STORAGE_KEY_V1) !== null
      );
    } catch {
      return false;
    }
  }

  /**
   * デフォルトの初期 v2 セーブデータを返す
   */
  public createDefaultPayload(): SavePayload {
    return {
      version: SAVE_SCHEMA_VERSION,
      tutorialCompleted: false,
      free: {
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
        upgrades: {
          chuckerWidth: 0,
          pusherSpeed: 0,
          gutterNarrow: 0,
          ballUpgrade: 0,
          skillMastery: 0,
        },
      },
      challenge: {
        bestScore: 0,
        bestRank: '-',
        bestWonMedals: 0,
        playCount: 0,
        history: [],
      },
      settings: {
        soundEnabled: true,
        volume: CONFIG.AUDIO.DEFAULT_SE_VOLUME,
        bgmEnabled: true,
        bgmVolume: CONFIG.AUDIO.DEFAULT_BGM_VOLUME,
        audioDefaultVersion: AUDIO_DEFAULT_MIGRATION_VERSION,
        seEnabled: true,
        seVolume: CONFIG.AUDIO.DEFAULT_SE_VOLUME,
        quality: 'auto',
        autoSwing: false,
        autoDrop: false,
        shakeAndVibrateEnabled: true,
        effectCameraEnabled: true,
        firstPersonArmsEnabled: true,
      },
    };
  }

  /**
   * localStorage から v2 セーブデータを読み込む（v2 未存在時は v1 を自動マイグレーション）
   */
  public load(): SavePayload {
    const fallback = this.createDefaultPayload();
    try {
      const rawV2 = window.localStorage.getItem(SAVE_STORAGE_KEY_V2);
      if (rawV2) {
        const parsed = JSON.parse(rawV2) as Partial<SavePayload>;
        if (parsed && typeof parsed === 'object' && parsed.version === SAVE_SCHEMA_VERSION) {
          const normalized = this.normalizeV2Payload(parsed, fallback);
          this.cachedPayload = normalized;
          return normalized;
        }
      }

      // v1 セーブが存在する場合は v2 へ自動移行する
      const rawV1 = window.localStorage.getItem(SAVE_STORAGE_KEY_V1);
      if (rawV1) {
        const parsedV1 = JSON.parse(rawV1) as LegacySavePayloadV1;
        if (parsedV1 && typeof parsedV1 === 'object' && parsedV1.version === 1) {
          const migrated = this.migrateFromV1(parsedV1, fallback);
          this.cachedPayload = migrated;
          try {
            window.localStorage.setItem(SAVE_STORAGE_KEY_V2, JSON.stringify(migrated));
          } catch {
            // ignore
          }
          return migrated;
        }
      }

      this.cachedPayload = fallback;
      return fallback;
    } catch {
      this.cachedPayload = fallback;
      return fallback;
    }
  }

  /**
   * 読み込んだデータを GameState へ反映する（フリーモード状態・強化・チャレンジ記録）
   */
  public applyToGameState(payload: SavePayload, state: GameState): void {
    state.tutorialCompleted = payload.tutorialCompleted;
    state.credits = payload.free.credits;
    state.jpProgressive = payload.free.jpProgressive;
    state.highScore = Math.max(payload.free.highScore, payload.free.credits);
    state.jpStep = payload.free.jpStep;
    state.feverMode = payload.free.feverMode;
    state.totalInserted = payload.free.stats.totalInserted;
    state.totalWon = payload.free.stats.totalWon;
    state.totalLost = payload.free.stats.totalLost;
    state.totalJackpots = payload.free.stats.totalJackpots;
    state.maxCombo = payload.free.stats.maxCombo;
    state.jpHistory = [...payload.free.jpHistory];
    state.upgrades = { ...payload.free.upgrades };
    state.challengeRecord = {
      bestScore: payload.challenge.bestScore,
      bestRank: payload.challenge.bestRank,
      bestWonMedals: payload.challenge.bestWonMedals,
      playCount: payload.challenge.playCount,
    };
  }

  /**
   * 即時保存を実行する（coin_pusher_save_v2）
   */
  public saveNow(state: GameState, settings: PersistedSettings): void {
    if (this.debounceTimerId !== null) {
      window.clearTimeout(this.debounceTimerId);
      this.debounceTimerId = null;
    }

    const base = this.cachedPayload ?? this.createDefaultPayload();
    const freeBlock: FreeSaveData =
      state.activeMode === 'challenge'
        ? base.free
        : {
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
            upgrades: { ...state.upgrades },
          };

    const payload: SavePayload = {
      version: SAVE_SCHEMA_VERSION,
      tutorialCompleted: state.tutorialCompleted,
      free: freeBlock,
      challenge: {
        bestScore: state.challengeRecord.bestScore,
        bestRank: state.challengeRecord.bestRank,
        bestWonMedals: state.challengeRecord.bestWonMedals,
        playCount: state.challengeRecord.playCount,
        history: base.challenge.history.slice(0, 20),
      },
      settings: { ...settings },
    };

    this.cachedPayload = payload;
    try {
      window.localStorage.setItem(SAVE_STORAGE_KEY_V2, JSON.stringify(payload));
    } catch {
      // プライベートブラウズや容量制限時は無視してゲーム続行
    }
  }

  /**
   * チャレンジモード結果を記録し、自己ベスト更新なら true を返す（フリー領域は保持）
   */
  public recordChallengeResult(
    record: ChallengeSaveRecord,
    state: GameState,
    settings: PersistedSettings
  ): boolean {
    const base = this.cachedPayload ?? this.load();
    const isNewRecord = record.score > base.challenge.bestScore;
    if (isNewRecord) {
      base.challenge.bestScore = record.score;
      base.challenge.bestRank = record.rank;
    }
    if (record.wonMedals > base.challenge.bestWonMedals) {
      base.challenge.bestWonMedals = record.wonMedals;
    }
    base.challenge.playCount += 1;
    base.challenge.history.unshift(record);
    if (base.challenge.history.length > 20) {
      base.challenge.history.length = 20;
    }

    state.challengeRecord = {
      bestScore: base.challenge.bestScore,
      bestRank: base.challenge.bestRank,
      bestWonMedals: base.challenge.bestWonMedals,
      playCount: base.challenge.playCount,
    };

    this.cachedPayload = base;
    this.saveNow(state, settings);
    return isNewRecord;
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
   * セーブデータ（v2 / v1 両方）を削除し初期状態へ戻す
   */
  public resetAll(): SavePayload {
    try {
      window.localStorage.removeItem(SAVE_STORAGE_KEY_V2);
      window.localStorage.removeItem(SAVE_STORAGE_KEY_V1);
    } catch {
      // ignore
    }
    const fresh = this.createDefaultPayload();
    this.cachedPayload = fresh;
    return fresh;
  }

  private normalizeV2Payload(parsed: Partial<SavePayload>, fallback: SavePayload): SavePayload {
    const free = parsed.free ?? ({} as Partial<FreeSaveData>);
    const challenge = parsed.challenge ?? ({} as Partial<ChallengeSaveData>);
    const totalInserted = Math.floor(this.num(free.stats?.totalInserted, 0));
    const tutorialCompleted =
      typeof parsed.tutorialCompleted === 'boolean' ? parsed.tutorialCompleted : totalInserted > 0;

    return {
      version: SAVE_SCHEMA_VERSION,
      tutorialCompleted,
      free: {
        credits: Math.floor(this.num(free.credits, fallback.free.credits)),
        jpProgressive: Math.min(
          CONFIG.JP.MAX_PROGRESSIVE,
          this.num(free.jpProgressive, fallback.free.jpProgressive, CONFIG.JP.INITIAL_PROGRESSIVE)
        ),
        highScore: Math.floor(this.num(free.highScore, fallback.free.highScore)),
        jpStep: Math.min(
          CONFIG.BALL.STEPS_FOR_JP - 1,
          Math.floor(this.num(free.jpStep, 0))
        ),
        feverMode: Boolean(free.feverMode),
        stats: {
          totalInserted,
          totalWon: Math.floor(this.num(free.stats?.totalWon, 0)),
          totalLost: Math.floor(this.num(free.stats?.totalLost, 0)),
          totalJackpots: Math.floor(this.num(free.stats?.totalJackpots, 0)),
          maxCombo: Math.floor(this.num(free.stats?.maxCombo, 0)),
        },
        jpHistory: this.sanitizeJpHistory(free.jpHistory),
        upgrades: {
          chuckerWidth: this.clampLv(free.upgrades?.chuckerWidth),
          pusherSpeed: this.clampLv(free.upgrades?.pusherSpeed),
          gutterNarrow: this.clampLv(free.upgrades?.gutterNarrow),
          ballUpgrade: this.clampLv(free.upgrades?.ballUpgrade),
          skillMastery: this.clampLv(free.upgrades?.skillMastery),
        },
      },
      challenge: {
        bestScore: Math.floor(this.num(challenge.bestScore, 0)),
        bestRank: typeof challenge.bestRank === 'string' ? challenge.bestRank : '-',
        bestWonMedals: Math.floor(this.num(challenge.bestWonMedals, 0)),
        playCount: Math.floor(this.num(challenge.playCount, 0)),
        history: Array.isArray(challenge.history)
          ? challenge.history
              .filter(
                (item): item is ChallengeSaveRecord =>
                  Boolean(item) &&
                  typeof item.score === 'number' &&
                  typeof item.rank === 'string' &&
                  typeof item.wonMedals === 'number' &&
                  typeof item.timestamp === 'number'
              )
              .slice(0, 20)
          : [],
      },
      settings: this.normalizeSettings(parsed.settings),
    };
  }

  private migrateFromV1(v1: LegacySavePayloadV1, fallback: SavePayload): SavePayload {
    const totalInserted = Math.floor(this.num(v1.stats?.totalInserted, 0));
    const tutorialCompleted =
      typeof v1.tutorialCompleted === 'boolean' ? v1.tutorialCompleted : totalInserted > 0;

    return {
      version: SAVE_SCHEMA_VERSION,
      tutorialCompleted,
      free: {
        credits: Math.floor(this.num(v1.credits, fallback.free.credits)),
        jpProgressive: Math.min(
          CONFIG.JP.MAX_PROGRESSIVE,
          this.num(v1.jpProgressive, fallback.free.jpProgressive, CONFIG.JP.INITIAL_PROGRESSIVE)
        ),
        highScore: Math.floor(this.num(v1.highScore, fallback.free.highScore)),
        jpStep: Math.min(
          CONFIG.BALL.STEPS_FOR_JP - 1,
          Math.floor(this.num(v1.jpStep, 0))
        ),
        feverMode: Boolean(v1.feverMode),
        stats: {
          totalInserted,
          totalWon: Math.floor(this.num(v1.stats?.totalWon, 0)),
          totalLost: Math.floor(this.num(v1.stats?.totalLost, 0)),
          totalJackpots: Math.floor(this.num(v1.stats?.totalJackpots, 0)),
          maxCombo: Math.floor(this.num(v1.stats?.maxCombo, 0)),
        },
        jpHistory: this.sanitizeJpHistory(v1.jpHistory),
        upgrades: { ...fallback.free.upgrades },
      },
      challenge: { ...fallback.challenge, history: [] },
      settings: this.normalizeSettings(v1.settings),
    };
  }

  private normalizeSettings(rawSettings?: Partial<PersistedSettings>): PersistedSettings {
    const quality: QualityPreset =
      rawSettings?.quality === 'high' ||
      rawSettings?.quality === 'low' ||
      rawSettings?.quality === 'auto'
        ? rawSettings.quality
        : 'auto';

    const rawBgmVol = Math.min(
      1,
      Math.max(0, this.num(rawSettings?.bgmVolume, CONFIG.AUDIO.DEFAULT_BGM_VOLUME))
    );
    const rawSeVol = Math.min(
      1,
      Math.max(
        0,
        this.num(
          rawSettings?.seVolume,
          this.num(rawSettings?.volume, CONFIG.AUDIO.DEFAULT_SE_VOLUME)
        )
      )
    );

    const needsAudioMigration =
      rawSettings?.audioDefaultVersion !== AUDIO_DEFAULT_MIGRATION_VERSION;
    const migratedBgmVol =
      needsAudioMigration &&
      (Math.abs(rawBgmVol - 0.45) < 0.005 || Math.abs(rawBgmVol - 0.65) < 0.005)
        ? CONFIG.AUDIO.DEFAULT_BGM_VOLUME
        : rawBgmVol;
    const migratedSeVol =
      needsAudioMigration &&
      (Math.abs(rawSeVol - 0.7) < 0.005 || Math.abs(rawSeVol - 0.75) < 0.005)
        ? CONFIG.AUDIO.DEFAULT_SE_VOLUME
        : rawSeVol;

    return {
      soundEnabled: typeof rawSettings?.soundEnabled === 'boolean' ? rawSettings.soundEnabled : true,
      volume: migratedSeVol,
      bgmEnabled: typeof rawSettings?.bgmEnabled === 'boolean' ? rawSettings.bgmEnabled : true,
      bgmVolume: migratedBgmVol,
      audioDefaultVersion: AUDIO_DEFAULT_MIGRATION_VERSION,
      seEnabled: typeof rawSettings?.seEnabled === 'boolean' ? rawSettings.seEnabled : true,
      seVolume: migratedSeVol,
      quality,
      autoSwing: Boolean(rawSettings?.autoSwing),
      autoDrop: Boolean(rawSettings?.autoDrop),
      shakeAndVibrateEnabled:
        typeof rawSettings?.shakeAndVibrateEnabled === 'boolean'
          ? rawSettings.shakeAndVibrateEnabled
          : true,
      effectCameraEnabled:
        typeof rawSettings?.effectCameraEnabled === 'boolean'
          ? rawSettings.effectCameraEnabled
          : true,
      firstPersonArmsEnabled:
        typeof rawSettings?.firstPersonArmsEnabled === 'boolean'
          ? rawSettings.firstPersonArmsEnabled
          : true,
    };
  }

  private sanitizeJpHistory(raw: unknown): JpHistoryRecord[] {
    if (!Array.isArray(raw)) return [];
    return raw
      .filter(
        (item): item is JpHistoryRecord =>
          Boolean(item) &&
          typeof item.type === 'string' &&
          typeof item.amount === 'number' &&
          typeof item.timestamp === 'number'
      )
      .slice(0, 20);
  }

  private num(v: unknown, def: number, min = 0): number {
    return typeof v === 'number' && Number.isFinite(v) && v >= min ? v : def;
  }

  private clampLv(v: unknown): number {
    return Math.min(5, Math.max(0, Math.floor(this.num(v, 0))));
  }
}
