// AR Dino Pet — Lightweight Subpath-Safe PWA Service Worker
// Works identically at root "/" (local HTTPS / preview) and under GitHub Pages subpaths ("/ar-dino-pet/").

const CACHE_PREFIX = 'ar-dino-pet-';
const CACHE_NAME = `${CACHE_PREFIX}v1`;

// Core app shell & lightweight visual assets resolved relative to registration.scope
const PRECACHE_REL_PATHS = [
  './',
  './index.html',
  './manifest.webmanifest',
  './assets/icons/icon-192.png',
  './assets/icons/icon-512.png',
  './assets/icons/icon-maskable-512.png',
  './assets/icons/apple-touch-icon-180.png',
  './assets/icons/favicon-32.png',
  './assets/portraits/rex_baby.png',
  './assets/portraits/ptero_mini.png',
  './assets/portraits/trike_baby.png',
];

function resolveScopedUrl(relPath) {
  return new URL(relPath, self.registration.scope).toString();
}

function isCacheableResponse(response) {
  return Boolean(response && response.ok && response.status === 200 && response.type === 'basic');
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) =>
        Promise.allSettled(
          PRECACHE_REL_PATHS.map((rel) =>
            cache.add(new Request(resolveScopedUrl(rel), { cache: 'reload' })),
          ),
        ),
      )
      .then(() => self.skipWaiting()),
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
            .map((key) => caches.delete(key)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  // Never intercept Vite dev/HMR endpoints if SW is ever active during local dev
  if (
    url.pathname.includes('/@vite') ||
    url.pathname.includes('/@fs/') ||
    url.pathname.includes('/node_modules/') ||
    url.pathname.startsWith('/src/')
  ) {
    return;
  }

  // Navigations: Network-first so app updates arrive immediately, falling back to cached shell offline
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (isCacheableResponse(response)) {
            const copy = response.clone();
            void caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
          }
          return response;
        })
        .catch(async () => {
          const cache = await caches.open(CACHE_NAME);
          return (
            (await cache.match(request)) ||
            (await cache.match(resolveScopedUrl('./index.html'))) ||
            (await cache.match(resolveScopedUrl('./'))) ||
            Response.error()
          );
        }),
    );
    return;
  }

  // Static app bundles, 3D .glb models, icons & portraits:
  // Stale-while-revalidate for instant relaunch & full offline play, while silently updating when online.
  event.respondWith(
    caches.open(CACHE_NAME).then(async (cache) => {
      const cached = await cache.match(request);
      const networkPromise = fetch(request)
        .then((response) => {
          if (isCacheableResponse(response)) {
            void cache.put(request, response.clone());
          }
          return response;
        })
        .catch(() => null);

      if (cached) {
        event.waitUntil(networkPromise);
        return cached;
      }

      const fresh = await networkPromise;
      return fresh || Response.error();
    }),
  );
});
