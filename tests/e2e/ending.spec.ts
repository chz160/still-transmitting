import { readFileSync } from 'node:fs';
import { expect as strict, test, type Page } from '@playwright/test';
import { CAPTURE } from '../../src/data/caves.ts';
import { hashState } from '../../src/sim/save.ts';
import { applyNow } from '../../src/sim/systems/commands.ts';
import { Sim } from '../../src/sim/sim.ts';
import type { GameState } from '../../src/sim/types.ts';
import { EASY, stored } from '../helpers/address.ts';
import { ENDS, type End } from '../helpers/ends.ts';
import { at, AWAY, button, frames, mode, open, running, state, until, type SceneWindow } from '../helpers/scenes.ts';

/** From the last fall to the page with the name on it, as a player comes to it. What it shows is measured in ending.test.ts. All other tests go past it. */

type Told = Omit<SceneWindow['__game'], 'engine'> & {
  engine: { models: { todo: object[]; done: boolean; step(): void }; bump: { x: number; y: number }; env: { ambient: number; sunPower: number }; kept: Map<number, object>; animals: Map<number, object>; stage: { plots: Map<string, object> }; camera: { zoom: number } };
};
declare const window: SceneWindow & { __asked: number };

const expect = strict.configure({ timeout: 20_000 });
test.use({ storageState: stored(EASY) });
test.describe.configure({ timeout: 240_000 });

const budgets = JSON.parse(readFileSync('docs/budgets.json', 'utf8')) as Record<'drawCalls' | 'triangles' | 'textureBytes', number>;
const hash = async (page: Page) => hashState(JSON.parse(await state(page)) as GameState);
const next = (page: Page) => button(page, 'Next survivor');

/** In play as somebody whose next fall is the last. */
async function live(page: Page, who: End, draw = false): Promise<void> {
  await open(page, draw);
  await again(page, who);
}
async function again(page: Page, who: End): Promise<void> {
  const { state: s } = ENDS[who]();
  await page.evaluate((s) => window.__game.offer(s), s);
  await button(page, 'Continue').tap();
  await expect.poll(async () => (await frames(page, 1), mode(page))).toBe('playing');
  await frames(page, 2);
}
/** Lets them fall, and goes on until the scene has begun, or the page is there. */
const fall = (page: Page) =>
  page.evaluate(() => {
    const g = window.__game;
    const { player: p } = g.sim.state;
    p.hp = 0.001;
    p.needs.thirst = 0;
    for (let i = 0; i < 200 && !p.defeated; i++) window.__frames(1, 50);
    let fallen = 0;
    for (; fallen < 200 && (g.mode as string) === 'playing'; fallen++) window.__frames(1, 50);
    return fallen / 20;
  });
/** The page that says who it was, and nothing of the scene any more. */
async function onThePage(page: Page): Promise<void> {
  await expect(next(page)).toBeVisible();
  expect(await mode(page)).toBe('defeat');
  expect(await at(page)).toBeNull();
  await expect(page.locator('.scene')).toBeHidden();
  expect(await page.evaluate(() => [(window.__game as unknown as Told).engine.camera.zoom, (window.__game as unknown as Told).engine.stage.plots.size])).toEqual([1, 0]);
}

