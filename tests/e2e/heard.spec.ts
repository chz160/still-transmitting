import { expect as strict, test, type Page } from '@playwright/test';
import { DUCK, ECHO, GROUND_STEPS, type Bed } from '../../src/data/sounds.ts';
import { HEARING } from '../../src/data/cues.ts';
import { TIME } from '../../src/data/light.ts';
import { MOODS, type Mood } from '../../src/data/music.ts';
import { TICK_RATE } from '../../src/data/tuning.ts';
import { newGame } from '../../src/sim/newGame.ts';
import type { Sim } from '../../src/sim/sim.ts';
import { dayTime } from '../../src/sim/systems/time.ts';
import type { GameState } from '../../src/sim/types.ts';
import { G } from '../../src/sim/world/area.ts';
import { heard, openAndListen, playOn, type Heard, type HeardWindow } from '../helpers/heard.ts';
import { evening, untilThen } from '../helpers/night.ts';
import { beside } from '../helpers/place.ts';

/**
 * That the game joins the parts of its sound: what happens in it reaches the browser with the right clip, as loud as its distance says, and the hour, the place and the stage
 * reach the music. The parts by themselves are in listen.spec.ts, sound.spec.ts and the unit tests.
 */

declare const window: HeardWindow;
const expect = strict.configure({ timeout: 30_000 });
test.describe.configure({ timeout: 240_000 });

const plain = (sim: Sim) => JSON.parse(JSON.stringify(sim.state)) as GameState;
const names = (all: readonly Heard[], prefix = '') => [...new Set(all.map((h) => h.name))].filter((n) => n.startsWith(prefix)).sort();
const bed = (page: Page, name: Bed) => page.evaluate((name) => window.__bed(name), name);

test('what happens farther away reaches the speaker quieter, and nothing from out of earshot', async ({ page }) => {
  await openAndListen(page);
  // From far to near, or a loud one would not give up its voice to a quiet one.
  const away = [23.9, 18, 12, 6, 2];
  const got = await page.evaluate((away) => {
    const g = window.__game;
    const { x, y } = g.sim.state.player;
    return ([(d: number) => g.playAt('knock', x + d, y), (d: number) => g.react([{ type: 'keptHear', id: 1, x: x + d, y }])] as const).map((make) => away.map((d) => {
      window.__seen = window.__begun.length;
      make(d);
      return window.__heard();
    }));
  }, away);
  for (const [i, name] of ['knock', 'prick'].entries()) {
    const [none, ...rest] = got[i]!;
    expect(none, name).toEqual([]);
    expect(rest.map((h) => h.map((o) => o.name)), name).toEqual(rest.map(() => [name]));
    for (const [k, [h]] of rest.entries()) expect(h!.gain, `${name} at ${away[k + 1]} m`).toBeCloseTo((1 - away[k + 1]! / HEARING.earshot) ** 1.5, 2);
  }
});

test('feet sound of the ground that they are on', async ({ page }) => {
  await openAndListen(page);
  const on: Record<string, string[]> = {};
  for (const ground of ['sand', 'rock', 'plank', 'grass'] as const) {
    await page.evaluate((ground) => {
      const { sim } = window.__game;
      sim.area.ground.fill(ground);
      for (const n of sim.area.nodes) sim.nodeChange('test', n.tile).back = 1e9;
      window.__input = { move: { x: Math.SQRT1_2, y: Math.SQRT1_2 } };
    }, G[ground]);
    await heard(page);
    await playOn(page, 24);
    on[ground] = names(await heard(page), 'step');
    // And back, so that no edge of the map stops the player.
    await page.evaluate(() => (window.__input = { move: { x: -Math.SQRT1_2, y: -Math.SQRT1_2 } }));
    await playOn(page, 24);
  }
  expect(on).toEqual(Object.fromEntries(Object.keys(on).map((g) => [g, [GROUND_STEPS[g as keyof typeof G]]])));
});

test('a stroke sounds of the tool and of what it meets', async ({ page }) => {
  const at = (kind: 'pine' | 'boulder') => {
    const sim = newGame({ seed: 1, peaceful: true });
    beside(sim, kind);
    return plain(sim);
  };
  await openAndListen(page);
  const strokes: Record<string, string[]> = {};
  for (const [kind, item] of [['pine', null], ['pine', 'stoneAxe'], ['boulder', 'stonePick'], ['boulder', 'steelPick']] as const) {
    const state = at(kind);
    state.player.pack = item ? [{ item, n: 1 }] as typeof state.player.pack : [];
    await page.evaluate((state) => {
      const g = window.__game;
      g.pause();
      g.show(new (g.sim.constructor as new (s: object) => Sim)(state));
      g.play();
      window.__input = { action: true };
    }, state);
    await heard(page);
    await playOn(page, 60);
    strokes[`${kind} with ${item ?? 'hands'}`] = names(await heard(page)).filter((n) => /^(with|on|chop|mine)/.test(n));
    await page.evaluate(() => (window.__input = {}));
    await playOn(page, 2);
  }
  expect(strokes).toEqual({
    'pine with hands': ['on/wood', 'with/hands'],
    'pine with stoneAxe': ['on/wood', 'with/stone'],
    'boulder with stonePick': ['on/rock', 'with/stone'],
    'boulder with steelPick': ['on/rock', 'with/steel'],
  });
});

