import { expect, test, type Page } from '@playwright/test';
import type { GameState, Input, SimEvent, Structure } from '../../src/sim/types.ts';
import type { PhoneSettings } from '../../src/platform/settings.ts';
import type { Sim } from '../../src/sim/sim.ts';
import { TRIAL_SCENES } from '../../src/trial/scenes.ts';
import { countAll, grown, madeAhead, tell, type Counts } from '../helpers/growth.ts';
import { holdFrames, ON_ISLAND, type TestWindow } from '../helpers/page.ts';
import { SCREENS, show, stage, type Stage } from '../helpers/screens.ts';

/**
 * Nothing piles up (#41): after each round of play everything that was made for it is gone again. CI plays short rounds. `ROUNDS=6 MINUTES=5 npx playwright test growth` is the half
 * hour that docs/BUDGETS.md tells of.
 */

const ROUNDS = Number(process.env.ROUNDS ?? 4);
/** Of the test that opens every page. Three tell there as much as four, since nothing wavers. */
const PAGE_ROUNDS = Number(process.env.ROUNDS ?? 3);
/** Of play in each round, by the clock of the game. */
const MINUTES = Number(process.env.MINUTES ?? 1);
/** MB that may be left over from one round without being a leak. */
const WAVERS = 0.3;
/**
 * No two rounds of play end in quite the same moment. A batch that has become too small for all that is about is made anew in one round or in the next. And what a page last
 * showed stays in it until it is opened again. So this is what there was between any two rounds of half an hour, and a little more. Something left behind in each round is
 * more than that by the last one: every batch has a buffer of its own. And the other test, which opens every page in each round and leaves nothing to
 * chance, allows nothing at all.
 */
const PLAY_WAVERS = { geometries: 1, textures: 1, 'Buffer on the chip': 2, 'Texture on the chip': 1, 'VertexArray on the chip': 6, nodes: 30 };

declare const window: Window & TestWindow & { __stage: Stage; __first: GameState; __hands: number; __settings: PhoneSettings; __game: { show(sim: Sim): void; openBag(): void; react(events: SimEvent[]): void; controls: { take(yaw: number): Input } } };

test.use(ON_ISLAND);
test.describe.configure({ timeout: Math.max(600_000, ROUNDS * MINUTES * 100_000) });

const tick = (page: Page) => page.evaluate(() => window.__game.sim.state.tick);

