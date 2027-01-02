import { readFileSync } from 'node:fs';
import { expect, test, type CDPSession, type Page } from '@playwright/test';
import { SAID, SHIFT, SUMP, type LeverId, type StepId } from '../../src/data/puzzles.ts';
import { TERMINALS } from '../../src/data/terminals.ts';
import { ASLEEP } from '../../src/ui/pages.ts';
import { countGl, holdFrames, ON_ISLAND, type TestWindow } from '../helpers/page.ts';
import { goInto } from '../helpers/underground.ts';

/** The puzzle of the Sump from the first look to what it guards, with a thumb on the glass. What the steps do is in tests/sim/sump.test.ts, and how the pages look on every phone in screens.spec.ts and small.spec.ts. */

declare const window: Window & TestWindow & { __settings: { set(to: { left: boolean }): void } };

const budgets = JSON.parse(readFileSync('docs/budgets.json', 'utf8')) as Record<'buildChunkMs' | 'drawCalls' | 'triangles', number>;
test.use(ON_ISLAND);
test.setTimeout(300_000);

const action = (page: Page) => page.locator('[data-b="action"]');
const frames = (page: Page, n: number, ms?: number) => page.evaluate(([n, ms]) => window.__frames(n!, ms), [n, ms]);
const toast = (page: Page) => page.locator('.toast').last();
const fingers = new WeakMap<Page, CDPSession>();
async function press(page: Page, n = 3): Promise<void> {
  const box = (await action(page).boundingBox())!;
  const cdp = fingers.get(page) ?? (await page.context().newCDPSession(page));
  fingers.set(page, cdp);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: box.x + box.width / 2, y: box.y + box.height / 2 }] });
  await frames(page, n);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await frames(page, 2);
}
/** Puts the player beside a station, on the first side on which the button is for that. */
async function beside(page: Page, id: string, label: string): Promise<void> {
  await page.evaluate((id) => {
    const { sim } = window.__game;
    const s = sim.area.stations.find((o) => o.id === id)!;
    const { player: p } = sim.state;
    for (const [dx, dy] of [[0, 1], [0.6, 0.9], [-0.6, 0.9], [1, 0.4], [-1, 0.4], [0.9, 1.1], [0, 1.4], [-1.2, 0], [0, -1.2]] as const) {
      // Nobody gets down there while there is water in it.
      if (!sim.state.puzzles.sump?.steps.sumpDry && sim.area.cave?.pit?.has(Math.floor(s.y + dy) * sim.area.w + Math.floor(s.x + dx))) continue;
      Object.assign(p, { x: s.x + dx, y: s.y + dy, prevX: s.x + dx, prevY: s.y + dy, vx: 0, vy: 0, facing: Math.atan2(-dy, -dx), aim: null });
      window.__frames(4);
      if (p.aim !== null && (p.aim as { on: string }).on === 'station') return;
    }
  }, id);
  await expect(action(page), id).toHaveAttribute('aria-label', label);
}
/** Nothing on a page does anything for a moment after it has been drawn, and here it is only drawn when the test says so. */
async function tapOn(page: Page, what: string): Promise<void> {
  await frames(page, 1);
  await page.waitForTimeout(ASLEEP + 50);
  await page.locator(`.station ${what}`).tap();
}
const stepsOf = (page: Page) => page.evaluate(() => Object.keys(window.__game.sim.state.puzzles.sump?.steps ?? {}));
const heard = (page: Page) => page.evaluate(() => (window.__game as unknown as { sound: { log: string[] } }).sound.log);
const up = (page: Page) => page.evaluate(() => window.__game.sim.state.sump.up);
const lines = (page: Page, text: string) => page.locator('.toast', { hasText: text });
/** Lets time pass without drawing it, and the needs stay as they are. */
const waits = (page: Page, seconds: number) => page.evaluate((seconds) => {
  window.__gl.skip = true;
  const { state } = window.__game.sim;
  const { needs } = state.player;
  const was = { ...needs };
  const until = state.tick + seconds * 30;
  // Now and then a frame is too short for a whole tick.
  for (let i = 0; i < seconds * 35 && state.tick < until; i++) window.__frames(1);
  Object.assign(needs, was);
  window.__gl.skip = false;
  window.__frames(2);
}, seconds);
/** As somebody has left it. The water has stood there long enough. */
const left = (page: Page, steps: StepId[], levers: LeverId[], water: number) => page.evaluate(([steps, levers, water]) => {
  const { state } = window.__game.sim;
  const t = state.tick;
  state.puzzles.sump = { steps: Object.fromEntries(steps.map((s) => [s, t])), seen: ['sumpBoard', 'sumpScreen'], idle: 0, day: 0, noted: 0, open: false, by: null };
  Object.assign(state.sump, { up: levers, mast: levers.includes('mast') ? null : t + 4500, water: { from: water, since: t } });
  state.caves.sump!.rooms = 0xffff;
  window.__game.engine.setSim(window.__game.sim);
  window.__frames(3);
}, [steps, levers, water] as const);
const DRY: StepId[] = ['sumpWire', 'sumpMast', 'sumpPump', 'sumpHalf', 'sumpWheel', 'sumpFit', 'sumpShut', 'sumpDry'];

