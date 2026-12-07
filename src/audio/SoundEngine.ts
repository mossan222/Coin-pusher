import { CONFIG } from '../core/Config.ts';
import { AudioAssetManager, type BgmAssetKey, type SeAssetKey } from './AudioAssetManager.ts';
import { BgmSynth, type BgmScene } from './BgmSynth.ts';

interface ExternalBgmTrack {
  readonly key: BgmAssetKey;
  readonly source: AudioBufferSourceNode;
  readonly gain: GainNode;
}

interface ExternalSeOptions {
  gain?: number;
  rateMin?: number;
  rateMax?: number;
  priority?: boolean;
}

const SCENE_TO_BGM_KEY: Record<BgmScene, BgmAssetKey> = {
  normal: 'bgm_normal',
  fever: 'bgm_fever',
  jackpot: 'bgm_jp',
};

/**
 * Web Audio API による外部音源（.mp3 / .ogg）対応・自動シンセフォールバック付きサウンドエンジン
 */
export class SoundEngine {
  private readonly assetManager = new AudioAssetManager();

  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private seGain: GainNode | null = null;
  private seCompressor: DynamicsCompressorNode | null = null;
  private bgmGain: GainNode | null = null;
  private bgmDuckGain: GainNode | null = null;
  private bgmSynth: BgmSynth | null = null;
  private noiseBuffer: AudioBuffer | null = null;

  private activeExternalBgm: ExternalBgmTrack | null = null;
  private synthPauseTimerId: number | null = null;

  private muted = false;
  private bgmEnabled = true;
  private bgmVolume = 0.45;
  private seEnabled = true;
  private seVolume = 0.75;
  private currentBgmScene: BgmScene = 'normal';
  private unlocked = false;
  private backgroundSuspended = false;

