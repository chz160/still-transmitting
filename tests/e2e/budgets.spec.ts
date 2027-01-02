import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { ANIMAL_KINDS, LIVES, type AnimalKind } from '../../src/data/animals.ts';
import { REGION_IDS, REGIONS } from '../../src/data/regions.ts';
import { STRUCTURE_IDS } from '../../src/data/structures.ts';
import { REMEMBERED } from '../../src/data/survivors.ts';
import type { Target } from '../../src/sim/systems/context.ts';
import type { Animal, Kept } from '../../src/sim/types.ts';
import { LEVELS } from '../../src/render/quality.ts';
import { heaviestLook } from '../helpers/looks.ts';
import { countGl, holdFrames, ON_ISLAND, type TestWindow } from '../helpers/page.ts';

const budgets = JSON.parse(readFileSync('docs/budgets.json', 'utf8')) as Record<'drawCalls' | 'triangles' | 'textureBytes', number>;
const MB = 2 ** 20;

// As dense as a real phone's screen, since memory depends on it.
test.use({ deviceScaleFactor: 3 });

declare const window: Window & TestWindow;

/** Everything that lives in one region. */
const livesIn = (region: number) => ANIMAL_KINDS.flatMap((k) => (LIVES[k].region === REGION_IDS[region] ? new Array<AnimalKind>(LIVES[k].n).fill(k) : []));
const HERDS = REGION_IDS.map((_, i) => livesIn(i));
/** Of the region with the most animals. They also stand where a region has none of its own, because one that runs away does not look at borders. */
const BUSIEST = HERDS.reduce((a, b) => (b.length > a.length ? b : a));

/** Whoever costs the most of all who can come ashore. */
const HEAVIEST = heaviestLook();

async function start(page: Page): Promise<void> {
  await countGl(page, false);
  await holdFrames(page);
  await page.goto('/');
  await page.evaluate(() => {
    const g = window.__game;
    g.play();
    g.pause();
  });
}

/**
 * Finds the heaviest view on the map at the highest quality, looking from every second tile in all four directions, then adds the most that
 * play can put into it: a base of sixty pieces, a whole raid close by, every animal of the region, a fight, falling trees, flying arrows, loot and as many particles as fit.
 * The island is looked over one region at a time, with wider steps.
 */