test('from the light in the water to the mask, with one thumb', async ({ page }) => {
  await countGl(page, false);
  await holdFrames(page);
  await goInto(page, 'sump', false, ['machete', 'steelPick', 'lantern']);

  await beside(page, 'sumpGlow', 'Look');
  await press(page);
  await expect(toast(page)).toHaveText(SAID.glow);

  // The mast leaves enough for one pump, and its lever is wired.
  await beside(page, 'sumpBoard', 'Look');
  await press(page);
  await expect(page.locator('.station.board')).toBeVisible();
  await tapOn(page, '[data-lever=pumpA]');
  await expect.poll(() => up(page)).toEqual(['pumpA', 'mast']);
  await page.locator('[data-lever=pumpB]').tap();
  await expect(page.locator('.station .asks')).toHaveText(SAID.tooMuch);
  await page.locator('[data-lever=mast]').tap();
  await expect(page.locator('.station .asks')).toHaveText(SAID.wired);
  expect(await up(page)).toEqual(['pumpA', 'mast']);
  await page.locator('[data-act=wire]').tap();
  await expect(page.locator('.station .asks')).toHaveText(SAID.unwound);
  await page.locator('[data-lever=mast]').tap();
  await page.locator('[data-lever=pumpB]').tap();
  await expect.poll(() => up(page)).toEqual(['pumpA', 'pumpB']);
  // While the page is open no time passes.
  const then = await page.evaluate(() => window.__game.sim.state.tick);
  await frames(page, 30);
  expect(await page.evaluate(() => window.__game.sim.state.tick)).toBe(then);
  await tapOn(page, '[data-act=back]');
  await frames(page, 3);
  await expect(lines(page, SAID.runsBothOpen)).toHaveCount(1);
  expect(await heard(page)).toContain('pumpUp');
  await expect(page.locator('.cues i[data-look=thin]')).toHaveCount(1);

  // The water sinks by itself, and comes to a stand half way.
  await waits(page, 50);
  expect(await stepsOf(page)).toContain('sumpHalf');
  await expect(lines(page, SAID.stops)).toHaveCount(1);
  await beside(page, 'sumpWheel', 'Take');
  await press(page);
  await expect(lines(page, SAID.wheel)).toHaveCount(1);
  expect(await page.evaluate(() => window.__game.sim.state.parts.wheel)).toBe('held');
  await expect(page.locator('.ring .part')).toHaveCount(1);

  // The water comes back over where that was. At the board one stands dry.
  await beside(page, 'sumpBoard', 'Look');
  // The lever goes up by itself, and with that the pumps stop.
  const mast = () => page.evaluate(() => window.__game.sim.state.sump.mast! - window.__game.sim.state.tick);
  expect(await mast()).toBeLessThan((SUMP.back - 45) * 30);
  await waits(page, (await mast()) / 30 + 0.2);
  expect(await up(page)).toEqual(['mast']);
  await expect(lines(page, SAID.backOpen)).toHaveCount(1);
});

