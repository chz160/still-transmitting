/**
 * The service worker: keeps the whole game on the phone, so that it starts without a connection. scripts/build-sw.mjs fills in the two names below
 * and writes the result to dist/sw.js. One copy of this file belongs to one build of the game.
 *
 * - A build is stored as a whole, in a place of its own, or not at all. If that fails, the browser drops this worker and the one before goes on.
 * - A page always gets the start page of this build. What it asks for after that has a hash in its name, so a page of another build that is still open in
 *   some tab gets its own files, for as long as it is open. That is why this worker may take over at once, and a reload is enough to get a new build.
 * - Nothing here ever reloads a page.
 */
/** Path of every file, and the hash that its content must have. */
const FILES = __FILES__;
const PREFIX = 'still-transmitting/';
const CACHE = PREFIX + __VERSION__;

self.addEventListener('install', (e) => e.waitUntil(store().then(() => self.skipWaiting())));

// The first page was there before its worker. It must hear about a new build too.
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));

async function store() {
  const fresh = !(await caches.has(CACHE));
  try {
    const cache = await caches.open(CACHE);
    // While a new build goes online, a server may still answer with files of the old one. The hash finds that out. Files under /assets have just been
    // loaded by the page, so they may come from the browser's own store.
    await cache.addAll(Object.entries(FILES).map(([path, integrity]) => new Request(path, { integrity, cache: path.startsWith('/assets/') ? 'default' : 'no-cache' })));
  } catch (e) {
    if (fresh) await caches.delete(CACHE);
    throw e;
  }
}

self.addEventListener('fetch', (e) => {
  const { method, url } = e.request;
  const { origin, pathname } = new URL(url);
  if (method !== 'GET' || origin !== self.location.origin) return;
  const path = pathname === '/index.html' ? '/' : pathname;
  // Everything else, such as /api/, goes its way as if there were no worker.
  if (Object.hasOwn(FILES, path) || path.startsWith('/assets/')) e.respondWith(answer(e.request, path));
});

async function answer(request, path) {
  try {
    const own = await caches.match(path, { cacheName: CACHE, ignoreVary: true });
    if (own) return own;
    const other = path.startsWith('/assets/') && (await caches.match(path, { ignoreVary: true }));
    if (other) return other;
  } catch {
    // The browser does not hand it over. There may still be a connection.
  }
  return fetch(request);
}

/** A page says that it has started, and which script it runs. */
self.addEventListener('message', (e) => {
  if (Object.hasOwn(FILES, e.data?.started ?? '')) e.waitUntil(clean(e.source.id));
});

/** Takes away older builds once nobody uses them. */
async function clean(page) {
  const others = (await caches.keys()).filter((name) => name.startsWith(PREFIX) && name !== CACHE);
  // One of them may be the next build, on its way in.
  if (!others.length || self.registration.installing || self.registration.waiting) return;
  const open = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
  if (open.every((c) => c.id === page)) await Promise.all(others.map((name) => caches.delete(name)));
}