async function worstScene(page: Page, step = 2, region = -1) {
  return page.evaluate(({ step, region, kinds, herd, look: who, bags }) => {
    const { sim, engine } = window.__game;
    const gl = window.__gl;
    const p = sim.state.player;
    const area = sim.area;
    engine.settings.quality = 3;
    engine.applyQuality();
    // Nightfall, when the sun is lowest: long shadows bring in things from farther outside the picture.
    sim.state.tick = 289 * 30;
    const look = (x: number, y: number) => {
      p.x = p.prevX = x;
      p.y = p.prevY = y;
      // Terrain arrives one chunk a frame. The long time step lets the camera arrive at once.
      for (let i = 0; i < 10; i++) engine.render(1, 10, null);
      while ((engine as unknown as { terrain: { waiting: boolean } }).terrain.waiting) engine.render(1, 10, null);
    };
    // Pines, or whatever else grows in the region
    const isTree = (kind: string) => kind === 'pine' || (region >= 0 && ['birch', 'paleTree', 'deadTree'].includes(kind));

    let best = { triangles: 0, x: 0, y: 0, turn: 0 };
    let views = 0;
    for (let y = 1; y < area.h; y += step) {
      for (let x = 1; x < area.w; x += step) {
        if (area.height[y * area.w + x]! < 1 || (region >= 0 && area.region[y * area.w + x] !== region)) continue;
        look(x + 0.5, y + 0.5);
        for (let turn = 0; turn < 4; turn++) {
          engine.render(1, 10, null);
          if (engine.stats.triangles > best.triangles) best = { triangles: engine.stats.triangles, x: x + 0.5, y: y + 0.5, turn };
          engine.rotate(1);
          views++;
        }
      }
    }
    look(best.x, best.y);
    for (let i = 0; i < best.turn; i++) engine.rotate(1);
    engine.render(1, 10, null);

    // GAME_DESIGN section 5: a raid is at most seven, with Breakers.
    const model = sim.state.kept[0]!;
    const types: Kept['type'][] = ['watcher', 'watcher', 'watcher', 'caller', 'breaker', 'breaker', 'watcher'];
    const modes: Kept['mode'][] = ['strike', 'charge', 'circle', 'circle', 'strike', 'recover', 'down'];
    sim.state.kept = types.map((type, i) => {
      const a = (i / types.length) * Math.PI * 2;
      const x = p.x + Math.cos(a) * 3;
      const y = p.y + Math.sin(a) * 3;
      return { ...model, id: 900 + i, type, mode: modes[i]!, t: 0.3, x, y, prevX: x, prevY: y, facing: a + Math.PI };
    });
    // Animals would never stay among them. If they did, this is what they would cost.
    sim.state.animals = herd.map((kind, i): Animal => {
      const a = (i / herd.length) * Math.PI * 2 + 0.2;
      const at = { x: p.x + Math.cos(a) * 3.6, y: p.y + Math.sin(a) * 3.6 };
      return {
        id: 700 + i, area: area.id, ...at, prevX: at.x, prevY: at.y, facing: a, vx: 0, vy: 0, kind, hp: 1, mode: 'flee', t: 0.3, until: 9, home: at, from: null, fright: 'kept', way: null, steer: 0, stuck: 0,
        nerve: 0, angry: 0, spares: 0, struck: false,
      };
    });
    // A base of sixty pieces after a raid: every kind in several states, all of it close enough to be drawn.
    sim.state.structures = Array.from({ length: 60 }, (_, i) => {
      const kind = kinds[i % 5 < 2 ? 2 + (i % 2) : i % kinds.length]!;
      const done = i % 12 !== 11;
      const hp = [1e6, 1e6, 100, 1e6, 20][i % 5]!;
      return {
        id: 2000 + i, kind, area: area.id, x: Math.floor(p.x) - 5 + (i % 10), y: Math.floor(p.y) - 3 + Math.floor(i / 10), rot: 1 as const, put: done || i % 24 > 12 ? { wood: 1 } : {}, done, hp: done ? hp : 0, solid: done,
        ...((kind === 'campfire' || kind === 'standingTorch') && { burns: 1e9 }),
        // Full ones look alike and are drawn apart from the damaged pieces, so they cost the most.
        ...(kind === 'collector' && { water: 5, since: 0 }),
      };
    });
    // Right beside it what is left of the camp of somebody else, overgrown: half of what they had, of every kind, a box that is empty among it.
    sim.state.structures.push(...Array.from({ length: 25 }, (_, i) => {
      const kind = kinds[i % 4 === 0 ? 2 + (i % 3) % 2 : i % kinds.length]!;
      return {
        id: 3000 + i, kind, area: area.id, x: Math.floor(p.x) - 6 + (i % 9), y: Math.floor(p.y) + 3 + Math.floor(i / 9), rot: 0 as const, put: { wood: 1 }, done: true, hp: 1, solid: true, ruin: 1, ...(kind === 'storage' && { box: [] }),
      };
    }));
    sim.base.refresh();
    // One behind a trunk or a wall would not be drawn: each goes on around the player, slowly closer, until it can be seen. Nobody looks at these
    // frames, and painting one can take a second on a busy machine.
    const paint = engine.renderer.render;
    engine.renderer.render = () => {};
    for (const k of [...sim.state.kept, ...sim.state.animals]) {
      for (let i = 1; i < 160; i++) {
        engine.render(1, 10, null);
        if (engine.shows(k.id)) break;
        const a = Math.atan2(k.y - p.y, k.x - p.x) + 0.35;
        const d = 3 - i * 0.012;
        k.x = k.prevX = p.x + Math.cos(a) * d;
        k.y = k.prevY = p.y + Math.sin(a) * d;
      }
    }
    engine.renderer.render = paint;
    p.act = { kind: 'attack', t: 0.2, dur: 0.5, done: false, weapon: 'machete' };
    const items = ['wood', 'stone', 'fibre', 'leaves', 'scrap', 'arrow', 'rope', 'berries'] as const;
    sim.state.drops = Array.from({ length: 16 }, (_, i) => ({ id: 1000 + i, area: area.id, x: p.x + Math.cos(i * 2.4) * (1 + i * 0.25), y: p.y + Math.sin(i * 2.4) * (1 + i * 0.25), item: items[i % items.length]!, n: 1, delay: 0 }));
    // Everything that they leave behind.
    sim.state.traces = (['print', 'flag', 'lid'] as const).flatMap((kind, k) => Array.from({ length: kind === 'print' ? 20 : 3 }, (_, i) => ({ kind, area: area.id, x: p.x + Math.cos(i + k) * (1 + i * 0.2), y: p.y + Math.sin(i + k) * (1 + i * 0.2), facing: 0, until: 1e9 })));
    sim.state.arrows = [0, 1].map((i) => ({ id: 1100 + i, area: area.id, x: p.x + 1, y: p.y + i, prevX: p.x + 0.5, prevY: p.y + i, vx: 18, vy: 0, left: 5, damage: 1 }));
    // Somebody of the heaviest build, with everything on that can be worn, and a whole stack of decoys that rattle.
    (engine as unknown as { become(look: object): void }).become(who);
    p.pack = (['machete', 'hideCoat', 'paddedVest', 'satchel', 'waterskin', 'lantern', 'filterMask'] as const).map((item) => ({ item, n: 1 }));
    sim.state.decoys = [0, 1, 2, 3, 4].map((i) => ({ id: 1200 + i, area: area.id, x: p.x + Math.cos(i * 1.3) * 2, y: p.y + Math.sin(i * 1.3) * 2, from: { x: p.x, y: p.y }, air: 0, left: 10.6, blows: 3, told: false }));
    // All who are remembered, as if every one of them had died at this camp: their remains, their journals, the markers of the oldest, and their bags.
    sim.state.fallen = Array.from({ length: bags }, (_, i) => {
      const at = (r: number, a: number) => ({ area: area.id, x: p.x + Math.cos(a) * r, y: p.y + Math.sin(a) * r });
      return { nth: i + 1, name: `N ${i}`, look: p.look, ashore: p.ashore, until: 9, cause: 'kept' as const, ...at(2.4 + (i % 3) * 0.7, i * 0.52), bags: [], shore: null, region: null, home: null, left: i < bags - 5 ? 'grave' as const : 'ruin' as const, dwellers: [], ring: [], journal: { ...at(3.4 + (i % 2), i * 0.52 + 0.3), read: false }, deeds: p.deeds };
    });
    sim.state.packs = Array.from({ length: bags }, (_, i) => ({ id: 1300 + i, area: area.id, x: p.x + Math.cos(i * 0.55) * (1.5 + (i % 3) * 0.8), y: p.y + Math.sin(i * 0.55) * (1.5 + (i % 3) * 0.8), pack: [{ item: 'wood', n: 1 }], weapon: null, quick: null }));
    // Felled in the picture but still standing in the state, so that this frame has the trees twice.
    const near = area.nodes.filter((n) => isTree(n.kind)).sort((a, b) => Math.hypot(a.x - p.x, a.y - p.y) - Math.hypot(b.x - p.x, b.y - p.y)).slice(0, 3);
    engine.onEvents(near.map((n) => ({ type: 'nodeGone' as const, node: n.tile, kind: n.kind, x: n.x, y: n.y, dx: 1, dy: 0 })));
    const target: Target = { verb: 'attack', foe: sim.state.kept[0]!, x: p.x, y: p.y };
    // And it rains on all of it.
    window.__game.setWeather('rain');
    for (let i = 0; i < 12; i++) engine.render(1, 0.001, target);
    // Enough bursts to fill every particle slot.
    engine.onEvents(Array.from({ length: 40 }, () => ({ type: 'keptHit' as const, id: 900, x: p.x + 1, y: p.y, dx: 1, dy: 0, damage: 1, dead: true })));

    // Somebody marks out the largest piece in the middle of it all, where there is no room for it.
    engine.outline = { look: { kind: 'shelter', x: Math.floor(p.x) + 1, y: Math.floor(p.y), rot: 1, ok: false } };
    // The mark under an enemy is a few boxes. The line around a tree is that tree many times over.
    const pine = area.nodes.filter((n) => isTree(n.kind) && !near.includes(n)).sort((a, b) => Math.hypot(a.x - p.x, a.y - p.y) - Math.hypot(b.x - p.x, b.y - p.y))[0]!;
    const [foe, tree] = ([target, { verb: 'chop', node: pine.tile, kind: pine.kind, x: pine.x, y: pine.y }] as Target[]).map((t) => {
      gl.calls = gl.triangles = 0;
      engine.render(1, 0.001, t);
      return { calls: gl.calls, triangles: gl.triangles, stats: { ...engine.stats } };
    });
    // Every piece casts a shadow except the unfinished ones, of which there are five.
    const { batches, worn } = engine.structures as unknown as { batches: Map<number, { n: number }>; worn: { geometry: { index: { count: number } } } };
    const { mesh } = (engine as unknown as { weather: { mesh: { geometry: { instanceCount: number } } } }).weather;
    const raid = sim.state.kept.filter((k) => engine.shows(k.id)).length;
    const animals = sim.state.animals.filter((k) => engine.shows(k.id)).length;
    return { views, best, raid, animals, herd: herd.length, ...tree!, ring: tree!.triangles - foe!.triangles, pieces: [...batches.values()].reduce((n, b) => n + b.n, 0), worn: worn.geometry.index.count / 3, drops: mesh.geometry.instanceCount };
  }, { step, region, kinds: STRUCTURE_IDS, herd: HERDS[region]?.length ? HERDS[region] : BUSIEST, look: HEAVIEST, bags: REMEMBERED });
}

