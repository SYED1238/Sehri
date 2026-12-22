const CACHE_NAME = 'markaz-sehri-v7';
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

const STUDENT_DISPATCH_TAG_MARKER = 'sehri-student-dispatch-';
const RIDER_DISPATCH_TAG_MARKER = 'sehri-rider-dispatch-';
const ADMIN_TAG_MARKER = 'sehri-admin-';

function isLiveDispatchTag(tag) {
  const s = String(tag || '');
  return s.includes(STUDENT_DISPATCH_TAG_MARKER) || s.includes(RIDER_DISPATCH_TAG_MARKER);
}

function isAllowedGoogleMapsUrl(rawUrl) {
  if (!rawUrl) return false;
  try {
    const parsed = new URL(String(rawUrl));
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    return (
      (host === 'www.google.com' || host === 'google.com') &&
      parsed.pathname.startsWith('/maps')
    ) || host === 'maps.google.com';
  } catch {
    return false;
  }
}

function resolveSameOriginTargetUrl(rawUrl, fallbackPath = '/') {
  try {
    const parsed = new URL(String(rawUrl || fallbackPath), self.location.origin);
    if (parsed.origin !== self.location.origin || parsed.pathname.startsWith('/admin')) {
      return fallbackPath;
    }
    return `${parsed.pathname}${parsed.search}${parsed.hash}`;
  } catch {
    return fallbackPath;
  }
}

async function clearLiveDispatchNotifications() {
  if (!self.registration || typeof self.registration.getNotifications !== 'function') return;
  try {
    const existing = await self.registration.getNotifications();
    existing.forEach((notif) => {
      if (isLiveDispatchTag(notif.tag)) {
        notif.close();
      }
    });
  } catch {
    // ignore browser notification listing error
  }
}

// Push Event — handles server-side Web Push for Student & Rider live updates (never Admin)
self.addEventListener('push', (event) => {
  let payload = {};
  try {
    payload = event.data ? event.data.json() : {};
  } catch {
    payload = {
      title: 'Markaz Sehri Update',
      body: event.data ? event.data.text() : 'Your delivery status has updated.',
    };
  }

  const rawPortal = String(payload.portal || payload.data?.portal || '').trim().toLowerCase();
  const tag = String(payload.tag || '').trim();
  if (rawPortal === 'admin' || tag.includes(ADMIN_TAG_MARKER)) {
    return;
  }
  if (!isLiveDispatchTag(tag)) {
    return;
  }

  const isRider = tag.includes(RIDER_DISPATCH_TAG_MARKER) || rawPortal === 'rider';
  const fallbackPath = isRider ? '/rider' : '/';
  const targetUrl = resolveSameOriginTargetUrl(payload.url || payload.data?.url, fallbackPath);
  const rawMapsUrl = payload.mapsUrl || payload.data?.mapsUrl || '';
  const safeMapsUrl = isAllowedGoogleMapsUrl(rawMapsUrl) ? String(rawMapsUrl) : '';
  const silent = Boolean(payload.silent);
  const renotify = silent ? false : typeof payload.renotify === 'boolean' ? payload.renotify : true;

  const title = String(
    payload.title || (isRider ? 'Rider Dispatch · Markaz Sehri' : 'Sehri Status · Markaz Sehri')
  );
  const body = String(
    payload.body ||
      (isRider ? 'Tap to open volunteer rider dispatch.' : 'Tap to track today’s Sehri delivery.')
  );

  const notifProto =
    typeof Notification !== 'undefined' && Notification.prototype ? Notification.prototype : null;
  const supportsActions = !notifProto || 'actions' in notifProto;
  const supportsVibrate = !notifProto || 'vibrate' in notifProto;

  const actions = supportsActions
    ? isRider && safeMapsUrl
      ? [
          { action: 'directions', title: 'Directions' },
          { action: 'open_app', title: 'Open Rider' },
        ]
      : [{ action: 'open_app', title: isRider ? 'Open Rider' : 'Track Live' }]
    : [];

  const options = {
    body,
    icon: '/icons/icon-192.png',
    badge: '/icons/icon-192.png',
    tag,
    renotify,
    silent,
    requireInteraction: false,
    data: {
      url: targetUrl,
      portal: isRider ? 'rider' : 'recipient',
      mapsUrl: safeMapsUrl,
    },
    ...(!silent && supportsVibrate ? { vibrate: [200, 100, 200] } : {}),
    ...(actions.length > 0 ? { actions } : {}),
  };

  event.waitUntil(
    self.registration.showNotification(title, options).catch(() =>
      self.registration.showNotification(title, {
        body,
        icon: '/icons/icon-192.png',
        badge: '/icons/icon-192.png',
        tag,
        data: { url: targetUrl, portal: isRider ? 'rider' : 'recipient', mapsUrl: safeMapsUrl },
      })
    )
  );
});

self.addEventListener('notificationclick', (event) => {
  const notif = event.notification;
  const action = String(event.action || '');
  const data = (notif && notif.data) || {};
  const isRider =
    String(notif?.tag || '').includes(RIDER_DISPATCH_TAG_MARKER) || data.portal === 'rider';

  if (notif) notif.close();

  if (action === 'dismiss') {
    return;
  }

  if (action === 'directions' && isAllowedGoogleMapsUrl(data.mapsUrl)) {
    event.waitUntil(self.clients.openWindow(data.mapsUrl));
    return;
  }

  const targetPath = resolveSameOriginTargetUrl(data.url, isRider ? '/rider' : '/');
  const fullTargetUrl = new URL(targetPath, self.location.origin).href;

  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((windowClients) => {
      for (const client of windowClients) {
        if (client.url && client.url.startsWith(self.location.origin)) {
          if ('focus' in client) {
            return client
              .focus()
              .then(() => ('navigate' in client ? client.navigate(fullTargetUrl).catch(() => client) : client));
          }
        }
      }
      return self.clients.openWindow(fullTargetUrl);
    })
  );
});

self.addEventListener('message', (event) => {
  const msg = event?.data;
  if (!msg || typeof msg !== 'object') return;
  if (msg.type === 'CLEAR_LIVE_NOTIFICATIONS') {
    event.waitUntil(clearLiveDispatchNotifications());
  }
});
