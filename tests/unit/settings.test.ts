import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FEEL } from '../../src/data/feel.ts';
import { VOLUME } from '../../src/data/sounds.ts';
import { PhoneSettings } from '../../src/platform/settings.ts';

const KEY = 'still-transmitting/settings';
const FIRST = { left: false, buttons: 'normal', vibration: true, tips: true, lessShake: false, lessFlash: false, quality: 'auto', stats: true, smooth: false, volumes: VOLUME.first };

let kept: Map<string, string>;
let calm: { matches: boolean; tell: () => void };

beforeEach(() => {
  kept = new Map();
  calm = { matches: false, tell: () => {} };
  vi.stubGlobal('localStorage', { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v) });
  vi.stubGlobal('matchMedia', () => ({
    get matches() {
      return calm.matches;
    },
    addEventListener: (_: string, f: () => void) => (calm.tell = f),
  }));
});
afterEach(() => vi.unstubAllGlobals());

describe('the settings of a phone', () => {
  it('begin with what suits most, and are there again next time', () => {
    const s = new PhoneSettings();
    expect(s.now).toEqual(FIRST);
    const set = { left: true, buttons: 'large', vibration: false, tips: false, lessShake: true, lessFlash: true, quality: 'low', stats: false, smooth: true, volumes: { effects: 1, music: 2, ambience: 3 } } as const;
    for (const [k, v] of Object.entries(set)) s.set({ [k]: v });
    expect(s.now).toEqual(set);
    expect(new PhoneSettings().now).toEqual(set);
  });

  it('are kept only where the player has chosen, so that the rest can still follow the phone', () => {
    new PhoneSettings().set({ left: true });
    expect(JSON.parse(kept.get(KEY)!)).toEqual({ left: true });
  });

  it.each(['{"left":', 'null', '7', '[]', '"large"', '{"left":"yes","buttons":"huge","vibration":0,"lessShake":null,"lessFlash":[],"quality":9,"stats":0}'])('are as they were at first where %s is kept', (text) => {
    kept.set(KEY, text);
    kept.set('still-transmitting/volumes', text);
    kept.set('still-transmitting/smooth', text);
    expect(new PhoneSettings().now).toEqual(FIRST);
  });

  it('lose only the part that is damaged', () => {
    kept.set(KEY, '{"left":true,"buttons":"huge","quality":"high","toString":1}');
    expect(new PhoneSettings().now).toEqual({ ...FIRST, left: true, quality: 'high' });
  });

  it('hold until the page is closed where the browser keeps nothing', () => {
    const no = () => {
      throw new Error('SecurityError');
    };
    vi.stubGlobal('localStorage', { getItem: no, setItem: no });
    const s = new PhoneSettings();
    const told = vi.fn();
    s.onChange = told;
    s.set({ buttons: 'small' });
    s.set({ smooth: true });
    s.set({ volumes: { effects: 0, music: 0, ambience: 0 } });
    expect(s.now).toEqual({ ...FIRST, buttons: 'small', smooth: true, volumes: { effects: 0, music: 0, ambience: 0 } });
    expect(told).toHaveBeenCalledTimes(3);
  });

  it('take nothing back that another tab has changed since, above all not that play statistics are off', () => {
    const [a, b] = [new PhoneSettings(), new PhoneSettings()];
    expect(a.tells).toBe(true);
    b.set({ stats: false });
    // Nobody has told this one.
    expect(a.tells).toBe(false);
    a.set({ vibration: false });
    expect(JSON.parse(kept.get(KEY)!)).toEqual({ stats: false, vibration: false });
    expect([a.tells, a.now.stats, new PhoneSettings().now.stats]).toEqual([false, false, false]);
    a.set({ stats: true });
    expect([a.tells, new PhoneSettings().tells]).toEqual([true, true]);
  });

  it('keep what was chosen here where the browser can still read but has no room to write', () => {
    kept.set(KEY, '{"buttons":"large"}');
    vi.stubGlobal('localStorage', { getItem: (k: string) => kept.get(k) ?? null, setItem: () => { throw new Error('QuotaExceededError'); } });
    const s = new PhoneSettings();
    s.set({ buttons: 'small' });
    s.set({ left: true });
    expect(s.now).toEqual({ ...FIRST, buttons: 'small', left: true });
  });

  it('follow a phone that asks for less motion, until the player says otherwise', () => {
    calm.matches = true;
    const s = new PhoneSettings();
    expect(s.now).toEqual({ ...FIRST, lessShake: true, lessFlash: true });
    s.set({ lessShake: false });
    const told = vi.fn();
    s.onChange = told;
    // Changed in the settings of the phone while the game is open.
    calm.matches = false;
    calm.tell();
    expect(told).toHaveBeenCalledOnce();
    expect(s.now).toEqual(FIRST);
    calm.matches = true;
    calm.tell();
    expect(s.now).toEqual({ ...FIRST, lessFlash: true });
    expect(new PhoneSettings().now).toEqual({ ...FIRST, lessFlash: true });
  });
});

it('no moment that is felt is long enough to drown the next', () => {
  for (const [name, ms] of Object.entries(FEEL)) expect(ms.reduce((n: number, v) => n + v, 0), name).toBeLessThanOrEqual(150);
});
