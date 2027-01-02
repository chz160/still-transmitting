import { readFileSync } from 'node:fs';
import { expect as strict, test, type Page } from '@playwright/test';
import { BEACON } from '../../src/data/beacon.ts';
import type { CaveId } from '../../src/data/places.ts';
import { AT_BEACON, IN_CAVES } from '../../src/data/placeScenes.ts';
import { TICK_RATE } from '../../src/data/tuning.ts';
import { newGame } from '../../src/sim/newGame.ts';
import { hashState } from '../../src/sim/save.ts';
import { Sim } from '../../src/sim/sim.ts';
import { spawnAnimal } from '../../src/sim/systems/animals.ts';
import { spawnKept } from '../../src/sim/systems/kept.ts';
import type { GameState } from '../../src/sim/types.ts';
import { sceneAtBeacon } from '../../src/ui/placeScenes.ts';
import { EASY, stored } from '../helpers/address.ts';
import { compare } from '../helpers/page.ts';
import { atMouth, nearMast, NIGHT } from '../helpers/places.ts';
import { at, AWAY, button, frames, long, mode, open, state, until, type SceneWindow } from '../helpers/scenes.ts';
import { CAVE_IDS } from '../helpers/underground.ts';

/** The first time in each cave and at the beacon, as it comes in play. When it may come is in tests/unit/place-scenes.test.ts. */

declare const window: SceneWindow & { __game: { show(sim: object): void } };
const expect = strict.configure({ timeout: 20_000 });
// The scenes, but none of the cards that explain the game.
test.use({ storageState: stored({ ...EASY, tips: 'off' }) });
test.describe.configure({ timeout: 280_000 });

const budgets = JSON.parse(readFileSync('docs/budgets.json', 'utf8')) as Record<'drawCalls' | 'triangles' | 'textureBytes', number>;

async function load(page: Page, game: GameState): Promise<void> {
  await page.evaluate((game) => {
    window.__gl.skip = true;
    const g = window.__game;
    const S = g.sim.constructor as new (state: object) => Sim;
    g.show(new S(game));
    g.play();
    // Whoever has got here has played for so long that everything is made.
    const models = g.engine.models as unknown as { todo: unknown[]; step(): void };
    for (let i = 0; i < 3; i++) {
      while (models.todo.length) models.step();
      window.__frames(1, 0);
    }
  }, game);
}
/**
 * Nothing is drawn, which would take most of the time on a machine without a graphics chip: up to five minutes for one of these tests (#217). Every call is counted all the same. A test that looks at a picture has the
 * last moments before it drawn (`picture`). Once for each page: a second one on top of it would never draw. The next game goes into the same page with `load`.
 */
async function start(page: Page, game: GameState): Promise<void> {
  await open(page);
  await load(page, game);
}
/** Goes on to a moment of a scene, with its last pictures drawn, and takes one. */
async function picture(page: Page, shot: string, t: number): Promise<Buffer> {
  await until(page, shot, t - 0.2);
  await page.evaluate(() => void (window.__gl.skip = false));
  await until(page, shot, t);
  return page.screenshot();
}

/** Holds the large button until the player is in the cave and what is there has been made. Returns the scene that came with the first picture. */
async function goIn(page: Page): Promise<{ scene: string | null; dark: number; bare: number }> {
  const box = (await page.locator('[data-b="action"]').boundingBox())!;
  const cdp = await page.context().newCDPSession(page);
  const finger = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  const inside = () => page.evaluate(() => window.__game.sim.state.player.area !== 'island');
  for (let i = 0; i < 6 && !(await inside()); i++) {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [finger] });
    await page.evaluate(() => { for (let n = 0; n < 240 && window.__game.sim.state.player.area === 'island'; n++) window.__frames(1); });
    if (await inside()) break;
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await frames(page, 3);
  }
  expect(await inside()).toBe(true);
  const came = await page.evaluate(() => {
    const g = window.__game;
    let bare = 0;
    for (let i = 0; i < 200 && !g.scenes.at; i++) {
      window.__frames(1, 16);
      // A picture of the cave that is not of the scene, and not in the dark.
      if (g.engine.stocked && !g.scenes.at) bare = Math.max(bare, 1 - Number(document.querySelector<HTMLElement>('.night')!.style.opacity));
      if (g.engine.stocked && i > 60) break;
    }
    return { scene: g.scenes.at?.scene ?? null, dark: g.scenes.dark, bare };
  });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  return came;
}
/** Walks north until the scene is there, or for so many seconds. */
const walkUp = (page: Page, seconds = 12) => page.evaluate((seconds) => {
  const g = window.__game;
  const { sim } = g;
  const { x } = sim.state.player;
  for (let i = 0; i < seconds * 20 && !g.scenes.at; i++) {
    const p = sim.state.player;
    if (!sim.state.known.found.includes('mast')) Object.assign(p, { x, y: p.y - 0.15, prevX: x, prevY: p.y });
    window.__frames(1, 50);
  }
  return g.scenes.at?.scene ?? null;
}, seconds);

