import { readFileSync } from 'node:fs';
import { expect as strict, test, type Page } from '@playwright/test';
import { TAKEN } from '../../src/data/captureScene.ts';
import { CAPTURE } from '../../src/data/caves.ts';
import { SETS } from '../../src/data/scenes.ts';
import { FIRST_LOOK, type Look } from '../../src/data/survivors.ts';
import { whoGeometry } from '../../src/render/scenes/models.ts';
import { hashState } from '../../src/sim/save.ts';
import type { Cause, GameState } from '../../src/sim/types.ts';
import { TO_GET_OUT } from '../../src/ui/captured.ts';
import { EASY, stored } from '../helpers/address.ts';
import { at, AWAY, button, frames, long, mode, open, running, state, until, type SceneWindow } from '../helpers/scenes.ts';

/** From the first fall to the cell, as a player comes to it. capture.spec.ts goes past the scene, and is about everything else. */

type Told = Omit<SceneWindow['__game'], 'engine'> & {
  restart(): void;
  engine: { models: { todo: object[] }; bump: { x: number; y: number }; stage: { cast: { people: Map<string, { figure: { mesh: { geometry: { attributes: { color: { array: ArrayLike<number> } } } } } }> } | null } };
};
declare const window: SceneWindow & { __asked: number };

const expect = strict.configure({ timeout: 20_000 });
test.use({ storageState: stored(EASY) });
test.describe.configure({ timeout: 240_000 });

const budgets = JSON.parse(readFileSync('docs/budgets.json', 'utf8')) as Record<'drawCalls' | 'triangles' | 'textureBytes', number>;
const takenPage = (page: Page) => page.getByRole('heading', { name: 'Taken alive' });
const hash = async (page: Page) => hashState(JSON.parse(await state(page)) as GameState);
const night = (page: Page) => page.locator('.night').evaluate((e) => Number(getComputedStyle(e).opacity));

/** In play, on the island. */
async function begin(page: Page): Promise<void> {
  await open(page);
  await button(page, 'Play').tap();
  await button(page, 'Skip').tap();
  await frames(page, 2);
}

/** Lets the player fall, wherever they are, and goes on until the moment in which the scene has begun. */
const fall = (page: Page, cause: Cause = 'thirst') =>
  page.evaluate((cause) => {
    const g = window.__game;
    const { state } = g.sim;
    Object.assign(state, { kept: [], animals: [], visits: null });
    state.player.hp = 0.001;
    state.player.needs.thirst = 0;
    for (let i = 0; i < 200 && !state.player.defeated; i++) window.__frames(1, 50);
    state.player.cause = cause;
    let fallen = 0;
    for (; fallen < 200 && (g.mode as string) === 'playing'; fallen++) window.__frames(1, 50);
    return fallen / 20;
  }, cause);

/** The page that says how to get out, and from there on the feet. */
async function gotUp(page: Page): Promise<void> {
  await expect(takenPage(page)).toBeVisible();
  for (const line of TO_GET_OUT) await expect(page.getByText(line)).toBeVisible();
  // The page covers everything, and whatever is behind it is dark from its first frame on.
  await frames(page, 1);
  expect(await night(page)).toBe(1);
  await button(page, 'Get up').tap();
  await frames(page, 40);
  expect(await page.evaluate(() => {
    const { sim, controls } = window.__game;
    return { mode: window.__game.mode, area: sim.state.player.area, controls: controls.enabled };
  })).toEqual({ mode: 'playing', area: 'tidewell', controls: true });
  await expect(page.locator('.scene')).toBeHidden();
  expect(await night(page)).toBe(0);
}

