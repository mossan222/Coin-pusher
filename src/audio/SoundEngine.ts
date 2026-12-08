import { CONFIG, type DaipanPower } from '../core/Config.ts';
import {
  AudioAssetManager,
  type AudioAssetKey,
  type BgmAssetKey,
  type LoadedAudioAsset,
  type SeAssetKey,
} from './AudioAssetManager.ts';
import { BgmSynth, type BgmScene } from './BgmSynth.ts';
import { playRetroArcadeFanfare, type FanfarePlaybackHandle } from './RetroFanfareSynth.ts';

interface ExternalBgmTrack {
  readonly key: BgmAssetKey;
  readonly asset: LoadedAudioAsset;
  readonly source: AudioBufferSourceNode;
  readonly gain: GainNode;
  readonly startedAtCtxTime: number;
  readonly loopFadeSec: number;
  readonly loopDelaySec: number;
  readonly sessionId: number;
}

interface ExternalSeOptions {
  gain?: number;
  rateMin?: number;
  rateMax?: number;
  priority?: boolean;
  onHandle?: (handle: { stop: (fadeSec?: number) => void }) => void;
}

const SCENE_TO_BGM_KEY: Record<BgmScene, BgmAssetKey> = {
  normal: 'bgm_normal',
  fever: 'bgm_fever',
  jackpot: 'bgm_jp',
};

/**
 * Web Audio API による AI 生成 MP3（自動トリミング／ノーマライズ／シームレスループ）対応・
 * シンセ自動フォールバック付きサウンドエンジン
 */
export class SoundEngine {
  private readonly assetManager = new AudioAssetManager();

  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private masterCompressor: DynamicsCompressorNode | null = null;
  private seGain: GainNode | null = null;
  private bgmGain: GainNode | null = null;
  private bgmDuckGain: GainNode | null = null;
  private bgmSynth: BgmSynth | null = null;
  private noiseBuffer: AudioBuffer | null = null;

  private activeExternalBgm: ExternalBgmTrack | null = null;
  private externalBgmSessionId = 0;
  private loopTimerId: number | null = null;
  private pausedLoopRemainingSec: number | null = null;
  private synthPauseTimerId: number | null = null;
  private activeBlackoutStop: (() => void) | null = null;
  private activeFanfare: FanfarePlaybackHandle | null = null;
  private activeExternalFanfareStop: ((fadeSec?: number) => void) | null = null;
  private onAssetsUpdatedHandler: (() => void) | null = null;

  private muted = false;
  private bgmEnabled = true;
  private bgmVolume: number = CONFIG.AUDIO.DEFAULT_BGM_VOLUME;
  private seEnabled = true;
  private seVolume: number = CONFIG.AUDIO.DEFAULT_SE_VOLUME;
  private currentBgmScene: BgmScene = 'normal';
  private unlocked = false;
  private backgroundSuspended = false;

  private activeVoices = 0;
  private lastClinkMs = 0;

  /**
   * 外部音源ロード完了時の通知コールバックを設定する
   */
  public setAssetsUpdatedHandler(handler: () => void): void {
    this.onAssetsUpdatedHandler = handler;
  }

  /**
   * 読み込み済みの外部音源数を返す
   */
  public getLoadedAudioCount(): number {
    return this.assetManager.getLoadedKeys().length;
  }

  /**
   * 読み込み済みの外部音源キー一覧を返す
   */
  public getLoadedAudioKeys(): AudioAssetKey[] {
    return this.assetManager.getLoadedKeys();
  }

  /**
   * 全体ミュート状態を返す
   */
  public isMuted(): boolean {
    return this.muted;
  }

  /**
   * BGM の有効状態を返す
   */
  public isBgmEnabled(): boolean {
    return this.bgmEnabled;
  }

  /**
   * BGM 音量（0.0 〜 1.0）を返す
   */
  public getBgmVolume(): number {
    return this.bgmVolume;
  }

  /**
   * SE の有効状態を返す
   */
  public isSeEnabled(): boolean {
    return this.seEnabled;
  }

  /**
   * SE 音量（0.0 〜 1.0）を返す
   */
  public getSeVolume(): number {
    return this.seVolume;
  }

  /**
   * 現在の BGM シーンを返す
   */
  public getBgmScene(): BgmScene {
    return this.currentBgmScene;
  }

