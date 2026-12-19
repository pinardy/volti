/* Volti service worker (generated at build time from src/sw.template.js). */
const VERSION = '__VERSION__';
const PRECACHE = "__PRECACHE__";
const CACHE = `volti-${VERSION}`;
const RUNTIME = 'volti-runtime';
const scope = self.registration.scope;

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) => cache.addAll(PRECACHE.map((path) => new URL(path, scope).href)))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          // Also clears caches left by the app's working name, Leggio.
          keys.filter((k) => /^(volti|leggio)-/.test(k) && k !== CACHE && k !== RUNTIME).map((k) => caches.delete(k)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET' || !request.url.startsWith(scope)) return;
  event.respondWith(
    (async () => {
      // ignoreVary: static hosts often send "Vary: Origin", which would otherwise make cached files miss.
      if (request.mode === 'navigate') {
        const shell = await caches.match(new URL('index.html', scope).href, { ignoreVary: true });
        if (shell) return shell;
      }
      const cached = await caches.match(request, { ignoreVary: true, ignoreSearch: request.mode === 'navigate' });
      if (cached) return cached;
      const response = await fetch(request);
      if (response.ok) {
        const copy = response.clone();
        caches.open(RUNTIME).then((cache) => cache.put(request, copy));
      }
      return response;
    })(),
  );
});
