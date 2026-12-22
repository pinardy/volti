/* The service worker template as first published, before updates kept the old version's files: tablets may still run it. Do not update. */
const VERSION = '__VERSION__';
const PRECACHE = "__PRECACHE__";
const CACHE = `volti-${VERSION}`;
const RUNTIME = 'volti-runtime';
/** PDFs shared to Volti, kept until the app takes them (see openWith.ts). */
const SHARED = 'volti-shared';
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
          keys.filter((k) => /^(volti|leggio)-/.test(k) && k !== CACHE && k !== RUNTIME && k !== SHARED).map((k) => caches.delete(k)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  // Volti chosen in the share sheet: keep the PDFs, then open the app, which takes them.
  if (request.method === 'POST' && request.url === new URL('share-target', scope).href) {
    event.respondWith(
      (async () => {
        try {
          const form = await request.formData();
          const cache = await caches.open(SHARED);
          let n = 0;
          for (const file of form.getAll('scores')) {
            if (typeof file === 'string') continue;
            const headers = { 'content-type': file.type || 'application/pdf', 'x-name': encodeURIComponent(file.name) };
            await cache.put(new URL(`shared/${Date.now()}-${n++}`, scope).href, new Response(file, { headers }));
          }
        } catch {
          /* Nothing usable was shared: the app just opens. */
        }
        return Response.redirect(new URL('?shared=1', scope).href, 303);
      })(),
    );
    return;
  }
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
