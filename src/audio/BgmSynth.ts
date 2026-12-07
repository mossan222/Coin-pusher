export type BgmScene = 'normal' | 'fever' | 'jackpot';

interface ScenePattern {
  readonly bpm: number;
  readonly leadWave: OscillatorType;
  readonly leadGain: number;
  readonly bassWave: OscillatorType;
  readonly bassGain: number;
  readonly leadNotes: readonly (number | null)[];
  readonly bassNotes: readonly (number | null)[];
  readonly kickSteps: readonly boolean[];
  readonly hatSteps: readonly boolean[];
}

/** MIDI ノート番号を周波数(Hz)へ変換する */
function midiToFreq(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

/**
 * 3シーン分のループパターン定義（各32ステップ = 16分音符/8分音符ベースの4小節ループ）
 */
const SCENE_PATTERNS: Record<BgmScene, ScenePattern> = {
  // 通常時: 軽快で聴き疲れしにくい明るめのアーケード・ポップ系ループ (Cメジャー, BPM 118)
  normal: {
    bpm: 118,
    leadWave: 'triangle',
    leadGain: 0.14,
    bassWave: 'sine',
    bassGain: 0.22,
    leadNotes: [
      72, null, 76, null, 79, null, 76, 79,
      81, null, 79, null, 76, null, 74, null,
      72, null, 74, null, 76, null, 79, null,
      74, null, 76, 74, 72, null, null, null,
    ],
    bassNotes: [
      48, null, null, null, 48, null, 55, null,
      53, null, null, null, 53, null, 55, null,
      45, null, null, null, 48, null, 52, null,
      55, null, null, null, 55, null, 48, null,
    ],
    kickSteps: [
      true, false, false, false, true, false, false, false,
      true, false, false, false, true, false, false, false,
      true, false, false, false, true, false, false, false,
      true, false, false, false, true, false, true, false,
    ],
    hatSteps: [
      false, false, true, false, false, false, true, false,
      false, false, true, false, false, false, true, false,
      false, false, true, false, false, false, true, false,
      false, false, true, false, false, true, true, false,
    ],
  },

  // 確変中: テンポアップ＋オクターブベース強調で高揚感のあるラッシュ系ループ (BPM 142)
  fever: {
    bpm: 142,
    leadWave: 'sawtooth',
    leadGain: 0.11,
    bassWave: 'sawtooth',
    bassGain: 0.15,
    leadNotes: [
      76, 79, 83, 88, 83, 79, 76, 83,
      77, 81, 84, 89, 84, 81, 77, 84,
      79, 83, 86, 91, 86, 83, 79, 86,
      84, 83, 81, 79, 76, 79, 83, 88,
    ],
    bassNotes: [
      40, 52, 40, 52, 40, 52, 40, 52,
      41, 53, 41, 53, 41, 53, 41, 53,
      43, 55, 43, 55, 43, 55, 43, 55,
      48, 60, 47, 59, 45, 57, 43, 55,
    ],
    kickSteps: [
      true, false, false, false, true, false, false, false,
      true, false, false, false, true, false, false, false,
      true, false, false, false, true, false, false, false,
      true, false, true, false, true, false, true, true,
    ],
    hatSteps: [
      false, true, true, true, false, true, true, true,
      false, true, true, true, false, true, true, true,
      false, true, true, true, false, true, true, true,
      false, true, true, true, false, true, true, true,
    ],
  },

  // JP抽選・大量払い出し中: 祝祭感＆高揚感あふれるファンファーレ系ループ (BPM 136)
  jackpot: {
    bpm: 136,
    leadWave: 'sawtooth',
    leadGain: 0.13,
    bassWave: 'triangle',
    bassGain: 0.24,
    leadNotes: [
      79, null, 79, 83, 86, null, 91, null,
      88, null, 86, 84, 83, null, 86, null,
      84, null, 84, 88, 91, null, 96, null,
      91, 88, 86, 84, 86, null, 91, null,
    ],
    bassNotes: [
      48, null, 55, null, 60, null, 55, null,
      53, null, 60, null, 65, null, 60, null,
      55, null, 62, null, 67, null, 62, null,
      55, 59, 62, 67, 60, null, 55, null,
    ],
    kickSteps: [
      true, false, false, true, true, false, false, false,
      true, false, false, true, true, false, false, false,
      true, false, false, true, true, false, false, false,
      true, false, true, false, true, false, true, false,
    ],
    hatSteps: [
      true, false, true, false, true, false, true, true,
      true, false, true, false, true, false, true, true,
      true, false, true, false, true, false, true, true,
      true, true, true, true, true, false, true, true,
    ],
  },
};

/**
 * Web Audio API のルックアヘッド・シンセサイザーによるシーン連動ループ BGM エンジン
 */
export class BgmSynth {
  private readonly ctx: AudioContext;
  private readonly outputGain: GainNode;
  private readonly duckGain: GainNode;
  private readonly fadeGain: GainNode;
  private readonly noiseBuffer: AudioBuffer;

  private currentScene: BgmScene = 'normal';
  private pendingScene: BgmScene | null = null;
  private running = false;
  private timerId: number | null = null;
  private nextStepTime = 0;
  private stepIndex = 0;

  constructor(ctx: AudioContext, destination: AudioNode, noiseBuffer: AudioBuffer) {
    this.ctx = ctx;
    this.noiseBuffer = noiseBuffer;

    this.fadeGain = ctx.createGain();
    this.fadeGain.gain.value = 1;

    this.duckGain = ctx.createGain();
    this.duckGain.gain.value = 1;

    this.outputGain = ctx.createGain();
    this.outputGain.gain.value = 1;

    this.fadeGain.connect(this.duckGain);
    this.duckGain.connect(this.outputGain);
    this.outputGain.connect(destination);
  }

  /**
   * 現在の再生中シーンを返す
   */
  public getCurrentScene(): BgmScene {
    return this.pendingScene ?? this.currentScene;
  }

  /**
   * ループが動作中か返す
   */
  public isPlaying(): boolean {
    return this.running;
  }

  /**
   * BGM ループ再生を開始する
   */
  public start(): void {
    if (this.running) return;
    this.running = true;
    this.nextStepTime = this.ctx.currentTime + 0.05;
    this.scheduleTimer();
  }

  /**
   * バックグラウンド遷移時などにシーケンサを一時停止する
   */
  public pause(): void {
    if (!this.running) return;
    this.running = false;
    if (this.timerId !== null) {
      window.clearInterval(this.timerId);
      this.timerId = null;
    }
  }

  /**
   * 一時停止状態からシーケンサを再開する
   */
  public resume(): void {
    if (this.running) return;
    this.running = true;
    this.nextStepTime = Math.max(this.nextStepTime, this.ctx.currentTime + 0.04);
    this.scheduleTimer();
  }

  /**
   * シーンを切り替える（通常⇔確変は小節区切りで自然切替、JP時はクロスフェード遷移）
   */
  public setScene(nextScene: BgmScene): void {
    if (this.currentScene === nextScene && !this.pendingScene) return;

    if (nextScene === 'jackpot' || this.currentScene === 'jackpot') {
      // JP 突入・解除時は軽くフェードさせて鮮やかに切り替える
      this.pendingScene = null;
      this.currentScene = nextScene;
      this.stepIndex = 0;

      const t = this.ctx.currentTime;
      this.fadeGain.gain.cancelScheduledValues(t);
      this.fadeGain.gain.setValueAtTime(0.05, t);
      this.fadeGain.gain.linearRampToValueAtTime(1.0, t + 0.18);
      if (this.running) {
        this.nextStepTime = Math.max(this.nextStepTime, t + 0.03);
      }
      return;
    }

    // 通常 ⇔ 確変は 8 ステップ（1 小節）区切りで切り替える
    this.pendingScene = nextScene;
  }

  /**
   * 外部 BGM とのクロスフェード用にシンセ側の出力ミックス比（0.0 〜 1.0）を制御する
   */
  public setExternalMix(level: number, fadeSec = 0.35): void {
    const t = this.ctx.currentTime;
    const clamped = Math.max(0, Math.min(1, level));
    this.outputGain.gain.cancelScheduledValues(t);
    this.outputGain.gain.setValueAtTime(this.outputGain.gain.value, t);
    this.outputGain.gain.linearRampToValueAtTime(clamped, t + Math.max(0.02, fadeSec));
  }

  /**
   * ブラックアウト演出中のダッキング（音量瞬間抑制）を切り替える
   */
  public setDucked(ducked: boolean): void {
    const t = this.ctx.currentTime;
    this.duckGain.gain.cancelScheduledValues(t);
    this.duckGain.gain.setTargetAtTime(ducked ? 0.06 : 1.0, t, 0.04);
  }

  /**
   * タイマー・ノードを破棄する
   */
  public dispose(): void {
    this.pause();
    this.outputGain.disconnect();
  }

  private scheduleTimer(): void {
    if (this.timerId !== null) {
      window.clearInterval(this.timerId);
    }
    this.schedulerTick();
    this.timerId = window.setInterval(() => this.schedulerTick(), 45);
  }

  private schedulerTick(): void {
    if (!this.running || this.ctx.state !== 'running') return;

    const lookAheadSec = 0.14;
    // スリープ復帰等で nextStepTime が過去に取り残された場合は現在時刻へ再同期
    if (this.nextStepTime < this.ctx.currentTime - 0.12) {
      this.nextStepTime = this.ctx.currentTime + 0.03;
    }

    while (this.nextStepTime < this.ctx.currentTime + lookAheadSec) {
      // 小節頭（8ステップ毎）で保留シーンを反映
      if (this.pendingScene && this.stepIndex % 8 === 0) {
        this.currentScene = this.pendingScene;
        this.pendingScene = null;
      }

      const pattern = SCENE_PATTERNS[this.currentScene];
      const stepDurationSec = 60 / pattern.bpm / 2; // 8分音符間隔

      this.triggerStep(pattern, this.stepIndex, this.nextStepTime, stepDurationSec);

      this.nextStepTime += stepDurationSec;
      this.stepIndex = (this.stepIndex + 1) % 32;
    }
  }

  private triggerStep(
    pattern: ScenePattern,
    step: number,
    time: number,
    stepDuration: number
  ): void {
    const leadMidi = pattern.leadNotes[step];
    if (leadMidi !== null) {
      this.playLeadNote(
        midiToFreq(leadMidi),
        time,
        stepDuration * 0.88,
        pattern.leadWave,
        pattern.leadGain
      );
    }

    const bassMidi = pattern.bassNotes[step];
    if (bassMidi !== null) {
      this.playBassNote(
        midiToFreq(bassMidi),
        time,
        stepDuration * 0.92,
        pattern.bassWave,
        pattern.bassGain
      );
    }

    if (pattern.kickSteps[step]) {
      this.playKick(time);
    }

    if (pattern.hatSteps[step]) {
      this.playHiHat(time);
    }
  }

  private playLeadNote(
    freq: number,
    time: number,
    dur: number,
    wave: OscillatorType,
    level: number
  ): void {
    const osc = this.ctx.createOscillator();
    const filter = this.ctx.createBiquadFilter();
    const gain = this.ctx.createGain();

    osc.type = wave;
    osc.frequency.setValueAtTime(freq, time);

    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(wave === 'sawtooth' ? 2400 : 3200, time);

    gain.gain.setValueAtTime(0.0001, time);
    gain.gain.linearRampToValueAtTime(level, time + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, time + dur);

    osc.connect(filter);
    filter.connect(gain);
    gain.connect(this.fadeGain);

    osc.start(time);
    osc.stop(time + dur + 0.02);
  }

  private playBassNote(
    freq: number,
    time: number,
    dur: number,
    wave: OscillatorType,
    level: number
  ): void {
    const osc = this.ctx.createOscillator();
    const filter = this.ctx.createBiquadFilter();
    const gain = this.ctx.createGain();

    osc.type = wave;
    osc.frequency.setValueAtTime(freq, time);

    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(wave === 'sawtooth' ? 760 : 950, time);

    gain.gain.setValueAtTime(0.0001, time);
    gain.gain.linearRampToValueAtTime(level, time + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, time + dur);

    osc.connect(filter);
    filter.connect(gain);
    gain.connect(this.fadeGain);

    osc.start(time);
    osc.stop(time + dur + 0.02);
  }

  private playKick(time: number): void {
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();

    osc.type = 'sine';
    osc.frequency.setValueAtTime(128, time);
    osc.frequency.exponentialRampToValueAtTime(42, time + 0.09);

    gain.gain.setValueAtTime(0.24, time);
    gain.gain.exponentialRampToValueAtTime(0.0001, time + 0.11);

    osc.connect(gain);
    gain.connect(this.fadeGain);

    osc.start(time);
    osc.stop(time + 0.12);
  }

  private playHiHat(time: number): void {
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const hp = this.ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.setValueAtTime(6200, time);

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.055, time);
    gain.gain.exponentialRampToValueAtTime(0.0001, time + 0.035);

    src.connect(hp);
    hp.connect(gain);
    gain.connect(this.fadeGain);

    src.start(time);
    src.stop(time + 0.04);
  }
}
