/** Sends every other address of the game to stilltransmitting.com. A Worker of its own, so that the game's Worker knows nothing about it. */
export const HOME = 'stilltransmitting.com';

/**
 * still-transmitting.com was the game itself for some hours on 28 December 2026. A browser that was there keeps the game to play offline, and would go on
 * showing that copy for good: it asks for a new service worker, but takes none from a redirect. So it gets one that clears itself away. The next visit then
 * comes here. It does not reload the open page, and leaves the saved game alone.
 */
export const LAST_WORKER = `self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(leave()));
async function leave() {
  const names = await caches.keys();
  await Promise.all(names.filter((name) => name.startsWith('still-transmitting/')).map((name) => caches.delete(name)));
  await self.registration.unregister();
}
`;

export default {
  fetch(request: Request): Response {
    const to = new URL(request.url);
    // Browsers name a request for a service worker, so whoever just opens the file is led on like everybody else.
    if (to.pathname === '/sw.js' && request.headers.get('service-worker') === 'script') {
      return new Response(LAST_WORKER, { headers: { 'content-type': 'text/javascript; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' } });
    }
    to.protocol = 'https:';
    to.hostname = HOME;
    to.port = '';
    return new Response(null, { status: 301, headers: { location: to.href } });
  },
};
