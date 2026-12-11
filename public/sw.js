/* The build adds all content-hashed assets, including the parser worker and sample modules. */
const ASSETS = [];
const REVISION = 'development';
const prefix = 'vibelens-static:' + self.registration.scope + ':';
const cacheName = prefix + REVISION;
const entry = new URL('index.html', self.registration.scope).href;
const paths = ['index.html', 'favicon.svg', 'manifest.webmanifest', 'logo.svg', 'brand/mark-ink.svg',
  'icons/icon-192.png', 'icons/icon-512.png', 'icons/icon-maskable-512.png', ...ASSETS];
const urls = new Set(paths.map((path) => new URL(path, self.registration.scope).href));

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(cacheName).then((cache) => cache.addAll([...urls])));
});
self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) {
      if (key.startsWith(prefix) && key !== cacheName) await caches.delete(key);
    }
    await self.clients.claim();
  })());
});
self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;
  const url = new URL(event.request.url);
  const navigate = event.request.mode === 'navigate' &&
    (url.pathname === new URL(entry).pathname || url.pathname === new URL(self.registration.scope).pathname);
  if (!navigate && !urls.has(url.href)) return;
  event.respondWith(caches.open(cacheName).then(async (cache) =>
    await cache.match(navigate ? entry : event.request) || fetch(event.request)));
});
