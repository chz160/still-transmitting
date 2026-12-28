import { readdirSync, readFileSync } from 'node:fs';
import { expect as strict, test, type Locator, type Page } from '@playwright/test';
import { ANIMAL_KINDS } from '../../src/data/animals.ts';
import { KEPT, type KeptType } from '../../src/data/enemies.ts';
import { ITEM_IDS } from '../../src/data/items.ts';
import { NODES, type NodeKind } from '../../src/data/nodes.ts';
import { STRUCTURE_IDS } from '../../src/data/structures.ts';
import { newGame } from '../../src/sim/newGame.ts';
import type { Target } from '../../src/sim/systems/context.ts';
import type { Animal, Kept, Structure } from '../../src/sim/types.ts';
import { compare, countGl, gameThere, holdFrames, ON_ISLAND, pageProblems, type TestWindow } from '../helpers/page.ts';

declare const window: Window & TestWindow & { __links: number; __used: Set<unknown>; __at: number };

// The machine may be very slow, and the game is large.
const expect = strict.configure({ timeout: 30_000 });
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const mode = (page: Page) => page.evaluate(() => window.__game.mode);
const ready = (page: Page) => page.evaluate(() => window.__game.engine.ready);

/** Counts the programs that the browser is told to build. Must run before the game does. */
const countLinks = (page: Page) =>
  page.addInitScript(() => {
    window.__links = 0;
    window.__used = new Set();
    const P = WebGL2RenderingContext.prototype;
    const [link, use] = [P.linkProgram, P.useProgram];
    P.linkProgram = function (p) {
      window.__links++;
      link.call(this, p);
    };
    P.useProgram = function (p) {
      if (p) window.__used.add(p);
      use.call(this, p);
    };
  });
const links = (page: Page) => page.evaluate(() => window.__links);

/** Keeps the game itself on its way until the returned function is called, as a slow network or phone would. */
async function late(page: Page): Promise<() => void> {
  let go = () => {};
  const gate = new Promise<void>((done) => (go = done));
  await page.route('**/assets/*.js', async (route) => {
    await gate;
    await route.continue();
  });
  return go;
}

/** The title alone. What is behind it moves. */
async function title(page: Page): Promise<Buffer> {
  await page.addStyleTag({ content: '#view { visibility: hidden } * { transition: none !important; animation: none !important }' });
  return page.screenshot();
}

const NO_FULLSCREEN = () => {
  const el = Element.prototype as { requestFullscreen?: unknown; webkitRequestFullscreen?: unknown };
  delete el.requestFullscreen;
  delete el.webkitRequestFullscreen;
};
const PLAYED = () => localStorage.setItem('still-transmitting/test/open', '1');

const offCentre = (b: Locator) =>
  b.evaluate((e) => {
    const words = document.createRange();
    words.selectNodeContents(e);
    const [w, r] = [words.getBoundingClientRect(), e.getBoundingClientRect()];
    return Math.abs(w.left + w.right - r.left - r.right) / 2;
  });

