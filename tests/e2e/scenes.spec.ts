import { readFileSync } from 'node:fs';
import { expect as strict, test, type Page } from '@playwright/test';
import { TIME } from '../../src/data/light.ts';
import { OPENING, WAKING, type Scene } from '../../src/data/scenes.ts';
import type { PhoneSettings } from '../../src/platform/settings.ts';
import { hashState } from '../../src/sim/save.ts';
import type { GameState } from '../../src/sim/types.ts';
import { getArea } from '../../src/sim/world/world.ts';
import { stored } from '../helpers/address.ts';
import { compare, countGl, holdFrames, pictureBack, type TestWindow } from '../helpers/page.ts';

/** The opening and waking up on the shore, as a player comes to them. Every other test goes past them (`NO_SCENES`). */

interface At {
  scene: string;
  shot: string;
  t: number;
}
declare const window: Window & TestWindow & {
  __game: {
    begun: boolean; banner: { root: HTMLElement; next: unknown[] }; controls: { enabled: boolean }; sound: { log: string[] };
    scenes: { at: At | null; halted: boolean; dark: number; levels: Record<string, { gain: number }>; step(s: number): void };
    offer(s: GameState): void; tell(s: Scene[]): void; onTrouble(t: string): void; onNewVersion(v: string): void; setWeather(w: string): void; look(): Promise<void>;
  };
  __settings: PhoneSettings; __scenes: { OPENING: Scene; WAKING: Scene }; __loss: { loseContext(): void; restoreContext(): void };
};

const expect = strict.configure({ timeout: 20_000 });
test.use({ storageState: stored({}) });
test.describe.configure({ timeout: 240_000 });

const budgets = JSON.parse(readFileSync('docs/budgets.json', 'utf8')) as Record<'drawCalls' | 'triangles' | 'textureBytes', number>;
const long = (s: Scene) => s.shots.reduce((n, o) => n + o.seconds, 0);
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const frames = (page: Page, n: number, ms = 50) => page.evaluate(([n, ms]) => window.__frames(n!, ms), [n, ms]);
const at = (page: Page) => page.evaluate(() => window.__game.scenes.at);
const mode = (page: Page) => page.evaluate(() => window.__game.mode);
const state = (page: Page) => page.evaluate(() => JSON.stringify(window.__game.sim.state));

/** The title, with nothing drawn unless asked for. */
async function open(page: Page, draw = false): Promise<void> {
  await countGl(page, draw);
  await holdFrames(page);
  await page.addInitScript(() => (Element.prototype.requestFullscreen = () => Promise.resolve()));
  await page.goto('/');
}
/** A button that starts something says "Starting…" until everything is ready, which takes some pictures and some time. So it steps on until something is there. */
const becomes = (page: Page, what: () => Promise<unknown>, wanted: unknown) =>
  expect.poll(async () => (await frames(page, 1), what())).toEqual(wanted);
const running = (page: Page) => expect.poll(async () => (await at(page)) !== null || (await frames(page, 1), false)).toBe(true);
/** Plays the scene on until it is so far. What a stage is made of may take some frames of dark first. */
async function until(page: Page, shot: string, t: number): Promise<void> {
  await running(page);
  const there = await page.evaluate(([shot, t]) => {
    for (let i = 0; i < 2000; i++) {
      const { at } = window.__game.scenes;
      if (!at) return false;
      if (at.shot === shot && at.t >= t) return true;
      window.__frames(1, 50);
    }
    return false;
  }, [shot, t] as const);
  expect(there, `${shot} at ${t} s`).toBe(true);
}