/** Goes through a scene picture by picture and looks at each. */
const watch = (page: Page) => page.evaluate(() => {
  const g = window.__game;
  const { engine } = g;
  const models = engine.models as unknown as { todo: unknown[] };
  const out = { shots: [] as string[], words: [] as string[], calls: 0, triangles: 0, bytes: 0, seconds: 0, hud: false, made: 0, high: 0, beds: [] as string[], pings: 0 };
  const left = models.todo.length;
  const from = engine.camera.position.y;
  g.sound.log.length = 0;
  while ((g.mode as string) === 'scene' && out.seconds < 20) {
    window.__gl.calls = window.__gl.triangles = 0;
    window.__frames(1, 50);
    const { at } = g.scenes;
    if (!at) break;
    out.seconds += 0.05;
    if (out.shots.at(-1) !== at.shot) out.shots.push(at.shot);
    const line = document.querySelector('.telling')!.textContent;
    if (line) out.words.push(line);
    if (!g.hud.root.hidden) out.hud = true;
    if (models.todo.length !== left) out.made++;
    for (const [b, { gain }] of Object.entries(g.scenes.levels)) if (gain && !out.beds.includes(b)) out.beds.push(b);
    out.high = Math.max(out.high, engine.camera.position.y - from);
    out.calls = Math.max(out.calls, window.__gl.calls);
    out.triangles = Math.max(out.triangles, window.__gl.triangles);
    out.bytes = Math.max(out.bytes, window.__gl.bytes());
  }
  out.pings = g.sound.log.filter((s) => s === 'ping').length;
  return out;
});
type Seen = Awaited<ReturnType<typeof watch>>;
function fits(name: string, o: Seen): void {
  console.log(`${name}: ${o.seconds.toFixed(1)} s, at most ${o.calls} draw calls, ${Math.round(o.triangles)} triangles, ${(o.bytes / 1048576).toFixed(1)} MB of textures`);
  expect(o.calls).toBeGreaterThan(0);
  expect(o.calls).toBeLessThanOrEqual(budgets.drawCalls);
  expect(o.triangles).toBeLessThanOrEqual(budgets.triangles);
  expect(o.bytes).toBeLessThanOrEqual(budgets.textureBytes);
  expect(o.made, 'pictures in which something was made').toBe(0);
  expect(o.words).toEqual([]);
  expect(o.hud).toBe(false);
}
const same = async (page: Page, before: string) => {
  expect(hashState(JSON.parse(await state(page)) as GameState)).toBe(hashState(JSON.parse(before) as GameState));
  expect(await mode(page)).toBe('playing');
  expect(await page.evaluate(() => window.__game.controls.enabled)).toBe(true);
  await expect(page.locator('.scene')).toBeHidden();
  await expect(page.locator('.hud')).toBeVisible();
};

for (const id of CAVE_IDS) {
  test(`the first way into the ${id} shows its scene out of the dark, gives back the same game, and shows it only once`, async ({ page }) => {
    await start(page, atMouth(id));
    const came = await goIn(page);
    expect(came.scene).toBe(`cave ${id}`);
    expect(came.dark).toBeGreaterThan(0.9);
    expect(came.bare, 'light in a picture before it').toBeLessThan(0.1);
    const before = await state(page);
    const seen = await watch(page);
    fits(id, seen);
    expect(seen.shots).toEqual(IN_CAVES[id].shots.map((s) => s.name));
    expect(Math.abs(seen.seconds - long(IN_CAVES[id]))).toBeLessThan(0.2);
    await same(page, before);
    // The same game once more in front of the mouth, as after a visit, and as the next survivor finds it.
    const { caves } = JSON.parse(before) as GameState;
    await load(page, { ...atMouth(id), caves });
    expect((await goIn(page)).scene).toBeNull();
    expect(await mode(page)).toBe('playing');
  });
}