test.describe('the title is there before the game', () => {
  const looks: [string, (() => void) | null, { width: number; height: number }][] = [
    ['somebody new', null, { width: 915, height: 412 }],
    ['a small phone that cannot go full screen', NO_FULLSCREEN, { width: 667, height: 375 }],
    ['somebody who has played', PLAYED, { width: 740, height: 360 }],
    ['an upright phone', null, { width: 412, height: 915 }],
  ];
  for (const [who, before, size] of looks) {
    test(`and does not change when that comes: ${who}`, async ({ page }) => {
      await page.setViewportSize(size);
      if (before) await page.addInitScript(before);
      const go = await late(page);
      await page.goto('/', { waitUntil: 'commit' });
      await expect(page.locator('.title h1')).toBeVisible();
      expect(await page.evaluate(() => '__game' in window)).toBe(false);
      if (size.height < size.width) expect(await pageProblems(page)).toEqual([]);
      else await expect(page.getByRole('heading', { name: 'Turn your phone' })).toBeVisible();
      if (who === 'somebody who has played') {
        // Nobody may start a new game before the old one has been looked for.
        await expect(page.getByText('Looking for your game…')).toBeVisible();
        await expect(button(page, 'Play')).toHaveCount(0);
      }
      const first = await title(page);
      await page.screenshot({ path: test.info().outputPath('first.png') });
      const element = await page.locator('.title').elementHandle();
      // The game finds nothing in the storage of the last one and would then offer Play, so it is stopped just before.
      if (who === 'somebody who has played') return;

      go();
      await gameThere(page);
      expect((await compare(page, first, await title(page))).changed, 'pixels that changed when the game took over').toBe(0);
      expect(await element!.evaluate((e) => e.isConnected && e === document.querySelector('.title')), 'the same element, so that a thumb on it is not lost').toBe(true);
      // And the one that the game makes when it comes back to the title.
      await page.evaluate(() => (window.__game as unknown as { showTitle(): void }).showTitle());
      expect(await element!.evaluate((e) => e.isConnected)).toBe(false);
      expect((await compare(page, first, await title(page))).changed, 'pixels that differ from the title that the game makes').toBe(0);
    });
  }

  test('a tap on Play is answered at once, and the game starts by itself', async ({ page }) => {
    const go = await late(page);
    await page.goto('/', { waitUntil: 'commit' });
    const [play, load] = await Promise.all([button(page, 'Play').boundingBox(), button(page, 'Load a backup').boundingBox()]);
    await button(page, 'Play').tap();
    await expect(button(page, 'Starting…')).toBeVisible();
    // Nothing jumps, and the word fits.
    expect(await button(page, 'Starting…').boundingBox()).toEqual(play);
    expect(await offCentre(button(page, 'Starting…')), 'px that the words are off the middle').toBeLessThan(1);
    expect(await button(page, 'Load a backup').boundingBox()).toEqual(load);
    expect(await pageProblems(page)).toEqual([]);
    await page.screenshot({ path: test.info().outputPath('pressed.png') });
    go();
    await expect.poll(() => page.evaluate(() => '__game' in window && window.__game.mode)).toBe('playing');
    expect(await ready(page)).toBe(true);
  });

  test('the answer to a tap fits the smallest screen, and so does what is said when the game does not come', async ({ page }) => {
    await page.setViewportSize({ width: 568, height: 260 });
    const go = await late(page);
    await page.goto('/', { waitUntil: 'commit' });
    const play = await button(page, 'Play').boundingBox();
    await button(page, 'Play').tap();
    await expect(button(page, 'Wait…')).toBeVisible();
    expect(await button(page, 'Wait…').boundingBox()).toEqual(play);
    expect(await offCentre(button(page, 'Wait…')), 'px that the words are off the middle').toBeLessThan(1);
    expect(await pageProblems(page)).toEqual([]);
    await page.screenshot({ path: test.info().outputPath('pressed.png') });

    await page.route('**/assets/*.js', (route) => route.abort());
    go();
    await page.reload({ waitUntil: 'commit' });
    await expect(page.locator('.title')).toContainText('could not be loaded');
    expect(await pageProblems(page)).toEqual([]);
    await page.screenshot({ path: test.info().outputPath('failed.png') });
    await page.unrouteAll();
    await button(page, 'Play').tap();
    await gameThere(page);
    expect(await mode(page)).toBe('title');
  });

  test('a tap on Load a backup opens that page as soon as there is one', async ({ page }) => {
    const go = await late(page);
    await page.goto('/', { waitUntil: 'commit' });
    await button(page, 'Load a backup').tap();
    go();
    await expect(page.getByRole('heading', { name: 'Type your recovery code' })).toBeVisible();
  });

  test('the guide can be closed, and stays closed', async ({ page }) => {
    await page.addInitScript(NO_FULLSCREEN);
    const go = await late(page);
    await page.goto('/', { waitUntil: 'commit' });
    await button(page, 'Got it').tap();
    await expect(page.locator('.home')).toHaveCount(0);
    go();
    await gameThere(page);
    await expect(page.locator('.home')).toHaveCount(0);
    expect(await mode(page)).toBe('title');
  });

  test('turning the phone and opening the page again in the middle do no harm', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    // The browser under test cannot resize a page that is in full screen.
    await page.addInitScript(() => (Element.prototype.requestFullscreen = () => Promise.reject(new TypeError('no'))));
    const go = await late(page);
    await page.goto('/', { waitUntil: 'commit' });
    await button(page, 'Play').tap();
    await page.reload({ waitUntil: 'commit' });
    // Whoever opens it again has not pressed anything yet.
    await expect(button(page, 'Play')).toBeVisible();
    const turn = page.getByRole('heading', { name: 'Turn your phone' });
    await expect(turn).toBeHidden();
    await button(page, 'Play').tap();
    await page.setViewportSize({ width: 412, height: 915 });
    await expect(turn).toBeVisible();
    go();
    await gameThere(page);
    // Nothing starts behind that page.
    expect(await mode(page)).toBe('title');
    await page.setViewportSize({ width: 915, height: 412 });
    await expect(turn).toBeHidden();
    await button(page, 'Play').tap();
    await expect.poll(() => mode(page)).toBe('playing');
    expect(errors).toEqual([]);
  });
});

