// Service Worker: アプリ本体および 3D モデル (.glb) のキャッシュ・更新管理
const CACHE_PREFIX = 'coin-pusher-';
const CACHE_NAME = 'coin-pusher-v2.8.0';

const PRECACHE_URLS = [
  '/',
  '/index.html',
  '/manifest.webmanifest',
  '/icons/icon-192.png',
  '/icons/icon-512.png',
  '/icons/apple-touch-icon.png',
  '/icons/favicon.svg',
  '/models/medal.glb',
  '/models/field_ball.glb',
  '/models/pusher_table.glb',
  '/models/cabinet_body.glb',
  '/models/shooter.glb',
  '/models/chucker.glb',
  '/models/slot_unit.glb',
  '/models/roulette_wheel.glb',
  '/models/hopper_chute.glb',
  '/models/arcade_env.glb',
  '/models/fp_arms.glb',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => cache.addAll(PRECACHE_URLS))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key.startsWith(CACHE_PREFIX) && key !== CACHE_NAME)
            .map((oldKey) => caches.delete(oldKey))
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  // Vite 開発サーバーの HMR・ソース配信パスはキャッシュ対象外にする
  if (
    url.pathname.startsWith('/@') ||
    url.pathname.startsWith('/src/') ||
    url.pathname.startsWith('/node_modules/') ||
    url.pathname.startsWith('/__vite')
  ) {
    return;
  }

  const isStaticAsset =
    url.pathname.startsWith('/models/') ||
    url.pathname.startsWith('/icons/') ||
    url.pathname.startsWith('/assets/') ||
    url.pathname.endsWith('.glb') ||
    url.pathname.endsWith('.wasm');

  const isAudioAsset =
    url.pathname.startsWith('/audio/') ||
    url.pathname.endsWith('.mp3') ||
    url.pathname.endsWith('.ogg');

  if (isStaticAsset) {
    // 3D モデル・ビルド済みハッシュ資産・アイコンは Cache First
    event.respondWith(
      caches.match(request).then((cached) => {
        if (cached) return cached;
        return fetch(request).then((response) => {
          if (response.ok) {
            const copy = response.clone();
            void caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
          }
          return response;
        });
      })
    );
    return;
  }

  // HTML・Manifest・外部音源 (.mp3 / .ogg) は差し替え時の即時反映を優先し Network First
  if (
    isAudioAsset ||
    request.mode === 'navigate' ||
    url.pathname === '/' ||
    url.pathname === '/index.html' ||
    url.pathname === '/manifest.webmanifest'
  ) {
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (response.ok) {
            const copy = response.clone();
            void caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
          }
          return response;
        })
        .catch(() =>
          caches.match(request).then((cached) => cached || caches.match('/index.html'))
        )
    );
  }
});
