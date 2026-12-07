import { CONFIG } from '../core/Config.ts';

/**
 * Web Audio API による外部音声ファイル不要のプロシージャル効果音エンジン
 */
export class SoundEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;

  private muted = false;
  private volume = 0.7;
  private activeVoices = 0;
  private lastClinkMs = 0;

  /**
   * 現在のミュート状態を返す
   */
  public isMuted(): boolean {
    return this.muted;
  }

  /**
   * 現在の音量（0.0 〜 1.0）を返す
   */
  public getVolume(): number {
    return this.volume;
  }

  /**
   * 初回ユーザー操作時に AudioContext を初期化・アンロックする
   */
  public unlock(): void {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;

      this.ctx = new AudioCtx();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.muted ? 0 : this.volume;
      this.masterGain.connect(this.ctx.destination);
      this.noiseBuffer = this.createNoiseBuffer(this.ctx);
    }

    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
  }

  /**
   * ミュート状態を切り替える
   */
  public toggleMute(): boolean {
    this.setMuted(!this.muted);
    return this.muted;
  }

  /**
   * ミュートを設定する
   */
  public setMuted(muted: boolean): void {
    this.muted = muted;
    this.applyMasterGain();
  }

  /**
   * 音量（0.0 〜 1.0）を設定する
   */
  public setVolume(nextVolume: number): void {
    this.volume = Math.max(0, Math.min(1, nextVolume));
    if (this.volume > 0 && this.muted) {
      this.muted = false;
    }
    this.applyMasterGain();
  }

  /**
   * メダル投入音を再生する
   */
  public playInsert(): void {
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
    gain.connect(this.masterGain!);
    this.trackVoice(osc, t, 0.055);
  }

  /**
   * メダル同士／壁との金属衝突音（同時発音＆クールダウン制限付き）
   */
  public playMedalClink(): void {
    const nowMs = performance.now();
    if (nowMs - this.lastClinkMs < CONFIG.AUDIO.CLINK_COOLDOWN_MS) return;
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
      gain.connect(this.masterGain!);
      this.trackVoice(osc, t, 0.05);
    }
  }

  /**
   * メダル獲得音（コンボに応じて音階上昇）
   */
  public playWin(combo: number): void {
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
    gain.connect(this.masterGain!);
    this.trackVoice(osc, t, 0.15);
  }

  /**
   * チャッカー通過音（明るい上昇2音アルペジオ）
   */
  public playChucker(): void {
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

      gain.gain.setValueAtTime(0.20, start);
      gain.gain.exponentialRampToValueAtTime(0.001, start + 0.11);

      osc.connect(gain);
      gain.connect(this.masterGain!);
      this.trackVoice(osc, start, 0.12);
    });
  }

  /**
   * スロット回転中のクリック音
   */
  public playReelTick(): void {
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
    gain.connect(this.masterGain!);
    this.trackVoice(osc, t, 0.025);
  }

  /**
   * リール停止ロック音
   */
  public playReelStop(reelIndex: 0 | 1 | 2): void {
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
    gain.connect(this.masterGain!);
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
    gain.connect(this.masterGain!);
    this.trackVoice(osc, t, 0.6);
  }

  /**
   * ブラックアウト時のプチュン＋重低音衝撃を再生する
   */
  public playBlackout(): void {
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
      nGain.connect(this.masterGain!);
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
    subGain.connect(this.masterGain!);
    this.trackVoice(sub, t, 0.6);
  }

  /**
   * 当選・確変突入ファンファーレを再生する
   */
  public playFanfare(isSuper: boolean): void {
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
      gain.connect(this.masterGain!);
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
    gain.connect(this.masterGain!);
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

      gain.gain.setValueAtTime(0.20, start);
      gain.gain.exponentialRampToValueAtTime(0.001, start + 0.22);

      osc.connect(gain);
      gain.connect(this.masterGain!);
      this.trackVoice(osc, start, 0.24);
    });
  }

  /**
   * AudioContext を破棄する
   */
  public dispose(): void {
    if (this.ctx) {
      void this.ctx.close();
      this.ctx = null;
    }
  }

  private applyMasterGain(): void {
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setValueAtTime(
        this.muted ? 0 : this.volume,
        this.ctx.currentTime
      );
    }
  }

  private canPlay(priority: boolean): boolean {
    if (!this.ctx || !this.masterGain || this.muted || this.ctx.state !== 'running') {
      return false;
    }
    const limit = priority ? CONFIG.AUDIO.MAX_VOICES + 4 : CONFIG.AUDIO.MAX_VOICES;
    return this.activeVoices < limit;
  }

  private trackVoice(node: AudioScheduledSourceNode, startTime: number, duration: number): void {
    this.activeVoices += 1;
    node.onended = () => {
      this.activeVoices = Math.max(0, this.activeVoices - 1);
    };
    node.start(startTime);
    node.stop(startTime + duration);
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