test('coming to the beacon shows the way up along the mast, in the beat of its lamps, and gives back the same game, once', async ({ page }) => {
  await start(page, nearMast());
  expect(await walkUp(page)).toBe('beacon');
  expect(await page.evaluate(() => window.__game.sim.state.known.found)).toContain('mast');
  const before = await state(page);
  const seen = await watch(page);
  fits('beacon', seen);
  expect(seen.shots).toEqual(AT_BEACON.shots.map((s) => s.name));
  expect(long(AT_BEACON) % BEACON.every).toBeCloseTo(0);
  expect(seen.high, 'metres that the camera rises').toBeGreaterThan(7);
  // One for each time that the lamps light up, and no other.
  expect(seen.pings).toBe(long(AT_BEACON) / BEACON.every);
  expect(seen.beds).toEqual(expect.arrayContaining(['mast', 'breeze']));
  await same(page, before);
  expect(await walkUp(page, 20)).toBeNull();
  await page.reload();
  await button(page, 'Continue').tap();
  await expect.poll(async () => (await frames(page, 1), mode(page))).toBe('playing');
  expect(await walkUp(page, 20)).toBeNull();
});

/** What is private in the renderer, and what of it is in the picture. */
interface Drawn { kept: Map<number, unknown>; animals: Map<number, unknown>; fittings: { clues: { visible: boolean }[] }; landmarks: { haloMat: { color: { r: number } } } }

test('every flash of the beacon that is seen is heard, and the reverse, wherever in its beat the scene begins and goes back into play', async ({ page }) => {
  await start(page, nearMast());
  for (const beat of [0, 0.3, 0.81, 1.5, 2.8]) {
    const game = nearMast((s) => {
      // The tick is that of the moment in which it comes, so the walk there is left out.
      s.state.tick = Math.ceil(s.state.tick / (BEACON.every * TICK_RATE)) * BEACON.every * TICK_RATE + Math.round(beat * TICK_RATE);
    }, { off: 4, seed: 90 });
    await load(page, game);
    const { lit, pings, shots } = await page.evaluate(({ scene, begun }) => {
      const g = window.__game;
      const { haloMat } = (g.engine as unknown as Drawn).landmarks;
      const on = () => haloMat.color.r > 0;
      const out = { lit: [] as number[], pings: [] as number[], shots: 0 };
      (g as unknown as { interlude(s: object): void }).interlude(scene);
      let was = on();
      g.sound.log.length = 0;
      let t = 0;
      // Steps that fall on no border, as on a phone that is not fast, and a second of play after it.
      for (let after = 0; after < 1.2; ) {
        const ms = 23 + ((t * 1000) % 37);
        window.__frames(1, ms);
        t += ms / 1000;
        if ((g.mode as string) !== 'scene') after += ms / 1000;
        else out.shots++;
        const now = on();
        // One that begins with the very tick in which the scene comes has had its ping in play.
        if (now && !was && !(begun && t < 0.15)) out.lit.push(t);
        for (const s of g.sound.log.splice(0)) if (s === 'ping') out.pings.push(t);
        was = now;
      }
      return out;
    }, { scene: sceneAtBeacon(new Sim(game)), begun: beat === 0 });
    console.log(`beat ${beat}: lit ${lit.map((t) => t.toFixed(2)).join(' ')}, heard ${pings.map((t) => t.toFixed(2)).join(' ')}`);
    expect(shots).toBeGreaterThan(100);
    expect(lit.length).toBeGreaterThanOrEqual(2);
    expect(pings.length, `beat ${beat}`).toBe(lit.length);
    for (const [i, at] of lit.entries()) expect(Math.abs(pings[i]! - at), `beat ${beat}, flash ${i}`).toBeLessThan(0.15);
  }
});