test('the first fall leads through the scene to the page and into the cell, in twelve seconds, with nothing changed in the game', async ({ page }) => {
  await begin(page);
  await page.evaluate(() => {
    window.__asked = 0;
    Element.prototype.requestFullscreen = () => (window.__asked++, Promise.resolve());
  });
  const start = JSON.parse(await state(page)) as GameState;
  // A player has had the time by then that all of it takes. Here there were only some frames.
  await page.evaluate(() => {
    const { models } = window.__game.engine;
    while (!models.done) models.step();
  });
  const fell = await fall(page);
  expect(await at(page)).toMatchObject({ scene: 'taken', shot: 'dragged' });
  const before = await state(page);
  const { player } = JSON.parse(before) as GameState;
  expect(player).toMatchObject({ area: 'tidewell', captured: true, waking: 'thirst' });
  const run = await page.evaluate(() => {
    const g = window.__game as unknown as Told;
    const out = { shots: [] as string[], words: 0, calls: 0, triangles: 0, bytes: 0, seconds: 0, hud: false, night: 0, made: 0, beds: [] as string[] };
    let left = g.engine.models.todo.length;
    for (let i = 0; i < 1000 && (g.mode as string) === 'scene'; i++) {
      window.__gl.calls = window.__gl.triangles = 0;
      window.__frames(1, 50);
      const { at } = g.scenes;
      if (!at) break;
      out.seconds += 0.05;
      if (at.t > 0 && out.shots.at(-1) !== at.shot) out.shots.push(at.shot);
      if (document.querySelector('.telling')!.textContent) out.words++;
      if (!g.hud.root.hidden) out.hud = true;
      if (i > 0) out.night = Math.max(out.night, Number(document.querySelector<HTMLElement>('.night')!.style.opacity));
      if (g.engine.models.todo.length !== left) out.made++;
      left = g.engine.models.todo.length;
      for (const [b, { gain }] of Object.entries(g.scenes.levels)) if (gain && !out.beds.includes(b)) out.beds.push(b);
      out.calls = Math.max(out.calls, window.__gl.calls);
      out.triangles = Math.max(out.triangles, window.__gl.triangles);
      out.bytes = Math.max(out.bytes, window.__gl.bytes());
    }
    return out;
  });
  console.log(`${fell.toFixed(1)} + ${run.seconds.toFixed(1)} s, at most ${run.calls} draw calls, ${Math.round(run.triangles)} triangles, ${(run.bytes / 1048576).toFixed(1)} MB of textures`);
  expect(run.shots).toEqual(TAKEN.shots.map((s) => s.name));
  expect(fell + run.seconds).toBeLessThanOrEqual(CAPTURE.fall + long(TAKEN) + 0.2);
  expect(fell + run.seconds).toBeLessThanOrEqual(12);
  expect(run.words).toBe(0);
  expect(run.hud).toBe(false);
  // The dark of the fall does not lie over it.
  expect(run.night).toBe(0);
  expect(run.made, 'frames in which something was made').toBe(0);
  expect(run.beds).toEqual(expect.arrayContaining(['rain', 'sea', 'cave', 'drip']));
  expect(run.calls).toBeLessThanOrEqual(budgets.drawCalls);
  expect(run.triangles).toBeLessThanOrEqual(budgets.triangles);
  expect(run.bytes).toBeLessThanOrEqual(budgets.textureBytes);
  expect(await page.evaluate(() => window.__game.sound.log)).toEqual(expect.arrayContaining(['scrape', 'thud', 'creak', 'knock']));
  // Nothing in it was touched by a thumb, and a browser would refuse.
  expect(await page.evaluate(() => window.__asked)).toBe(0);
  expect(await state(page)).toBe(before);
  const told = await hash(page);
  await expect(page.getByText('You collapsed from thirst')).toBeVisible();
  await gotUp(page);

  // The same game without any scene comes to the very same cell.
  await page.evaluate((s) => {
    localStorage.setItem('scenes', 'off');
    window.__game.offer(s);
  }, start);
  await button(page, 'Continue').tap();
  await fall(page);
  await expect(takenPage(page)).toBeVisible();
  expect(await at(page)).toBeNull();
  expect(await hash(page)).toBe(told);
});

test('one tap skips it in both shots and in the dark between them, and never the page', async ({ page }) => {
  await begin(page);
  for (const [i, [shot, t]] of ([['dragged', 0], ['dragged', 2.5], ['dragged', 4.3], ['thrown', 0], ['thrown', 3], ['thrown', 5.8]] as const).entries()) {
    if (i) {
      await page.evaluate(() => (window.__game as unknown as Told).restart());
      await button(page, 'Skip').tap();
    }
    await fall(page);
    if (t) await until(page, shot, t);
    const box = (await button(page, 'Skip').boundingBox())!;
    expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(48);
    expect(box.x).toBeGreaterThan(915 / 2);
    await button(page, 'Skip').tap();
    expect(await mode(page), shot).toBe('paused');
    await frames(page, 2);
    expect(await page.evaluate(() => window.__game.engine.camera.zoom)).toBe(1);
    await gotUp(page);
  }
});

