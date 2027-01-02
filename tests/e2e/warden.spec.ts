import { readFileSync } from 'node:fs';
import { expect as strict, test, type Page } from '@playwright/test';
import { TALKS } from '../../src/data/vale.ts';
import { VALE_MET } from '../../src/data/valeScene.ts';
import { WARDEN_MET } from '../../src/data/wardenScene.ts';
import type { Scene } from '../../src/data/scenes.ts';
import { cloneState, hashState } from '../../src/sim/save.ts';
import { idleInput, type GameState } from '../../src/sim/types.ts';
import { EASY, stored } from '../helpers/address.ts';
import { standAt } from '../helpers/build.ts';
import { him, inTheRoom, ROOM } from '../helpers/chamber.ts';
import { countGl, holdFrames } from '../helpers/page.ts';
import { at, AWAY, button, frames, long, mode, state, until, type SceneWindow } from '../helpers/scenes.ts';

/** The last room of the Choir, as it is seen and touched. What happens in it is in tests/sim/warden.test.ts, and what is said in tests/unit/vale.test.ts. */

declare const window: SceneWindow & { __game: { show(sim: object): void } };

const expect = strict.configure({ timeout: 20_000 });
test.use({ storageState: stored(EASY) });
test.describe.configure({ timeout: 240_000 });

const budgets = JSON.parse(readFileSync('docs/budgets.json', 'utf8')) as Record<'drawCalls' | 'triangles' | 'textureBytes', number>;
const { vale: V, warden: W, relays } = ROOM;

/** The player a few steps from her, who has not been seen yet. */
const unseen = () => cloneState(inTheRoom({ met: [], at: [V.x - W.x + 4, V.y - W.y + 1.5] }).state);
/** A step too near the root. */
const unwoken = () => cloneState(inTheRoom({ met: ['vale'], at: [0.6, 3.4] }).state);
const MEETINGS: [string, Scene, () => GameState][] = [['Vale', VALE_MET, unseen], ['the Warden', WARDEN_MET, unwoken]];

async function open(page: Page, game: GameState, draw = false): Promise<void> {
  await countGl(page, draw);
  await holdFrames(page);
  await page.addInitScript(() => (Element.prototype.requestFullscreen = () => Promise.resolve()));
  await page.goto('/');
  await load(page, game);
}
async function load(page: Page, game: GameState): Promise<void> {
  await page.evaluate((game) => {
    const g = window.__game;
    const S = g.sim.constructor as new (state: object) => object;
    g.show(new S(game));
    g.play();
    const models = g.engine.models as unknown as { todo: unknown[]; step(): void };
    while (models.todo.length) models.step();
  }, game);
}
/** Until a scene is there, or for so many seconds. */
const comes = (page: Page, seconds = 2) => page.evaluate((seconds) => {
  for (let i = 0; i < seconds * 30 && !window.__game.scenes.at; i++) window.__frames(1);
  return window.__game.scenes.at?.scene ?? null;
}, seconds);

