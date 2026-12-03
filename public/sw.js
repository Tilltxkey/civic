// public/sw.js
const CACHE_NAME  = 'civic-cache-v3';
const OFFLINE_URL = '/offline.html';

// Precache the offline page (and the logo it shows) so it can be served with no network.
self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then(cache => cache.addAll([OFFLINE_URL, '/logo.svg']))
      .then(() => self.skipWaiting())
  );
});

// Drop caches from older versions of this worker.
self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k !== CACHE_NAME).map(k => caches.delete(k))))
      .then(() => clients.claim())
  );
});

self.addEventListener('fetch', event => {
  const req = event.request;

  // Only GETs: leave writes (Supabase inserts, uploads…) entirely to the browser.
  if (req.method !== 'GET') return;

  // Page loads: network first; if the network is down, show the branded offline page.
  // It is returned as a normal 200 response, which Android's Trusted Web Activity expects.
  if (req.mode === 'navigate') {
    event.respondWith(fetch(req).catch(() => caches.match(OFFLINE_URL)));
    return;
  }

  // Everything else: network first, cache if we happen to have it, otherwise a clean network error.
  event.respondWith(
    fetch(req).catch(() => caches.match(req).then(res => res || Response.error()))
  );
});

// ── Push notification handler ────────────────────────────────
self.addEventListener('push', event => {
  if (!event.data) return;

  let payload;
  try { payload = event.data.json(); }
  catch { payload = { title: 'Civic', body: event.data.text() }; }

  const title   = payload.title ?? 'Civic';
  const options = {
    body:    payload.body    ?? '',
    icon:    payload.icon    ?? '/icon-192.png',
    badge:   payload.badge   ?? '/icon-192.png',
    data:    payload.data    ?? {},
    tag:     payload.tag     ?? 'civic-notif',       // replaces same-tag notifications
    renotify: payload.renotify ?? false,
    vibrate: [200, 100, 200],
  };

  event.waitUntil(self.registration.showNotification(title, options));
});

// ── Notification click: open/focus the app ───────────────────
self.addEventListener('notificationclick', event => {
  event.notification.close();
  const url = event.notification.data?.url ?? '/';

  event.waitUntil(
    clients.matchAll({ type: 'window', includeUncontrolled: true }).then(windowClients => {
      // Focus existing tab if open
      for (const client of windowClients) {
        if (client.url.includes(self.location.origin) && 'focus' in client) {
          client.postMessage({ type: 'NOTIF_CLICK', data: event.notification.data });
          return client.focus();
        }
      }
      // Otherwise open a new tab
      if (clients.openWindow) return clients.openWindow(url);
    })
  );
});