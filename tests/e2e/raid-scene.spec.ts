import { readFileSync } from 'node:fs';
import { expect as strict, test, type Page } from '@playwright/test';
import type { OrthographicCamera, Vector3 } from 'three';
import { TIME } from '../../src/data/light.ts';
import { GATHERING, RAID_SCENE } from '../../src/data/raidScene.ts';
import { TICK_RATE } from '../../src/data/tuning.ts';
import type { PhoneSettings } from '../../src/platform/settings.ts';
import { cloneState, hashState } from '../../src/sim/save.ts';
import { Sim } from '../../src/sim/sim.ts';
import { homeNear } from '../../src/sim/systems/attention.ts';
import { pickTarget } from '../../src/sim/systems/context.ts';
import { spawnKept } from '../../src/sim/systems/kept.ts';
import { dayTime } from '../../src/sim/systems/time.ts';
import type { GameState } from '../../src/sim/types.ts';
import type { Stage } from '../../src/render/scenes/stage.ts';
import type { Placing } from '../../src/ui/placing.ts';
import { EASY, stored } from '../helpers/address.ts';
import { standAt } from '../helpers/build.ts';
import { evening, untilThen } from '../helpers/night.ts';
import { compare, countGl, holdFrames, pictureBack, type TestWindow } from '../helpers/page.ts';

/** The scene before the first raid, as it comes in play. When it may come is in tests/unit/raid-scene.test.ts and tests/sim/raid-scene.test.ts. */

interface Show {
  shots: string[];
  /** Ticks of the game that went by before it came. */
  waited: number;
}
declare const window: Window & TestWindow & {
  __game: {
    scenes: { at: { scene: string; shot: string; t: number } | null; dark: number; levels: Record<string, { gain: number }> };
    raidScene: { stands(sim: object): string }; controls: { enabled: boolean; take(yaw: number): { move: { x: number; y: number } } }; sound: { log: string[]; muted?: boolean };
    show(sim: object): void; offer(s: GameState): void; startPlacing(tool: string): void; placing: Placing; onNewVersion(v: string): void;
  };
  __settings: PhoneSettings; __loss: { loseContext(): void; restoreContext(): void }; __full: number;
};

const expect = strict.configure({ timeout: 20_000 });
test.use({ storageState: stored(EASY) });
test.describe.configure({ timeout: 240_000 });

const budgets = JSON.parse(readFileSync('docs/budgets.json', 'utf8')) as Record<'drawCalls' | 'triangles' | 'textureBytes', number>;
const LONG = GATHERING.shots.reduce((n, o) => n + o.seconds, 0);
/** Ticks for which the hands have to be free. One less, because a tick may lie on either side of a frame. */
const HANDS = RAID_SCENE.hands * TICK_RATE - 1;
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const frames = (page: Page, n: number, ms = 50) => page.evaluate(([n, ms]) => window.__frames(n!, ms), [n, ms]);
const at = (page: Page) => page.evaluate(() => window.__game.scenes.at);
const mode = (page: Page) => page.evaluate(() => window.__game.mode);
const state = (page: Page) => page.evaluate(() => JSON.stringify(window.__game.sim.state));

/** The first seconds of dusk before a raid, with the player in their base and nobody about. The games are played outside the browser until then. */
function dusk(change: (sim: Sim) => void = () => {}): GameState {
  const sim = untilThen(evening('raid', { value: 92, fires: 1, seed: 5 }), (s) => dayTime(s) > TIME.duskStarts + 1);
  Object.assign(sim.state, { visits: null, kept: [], animals: [], groups: {} });
  sim.state.player.sinceHurt = 100;
  change(sim);
  return cloneState(sim.state);
}

