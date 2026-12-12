// Service Worker: يعمل بدون إنترنت (cache-first للواجهة + تحديث في الخلفية)
const VERSION = 'rasael-v7';
const SHELL = [
  './', 'index.html', 'manifest.webmanifest', 'css/app.css', 'css/intro.css', 'icons/icon.svg', 'icons/icon-192.png',
  'js/app.js', 'js/intro.js', 'js/ui.js', 'js/db.js', 'js/state.js', 'js/bridge.js', 'js/campaign.js', 'js/excel.js', 'js/report.js', 'js/updates.js', 'version.json', 'vendor/exceljs.min.js', 'vendor/anime.esm.min.js', 'vendor/fonts/aref-ruqaa-arabic-700-normal.woff2',
  'js/screens/home.js', 'js/screens/wizard.js', 'js/screens/live.js', 'js/screens/history.js', 'js/screens/library.js', 'js/screens/settings.js',
  'js/engine/text.js', 'js/engine/phone.js', 'js/engine/sms.js', 'js/engine/csv.js', 'js/engine/dictionary.js', 'js/engine/table.js', 'js/engine/template.js', 'js/engine/sheet.js',
  'workers/excel.worker.js', 'vendor/xlsx.mjs', 'vendor/fonts/fonts.css',
  ...[300, 400, 500, 600, 700].flatMap((w) => ['arabic', 'latin'].map((s) => `vendor/fonts/ibm-plex-sans-arabic-${s}-${w}-normal.woff2`)),
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => Promise.all(SHELL.map((u) => c.add(u).catch(() => null)))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== VERSION).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== location.origin) return;
  e.respondWith(caches.open(VERSION).then(async (cache) => {
    const hit = await cache.match(req, { ignoreSearch: true });
    const net = fetch(req).then((res) => { if (res && res.ok) cache.put(req, res.clone()); return res; }).catch(() => null);
    if (hit) { e.waitUntil(net); return hit; }
    const res = await net;
    return res || (req.mode === 'navigate' ? cache.match('index.html') : Response.error());
  }));
});