/** Opens a page in which each program takes a set time to build, so that how much is done in a frame does not depend on the machine. */
async function openSlowly(page: Page): Promise<void> {
  await countGl(page, false);
  await holdFrames(page, false);
  await countLinks(page);
  await page.addInitScript(() => {
    window.__at = 0;
    performance.now = () => window.__at;
    const link = WebGL2RenderingContext.prototype.linkProgram;
    WebGL2RenderingContext.prototype.linkProgram = function (p) {
      window.__at += 50;
      link.call(this, p);
    };
  });
  await page.goto('/');
  await page.waitForFunction(() => '__game' in window, null, { polling: 50 });
}
/** Runs frames until all programs are there, and returns how many were begun in each. */
const spread = (page: Page) =>
  page.evaluate(() => {
    const each: number[] = [];
    while (!window.__game.engine.ready && each.length < 2000) {
      const before = window.__links;
      window.__frames(1);
      each.push(window.__links - before);
    }
    return each;
  });

test('what is needed later is built a little in every frame, again after a lost picture, and a tap waits for it', async ({ page }) => {
  await openSlowly(page);
  expect(await ready(page)).toBe(false);
  await button(page, 'Play').tap();
  await expect(button(page, 'Starting…')).toBeVisible();
  expect(await mode(page)).toBe('title');
  // The rest of the setting without shadows is still to come, at the least.
  const first = await spread(page);
  expect(Math.max(...first)).toBeLessThanOrEqual(2);
  expect(first.filter(Boolean).length).toBeGreaterThan(3);
  expect(await mode(page)).toBe('playing');
  const all = await links(page);

  await page.evaluate(() => window.__frames(10));
  expect(await links(page)).toBe(all);

  await page.evaluate(() => {
    const loss = window.__game.engine.renderer.getContext().getExtension('WEBGL_lose_context')!;
    Object.assign(window, { __loss: loss });
    loss.loseContext();
  });
  const gone = page.getByRole('heading', { name: 'The picture is gone' });
  await expect(gone).toBeVisible();
  await page.evaluate(() => (window as unknown as { __loss: WEBGL_lose_context }).__loss.restoreContext());
  await expect.poll(() => page.evaluate(() => window.__game.engine.lost)).toBe(false);
  // Until there is a picture, the page goes on saying that there is none.
  await page.evaluate(() => window.__frames(1));
  await expect(gone).toBeVisible();
  const second = await spread(page);
  expect(Math.max(...second)).toBeLessThanOrEqual(2);
  expect(await links(page)).toBe(all * 2);
  await page.evaluate(() => window.__frames(1));
  await expect(gone).toBeHidden();
  await button(page, 'Resume').tap();
  expect(await mode(page)).toBe('playing');
  await page.evaluate(() => window.__frames(30));
  expect(await links(page)).toBe(all * 2);
});