async function open(page: Page, game: GameState, draw = false): Promise<void> {
  await countGl(page, draw);
  await holdFrames(page);
  await page.addInitScript(() => {
    window.__full = 0;
    Element.prototype.requestFullscreen = () => (window.__full++, Promise.resolve());
  });
  await page.goto('/');
  await load(page, game);
}
async function load(page: Page, game: GameState): Promise<void> {
  await page.evaluate((game) => {
    const g = window.__game;
    const S = g.sim.constructor as new (state: object) => Sim;
    g.show(new S(game));
    g.play();
    window.__full = 0;
    // Somebody who has got as far as this evening has played for long enough that everything is made, in pieces between the pictures. Here it is done at once.
    const models = g.engine.models as unknown as { todo: unknown[]; step(): void };
    for (let i = 0; i < 2; i++) {
      while (models.todo.length) models.step();
      window.__frames(1, 0);
    }
    while (models.todo.length) models.step();
  }, game);
}
/** Play goes on until the scene is there, or not. */
const comes = (page: Page, seconds = 30): Promise<Show> => page.evaluate((seconds) => {
  const g = window.__game;
  const from = g.sim.state.tick;
  for (let i = 0; i < seconds * 20 && !g.scenes.at; i++) window.__frames(1, 50);
  return { shots: g.scenes.at ? [g.scenes.at.shot] : [], waited: g.sim.state.tick - from };
}, seconds);
/** Goes on with the scene until it is so far. */
async function until(page: Page, shot: string, t: number): Promise<void> {
  const there = await page.evaluate(([shot, t]) => {
    for (let i = 0; i < 400; i++) {
      const { at } = window.__game.scenes;
      if (!at) return false;
      if (at.shot === shot && at.t >= t) return true;
      window.__frames(1, 50);
    }
    return false;
  }, [shot, t] as const);
  expect(there, `${shot} at ${t} s`).toBe(true);
}

test('it comes once at dusk, shows them, and gives back exactly the game that it found', async ({ page }) => {
  await open(page, dusk());
  expect((await comes(page)).shots).toEqual(['away']);
  const before = await state(page);
  expect(dayTime(new Sim(JSON.parse(before) as GameState))).toBeLessThan(TIME.duskStarts + 10);
  const run = await page.evaluate(() => {
    const g = window.__game;
    const { engine } = g;
    const of = () => ({ at: engine.camera.position.toArray(), zoom: engine.camera.zoom, turn: engine.camera.quaternion.toArray() });
    const models = engine.models as unknown as { todo: unknown[] };
    const out = { shots: [] as string[], words: [] as string[], most: { calls: 0, triangles: 0, bytes: 0 }, seconds: 0, hud: false, made: 0, jump: 0, beds: new Set<string>(), first: of(), last: of() };
    const left = models.todo.length;
    while ((g.mode as string) === 'scene' && out.seconds < 20) {
      window.__gl.calls = window.__gl.triangles = 0;
      window.__frames(1, 50);
      const { at } = g.scenes;
      if (!at) break;
      out.seconds += 0.05;
      if (out.shots.at(-1) !== at.shot) out.shots.push(at.shot);
      const line = document.querySelector('.telling')!.textContent;
      if (line && out.words.at(-1) !== line) out.words.push(line);
      if (!g.hud.root.hidden) out.hud = true;
      if (models.todo.length !== left) out.made++;
      for (const [b, { gain }] of Object.entries(g.scenes.levels)) if (gain) out.beds.add(b);
      out.most.calls = Math.max(out.most.calls, window.__gl.calls);
      out.most.triangles = Math.max(out.most.triangles, window.__gl.triangles);
      out.most.bytes = Math.max(out.most.bytes, window.__gl.bytes());
    }
    // The last picture of it and the first one of play, before the world has moved on.
    out.last = of();
    return { ...out, beds: [...out.beds] };
  });
  console.log(`${run.seconds.toFixed(1)} s, at most ${run.most.calls} draw calls, ${Math.round(run.most.triangles)} triangles, ${(run.most.bytes / 1048576).toFixed(1)} MB of textures`);
  expect(run.shots).toEqual(GATHERING.shots.map((s) => s.name));
  expect(run.words).toEqual(['They are gathering in the trees.']);
  expect(run.seconds).toBeLessThanOrEqual(6);
  expect(Math.abs(run.seconds - LONG)).toBeLessThan(0.2);
  expect(run.made, 'frames in which something was made').toBe(0);
  expect(run.hud).toBe(false);
  expect(run.beds).toContain('breeze');
  expect(run.most.calls).toBeLessThanOrEqual(budgets.drawCalls);
  expect(run.most.triangles).toBeLessThanOrEqual(budgets.triangles);
  expect(run.most.bytes).toBeLessThanOrEqual(budgets.textureBytes);
  expect(await page.evaluate(() => window.__game.sound.log)).toEqual(expect.arrayContaining(['hum', 'step']));
  // The camera is where it was, and so is everything else.
  run.last.at.forEach((v, k) => expect(Math.abs(v - run.first.at[k]!)).toBeLessThan(0.05));
  expect({ zoom: run.last.zoom, turn: run.last.turn }).toEqual({ zoom: run.first.zoom, turn: run.first.turn });
  expect(hashState(JSON.parse(await state(page)) as GameState)).toBe(hashState(JSON.parse(before) as GameState));
  expect(await mode(page)).toBe('playing');
  expect(await page.evaluate(() => window.__game.controls.enabled)).toBe(true);
  await expect(page.locator('.scene')).toBeHidden();
  await expect(page.locator('.hud')).toBeVisible();
  // Nobody has tapped, so nothing was asked for that only a tap may ask for.
  expect(await page.evaluate(() => window.__full)).toBe(0);

  // The signs go on as if nothing had been, and it does not come again.
  await expect(page.locator('.gathering')).toBeVisible();
  const heard = await page.evaluate(() => (window.__game.sound.log.length = 0));
  expect(heard).toBe(0);
  expect((await comes(page, 40)).shots).toEqual([]);
  expect(await page.evaluate(() => window.__game.sound.log)).toContain('hum');
  expect(await page.evaluate(() => window.__game.raidScene.stands(window.__game.sim))).toBe('seen');
});