  /**
   * 初回ユーザー操作時に AudioContext を初期化・アンロックし、
   * 外部音源読み込み（波形自動補正付き）とループ BGM 再生を開始する
   */
  public unlock(): void {
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;

      this.ctx = new AudioCtx();
      this.masterGain = this.ctx.createGain();
      this.masterCompressor = this.ctx.createDynamicsCompressor();
      this.seGain = this.ctx.createGain();
      this.bgmGain = this.ctx.createGain();
      this.bgmDuckGain = this.ctx.createGain();

      // マスター段にダイナミクスコンプレッサーを配置し、大量払い出し時も音割れを防止
      this.masterCompressor.threshold.value = -4;
      this.masterCompressor.knee.value = 12;
      this.masterCompressor.ratio.value = 10;
      this.masterCompressor.attack.value = 0.003;
      this.masterCompressor.release.value = 0.15;

      this.seGain.connect(this.masterGain);
      this.bgmDuckGain.connect(this.bgmGain);
      this.bgmGain.connect(this.masterGain);
      this.masterGain.connect(this.masterCompressor);
      this.masterCompressor.connect(this.ctx.destination);

      this.noiseBuffer = this.createNoiseBuffer(this.ctx);
      this.bgmSynth = new BgmSynth(this.ctx, this.bgmDuckGain, this.noiseBuffer);
      this.bgmSynth.setScene(this.currentBgmScene);

      this.ctx.onstatechange = () => {
        this.syncDebugDataset();
      };

      this.applyGains();

      // public/audio/ に実在する外部音源を非同期デコード・波形解析し、該当シーンなら自動切替
      void this.assetManager.preloadAll(this.ctx, (loadedKey) => {
        if (loadedKey === SCENE_TO_BGM_KEY[this.currentBgmScene]) {
          this.updateBgmPlayback();
        }
        this.syncDebugDataset();
        this.onAssetsUpdatedHandler?.();
      });
    }

    this.unlocked = true;
    this.backgroundSuspended = false;

