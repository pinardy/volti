/* Volti service worker (generated at build time from src/sw.template.js). */
const VERSION = '__VERSION__';
const PRECACHE = "__PRECACHE__";
const CACHE = `volti-${VERSION}`;
const RUNTIME = 'volti-runtime';
/** PDFs shared to Volti, kept until the app takes them (see openWith.ts). */
const SHARED = 'volti-shared';
/** Which version each open window runs: one entry per window, holding the name of that version's cache. */
const PAGES = 'volti-pages';
const scope = self.registration.scope;
const url = (path) => new URL(path, scope).href;
const pageKey = (id) => url(`open-page/${id}`);

/*
 * Updates. A new version takes over as soon as it is stored, so the next opening runs it even if a
 * window was left open or the tablet threw the app out of memory. Windows already open keep
 * running their own version, for days perhaps, and load parts of it on demand: so its cache stays
 * until no window uses it, and each window is answered from its own version first.
 */

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE);
      // Past the browser's own cache, which may still hold the last version of a file. Names in
      // assets/ change with their content, so those are safe to take from it.
      await cache.addAll(PRECACHE.map((path) => new Request(url(path), { cache: path.startsWith('assets/') ? 'default' : 'reload' })));
      // The host may be behind as well. An index.html of another version would open to a blank
      // screen, so give up: the version in use stays, and the next opening tries again.
      const html = await (await cache.match(url('index.html'), { ignoreVary: true })).text();
      if ((html.match(/assets\/[^"']+/g) ?? []).some((path) => !PRECACHE.includes(path))) throw new Error('index.html is of another version');
      await self.skipWaiting();
    })(),
  );
});

// Nothing is deleted here: windows of the last version are still open.
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));

/** The cache of the version a window runs. Unknown if this worker, or one like it, did not open the window. */
async function versionOf(id) {
  const entry = id && (await caches.match(pageKey(id), { cacheName: PAGES }));
  return entry ? entry.text() : undefined;
}

/** A window opens with this version: remove the caches no other window needs, then note its version. */
async function pageOpened(id) {
  const open = (await self.clients.matchAll({ type: 'window', includeUncontrolled: true })).filter((c) => c.url.startsWith(scope));
  const used = await Promise.all(open.map((c) => versionOf(c.id)));
  const keys = await caches.keys();
  // Oldest first, so whatever follows this version's cache belongs to a newer one, perhaps still being filled.
  const older = keys.slice(0, Math.max(0, keys.indexOf(CACHE))).filter((k) => k.startsWith('volti-') && ![RUNTIME, SHARED, PAGES].includes(k));
  // A window of unknown version may need any of them.
  const unused = used.includes(undefined) ? [] : older.filter((k) => !used.includes(k));
  // Also clears caches left by the app's working name, Leggio.
  await Promise.all([...unused, ...keys.filter((k) => k.startsWith('leggio-'))].map((k) => caches.delete(k)));

  const pages = await caches.open(PAGES);
  const stillOpen = open.map((c) => pageKey(c.id));
  await Promise.all((await pages.keys()).filter((entry) => !stillOpen.includes(entry.url)).map((entry) => pages.delete(entry)));
  if (id) await pages.put(pageKey(id), new Response(CACHE));
}

// A window asks which version it runs and which the next opening gets, to say when a newer one is ready (see update.ts).
self.addEventListener('message', (event) => {
  const port = event.ports[0];
  if (event.data?.volti !== 'versions' || !port) return;
  event.waitUntil(versionOf(event.source?.id).then((own) => port.postMessage({ own, newest: CACHE })));
});

/** A stored file, from the version that asks for it. */
async function stored(event) {
  const { request, clientId } = event;
  // ignoreVary: static hosts often send "Vary: Origin", which would otherwise make cached files miss.
  const options = { ignoreVary: true };
  let version = await versionOf(clientId);
  if (!version && request.referrer.startsWith(url('assets/'))) {
    // Asked by a script rather than a window, such as the PDF worker: its version is one that has that script.
    for (const key of await caches.keys()) {
      if (await caches.match(request.referrer, { ...options, cacheName: key })) {
        version = key;
        break;
      }
    }
  }
  const own = version && (await caches.match(request, { ...options, cacheName: version }));
  // Otherwise the oldest that has it: windows of unknown version were open before this version came.
  return own || caches.match(request, options);
}

self.addEventListener('fetch', (event) => {
  const request = event.request;
  // Volti chosen in the share sheet: keep the PDFs, then open the app, which takes them.
  if (request.method === 'POST' && request.url === url('share-target')) {
    event.respondWith(
      (async () => {
        try {
          const form = await request.formData();
          const cache = await caches.open(SHARED);
          let n = 0;
          for (const file of form.getAll('scores')) {
            if (typeof file === 'string') continue;
            const headers = { 'content-type': file.type || 'application/pdf', 'x-name': encodeURIComponent(file.name) };
            await cache.put(url(`shared/${Date.now()}-${n++}`), new Response(file, { headers }));
          }
        } catch {
          /* Nothing usable was shared: the app just opens. */
        }
        return Response.redirect(url('?shared=1'), 303);
      })(),
    );
    return;
  }
  if (request.method !== 'GET' || !request.url.startsWith(scope)) return;
  const opening = request.mode === 'navigate';
  if (opening) event.waitUntil(pageOpened(event.resultingClientId).catch(() => {}));
  event.respondWith(
    (async () => {
      const cached = opening ? await caches.match(url('index.html'), { cacheName: CACHE, ignoreVary: true }) : await stored(event);
      if (cached) return cached;
      const response = await fetch(request);
      // A page has no place in the runtime cache: it would outlive its version.
      if (response.ok && !opening) {
        const copy = response.clone();
        caches.open(RUNTIME).then((cache) => cache.put(request, copy));
      }
      return response;
    })(),
  );
});
