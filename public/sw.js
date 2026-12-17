const CACHE_NAME = 'shiraz-traffic-pwa-v15';
const CORE_ASSETS = [
  '/',
  '/index.html',
  '/manifest.webmanifest',
  '/audio/alerts/bump.wav?v=7',
  '/audio/alerts/pothole.wav?v=7',
  '/audio/alerts/camera.wav?v=7',
  '/audio/alerts/police.wav?v=7',
  '/audio/alerts/urgent.wav?v=7',
  '/audio/nav/start.mp3?v=5',
  '/audio/nav/turn_right.mp3?v=5',
  '/audio/nav/turn_left.mp3?v=5',
  '/audio/nav/uturn.mp3?v=8',
  '/audio/nav/exit_right.mp3?v=8',
  '/audio/nav/exit_left.mp3?v=9',
  '/audio/nav/go_straight.mp3?v=5',
  '/audio/nav/roundabout_1.mp3?v=5',
  '/audio/nav/roundabout_2.mp3?v=5',
  '/audio/nav/roundabout_3.mp3?v=5',
  '/audio/nav/roundabout_4.mp3?v=5',
  '/audio/nav/speed_cam.mp3?v=5',
  '/audio/nav/police.mp3?v=5',
  '/audio/nav/crash_jam.mp3?v=5',
  '/audio/nav/arrive.mp3?v=5',
  '/audio/nav/then_right.mp3?v=11',
  '/audio/nav/then_left.mp3?v=11',
  '/audio/nav/then_uturn.mp3?v=11',
  '/audio/nav/then_straight.mp3?v=11',
  '/audio/nav_warm/start.mp3?v=10',
  '/audio/nav_warm/turn_right.mp3?v=10',
  '/audio/nav_warm/turn_left.mp3?v=10',
  '/audio/nav_warm/uturn.mp3?v=10',
  '/audio/nav_warm/exit_right.mp3?v=10',
  '/audio/nav_warm/exit_left.mp3?v=10',
  '/audio/nav_warm/go_straight.mp3?v=10',
  '/audio/nav_warm/roundabout_1.mp3?v=10',
  '/audio/nav_warm/roundabout_2.mp3?v=10',
  '/audio/nav_warm/roundabout_3.mp3?v=10',
  '/audio/nav_warm/roundabout_4.mp3?v=11',
  '/audio/nav_warm/speed_cam.mp3?v=11',
  '/audio/nav_warm/police.mp3?v=11',
  '/audio/nav_warm/crash_jam.mp3?v=11',
  '/audio/nav_warm/arrive.mp3?v=11',
  '/audio/nav_warm/then_right.mp3?v=13',
  '/audio/nav_warm/then_left.mp3?v=13',
  '/audio/nav_warm/then_uturn.mp3?v=13',
  '/audio/nav_warm/then_straight.mp3?v=13',
];

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') self.skipWaiting();
});

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(CORE_ASSETS))
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))).then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;
  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin) return;

  // Never intercept or cache Vite dev server modules / HMR / live API & health endpoints
  if (
    url.pathname.startsWith('/src/') ||
    url.pathname.startsWith('/@') ||
    url.pathname.startsWith('/node_modules/') ||
    url.pathname.startsWith('/api/') ||
    url.pathname === '/health' ||
    url.pathname === '/ready' ||
    url.pathname === '/metrics' ||
    url.searchParams.has('t') ||
    url.searchParams.has('import')
  ) {
    return;
  }

  // Cache-first only for immutable static audio/fonts/manifest assets
  const isStaticAsset =
    url.pathname.startsWith('/audio/') ||
    /\.(mp3|woff2?|png|svg|ico|webmanifest)$/.test(url.pathname);

  if (isStaticAsset) {
    event.respondWith(
      caches.match(event.request).then((cached) =>
        cached ||
        fetch(event.request).then((res) => {
          if (res.ok) {
            const copy = res.clone();
            caches.open(CACHE_NAME).then((c) => c.put(event.request, copy));
          }
          return res;
        })
      )
    );
    return;
  }

  // Network-first for HTML/JS/CSS so updates always take effect immediately (offline fallback to cache)
  event.respondWith(
    fetch(event.request)
      .then((res) => {
        if (res.ok) {
          const copy = res.clone();
          caches.open(CACHE_NAME).then((c) => c.put(event.request, copy));
        }
        return res;
      })
      .catch(() => caches.match(event.request).then((c) => c || caches.match('/index.html')))
  );
});