test('it fits every way to fall, on the island and in every kind of place', async ({ page }) => {
  await begin(page);
  const start = JSON.parse(await state(page)) as GameState;
  const said: Record<Cause, string> = { kept: 'They did not kill you', boar: 'The boar left you', thirst: 'from thirst', hunger: 'from hunger', warmth: 'from the cold', spores: 'The spores took' };
  const places = ['island', 'island', 'tidewell', 'island', 'rootcellar', 'choir'] as const;
  const caves = await page.evaluate(() => window.__game.sim.state.player.area);
  expect(caves).toBe('island');
  for (const [i, cause] of (Object.keys(said) as Cause[]).entries()) {
    const area = places[i]!;
    await page.evaluate(([s, area]) => {
      const { player: p } = s;
      if (area !== 'island') Object.assign(p, { area, x: 0, y: 0 });
      window.__game.offer(s);
      if (area !== 'island') {
        const { sim } = window.__game;
        const { x, y } = sim.area.spawn;
        Object.assign(sim.state.player, { x, y, prevX: x, prevY: y });
      }
    }, [structuredClone(start), area] as const);
    await button(page, 'Continue').tap();
    await frames(page, 2);
    await fall(page, cause);
    const before = await state(page);
    await until(page, 'thrown', 5);
    await frames(page, 30);
    expect(await state(page), `${cause}, ${area}`).toBe(before);
    await expect(page.getByText(said[cause])).toBeVisible();
    await gotUp(page);
  }
});

