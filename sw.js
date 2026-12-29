// Service worker: keeps the app shell and game data available offline and tells the page when
// a new version is ready. Game images are not cached here; they live in IndexedDB.
// Keep VERSION in step with APP_VERSION in js/version.js.
const VERSION = '1.68.0';
const CACHE = `shelf-${VERSION}`;
const SHELL = [
  './', 'index.html', 'manifest.webmanifest',
  'css/app.css', 'fonts/fonts.css', 'fonts/fraunces.woff2', 'fonts/nunito.woff2', 'fonts/caveat.woff2',
  'js/main.js', 'js/version.js', 'js/util.js', 'js/store.js', 'js/status.js', 'js/images.js',
  'js/io.js', 'js/zip.js', 'js/media.js', 'js/coverflow.js', 'js/wall.js', 'js/spines.js', 'js/stats.js', 'js/peek.js', 'js/mode.js', 'js/sfx.js', 'js/fx.js', 'js/appexport.js', 'js/cullreasons.js', 'js/ratings.js', 'js/icons.js', 'js/quick.js', 'js/stamp.js', 'js/detail.js', 'js/pickstage.js', 'js/reset.js', 'js/library.js', 'js/bggcoll.js', 'js/howto.js', 'js/qr.js', 'js/handoff.js', 'js/channels.js', 'js/gamefiles.js', 'js/copystamp.js', 'js/editlock.js', 'js/toplists.js', 'js/sync.js', 'js/fullscreen.js', 'js/autoplay.js',
  'icons/favicon.svg', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/apple-touch-icon.png',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => Promise.allSettled(SHELL.map((u) => c.add(u)))).catch(() => {}));      // one file that is not there (a copy without data/) must not stop the rest
});

self.addEventListener('message', (e) => { if (e.data === 'skip') self.skipWaiting(); });

self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k.startsWith('shelf-') && k !== CACHE) await caches.delete(k);
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  const url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== location.origin) return;
  if (/\/api\//.test(url.pathname)) return;          // the lookup helper is asked live every time: a cached "it is running" would be wrong once it is stopped
  const isStatic = /\/(fonts|icons)\//.test(url.pathname);
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    if (isStatic) {
      const hit = await cache.match(req);
      if (hit) return hit;
    }
    try {
      const res = await fetch(req, { cache: 'no-cache' });
      if (res.ok) cache.put(req, res.clone());
      return res;
    } catch {
      const hit = await cache.match(req, { ignoreSearch: true });
      if (hit) return hit;
      if (req.mode === 'navigate') return (await cache.match('index.html')) || Response.error();
      return Response.error();
    }
  })());
});
