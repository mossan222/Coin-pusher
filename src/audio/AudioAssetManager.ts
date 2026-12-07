import { AUDIO_MANIFEST } from 'virtual:audio-manifest';

export type BgmAssetKey = 'bgm_normal' | 'bgm_fever' | 'bgm_jp';

export type SeAssetKey =
  | 'se_coin_drop'
  | 'se_coin_hit'
  | 'se_coin_win'
  | 'se_chucker'
  | 'se_slot_spin'
  | 'se_slot_stop'
  | 'se_blackout'
  | 'se_fanfare';

export type AudioAssetKey = BgmAssetKey | SeAssetKey;

/**
 * public/audio/ に配置された外部音声ファイル（.mp3 / .ogg）を
 * AudioBuffer として非同期読み込み・キャッシュする管理クラス
 */
export class AudioAssetManager {
  private readonly buffers = new Map<AudioAssetKey, AudioBuffer>();
  private loadingStarted = false;

  /**
   * マニフェストに登録されている実在音源をすべて事前読み込みする（未配置ファイルはアクセスしない）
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
        for (const url of urls) {
          const decoded = await this.tryLoadAudioBuffer(ctx, url);
          if (decoded) {
            this.buffers.set(key, decoded);
            onLoaded?.(key);
            return;
          }
        }
      })
    );
  }

  /**
   * 読み込み済みの AudioBuffer を返す（未配置・未読込時は null）
   */
  public getBuffer(key: AudioAssetKey): AudioBuffer | null {
    return this.buffers.get(key) ?? null;
  }

  /**
   * 読み込み済みの音源キー一覧をソート済み配列で返す
   */
  public getLoadedKeys(): AudioAssetKey[] {
    return Array.from(this.buffers.keys()).sort();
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