/** One survivor who lives on and on in the same world: raids by night in the rain, days with fog, a base that is built and taken down, hunting, felling and the four caves. No game is loaded in between. */
async function round(page: Page, n: number): Promise<void> {
  // What somebody does with their thumbs, the same in each round.
  await page.evaluate(() => {
    let t = 0;
    window.__hands = 0;
    window.__game.controls.take = () => {
      t++;
      const a = Math.floor(t / 25) * 2.4;
      // Whoever has just shut a box walks on first, or they would stand before it all day.
      const hand = window.__hands > 0 ? window.__hands-- < 0 : t % 40 < 25;
      return { move: { x: Math.cos(a), y: Math.sin(a) }, action: hand, dodge: t % 90 === 0, quick: false, commands: [], view: 0 };
    };
  });
  const day = (at: number) => page.evaluate(([n, at]) => {
    const { state } = window.__game.sim;
    // Always later: what is due comes, and nothing happens twice.
    state.tick = (20 + n! * 2) * 480 * 30 + Math.round((at! - 40) * 30);
    Object.assign(state.player, { hp: 100, needs: { hunger: 100, thirst: 100, warmth: 100 } });
  }, [n, at]);
  const part = (MINUTES * 60) / 6;
  /** Each has programs and a shadow map of its own. The automatic choice would go by how fast this machine is. */
  const look = (quality: PhoneSettings['now']['quality']) => page.evaluate((quality) => window.__settings.set({ quality }), quality);
  /** Plays on, unhurt. Whoever takes hold of everything also opens boxes and pages, and shuts them again. */
  const play = async (s: number) => {
    const ends = (await tick(page)) + s * 30;
    for (let i = 0; (await tick(page)) < ends; i++) {
      if (i > s * 5) throw new Error('the game stands still');
      await page.evaluate(() => {
        const g = window.__game;
        if (g.mode === 'paused') window.__hands = 60;
        if (g.mode === 'paused') g.resume();
        Object.assign(g.sim.state.player, { hp: 100, needs: { hunger: 100, thirst: 100, warmth: 100 } });
        window.__frames(20, 100);
      });
    }
  };
  const home = () => page.evaluate(() => Object.assign(window.__game.sim.state.player, { x: 106.5, y: 129.5, prevX: 106.5, prevY: 129.5 }));

  // Night, rain and a raid, who break in, fall and run.
  await look('high');
  await day(340);
  await home();
  await page.evaluate((n) => {
    const g = window.__game;
    const { state } = g.sim;
    g.setWeather('rain');
    // `rest` lets nobody come.
    state.visits = { lull: 0, gaveUp: null };
    // The scene that this begins with is in the night before the first one.
    Object.assign(state.attention, { value: 100, stage: 'raid', turned: window.__first.attention.turned + 2 + 4 * n, raid: { since: state.tick - 1350, at: state.tick + 2, from: 0.6, group: 0, over: false }, came: false });
  }, n);
  // Not for long: many of them end in the traps.
  await play(Math.min(part, 10));
  await page.evaluate(() => {
    const { state } = window.__game.sim;
    if (state.kept.length < 3) throw new Error('nobody came');
  });
  await play(part);
  await page.evaluate(() => {
    const { state } = window.__game.sim;
    for (const [i, k] of state.kept.entries()) {
      k.hp = 1;
      if (i % 2) Object.assign(k, { x: state.player.x + 1, y: state.player.y });
    }
  });
  await play(part);

  await look('low');
  // By day: fog, a hunt, trees and rocks that go down, things that lie about, arrows.
  await day(100);
  await page.evaluate(() => {
    const g = window.__game;
    const { sim } = g;
    const { state } = sim;
    g.setWeather('fog');
    state.kept = [];
    state.groups = {};
    Object.assign(state.attention, { value: 0 });
    Object.assign(state.player, { weapon: 'bow', pack: [{ item: 'bow', n: 1 }, { item: 'stoneAxe', n: 1 }, { item: 'arrow', n: 20 }, { item: 'decoy', n: 2 }, { item: 'berries', n: 5 }] });
    for (const [i, a] of state.animals.filter((a) => a.area === 'island').slice(0, 8).entries()) Object.assign(a, { x: 106 + Math.cos(i) * 5, y: 129 + Math.sin(i) * 5, hp: 1 });
    for (const n of sim.area.nodes) if (Math.hypot(n.x - 106, n.y - 129) < 14) sim.nodeChange('island', n.tile).hp = 1;
  });
  await play(part);
  await page.evaluate(() => (window.__game.sim.state.player.weapon = 'stoneAxe'));
  await play(part);

  await look('medium');
  // Built, finished, damaged, and taken down.
  await day(200);
  const { built } = await page.evaluate(() => {
    const g = window.__game;
    if (g.mode === 'paused') g.resume();
    const { sim } = g;
    const { state } = sim;
    // Open ground, where nothing stands yet.
    const at = { x: 72.5, y: 110.5 };
    for (const n of sim.area.nodes) if (Math.hypot(n.x - at.x, n.y - at.y) < 9) sim.nodeChange('island', n.tile).back = 1e9;
    Object.assign(state.player, { ...at, prevX: at.x, prevY: at.y, act: null });
    Object.assign(state, { kept: [], groups: {} });
    g.setWeather('clear');
    const take = g.controls.take;
    const before = new Set(state.structures.map((s) => s.id));
    const all = ['wood', 'stone', 'fibre', 'scrap', 'rope', 'leaves', 'hide'] as const;
    const kinds = ['wall', 'gate', 'stoneWall', 'campfire', 'storage', 'workbench', 'shelter', 'spikeTrap', 'snare', 'standingTorch', 'collector', 'dryingRack'] as const;
    let i = 0;
    g.controls.take = (yaw) => {
      state.player.pack = all.map((item) => ({ item, n: 20 }));
      // Every spot around, until each kind has found one.
      const kind = kinds[Math.floor(i / 25) % kinds.length]!;
      const [x, y] = [Math.floor(state.player.x) - 2 + (i % 5), Math.floor(state.player.y) - 2 + Math.floor((i % 25) / 5)];
      i++;
      return { ...take(yaw), move: { x: 0, y: 0 }, commands: i % 25 && i < 25 * kinds.length ? [{ type: 'place', kind, x, y, rot: 0 }] : [] };
    };
    window.__frames(120, 100);
    const mine = state.structures.filter((s) => !before.has(s.id));
    // As `begin` in sim/systems/build.ts leaves them.
    const own: Partial<Record<Structure['kind'], () => Partial<Structure>>> = {
      campfire: () => ({ burns: state.tick + 9000 }), standingTorch: () => ({ burns: state.tick + 9000 }), storage: () => ({ box: [] }), dryingRack: () => ({ hung: [] }), collector: () => ({ water: 0, since: state.tick }), snare: () => ({ next: state.tick + 9000 }),
    };
    for (const s of mine.slice(0, -2)) Object.assign(s, own[s.kind]?.(), { done: true, hp: s.id % 2 ? 9 : 40, solid: true } satisfies Partial<Structure>);
    g.sim.base.refresh();
    window.__frames(20, 100);
    let k = 0;
    g.controls.take = (yaw) => {
      const s = mine[k++];
      if (s) Object.assign(state.player, { x: s.x - 0.5, y: s.y + 0.5 });
      return { ...take(yaw), move: { x: 0, y: 0 }, action: false, commands: s ? [{ type: 'dismantle', id: s.id }] : [] };
    };
    window.__frames(40, 100);
    g.controls.take = take;
    return { built: mine.length };
  });
  expect(built).toBeGreaterThan(8);
  await play(part);

  // Into each cave by its mouth, about in there, and out again.
  for (const cave of ['tidewell', 'rootcellar', 'sump', 'choir'] as const) {
    const at = await page.evaluate((cave) => {
      const g = window.__game;
      if (g.mode === 'paused') g.resume();
      const { sim } = g;
      const { state } = sim;
      const { mouth, shut } = sim.area.places.find((p) => p.id === cave)!;
      if (shut !== undefined) sim.nodeChange('island', shut).cleared = cave;
      state.player.pack = [{ item: 'filterMask', n: 1 }, { item: 'lantern', n: 1 }, { item: 'machete', n: 1 }];
      Object.assign(state, { kept: [], animals: [] });
      const take = g.controls.take;
      // A thumb that is lifted now and then: the way in takes a press of its own.
      let t = 0;
      g.controls.take = (yaw) => ({ ...take(yaw), move: { x: 0, y: 0 }, action: t++ % 20 > 10, dodge: false });
      Object.assign(state.player, { x: mouth!.x, y: mouth!.y + 1, prevX: mouth!.x, prevY: mouth!.y + 1, facing: -Math.PI / 2, act: null });
      for (let i = 0; i < 80 && state.player.area === 'island'; i++) window.__frames(1, 100);
      g.controls.take = take;
      return state.player.area;
    }, cave);
    expect(at).toBe(cave);
    await play(part / 4);
    await page.evaluate(() => {
      const g = window.__game;
      if (g.mode === 'paused') g.resume();
      const { state } = g.sim;
      const take = g.controls.take;
      const { spawn: mouth } = g.sim.area;
      state.kept = [];
      Object.assign(state.player, { x: mouth.x, y: mouth.y, prevX: mouth.x, prevY: mouth.y, act: null });
      let t = 0;
      g.controls.take = (yaw) => ({ ...take(yaw), move: { x: 0, y: 0 }, action: t++ % 20 > 10, dodge: false });
      for (let i = 0; i < 80 && state.player.area !== 'island'; i++) window.__frames(1, 100);
      g.controls.take = take;
      if (state.player.area !== 'island') throw new Error('still in the cave');
    });
  }
}