test('a new game begins with the opening, goes on into waking up, and from there into play, with nothing changed in the game', async ({ page }) => {
  await open(page);
  await button(page, 'Play').tap();
  await running(page);
  const before = await state(page);
  const run = await page.evaluate(() => {
    const g = window.__game;
    const { engine } = g;
    const out = { shots: [] as string[], words: [] as string[], most: { calls: 0, triangles: 0, bytes: 0 }, seconds: 0, dark: 0, hud: false, hurried: 0, beds: new Set<string>() };
    const models = engine.models as unknown as { todo: unknown[] };
    let left = -1;
    for (let i = 0; i < 3000 && (g.mode as string) !== 'playing'; i++) {
      window.__gl.calls = window.__gl.triangles = 0;
      window.__frames(1, 50);
      const { at } = g.scenes;
      if (!at) break;
      if (at.t > 0) out.seconds += 0.05;
      if (at.t > 0 && out.shots.at(-1) !== at.shot) out.shots.push(at.shot);
      const line = document.querySelector('.telling')!.textContent;
      if (line && out.words.at(-1) !== line) out.words.push(line);
      if (!g.hud.root.hidden) out.hud = true;
      // Nothing is made in a frame that has a picture.
      if (at.t > 0.06 && left >= 0 && models.todo.length !== left) out.hurried++;
      left = at.t > 0 ? models.todo.length : -1;
      for (const [b, { gain }] of Object.entries(g.scenes.levels)) if (gain) out.beds.add(b);
      out.most.calls = Math.max(out.most.calls, window.__gl.calls);
      out.most.triangles = Math.max(out.most.triangles, window.__gl.triangles);
      out.most.bytes = Math.max(out.most.bytes, window.__gl.bytes());
    }
    return { ...out, beds: [...out.beds] };
  });
  console.log(`${run.seconds.toFixed(1)} s, at most ${run.most.calls} draw calls, ${Math.round(run.most.triangles)} triangles, ${(run.most.bytes / 1048576).toFixed(1)} MB of textures`);
  expect(run.shots).toEqual([...OPENING.shots, ...WAKING.shots].map((s) => s.name));
  expect(run.words).toEqual(OPENING.shots.flatMap((s) => s.words!.map((w) => w.text)));
  expect(run.seconds).toBeLessThanOrEqual(45);
  expect(Math.abs(run.seconds - long(OPENING) - long(WAKING))).toBeLessThan(0.5);
  expect(run.hurried, 'frames in which something was made').toBe(0);
  expect(run.hud).toBe(false);
  expect(run.beds).toEqual(expect.arrayContaining(['sea', 'rain', 'mast']));
  expect(run.most.calls).toBeLessThanOrEqual(budgets.drawCalls);
  expect(run.most.triangles).toBeLessThanOrEqual(budgets.triangles);
  expect(run.most.bytes).toBeLessThanOrEqual(budgets.textureBytes);
  // What is said has been heard as well: the boats, the beacon, the wood.
  expect(await page.evaluate(() => window.__game.sound.log)).toEqual(expect.arrayContaining(['scrape', 'ping', 'crack', 'splash', 'rustle']));

  // The world has not moved by a hair, nobody has been hurt, and no need has fallen.
  expect(hashState(JSON.parse(await state(page)) as GameState)).toBe(hashState(JSON.parse(before) as GameState));
  expect(await mode(page)).toBe('playing');
  // The controls answer in the very next frame.
  expect(await page.evaluate(() => window.__game.controls.enabled)).toBe(true);
  await expect(page.locator('.scene')).toBeHidden();
  await expect(page.locator('.hud')).toBeVisible();
  await page.evaluate(() => window.__frames(3, 33));
  await expect(page.locator('.banner')).toContainText('You are');
  // Then the name of the place, once.
  const names = await page.evaluate(() => {
    const seen: string[] = [];
    for (let i = 0; i < 400; i++) {
      window.__frames(1, 33);
      const { root } = window.__game.banner;
      if (!root.hidden && seen.at(-1) !== root.textContent) seen.push(root.textContent);
    }
    return seen;
  });
  expect(names).toHaveLength(2);
  expect(names[1]).toBe('Wreck Coast');
});