  private activeVoices = 0;
  private lastClinkMs = 0;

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
   * 外部音源読み込みとループ BGM 再生を開始する
   */
  public unlock(): void {
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;

      this.ctx = new AudioCtx();
      this.masterGain = this.ctx.createGain();
      this.seGain = this.ctx.createGain();
      this.seCompressor = this.ctx.createDynamicsCompressor();
      this.bgmGain = this.ctx.createGain();
      this.bgmDuckGain = this.ctx.createGain();

      // 大量メダル払い出し時の同時発音による音割れを抑える軽量リミッター／コンプレッサー
      this.seCompressor.threshold.value = -6;
      this.seCompressor.knee.value = 12;
      this.seCompressor.ratio.value = 8;
      this.seCompressor.attack.value = 0.003;
      this.seCompressor.release.value = 0.12;

      this.seCompressor.connect(this.seGain);
      this.seGain.connect(this.masterGain);

      this.bgmDuckGain.connect(this.bgmGain);
      this.bgmGain.connect(this.masterGain);
      this.masterGain.connect(this.ctx.destination);

      this.noiseBuffer = this.createNoiseBuffer(this.ctx);
      this.bgmSynth = new BgmSynth(this.ctx, this.bgmDuckGain, this.noiseBuffer);
      this.bgmSynth.setScene(this.currentBgmScene);

      this.ctx.onstatechange = () => {
        this.syncDebugDataset();
      };

      this.applyGains();

      // public/audio/ に実在する外部音源を非同期デコード（読み込み完了次第、該当シーンなら自動切替）
      void this.assetManager.preloadAll(this.ctx, (loadedKey) => {
        if (loadedKey === SCENE_TO_BGM_KEY[this.currentBgmScene]) {
          this.updateBgmPlayback();
        }
        this.syncDebugDataset();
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
   * BGM シーン（通常・確変・JP）を切り替える（外部音源／シンセ間でクロスフェード対応）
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
   * ブラックアウト演出中の BGM 一時ダッキングを設定する（外部・シンセ共通）
   */
  public setBgmDucked(ducked: boolean): void {
    if (this.ctx && this.bgmDuckGain) {
      const t = this.ctx.currentTime;
      this.bgmDuckGain.gain.cancelScheduledValues(t);
      this.bgmDuckGain.gain.setTargetAtTime(ducked ? 0.06 : 1.0, t, 0.04);
    }
    this.bgmSynth?.setDucked(ducked);
  }

  /**
   * タブ非アクティブ・スリープ時に AudioContext と BGM を安全に一時停止する
   */
  public suspendForBackground(): void {
    this.backgroundSuspended = true;
    this.bgmSynth?.pause();
    if (this.ctx && this.ctx.state === 'running') {
      void this.ctx.suspend().then(() => this.syncDebugDataset());
    } else {
      this.syncDebugDataset();
    }
  }

  /**
   * 画面復帰時に AudioContext と BGM を再開する
   */
  public resumeFromBackground(): void {
    if (!this.backgroundSuspended || !this.unlocked || document.hidden) return;
    this.backgroundSuspended = false;
    if (this.ctx && this.ctx.state === 'suspended') {
      void this.ctx.resume().then(() => {
        this.updateBgmPlayback();
        this.syncDebugDataset();
      });
    } else {
      this.updateBgmPlayback();
      this.syncDebugDataset();
    }
  }

  /**
   * メダル投入音を再生する（se_coin_drop があれば優先使用）
   */
  public playInsert(): void {
    if (this.playExternalSe('se_coin_drop', { gain: 0.72, priority: false })) return;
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
    gain.connect(this.seCompressor!);
    this.trackVoice(osc, t, 0.055);
  }

  /**
   * メダル同士／壁との金属衝突音（se_coin_hit があれば 0.92〜1.08 ランダムピッチで再生）
   */
  public playMedalClink(): void {
    const nowMs = performance.now();
    if (nowMs - this.lastClinkMs < CONFIG.AUDIO.CLINK_COOLDOWN_MS) return;

    const extBuf = this.assetManager.getBuffer('se_coin_hit');
    if (extBuf) {
      this.lastClinkMs = nowMs;
      this.playExternalSe('se_coin_hit', {
        gain: 0.44,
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
      gain.connect(this.seCompressor!);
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
    gain.connect(this.seCompressor!);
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
      gain.connect(this.seCompressor!);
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
    gain.connect(this.seCompressor!);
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
    gain.connect(this.seCompressor!);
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
    gain.connect(this.seCompressor!);
    this.trackVoice(osc, t, 0.6);
  }

  /**
   * ブラックアウト時の衝撃音（se_blackout があれば優先使用）
   */
  public playBlackout(): void {
    if (this.playExternalSe('se_blackout', { gain: 0.95, priority: true })) return;
    if (!this.canPlay(true)) return;
    const ctx = this.ctx!;
    const t = ctx.currentTime;

    // 1. プチュン（高域ノイズの一瞬遮断）
    if (this.noiseBuffer) {
      const noise = ctx.createBufferSource();
      noise.buffer = this.noiseBuffer;
      const hp = ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.setValueAtTime(2200, t);
      const nGain = ctx.createGain();
      nGain.gain.setValueAtTime(0.28, t);
      nGain.gain.exponentialRampToValueAtTime(0.001, t + 0.045);

      noise.connect(hp);
      hp.connect(nGain);
      nGain.connect(this.seCompressor!);
      this.trackVoice(noise, t, 0.05);
    }

    // 2. 重低音サブベースドロップ
    const sub = ctx.createOscillator();
    const subGain = ctx.createGain();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(125, t);
    sub.frequency.exponentialRampToValueAtTime(32, t + 0.52);

    subGain.gain.setValueAtTime(0.45, t);
    subGain.gain.exponentialRampToValueAtTime(0.001, t + 0.58);

    sub.connect(subGain);
    subGain.connect(this.seCompressor!);
    this.trackVoice(sub, t, 0.6);
  }

  /**
   * 当選・確変突入・JP ファンファーレ（se_fanfare があれば優先使用）
   */
  public playFanfare(isSuper: boolean): void {
    if (this.playExternalSe('se_fanfare', { gain: 0.9, priority: true })) return;
    if (!this.canPlay(true)) return;
    const ctx = this.ctx!;
    const t = ctx.currentTime;

    const notes = isSuper
      ? [523.25, 659.25, 783.99, 1046.5, 1318.5, 1567.98]
      : [523.25, 659.25, 783.99, 1046.5];

    notes.forEach((freq, idx) => {
      const start = t + idx * 0.075;
      const duration = idx === notes.length - 1 ? 0.55 : 0.16;

      const osc = ctx.createOscillator();
      const filter = ctx.createBiquadFilter();
      const gain = ctx.createGain();

      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(freq, start);

      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(2800, start);

      gain.gain.setValueAtTime(0.16, start);
      gain.gain.exponentialRampToValueAtTime(0.001, start + duration);

      osc.connect(filter);
      filter.connect(gain);
      gain.connect(this.seCompressor!);
      this.trackVoice(osc, start, duration + 0.02);
    });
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
    gain.connect(this.seCompressor!);
    this.trackVoice(osc, t, 0.035);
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
      gain.connect(this.seCompressor!);
      this.trackVoice(osc, start, 0.24);
    });
  }

  /**
   * AudioContext・外部 BGM ソース・シンセを破棄する
   */
  public dispose(): void {
    if (this.synthPauseTimerId !== null) {
      window.clearTimeout(this.synthPauseTimerId);
      this.synthPauseTimerId = null;
    }
    this.stopExternalBgm(0);
    this.bgmSynth?.dispose();
    this.bgmSynth = null;
    if (this.ctx) {
      void this.ctx.close();
      this.ctx = null;
    }
  }

  /**
   * 現在の BGM シーンに応じて外部音源またはシンセを切り替えてクロスフェード再生する
   */
  private updateBgmPlayback(): void {
    if (!this.ctx || !this.bgmDuckGain) return;

    const targetKey = SCENE_TO_BGM_KEY[this.currentBgmScene];
    const extBuffer = this.assetManager.getBuffer(targetKey);

    if (extBuffer) {
      if (this.activeExternalBgm?.key === targetKey) {
        return;
      }

      this.stopExternalBgm(0.4);

      if (this.synthPauseTimerId !== null) {
        window.clearTimeout(this.synthPauseTimerId);
      }
      if (this.bgmSynth?.isPlaying()) {
        this.bgmSynth.setExternalMix(0, 0.35);
        this.synthPauseTimerId = window.setTimeout(() => {
          this.synthPauseTimerId = null;
          if (this.activeExternalBgm) {
            this.bgmSynth?.pause();
          }
        }, 380);
      }

      const t = this.ctx.currentTime;
      const src = this.ctx.createBufferSource();
      src.buffer = extBuffer;
      src.loop = true;

      const fadeGain = this.ctx.createGain();
      fadeGain.gain.setValueAtTime(0.0001, t);
      fadeGain.gain.linearRampToValueAtTime(1.0, t + 0.4);

      src.connect(fadeGain);
      fadeGain.connect(this.bgmDuckGain);
      src.start(t);

      this.activeExternalBgm = { key: targetKey, source: src, gain: fadeGain };
      this.syncDebugDataset();
      return;
    }

    // 外部音源が未配置ならシンセ BGM へスムーズにフォールバック
    if (this.synthPauseTimerId !== null) {
      window.clearTimeout(this.synthPauseTimerId);
      this.synthPauseTimerId = null;
    }
    this.stopExternalBgm(0.35);

    if (this.bgmSynth) {
      this.bgmSynth.setScene(this.currentBgmScene);
      if (!this.bgmSynth.isPlaying()) {
        this.bgmSynth.start();
      } else {
        this.bgmSynth.resume();
      }
      this.bgmSynth.setExternalMix(1, 0.35);
    }
    this.syncDebugDataset();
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
        prev.source.stop(t + fadeSec + 0.03);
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
    }, Math.ceil((fadeSec + 0.1) * 1000));
  }

  /**
   * 外部 SE バッファが存在する場合にランダムピッチ＆ボイス制限付きで再生する
   * @returns 外部音源パスで処理完了（発音またはボイス上限破棄）したら true、未配置なら false
   */
  private playExternalSe(key: SeAssetKey, opts: ExternalSeOptions = {}): boolean {
    const buffer = this.assetManager.getBuffer(key);
    if (!buffer) return false;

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
    src.buffer = buffer;
    src.playbackRate.setValueAtTime(rate, t);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(opts.gain ?? 0.8, t);

    src.connect(gain);
    gain.connect(this.seCompressor!);

    this.trackVoice(src, t, null);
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
      !this.seCompressor ||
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
    durationSec: number | null
  ): void {
    this.activeVoices += 1;
    node.onended = () => {
      this.activeVoices = Math.max(0, this.activeVoices - 1);
    };
    node.start(startTime);
    if (durationSec !== null) {
      node.stop(startTime + durationSec);
    }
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
