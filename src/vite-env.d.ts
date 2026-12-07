/// <reference types="vite/client" />

/** Vite の define で package.json から注入されるアプリケーションバージョン */
declare const __APP_VERSION__: string;

/** Vite プラグインで public/audio/ を自動スキャンして生成する実在音声マニフェスト */
declare module 'virtual:audio-manifest' {
  export const AUDIO_MANIFEST: Partial<Record<string, readonly string[]>>;
}
