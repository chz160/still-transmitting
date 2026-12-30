import { afterEach, describe, expect, it, vi } from 'vitest';
import { decide, remember, scriptOf, triedVersions, type Facts } from '../../src/platform/renewal.ts';

/** The title is open, and another version has come in. */
const title: Facts = { own: 'a', next: 'b', pressed: false, atStart: true, chosen: false, kept: true, tried: ['a'] };
const step = (more: Partial<Facts>) => decide({ ...title, ...more });

describe('what happens with a new version', () => {
  it('is loaded at the start, and offered everywhere else', () => {
    expect(step({})).toBe('load');
    expect(step({ atStart: false })).toBe('offer');
    expect(step({ chosen: true })).toBe('offer');
    expect(step({ atStart: false, chosen: true })).toBe('offer');
  });

  it('is nothing if there is none, or if it is the one that runs, whatever else is true', () => {
    for (const next of [null, 'a']) for (const pressed of [false, true]) for (const kept of [false, true]) for (const tried of [null, []]) expect(step({ next, pressed, kept, tried })).toBe('nothing');
  });

  it('is not loaded by itself a second time, nor where that cannot be known', () => {
    expect(step({ tried: ['a', 'b'] })).toBe('offer');
    expect(step({ tried: null })).toBe('offer');
    expect(step({ tried: ['a', 'c'] })).toBe('load');
  });

  it('is loaded when the player says so, but not over a game that is not saved', () => {
    for (const tried of [null, ['a', 'b']]) for (const atStart of [false, true]) {
      expect(step({ pressed: true, chosen: true, atStart, tried })).toBe('load');
      expect(step({ pressed: true, chosen: true, atStart, tried, kept: false })).toBe('ask');
    }
  });

  /** Plays a visit in which nobody touches anything, and counts how often the page opens itself again. `serves` says what the worker has at each start. */
  function visit(serves: (start: number) => string, runs: (served: string) => string): number {
    const tried: string[] = [];
    let own = 'a';
    for (let start = 0; start < 100; start++) {
      if (!tried.includes(own)) tried.push(own);
      const next = serves(start);
      if (decide({ ...title, own, next, tried }) !== 'load') return start;
      tried.push(next);
      own = runs(next);
    }
    return Infinity;
  }
  it('comes to an end, whatever the server and the worker do', () => {
    expect(visit(() => 'b', (s) => s)).toBe(1);
    // The page never is what the worker has.
    expect(visit(() => 'b', () => 'a')).toBe(1);
    expect(visit(() => 'b', () => 'strange')).toBe(1);
    // Old and new in turns.
    expect(visit((n) => (n % 2 ? 'a' : 'b'), (s) => s)).toBe(1);
    expect(visit((n) => 'bca'[n % 3]!, (s) => s)).toBe(2);
  });
});

describe('the script that a start page names', () => {
  it('is found as the build writes it, and stands for the version', () => {
    const page = (script: string) => `<!doctype html><script>early('<b src="/assets/no.js">')</script>\n<script type="module" crossorigin src="${script}"></script><link rel="stylesheet" href="/assets/index-x.css">`;
    expect(scriptOf(page('/assets/index-B1_x-y.js'))).toBe('/assets/index-B1_x-y.js');
    expect(scriptOf(page('https://wifi.example/assets/a.js'))).toBeNull();
    expect(scriptOf(page('https://statistics.example/a.js') + page('/assets/index-B.js'))).toBe('/assets/index-B.js');
  });
  it('is nothing on a page of somebody else', () => {
    for (const html of ['', '<h1>Log in to the hotel</h1>', '<script src="/assets/login.js"></script>']) expect(scriptOf(html)).toBeNull();
  });
});

describe('what has run in this visit', () => {
  const storage = (start: Record<string, string> = {}, more: Partial<Storage> = {}) => {
    const all = new Map(Object.entries(start));
    vi.stubGlobal('sessionStorage', { getItem: (k: string) => all.get(k) ?? null, setItem: (k: string, v: string) => void all.set(k, v), ...more });
  };
  afterEach(() => vi.unstubAllGlobals());

  it('is kept, each once', () => {
    storage();
    expect(triedVersions()).toEqual([]);
    expect([remember('a'), remember('b'), remember('a')]).toEqual([true, true, true]);
    expect(triedVersions()).toEqual(['a', 'b']);
  });
  it('is unknown if the browser refuses, forgets or is full, or if it is damaged', () => {
    const no = () => {
      throw new Error('no');
    };
    storage({}, { getItem: no });
    expect([triedVersions(), remember('a')]).toEqual([null, false]);
    storage({}, { setItem: no });
    expect(remember('a')).toBe(false);
    storage({}, { setItem: () => {} });
    expect(remember('a')).toBe(false);
    for (const bad of ['{', '{}', 'null']) {
      storage({ 'still-transmitting/versions': bad });
      expect([triedVersions(), remember('a')]).toEqual([null, false]);
    }
  });
});
