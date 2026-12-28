import { expect, it } from 'vitest';
import { serveSite } from '../../worker/site.ts';

const body = new TextEncoder().encode('hello').buffer as ArrayBuffer;
const files = { '/index.html': { body, etag: '"a"' }, '/assets/x-123.js': { body, etag: '"b"' }, '/sw.js': { body, etag: '"c"' }, '/manifest.webmanifest': { body, etag: '"d"' }, '/icon-192.png': { body, etag: '"e"' } };
const get = (path: string, init?: RequestInit) => serveSite(new Request(`https://game.test${path}`, init), files);

it('serves files with the right type and caching', async () => {
  const home = get('/');
  expect(await home.text()).toBe('hello');
  expect(home.headers.get('content-type')).toContain('text/html');
  expect(home.headers.get('cache-control')).toBe('no-cache');
  expect(get('/assets/x-123.js').headers.get('cache-control')).toContain('immutable');
});

it('has the service worker and the manifest checked every time, or a new version would not be found', () => {
  const types = { '/sw.js': 'text/javascript', '/manifest.webmanifest': 'application/manifest+json', '/icon-192.png': 'image/png' };
  for (const [path, type] of Object.entries(types)) {
    expect(get(path).headers.get('content-type')).toContain(type);
    expect(get(path).headers.get('cache-control')).toBe('no-cache');
  }
  expect(get('/sw.js', { headers: { 'if-none-match': '"c"' } }).status).toBe(304);
});

it('answers unchanged, missing and wrong requests correctly', () => {
  expect(get('/', { headers: { 'if-none-match': 'W/"a"' } }).status).toBe(304);
  expect(get('/nope').status).toBe(404);
  expect(get('/constructor').status).toBe(404);
  expect(get('/', { method: 'POST' }).status).toBe(405);
});