test('the game with it is the same as the one without', async ({ page }) => {
  const start = dusk();
  await open(page, start);
  await comes(page);
  await button(page, 'Skip').tap();
  await frames(page, 60, 33);
  const played = JSON.parse(await state(page)) as GameState;
  const alone = new Sim(cloneState(start));
  while (alone.state.tick < played.tick) alone.step({ move: { x: 0, y: 0 }, action: false, dodge: false, quick: false, commands: [] });
  expect(played.tick).toBeGreaterThan(start.tick + 60);
  expect(hashState(played)).toBe(hashState(alone.state));
});

for (const left of [false, true]) {
  test(`one tap skips it from the first moment on, with the ${left ? 'left' : 'right'} thumb, and in every shot`, async ({ page }) => {
    const game = dusk();
    await open(page, game);
    await page.evaluate((left) => window.__settings.set({ left }), left);
    for (const [n, [shot, t]] of ([['away', 0], ['away', 0.9], ['wood', 0], ['wood', 2], ['back', 0.3]] as const).entries()) {
      // Another game each time, because each has it once.
      await load(page, { ...game, seed: game.seed + n });
      expect((await comes(page)).shots, shot).toEqual(['away']);
      const was = await state(page);
      await until(page, shot, t);
      const box = (await button(page, 'Skip').boundingBox())!;
      expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(48);
      expect(box.x > 915 / 2).toBe(!left);
      await button(page, 'Skip').tap();
      expect(await mode(page), shot).toBe('playing');
      expect(await state(page)).toBe(was);
      await expect(page.locator('.scene')).toBeHidden();
      await frames(page, 2, 33);
      expect(await page.evaluate(() => window.__game.engine.camera.zoom)).toBe(1);
      expect(await page.evaluate(() => (window.__game.engine as unknown as { sun: { parent: object } }).sun.parent === window.__game.engine.scene)).toBe(true);
    }
  });
}