test('models that are missing when play begins are made one a frame', async ({ page }) => {
  await openSlowly(page);
  await page.evaluate(() => window.__game.play());
  const left = () => page.evaluate(() => (window.__game.engine.models as unknown as { todo: unknown[] }).todo.length);
  const n = await left();
  expect(n).toBeGreaterThan(100);
  await page.evaluate(() => window.__frames(10));
  // The landmarks have joined them in the first of these.
  const then = await left();
  await page.evaluate(() => window.__frames(20));
  expect(await left()).toBe(then - 20);
});

test('a phone that is turned while a tap waits does not start behind the page that says so', async ({ page }) => {
  await openSlowly(page);
  await page.evaluate(() => (Element.prototype.requestFullscreen = () => Promise.reject(new TypeError('no'))));
  await button(page, 'Play').tap();
  await page.setViewportSize({ width: 412, height: 915 });
  await expect(page.getByRole('heading', { name: 'Turn your phone' })).toBeVisible();
  await spread(page);
  await page.evaluate(() => window.__frames(3));
  expect(await mode(page)).toBe('title');
  await page.setViewportSize({ width: 915, height: 412 });
  await button(page, 'Play').tap();
  expect(await mode(page)).toBe('playing');
});

/** Everything that can be drawn, taken from the tables of the game, so that whatever is added to those is in here by itself. */
const ALL = { kept: Object.keys(KEPT) as KeptType[], animals: ANIMAL_KINDS, items: ITEM_IDS, nodes: Object.keys(NODES) as NodeKind[], pieces: STRUCTURE_IDS };

/** One of the Kept, for all of them to be made from. */
const MODEL: Kept = newGame({ seed: 1, area: 'test' }).state.kept[0]!;

