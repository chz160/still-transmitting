export interface SiteFile {
  body: ArrayBuffer;
  etag: string;
}

const TYPES: Record<string, string> = {
  html: 'text/html; charset=utf-8',
  js: 'text/javascript; charset=utf-8',
  css: 'text/css; charset=utf-8',
  json: 'application/json; charset=utf-8',
  webmanifest: 'application/manifest+json; charset=utf-8',
  svg: 'image/svg+xml; charset=utf-8',
  png: 'image/png',
  txt: 'text/plain; charset=utf-8',
};

export function serveSite(request: Request, files: Record<string, SiteFile>): Response {
  if (request.method !== 'GET' && request.method !== 'HEAD') return new Response('Method not allowed', { status: 405, headers: { allow: 'GET, HEAD' } });
  const { pathname } = new URL(request.url);
  const path = pathname === '/' ? '/index.html' : pathname;
  const file = Object.hasOwn(files, path) ? files[path] : undefined;
  if (!file) return new Response('Not found', { status: 404, headers: { 'content-type': 'text/plain' } });
  const headers = new Headers({
    'content-type': TYPES[path.split('.').pop()!] ?? 'application/octet-stream',
    // Vite puts a content hash in everything under /assets, so those never change. The rest is checked every time.
    'cache-control': path.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache',
    etag: file.etag,
    'x-content-type-options': 'nosniff',
    'referrer-policy': 'no-referrer',
  });
  // Compression in transit turns a strong etag into a weak one, so compare without the prefix.
  const seen = request.headers.get('if-none-match')?.replace(/^W\//, '');
  if (seen === file.etag) return new Response(null, { status: 304, headers });
  return new Response(request.method === 'HEAD' ? null : file.body, { headers });
}