test('the wheel is fitted and turned outside, and the pipe falls silent', async ({ page }) => {
  await countGl(page, false);
  await holdFrames(page);
  await goInto(page, 'sump', false, ['machete', 'steelPick', 'lantern']);
  await left(page, ['sumpWire', 'sumpMast', 'sumpPump', 'sumpHalf', 'sumpWheel'], ['lamps', 'mast'], SUMP.full);
  await page.evaluate(() => {
    const { sim } = window.__game;
    sim.state.parts.wheel = 'held';
    const { spawn } = sim.area;
    Object.assign(sim.state.player, { x: spawn.x, y: spawn.y, prevX: spawn.x, prevY: spawn.y, aim: null });
    window.__frames(4);
  });
  await expect(action(page)).toHaveAttribute('aria-label', 'Go out');
  await press(page);
  await beside(page, 'sumpSluice', 'Fit');
  await press(page, 20);
  await expect(lines(page, SAID.fitted)).toHaveCount(1);
  await expect(page.locator('.ring .part.gone')).toHaveCount(1);
  await frames(page, 40);
  await beside(page, 'sumpSluice', 'Turn');
  await press(page, 130);
  await expect(lines(page, SAID.shut)).toHaveCount(1);
  expect(await stepsOf(page)).toContain('sumpShut');
  await frames(page, 40);
  await beside(page, 'sumpSluice', 'Look');
});

test('the shift is relieved, she goes up the steps, and the case opens', async ({ page }) => {
  await countGl(page, false);
  await holdFrames(page);
  await goInto(page, 'sump', false, ['machete', 'steelPick', 'lantern']);
  await left(page, DRY, ['lamps', 'mast'], SUMP.dry);
  await beside(page, 'sumpCase', 'Look');
  await press(page);
  await expect(toast(page)).toHaveText(SAID.case);

  await beside(page, 'sumpScreen', 'Look');
  await press(page);
  await expect(page.locator('.station.read')).toContainText(TERMINALS.agnesMasks.text[0]!);
  await tapOn(page, '[data-act=newer]');
  await expect(page.locator('.station.read')).toContainText(TERMINALS.valeKept.text[0]!);
  await tapOn(page, '[data-act=on]');
  await tapOn(page, '[data-name=vale]');
  await expect(page.locator('.station .asks')).toContainText(SAID.notOn);
  expect(await stepsOf(page)).not.toContain('sumpShift');
  await page.locator(`[data-name=${SHIFT.on}]`).tap();
  await expect(page.locator('.station.read')).toContainText(SAID.isOn);
  await tapOn(page, '[data-act=relieve]');
  await expect(page.locator('.station')).toHaveCount(0);
  expect(await stepsOf(page)).toContain('sumpShift');

  // A thumb that taps on gets nothing, until the lid is up.
  for (let i = 0; i < 10; i++) {
    await press(page);
    await frames(page, 7);
    await expect(page.locator('.station')).toHaveCount(0);
    expect(await page.evaluate(() => window.__game.sim.state.player.pack.some((s) => s.item === 'filterMask'))).toBe(false);
  }
  await frames(page, 90);
  await beside(page, 'sumpCase', 'Take');
  await press(page);
  await expect(lines(page, SAID.caseFull)).toHaveCount(1);
  expect(await page.evaluate(() => window.__game.sim.state.player.pack.some((s) => s.item === 'filterMask'))).toBe(true);
  for (let i = 0; i < 3; i++) {
    await press(page);
    await expect(page.locator('.station')).toHaveCount(0);
    await expect(lines(page, SAID.caseFull)).toHaveCount(1);
  }
});

