// AR Dino Pet — Build-Versioned, Subpath-Safe PWA Service Worker
// Works identically at root "/" (local HTTPS / preview) and under GitHub Pages subpaths ("/ar-dino-pet/").
// During `vite build`, BUILD_VERSION below is stamped with a deterministic SHA-256 content hash
// of the entire dist/ output (HTML, JS/CSS, .glb 3D models, icons, portraits, and manifest).

const CACHE_PREFIX = 'ar-dino-pet-';
const BUILD_VERSION = '__AR_DINO_BUILD_VERSION__';
const IS_VERSIONED_BUILD = !BUILD_VERSION.startsWith('__');
const CACHE_NAME = `${CACHE_PREFIX}${IS_VERSIONED_BUILD ? BUILD_VERSION : 'dev'}`;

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
  './assets/portraits/brachio_baby.png',
  './assets/basis/basis_transcoder.js',
  './assets/basis/basis_transcoder.wasm',
];

function resolveScopedUrl(relPath) {
  return new URL(relPath, self.registration.scope).toString();
}

function isCacheableResponse(response) {
  return Boolean(
    response && response.ok && response.status === 200 && response.type === 'basic' && !response.redirected,
  );
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) =>
      Promise.allSettled(
        PRECACHE_REL_PATHS.map((rel) =>
          cache.add(new Request(resolveScopedUrl(rel), { cache: 'reload' })),
        ),
      ),
    ),
  );
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    void self.skipWaiting();
  }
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
  if (request.headers.has('range')) return;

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

  // Navigations: Network-first with ETag revalidation so HTML updates bypass GitHub Pages max-age=600,
  // while cleanly falling back to native redirect handling and offline cached shell.
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request.url, { cache: 'no-cache', credentials: 'same-origin' })
        .then((response) => (response.redirected ? fetch(request) : response))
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
  // In versioned production builds, CACHE_NAME changes whenever ANY dist/ asset changes, so cached
  // entries are immutable for this build (instant load, zero redundant 11 MB .glb re-downloads),
  // while uncached entries revalidate via ETag (`cache: 'no-cache'`) so updated .glb files appear
  // immediately on the very first load after updating.
  event.respondWith(
    caches.open(CACHE_NAME).then(async (cache) => {
      const cached = await cache.match(request);
      if (cached && IS_VERSIONED_BUILD) {
        return cached;
      }

      const networkPromise = fetch(request.url, {
        cache: 'no-cache',
        credentials: 'same-origin',
      })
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