test('sea, wind and music play by the hour, and in a cave there are drops, an echo and nothing of the rest', async ({ page }) => {
  const sim = newGame({ seed: 3, area: 'island', peaceful: true });
  await openAndListen(page, plain(sim));
  const plays = (mood: Mood) => [...new Set(MOODS[mood].map((p) => `play/${p.plays}`))].sort();
  /** Lets the notes from before go by, and then plays long enough for every voice to have had its turn. */
  const music = async () => {
    await playOn(page, 5);
    await heard(page);
    await playOn(page, 30 * 15);
    return names(await heard(page), 'play');
  };
  const to = (seconds: number) => page.evaluate((tick) => void (window.__game.sim.state.tick = tick), Math.round((TIME.day + seconds - TIME.start) * TICK_RATE));
  const echo = () => page.evaluate(() => window.__game.sound.mixer!.echo.gain.value);

  await to(150);
  expect(await music()).toEqual(plays('day'));
  // Beds are made when they are first wanted.
  await expect.poll(async () => (await playOn(page, 5), bed(page, 'sea'))).toBeGreaterThan(0.2);
  await expect.poll(async () => (await playOn(page, 5), bed(page, 'breeze'))).toBeGreaterThan(0.1);
  expect(await bed(page, 'dark')).toBe(0);
  expect(await echo()).toBe(0);
  expect(await page.evaluate(() => window.__game.sound.mixer!.counts.beds)).toBeGreaterThanOrEqual(2);

  await to(TIME.duskStarts + 100);
  expect(await music()).toEqual(plays('night'));
  await expect.poll(async () => (await playOn(page, 5), bed(page, 'dark'))).toBeGreaterThan(0.1);
  await expect.poll(async () => (await playOn(page, 5), bed(page, 'breeze'))).toBeLessThan(0.05);

  await page.evaluate(() => void (window.__game.scape.pretend.under = true));
  expect(await music()).toEqual(plays('cave'));
  await expect.poll(async () => (await playOn(page, 5), bed(page, 'cave'))).toBeGreaterThan(0.5);
  await expect.poll(async () => (await playOn(page, 5), bed(page, 'sea'))).toBeLessThan(0.05);
  await expect.poll(echo).toBeGreaterThan(ECHO.send * 0.9);
  await page.evaluate(() => void (window.__game.scape.pretend.under = null));
  await playOn(page, 5);
  await expect.poll(echo).toBeLessThan(0.05);
});

test('while a raid is on its way the hum is alone: music and surroundings step back, and the radio waits until they are there', async ({ page }) => {
  const sim = untilThen(evening('raid', { value: 92, fires: 2 }), (s) => dayTime(s) > 325);
  await openAndListen(page, plain(sim));
  const left = () => page.evaluate(() => (['music', 'ambience'] as const).map((b) => window.__game.sound.mixer!.stepped[b].gain.value));
  await heard(page);
  await playOn(page, 180);
  const before = await heard(page);
  const hums = before.filter((h) => h.name === 'hum');
  expect(hums.length).toBeGreaterThanOrEqual(1);
  // Loud enough by what listen.spec.ts says, at the least that it ever is.
  for (const h of hums) expect(h.gain).toBeGreaterThan(0.3);
  expect(names(before, 'figure')).toEqual([]);
  await page.evaluate(() => window.__game.sound.play('hum'));
  await expect.poll(async () => Math.max(...(await left()))).toBeLessThan(Math.max(DUCK.music, DUCK.ambience) * 1.2);

  let after: Heard[] = [];
  for (let i = 0; i < 60 && !names(after).includes('surge'); i++) {
    await playOn(page, 30);
    after = after.concat(await heard(page));
    if (!names(after).includes('surge')) expect(names(after, 'figure')).toEqual([]);
  }
  expect(names(after)).toContain('surge');
  await playOn(page, 150);
  expect(names(await heard(page), 'figure')).toEqual(['figure/carrier']);
});
