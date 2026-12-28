import { runInNewContext } from 'node:vm';
import { expect, it } from 'vitest';
import www from '../../worker/www.ts';

const ask = (url: string, headers = {}) => www.fetch(new Request(url, { headers }));

it('leads every other address to the one of the game, always over https, and keeps path and query', () => {
  for (const [from, to] of [
    ['https://www.stilltransmitting.com/', 'https://stilltransmitting.com/'],
    ['http://still-transmitting.com/', 'https://stilltransmitting.com/'],
    ['http://www.still-transmitting.com:8080/a/b?c=d&e=%20', 'https://stilltransmitting.com/a/b?c=d&e=%20'],
    ['https://www.stilltransmitting.com//elsewhere.example/', 'https://stilltransmitting.com//elsewhere.example/'],
    ['https://still-transmitting.com/sw.js', 'https://stilltransmitting.com/sw.js'],
  ] as const) {
    const answer = ask(from);
    expect(answer.status).toBe(301);
    expect(answer.headers.get('location')).toBe(to);
  }
});

it('gives a browser that kept the game a worker that goes away with its files, and only with those', async () => {
  const answer = ask('https://still-transmitting.com/sw.js', { 'service-worker': 'script' });
  expect(answer.status).toBe(200);
  expect(answer.headers.get('content-type')).toContain('javascript');
  expect(answer.headers.get('cache-control')).toBe('no-store');
  expect(ask('https://still-transmitting.com/', { 'service-worker': 'script' }).status).toBe(301);
  const script = await answer.text();

  const on: Record<string, (e: object) => void> = {};
  const done: string[] = [];
  const kept = ['still-transmitting/1', 'something else', 'still-transmitting/2'];
  const self = { addEventListener: (type: string, f: (e: object) => void) => (on[type] = f), skipWaiting: () => done.push('at once'), registration: { unregister: () => done.push('gone') } };
  runInNewContext(script, { self, caches: { keys: () => kept, delete: (name: string) => done.push(name) } });
  expect(Object.keys(on)).toEqual(['install', 'activate']);
  on['install']!({});
  let end: unknown;
  on['activate']!({ waitUntil: (p: unknown) => (end = p) });
  await end;
  expect(done).toEqual(['at once', 'still-transmitting/1', 'still-transmitting/2', 'gone']);
});