/**
 * Everything as it was before the first round, but for the clock: a world in which nothing is left of what has happened. The dice are as they were as well, so that the next round shows
 * the same things. Otherwise each would be the first to show some of the many models that are kept for good.
 */
async function rest(page: Page): Promise<void> {
  await page.evaluate(() => {
    const g = window.__game;
    if (g.mode === 'paused') g.resume();
    const { sim } = g;
    const { state } = sim;
    const first = window.__first;
    g.setWeather('clear');
    g.controls.take = () => ({ move: { x: 0, y: 0 }, action: false, dodge: false, quick: false, commands: [] });
    for (const key of ['structures', 'kept', 'animals', 'drops', 'traces', 'arrows', 'groups', 'gone', 'packs', 'decoys', 'caves', 'known', 'weather', 'noises', 'rng'] as const) if (key in first) Object.assign(state, { [key]: structuredClone(first[key as keyof GameState]) });
    // What was felled grows again at once, and stands there whole.
    for (const [tile, change] of Object.entries(state.nodes.island ?? {})) {
      if (first.nodes.island?.[Number(tile)]) continue;
      delete change.hp;
      if (change.back !== undefined) change.back = state.tick + 1;
    }
    state.attention = { ...structuredClone(first.attention), value: 0, stage: 'watch', raid: null };
    Object.assign(state, { visits: null });
    Object.assign(state.player, { x: 106.5, y: 129.5, prevX: 106.5, prevY: 129.5, act: null, pack: [], weapon: null, hp: 100 });
    sim.base.refresh();
    window.__frames(120, 100);
  });
}

