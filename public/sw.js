const CACHE_NAME = 'markaz-sehri-v6';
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
const SENSITIVE_PATH_RE = /^\/(?:api|rest|auth|functions|storage)\//i;

function isOAuthCallbackUrl(url) {
  const oauthParams = [
    'code',
    'state',
    'sb_flow_id',
    'error',
    'error_code',
    'error_description',
    'access_token',
    'refresh_token',
    'id_token',
    'token_hash',
    'token',
    'type',
  ];
  return (
    url.pathname.startsWith('/auth/') ||
    oauthParams.some((p) => url.searchParams.has(p))
  );
}

function isCacheableResponse(response) {
  if (!response || response.status !== 200 || response.type !== 'basic') return false;
  const cacheControl = (response.headers.get('cache-control') || '').toLowerCase();
  if (cacheControl.includes('no-store') || cacheControl.includes('private')) return false;
  return true;
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) =>
      Promise.allSettled(APP_SHELL.map((asset) => cache.add(asset)))
    )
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

  // Never intercept authenticated requests, API paths, assetlinks.json, sw.js, or OAuth callbacks
  if (
    request.headers.has('authorization') ||
    SENSITIVE_PATH_RE.test(url.pathname) ||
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
          if (isCacheableResponse(response) && contentType.includes('text/html')) {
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

  const isHashedAsset = url.pathname.startsWith('/assets/');
  const expectsStaticAsset = isHashedAsset || STATIC_ASSET_EXT_RE.test(url.pathname);
  if (!expectsStaticAsset) {
    return;
  }

  // Network-first for mutable manifest/icons so updates apply promptly
  if (!isHashedAsset) {
    event.respondWith(
      fetch(request)
        .then((response) => {
          const contentType = (response.headers.get('content-type') || '').toLowerCase();
          if (isCacheableResponse(response) && !contentType.includes('text/html')) {
            const clone = response.clone();
            event.waitUntil(caches.open(CACHE_NAME).then((cache) => cache.put(request, clone)));
          }
          return response;
        })
        .catch(() => caches.match(request))
    );
    return;
  }

  // Cache-first strictly for immutable hashed /assets/* bundles
  event.respondWith(
    caches.match(request).then((cached) => {
      if (cached) {
        const cachedType = (cached.headers.get('content-type') || '').toLowerCase();
        if (!cachedType.includes('text/html')) {
          return cached;
        }
      }

      return fetch(request)
        .then((response) => {
          const contentType = (response.headers.get('content-type') || '').toLowerCase();
          if (response.ok && contentType.includes('text/html')) {
            return new Response('Stale asset not found', {
              status: 404,
              statusText: 'Not Found',
              headers: { 'Content-Type': 'text/plain; charset=utf-8' },
            });
          }

          if (isCacheableResponse(response)) {
            const clone = response.clone();
            event.waitUntil(caches.open(CACHE_NAME).then((cache) => cache.put(request, clone)));
          }
          return response;
        })
        .catch(() =>
          cached ||
          new Response('Asset unavailable offline', {
            status: 503,
            statusText: 'Service Unavailable',
            headers: { 'Content-Type': 'text/plain; charset=utf-8' },
          })
        );
    })
  );
});