test('from the first moment on one tap skips all of it, and nobody waits for what they have not seen', async ({ page }) => {
  await open(page);
  await button(page, 'Play').tap();
  // Before there is any picture of it.
  await expect(button(page, 'Skip')).toBeVisible();
  const box = (await button(page, 'Skip').boundingBox())!;
  expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(48);
  expect(box.x).toBeGreaterThan(915 / 2);
  const before = await state(page);
  const left = await page.evaluate(() => (window.__game.engine.models as unknown as { todo: unknown[] }).todo.length);
  await button(page, 'Skip').tap();
  expect(await mode(page)).toBe('playing');
  expect(await page.evaluate(() => window.__game.controls.enabled)).toBe(true);
  expect(await page.evaluate(() => (window.__game.engine.models as unknown as { todo: unknown[] }).todo.length), 'models made for them').toBe(left);
  expect(await state(page)).toBe(before);
  // Who they are is said now, and the world moves on.
  await page.evaluate(() => window.__frames(5, 33));
  await expect(page.locator('.banner')).toContainText('You are');
  expect(await page.evaluate(() => window.__game.sim.state.tick)).toBeGreaterThan((JSON.parse(before) as GameState).tick);
});

test('it skips in every shot, and in the dark between them', async ({ page }) => {
  await open(page);
  for (const [shot, t] of [['landing', 3], ['beacon', 0], ['years', 7], ['flotilla', 4], ['wreck', 7.3], ['shore', 0], ['shore', 3]] as const) {
    await page.evaluate(() => (window.__game as unknown as { restart(): void }).restart());
    await until(page, shot, t);
    await button(page, 'Skip').tap();
    expect(await mode(page), shot).toBe('playing');
    await page.evaluate(() => window.__frames(2, 33));
    await expect(page.locator('.scene')).toBeHidden();
    // The camera is where play has it, at once.
    expect(await page.evaluate(() => window.__game.engine.camera.zoom)).toBe(1);
    expect(await page.evaluate(() => (window.__game.engine as unknown as { sun: { parent: object }; scene: object }).sun.parent === window.__game.engine.scene)).toBe(true);
  }
});

test('a tap beside the button does not skip, and shows where the button is', async ({ page }) => {
  await open(page);
  await button(page, 'Play').tap();
  await until(page, 'landing', 2);
  await page.touchscreen.tap(300, 150);
  await expect(page.locator('.skip.here')).toBeVisible();
  expect(await at(page)).toMatchObject({ shot: 'landing' });
  await frames(page, 40);
  await expect(page.locator('.skip.here')).toHaveCount(0);
  expect(await mode(page)).toBe('scene');
});

const hide = (page: Page, hidden: boolean) =>
  page.evaluate((h) => {
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => h });
    document.dispatchEvent(new Event('visibilitychange'));
  }, hidden);
/** Everything that takes the player away in the middle, and brings them back. */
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
for (const [what, [go, back]] of Object.entries(AWAY)) {
  test(`${what} in the middle of a scene loses nothing: it waits at that moment, and a tap goes on with it`, async ({ page }) => {
    await open(page);
    await button(page, 'Play').tap();
    for (const [shot, t] of [['flotilla', 4], ['shore', 3]] as const) {
      await until(page, shot, t);
      const was = await at(page);
      await go(page);
      await frames(page, 30);
      await back(page);
      await frames(page, 30);
      expect(await at(page)).toEqual(was);
      await expect(button(page, 'Skip')).toBeVisible();
      await button(page, 'Go on').tap();
      await expect(page.locator('.scene .on')).toBeHidden();
      await frames(page, 4);
      expect((await at(page))!.t).toBeCloseTo(was!.t + 0.2, 1);
    }
    await until(page, 'shore', 5);
    await frames(page, 12);
    expect(await mode(page)).toBe('playing');
  });
}