/** Canvas memory from what the browser says it gave us, plus everything counted at the WebGL calls. */
const pixels = (page: Page) =>
  page.evaluate(() => {
    const { engine } = window.__game;
    const gl = engine.renderer.getContext();
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    const get = (k: number) => gl.getParameter(k) as number;
    // Eight-bit colour, and depth with stencil padded to a whole word. With antialiasing each sample has both, and the result one colour more.
    const depth = get(gl.DEPTH_BITS) + get(gl.STENCIL_BITS) > 0 ? 4 : 0;
    const samples = get(gl.SAMPLES);
    const canvas = gl.drawingBufferWidth * gl.drawingBufferHeight * (samples > 1 ? samples * (4 + depth) + 4 : 4 + depth);
    engine.readMemory();
    return { width: gl.drawingBufferWidth, samples, bytes: canvas + window.__gl.bytes(), told: engine.stats.textureBytes, list: window.__gl.list() };
  });

test('the heaviest scene stays inside the triangle budget', async ({ page }) => {
  await start(page);
  const s = await worstScene(page);
  console.log(`${s.views} views tried; heaviest at ${s.best.x}, ${s.best.y} turn ${s.best.turn}: ${s.best.triangles} triangles, ${s.triangles} with a raid, of which ${s.ring} around the target`);
  console.log(`base: ${s.pieces} finished pieces, ${s.worn} triangles of damaged and unfinished ones`);
  expect(s.pieces).toBe(55);
  expect(s.worn).toBeGreaterThan(5000);
  expect(s.ring).toBeGreaterThan(1000);
  expect(s.raid).toBe(7);
  expect(s.animals).toBe(14);
  expect(s.drops).toBeGreaterThan(500);
  expect(s.triangles).toBeGreaterThan(s.best.triangles);
  // The readout must tell the truth.
  expect(s.stats.triangles).toBe(s.triangles);
  expect(s.triangles).toBeLessThanOrEqual(budgets.triangles);
});

