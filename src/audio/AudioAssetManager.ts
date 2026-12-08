import { AUDIO_MANIFEST } from 'virtual:audio-manifest';
import { CONFIG } from '../core/Config.ts';

export type BgmAssetKey = 'bgm_normal' | 'bgm_fever' | 'bgm_jp';

export type SeAssetKey =
  | 'se_coin_drop'
  | 'se_coin_hit'
  | 'se_coin_win'
  | 'se_chucker'
  | 'se_slot_spin'
  | 'se_slot_stop'
  | 'se_blackout'
  | 'se_fanfare'
  | 'se_daipan';

export type AudioAssetKey = BgmAssetKey | SeAssetKey;

export interface AudioBufferLike {
  readonly numberOfChannels: number;
  readonly length: number;
  readonly sampleRate: number;
  readonly duration: number;
  getChannelData(channel: number): Float32Array;
}

export interface AudioBufferAnalysis {
  readonly trimStartSec: number;
  readonly trimEndSec: number;
  readonly effectiveDurationSec: number;
  readonly peak: number;
  readonly rms: number;
  readonly normalizeGain: number;
}

export interface LoadedAudioAsset extends AudioBufferAnalysis {
  readonly key: AudioAssetKey;
  readonly buffer: AudioBuffer;
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

/**
 * AudioBuffer の PCM 波形を解析し、先頭・末尾の無音トリミング位置および簡易ノーマライズ係数を算出する
 */
export function analyzeAudioBuffer(
  buffer: AudioBufferLike,
  isBgm: boolean,
  silenceThreshold: number = CONFIG.AUDIO.SILENCE_THRESHOLD
): AudioBufferAnalysis {
  const { numberOfChannels, length, sampleRate, duration } = buffer;
  if (numberOfChannels <= 0 || length <= 0 || sampleRate <= 0 || duration <= 0) {
    return {
      trimStartSec: 0,
      trimEndSec: Math.max(0, duration),
      effectiveDurationSec: Math.max(0, duration),
      peak: 0,
      rms: 0,
      normalizeGain: 1,
    };
  }

  const channels: Float32Array[] = [];
  for (let c = 0; c < numberOfChannels; c++) {
    channels.push(buffer.getChannelData(c));
  }

  let firstActive = -1;
  let lastActive = -1;

  for (let i = 0; i < length; i++) {
    let absMax = 0;
    for (let c = 0; c < channels.length; c++) {
      const a = Math.abs(channels[c][i]);
      if (a > absMax) absMax = a;
    }
    if (absMax >= silenceThreshold) {
      if (firstActive === -1) firstActive = i;
      lastActive = i;
    }
  }

  // 完全無音または極小レベルのみの場合は安全にトリミング無し・ゲイン1.0へフォールバック
  if (firstActive === -1 || lastActive < firstActive) {
    return {
      trimStartSec: 0,
      trimEndSec: duration,
      effectiveDurationSec: duration,
      peak: 0,
      rms: 0,
      normalizeGain: 1,
    };
  }

  // クリックノイズを防ぐため先頭 2ms・末尾 20ms のマージンを確保
  const leadMarginSamples = Math.round(sampleRate * 0.002);
  const tailMarginSamples = Math.round(sampleRate * 0.02);
  const startSample = Math.max(0, firstActive - leadMarginSamples);
  const endSample = Math.min(length - 1, lastActive + tailMarginSamples);

  const trimStartSec = startSample / sampleRate;
  const trimEndSec = Math.min(duration, (endSample + 1) / sampleRate);
  const effectiveDurationSec = Math.max(0.02, trimEndSec - trimStartSec);

  let peak = 0;
  let sumSq = 0;
  let sampleCount = 0;

  for (let i = startSample; i <= endSample; i++) {
    for (let c = 0; c < channels.length; c++) {
      const s = channels[c][i];
      const a = Math.abs(s);
      if (a > peak) peak = a;
      sumSq += s * s;
      sampleCount += 1;
    }
  }

  const rms = sampleCount > 0 ? Math.sqrt(sumSq / sampleCount) : 0;
  if (peak < 0.001 || rms < 0.0005) {
    return {
      trimStartSec: 0,
      trimEndSec: duration,
      effectiveDurationSec: duration,
      peak,
      rms,
      normalizeGain: 1,
    };
  }

  let normalizeGain: number;
  if (isBgm) {
    // BGM: 目標 RMS 0.16 基準とし、ピーククリップ上限 (0.88 / peak) で安全にキャップ
    const rmsGain = 0.16 / rms;
    const peakCap = 0.88 / peak;
    normalizeGain = clamp(Math.min(rmsGain, peakCap), 0.3, 2.2);
  } else {
    // SE: 目標ピーク 0.78 と RMS 0.22 のバランスを取って均一化
    const peakGain = 0.78 / peak;
    const rmsGain = 0.22 / rms;
    normalizeGain = clamp(Math.min(peakGain, rmsGain * 1.15), 0.35, 2.4);
  }

  return {
    trimStartSec,
    trimEndSec,
    effectiveDurationSec,
    peak,
    rms,
    normalizeGain,
  };
}

/**
 * public/audio/ に配置された外部音声ファイル（.mp3 / .ogg）を
 * AudioBuffer として非同期読み込み・波形解析・キャッシュする管理クラス
 */
export class AudioAssetManager {
  private readonly assets = new Map<AudioAssetKey, LoadedAudioAsset>();
  private loadingStarted = false;