test('a thumb that lies on the stick does not send the player running, neither in it nor after it', async ({ page }) => {
  await open(page, dusk((s) => (s.state.tick += 14 * 30)));
  const thumb = await page.context().newCDPSession(page);
  const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', x = 0, y = 0) => thumb.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y, id: 1 }] });
  await touch('touchStart', 160, 300);
  await touch('touchMove', 200, 300);
  await touch('touchMove', 215, 300);
  await frames(page, 4, 33);
  const walks = () => page.evaluate(() => {
    const { x, y, prevX, prevY } = window.__game.sim.state.player;
    return Math.hypot(x - prevX, y - prevY) > 0.005;
  });
  expect(await walks()).toBe(true);
  // What the stick says is asked for as well: they walk against a wall soon enough, and would stand there with a thumb on it, too.
  const pushes = () => page.evaluate(() => Math.hypot(...Object.values(window.__game.controls.take(0).move)));
  expect(await pushes()).toBeGreaterThan(0.5);
  expect((await comes(page)).shots).toEqual(['away']);
  const { x, y } = (JSON.parse(await state(page)) as GameState).player;
  await until(page, 'back', 0.5);
  await touch('touchMove', 218, 302);
  await frames(page, 12);
  expect(await mode(page)).toBe('playing');
  expect(await pushes()).toBe(0);
  await touch('touchMove', 222, 300);
  expect(await pushes()).toBe(0);
  await frames(page, 30, 33);
  const { player } = JSON.parse(await state(page)) as GameState;
  expect(Math.hypot(player.x - x, player.y - y)).toBeLessThan(0.1);
  // Put down anew it does what it always does.
  await touch('touchEnd');
  await touch('touchStart', 160, 300);
  await touch('touchMove', 120, 300);
  await touch('touchMove', 105, 300);
  await frames(page, 6, 33);
  expect(await walks()).toBe(true);
  await touch('touchEnd');
});

const hide = (page: Page, hidden: boolean) =>
  page.evaluate((h) => {
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => h });
    document.dispatchEvent(new Event('visibilitychange'));
  }, hidden);
const AWAY: Record<string, [go: (page: Page) => Promise<unknown>, back: (page: Page) => Promise<unknown>]> = {
  'a call': [(page) => hide(page, true), (page) => hide(page, false)],
  'the phone turned upright': [
    async (page) => {
      await page.setViewportSize({ width: 412, height: 915 });
      await expect(page.locator('.turn')).toBeVisible();
    },
    async (page) => {
      await page.setViewportSize({ width: 915, height: 412 });
      await expect(page.locator('.turn')).toBeHidden();
    },
  ],
  'leaving full screen': [(page) => page.evaluate(() => document.dispatchEvent(new Event('fullscreenchange'))), () => Promise.resolve()],
  'the picture lost': [
    async (page) => {
      await page.evaluate(() => (window.__loss = window.__game.engine.renderer.getContext().getExtension('WEBGL_lose_context')!).loseContext());
      await expect(page.getByRole('heading', { name: 'The picture is gone' })).toBeVisible();
    },
    async (page) => {
      await page.evaluate(() => window.__loss.restoreContext());
      await pictureBack(page);
      await expect(page.getByRole('heading', { name: 'The picture is gone' })).toBeHidden();
    },
  ],
};
test('whatever takes the player away in the middle, it waits at that moment, and a tap goes on with it and into play', async ({ page }) => {
  const game = dusk();
  await open(page, game);
  for (const [n, [what, [go, back]]] of Object.entries(AWAY).entries()) {
    await load(page, { ...game, seed: game.seed + n });
    expect((await comes(page)).shots, what).toEqual(['away']);
    const world = await state(page);
    for (const [shot, t] of [['away', 0.4], ['wood', 2]] as const) {
      await until(page, shot, t);
      const was = await at(page);
      await go(page);
      await frames(page, 20);
      await back(page);
      await frames(page, 20);
      expect(await at(page), what).toEqual(was);
      await expect(button(page, 'Skip')).toBeVisible();
      await button(page, 'Go on').tap();
      await frames(page, 4);
      expect((await at(page))!.t, what).toBeCloseTo(was!.t + 0.2, 1);
    }
    await until(page, 'back', 0.7);
    expect(await state(page), what).toBe(world);
    await frames(page, 4);
    expect(await mode(page), what).toBe('playing');
  }
});

test('whoever closes the game in the middle comes back into play, with the signs, and does not see it again', async ({ page }) => {
  await open(page, dusk());
  await comes(page);
  await until(page, 'wood', 2);
  const was = await state(page);
  await page.reload();
  await expect(button(page, 'Continue')).toBeVisible();
  expect(await state(page)).toBe(was);
  await button(page, 'Continue').tap();
  await expect.poll(async () => (await frames(page, 1), mode(page))).toBe('playing');
  expect((await comes(page, 20)).shots).toEqual([]);
  await expect(page.locator('.gathering')).toBeVisible();
});