test('the heaviest scene stays inside the draw call budget', async ({ page }) => {
  await start(page);
  const s = await worstScene(page);
  console.log(`${s.calls} draw calls`);
  expect(s.stats.calls).toBe(s.calls);
  expect(s.raid).toBe(7);
  expect(s.animals).toBe(14);
  expect(s.drops).toBeGreaterThan(500);
  expect(s.calls).toBeGreaterThan(50);
  expect(s.calls).toBeLessThanOrEqual(budgets.drawCalls);
});

test.describe('on the island', () => {
  test.use(ON_ISLAND);

  for (const region of REGION_IDS) {
    test(`the heaviest view of ${REGIONS[region].name}, with a base, a raid and its animals in it, stays inside the budgets`, async ({ page }) => {
      test.setTimeout(180_000);
      await start(page);
      // Somebody to copy the raid from
      expect(await page.evaluate(() => {
        const { sim } = window.__game;
        sim.state.tick = 300 * 30;
        sim.state.visits!.lull = 1e6;
        // On Easy some of them stay away, and each run has another seed. What is measured is Easy again, with all that it shows.
        const was = sim.state.difficulty;
        sim.state.difficulty = 'normal';
        window.__game.resume();
        window.__frames(2);
        window.__game.pause();
        sim.state.difficulty = was;
        return sim.state.kept.length;
      })).toBeGreaterThan(0);
      const s = await worstScene(page, 5, REGION_IDS.indexOf(region));
      console.log(`${region}: ${s.views} views; heaviest at ${s.best.x}, ${s.best.y} turn ${s.best.turn}: ${s.best.triangles} triangles, ${s.triangles} and ${s.calls} draw calls with a raid and ${s.animals} animals on a base of ${s.pieces + 5}`);
      expect(s.raid).toBe(7);
      expect(s.animals).toBe(s.herd);
      expect(s.herd).toBeGreaterThanOrEqual(4);
      expect(s.pieces).toBe(55);
      expect(s.worn).toBeGreaterThan(5000);
      expect(s.views).toBeGreaterThan(300);
      expect(s.triangles).toBeGreaterThan(s.best.triangles);
      expect(s.triangles).toBeLessThanOrEqual(budgets.triangles);
      expect(s.calls).toBeLessThanOrEqual(budgets.drawCalls);
    });
  }
});