    if (this.ctx.state === 'suspended' && !document.hidden) {
      void this.ctx.resume().then(() => this.syncDebugDataset());
    }
    if (!document.hidden) {
      this.updateBgmPlayback();
    }
    this.syncDebugDataset();
  }

  /**
   * 全体ミュート状態を切り替える
   */
  public toggleMute(): boolean {
    this.setMuted(!this.muted);
    return this.muted;
  }

  /**
   * 全体ミュートを設定する
   */
  public setMuted(muted: boolean): void {
    this.muted = muted;
    this.applyGains();
  }

  /**
   * BGM の個別 ON/OFF を設定する
   */
  public setBgmEnabled(enabled: boolean): void {
    this.bgmEnabled = enabled;
    this.applyGains();
  }

  /**
   * BGM 音量（0.0 〜 1.0）を設定する
   */
  public setBgmVolume(nextVolume: number, autoEnable = true): void {
    this.bgmVolume = Math.max(0, Math.min(1, nextVolume));
    if (autoEnable && this.bgmVolume > 0 && !this.bgmEnabled) {
      this.bgmEnabled = true;
    }
    this.applyGains();
  }

  /**
   * SE の個別 ON/OFF を設定する
   */
  public setSeEnabled(enabled: boolean): void {
    this.seEnabled = enabled;
    this.applyGains();
  }

  /**
   * SE 音量（0.0 〜 1.0）を設定する
   */
  public setSeVolume(nextVolume: number, autoEnable = true): void {
    this.seVolume = Math.max(0, Math.min(1, nextVolume));
    if (autoEnable && this.seVolume > 0 && !this.seEnabled) {
      this.seEnabled = true;
    }
    this.applyGains();
  }

  /**
   * BGM シーン（通常・確変・JP）を切り替える（1.0〜1.5秒のクロスフェード遷移対応）
   */
  public setBgmScene(scene: BgmScene): void {
    if (this.currentBgmScene === scene) return;
    this.currentBgmScene = scene;
    if (this.unlocked && !this.backgroundSuspended && !document.hidden) {
      this.updateBgmPlayback();
    } else {
      this.bgmSynth?.setScene(scene);
    }
    this.syncDebugDataset();
  }

  /**
   * BGM のダッキング倍率（0.0 〜 1.0）を設定する（immediate=true で即ミュート）
   */
  public setBgmDuckLevel(level: number, immediate = false): void {
    const clamped = Math.max(0, Math.min(1, level));
    if (this.ctx && this.bgmDuckGain) {
      const t = this.ctx.currentTime;
      this.bgmDuckGain.gain.cancelScheduledValues(t);
      if (immediate) {
        this.bgmDuckGain.gain.setValueAtTime(clamped, t);
      } else {
        this.bgmDuckGain.gain.setTargetAtTime(clamped, t, 0.05);
      }
    }
  }

  /**
   * ブラックアウト演出中の BGM 一時ダッキングを設定する（外部・シンセ共通）
   */
  public setBgmDucked(ducked: boolean): void {
    this.setBgmDuckLevel(ducked ? 0.0 : 1.0, ducked);
  }

  /**
   * タブ非アクティブ・スリープ時に AudioContext・シンセ・外部ループ予約タイマーを一時停止する
   */
  public suspendForBackground(): void {
    this.backgroundSuspended = true;
    this.bgmSynth?.pause();

    if (this.loopTimerId !== null) {
      window.clearTimeout(this.loopTimerId);
      this.loopTimerId = null;
    }
    if (this.activeExternalBgm && this.ctx) {
      const elapsed = Math.max(0, this.ctx.currentTime - this.activeExternalBgm.startedAtCtxTime);
      this.pausedLoopRemainingSec = Math.max(
        0.05,
        this.activeExternalBgm.loopDelaySec - elapsed
      );
    }

    if (this.ctx && this.ctx.state === 'running') {
      void this.ctx.suspend().then(() => this.syncDebugDataset());
    } else {
      this.syncDebugDataset();
    }
  }

  /**
   * 画面復帰時に AudioContext と BGM（シームレスループタイマー含む）を再開する
   */
  public resumeFromBackground(): void {
    if (!this.backgroundSuspended || !this.unlocked || document.hidden) return;
    this.backgroundSuspended = false;

    const resumePlayback = (): void => {
      const targetKey = SCENE_TO_BGM_KEY[this.currentBgmScene];
      if (
        this.activeExternalBgm &&
        this.activeExternalBgm.key === targetKey &&
        this.pausedLoopRemainingSec !== null
      ) {
        const remaining = this.pausedLoopRemainingSec;
        this.pausedLoopRemainingSec = null;
        this.scheduleNextLoop(remaining, this.activeExternalBgm.sessionId);
      } else {
        this.pausedLoopRemainingSec = null;
        this.updateBgmPlayback();
      }
      this.syncDebugDataset();
    };

    if (this.ctx && this.ctx.state === 'suspended') {
      void this.ctx.resume().then(resumePlayback);
    } else {
      resumePlayback();
    }
  }

  /**
   * メダル投入音を再生する（se_coin_drop があれば無音トリム＋ノーマライズ＋0.92〜1.08ピッチ揺らぎ）
   */
  public playInsert(): void {
    if (
      this.playExternalSe('se_coin_drop', {
        gain: 0.72,
        rateMin: 0.92,
        rateMax: 1.08,
        priority: false,
      })
    ) {
      return;
    }
    if (!this.canPlay(false)) return;
    const ctx = this.ctx!;
    const t = ctx.currentTime;

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(1780, t);
    osc.frequency.exponentialRampToValueAtTime(860, t + 0.045);

    gain.gain.setValueAtTime(0.16, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.05);

    osc.connect(gain);
    gain.connect(this.seGain!);
    this.trackVoice(osc, t, 0.055);
  }

  /**
   * メダル同士／壁との金属衝突音（se_coin_hit があれば 0.92〜1.08 ランダムピッチで再生）
   */
  public playMedalClink(): void {
    const nowMs = performance.now();
    if (nowMs - this.lastClinkMs < CONFIG.AUDIO.CLINK_COOLDOWN_MS) return;

    if (this.assetManager.getAsset('se_coin_hit')) {
      this.lastClinkMs = nowMs;
      this.playExternalSe('se_coin_hit', {
        gain: 0.46,
        rateMin: 0.92,
        rateMax: 1.08,
        priority: false,
      });
      return;
    }

    if (!this.canPlay(false)) return;

    this.lastClinkMs = nowMs;
    const ctx = this.ctx!;
    const t = ctx.currentTime;
    const pitchJitter = 0.92 + Math.random() * 0.16;

    const freqs = [2350, 3820];
    for (const baseFreq of freqs) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(baseFreq * pitchJitter, t);

      gain.gain.setValueAtTime(0.045, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.045);

      osc.connect(gain);
      gain.connect(this.seGain!);
      this.trackVoice(osc, t, 0.05);
    }
  }

  /**
   * メダル獲得音（se_coin_win があれば 0.92〜1.08 ランダムピッチで再生）
   */
  public playWin(combo: number): void {
    if (
      this.playExternalSe('se_coin_win', {
        gain: 0.72,
        rateMin: 0.92,
        rateMax: 1.08,
        priority: false,
      })
    ) {
      return;
    }

    if (!this.canPlay(false)) return;
    const ctx = this.ctx!;
    const t = ctx.currentTime;

    const step = Math.min(Math.max(combo - 1, 0), 14);
    const freq = 1046.5 * Math.pow(2, step / 12);

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(freq, t);
    osc.frequency.setValueAtTime(freq * 1.25, t + 0.04);

    gain.gain.setValueAtTime(0.18, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.14);

    osc.connect(gain);
    gain.connect(this.seGain!);
    this.trackVoice(osc, t, 0.15);
  }

  /**
   * チャッカー通過音（se_chucker があれば優先使用）
   */
  public playChucker(): void {
    if (this.playExternalSe('se_chucker', { gain: 0.82, priority: true })) return;
    if (!this.canPlay(true)) return;
    const ctx = this.ctx!;
    const t = ctx.currentTime;

    const notes = [880, 1318.5];
    notes.forEach((freq, idx) => {
      const start = t + idx * 0.055;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, start);

      gain.gain.setValueAtTime(0.2, start);
      gain.gain.exponentialRampToValueAtTime(0.001, start + 0.11);

      osc.connect(gain);
      gain.connect(this.seGain!);
      this.trackVoice(osc, start, 0.12);
    });
  }

  /**
   * スロット回転中のクリック音（se_slot_spin があれば優先使用）
   */
  public playReelTick(): void {
    if (this.playExternalSe('se_slot_spin', { gain: 0.45, priority: false })) return;
    if (!this.canPlay(false)) return;
    const ctx = this.ctx!;
    const t = ctx.currentTime;

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'square';
    osc.frequency.setValueAtTime(720, t);
    osc.frequency.exponentialRampToValueAtTime(320, t + 0.018);

    gain.gain.setValueAtTime(0.045, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.02);

    osc.connect(gain);
    gain.connect(this.seGain!);
    this.trackVoice(osc, t, 0.025);
  }

  /**
   * リール停止ロック音（se_slot_stop があれば優先使用）
   */
  public playReelStop(reelIndex: 0 | 1 | 2): void {
    if (this.playExternalSe('se_slot_stop', { gain: 0.8, priority: true })) return;
    if (!this.canPlay(true)) return;
    const ctx = this.ctx!;
    const t = ctx.currentTime;

    const base = reelIndex === 1 ? 330 : 240 + reelIndex * 30;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(base * 1.5, t);
    osc.frequency.exponentialRampToValueAtTime(base, t + 0.06);

    gain.gain.setValueAtTime(0.22, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.085);

    osc.connect(gain);
    gain.connect(this.seGain!);
    this.trackVoice(osc, t, 0.09);
  }

  /**
   * リーチ緊張スイープ音
   */
  public playReach(): void {
    if (!this.canPlay(true)) return;
    const ctx = this.ctx!;
    const t = ctx.currentTime;

    const osc = ctx.createOscillator();
    const filter = ctx.createBiquadFilter();
    const gain = ctx.createGain();

    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(260, t);
    osc.frequency.exponentialRampToValueAtTime(780, t + 0.55);

    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(900, t);
    filter.frequency.exponentialRampToValueAtTime(2600, t + 0.55);

    gain.gain.setValueAtTime(0.14, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.58);

    osc.connect(filter);
    filter.connect(gain);
    gain.connect(this.seGain!);
    this.trackVoice(osc, t, 0.6);
  }

  /**
   * ブラックアウト時の衝撃音＋3.2秒の暗転用緊張重低音ドローン（se_blackout があれば優先使用）
   */
  public playBlackout(): void {
    this.activeBlackoutStop?.();
    this.activeBlackoutStop = null;

    if (this.playExternalSe('se_blackout', { gain: 0.95, priority: true })) return;
    if (!this.canPlay(true)) return;
    const ctx = this.ctx!;
    const t = ctx.currentTime;

    if (this.noiseBuffer) {
      const noise = ctx.createBufferSource();
      noise.buffer = this.noiseBuffer;
      const hp = ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.setValueAtTime(2200, t);
      const nGain = ctx.createGain();
      nGain.gain.setValueAtTime(0.32, t);
      nGain.gain.exponentialRampToValueAtTime(0.001, t + 0.05);

      noise.connect(hp);
      hp.connect(nGain);
      nGain.connect(this.seGain!);
      this.trackVoice(noise, t, 0.055);
    }

    // 1. 瞬間のサブベースドロップ
    const sub = ctx.createOscillator();
    const subGain = ctx.createGain();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(132, t);
    sub.frequency.exponentialRampToValueAtTime(34, t + 0.65);

    subGain.gain.setValueAtTime(0.48, t);
    subGain.gain.exponentialRampToValueAtTime(0.001, t + 0.72);

    sub.connect(subGain);
    subGain.connect(this.seGain!);
    this.trackVoice(sub, t, 0.74);

    // 2. 暗転の溜め（0.35s〜3.15s）を引っ張る緊張重低音ドローン＋鼓動トレモロ
    const droneOsc = ctx.createOscillator();
    const droneLfo = ctx.createOscillator();
    const droneLfoDepth = ctx.createGain();
    const droneBus = ctx.createGain();

    droneOsc.type = 'sine';
    droneOsc.frequency.setValueAtTime(44, t + 0.35);
    droneOsc.frequency.linearRampToValueAtTime(55, t + 3.1);

    droneLfo.type = 'sine';
    droneLfo.frequency.setValueAtTime(2.4, t + 0.35);
    droneLfoDepth.gain.setValueAtTime(0.06, t + 0.35);
    droneLfo.connect(droneLfoDepth);
    droneLfoDepth.connect(droneBus.gain);

    droneBus.gain.setValueAtTime(0.0001, t + 0.35);
    droneBus.gain.linearRampToValueAtTime(0.22, t + 0.65);
    droneBus.gain.setValueAtTime(0.24, t + 2.55);
    droneBus.gain.exponentialRampToValueAtTime(0.0001, t + 3.15);

    droneOsc.connect(droneBus);
    droneBus.connect(this.seGain!);

    droneOsc.start(t + 0.35);
    droneLfo.start(t + 0.35);
    droneOsc.stop(t + 3.18);
    droneLfo.stop(t + 3.18);

    this.activeBlackoutStop = () => {
      try {
        droneOsc.stop();
        droneLfo.stop();
        droneBus.disconnect();
      } catch {
        // ignore
      }
    };
  }

  /**
   * 再生中のファンファーレ（シンセ／外部音源）を安全に停止する
   */
  public stopFanfare(fadeSec = 0.03): void {
    this.activeFanfare?.stop(fadeSec);
    this.activeFanfare = null;
    this.activeExternalFanfareStop?.(fadeSec);
    this.activeExternalFanfareStop = null;
  }

  /**
   * 当選・確変突入・JP ファンファーレ
   * （se_fanfare.mp3 が配置されていれば優先再生、未配置時は 90年代レトロアーケード風約 5.5 秒ファンファーレ）
   */
  public playFanfare(isSuper: boolean): void {
    this.stopFanfare(0.03);
    if (
      this.playExternalSe('se_fanfare', {
        gain: 0.9,
        priority: true,
        onHandle: (handle) => {
          this.activeExternalFanfareStop = handle.stop;
        },
      })
    ) {
      return;
    }
    if (!this.canPlay(true)) return;
    this.activeFanfare = playRetroArcadeFanfare(this.ctx!, this.seGain!, isSuper);
  }

  /**
   * ルーレット境界ピン弾き音を再生する
   */
  public playRouletteTick(): void {
    if (!this.canPlay(true)) return;
    const ctx = this.ctx!;
    const t = ctx.currentTime;

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(1400, t);
    osc.frequency.exponentialRampToValueAtTime(520, t + 0.025);

    gain.gain.setValueAtTime(0.18, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.03);

    osc.connect(gain);
    gain.connect(this.seGain!);
    this.trackVoice(osc, t, 0.035);
  }

  /**
   * ジャスト投入成功時の澄んだクリスタルチャイムを再生する
   */
  public playJustInsert(): void {
    if (!this.canPlay(true)) return;
    const ctx = this.ctx!;
    const t = ctx.currentTime;

    const notes = [1318.5, 1975.5];
    notes.forEach((freq, idx) => {
      const start = t + idx * 0.045;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, start);

      gain.gain.setValueAtTime(0.18, start);
      gain.gain.exponentialRampToValueAtTime(0.001, start + 0.14);

      osc.connect(gain);
      gain.connect(this.seGain!);
      this.trackVoice(osc, start, 0.15);
    });
  }

  /**
   * ヘビーメダル発射時の重厚なインパクト音を再生する
   */
  public playHeavyInsert(): void {
    if (!this.canPlay(true)) return;
    const ctx = this.ctx!;
    const t = ctx.currentTime;

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(320, t);
    osc.frequency.exponentialRampToValueAtTime(110, t + 0.12);

    gain.gain.setValueAtTime(0.26, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.13);

    osc.connect(gain);
    gain.connect(this.seGain!);
    this.trackVoice(osc, t, 0.14);
  }

  /**
   * 保留レベル昇格時の上昇SEを再生する
   */
  public playStockUpgrade(level: 2 | 3 | 4): void {
    if (!this.canPlay(true)) return;
    const ctx = this.ctx!;
    const t = ctx.currentTime;

    const base = level === 4 ? 1046.5 : level === 3 ? 880 : 740;
    const notes = [base, base * 1.25, base * 1.5];
    notes.forEach((freq, idx) => {
      const start = t + idx * 0.04;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, start);

      gain.gain.setValueAtTime(0.16, start);
      gain.gain.exponentialRampToValueAtTime(0.001, start + 0.11);

      osc.connect(gain);
      gain.connect(this.seGain!);
      this.trackVoice(osc, start, 0.12);
    });
  }

  /**
   * チルト（台揺らし）時の重い衝撃音を再生する
   */
  public playTiltNudge(): void {
    this.playDaipan('light');
  }

  /**
   * 台パン（軽／強）ヒット時の重低音「ドンッ！」衝撃音を再生する
   */
  public playDaipan(power: DaipanPower): void {
    const rate = power === 'heavy' ? 0.85 : 1.05;
    if (
      this.playExternalSe('se_daipan', {
        gain: power === 'heavy' ? 0.95 : 0.72,
        rateMin: rate,
        rateMax: rate,
        priority: true,
      })
    ) {
      return;
    }

    if (!this.canPlay(true)) return;
    const ctx = this.ctx!;
    const t = ctx.currentTime;
    const isHeavy = power === 'heavy';

    // 超低域サイン波ピッチドロップ
    const sub = ctx.createOscillator();
    const subGain = ctx.createGain();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(isHeavy ? 150 : 140, t);
    sub.frequency.exponentialRampToValueAtTime(isHeavy ? 32 : 38, t + (isHeavy ? 0.26 : 0.16));
    subGain.gain.setValueAtTime(isHeavy ? 0.65 : 0.48, t);
    subGain.gain.exponentialRampToValueAtTime(0.001, t + (isHeavy ? 0.27 : 0.17));
    sub.connect(subGain);
    subGain.connect(this.seGain!);
    this.trackVoice(sub, t, isHeavy ? 0.28 : 0.18);

    // ローパスノイズ打撃音
    if (this.noiseBuffer) {
      const noise = ctx.createBufferSource();
      noise.buffer = this.noiseBuffer;
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(isHeavy ? 680 : 520, t);
      lp.frequency.exponentialRampToValueAtTime(140, t + (isHeavy ? 0.16 : 0.10));
      const nGain = ctx.createGain();
      nGain.gain.setValueAtTime(isHeavy ? 0.42 : 0.28, t);
      nGain.gain.exponentialRampToValueAtTime(0.001, t + (isHeavy ? 0.17 : 0.11));
      noise.connect(lp);
      lp.connect(nGain);
      nGain.connect(this.seGain!);
      this.trackVoice(noise, t, isHeavy ? 0.18 : 0.12);
    }

    // 筐体金属共鳴（310Hz バンドパス）
    const res = ctx.createOscillator();
    const bp = ctx.createBiquadFilter();
    const resGain = ctx.createGain();
    res.type = 'triangle';
    res.frequency.setValueAtTime(310, t);
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(310, t);
    bp.Q.setValueAtTime(4.5, t);
    resGain.gain.setValueAtTime(isHeavy ? 0.28 : 0.18, t);
    resGain.gain.exponentialRampToValueAtTime(0.001, t + (isHeavy ? 0.28 : 0.18));
    res.connect(bp);
    bp.connect(resGain);
    resGain.connect(this.seGain!);
    this.trackVoice(res, t, isHeavy ? 0.29 : 0.19);
  }

  /**
   * TILT 警告発動時の警報ブザー音を再生する
   */
  public playTiltAlarm(): void {
    if (!this.canPlay(true)) return;
    const ctx = this.ctx!;
    const t = ctx.currentTime;

    [0, 0.18, 0.36].forEach((offset) => {
      const start = t + offset;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(540, start);
      osc.frequency.setValueAtTime(380, start + 0.06);

      gain.gain.setValueAtTime(0.18, start);
      gain.gain.exponentialRampToValueAtTime(0.001, start + 0.13);

      osc.connect(gain);
      gain.connect(this.seGain!);
      this.trackVoice(osc, start, 0.14);
    });
  }

  /**
   * ボムボール爆発時の重厚な爆発音を再生する
   */
  public playBombExplode(): void {
    if (!this.canPlay(true)) return;
    const ctx = this.ctx!;
    const t = ctx.currentTime;

    const sub = ctx.createOscillator();
    const subGain = ctx.createGain();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(140, t);
    sub.frequency.exponentialRampToValueAtTime(32, t + 0.34);
    subGain.gain.setValueAtTime(0.45, t);
    subGain.gain.exponentialRampToValueAtTime(0.001, t + 0.36);
    sub.connect(subGain);
    subGain.connect(this.seGain!);
    this.trackVoice(sub, t, 0.38);

    if (this.noiseBuffer) {
      const noise = ctx.createBufferSource();
      noise.buffer = this.noiseBuffer;
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(1200, t);
      lp.frequency.exponentialRampToValueAtTime(220, t + 0.28);
      const nGain = ctx.createGain();
      nGain.gain.setValueAtTime(0.32, t);
      nGain.gain.exponentialRampToValueAtTime(0.001, t + 0.30);
      noise.connect(lp);
      lp.connect(nGain);
      nGain.connect(this.seGain!);
      this.trackVoice(noise, t, 0.32);
    }
  }

  /**
   * 釘ゾーン的当てヒット音を再生する（1〜5打目で上昇）
   */
  public playTargetHit(count: number): void {
    if (!this.canPlay(true)) return;
    const ctx = this.ctx!;
    const t = ctx.currentTime;

    const step = Math.max(0, Math.min(4, count - 1));
    const freq = 660 * Math.pow(2, (step * 2) / 12);
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq, t);
    osc.frequency.exponentialRampToValueAtTime(freq * 1.25, t + 0.08);

    gain.gain.setValueAtTime(0.2, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.11);

    osc.connect(gain);
    gain.connect(this.seGain!);
    this.trackVoice(osc, t, 0.12);
  }

  /**
   * ガターガード発動時のシャッター展開音を再生する
   */
  public playGuardActivate(): void {
    if (!this.canPlay(true)) return;
    const ctx = this.ctx!;
    const t = ctx.currentTime;

    [440, 659.25, 880].forEach((freq, idx) => {
      const start = t + idx * 0.04;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, start);
      gain.gain.setValueAtTime(0.18, start);
      gain.gain.exponentialRampToValueAtTime(0.001, start + 0.14);
      osc.connect(gain);
      gain.connect(this.seGain!);
      this.trackVoice(osc, start, 0.15);
    });
  }

  /**
   * 特殊ボール獲得時の華やかなチャイム音を再生する
   */
  public playBallWon(): void {
    if (!this.canPlay(true)) return;
    const ctx = this.ctx!;
    const t = ctx.currentTime;

    const notes = [659.25, 880, 1174.66, 1567.98];
    notes.forEach((freq, idx) => {
      const start = t + idx * 0.06;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, start);

      gain.gain.setValueAtTime(0.2, start);
      gain.gain.exponentialRampToValueAtTime(0.001, start + 0.22);

      osc.connect(gain);
      gain.connect(this.seGain!);
      this.trackVoice(osc, start, 0.24);
    });
  }

  /**
   * AudioContext・外部 BGM ソース・タイマー・シンセを破棄する
   */
  public dispose(): void {
    this.clearLoopTimer();
    if (this.synthPauseTimerId !== null) {
      window.clearTimeout(this.synthPauseTimerId);
      this.synthPauseTimerId = null;
    }
    this.activeBlackoutStop?.();
    this.activeBlackoutStop = null;
    this.stopFanfare(0);
    this.externalBgmSessionId += 1;
    this.stopExternalBgm(0);
    this.bgmSynth?.dispose();
    this.bgmSynth = null;
    if (this.ctx) {
      void this.ctx.close();
      this.ctx = null;
    }
  }

  /**
   * 現在の BGM シーンに応じて外部音源またはシンセを 1.2s クロスフェードで切り替える
   */
  private updateBgmPlayback(): void {
    if (!this.ctx || !this.bgmDuckGain) return;

    const sceneFadeSec = CONFIG.AUDIO.BGM_SCENE_CROSSFADE_SEC;
    const targetKey = SCENE_TO_BGM_KEY[this.currentBgmScene];
    const extAsset = this.assetManager.getAsset(targetKey);

    if (extAsset) {
      if (this.activeExternalBgm?.key === targetKey) {
        return;
      }

      this.clearLoopTimer();
      this.stopExternalBgm(sceneFadeSec);
      this.externalBgmSessionId += 1;
      const sessionId = this.externalBgmSessionId;

      if (this.synthPauseTimerId !== null) {
        window.clearTimeout(this.synthPauseTimerId);
      }
      if (this.bgmSynth?.isPlaying()) {
        this.bgmSynth.setExternalMix(0, sceneFadeSec * 0.85);
        this.synthPauseTimerId = window.setTimeout(() => {
          this.synthPauseTimerId = null;
          if (this.activeExternalBgm) {
            this.bgmSynth?.pause();
          }
        }, Math.round(sceneFadeSec * 900));
      }

      this.spawnExternalBgmTrack(extAsset, sceneFadeSec, sessionId);
      this.syncDebugDataset();
      return;
    }

    // 外部音源が未配置ならシンセ BGM へ 1.2s クロスフェードでフォールバック
    this.clearLoopTimer();
    this.externalBgmSessionId += 1;
    if (this.synthPauseTimerId !== null) {
      window.clearTimeout(this.synthPauseTimerId);
      this.synthPauseTimerId = null;
    }
    this.stopExternalBgm(sceneFadeSec);

    if (this.bgmSynth) {
      this.bgmSynth.setScene(this.currentBgmScene);
      if (!this.bgmSynth.isPlaying()) {
        this.bgmSynth.start();
      } else {
        this.bgmSynth.resume();
      }
      this.bgmSynth.setExternalMix(1, sceneFadeSec * 0.85);
    }
    this.syncDebugDataset();
  }

  /**
   * 外部 BGM を無音トリミング位置から開始し、末尾手前で次周回へシームレス・クロスフェード接続する
   */
  private spawnExternalBgmTrack(
    asset: LoadedAudioAsset,
    fadeInSec: number,
    sessionId: number
  ): void {
    if (!this.ctx || !this.bgmDuckGain) return;

    const t = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = asset.buffer;
    src.loop = false;

    const fadeGain = this.ctx.createGain();
    fadeGain.gain.setValueAtTime(0.0001, t);
    fadeGain.gain.linearRampToValueAtTime(asset.normalizeGain, t + Math.max(0.05, fadeInSec));

    src.connect(fadeGain);
    fadeGain.connect(this.bgmDuckGain);

    // 先頭無音をスキップして開始し、有効終端直後に安全停止
    src.start(t, asset.trimStartSec);
    src.stop(t + asset.effectiveDurationSec + 0.08);

    const targetLoopFade = CONFIG.AUDIO.BGM_LOOP_CROSSFADE_SEC;
    const loopFadeSec =
      asset.effectiveDurationSec >= 8.0
        ? targetLoopFade
        : Math.max(0.08, Math.min(targetLoopFade, asset.effectiveDurationSec * 0.35));
    const loopDelaySec = Math.max(0.08, asset.effectiveDurationSec - loopFadeSec);

    this.activeExternalBgm = {
      key: asset.key as BgmAssetKey,
      asset,
      source: src,
      gain: fadeGain,
      startedAtCtxTime: t,
      loopFadeSec,
      loopDelaySec,
      sessionId,
    };

    this.scheduleNextLoop(loopDelaySec, sessionId);
  }

  private scheduleNextLoop(delaySec: number, sessionId: number): void {
    this.clearLoopTimer();
    this.loopTimerId = window.setTimeout(() => {
      this.loopTimerId = null;
      const current = this.activeExternalBgm;
      if (
        !current ||
        current.sessionId !== sessionId ||
        this.backgroundSuspended ||
        document.hidden
      ) {
        return;
      }

      const fade = current.loopFadeSec;
      const asset = current.asset;
      this.stopExternalBgm(fade);
      this.spawnExternalBgmTrack(asset, fade, sessionId);
    }, Math.round(delaySec * 1000));
  }

  private clearLoopTimer(): void {
    if (this.loopTimerId !== null) {
      window.clearTimeout(this.loopTimerId);
      this.loopTimerId = null;
    }
  }

  /**
   * 再生中の外部 BGM をフェードアウトして停止する
   */
  private stopExternalBgm(fadeSec: number): void {
    const prev = this.activeExternalBgm;
    if (!prev || !this.ctx) {
      this.activeExternalBgm = null;
      return;
    }
    this.activeExternalBgm = null;

    const t = this.ctx.currentTime;
    try {
      prev.gain.gain.cancelScheduledValues(t);
      prev.gain.gain.setValueAtTime(prev.gain.gain.value, t);
      if (fadeSec > 0) {
        prev.gain.gain.linearRampToValueAtTime(0.0001, t + fadeSec);
        prev.source.stop(t + fadeSec + 0.04);
      } else {
        prev.source.stop(t);
      }
    } catch {
      // すでに停止済みなら無視
    }
    window.setTimeout(() => {
      try {
        prev.source.disconnect();
        prev.gain.disconnect();
      } catch {
        // ignore
      }
    }, Math.ceil((fadeSec + 0.12) * 1000));
  }

  /**
   * 外部 SE を無音トリム・自動ノーマライズ・ランダムピッチ・ボイス制限付きで再生する
   * @returns 外部音源パスで処理完了したら true、未配置なら false
   */
  private playExternalSe(key: SeAssetKey, opts: ExternalSeOptions = {}): boolean {
    const asset = this.assetManager.getAsset(key);
    if (!asset) return false;

    const priority = opts.priority ?? false;
    if (!this.canPlay(priority)) {
      return true;
    }

    const ctx = this.ctx!;
    const t = ctx.currentTime;
    const rateMin = opts.rateMin ?? 1.0;
    const rateMax = opts.rateMax ?? 1.0;
    const rate = rateMin === rateMax ? rateMin : rateMin + Math.random() * (rateMax - rateMin);

    const src = ctx.createBufferSource();
    src.buffer = asset.buffer;
    src.playbackRate.setValueAtTime(rate, t);

    const gain = ctx.createGain();
    const targetGain = (opts.gain ?? 0.8) * asset.normalizeGain;
    gain.gain.setValueAtTime(targetGain, t);

    src.connect(gain);
    gain.connect(this.seGain!);

    this.activeVoices += 1;
    let stopped = false;
    src.onended = () => {
      this.activeVoices = Math.max(0, this.activeVoices - 1);
      try {
        src.disconnect();
        gain.disconnect();
      } catch {
        // ignore
      }
    };
    if (opts.onHandle) {
      opts.onHandle({
        stop: (fadeSec = 0.03) => {
          if (stopped) return;
          stopped = true;
          const now = ctx.currentTime;
          try {
            gain.gain.cancelScheduledValues(now);
            gain.gain.setValueAtTime(gain.gain.value, now);
            if (fadeSec > 0) {
              gain.gain.linearRampToValueAtTime(0.0001, now + fadeSec);
              src.stop(now + fadeSec + 0.02);
            } else {
              src.stop(now);
            }
          } catch {
            // already stopped
          }
        },
      });
    }
    src.start(t, asset.trimStartSec, Math.max(0.02, asset.effectiveDurationSec));
    return true;
  }

  private applyGains(): void {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    if (this.masterGain) {
      this.masterGain.gain.setValueAtTime(this.muted ? 0 : 1, t);
    }
    if (this.seGain) {
      this.seGain.gain.setValueAtTime(this.seEnabled ? this.seVolume : 0, t);
    }
    if (this.bgmGain) {
      this.bgmGain.gain.setValueAtTime(this.bgmEnabled ? this.bgmVolume : 0, t);
    }
  }

  private syncDebugDataset(): void {
    document.documentElement.dataset.audioState = this.ctx ? this.ctx.state : 'uninitialized';
    document.documentElement.dataset.bgmScene = this.currentBgmScene;
    document.documentElement.dataset.bgmSource = this.activeExternalBgm ? 'external' : 'synth';
    document.documentElement.dataset.loadedAudioKeys = this.assetManager.getLoadedKeys().join(',');
  }

  private canPlay(priority: boolean): boolean {
    if (
      !this.ctx ||
      !this.seGain ||
      this.muted ||
      !this.seEnabled ||
      this.ctx.state !== 'running'
    ) {
      return false;
    }
    const limit = priority ? CONFIG.AUDIO.MAX_VOICES + 4 : CONFIG.AUDIO.MAX_VOICES;
    return this.activeVoices < limit;
  }

  private trackVoice(
    node: AudioScheduledSourceNode,
    startTime: number,
    durationSec: number
  ): void {
    this.activeVoices += 1;
    node.onended = () => {
      this.activeVoices = Math.max(0, this.activeVoices - 1);
    };
    node.start(startTime);
    node.stop(startTime + durationSec);
  }

  private createNoiseBuffer(ctx: AudioContext): AudioBuffer {
    const length = Math.floor(ctx.sampleRate * 0.15);
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    return buffer;
  }
}