for (const who of ['in a camp of a hundred pieces in the wood', 'in a camp with key gear in its boxes and things lying about', 'in the middle of a raid', 'in a cave, with a camp above it', 'in the cell', 'with nothing built, in the thick of the wood'] as const) {
  const built = who !== 'in the cell' && who !== 'with nothing built, in the thick of the wood';
  test(`whoever dies ${who}: the scene leads to the page in time and within the budgets, and changes nothing`, async ({ page }) => {
    await live(page, who);
    await page.evaluate(() => {
      const { models } = (window.__game as unknown as Told).engine;
      while (!models.done) models.step();
    });
    const fell = await fall(page);
    expect(await at(page)).toMatchObject({ scene: 'end', shot: 'fell' });
    const before = await state(page);
    const run = await page.evaluate(() => {
      const g = window.__game as unknown as Told;
      const out = { shots: [] as string[], words: 0, calls: 0, triangles: 0, bytes: 0, seconds: 0, hud: false, made: 0, others: 0, beds: [] as string[] };
      let left = -1;
      for (let i = 0; i < 1000 && (g.mode as string) === 'scene'; i++) {
        window.__gl.calls = window.__gl.triangles = 0;
        window.__frames(1, 50);
        const { at } = g.scenes;
        if (!at) break;
        if (at.t > 0) out.seconds += 0.05;
        if (at.t > 0 && out.shots.at(-1) !== at.shot) out.shots.push(at.shot);
        if (document.querySelector('.telling')!.textContent) out.words++;
        if (!g.hud.root.hidden) out.hud = true;
        // All of it is there before the first picture.
        if (at.t > 0 && left >= 0 && g.engine.models.todo.length !== left) out.made++;
        if (at.t > 0) left = g.engine.models.todo.length;
        if (at.shot === 'fell' && at.t > 0) out.others = Math.max(out.others, g.engine.kept.size + g.engine.animals.size);
        for (const [b, { gain }] of Object.entries(g.scenes.levels)) if (gain && !out.beds.includes(b)) out.beds.push(b);
        out.calls = Math.max(out.calls, window.__gl.calls);
        out.triangles = Math.max(out.triangles, window.__gl.triangles);
        out.bytes = Math.max(out.bytes, window.__gl.bytes());
      }
      return out;
    });
    console.log(`${who}: ${fell.toFixed(1)} + ${run.seconds.toFixed(1)} s, at most ${run.calls} draw calls, ${Math.round(run.triangles)} triangles, ${(run.bytes / 1048576).toFixed(1)} MB of textures`);
    expect(run.shots).toEqual(who === 'in the cell' ? ['fell'] : ['fell', 'days']);
    expect(fell).toBeLessThanOrEqual(CAPTURE.fall + 0.1);
    expect(fell + run.seconds).toBeLessThanOrEqual(12);
    expect([run.words, run.hud, run.made, run.others]).toEqual([0, false, 0, 0]);
    expect(run.beds.length).toBeGreaterThan(0);
    if (built) expect(await page.evaluate(() => window.__game.sound.log)).toEqual(expect.arrayContaining(['creak']));
    expect(run.calls).toBeLessThanOrEqual(budgets.drawCalls);
    expect(run.triangles).toBeLessThanOrEqual(budgets.triangles);
    expect(run.bytes).toBeLessThanOrEqual(budgets.textureBytes);
    expect(await state(page)).toBe(before);
    await onThePage(page);

    // From there the next one wakes on the shore, in the world that comes out of it by itself.
    const real = new Sim(JSON.parse(before) as GameState);
    applyNow(real, [{ type: 'next' }]);
    await next(page).tap();
    await running(page);
    expect(await at(page)).toMatchObject({ scene: 'waking' });
    expect(await hash(page)).toBe(hashState(real.state));
  });
}

test('without scenes the same end comes to the same page and the same game', async ({ page }) => {
  await live(page, 'in a camp');
  await fall(page);
  const told = await hash(page);
  await button(page, 'Skip').tap();
  await onThePage(page);
  await page.evaluate(() => localStorage.setItem('scenes', 'off'));
  await again(page, 'in a camp');
  await fall(page);
  await onThePage(page);
  expect(await hash(page)).toBe(told);
});

test('one tap skips it from its first moment on, in both shots and between them, but never the page', async ({ page }) => {
  await live(page, 'in a camp');
  for (const [i, [shot, t]] of ([['fell', 0], ['fell', 1.5], ['fell', 2.8], ['days', 0], ['days', 2.5], ['days', 5.4]] as const).entries()) {
    if (i) await again(page, 'in a camp');
    await fall(page);
    if (t || shot === 'days') await until(page, shot, t);
    const box = (await button(page, 'Skip').boundingBox())!;
    expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(48);
    expect(box.x).toBeGreaterThan(915 / 2);
    await button(page, 'Skip').tap();
    await frames(page, 2);
    await onThePage(page);
  }
});

for (const [what, [go, back]] of Object.entries(AWAY)) {
  test(`${what} in the middle of it loses nothing: it waits at that moment, and a tap goes on with it`, async ({ page }) => {
    await live(page, 'in a camp');
    await fall(page);
    for (const [shot, t] of [['fell', 1.5], ['days', 2.1]] as const) {
      await until(page, shot, t);
      const was = await at(page);
      await go(page);
      await frames(page, 30);
      await back(page);
      await frames(page, 30);
      expect(await at(page)).toEqual(was);
      await expect(button(page, 'Skip')).toBeVisible();
      await button(page, 'Go on').tap();
      await frames(page, 4);
      expect((await at(page))!.t).toBeCloseTo(was!.t + 0.2, 1);
    }
    await until(page, 'days', 5);
    await frames(page, 30);
    await onThePage(page);
  });
}

