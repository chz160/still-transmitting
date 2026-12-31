import { expect as strict, test, type Page } from '@playwright/test';
import { TIME } from '../../src/data/light.ts';
import { ECHO, type Bed } from '../../src/data/sounds.ts';
import { TICK_RATE } from '../../src/data/tuning.ts';
import type { Sim } from '../../src/sim/sim.ts';
import { turnOf } from '../../src/sim/systems/attention.ts';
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

/** The parts of the picture that a piece moves which is struck or falls. */
interface Moving {
  structures: { motions: Map<number, { falls?: object }>; worn: { visible: boolean }; spans: Map<number, unknown> };
  particles: { bits: unknown[] };
  bump: { x: number; y: number };
  shake: number;
}
/** Plays on frame by frame, and says after each of them what moves in the picture and what became of the pieces. `worn` is whether broken ones are drawn: their mesh also holds the bags of the dead, and that of the player lies in the cave. */
/**
 * The moment before a blow of a Breaker leaves a wall beside the player about to fall. The next few bring it down. When that is depends on the numbers of the balance,
 * so it is looked for: one goes on until it happens, and the other, which is the same, stops a third of a second before.
 */
function aboutToGive(): Sim {
  const raid = () => evening('raid', { value: 92, fires: 1, site: 3, seed: 6 });
  const { tick } = untilThen(raid(), (s) => s.events.some((e) => e.type === 'pieceGives')).state;
  return untilThen(raid(), (s) => s.state.tick >= tick - TICK_RATE / 3);
}
const watch = (page: Page, n: number) => page.evaluate((n) => Array.from({ length: n }, () => {
  window.__frames(1);
  const { sim, engine } = window.__game;
  const { structures, particles, bump, shake } = engine as unknown as Moving;
  const all = [...structures.motions.values()];
  return {
    area: sim.state.player.area, shakes: all.length, falls: all.filter((m) => m.falls).length, worn: structures.worn.visible && structures.spans.size > 0, lumps: particles.bits.length, jump: Math.hypot(bump.x, bump.y) + shake,
    pieces: sim.state.structures.length, hp: sim.state.structures.reduce((sum, s) => sum + s.hp, 0),
  };
}), n);
const OF_PIECES = ['thud', 'knock', 'creak', 'crack', 'with/', 'on/', 'break/'];
const ofPieces = async (page: Page) => (await heard(page)).map((h) => h.name).filter((n) => OF_PIECES.some((o) => n.startsWith(o)));

test('a wall that raiders bring down is heard and seen until the player is taken, and nothing of it, nor of what is done to the base later, under the ground', async ({ page }) => {
  const sim = aboutToGive();
  await openAndListen(page, plain(sim));
  const before = sim.state.structures.length;
  await playOn(page, 20);
  expect(await ofPieces(page)).toContain('creak');
  const names: string[] = [];
  for (let i = 0; i < 40 && (await page.evaluate(() => window.__game.sim.state.structures.length)) === before; i++) {
    await page.evaluate(() => void (window.__game.sim.state.player.hp = 100));
    await playOn(page, 10);
    names.push(...(await ofPieces(page)));
  }
  expect(names).toContain('break/planks');

  // They fall while it still comes down.
  await fell(page);
  const fallen = await watch(page, 60);
  const left = fallen.findIndex((f) => f.area === 'tidewell');
  expect(left).toBeGreaterThan(5);
  expect(fallen[0]).toMatchObject({ falls: 1, worn: true });
  expect(fallen[left - 1]!.lumps).toBeGreaterThan(0);
  for (const f of fallen.slice(left)) expect(f).toMatchObject({ shakes: 0, falls: 0, lumps: 0, jump: 0 });
  await expect(page.getByRole('heading', { name: 'Taken alive' })).toBeVisible();

  // The cell, in the last seconds of a night in which somebody was to try the walls.
  await heard(page);
  const dawn = Math.round((TIME.day * 8 - 2 - TIME.start) * TICK_RATE);
  sim.state.tick = dawn;
  await page.evaluate(([tick, turned]) => {
    const s = window.__game.sim.state;
    s.kept = [];
    s.tick = tick!;
    Object.assign(s.attention, { value: 60, stage: 'probe', turned, raid: null, came: false });
  }, [dawn, turnOf(sim)]);
  await page.getByRole('button', { name: 'Get up', exact: true }).tap();
  const cell = await watch(page, 90);
  // Up there a wall was struck in that time.
  expect(cell.at(-1)!.hp).toBeLessThan(cell[0]!.hp);
  expect(cell.at(-1)!.pieces).toBe(before - 1);
  for (const f of cell) expect(f).toMatchObject({ area: 'tidewell', shakes: 0, falls: 0, worn: false, lumps: 0, jump: 0 });
  expect(await ofPieces(page)).toEqual([]);
  expect((await seen(page)).marks).toBe(0);

  // Outside, what is left of the base stands still.
  await page.evaluate(() => {
    const { state, area } = window.__game.sim;
    Object.assign(state.player, { x: area.spawn.x, y: area.spawn.y - 0.5, prevX: area.spawn.x, prevY: area.spawn.y - 0.5 });
    window.__input = { action: true };
  });
  const outside = (await watch(page, 40)).filter((f) => f.area === 'island');
  expect(outside.length).toBeGreaterThan(20);
  for (const f of outside) expect(f).toMatchObject({ shakes: 0, falls: 0, jump: 0 });
  expect(await ofPieces(page)).toEqual([]);
});

