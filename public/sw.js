const CACHE_NAME = 'markaz-sehri-v5';
const APP_SHELL = [
  '/',
  '/manifest.json',
  '/favicon.ico',
  '/icons/favicon-32.png',
  '/icons/favicon-48.png',
  '/icons/apple-touch-icon.png',
  '/icons/icon-192.png',
  '/icons/icon-192-maskable.png',
  '/icons/icon-512.png',
  '/icons/icon-512-maskable.png',
];

const STATIC_ASSET_EXT_RE = /\.(?:js|mjs|css|json|png|jpg|jpeg|webp|ico|svg|woff2?)$/i;

function isOAuthCallbackUrl(url) {
  return (
    url.pathname.startsWith('/auth/') ||
    url.searchParams.has('code') ||
    url.searchParams.has('error') ||
    url.searchParams.has('error_code') ||
    url.searchParams.has('error_description') ||
    url.searchParams.has('access_token') ||
    url.searchParams.has('refresh_token')
  );
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(APP_SHELL)).catch(() => {})
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((key) => key !== CACHE_NAME).map((key) => caches.delete(key)))
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  // Never intercept assetlinks.json, sw.js itself, or OAuth callback URLs
  if (
    url.pathname.startsWith('/.well-known/') ||
    url.pathname === '/sw.js' ||
    isOAuthCallbackUrl(url)
  ) {
    return;
  }

  // Network-first for HTML navigations so /, /?app=android, /rider, /admin always load fresh shell
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then((response) => {
          const contentType = (response.headers.get('content-type') || '').toLowerCase();
          if (response.ok && contentType.includes('text/html')) {
            const clone = response.clone();
            event.waitUntil(caches.open(CACHE_NAME).then((cache) => cache.put('/', clone)));
          }
          return response;
        })
        .catch(() =>
          caches.match(request).then((cached) => cached || caches.match('/'))
        )
    );
    return;
  }

  // Static assets: never cache Cloudflare Pages SPA HTML fallback (text/html) under a JS/CSS asset URL
  const expectsStaticAsset =
    url.pathname.startsWith('/assets/') || STATIC_ASSET_EXT_RE.test(url.pathname);

  event.respondWith(
    caches.match(request).then((cached) => {
      if (cached) {
        const cachedType = (cached.headers.get('content-type') || '').toLowerCase();
        if (!(expectsStaticAsset && cachedType.includes('text/html'))) {
          return cached;
        }
      }

      return fetch(request).then((response) => {
        const contentType = (response.headers.get('content-type') || '').toLowerCase();
        if (expectsStaticAsset && response.ok && contentType.includes('text/html')) {
          return new Response('Stale asset not found', {
            status: 404,
            statusText: 'Not Found',
            headers: { 'Content-Type': 'text/plain; charset=utf-8' },
          });
        }

        if (response.ok && response.type === 'basic') {
          const clone = response.clone();
          event.waitUntil(caches.open(CACHE_NAME).then((cache) => cache.put(request, clone)));
        }
        return response;
      });
    })
  );
});