test('the water goes on sinking while the game is closed, and the lever goes up at its time', async ({ page }) => {
  await countGl(page, false);
  await holdFrames(page);
  await goInto(page, 'sump', false, ['machete', 'steelPick', 'lantern']);
  await beside(page, 'sumpBoard', 'Look');
  await press(page);
  await tapOn(page, '[data-act=wire]');
  await page.locator('[data-lever=mast]').tap();
  await page.locator('[data-lever=pumpA]').tap();
  await page.locator('[data-lever=pumpB]').tap();
  await tapOn(page, '[data-act=back]');
  await waits(page, 20);
  const now = () => page.evaluate(() => JSON.stringify(window.__game.sim.state.sump));
  const was = await now();
  await page.evaluate(() => void window.dispatchEvent(new Event('pagehide')));
  await page.reload();
  await page.getByRole('button', { name: 'Continue', exact: true }).tap();
  await frames(page, 4);
  expect(await now()).toBe(was);
  await waits(page, 40);
  expect(await stepsOf(page)).toContain('sumpHalf');
});

test('the water sinks and comes back inside the budgets, and the map under it is never built again', async ({ page }) => {
  await countGl(page, true);
  await holdFrames(page);
  await goInto(page, 'sump', false, ['machete', 'steelPick', 'lantern']);
  await left(page, ['sumpWire', 'sumpMast', 'sumpPump'], ['lamps', 'heater', 'pumpA', 'pumpB'], SUMP.full);
  const run = await page.evaluate((SUMP) => {
    const { sim, engine } = window.__game;
    const { state } = sim;
    window.__gl.skip = true;
    const glow = sim.area.stations.find((s) => s.id === 'sumpGlow')!;
    Object.assign(state.player, { x: glow.x - 1.5, y: glow.y + 0.5, prevX: glow.x - 1.5, prevY: glow.y + 0.5 });
    type Mesh = { geometry: object; position: { y: number } };
    const { chunks } = (engine as unknown as { terrain: { chunks: Map<number, Mesh[]> } }).terrain;
    const ground = () => [...chunks.values()].map((c) => c[0]!.geometry);
    const water = () => [...chunks.values()].map((c) => c[1]?.geometry);
    for (let i = 0; i < 60; i++) engine.render(1, 0.033, null);
    const [was, steps] = [ground(), 160];
    const frames: { ms: number; anew: number }[] = [];
    let [calls, triangles] = [0, 0];
    // All the way down, as with the sluice shut, and up to the brim. The fastest of four goes, because whatever else the machine does takes its time too.
    for (let go = 0; go < 4; go++) for (let n = 0; n < steps * 2; n++) {
      const k = n < steps ? n / steps : 2 - n / steps;
      state.sump.water = { from: SUMP.full + (SUMP.dry - SUMP.full) * k, since: state.tick };
      const before = water();
      const t = performance.now();
      engine.render(1, 0.033, null);
      const ms = performance.now() - t;
      const now = water();
      const f = (frames[n] ??= { ms: Infinity, anew: now.filter((g, i) => g !== before[i]).length });
      f.ms = Math.min(f.ms, ms);
      [calls, triangles] = [Math.max(calls, engine.stats.calls), Math.max(triangles, engine.stats.triangles)];
    }
    const of = (list: typeof frames) => ({ n: list.length, longest: Math.max(0, ...list.map((f) => f.ms)), mean: list.reduce((s, f) => s + f.ms, 0) / list.length });
    return { same: ground().every((g, i) => g === was[i]), pieces: was.length, moves: of(frames.filter((f) => !f.anew)), anew: of(frames.filter((f) => f.anew)), calls, triangles };
  }, SUMP);
  console.log(`water: ${run.moves.n} frames in which it only moves, ${run.moves.mean.toFixed(2)} ms in the mean and ${run.moves.longest.toFixed(1)} at most; ${run.anew.n} in which its shore is drawn anew, ${run.anew.longest.toFixed(1)} ms at most; ${run.pieces} pieces of ground; ${run.calls} calls, ${run.triangles} triangles`);
  expect(run.same).toBe(true);
  // Once for each half metre, five on the way down and the same five on the way up.
  expect(run.anew.n).toBe(10);
  expect(run.anew.longest).toBeLessThan(budgets.buildChunkMs);
  expect(run.calls).toBeLessThan(budgets.drawCalls);
  expect(run.triangles).toBeLessThan(budgets.triangles);
});
