// 大檔(AI 模型、函式庫)快取優先;程式碼網路優先,離線時用快取。更新 vendor/ 時把 HEAVY 版本加一。
const HEAVY = 'rb-heavy-1', APP = 'rb-app-1';
const SHELL = ['./', 'css/style.css', 'js/main.js', 'js/world.js', 'js/vision.js', 'js/pedal.js', 'js/race.js', 'js/net.js', 'js/audio.js', 'manifest.webmanifest', 'icons/icon-192.png'];
self.addEventListener('install', (e) => e.waitUntil(caches.open(APP).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting())));
self.addEventListener('activate', (e) => e.waitUntil(caches.keys()
  .then((ks) => Promise.all(ks.filter((k) => k.startsWith('rb-') && k !== HEAVY && k !== APP).map((k) => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  const heavy = url.pathname.includes('/vendor/');
  e.respondWith((async () => {
    const cache = await caches.open(heavy ? HEAVY : APP), key = url.pathname;
    if (heavy) { const hit = await cache.match(key); if (hit) return hit; }
    try {
      const res = await fetch(e.request);
      if (res.status === 200) { const copy = res.clone(); e.waitUntil(cache.put(key, copy).catch(() => {})); }
      return res;
    } catch (err) { const hit = await cache.match(key); if (hit) return hit; throw err; }
  })());
});