for (const [who, scene, game] of MEETINGS) {
  test(`${who}: the entrance comes once, shows all its shots, and gives back exactly the game that it found`, async ({ page }) => {
    await open(page, game());
    expect(await comes(page)).toBe(scene.id);
    const before = await state(page);
    const run = await page.evaluate(() => {
      const g = window.__game;
      const { camera } = g.engine;
      const out = { shots: [] as string[], seconds: 0, hud: false, calls: 0, triangles: 0 };
      while (g.scenes.at && out.seconds < 20) {
        if (out.shots.at(-1) !== g.scenes.at.shot) out.shots.push(g.scenes.at.shot);
        window.__gl.calls = window.__gl.triangles = 0;
        window.__frames(1, 50);
        out.seconds += 0.05;
        if (!g.hud.root.hidden && g.scenes.at) out.hud = true;
        out.calls = Math.max(out.calls, window.__gl.calls);
        out.triangles = Math.max(out.triangles, window.__gl.triangles);
      }
      return { ...out, at: camera.position.toArray() };
    });
    console.log(`${who}: ${run.seconds.toFixed(1)} s, at most ${run.calls} draw calls, ${Math.round(run.triangles)} triangles`);
    expect(run.shots).toEqual(scene.shots.map((s) => s.name));
    expect(run.seconds).toBeLessThanOrEqual(8);
    expect(Math.abs(run.seconds - long(scene))).toBeLessThan(0.3);
    expect(run.hud).toBe(false);
    expect(run.calls).toBeLessThanOrEqual(budgets.drawCalls);
    expect(run.triangles).toBeLessThanOrEqual(budgets.triangles);
    expect(await mode(page)).toBe('playing');
    // What is said after the scene before a raid belongs to that alone.
    await expect(page.getByText('Get behind your walls')).toHaveCount(0);
    const after = JSON.parse(await state(page)) as GameState;
    expect(hashState(after)).toBe(hashState(JSON.parse(before) as GameState));

    // The first second after it: nobody is hit, and nobody has moved.
    await frames(page, 34);
    const p = JSON.parse(await state(page)) as GameState;
    // The last picture of it was that of play already.
    (await page.evaluate(() => window.__game.engine.camera.position.toArray())).forEach((v, k) => expect(Math.abs(v - run.at[k]!)).toBeLessThan(0.05));
    expect([p.player.hp, p.player.x, p.player.y]).toEqual([100, after.player.x, after.player.y]);
    expect(p.tick).toBeGreaterThan(after.tick + 28);
    // It belongs to the game, so another phone to which that is moved does not show it either.
    await page.evaluate(() => localStorage.clear());
    await page.reload();
    await load(page, p);
    expect(await comes(page, 3)).toBeNull();
  });

  test(`${who}: one tap goes past the entrance from its first moment on, for either hand, and a call or a turned phone does not lose it`, async ({ page }) => {
    await open(page, game());
    for (const left of [false, true]) for (const [shot, t] of [[scene.shots[0]!.name, 0], [scene.shots[1]!.name, 2]] as const) {
      await page.evaluate((left) => window.__settings.set({ left }), left);
      await load(page, game());
      expect(await comes(page)).toBe(scene.id);
      await until(page, shot, t);
      const was = await state(page);
      const box = (await button(page, 'Skip').boundingBox())!;
      expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(48);
      expect(box.x > 915 / 2).toBe(!left);
      await button(page, 'Skip').tap();
      expect(await mode(page)).toBe('playing');
      expect(await state(page)).toBe(was);
      expect(await comes(page, 1)).toBeNull();
    }
    await load(page, game());
    await comes(page);
    for (const how of ['a call', 'the phone turned upright']) {
      await until(page, scene.shots[1]!.name, 1);
      const was = await at(page);
      const [go, back] = AWAY[how]!;
      await go(page);
      await frames(page, 10);
      await back(page);
      await frames(page, 10);
      expect(await at(page), how).toEqual(was);
      await button(page, 'Go on').tap();
      await frames(page, 4);
    }
    await until(page, scene.shots.at(-1)!.name, 0.5);
    await frames(page, 12);
    expect(await mode(page)).toBe('playing');
    expect((JSON.parse(await state(page)) as GameState).player.hp).toBe(100);
  });
}

test('with a call in the middle of it, what has been met is saved before the entrance begins', async ({ page }) => {
  await open(page, unwoken());
  expect(await comes(page)).toBe(WARDEN_MET.id);
  // The page is thrown away by the phone, and opened again.
  await page.reload();
  const kept = await page.evaluate(() => JSON.stringify(window.__game.sim.state.finale));
  expect(JSON.parse(kept)).toMatchObject({ stage: 1, met: ['vale', 'warden'] });
});

for (const [width, height, left] of [[915, 412, false], [740, 360, true], [568, 260, false]] as const) {
  test(`Vale talks at the large button, page by page, and can be left and heard again, at ${width}x${height}, ${left ? 'left' : 'right'}-handed`, async ({ page }) => {
    const sim = inTheRoom({ at: [V.x - W.x + 1.4, V.y - W.y] });
    standAt(sim, V.x + 1.4, V.y, Math.PI);
    await page.setViewportSize({ width, height });
    await open(page, cloneState(sim.state));
    await page.evaluate((left) => window.__settings.set({ left }), left);
    await frames(page, 3);
    const main = page.locator('.btn.main');
    await expect(main).toHaveAttribute('data-verb', 'talk');
    const talk = page.locator('.page.talk');
    const press = async () => {
      // The thumb has been up for a moment.
      await frames(page, 3);
      const box = (await main.boundingBox())!;
      const cdp = await page.context().newCDPSession(page);
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: box.x + box.width / 2, y: box.y + box.height / 2 }] });
      await frames(page, 4);
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      await frames(page, 2);
      await expect(talk).toBeVisible();
      // It has come up under the thumb, so it does nothing for a moment.
      await page.waitForTimeout(700);
    };
    await press();
    const was = await state(page);
    const said = TALKS.stranger;
    for (const [i, text] of said.entries()) {
      await expect(talk.locator('.voice p')).toHaveText(text);
      await expect(talk).toContainText(`${i + 1} of ${said.length}`);
      const p = talk.locator('.voice p');
      // All of it is there without scrolling, and large enough.
      expect(await p.evaluate((e) => [e.closest('.scroll')!.scrollHeight - e.closest('.scroll')!.clientHeight <= 1, parseFloat(getComputedStyle(e).fontSize) >= 16])).toEqual([true, true]);
      if (i === said.length - 1) break;
      await button(page, 'Go on').tap();
      await frames(page, 2);
      await page.waitForTimeout(700);
    }
    await expect(button(page, 'Go on')).toHaveCount(0);
    await frames(page, 60);
    expect(await state(page), 'the world stands still').toBe(was);
    await button(page, 'Leave').tap();
    await expect(talk).toHaveCount(0);
    expect(await mode(page)).toBe('playing');

    // Again, and out on the first page, by the button and by the key.
    await press();
    await button(page, 'Leave').tap();
    expect(await mode(page)).toBe('playing');
    await press();
    await page.keyboard.press('Escape');
    await expect(talk).toHaveCount(0);
    expect(await mode(page)).toBe('playing');
    expect((JSON.parse(await state(page)) as GameState).finale.talks).toEqual(['stranger']);
  });
}

