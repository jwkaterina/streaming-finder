/* Streaming finder service worker: offline app shell, background checks, notifications. */
importScripts('checker.js');
const CACHE = 'sf-v6';
const SHELL = ['./', 'index.html', 'checker.js', 'manifest.webmanifest', 'icon-192.png', 'icon-512.png', 'badge-96.png'];

self.addEventListener('install', e => { e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).then(() => self.skipWaiting())); });
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())); });

// App files: network first so updates arrive, cache when offline. API calls are never cached here.
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin) return;
  e.respondWith(fetch(e.request, { cache: 'no-cache' }).then(r => { const c = r.clone(); caches.open(CACHE).then(x => x.put(e.request, c)); return r; })
    .catch(() => caches.match(e.request).then(r => r || caches.match('index.html'))));
});

async function check() {
  const { found, seasons } = await SFCheck.run();
  await SFCheck.notify(self.registration, found, seasons);
  const cs = await self.clients.matchAll({ type: 'window' });
  for (const c of cs) c.postMessage({ type: 'checked', count: found.length });
  return found.length;
}
self.addEventListener('periodicsync', e => { if (e.tag === 'sf-check') e.waitUntil(check()); });
self.addEventListener('message', e => { if (e.data?.type === 'check') e.waitUntil(check()); });
self.addEventListener('notificationclick', e => {
  e.notification.close();
  const url = new URL(e.notification.data?.url || './#new', self.registration.scope).href;
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(cs => {
    const c = cs.find(x => x.url.startsWith(self.registration.scope));
    if (c) { c.navigate(url); return c.focus(); }
    return self.clients.openWindow(url);
  }));
});