test('texture memory stays inside the budget at every quality level', async ({ page }) => {
  await start(page);
  const used: number[] = [];
  // Down to the lowest and back up, so that anything a change forgets to free shows as growth.
  const order = [3, 2, 1, 0, 1, 2, 3];
  for (const level of order) {
    await page.evaluate((q) => {
      const { engine } = window.__game;
      engine.settings.quality = q;
      engine.applyQuality();
      engine.render(1, 0.03, null);
    }, level);
    const m = await pixels(page);
    console.log(`${LEVELS[level]!.name}: ${(m.bytes / MB).toFixed(1)} MB at ${m.width} px wide with ${m.samples} samples; ${m.list.join('; ')}`);
    expect(m.width).toBe(Math.floor(915 * LEVELS[level]!.pixels));
    expect(Math.abs(m.told - m.bytes) / m.bytes, 'the readout matches').toBeLessThan(0.01);
    expect(m.bytes).toBeLessThanOrEqual(budgets.textureBytes);
    used.push(m.bytes);
  }
  expect(used.slice(0, 4)).toEqual([...used.slice(0, 4)].sort((a, b) => b - a));
  expect(new Set(used).size).toBe(4);
  expect(used.slice(4)).toEqual([used[2], used[1], used[0]]);
});

test('texture memory does not grow as the Kept and animals come and go', async ({ page }) => {
  await start(page);
  const [before, after] = await page.evaluate(() => {
    const { sim, engine } = window.__game;
    const model = sim.state.kept[0]!;
    sim.state.kept = [];
    engine.render(1, 0.03, null);
    const first = window.__gl.bytes();
    for (let n = 0; n < 5; n++) {
      sim.state.kept = [0, 1, 2].map((i) => ({ ...model, id: 100 + n * 3 + i }));
      const { x, y } = sim.state.player;
      sim.state.animals = (['crab', 'hare', 'deer', 'boar'] as const).map((kind, i): Animal => ({
        id: 200 + n * 4 + i, area: model.area, x: x + i, y: y + 1, prevX: x + i, prevY: y + 1, facing: 0, vx: 0, vy: 0, kind, hp: 1, mode: 'feed', t: 0, until: 9, home: { x, y }, from: null, fright: 'player',
        way: null, steer: 0, stuck: 0, nerve: 0, angry: 0, spares: 0, struck: false,
      }));
      engine.render(1, 0.03, null);
    }
    sim.state.kept = [];
    sim.state.animals = [];
    engine.render(1, 0.03, null);
    return [first, window.__gl.bytes()];
  });
  expect(before).toBeGreaterThan(0);
  expect(after).toBe(before);
});

test('each quality level changes resolution, shadows, view distance and particles', async ({ page }) => {
  await start(page);
  const seen = await page.evaluate(() => {
    const { sim, engine } = window.__game;
    const p = sim.state.player;
    return [0, 1, 2, 3].map((q) => {
      engine.settings.quality = q;
      engine.applyQuality();
      // Ground meshes in reach, added up along a walk, because whole chunks come and go.
      let chunks = 0;
      for (let y = 10; y < 46; y += 3) {
        p.x = p.prevX = 28.5;
        p.y = p.prevY = y + 0.5;
        for (let i = 0; i < 10; i++) engine.render(1, 10, null);
        chunks += (engine as unknown as { terrain: { group: { children: object[] } } }).terrain.group.children.length;
      }
      engine.onEvents([{ type: 'nodeGone', node: -1, kind: 'boulder', x: p.x, y: p.y, dx: 1, dy: 0 }]);
      engine.render(1, 0.001, null);
      const bits = (engine as unknown as { particles: { mesh: { count: number } } }).particles.mesh.count;
      return { width: engine.renderer.domElement.width, shadow: engine.renderer.shadowMap.enabled ? engine.level.shadow : 0, chunks, bits };
    });
  });
  console.log(JSON.stringify(seen));
  for (const key of ['width', 'shadow', 'chunks', 'bits'] as const) {
    const v = seen.map((s) => s[key]);
    expect(v, key).toEqual([...v].sort((a, b) => a - b));
    expect(v[3], key).toBeGreaterThan(v[0]!);
  }
});