test('a new version waits until it is over', async ({ page }) => {
  await open(page, dusk());
  await comes(page);
  await until(page, 'wood', 1);
  await page.evaluate(() => window.__game.onNewVersion('new'));
  await frames(page, 10);
  expect(await at(page)).toMatchObject({ shot: 'wood' });
  await button(page, 'Skip').tap();
  await page.evaluate(() => window.__game.pause());
  await expect(button(page, 'Update now')).toBeVisible();
});

test('it does not come while the bag is open, nor just after, and whoever does not see it loses no sign', async ({ page }) => {
  await open(page, dusk((s) => (s.state.tick += 6 * 30)));
  // Long enough with free hands that it would come in a moment.
  expect((await comes(page, RAID_SCENE.hands - 0.4)).shots).toEqual([]);
  await page.locator('[data-b=bag]').tap();
  const inBag = await mode(page);
  expect(inBag).not.toBe('playing');
  expect((await comes(page, 10)).shots).toEqual([]);
  await page.evaluate(() => window.__game.play());
  const { shots, waited } = await comes(page, 10);
  expect(shots).toEqual(['away']);
  expect(waited).toBeGreaterThanOrEqual(HANDS);
  // The same evening with somebody about: no scene, but the hum, and the glow at the edge.
  const game = dusk((s) => {
    const p = s.state.player;
    s.state.seed += 1;
    s.state.tick += 20 * 30;
    Object.assign(p, { sinceHurt: 0 });
  });
  await load(page, game);
  await page.evaluate(() => (window.__game.sound.log.length = 0));
  expect((await comes(page, 8)).shots).toEqual([]);
  expect(await page.evaluate(() => window.__game.sound.log)).toContain('hum');
  await expect(page.locator('.gathering')).toBeVisible();
});

test('it does not come while something is in hand to place with, also not when a fight has just interrupted that', async ({ page }) => {
  // So late in dusk that it would come at once to whoever has their hands free.
  await open(page, dusk((s) => {
    s.state.tick += 14 * TICK_RATE;
    const p = s.state.player;
    const spots = Array.from({ length: 16 }, (_, i) => (i * Math.PI) / 8).map((a) => ({ a, x: p.x + Math.cos(a) * 1.4, y: p.y + Math.sin(a) * 1.4 }));
    const at = spots.find((o) => s.paths.open(s.area, Math.floor(o.x), Math.floor(o.y)))!;
    Object.assign(spawnKept(s, 'watcher', at.x, at.y), { hp: 1, mode: 'watch' });
    p.facing = at.a;
  }));
  await page.evaluate(() => window.__game.startPlacing('campfire'));
  const stands = () => page.evaluate(() => {
    const { placing, sim } = window.__game;
    return { tool: placing.tool, waiting: placing.waiting, foes: sim.state.kept.filter((k) => k.mode !== 'down').length };
  });
  await frames(page, 3);
  expect(await stands()).toEqual({ tool: 'campfire', waiting: true, foes: 1 });
  for (let i = 0; i < 12 && (await stands()).foes; i++) {
    await page.locator('[data-b=action]').tap();
    await frames(page, 14, 33);
  }
  // It lies there, and the blueprint is about to come back.
  expect(await stands()).toEqual({ tool: 'campfire', waiting: true, foes: 0 });
  expect((await comes(page, 8)).shots).toEqual([]);
  expect(await stands()).toEqual({ tool: 'campfire', waiting: false, foes: 0 });
  // It was only that: once it is put away, the scene comes.
  await page.locator('[data-b=cancel]').tap();
  const { shots, waited } = await comes(page, 8);
  expect(shots).toEqual(['away']);
  expect(waited).toBeGreaterThanOrEqual(HANDS);
});

test('it does not come just after the camera was turned', async ({ page }) => {
  await open(page, dusk((s) => (s.state.tick += 14 * TICK_RATE)));
  expect((await comes(page, RAID_SCENE.hands - 0.4)).shots).toEqual([]);
  await page.locator('[data-b=rotate]').tap();
  const { shots, waited } = await comes(page, 8);
  expect(shots).toEqual(['away']);
  expect(waited).toBeGreaterThanOrEqual(HANDS);
});