test('whoever runs into the cave from under a wall that comes down takes nothing of it along, and outside the raid gathers again at once around walls that stand still', async ({ page }) => {
  const sim = aboutToGive();
  await openAndListen(page, plain(sim));
  const before = sim.state.structures.length;
  for (let i = 0; i < 400 && (await page.evaluate(() => window.__game.sim.state.structures.length)) === before; i++) {
    await page.evaluate(() => void (window.__game.sim.state.player.hp = 100));
    await playOn(page, 1);
  }
  // It is on its way down, and a blow has shaken the picture, when they get to the mouth of the cave.
  const mouth = await page.evaluate(() => {
    const { sim, engine } = window.__game;
    const { mouth: m } = sim.area.places.find((p) => p.id === 'tidewell')!;
    Object.assign(sim.state.player, { x: m!.x, y: m!.y + 1, prevX: m!.x, prevY: m!.y + 1, hp: 100, act: null, dodge: null, pressed: null });
    (engine as unknown as Moving).shake = 0.22;
    return { x: m!.x, y: m!.y };
  });
  const [last] = await watch(page, 1);
  expect(last).toMatchObject({ area: 'island', falls: 1, worn: true });
  expect(last!.lumps).toBeGreaterThan(0);
  expect(last!.jump).toBeGreaterThan(0);
  await heard(page);
  await page.evaluate(() => void (window.__input = { action: true }));
  const inside = (await watch(page, 60)).filter((f) => f.area === 'tidewell');
  await page.evaluate(() => void (window.__input = {}));
  expect(inside.length).toBeGreaterThan(50);
  for (const f of inside) expect(f).toMatchObject({ shakes: 0, falls: 0, worn: false, lumps: 0, jump: 0, pieces: before - 1, hp: inside[0]!.hp });
  await playOn(page, 60);
  expect(await ofPieces(page)).toEqual([]);
  await expect.poll(() => seen(page)).toEqual({ raid: 0, beacon: 0, wire: 0, marks: 0 });
  const left = await page.evaluate(() => window.__game.sim.state.attention.raid);
  expect(left).toMatchObject({ group: 0, over: false });
  expect(left!.left!.length).toBeGreaterThan(0);

  // Out again, and at once beside the base: nothing of it moves, and the hum says that it is not over.
  await page.evaluate(() => {
    const { state, area } = window.__game.sim;
    Object.assign(state.player, { x: area.spawn.x, y: area.spawn.y - 0.5, prevX: area.spawn.x, prevY: area.spawn.y - 0.5, pressed: null });
    window.__input = { action: true };
  });
  await playOn(page, 3);
  expect(await page.evaluate(() => window.__game.sim.state.player.area)).toBe('island');
  await page.evaluate(([p, m]) => {
    window.__input = {};
    const { player } = window.__game.sim.state;
    if (Math.hypot(player.x - m.x, player.y - m.y) > 3) throw new Error('not at the mouth');
    Object.assign(player, { x: p.x, y: p.y, prevX: p.x, prevY: p.y });
  }, [{ x: sim.state.player.x, y: sim.state.player.y }, mouth] as const);
  await playOn(page, 3);
  for (const f of await watch(page, 60)) expect(f).toMatchObject({ area: 'island', shakes: 0, falls: 0, jump: 0, pieces: before - 1 });
  const outside = (await heard(page)).map((h) => h.name);
  expect(outside).toContain('hum');
  expect(outside.filter((n) => OF_PIECES.some((o) => n.startsWith(o)))).toEqual([]);
  await expect.poll(async () => (await seen(page)).raid).toBeGreaterThan(0.1);
});