test('neither the Kept nor an animal nor anything to read is in the picture of a place, and all of it is there when the camera comes back to the player', async ({ page }) => {
  const one = newGame({ seed: 5, area: 'island' });
  const { x, y } = one.state.player;
  const [kept, animal] = [spawnKept(one, 'watcher', x, y), spawnAnimal(one, 'hare', x, y)];
  await open(page);
  for (const [game, come] of [[atMouth('choir'), goIn], [nearMast(), walkUp]] as const) {
    await load(page, game);
    expect(await come(page as never)).toBeTruthy();
    const seen = await page.evaluate(([kept, animal]) => {
      const g = window.__game;
      const { player: p, kept: all, animals } = g.sim.state;
      // They come right beside the player once it has begun, because with them there it would not.
      const here = { area: p.area, x: p.x + 1, y: p.y, prevX: p.x + 1, prevY: p.y };
      all.push({ ...kept!, ...here, id: 9001 } as never);
      animals.push({ ...animal!, ...here, id: 9002 } as never);
      const engine = g.engine as unknown as Drawn;
      const look = () => ({ kept: engine.kept.size, animals: engine.animals.size, notes: engine.fittings.clues.filter((c) => c.visible).length });
      const most: Record<string, ReturnType<typeof look>> = {};
      while ((g.mode as string) === 'scene') {
        window.__frames(1, 50);
        const { at } = g.scenes;
        if (!at) break;
        const now = look();
        const was = (most[at.shot] ??= now);
        for (const k of ['kept', 'animals', 'notes'] as const) was[k] = Math.max(was[k], now[k]);
      }
      window.__frames(1, 1);
      return { most, play: look(), notes: engine.fittings.clues.length };
    }, [kept, animal] as unknown as [object, object]);
    console.log(JSON.stringify(seen));
    // The second shot is the player where they stand, as in play.
    const all = { kept: 1, animals: 1, notes: seen.notes };
    expect(seen.most).toEqual({ [come === goIn ? 'dark' : 'rises']: { kept: 0, animals: 0, notes: 0 }, back: all });
    expect(seen.play).toEqual(all);
    if (come === goIn) expect(seen.notes).toBeGreaterThan(0);
  }
});

test('in a game in which somebody had been there before there were scenes, none comes', async ({ page }) => {
  await start(page, nearMast((s) => s.state.known.found.push('mast'), { off: 4 }));
  expect(await walkUp(page, 15)).toBeNull();
});

test('a silenced beacon stands dark and still in it', async ({ page }) => {
  await start(page, nearMast((s) => (s.state.finale.end = { choice: 'silence', tick: 0, by: { nth: 1, name: 'Mara Quill' }, at: 'back', told: 1 })));
  expect(await walkUp(page)).toBe('beacon');
  const seen = await watch(page);
  expect(seen.pings).toBe(0);
  expect(seen.beds).not.toContain('mast');
});

