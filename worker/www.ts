/** Sends www.stilltransmitting.com to the address without www. A Worker of its own, so that the game's Worker knows nothing about it. */
export const HOME = 'stilltransmitting.com';

export default {
  fetch(request: Request): Response {
    const to = new URL(request.url);
    to.protocol = 'https:';
    to.hostname = HOME;
    to.port = '';
    return new Response(null, { status: 301, headers: { location: to.href } });
  },
};
