// Офлайн-кэш: приложение открывается без интернета.
const CACHE = 'moneta-v3';
const FILES = [
  './', './index.html', './style.css?v=1', './manifest.json', './icon.svg', './icon-192.png', './icon-512.png',
  './js/main.js?v=1', './js/store.js', './js/defaults.js', './js/parse.js', './js/ui.js', './js/add.js', './js/home.js',
  './js/ops.js', './js/accounts.js', './js/cats.js', './js/stats.js', './js/inbox.js', './js/more.js', './js/voice.js',
  './js/receipt.js', './js/ai.js', './js/ocr.js', './js/goals.js', './js/insights.js', './js/qr.js',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});

// Сначала сеть (чтобы обновления приходили сразу), без сети — кэш.
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  e.respondWith(
    fetch(e.request).then((res) => {
      const copy = res.clone();
      caches.open(CACHE).then((c) => c.put(e.request, copy));
      return res;
    }).catch(() => caches.match(e.request, { ignoreSearch: url.pathname.endsWith('index.html') || url.pathname.endsWith('/') }).then((r) => r || caches.match('./index.html'))),
  );
});
