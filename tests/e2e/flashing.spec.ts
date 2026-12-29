import { expect as strict, test, type Page } from '@playwright/test';
import { TIME } from '../../src/data/light.ts';
import type { PhoneSettings } from '../../src/platform/settings.ts';
import { compare, ON_ISLAND, type TestWindow } from '../helpers/page.ts';
import { HUD_SCREENS, SCREENS, show, stage, type Screen, type Stage } from '../helpers/screens.ts';

/** "Less flashing": nothing that covers the screen lights up for a moment, nothing blinks fast, and whatever that told is told in another way. */

declare const window: Window & TestWindow & { __settings: PhoneSettings; __stage: Stage };

const expect = strict.configure({ timeout: 20_000 });
test.use(ON_ISLAND);
test.describe.configure({ timeout: 240_000 });

/** So much brighter or darker and back again, as a part of the whole, in so many seconds, is a flash. */
const FLASH = { by: 0.1, within: 1.5 };

/** Opens it, plays on for so many seconds, and says how often each layer over the whole screen flashed. */
const flashed = (page: Page, open: string, seconds: number) =>
  page.evaluate(([open, seconds, by, within]) => {
    const g = window.__stage.g as unknown as { clock: { advance?: unknown } };
    delete g.clock.advance;
    const seen = new Map<Element, number[]>();
    const steps = Math.round(seconds * 20);
    for (let i = 0; i < steps; i++) {
      // How it was before counts as well.
      if (i === 2) (new Function(`return (${open})`)() as Screen['open'])(window.__stage);
      window.__frames(1, 50);
      for (const e of document.querySelectorAll<HTMLElement>('#app *')) {
        if (e.id === 'view' || e.offsetWidth * e.offsetHeight < innerWidth * innerHeight * 0.1 || !(e.matches('.night, .hurt, .beacon, .gathering') || getComputedStyle(e).animationName !== 'none')) continue;
        if (!seen.has(e)) seen.set(e, Array.from({ length: i }, () => 0));
        seen.get(e)!.push(e.checkVisibility() ? Number(getComputedStyle(e).opacity) : 0);
      }
    }
    const out: Record<string, number> = {};
    for (const [e, v] of seen) {
      let n = 0;
      const wide = Math.round(within * 20);
      for (let i = 1; i < v.length - 1; i++) {
        const [before, after] = [v.slice(Math.max(0, i - wide), i), v.slice(i + 1, i + wide)];
        const up = v[i]! - Math.max(Math.min(...before), Math.min(...after)) > by;
        const down = Math.min(Math.max(...before), Math.max(...after)) - v[i]! > by;
        // The top of it, and the first of several that are as high.
        if ((up && v[i]! > v[i - 1]! && v[i]! >= v[i + 1]!) || (down && v[i]! < v[i - 1]! && v[i]! <= v[i + 1]!)) n++;
      }
      if (n) out[e.className] = n;
    }
    return out;
  }, [open, seconds, FLASH.by, FLASH.within] as const);

const NIGHT = TIME.day - 60;
/** Everything that lights up or darkens the whole screen for a moment, how long to look at it, and what flashes when that is allowed. */
const MOMENTS: (Screen & { seconds: number; flashes: string[] })[] = [
  { name: 'a hit', seconds: 2, flashes: ['layer hurt'], open: (s) => s.on({ type: 'playerHurt', x: 0, y: 0, damage: 20 }) },
  { name: 'the beacon at night', seconds: 7, flashes: ['beacon'], open: (s) => {
    const { state, area } = s.g.sim;
    const mast = area.places.find((p) => p.id === 'mast')!;
    Object.assign(state.player, { x: mast.x, y: mast.y + 40, prevX: mast.x, prevY: mast.y + 40 });
    state.tick = 30 * NIGHT_AT;
  } },
];
declare const NIGHT_AT: number;

for (const less of [true, false]) {
  test(`what lights up the whole screen ${less ? 'does so no more with less flashing, and is told all the same' : 'does so without the setting, so this would find it'}`, async ({ page }) => {
    await stage(page);
    await page.evaluate((at) => void Object.assign(window, { NIGHT_AT: at }), NIGHT);
    for (const m of MOMENTS) {
      await show(page, m, { lessFlash: less });
      const told = await page.evaluate(() => ({
        struck: document.querySelector('.health.struck') !== null,
        beacon: Number(document.querySelector<HTMLElement>('.beacon')!.style.opacity),
        heard: window.__stage.g.sim.state.player.hp,
      }));
      if (less && m.name === 'a hit') expect(told.struck).toBe(true);
      if (less && m.name.startsWith('the beacon')) expect(told.beacon).toBeGreaterThan(0.1);
      await show(page, { name: '', open: () => {} }, { lessFlash: less });
      const seen = await flashed(page, m.open.toString(), m.seconds);
      if (less) expect(seen, m.name).toEqual({});
      else expect(Object.keys(seen), m.name).toEqual(m.flashes);
    }
  });
}