/** Plays through all of it at one quality: a camp with a raid in it, fighting, shooting, building, and a walk to one of each thing on the map. */
function everything(page: Page, quality: number) {
  return page.evaluate(({ quality, kept, animals, items, nodes, pieces, model }) => {
    const g = window.__game;
    const { sim, engine } = g;
    const s = sim.state;
    const p = s.player;
    engine.settings.quality = quality;
    engine.applyQuality();
    const seen = { kept: new Set<string>(), animals: new Set<string>() };
    const draw = (t: Target | null = null) => {
      engine.render(1, 0.05, t);
      for (const k of s.kept) if (engine.shows(k.id)) seen.kept.add(k.type);
      for (const k of s.animals) if (engine.shows(k.id)) seen.animals.add(k.kind);
    };
    const around = (i: number, n: number, d: number) => ({ x: p.x + Math.cos((i / n) * Math.PI * 2) * d, y: p.y + Math.sin((i / n) * Math.PI * 2) * d });
    const area = s.player.area;

    for (const night of [false, true]) {
      s.tick = (night ? 420 : 100) * 30;
      s.structures = pieces.flatMap((kind, i) => [1, 0.8, 0.5, 0.2, 0].map((part, j): Structure => ({
        id: 2000 + i * 10 + j, kind, area, x: Math.floor(p.x) - 6 + i, y: Math.floor(p.y) - 3 + j, rot: 0, put: { wood: 1 }, done: part > 0, hp: part * 10, solid: part > 0,
        ...((kind === 'campfire' || kind === 'standingTorch') && { burns: 1e9 }), ...(kind === 'dryingRack' && { hung: [] }), ...(kind === 'storage' && { box: [], taken: { item: 'wood' as const, n: 1 } }),
      })));
      sim.base.refresh();
      s.kept = kept.flatMap((type, i) => (['strike', 'stagger', 'down', 'circle'] as const).map((m, j) => {
        const at = around(i * 4 + j, kept.length * 4, 1.2);
        return { ...model, area, id: 900 + i * 10 + j, type, mode: m, t: 0.2, until: 5, ...at, prevX: at.x, prevY: at.y };
      }));
      s.animals = animals.flatMap((kind, i) => [0, 1].map((j): Animal => {
        const at = around(i * 2 + j, animals.length * 2, 1.6);
        return { id: 700 + i * 2 + j, area, ...at, prevX: at.x, prevY: at.y, facing: 0, vx: 0, vy: 0, kind, hp: 1, mode: 'flee', t: 0.3, until: 9, home: at, from: null, fright: 'kept', way: null, steer: 0, stuck: 0, nerve: 0, angry: 0, spares: 0, struck: false };
      }));
      s.drops = items.map((item, i) => ({ id: 1000 + i, area, ...around(i, items.length, 2), item, n: 1, delay: 0 }));
      s.traces = (['print', 'flag', 'lid'] as const).map((kind, i) => ({ kind, area, ...around(i, 3, 1), facing: 0, until: 1e9 }));
      s.arrows = [0, 1].map((i) => ({ id: 1100 + i, area, x: p.x + 1, y: p.y + i, prevX: p.x, prevY: p.y + i, vx: 18, vy: 0, left: 5, damage: 1 }));
      for (let i = 0; i < 4; i++) draw();
      for (const k of s.kept) engine.onEvents([{ type: 'keptHit', id: k.id, x: k.x, y: k.y, dx: 1, dy: 0, damage: 1, dead: false }]);
      for (let i = 0; i < 4; i++) draw({ verb: 'attack', foe: s.kept[i]!, x: p.x, y: p.y });
      for (const drop of s.drops) draw({ verb: 'pickup', drop, x: drop.x, y: drop.y });
      for (const piece of s.structures) draw({ verb: 'build', piece, x: piece.x, y: piece.y });
      for (const kind of pieces) for (const ok of [true, false]) {
        engine.outline = { look: { kind, x: Math.floor(p.x) + 1, y: Math.floor(p.y), rot: 1, ok } };
        draw();
      }
      engine.outline = { look: { kind: 'wall', x: Math.floor(p.x), y: Math.floor(p.y), rot: 0, ok: false }, id: s.structures[0]!.id };
      draw();
      engine.outline = null;
      for (const weapon of items) {
        p.weapon = weapon;
        p.act = { kind: 'attack', t: 0.2, dur: 0.5, done: false, weapon };
        draw();
      }
      p.act = null;
      draw();
    }
    // The world itself goes on as well, with everybody in it and the player hitting out.
    Object.assign(p, { weapon: null, hp: 100 });
    for (let i = 0; i < 60; i++) {
      p.hp = 100;
      window.__frames(1);
    }
    s.structures = [];
    sim.base.refresh();
    s.kept = s.animals = s.drops = s.arrows = [] as never[];

    // To one of each thing that grows or lies on the map, and to each landmark. Falling, chopped down, as a target.
    const was = { x: p.x, y: p.y };
    for (const kind of nodes) {
      const n = sim.area.nodes.find((o) => o.kind === kind);
      if (!n) continue;
      Object.assign(p, { x: n.x + 0.6, y: n.y + 0.6, prevX: n.x + 0.6, prevY: n.y + 0.6 });
      for (let i = 0; i < 3; i++) draw({ verb: 'chop', node: n.tile, kind, x: n.x, y: n.y });
      engine.onEvents([{ type: 'nodeGone', node: n.tile, kind, x: n.x, y: n.y, dx: 1, dy: 0 }]);
      draw();
    }
    for (const at of sim.area.places) {
      // The lamps of the mast are high up, so they are in the picture from farther off.
      for (const dy of at.id === 'mast' ? [3, 8, 13, 18, -8, -13, -18] : [3]) {
        Object.assign(p, { x: at.x, y: at.y + dy, prevX: at.x, prevY: at.y + dy });
        for (let i = 0; i < 40; i++) draw();
      }
    }
    Object.assign(p, { ...was, prevX: was.x, prevY: was.y });
    draw();
    return { kept: [...seen.kept].sort(), animals: [...seen.animals].sort(), level: engine.level.name };
  }, { quality, model: MODEL, ...ALL });
}