test('a long game in one world leaves nothing behind', async ({ page }) => {
  const count = await countAll(page);
  await holdFrames(page);
  await page.goto('/');
  await page.getByRole('button', { name: 'Play', exact: true }).tap();
  const { sim } = TRIAL_SCENES.raid();
  Object.assign(sim.state, { kept: [], groups: {}, drops: [], traces: [] });
  await page.evaluate((state) => {
    const g = window.__game;
    Object.assign(window, { __first: structuredClone(state) });
    g.show(new (g.sim.constructor as new (state: object) => Sim)(state));
  }, JSON.parse(JSON.stringify(sim.state)) as GameState);
  await madeAhead(page);
  // Each page is kept once it has been open, and nobody knows which of them this player will open.
  await page.evaluate(() => {
    const g = window.__game;
    const box = g.sim.state.structures.find((s) => s.kind === 'storage' && !s.ruin)!;
    for (const open of [() => g.openBag(), () => g.react([{ type: 'openBox', id: box.id }])]) {
      open();
      window.__frames(3, 100);
      for (const tab of document.querySelectorAll<HTMLElement>('.menu [data-tab]')) {
        tab.click();
        window.__frames(1, 100);
      }
      g.resume();
      window.__frames(3, 100);
    }
  });
  const counts: Counts[] = [];
  for (let n = 0; n < ROUNDS; n++) {
    await round(page, n);
    await rest(page);
    counts.push(await count());
    console.log(`round ${n + 1}: ${tell(counts.at(-1)!)}`);
  }
  expect(grown(counts[0]!, counts.at(-1)!, WAVERS * (ROUNDS - 1), PLAY_WAVERS)).toEqual([]);
});

test('no page, scene, cave, death or loaded game leaves anything behind', async ({ page }) => {
  const count = await countAll(page);
  await stage(page, 915, 412);
  // What is seen in each of them is made and handed over, as in play.
  await page.evaluate(() => {
    window.__stage.draw(true);
    // Time goes by in leaps here, for which the automatic choice would go down one day and not on another.
    window.__settings.set({ quality: 'medium' });
  });
  const counts: Counts[] = [];
  for (let n = 0; n < PAGE_ROUNDS; n++) {
    for (const screen of SCREENS) await show(page, screen);
    await page.evaluate(() => {
      window.__stage.fresh();
      window.__frames(30, 100);
    });
    counts.push(await count());
    console.log(`round ${n + 1}: ${tell(counts.at(-1)!)}`);
  }
  expect(grown(counts[0]!, counts.at(-1)!, WAVERS * (PAGE_ROUNDS - 1))).toEqual([]);
});

test('whatever is left behind on purpose is found, and named', async ({ page }) => {
  const count = await countAll(page);
  await stage(page, 915, 412);
  await page.locator('[data-act=play]').tap();
  await page.evaluate(() => window.__stage.draw(true));
  await madeAhead(page);
  const before = await count();
  expect(grown(before, await count(), WAVERS)).toEqual([]);
  await page.evaluate(() => {
    type Any = Record<string, never> & { constructor: new (...a: unknown[]) => Any };
    const { engine, sound } = window.__game as unknown as { engine: { scene: Any; camera: object; renderer: { render(scene: object, camera: object): void } }; sound: { ctx: AudioContext | null } };
    const left: unknown[] = ((window as unknown as { __left: unknown[] }).__left = []);
    // Drawn, and taken out of the picture without a word to the chip.
    const old = engine.scene as unknown as { traverse(f: (o: { isInstancedMesh?: true; geometry: { clone(): object }; material: object }) => void): void; add(o: object): void; remove(o: object): void };
    let batch: { geometry: { clone(): object }; material: object } | undefined;
    old.traverse((o) => void (o.isInstancedMesh && (batch ??= o)));
    const Batch = (batch as unknown as Any).constructor;
    for (const geometry of [batch!.geometry, batch!.geometry.clone()]) {
      const mesh = Object.assign(new Batch(geometry, batch!.material, 1), { frustumCulled: false });
      old.add(mesh);
      engine.renderer.render(engine.scene, engine.camera);
      old.remove(mesh);
    }
    window.addEventListener('resize', () => left.length);
    left.push(document.createElement('p'), Array.from({ length: 200_000 }, (_, i) => ({ i })));
    const ctx = sound.ctx ?? new AudioContext();
    const tone = ctx.createOscillator();
    tone.connect(ctx.destination);
    left.push(ctx, tone);
  });
  const found = grown(before, await count(), WAVERS).join('\n');
  for (const what of ['geometries', 'Buffer on the chip', 'VertexArray on the chip', 'nodes', 'listeners', 'audio', 'memory']) expect(found).toMatch(new RegExp(`^${what}: `, 'm'));
});