test('it does not come while a thumb lies on any button, and a tap on the bag at that moment opens the bag', async ({ page }) => {
  // So late in dusk that it would come at once to whoever has their hands free, and where the big button has nothing to do: they would lie down or open a box, and it is that which would keep the scene away.
  const game = dusk((s) => {
    s.state.tick += 14 * TICK_RATE;
    const p = s.state.player;
    const at = { x: p.x, y: p.y };
    for (let i = 0; pickTarget(s) || !s.paths.open(s.area, Math.floor(p.x), Math.floor(p.y)) || !homeNear(s); i++) {
      if (i > 400) throw new Error('no such place');
      standAt(s, at.x + Math.cos(i) * i * 0.05, at.y + Math.sin(i) * i * 0.05);
    }
  });
  await open(page, game);
  const thumb = await page.context().newCDPSession(page);
  const touch = async (type: 'touchStart' | 'touchEnd' | 'touchCancel', x = 0, y = 0) => {
    await thumb.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchStart' ? [{ x, y, id: 1 }] : [] });
    // The page may hear of it a little later, and does not while the frames below run.
    await expect(page.locator('.hud button.down')).toHaveCount(type === 'touchStart' ? 1 : 0);
  };
  // Some act when they are pressed, and some only when the thumb comes up again.
  for (const [n, name] of ['dodge', 'action', 'rotate', 'pause', 'bag'].entries()) {
    await load(page, { ...game, seed: game.seed + n });
    expect((await comes(page, RAID_SCENE.hands - 0.4)).shots).toEqual([]);
    const { x, y, width, height } = (await page.locator(`[data-b=${name}]`).boundingBox())!;
    await touch('touchStart', x + width / 2, y + height / 2);
    expect((await comes(page, RAID_SCENE.hands * 2)).shots, `a thumb on ${name}`).toEqual([]);
    expect(await mode(page), name).toBe('playing');
    if (name === 'bag') {
      await touch('touchEnd');
      await expect(page.getByRole('dialog', { name: 'Bag and crafting' })).toBeVisible();
      expect(await mode(page)).toBe('paused');
      continue;
    }
    await touch('touchCancel');
    const { shots, waited } = await comes(page, 8);
    expect(shots, `once it has left ${name}`).toEqual(['away']);
    expect(waited).toBeGreaterThanOrEqual(HANDS);
  }
});

test('nor while a key is held that does the same', async ({ page }) => {
  await open(page, dusk((s) => (s.state.tick += 14 * TICK_RATE)));
  await page.keyboard.down('ShiftLeft');
  expect((await comes(page, RAID_SCENE.hands * 2)).shots).toEqual([]);
  await page.keyboard.up('ShiftLeft');
  const { shots, waited } = await comes(page, 8);
  expect(shots).toEqual(['away']);
  expect(waited).toBeGreaterThanOrEqual(HANDS);
});