test('whoever closes the game at any moment of it comes back to the page', async ({ page }) => {
  await live(page, 'in a camp');
  for (const [i, [shot, t]] of ([['fell', 0], ['fell', 2], ['days', 3]] as const).entries()) {
    if (i) await again(page, 'in a camp');
    await fall(page);
    if (t) await until(page, shot, t);
    const was = await state(page);
    // The phone may end it without a word, so nothing that is done on leaving counts. It was all kept before the first picture.
    await page.evaluate(async () => {
      const { saves } = window.__game as unknown as { saves: { save(): void; slowly: Promise<unknown> } };
      saves.save = () => {};
      await saves.slowly;
    });
    await page.reload();
    await expect(next(page)).toBeVisible();
    await onThePage(page);
    // The clock goes on while they fall, and nothing else does.
    const still = (s: string) => ({ ...(JSON.parse(s) as GameState), tick: 0 });
    expect(still(await state(page))).toEqual(still(was));
  }
});

test('a new version, and a game that has gone to another window, do not get stuck in it', async ({ page }) => {
  await live(page, 'in a camp');
  await fall(page);
  await until(page, 'days', 2);
  await page.evaluate(() => window.__game.onNewVersion('new'));
  await frames(page, 20);
  expect(await at(page)).toMatchObject({ shot: 'days' });
  await expect(button(page, 'Update now')).toBeHidden();
  await page.evaluate(() => window.__game.onTrouble('taken'));
  await expect(page.locator('.scene')).toBeHidden();
  await expect(button(page, 'Skip')).toBeHidden();
});

test('with less flashing no nights go by, nothing jumps out of the dark and nothing shakes, but the camp still falls apart', async ({ page }) => {
  await live(page, 'in a camp');
  const watch = async (less: boolean) => {
    await page.evaluate((less) => window.__settings.set({ lessFlash: less, lessShake: less }), less);
    await again(page, 'in a camp');
    await fall(page);
    const out = await page.evaluate(() => {
      const g = window.__game as unknown as Told;
      const out = { step: 0, jolt: 0, least: Infinity, most: 0, clear: { fell: 1, days: 1 } as Record<string, number> };
      let was = 1;
      for (let i = 0; i < 1000 && (g.mode as string) === 'scene'; i++) {
        window.__frames(1, 50);
        const { at, dark } = g.scenes;
        if (!at) break;
        out.step = Math.max(out.step, was - dark);
        out.clear[at.shot] = Math.min(out.clear[at.shot]!, dark);
        out.jolt = Math.max(out.jolt, Math.hypot(g.engine.bump.x, g.engine.bump.y));
        if (at.shot === 'days' && at.t > 0.1) {
          const { ambient, sunPower } = g.engine.env;
          [out.least, out.most] = [Math.min(out.least, ambient + sunPower), Math.max(out.most, ambient + sunPower)];
        }
        was = dark;
      }
      return out;
    });
    await onThePage(page);
    return out;
  };
  const [quiet, usual] = [await watch(true), await watch(false)];
  console.log(quiet, usual);
  expect(quiet.step).toBeLessThan(0.03);
  expect(quiet.jolt).toBe(0);
  for (const shot of ['fell', 'days']) expect(quiet.clear[shot], shot).toBeLessThan(0.2);
  // The light stays as it is. Between the days and the nights of the others there is far more.
  expect(quiet.most / quiet.least).toBeLessThan(1.1);
  expect(usual.most / usual.least).toBeGreaterThan(2);
});

test('the button is under the other thumb for the left-handed', async ({ page }) => {
  await live(page, 'beside one campfire');
  await page.evaluate(() => window.__settings.set({ left: true, buttons: 'large' }));
  await fall(page);
  await until(page, 'days', 2);
  const box = (await button(page, 'Skip').boundingBox())!;
  expect(box.x + box.width).toBeLessThan(915 / 2);
  expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(48);
  await button(page, 'Skip').tap();
  await onThePage(page);
});

test('the memory that it takes on the graphics chip is given back', async ({ page }) => {
  const who = 'in a camp with key gear in its boxes and things lying about';
  await live(page, who);
  const through = async () => {
    await again(page, who);
    await fall(page);
    await until(page, 'days', 5);
    await frames(page, 30);
    await onThePage(page);
    return page.evaluate(() => {
      window.__game.engine.render(1, 0.01, null);
      return { ...window.__game.engine.renderer.info.memory };
    });
  };
  // At first there is still something of the title and of the first landing.
  for (let i = 0; i < 3; i++) await through();
  const once = await through();
  expect(await through()).toEqual(once);
});
