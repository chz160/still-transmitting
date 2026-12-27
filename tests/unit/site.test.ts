import { expect, it } from 'vitest';
import { serveSite } from '../../worker/site.ts';

const body = new TextEncoder().encode('hello').buffer as ArrayBuffer;
const files = { '/index.html': { body, etag: '"a"' }, '/assets/x-123.js': { body, etag: '"b"' } };
const get = (path: string, init?: RequestInit) => serveSite(new Request(`https://game.test${path}`, init), files);

it('serves files with the right type and caching', async () => {
  const home = get('/');
  expect(await home.text()).toBe('hello');
  expect(home.headers.get('content-type')).toContain('text/html');
  expect(home.headers.get('cache-control')).toBe('no-cache');
  expect(get('/assets/x-123.js').headers.get('cache-control')).toContain('immutable');
});

it('answers unchanged, missing and wrong requests correctly', () => {
  expect(get('/', { headers: { 'if-none-match': 'W/"a"' } }).status).toBe(304);
  expect(get('/nope').status).toBe(404);
  expect(get('/constructor').status).toBe(404);
  expect(get('/', { method: 'POST' }).status).toBe(405);
});
