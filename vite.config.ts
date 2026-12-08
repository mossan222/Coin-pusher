import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { defineConfig, type Plugin } from 'vite';

const pkg = JSON.parse(
  readFileSync(new URL('./package.json', import.meta.url), 'utf-8')
) as { version: string };

const AUDIO_ASSET_KEYS = [
  'bgm_normal',
  'bgm_fever',
  'bgm_jp',
  'se_coin_drop',
  'se_coin_hit',
  'se_coin_win',
  'se_chucker',
  'se_slot_spin',
  'se_slot_stop',
  'se_blackout',
  'se_fanfare',
  'se_daipan',
] as const;

const AUDIO_EXTS = ['.mp3', '.ogg'] as const;

/**
 * public/audio/ に実在する外部音源ファイルだけを検出し、
 * virtual:audio-manifest としてフロントエンドへ供給する Vite プラグイン
 * （未配置ファイルに対する不要な 404 リクエストを完全に防ぐ）
 */
function audioManifestPlugin(): Plugin {
  const virtualModuleId = 'virtual:audio-manifest';
  const resolvedVirtualModuleId = `\0${virtualModuleId}`;
  const audioDir = resolve(process.cwd(), 'public', 'audio');

  const scanManifest = (): Record<string, string[]> => {
    const manifest: Record<string, string[]> = {};
    for (const key of AUDIO_ASSET_KEYS) {
      const candidates: string[] = [];
      for (const ext of AUDIO_EXTS) {
        const filePath = resolve(audioDir, `${key}${ext}`);
        if (existsSync(filePath)) {
          candidates.push(`/audio/${key}${ext}`);
        }
      }
      if (candidates.length > 0) {
        manifest[key] = candidates;
      }
    }
    return manifest;
  };

  return {
    name: 'coin-pusher-audio-manifest',
    resolveId(id) {
      if (id === virtualModuleId) {
        return resolvedVirtualModuleId;
      }
      return undefined;
    },
    load(id) {
      if (id === resolvedVirtualModuleId) {
        const manifest = scanManifest();
        return `export const AUDIO_MANIFEST = ${JSON.stringify(manifest)};\n`;
      }
      return undefined;
    },
    configureServer(server) {
      server.watcher.add(audioDir);
      const handleAudioChange = (changedPath: string): void => {
        if (!changedPath.startsWith(audioDir)) return;
        const mod = server.moduleGraph.getModuleById(resolvedVirtualModuleId);
        if (mod) {
          server.moduleGraph.invalidateModule(mod);
        }
        server.ws.send({ type: 'full-reload' });
      };
      server.watcher.on('add', handleAudioChange);
      server.watcher.on('unlink', handleAudioChange);
      server.watcher.on('change', handleAudioChange);
    },
  };
}

export default defineConfig({
  plugins: [audioManifestPlugin()],
  define: {
    __APP_VERSION__: JSON.stringify(pkg.version),
  },
  server: {
    port: 5173,
    host: true,
  },
});
