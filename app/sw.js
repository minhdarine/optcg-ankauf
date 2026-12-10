// Service Worker: App offline verfügbar machen.
// - App-Dateien: beim Installieren speichern
// - data/cards.json: erst Netz, sonst gespeicherte Version
// - Kartenbilder: einmal geladen, dann aus dem Speicher
const APP = 'app-v10';
const DATA = 'data';
const IMG = 'img';
const FILES = ['./', 'index.html', 'style.css', 'app.js', 'manifest.webmanifest', 'icon-180.png', 'icon-192.png', 'icon-512.png', 'ui/banner.webp', 'ui/clouds.webp', 'ui/blob.gif', 'ui/blob.png'];

self.addEventListener('install', (e) => {
  e.waitUntil(Promise.all([
    caches.open(APP).then((c) => c.addAll(FILES)),
    caches.open(DATA).then((c) => c.add('data/cards.json')),
  ]).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => ![APP, DATA, IMG].includes(k)).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET') return;

  if (url.pathname.endsWith('/data/cards.json')) {
    e.respondWith(
      fetch(e.request).then((res) => {
        const copy = res.clone();
        caches.open(DATA).then((c) => c.put('data/cards.json', copy));
        return res;
      }).catch(() => caches.match('data/cards.json'))
    );
    return;
  }

  if (url.origin === location.origin && url.pathname.includes('/img/')) {
    // Kartenbilder: einmal geladen, dann immer aus dem Speicher
    e.respondWith(
      caches.open(IMG).then(async (c) => {
        const hit = await c.match(e.request);
        if (hit) return hit;
        const res = await fetch(e.request);
        if (res.ok) c.put(e.request, res.clone());
        return res;
      })
    );
    return;
  }

  if (url.origin === location.origin) {
    // App-Dateien: Netz zuerst, am Browser-Zwischenspeicher vorbei (damit Updates sofort ankommen),
    // offline aus dem Speicher
    e.respondWith(
      fetch(e.request, { cache: 'no-cache' }).then((res) => {
        const copy = res.clone();
        caches.open(APP).then((c) => c.put(e.request, copy));
        return res;
      }).catch(() => caches.match(e.request, { ignoreSearch: true }).then((r) => r || caches.match('index.html')))
    );
  }
});
