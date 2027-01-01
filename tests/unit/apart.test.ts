import { afterEach, beforeEach, expect, it, vi } from 'vitest';

/** The scenes to measure a phone with are opened by the address, and only in a preview build (`src/platform/apart.ts`, #41). That nothing of their pages is in what players get is in trial.test.ts. */

/** What a page asks of the storage that the browser keeps for this address. */
let asked: string[];
const KEPT = ['localStorage', 'sessionStorage', 'indexedDB', 'caches'] as const;
let real: Record<(typeof KEPT)[number], object>;

beforeEach(() => {
  asked = [];
  const spy = (name: string) => new Proxy({}, { get: (_, what) => (asked.push(`${name}.${String(what)}`), () => null), has: (_, what) => (asked.push(`${what as string} in ${name}`), false) });
  real = { localStorage: spy('localStorage'), sessionStorage: spy('sessionStorage'), indexedDB: spy('indexedDB'), caches: spy('caches') };
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetModules();
});

/** Opens a page with such an address, as the first thing that the game does. */
async function opened(search: string, preview: boolean) {
  const page = { ...real } as Record<string, unknown>;
  vi.stubGlobal('__PREVIEW__', preview);
  vi.stubGlobal('location', { search });
  vi.stubGlobal('window', page);
  for (const name of KEPT) vi.stubGlobal(name, real[name]);
  vi.resetModules();
  const { TRIAL } = await import('../../src/platform/apart.ts');
  // `expect` looks into what it is given, so this is read before that.
  return { TRIAL, page, asked: [...asked], own: KEPT.filter((name) => page[name] !== real[name]) };
}

it.each(['?scene=raid', '?scene=forest', '?scene=warden', '?scene', '?scene=else', ''])('in what players get %j opens an ordinary game, with the storage that the browser has', async (search) => {
  const { TRIAL, own, asked } = await opened(search, false);
  expect(TRIAL).toBeNull();
  expect([own, asked]).toEqual([[], []]);
});

it.each([['?scene=raid', 'raid'], ['?scene=forest', 'forest'], ['?scene=warden', 'warden'], ['?scene', 'list'], ['?scene=else', 'list']])('in a preview %j opens %s, which has a storage of its own and asks nothing of the real one', async (search, name) => {
  const { TRIAL, page, own, asked } = await opened(search, true);
  expect(TRIAL).toBe(name);
  expect([own, asked]).toEqual([[...KEPT], []]);
  expect([page.indexedDB, page.caches]).toEqual([undefined, undefined]);
  const [local, session] = [page.localStorage, page.sessionStorage] as [Storage, Storage];
  local.setItem('a', '1');
  expect([local.getItem('a'), session.getItem('a')]).toEqual(['1', null]);
  local.clear();
  expect(local.length).toBe(0);
});

it('an ordinary page of a preview keeps the storage that the browser has', async () => {
  const { TRIAL, own, asked } = await opened('?map=test', true);
  expect(TRIAL).toBeNull();
  expect([own, asked]).toEqual([[], []]);
});