test('late frames lower the quality while playing', async ({ page }) => {
  await countGl(page, false);
  // Frame times are made up, because the speed of a test machine says nothing about a phone.
  await holdFrames(page);
  await page.goto('/');
  const look = () => page.evaluate(() => ({ level: window.__game.engine.level.name, width: window.__game.engine.renderer.domElement.width, shadow: window.__game.engine.renderer.shadowMap.enabled }));
  await page.getByRole('button', { name: 'Play' }).click();
  expect(await look()).toEqual({ level: 'medium', width: 1372, shadow: true });
  await page.evaluate(() => window.__frames(100, 100));
  expect(await look()).toEqual({ level: 'lowest', width: 915, shadow: false });
});

test('spare time raises the quality while playing, but only when the main thread has some too', async ({ page }) => {
  const after = async (work: number) => {
    await page.goto('/');
    return page.evaluate((ms) => {
      const { engine } = window.__game;
      // Each frame seems to take this long to produce, whatever the test machine needs.
      let now = 0;
      performance.now = () => now;
      const draw = engine.render.bind(engine);
      engine.render = (...a) => {
        now += ms;
        draw(...a);
      };
      window.__game.play();
      // Fifteen seconds at 60 fps.
      window.__frames(900, 16.7);
      return engine.level.name;
    }, work);
  };
  await countGl(page, false);
  await holdFrames(page);
  expect(await after(4)).toBe('high');
  expect(await after(12)).toBe('medium');
});

test('slow frames right after a pause do not count against the quality', async ({ page }) => {
  await countGl(page, false);
  await holdFrames(page);
  await page.goto('/');
  const level = (frames: number) =>
    page.evaluate((n) => {
      window.__frames(n, 100);
      return window.__game.engine.level.name;
    }, frames);
  await page.evaluate(() => window.__game.play());
  // One late second and most of another. A few more would drop a level.
  expect(await level(30)).toBe('medium');
  await page.evaluate(() => {
    window.__game.pause();
    window.__game.resume();
  });
  expect(await level(15)).toBe('medium');
  expect(await level(15)).toBe('low');
});

test('the readout shows the numbers a playtester should report', async ({ page }) => {
  await countGl(page, false);
  await page.goto('/');
  const readout = page.locator('.readout');
  await page.getByRole('button', { name: 'Play' }).click();
  await expect(readout).toBeHidden();
  await page.getByRole('button', { name: 'Pause' }).click();
  await page.getByRole('button', { name: 'Performance readout' }).click();
  await page.getByRole('button', { name: 'Resume' }).click();
  await expect(readout).toHaveText(/^[1-9]\d* fps {2}[\d.]+ ms {2}worst \d+ {2}work [\d.]+\n[1-9]\d* calls {2}[1-9]\d*k tris {2}[1-9]\d* MB\nauto (lowest|low|medium|high)(, aims for 30)?\ncap 60, screen asks [1-9]\d*\n(watch|scout|probe|raid) [\d.]+$/, { timeout: 60_000 });
  const box = (await readout.boundingBox())!;
  for (const other of ['.vitals', '.corner', '.pad']) {
    const o = (await page.locator(other).boundingBox())!;
    const apart = box.x >= o.x + o.width || o.x >= box.x + box.width || box.y >= o.y + o.height || o.y >= box.y + box.height;
    expect(apart, `clear of ${other}`).toBe(true);
  }
  await page.getByRole('button', { name: 'Pause' }).click();
  await page.getByRole('button', { name: 'Performance readout' }).click();
  await page.getByRole('button', { name: 'Resume' }).click();
  await expect(readout).toBeHidden();
});