for (const map of ['island', 'test'] as const) {
  test.describe(`on the ${map} map`, () => {
    if (map === 'island') test.use(ON_ISLAND);

    test('no graphics program is built after Play, whatever happens and whatever the quality', async ({ page }) => {
      test.setTimeout(180_000);
      await countGl(page, false);
      await holdFrames(page);
      await countLinks(page);
      await page.goto('/');
      const before = await links(page);
      expect(before).toBeGreaterThan(20);
      await page.evaluate(() => {
        window.__game.play();
        window.__used.clear();
        window.__frames(3);
      });
      const levels: string[] = [];
      // There and back, so that each comes after one with shadows and after one without. And everything is met first with them on one map and without on the other.
      const order = map === 'island' ? [3, 0, 2, 1] : [1, 2, 0, 3];
      for (const quality of order) {
        const r = await everything(page, quality);
        expect(r).toMatchObject({ kept: [...ALL.kept].sort(), animals: [...ALL.animals].sort() });
        levels.push(r.level);
        expect(await links(page), `built at ${r.level} quality`).toBe(before);
      }
      expect(levels).toEqual(order.map((q) => ['lowest', 'low', 'medium', 'high'][q]));
      expect(await page.evaluate(() => window.__game.engine.programs.late)).toEqual([]);
      // Nothing is prepared for nothing either. What has no light on it keeps the program that it was first drawn with, so of those two one stays idle.
      const idle = await page.evaluate(() => {
        const programs = window.__game.engine.renderer.info.programs!;
        const used = new Set(programs.filter((p) => window.__used.has(p.program)).map((p) => p.name));
        return programs.filter((p) => !window.__used.has(p.program)).filter((p) => p.name.startsWith('block') || p.name === 'water' || !used.has(p.name)).map((p) => p.name);
      });
      // There is no mast on the test map.
      expect([...new Set(idle)]).toEqual(map === 'test' ? ['beacon glow'] : []);
    });
  });
}

test('every material in the source is among those that are prepared', async ({ page }) => {
  const dir = new URL('../../src/render/', import.meta.url);
  const code = readdirSync(dir, { recursive: true, encoding: 'utf8' }).filter((f) => f.endsWith('.ts') && f !== 'prepare.ts').map((f) => readFileSync(new URL(f, dir), 'utf8')).join('\n');
  // From three.js, by name or by any other way to get hold of one
  const made = [...code.matchAll(/new (\w+Material)\(([^)]*)/g)].map((m) => ({ made: m[0], name: /name: ['`]([^'`]+)['`]/.exec(m[2]!)?.[1] }));
  expect(made.length).toBeGreaterThan(8);
  expect(made.filter((m) => !m.name).map((m) => m.made), 'materials without a name').toEqual([]);
  const cuts = [...code.matchAll(/= blockMaterial\((?:'(\w+)')?\)/g)].map((m) => `block ${m[1] ?? 'scene'}`);
  const names = new Set([...made.map((m) => m.name!).filter((n) => !n.includes('$')), ...cuts]);

  await countGl(page, false);
  await holdFrames(page);
  await page.goto('/');
  const prepared = await page.evaluate(() => {
    const { first, later } = window.__game.engine.programs.looks;
    return [...first, ...later].flatMap((o) => o.material).map((m) => m.name);
  });
  expect([...new Set(prepared)].sort()).toEqual([...names].sort());
});