for (const [what, [go, back]] of Object.entries(AWAY)) {
  test(`${what} in the middle of it loses nothing: it waits at that moment, and a tap goes on with it`, async ({ page }) => {
    await begin(page);
    await fall(page);
    for (const [shot, t] of [['dragged', 2], ['thrown', 2.1]] as const) {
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
    await until(page, 'thrown', 5);
    await frames(page, 30);
    await gotUp(page);
  });
}

test('whoever closes the game at any moment of it is in the cell when they come back, and reads the page', async ({ page }) => {
  await begin(page);
  await fall(page);
  for (const [i, [shot, t]] of ([['dragged', 0], ['dragged', 2], ['thrown', 3]] as const).entries()) {
    if (i) {
      await page.evaluate(() => (window.__game as unknown as Told).restart());
      await button(page, 'Skip').tap();
      await fall(page);
    }
    if (t) await until(page, shot, t);
    const was = await state(page);
    // The phone may end it without a word, so nothing that is done on leaving counts. It was all kept before the first picture.
    await page.evaluate(async () => {
      const { saves } = window.__game as unknown as { saves: { save(): void; slowly: Promise<unknown> } };
      saves.save = () => {};
      await saves.slowly;
    });
    await page.reload();
    await expect(page.getByText('You are in a cave')).toBeVisible();
    expect(await state(page)).toBe(was);
    await button(page, 'Continue').tap();
    await frames(page, 5);
    // The page is what they have to know. The way there they have seen, or did not wait for.
    expect(await at(page)).toBeNull();
    await expect(page.getByText('You collapsed from thirst')).toBeVisible();
    await gotUp(page);
  }
});

test('a new version, and a game that has gone to another window, do not get stuck in it', async ({ page }) => {
  await begin(page);
  await fall(page);
  await until(page, 'dragged', 2);
  await page.evaluate(() => window.__game.onNewVersion('new'));
  await frames(page, 20);
  expect(await at(page)).toMatchObject({ shot: 'dragged' });
  await expect(button(page, 'Update now')).toBeHidden();
  await page.evaluate(() => window.__game.onTrouble('taken'));
  await expect(page.locator('.scene')).toBeHidden();
  await expect(button(page, 'Skip')).toBeHidden();
});

test('every survivor is dragged there as the person that they are', async ({ page }) => {
  await begin(page);
  const colours = (look: Look) => Array.from(whoGeometry(look, true).attributes.color!.array);
  const inIt = () => page.evaluate(() => {
    const { cast } = (window.__game as unknown as Told).engine.stage;
    return Array.from(cast!.people.get('survivor')!.figure.mesh.geometry.attributes.color.array);
  });
  await fall(page);
  await until(page, 'dragged', 2);
  expect(await inIt()).toEqual(colours(FIRST_LOOK));
  await button(page, 'Skip').tap();
  // The next one, in the same game and without opening it again.
  await page.evaluate(() => {
    const g = window.__game;
    Object.assign(g.sim.state.player, { hp: 0, defeated: true, captured: true, waking: null, cause: 'thirst' });
    g.offer(g.sim.state);
  });
  await button(page, 'Next survivor').tap();
  await running(page);
  await button(page, 'Skip').tap();
  await frames(page, 2);
  const look = await page.evaluate(() => window.__game.sim.state.player.look);
  expect(look).not.toEqual(FIRST_LOOK);
  await fall(page);
  for (const shot of ['dragged', 'thrown']) {
    await until(page, shot, 2);
    expect(await inIt(), shot).toEqual(colours(look));
  }
  expect(colours(look)).not.toEqual(colours(FIRST_LOOK));
});

test('with less flashing and shaking nothing jumps out of the dark and the picture is not struck, but all of it can be seen', async ({ page }) => {
  await begin(page);
  const watch = async (less: boolean) => {
    await page.evaluate((less) => {
      window.__settings.set({ lessFlash: less, lessShake: less });
      (window.__game as unknown as Told).restart();
    }, less);
    await button(page, 'Skip').tap();
    await fall(page);
    const out = await page.evaluate(() => {
      const g = window.__game as unknown as Told;
      const out = { step: 0, jolt: 0, clear: { dragged: 1, thrown: 1 } as Record<string, number> };
      let was = 1;
      for (let i = 0; i < 1000 && (g.mode as string) === 'scene'; i++) {
        window.__frames(1, 50);
        const { at, dark } = g.scenes;
        if (!at) break;
        out.step = Math.max(out.step, was - dark);
        out.clear[at.shot] = Math.min(out.clear[at.shot]!, dark);
        out.jolt = Math.max(out.jolt, Math.hypot(g.engine.bump.x, g.engine.bump.y));
        was = dark;
      }
      return out;
    });
    await gotUp(page);
    return out;
  };
  const [quiet, usual] = [await watch(true), await watch(false)];
  expect(quiet.step).toBeLessThan(0.03);
  expect(quiet.jolt).toBe(0);
  for (const shot of ['dragged', 'thrown']) expect(quiet.clear[shot], shot).toBeLessThan(0.2);
  expect(usual.step).toBeGreaterThan(0.04);
  expect(usual.jolt).toBeGreaterThan(0.05);
});

test('the button is under the other thumb for the left-handed', async ({ page }) => {
  await begin(page);
  await page.evaluate(() => window.__settings.set({ left: true, buttons: 'large' }));
  await fall(page);
  await until(page, 'thrown', 2);
  const box = (await button(page, 'Skip').boundingBox())!;
  expect(box.x + box.width).toBeLessThan(915 / 2);
  expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(48);
  await button(page, 'Skip').tap();
  await gotUp(page);
});

test('the memory that it takes on the graphics chip is given back', async ({ page }) => {
  await begin(page);
  const through = async () => {
    await page.evaluate((s) => (window.__game as unknown as { stage(s: object[], leads: boolean, from: number, done: () => void): void }).stage([s], false, 0, () => window.__game.pause()), TAKEN);
    await until(page, 'thrown', 5);
    await frames(page, 30);
    return page.evaluate(() => {
      window.__game.engine.render(1, 0.01, null);
      return { ...window.__game.engine.renderer.info.memory };
    });
  };
  const once = await through();
  expect(await through()).toEqual(once);
  expect(new Set(TAKEN.shots.map((s) => s.set)).size).toBeLessThan(Object.keys(SETS).length);
});