test('whoever closes the game in the middle goes on from there, and never sees the opening from the beginning again', async ({ page }) => {
  await open(page);
  await button(page, 'Play').tap();
  await until(page, 'years', 3);
  const was = await state(page);
  await page.reload();
  await expect(button(page, 'Continue')).toBeVisible();
  expect(await state(page)).toBe(was);
  await button(page, 'Continue').tap();
  await running(page);
  expect(await at(page)).toEqual({ scene: 'opening', shot: 'years', t: 0 });
  await until(page, 'shore', 2);
  await page.reload();
  await button(page, 'Continue').tap();
  await running(page);
  expect(await at(page)).toEqual({ scene: 'waking', shot: 'shore', t: 0 });
  await button(page, 'Skip').tap();
  await page.evaluate(() => window.__game.pause());
  await page.reload();
  // It is over, also if they have not moved yet.
  await button(page, 'Continue').tap();
  await becomes(page, () => mode(page), 'playing');
});

test('another game that is opened, on this phone or from a backup, does not go on with the scene of the last one', async ({ page }) => {
  await open(page);
  await button(page, 'Play').tap();
  await until(page, 'flotilla', 3);
  const other = { ...(JSON.parse(await state(page)) as GameState), seed: 77 };
  // Another window has the game now: the scene goes with it.
  await page.evaluate(() => window.__game.onTrouble('taken'));
  await expect(page.locator('.scene')).toBeHidden();
  await expect(page.getByRole('button', { name: 'Skip' })).toBeHidden();
  await page.evaluate((s) => window.__game.offer(s), other);
  await button(page, 'Continue').tap();
  await becomes(page, () => mode(page), 'playing');
});

test('a new version waits until the scene is over', async ({ page }) => {
  await open(page);
  await button(page, 'Play').tap();
  await until(page, 'landing', 3);
  await page.evaluate(() => window.__game.onNewVersion('new'));
  await frames(page, 30);
  expect(await at(page)).toMatchObject({ shot: 'landing' });
  await button(page, 'Skip').tap();
  await page.evaluate(() => window.__game.pause());
  await expect(button(page, 'Update now')).toBeVisible();
});

test('the opening can be seen again from the title, and leads back to it without a game', async ({ page }) => {
  await open(page);
  await expect(button(page, 'See the opening')).toHaveCount(0);
  await button(page, 'Play').tap();
  await frames(page, 2);
  await button(page, 'Skip').tap();
  await page.evaluate(() => (window.__game as unknown as { leave(): void; showTitle(): void }).leave());
  await page.evaluate(() => (window.__game as unknown as { showTitle(): void }).showTitle());
  const was = await state(page);
  await button(page, 'See the opening').tap();
  await until(page, 'beacon', 2);
  // A search for a saved game that ends meanwhile opens no page over it.
  await until(page, 'wreck', 7);
  await frames(page, 20);
  expect(await mode(page)).toBe('title');
  await expect(button(page, 'Play')).toBeVisible();
  expect(await page.evaluate(() => window.__game.begun)).toBe(false);
  expect(await state(page)).toBe(was);
  await button(page, 'See the opening').tap();
  await button(page, 'Skip').tap();
  await expect(button(page, 'Play')).toBeVisible();
});

test('the next survivor wakes up as the person that they are, and is told who and where they are once', async ({ page }) => {
  await open(page);
  await button(page, 'Play').tap();
  await button(page, 'Skip').tap();
  await page.evaluate(() => {
    const g = window.__game;
    const { state } = g.sim;
    Object.assign(state, { kept: [], animals: [], visits: null, tick: Math.round(3.8 * 480 * 30) });
    Object.assign(state.player, { hp: 0, defeated: true, captured: true, cause: 'thirst' });
    g.offer(state);
  });
  await button(page, 'Next survivor').tap();
  await until(page, 'shore', 1.5);
  const now = await page.evaluate(() => {
    const { player } = window.__game.sim.state;
    const { mesh, bones } = (window.__game.engine as unknown as { player: { figure: { mesh: { geometry: object }; bones: { rotation: { x: number } }[] } } }).player.figure;
    return { nth: player.nth, name: player.name, lies: bones[0]!.rotation.x, own: mesh.geometry !== undefined, defeated: player.defeated };
  });
  expect(now).toMatchObject({ nth: 2, defeated: false });
  expect(now.lies).toBeGreaterThan(1.3);
  const was = await state(page);
  await until(page, 'shore', 5.3);
  expect(await state(page)).toBe(was);
  await frames(page, 4);
  expect(await mode(page)).toBe('playing');
  await expect(page.locator('.night')).toHaveCSS('opacity', '0');
  const names = await page.evaluate(() => {
    const seen: string[] = [];
    for (let i = 0; i < 400; i++) {
      window.__frames(1, 33);
      const { root } = window.__game.banner;
      if (!root.hidden && seen.at(-1) !== root.textContent) seen.push(root.textContent);
    }
    return seen;
  });
  expect(names[0]).toBe(`Her beacon called${now.name}`);
  expect(names).toHaveLength(2);
});

