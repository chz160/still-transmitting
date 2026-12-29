import { expect as strict, test, type Page } from '@playwright/test';
import { ECHO, type Bed } from '../../src/data/sounds.ts';
import type { Sim } from '../../src/sim/sim.ts';
import { dayTime } from '../../src/sim/systems/time.ts';
import type { GameState } from '../../src/sim/types.ts';
import { heard, openAndListen, playOn, type HeardWindow } from '../helpers/heard.ts';
import { evening, untilThen } from '../helpers/night.ts';

/** That nothing of the island is heard or seen under the ground, from the fall to the way out, and that all of it is back outside. */

declare const window: HeardWindow;
const expect = strict.configure({ timeout: 30_000 });
test.describe.configure({ timeout: 240_000 });

const plain = (sim: Sim) => JSON.parse(JSON.stringify(sim.state)) as GameState;
const BEDS_OUTSIDE = ['sea', 'breeze', 'dark', 'fire', 'mast'] as const;

/** What the player sees of all that sounds: how bright the glow of a raid and of the beacon are, and how many marks and traces of the radio there are. */
const seen = (page: Page) => page.evaluate(() => {
  const bright = (what: string) => Number(getComputedStyle(document.querySelector(what)!).opacity);
  return { raid: bright('.gathering'), beacon: bright('.beacon'), wire: document.querySelectorAll('.wire svg').length, marks: document.querySelectorAll('.cues i').length };
});
const beds = (page: Page) => page.evaluate((names) => Object.fromEntries(names.map((n) => [n, window.__bed(n).gain])) as Record<Bed, number>, [...BEDS_OUTSIDE, 'cave'] as Bed[]);
const fell = (page: Page) => page.evaluate(() => {
  const p = window.__game.sim.state.player;
  p.hp = 0.001;
  p.needs.thirst = 0;
});

test('at the fall and on the page after it, in the cell and on coming out, what is heard and seen is of the place where the player is', async ({ page }) => {
  // An evening on which a raid gathers: everything that there is of the island is to be heard and seen.
  const sim = untilThen(evening('raid', { value: 92, fires: 1 }), (s) => dayTime(s) > 318);
  sim.state.player.hp = 100;
  await openAndListen(page, plain(sim));
  await playOn(page, 120);
  expect((await heard(page)).map((h) => h.name)).toContain('hum');
  await expect.poll(async () => (await seen(page)).raid).toBeGreaterThan(0.1);
  await page.evaluate(() => {
    const { engine, hud } = window.__game;
    const b = engine.bearing(0, 0);
    hud.cue(b.right, b.up, 'call');
  });
  expect((await seen(page)).marks).toBeGreaterThan(0);

  // The fall: it is heard, it goes dark, and the page says it.
  await fell(page);
  await playOn(page, 8);
  expect((await heard(page)).map((h) => h.name)).toContain('defeat');
  expect(await page.locator('.night').evaluate((e) => Number(getComputedStyle(e).opacity))).toBeGreaterThan(0);
  await playOn(page, 60);
  await expect(page.getByRole('heading', { name: 'Taken alive' })).toBeVisible();
  await expect.poll(() => seen(page)).toEqual({ raid: 0, beacon: 0, wire: 0, marks: 0 });
  await heard(page);
  await playOn(page, 60);
  expect(await heard(page)).toEqual([]);
  await expect.poll(async () => (await playOn(page, 5), Object.values(await beds(page)).every((g) => g < 0.03))).toBe(true);

  // The cell. The first thing that begins is the rock, not a moment of the sea.
  await page.getByRole('button', { name: 'Get up', exact: true }).tap();
  await page.evaluate(() => void (window.__game.sim.state.kept = []));
  await playOn(page, 30);
  await expect.poll(async () => (await playOn(page, 5), (await beds(page)).cave)).toBeGreaterThan(0.5);
  await expect.poll(() => page.evaluate(() => window.__game.sound.mixer!.echo.gain.value)).toBeGreaterThan(ECHO.send * 0.9);
  await playOn(page, 300);
  const names = (await heard(page)).map((h) => h.name);
  for (const n of ['hum', 'chirp', 'flutter', 'ping', ...BEDS_OUTSIDE.map((b) => `bed/${b}`)]) expect(names).not.toContain(n);
  const inside = await beds(page);
  for (const b of BEDS_OUTSIDE) expect(inside[b], b).toBeLessThan(0.03);
  expect(await seen(page)).toMatchObject({ raid: 0, beacon: 0, wire: 0 });

  // Out again, before the raid has come: it still gathers, and says so from the first moment.
  await page.evaluate(() => {
    const { state, area } = window.__game.sim;
    state.attention.stage = 'raid';
    state.attention.raid = { since: state.tick - 900, at: state.tick + 6000, from: 0, group: 0, over: false };
    Object.assign(state.player, { x: area.spawn.x, y: area.spawn.y - 0.5, prevX: area.spawn.x, prevY: area.spawn.y - 0.5 });
  });
  await playOn(page, 2);
  await heard(page);
  await page.evaluate(() => void (window.__input = { action: true }));
  await playOn(page, 6);
  await page.evaluate(() => void (window.__input = {}));
  await expect.poll(async () => (await playOn(page, 3), page.evaluate(() => window.__game.sim.state.player.area))).toBe('island');
  await playOn(page, 120);
  const outside = (await heard(page)).map((h) => h.name);
  expect(outside).toContain('open');
  expect(outside).toContain('hum');
  await expect.poll(async () => (await seen(page)).raid).toBeGreaterThan(0.1);
  await expect.poll(async () => (await playOn(page, 5), (await beds(page)).cave)).toBeLessThan(0.03);
  await expect.poll(async () => (await playOn(page, 5), (await beds(page)).sea)).toBeGreaterThan(0.1);
  await expect.poll(() => page.evaluate(() => window.__game.sound.mixer!.echo.gain.value)).toBeLessThan(0.05);
});