test('the glow of those who gather swells, and is steady with less flashing', async ({ page }) => {
  await stage(page);
  const range = (lessFlash: boolean) => page.evaluate((lessFlash) => {
    window.__settings.set({ lessFlash });
    const glow = window.__stage.g.gathering as unknown as { root: HTMLElement; update(way: object, near: number, seconds: number): void };
    const seen = Array.from({ length: 100 }, (_, i) => (glow.update({ right: 1, up: 0 }, 1, i / 10), Number(glow.root.querySelector<HTMLElement>('.gathering')!.style.opacity)));
    return { least: Math.min(...seen), most: Math.max(...seen) };
  }, lessFlash);
  const [even, swells] = [await range(true), await range(false)];
  expect(swells.most - swells.least).toBeGreaterThan(0.2);
  expect(even.most - even.least).toBe(0);
  expect(even.least).toBeGreaterThan(0.4);
});

test('with less flashing no page and no part of the controls blinks more than three times a second', async ({ page }) => {
  await stage(page);
  const quick = async (lessFlash: boolean) => {
    const out: Record<string, string[]> = {};
    for (const screen of SCREENS) {
      await show(page, screen, { lessFlash });
      const found = await page.evaluate(() => document.getAnimations().flatMap((a) => {
        const { iterations, duration } = a.effect!.getComputedTiming() as { iterations: number; duration: number };
        const e = (a.effect as KeyframeEffect).target!;
        return iterations > 1 && duration < 1000 / 3 ? [`${e.className} every ${duration} ms`] : [];
      }));
      if (found.length) out[screen.name] = found;
    }
    return out;
  };
  expect(await quick(true)).toEqual({});
});

test('what blinks stands out without it: a low need, and a blow that only a dodge avoids', async ({ page }) => {
  await stage(page);
  const running = async (name: string, lessFlash: boolean, of: string) => {
    await show(page, HUD_SCREENS.find((s) => s.name.startsWith(name))!, { lessFlash });
    return page.evaluate((of) => document.getAnimations().filter((a) => (a.effect as KeyframeEffect).target!.closest(of) && a.effect!.getComputedTiming().iterations! > 1).length, of);
  };
  expect(await running('needs empty', false, '.need')).toBeGreaterThan(0);
  expect(await running('needs empty', true, '.need')).toBe(0);
  await expect(page.locator('.need[data-level="2"]')).toHaveText(['Thirsty!', 'Cold!', 'Hungry!']);
  expect(await running('a blow that only', false, '.btn.dodge')).toBeGreaterThan(0);
  expect(await running('a blow that only', true, '.btn.dodge')).toBe(0);
  const ring = await page.evaluate(() => {
    const { opacity, borderTopWidth } = getComputedStyle(document.querySelector('.btn.dodge.must')!, '::after');
    return { opacity: Number(opacity), wide: parseFloat(borderTopWidth) };
  });
  expect(ring.opacity).toBeGreaterThan(0.5);
  expect(ring.wide).toBeGreaterThanOrEqual(2);
});

test('the flames of a fire stand still with less flashing', async ({ page }) => {
  await stage(page);
  const moves = async (lessFlash: boolean) => {
    await show(page, SCREENS.find((s) => s.name === 'a fire to cook at')!, { lessFlash });
    return page.evaluate(() => {
      const { flames } = (window.__game.engine as unknown as { structures: { flames: { count: number; instanceMatrix: { array: ArrayLike<number> } } } }).structures;
      window.__stage.draw(true);
      const tall = Array.from({ length: 12 }, () => (window.__frames(1, 50), flames.instanceMatrix.array[5]!));
      window.__stage.draw(false);
      return { fires: flames.count, by: Math.max(...tall) - Math.min(...tall) };
    });
  };
  expect(await moves(true)).toEqual({ fires: 1, by: 0 });
  expect((await moves(false)).by).toBeGreaterThan(0.05);
});

test('the light of a torch burns evenly with less flashing', async ({ page }) => {
  await stage(page, 420, 240);
  const wavers = async (lessFlash: boolean) => {
    await show(page, { name: '', open: (s) => {
      s.pack(['torch', 1]);
      Object.assign(s.g.sim.state.player, { weapon: 'torch' });
      s.g.sim.state.tick = 30 * NIGHT_AT;
    } }, { lessFlash });
    const shots: Buffer[] = [];
    await page.evaluate(() => {
      window.__stage.draw(true);
      window.__game.hud.root.style.visibility = 'hidden';
      window.__frames(20, 50);
    });
    for (let i = 0; i < 6; i++) {
      await page.evaluate(() => window.__frames(1, 70));
      shots.push(await page.screenshot());
    }
    const by: number[] = [];
    for (let i = 1; i < shots.length; i++) by.push((await compare(page, shots[i - 1]!, shots[i]!)).mean);
    await page.evaluate(() => (window.__stage.draw(false)));
    return Math.max(...by);
  };
  await page.evaluate((at) => void Object.assign(window, { NIGHT_AT: at }), NIGHT);
  const [even, free] = [await wavers(true), await wavers(false)];
  console.log(`between two pictures the light changes by ${even.toFixed(2)} with less flashing and by ${free.toFixed(2)} without`);
  expect(free).toBeGreaterThan(even * 3);
  expect(even).toBeLessThan(0.3);
});