for (const map of ['island', 'test'] as const) {
  test.describe(`waking up on the ${map} map`, () => {
    if (map === 'test') test.use({ storageState: stored({ map: 'test' }) });

    test('works wherever somebody lands, by day and at night and in any weather, and ends in the picture that play goes on with', async ({ page }) => {
      await open(page);
      await button(page, 'Play').tap();
      await button(page, 'Skip').tap();
      const { landings } = getArea(map);
      const skies = [['clear', 60], ['rain', TIME.duskStarts + 20], ['fog', TIME.nightStarts + 40], ['clear', TIME.day - 20]] as const;
      for (const [i, land] of landings.entries()) {
        for (const [weather, time] of map === 'island' && i > 1 ? skies.slice(0, 2) : skies) {
          const seen = await page.evaluate(([land, weather, tick, waking]) => {
            const g = window.__game;
            const { sim, engine } = g;
            const { player: p } = sim.state;
            sim.state.tick = tick;
            Object.assign(sim.state, { kept: [], animals: [], visits: null });
            Object.assign(p, { x: land.x, y: land.y, prevX: land.x, prevY: land.y, ashore: { x: land.x, y: land.y, tick } });
            g.setWeather(weather);
            engine.setSim(sim);
            const was = JSON.stringify(sim.state);
            g.tell([waking as Scene]);
            const E = engine as unknown as { stage: { spotOf(id: string, out: object): object | null; wash: { cells: { y: number }[]; mesh: { count: number } } }; player: { group: { rotation: { y: number }; position: { x: number; y: number; z: number } } } };
            let [seconds, wet] = [0, 0];
            while ((g.mode as string) === 'scene' && seconds < 20) {
              window.__frames(1, 50);
              if (g.scenes.at && g.scenes.at.t > 0) seconds += 0.05;
              if (g.scenes.at) wet = Math.max(wet, E.stage.wash?.mesh.count ?? 0);
            }
            const of = () => ({ camera: engine.camera.position.toArray(), zoom: engine.camera.zoom, turn: E.player.group.rotation.y });
            const last = of();
            const same = JSON.stringify(sim.state) === was;
            engine.render(1, 0, null);
            return { seconds, wet, last, first: of(), same, mode: g.mode, hour: engine.env.ambient };
          }, [land, weather, (time - TIME.start + TIME.day * 3) * 30, WAKING] as const);
          const where = `${land.region}, ${weather}, ${time} s`;
          expect(seen.seconds, where).toBeLessThanOrEqual(6);
          expect(seen.seconds, where).toBeGreaterThan(5);
          expect(seen.same, where).toBe(true);
          expect(seen.mode, where).toBe('playing');
          // There is a shore at each of them for the water to run back from.
          expect(seen.wet, where).toBeGreaterThan(60);
          expect(seen.last.zoom).toBe(1);
          seen.last.camera.forEach((v, k) => expect(Math.abs(v - seen.first.camera[k]!), where).toBeLessThan(0.05));
        }
      }
    });
  });
}