test('the picture goes to the side that they really come from, and they are seen on that side of the screen, however the camera stands', async ({ page }) => {
  const game = dusk((s) => (s.state.tick += 6 * TICK_RATE));
  await open(page, game);
  // Not opposite each other, and not all where the sea is.
  for (const [n, from] of [0.3, 1.9, -2.7, -1.1].entries()) {
    await load(page, { ...game, seed: game.seed + n, attention: { ...game.attention, raid: { ...game.attention.raid!, from } } });
    if (n) await page.locator('[data-b=rotate]').tap();
    expect((await comes(page)).shots).toEqual(['away']);
    const seen = await page.evaluate((from) => {
      const g = window.__game;
      const { camera, sim } = g.engine as unknown as { camera: OrthographicCamera; sim: Sim };
      const { stage } = g.engine as unknown as { stage: Stage };
      const V = camera.position.constructor as new (x?: number, y?: number, z?: number) => Vector3;
      const wide = innerWidth / innerHeight;
      /** Where something in the world is on the screen, with both ways in the same measure. */
      const onScreen = (v: Vector3) => ((v = v.clone().project(camera)), { x: v.x * wide, y: v.y });
      const goTo = (shot: string, t: number) => {
        for (let i = 0; i < 200 && !(g.scenes.at!.shot === shot && g.scenes.at!.t >= t); i++) window.__frames(1, 50);
      };
      // As in play: the first picture of the scene is still that one.
      const p = sim.state.player;
      const [me, there] = [onScreen(new V(p.x, 0, p.y)), onScreen(new V(p.x + Math.cos(from) * 5, 0, p.y + Math.sin(from) * 5))];
      const side = { x: there.x - me.x, y: there.y - me.y };
      const was = camera.position.clone();
      const went = () => ({ x: camera.position.x - was.x, z: camera.position.z - was.z });
      goTo('away', 0.9);
      const away = went();
      // When they come out of the trees.
      goTo('wood', 0.7);
      const people = ['first', 'second', 'third', 'fourth', 'fifth'].map((id) => onScreen(stage.spotOf(id, new V())!));
      goTo('back', 0.15);
      const back = went();
      return { turn: Math.round(g.engine.cameraYaw / (Math.PI / 2) - 0.5), side, away, back, people };
    }, from);
    expect(seen.turn, 'quarter turns of the camera').toBe(n);
    for (const [what, { x, z }] of [['away', seen.away], ['back', seen.back]] as const) {
      const far = Math.hypot(x, z);
      expect(far, what).toBeGreaterThan(1);
      expect((x * Math.cos(from) + z * Math.sin(from)) / far, `${what}, from ${from}`).toBeGreaterThan(0.99);
    }
    const middle = { x: seen.people.reduce((s, o) => s + o.x / 5, 0), y: seen.people.reduce((s, o) => s + o.y / 5, 0) };
    expect((middle.x * seen.side.x + middle.y * seen.side.y) / (Math.hypot(middle.x, middle.y) * Math.hypot(seen.side.x, seen.side.y)), `on the screen, from ${from}`).toBeGreaterThan(0.9);
  }
});

test('the picture of play goes into it without a blink, and with less flashing nothing comes out of the dark in a jump', async ({ page }) => {
  const game = dusk();
  await open(page, game);
  const watch = async (less: boolean) => {
    await page.evaluate((less) => window.__settings.set({ lessFlash: less, lessShake: less }), less);
    await load(page, { ...game, seed: game.seed + Number(less) });
    expect((await comes(page)).shots).toEqual(['away']);
    return page.evaluate(() => {
      const g = window.__game;
      const shade = () => Math.max(...['.scene .shade', '.night'].map((s) => [...document.querySelectorAll<HTMLElement>(s)]).flat().map((e) => (e.closest('[hidden]') ? 0 : Number(getComputedStyle(e).opacity))));
      const out = { first: g.scenes.dark, faster: 0, seconds: 0 };
      let was = g.scenes.dark;
      for (let i = 0; i < 260; i++) {
        window.__frames(1, 50);
        const now = (g.mode as string) === 'scene' ? g.scenes.dark : shade();
        out.faster = Math.max(out.faster, was - now);
        was = now;
      }
      return { ...out, mode: g.mode, end: was };
    });
  };
  const [usual, quiet] = [await watch(false), await watch(true)];
  expect(usual.first).toBe(0);
  expect(quiet.first).toBe(0);
  // In a step of a twentieth of a second.
  expect(quiet.faster).toBeLessThan(0.035);
  expect(usual.faster).toBeGreaterThan(0.05);
  expect(quiet).toMatchObject({ mode: 'playing', end: 0 });
});

test('the last picture of it is the first of play', async ({ page }) => {
  await open(page, dusk(), true);
  await comes(page);
  await page.addStyleTag({ content: '.hud, .scene, .gathering { visibility: hidden !important }' });
  await until(page, 'back', GATHERING.shots[2]!.seconds - 0.06);
  const last = await page.screenshot();
  await page.evaluate(() => {
    while ((window.__game.mode as string) === 'scene') window.__frames(1, 20);
    window.__frames(1, 1);
  });
  const { mean, changed } = await compare(page, last, await page.screenshot());
  console.log(`mean ${mean.toFixed(2)}, changed ${(changed * 100).toFixed(2)}%`);
  expect(changed).toBeLessThan(0.02);
});