test('in the dark a relay is started by holding the large button, and the light comes back', async ({ page }) => {
  const sim = inTheRoom({ stage: 3, at: [0, 6] });
  sim.step(idleInput());
  Object.assign(him(sim), { mode: 'stalk', t: 0, until: 1e6, quiet: 99, x: W.x - 6, y: W.y });
  sim.state.finale.relays = [1, 1, 1, 1];
  const r = relays[3]!;
  standAt(sim, r.x - 1.2, r.y, 0);
  await open(page, cloneState(sim.state));
  await frames(page, 3);
  const main = page.locator('.btn.main');
  await expect(main).toHaveAttribute('data-verb', 'start');
  /** Relays by whose light one can see. */
  const lit = () => page.evaluate(() => window.__game.sim.state.finale.relays.filter((until) => until > window.__game.sim.state.tick).length);
  expect(await lit()).toBe(0);
  const box = (await main.boundingBox())!;
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: box.x + box.width / 2, y: box.y + box.height / 2 }] });
  await frames(page, 45);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  expect(await lit()).toBe(1);
  expect(await page.evaluate(() => window.__game.sound.log)).toContain('valves');
});

test('every blow of a whole fight is heard and marked, and nothing is built for it after Play', async ({ page }) => {
  const sim = inTheRoom({ stage: 1, at: [0.6, 3.2] });
  sim.step(idleInput());
  await open(page, cloneState(sim.state));
  const run = await page.evaluate(() => {
    const g = window.__game;
    const out = { blows: [] as string[], unmarked: [] as string[], unheard: [] as string[], calls: 0, triangles: 0, bytes: 0, stages: [] as number[] };
    const HEARD: Record<string, string> = { swing: 'bough', slam: 'hoist', burst: 'well', brace: 'stamp' };
    const marks = () => {
      let n = 0;
      g.engine.scene.traverseVisible((o) => (n += ((o as unknown as { material?: { name: string } }).material?.name === 'blow' ? 1 : 0)));
      return n;
    };
    let was = '';
    for (let i = 0; i < 30 * 150; i++) {
      const { state } = g.sim;
      const p = state.player;
      Object.assign(p, { hp: 100 });
      const k = state.kept.find((o) => o.type === 'warden')!;
      // Now and then far off, so that he runs and the ground opens.
      if (i % 200 === 199) Object.assign(p, { x: 38.5 + (i % 400 > 200 ? 6 : 1), y: 28.8 });
      if (i === 30 * 50 || i === 30 * 100) {
        state.finale.stage = i === 30 * 50 ? 2 : 3;
        if (i === 30 * 100) state.finale.relays = [state.tick + 15, state.tick + 30, state.tick + 45, state.tick + 60];
      }
      g.sound.log.length = 0;
      window.__gl.calls = window.__gl.triangles = 0;
      window.__frames(1);
      out.calls = Math.max(out.calls, window.__gl.calls);
      out.triangles = Math.max(out.triangles, window.__gl.triangles);
      out.bytes = Math.max(out.bytes, window.__gl.bytes());
      if (!out.stages.includes(state.finale.stage)) out.stages.push(state.finale.stage);
      const said = HEARD[k.mode];
      if (said && k.mode !== was) {
        const name = `${k.mode} in ${state.finale.stage}`;
        if (!out.blows.includes(name)) out.blows.push(name);
        if (!g.sound.log.includes(said)) out.unheard.push(name);
        if (!marks()) out.unmarked.push(name);
      }
      was = k.mode;
    }
    return out;
  });
  console.log(`the fight: at most ${run.calls} draw calls, ${Math.round(run.triangles)} triangles, ${(run.bytes / 1048576).toFixed(1)} MB of textures; ${run.blows.join(', ')}`);
  expect(run.stages).toEqual([1, 2, 3]);
  expect(new Set(run.blows.map((b) => b.split(' ')[0]))).toEqual(new Set(['swing', 'slam', 'burst', 'brace']));
  expect(run.unheard).toEqual([]);
  expect(run.unmarked).toEqual([]);
  expect(run.calls).toBeLessThanOrEqual(budgets.drawCalls);
  expect(run.triangles).toBeLessThanOrEqual(budgets.triangles);
  expect(run.bytes).toBeLessThanOrEqual(budgets.textureBytes);
});