test('the last picture of waking up is the first of play', async ({ page }) => {
  await open(page, true);
  await button(page, 'Play').tap();
  await button(page, 'Skip').tap();
  await page.evaluate((s) => {
    Object.assign(window.__game.sim.state, { kept: [], animals: [], visits: null });
    window.__game.tell([s as Scene]);
  }, WAKING);
  await page.addStyleTag({ content: '.hud, .scene { visibility: hidden !important }' });
  await until(page, 'shore', long(WAKING) - 0.06);
  const last = await page.screenshot();
  await page.evaluate(() => {
    while ((window.__game.mode as string) === 'scene') window.__frames(1, 20);
    window.__frames(1, 1);
  });
  const { mean, changed } = await compare(page, last, await page.screenshot());
  console.log(`mean ${mean.toFixed(2)}, changed ${(changed * 100).toFixed(2)}%`);
  expect(changed).toBeLessThan(0.02);
});

test('with less flashing and shaking no day goes by, nothing jumps out of the dark, the beacon is steady and the picture is not struck', async ({ page }) => {
  await open(page);
  const watch = (less: boolean) => page.evaluate((less) => {
    window.__settings.set({ lessFlash: less, lessShake: less });
    const g = window.__game;
    (g as unknown as { restart(): void }).restart();
    const out = { light: 0, dark: 0, beacon: 0, jolt: 0 };
    let was: { shot: string; sun: number; dark: number; glow: number } | null = null;
    const e = g.engine as unknown as { env: { ambient: number }; bump: { x: number; y: number }; stage: { cast: { lamps: { def: { id: string }; glow: { material: { color: { r: number } } } }[] } | null } };
    for (let i = 0; i < 2000 && g.scenes.at?.scene !== 'waking' && (g.mode as string) === 'scene'; i++) {
      window.__frames(1, 50);
      const { at, dark } = g.scenes;
      if (!at || at.t === 0) continue;
      const lamp = e.stage.cast?.lamps.find((l) => l.def.id === 'beacon');
      const now = { shot: at.shot, sun: e.env.ambient, dark, glow: lamp?.glow.material.color.r ?? 0 };
      if (was?.shot === at.shot) {
        if (at.shot === 'years') out.light = Math.max(out.light, Math.abs(now.sun - was.sun));
        out.dark = Math.max(out.dark, was.dark - dark);
        out.beacon = Math.max(out.beacon, Math.abs(now.glow - was.glow));
      }
      out.jolt = Math.max(out.jolt, Math.hypot(e.bump.x, e.bump.y));
      was = now;
    }
    return out;
  }, less);
  const [quiet, usual] = [await watch(true), await watch(false)];
  // In a step of a twentieth of a second.
  expect(quiet.light).toBeLessThan(0.001);
  expect(quiet.dark).toBeLessThan(0.03);
  expect(quiet.beacon).toBeLessThan(0.001);
  expect(quiet.jolt).toBe(0);
  // The same looked for without the settings is there.
  expect(usual.light).toBeGreaterThan(0.005);
  expect(usual.dark).toBeGreaterThan(0.04);
  expect(usual.beacon).toBeGreaterThan(0.05);
  expect(usual.jolt).toBeGreaterThan(0.1);
});

test('the memory that the stages take on the graphics chip is given back', async ({ page }) => {
  await open(page);
  const count = () => page.evaluate(() => {
    window.__game.engine.render(1, 0.01, null);
    return { ...window.__game.engine.renderer.info.memory };
  });
  await button(page, 'Play').tap();
  await button(page, 'Skip').tap();
  await frames(page, 3);
  const before = await count();
  const through = async () => {
    await page.evaluate((s) => window.__game.tell([s as Scene]), OPENING);
    await until(page, 'wreck', 7);
    await frames(page, 20);
  };
  await through();
  const once = await count();
  await through();
  expect(await count()).toEqual(once);
  // The figures, boats and tents, but none of the ground.
  expect(once.geometries - before.geometries).toBeLessThan(70);
  expect(new Set(OPENING.shots.map((s) => s.set)).size).toBe(4);
});