  /**
   * マニフェストに登録されている実在音源をすべて事前読み込み・解析する（未配置ファイルはアクセスしない）
   */
  public async preloadAll(
    ctx: AudioContext,
    onLoaded?: (key: AudioAssetKey) => void
  ): Promise<void> {
    if (this.loadingStarted) return;
    this.loadingStarted = true;

    const entries = Object.entries(AUDIO_MANIFEST) as [AudioAssetKey, readonly string[] | undefined][];
    if (entries.length === 0) return;

    await Promise.allSettled(
      entries.map(async ([key, urls]) => {
        if (!urls || urls.length === 0) return;
        const isBgm = key.startsWith('bgm_');
        for (const url of urls) {
          const decoded = await this.tryLoadAudioBuffer(ctx, url);
          if (decoded) {
            const analysis = analyzeAudioBuffer(decoded, isBgm);
            this.assets.set(key, {
              key,
              buffer: decoded,
              ...analysis,
            });
            onLoaded?.(key);
            return;
          }
        }
      })
    );
  }

  /**
   * 読み込み＆波形解析済みのアセット情報を返す（未配置・未読込時は null）
   */
  public getAsset(key: AudioAssetKey): LoadedAudioAsset | null {
    return this.assets.get(key) ?? null;
  }

  /**
   * 読み込み済みの AudioBuffer を返す（未配置・未読込時は null）
   */
  public getBuffer(key: AudioAssetKey): AudioBuffer | null {
    return this.assets.get(key)?.buffer ?? null;
  }

  /**
   * 読み込み済みの音源キー一覧をソート済み配列で返す
   */
  public getLoadedKeys(): AudioAssetKey[] {
    return Array.from(this.assets.keys()).sort();
  }

  /**
   * 単一音声ファイルを fetch して AudioBuffer へデコードする（失敗時は例外を出さず null を返す）
   */
  private async tryLoadAudioBuffer(ctx: AudioContext, url: string): Promise<AudioBuffer | null> {
    try {
      const response = await fetch(url);
      if (!response.ok) return null;

      const contentType = response.headers.get('content-type') ?? '';
      if (contentType.includes('text/html')) {
        return null;
      }

      const raw = await response.arrayBuffer();
      if (raw.byteLength < 16) return null;

      return await ctx.decodeAudioData(raw);
    } catch {
      return null;
    }
  }
}