/** Another game each time, because each has every scene once. */
const PLACES_OF: Record<string, { game: (seed: number) => GameState; come: (page: Page) => Promise<unknown>; moments: readonly (readonly [string, number])[] }> = {
  'a cave': { game: (seed) => ({ ...atMouth('sump'), seed }), come: async (page) => (await goIn(page)).scene, moments: [['dark', 0], ['dark', 2], ['back', 0.3]] },
  'the beacon': { game: (seed) => ({ ...nearMast(), seed }), come: walkUp, moments: [['rises', 0], ['rises', 3], ['back', 0.3]] },
};
for (const [place, { game, come, moments }] of Object.entries(PLACES_OF)) {
  for (const left of [false, true]) {
    test(`one tap skips that of ${place} in every shot, with the ${left ? 'left' : 'right'} thumb`, async ({ page }) => {
      await start(page, game(50));
      await page.evaluate((left) => window.__settings.set({ left }), left);
      for (const [n, [shot, t]] of moments.entries()) {
        await load(page, game(50 + n));
        expect(await come(page), shot).not.toBeNull();
        const was = await state(page);
        await until(page, shot, t);
        const box = (await button(page, 'Skip').boundingBox())!;
        expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(48);
        expect(box.x > 915 / 2).toBe(!left);
        await button(page, 'Skip').tap();
        expect(await state(page)).toBe(was);
        await same(page, was);
        await frames(page, 2, 33);
        expect(await page.evaluate(() => window.__game.engine.camera.zoom)).toBe(1);
        // In a cave they are not in the picture of the scene.
        expect(await page.evaluate(() => (window.__game.engine as unknown as { player: { group: { visible: boolean } } }).player.group.visible)).toBe(true);
      }
    });
  }

  test(`whatever takes the player away in the middle of that of ${place}, it waits there and goes on into play`, async ({ page }) => {
    await start(page, game(60));
    for (const [n, [what, [go, back]]] of Object.entries(AWAY).entries()) {
      await load(page, game(60 + n));
      expect(await come(page), what).not.toBeNull();
      const world = await state(page);
      await until(page, ...moments[1]!);
      const was = await at(page);
      await go(page);
      await frames(page, 20);
      await back(page);
      await frames(page, 20);
      expect(await at(page), what).toEqual(was);
      await button(page, 'Go on').tap();
      await until(page, 'back', 0.6);
      expect(await state(page), what).toBe(world);
      await frames(page, 4);
      expect(await mode(page), what).toBe('playing');
    }
  });

  test(`whoever closes the game in the middle of that of ${place} comes back into play and does not see it again`, async ({ page }) => {
    await start(page, game(70));
    expect(await come(page)).not.toBeNull();
    await until(page, ...moments[1]!);
    const was = await state(page);
    await page.reload();
    await expect(button(page, 'Continue')).toBeVisible();
    expect(await state(page)).toBe(was);
    await button(page, 'Continue').tap();
    await expect.poll(async () => (await frames(page, 1), mode(page))).toBe('playing');
    await frames(page, 300);
    expect(await at(page)).toBeNull();
  });

  test(`with less flashing that of ${place} has no jump out of the dark`, async ({ page }) => {
    await start(page, game(80));
    await page.evaluate(() => window.__settings.set({ lessFlash: true, lessShake: true }));
    await load(page, game(81));
    expect(await come(page)).not.toBeNull();
    const faster = await page.evaluate(() => {
      const g = window.__game;
      const shade = () => Number(getComputedStyle(document.querySelector('.night')!).opacity);
      let [was, most] = [g.scenes.dark, 0];
      for (let i = 0; i < 220; i++) {
        window.__frames(1, 50);
        const now = (g.mode as string) === 'scene' ? g.scenes.dark : shade();
        most = Math.max(most, was - now);
        was = now;
      }
      return { most, end: was, mode: g.mode as string };
    });
    expect(faster.most).toBeLessThan(0.035);
    expect(faster).toMatchObject({ end: 0, mode: 'playing' });
  });
}

const HIDDEN = '.hud, .scene, .night { visibility: hidden !important }';
test('the picture of play goes into that of the beacon without a blink, and the last picture of each is the first of play', async ({ page }) => {
  await open(page);
  for (const [come, game, shot, s] of [[walkUp, nearMast(), 'back', AT_BEACON], [goIn, atMouth('choir'), 'back', IN_CAVES.choir]] as const) {
    await load(page, game);
    expect(await come(page as never)).toBeTruthy();
    if (come === walkUp) expect(await page.evaluate(() => window.__game.scenes.dark)).toBe(0);
    const hidden = await page.addStyleTag({ content: HIDDEN });
    const last = await picture(page, shot, s.shots[1]!.seconds - 0.06);
    await page.evaluate(() => {
      while ((window.__game.mode as string) === 'scene') window.__frames(1, 20);
      window.__frames(1, 1);
    });
    const { mean, changed } = await compare(page, last, await page.screenshot());
    // The next one is gone into by a button.
    await hidden.evaluate((tag) => (tag as HTMLElement).remove());
    console.log(`${s.id}: mean ${mean.toFixed(2)}, changed ${(changed * 100).toFixed(2)}%`);
    expect(changed).toBeLessThan(0.02);
  }
});

test('each can be told from the others, by its picture alone', async ({ page }) => {
  const pictures: Partial<Record<CaveId, Buffer>> = {};
  await open(page);
  for (const id of CAVE_IDS) {
    await load(page, atMouth(id));
    await goIn(page);
    pictures[id] = await picture(page, 'dark', 2.6);
  }
  for (const a of CAVE_IDS) for (const b of CAVE_IDS) if (a < b) {
    const { mean, changed } = await compare(page, pictures[a]!, pictures[b]!);
    console.log(`${a} and ${b}: mean ${mean.toFixed(1)}, changed ${(changed * 100).toFixed(0)}%`);
    expect(changed, `${a} and ${b}`).toBeGreaterThan(0.3);
  }
});

test('at night the lamps of the mast are what one sees', async ({ page }) => {
  await start(page, nearMast(() => {}, { after: NIGHT }));
  expect(await walkUp(page)).toBe('beacon');
  fits('beacon at night', await watch(page));
});
