import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { waitForGame, playNew } from '../helpers/page.ts';

const budgets = JSON.parse(readFileSync('docs/budgets.json', 'utf8')) as Record<string, number>;

/** The parts of the preview build's debug hook that these tests use. Private members are fair game here: the tests pose exact scenes. */
interface Node { kind: string; x: number; y: number; tile: number }
interface Kept { id: number; hp: number; type: string; x: number; y: number; prevX: number; prevY: number; facing: number; mode: string; t: number; until: number }
interface Person { group: { visible: boolean }; figure: { bones: { rotation: { x: number } }[] } }
interface Hook {
  play(): void;
  mode: string;
  sim: {
    area: { w: number; h: number; height: Int8Array; ground: Uint8Array; nodes: Node[]; nodeAt: Int32Array };
    events: object[];
    state: { player: { x: number; y: number; prevX: number; prevY: number; facing: number; hp: number }; kept: Kept[] };
    step(input: object): void;
  };
  engine: {
    cameraYaw: number;
    yaw: number;
    swing: { jump(quarters: number): void };
    player: Person;
    kept: Map<number, Person>;
    onEvents(events: object[]): void;
    dirty: boolean;
    settings: { quality: number };
    stats: { calls: number; triangles: number; textureBytes: number };
    focus: { set(x: number, y: number, z: number): void };
    terrain: { group: { visible: boolean }; chunks: Map<number, object>; update(...a: unknown[]): boolean; mat: object };
    props: { group: { visible: boolean; removeFromParent(): void }; mat: object };
    renderer: { properties: { get(m: object): { uniforms: { uCut: { value: { z: number } }; uFoes: { value: { w: number }[] } } } }; domElement: HTMLCanvasElement };
    light(at: object): void;
    applyQuality(): void;
    rotate(by: 1 | -1): void;
    render(alpha: number, dt: number, target: null): void;
  };
}
// Not on the global type: other tests describe the same hook in their own way.
declare const window: Window & {
  __game: Hook;
  /** Runs the game's own loop for some frames, a number of milliseconds apart. */
  advance(count: number, ms: number): void;
  pose(x: number, y: number, turn: number): void;
  /** Puts the Watcher somewhere around the player, by steps to the right on the screen and toward the camera. */
  enemy(right: number, near: number, mode: string): void;
  /** Share of someone's outline that is really drawn, and how much of the area around the player is bare background. */
  look(cutAway: boolean, who?: 'player' | 'kept'): { visible: number; sky: number };
};

/**
 * Starts a game that only moves on when a test calls `advance`. Drawing in software takes most of a slow machine, so frames that no
 * test looks at would use up its time.
 */
async function start(page: Page): Promise<void> {
  waitForGame(page);
  await page.addInitScript(() => {
    let next: FrameRequestCallback = () => {};
    let now = 0;
    // The first one only waits for the title to be painted. The game is built after it.
    const real = window.requestAnimationFrame.bind(window);
    let first = true;
    window.requestAnimationFrame = (f) => {
      if (first) {
        first = false;
        return real(f);
      }
      next = f;
      return 1;
    };
    window.advance = (count, ms) => {
      while (count-- > 0) next((now += ms));
    };
    // By this name the helpers know that frames are held.
    Object.assign(window, { __frames: window.advance });
  });
  await page.goto('/');
  await playNew(page);
}

/** Starts a game, then holds it still so that every render call shows exactly the scene that was set up. */
async function hold(page: Page, quality: number): Promise<void> {
  await start(page);
  await page.evaluate((q) => {
    const g = window.__game;
    const e = g.engine;
    g.mode = 'paused';
    const foe = g.sim.state.kept.pop()!;
    e.settings.quality = q;
    e.applyQuality();
    window.pose = (x, y, turn) => {
      const a = g.sim.area;
      Object.assign(g.sim.state.player, { x, y, prevX: x, prevY: y, facing: 0.6 });
      e.swing.jump(turn);
      e.terrain.update(a, x, y, 23, true);
      e.dirty = true;
      e.focus.set(x, a.height[Math.floor(y) * a.w + Math.floor(x)]! / 2 + 0.7, y);
      g.sim.state.kept.length = 0;
      settle();
    };
    // The first settles the figure onto the ground, the second draws it there.
    const settle = () => {
      e.render(1, 1, null);
      e.render(1, 0, null);
    };
    window.enemy = (right, near, mode) => {
      const p = g.sim.state.player;
      const s = Math.sin(e.cameraYaw);
      const c = Math.cos(e.cameraYaw);
      const x = p.x + right * c + near * s;
      const y = p.y - right * s + near * c;
      Object.assign(foe, { x, y, prevX: x, prevY: y, facing: Math.atan2(p.y - y, p.x - x), mode, t: 0.3 });
      g.sim.state.kept = [foe];
      settle();
    };
    const light = e.light.bind(e);
    let cut = true;
    e.light = (at) => {
      light(at);
      if (cut) return;
      const u = e.renderer.properties.get(e.terrain.mat).uniforms;
      u.uCut.value.z = 1e6;
      for (const v of u.uFoes.value) v.w = 0;
    };
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
    const SIZE = 150;
    const grab = () => {
      e.render(1, 0, null);
      const src = e.renderer.domElement;
      canvas.width = canvas.height = SIZE;
      // Whole pixels, or the copy would blend each one with its neighbours.
      ctx.drawImage(src, (src.width - SIZE) >> 1, (src.height - SIZE) >> 1, SIZE, SIZE, 0, 0, SIZE, SIZE);
      return ctx.getImageData(0, 0, SIZE, SIZE).data;
    };
    window.look = (cutAway, who = 'player') => {
      const [k] = e.kept.values();
      const other = who === 'player' ? k : e.player;
      // Uncut, so that a Kept is whole here even where it covers the player.
      cut = false;
      e.terrain.group.visible = e.props.group.visible = false;
      if (other) other.group.visible = false;
      const alone = grab();
      e.terrain.group.visible = e.props.group.visible = true;
      if (other) other.group.visible = true;
      cut = cutAway;
      const scene = grab();
      cut = true;
      const same = (a: Uint8ClampedArray, i: number, b: Uint8ClampedArray, j: number) => Math.abs(a[i]! - b[j]!) + Math.abs(a[i + 1]! - b[j + 1]!) + Math.abs(a[i + 2]! - b[j + 2]!) < 12;
      let body = 0;
      let shown = 0;
      let sky = 0;
      for (let i = 0; i < alone.length; i += 4) {
        // With the world hidden, the corner is plain background.
        if (same(alone, i, alone, 0)) {
          if (same(scene, i, alone, 0)) sky++;
          continue;
        }
        // Edge pixels blend with whatever is behind them, so only the inside of the outline counts.
        if ([-4, 4, -4 * SIZE, 4 * SIZE].some((d) => same(alone, i + d, alone, 0))) continue;
        body++;
        if (same(alone, i, scene, i)) shown++;
      }
      return { visible: shown / body, sky: sky / (alone.length / 4) };
    };
  }, quality);
}

test('the camera turns a quarter at a time, smoothly, around the player', async ({ page }) => {
  await hold(page, 0);
  const turned = await page.evaluate(() => {
    const e = window.__game.engine;
    const p = window.__game.sim.state.player;
    window.pose(p.x, p.y, 0);
    const from = e.cameraYaw;
    e.rotate(1);
    const target = e.cameraYaw;
    const yaws = [e.yaw];
    for (let i = 0; i < 40; i++) {
      e.render(1, 1 / 60, null);
      yaws.push(e.yaw);
    }
    return { from, target, yaws, seen: window.look(true).visible };
  });
  expect(turned.target - turned.from).toBeCloseTo(Math.PI / 2);
  const steps = turned.yaws.slice(1).map((y, i) => y - turned.yaws[i]!);
  expect(Math.min(...steps)).toBeGreaterThanOrEqual(-1e-6);
  // No jump: a cut or a sudden start would show up as one large step.
  expect(Math.max(...steps)).toBeLessThan(0.15);
  expect(steps[0]).toBeLessThan(0.03);
  expect(steps.filter((s) => s > 0.01).length).toBeGreaterThan(12);
  expect(turned.yaws.at(-1)).toBeCloseTo(turned.target, 3);
  expect(turned.seen).toBeGreaterThan(0.85);
});

test('three quick taps turn the camera three quarters of the way round, never backwards', async ({ page }) => {
  await hold(page, 0);
  const turned = await page.evaluate(() => {
    const e = window.__game.engine;
    const p = window.__game.sim.state.player;
    window.pose(p.x, p.y, 0);
    const from = e.yaw;
    const yaws = [from];
    for (let i = 0; i < 70; i++) {
      if (i < 24 && i % 8 === 0) e.rotate(1);
      e.render(1, 1 / 60, null);
      yaws.push(e.yaw);
    }
    return { from, target: e.cameraYaw, yaws };
  });
  expect(turned.target - turned.from).toBeCloseTo(Math.PI * 1.5);
  expect(turned.yaws.at(-1)).toBeCloseTo(turned.target, 3);
  expect(Math.min(...turned.yaws.slice(1).map((y, i) => y - turned.yaws[i]!))).toBeGreaterThanOrEqual(-1e-6);
});

test('the turn button turns the camera', async ({ page }) => {
  await start(page);
  const yaw = () =>
    page.evaluate(() => {
      window.advance(12, 50);
      return window.__game.engine.yaw;
    });
  const before = await yaw();
  await page.getByRole('button', { name: /turn|rotate/i }).click();
  expect(await yaw()).toBeCloseTo(before + Math.PI / 2, 2);
});

/** Places directly behind something, seen from a camera direction. */
const spots = (page: Page, what: 'tree' | 'cliff', turn: number) =>
  page.evaluate(
    ([what, turn]) => {
      const a = window.__game.sim.area;
      const yaw = Math.PI / 4 + (turn * Math.PI) / 2;
      const dx = Math.sign(Math.sin(yaw));
      const dy = Math.sign(Math.cos(yaw));
      const h = (x: number, y: number) => a.height[Math.floor(y) * a.w + Math.floor(x)]!;
      const free = (x: number, y: number) => h(x, y) >= 2 && a.nodeAt[Math.floor(y) * a.w + Math.floor(x)]! < 0;
      const out: [number, number][] = [];
      if (what === 'tree') {
        for (const n of a.nodes) {
          const x = n.x - dx * 0.95;
          const y = n.y - dy * 0.95;
          if (n.kind === 'pine' && free(x, y) && h(n.x, n.y) === h(x, y)) out.push([x, y]);
        }
      } else {
        for (let y = 4; y < a.h - 4; y++) for (let x = 4; x < a.w - 4; x++) if (free(x, y) && h(x + dx, y + dy) - h(x, y) >= 3 && Math.min(h(x + dx, y), h(x, y + dy)) >= h(x, y)) out.push([x + 0.5, y + 0.5]);
      }
      return out.slice(0, 4);
    },
    [what, turn] as const,
  );

for (const what of ['tree', 'cliff'] as const) {
  test(`a ${what} in front of the player is cut away in every direction`, async ({ page }) => {
    await hold(page, 0);
    for (let turn = 0; turn < 4; turn++) {
      const found = await spots(page, what, turn);
      expect(found.length, `places behind a ${what}, direction ${turn}`).toBeGreaterThan(0);
      let covered = 1;
      for (const [x, y] of found) {
        const seen = await page.evaluate(([x, y, turn]) => {
          window.pose(x, y, turn);
          return { without: window.look(false), with: window.look(true) };
        }, [x, y, turn] as const);
        const where = `${what} at ${x.toFixed(1)}, ${y.toFixed(1)}, direction ${turn}`;
        covered = Math.min(covered, seen.without.visible);
        // Low foliage and ledges may still touch the boots.
        expect(seen.with.visible, where).toBeGreaterThan(0.85);
        // The opening must show ground, not a hole through the world.
        expect(seen.with.sky, where).toBeLessThan(0.002);
      }
      // Proves that there was something to cut away.
      expect(covered, `most covered place, direction ${turn}`).toBeLessThan(0.55);
    }
  });
}

test('a Kept in front of the player hides neither of them', async ({ page }) => {
  await hold(page, 0);
  const seen = await page.evaluate(() => {
    const { sim, engine } = window.__game;
    const a = sim.area;
    // Level ground with nothing on it, so that only the two people can cover each other.
    engine.props.group.removeFromParent();
    const level = (x: number, y: number) => {
      const h = a.height[y * a.w + x]!;
      for (let j = -4; j <= 4; j++) for (let i = -4; i <= 4; i++) if (h < 2 || a.height[(y + j) * a.w + x + i] !== h) return false;
      return true;
    };
    const free: [number, number][] = [];
    for (let y = 6; y < a.h - 6; y++) for (let x = 6; x < a.w - 6; x++) if (level(x, y)) free.push([x + 0.5, y + 0.5]);
    const [x, y] = free[Math.floor(free.length / 2)]!;
    return [0, 1, 2, 3].flatMap((turn) =>
      (['circle', 'strike'] as const).flatMap((mode) =>
        ([[0, 0.7], [0, 1.2], [0.45, 0.9], [-0.45, 0.9], [1.1, 0.8]] as const).map(([right, near]) => {
          window.pose(x, y, turn);
          window.enemy(right, near, mode);
          return { turn, mode, right, near, player: window.look(true).visible, kept: window.look(true, 'kept').visible, uncut: window.look(false).visible };
        }),
      ),
    );
  });
  for (const s of seen) {
    const where = `${s.mode}, ${s.right} right, ${s.near} nearer, direction ${s.turn}`;
    const aside = Math.abs(s.right) > 1;
    // The player's own head and shoulders stay clear, and the rest shows through. Most of the Kept is always there.
    expect(s.player, where).toBeGreaterThan(aside ? 0.9 : 0.35);
    expect(s.kept, where).toBeGreaterThan(aside ? 0.9 : 0.7);
    if (s.uncut < 0.5) expect(s.player, where).toBeGreaterThan(s.uncut + 0.1);
  }
});

test('a tree does not hide a Kept that is about to strike', async ({ page }) => {
  await hold(page, 0);
  for (let turn = 0; turn < 4; turn++) {
    let covered = 1;
    for (const [x, y] of await spots(page, 'tree', turn)) {
      const seen = await page.evaluate(([x, y, turn]) => {
        // The Kept is right behind the tree. The player is beside it, too far for their own opening to help.
        const yaw = Math.PI / 4 + (turn * Math.PI) / 2;
        const px = x - 1.5 * Math.cos(yaw);
        const py = y + 1.5 * Math.sin(yaw);
        const a = window.__game.sim.area;
        const h = (x: number, y: number) => a.height[Math.floor(y) * a.w + Math.floor(x)];
        // Nobody can stand inside another tree, and from in there they would not see the Kept.
        if (h(px, py) !== h(x, y) || a.nodes.some((n) => Math.hypot(n.x - px, n.y - py) < 0.4)) return null;
        window.pose(px, py, turn);
        window.enemy(1.5, 0, 'circle');
        const before = window.look(true, 'kept');
        window.enemy(1.5, 0, 'strike');
        return { before, strike: window.look(true, 'kept') };
      }, [x, y, turn] as const);
      if (!seen) continue;
      const where = `tree at ${x.toFixed(1)}, ${y.toFixed(1)}, direction ${turn}`;
      // The ground is not opened here, so a ledge may still cover the shins. The raised arms are what counts.
      expect(seen.strike.visible, where).toBeGreaterThan(0.8);
      expect(seen.strike.sky, where).toBeLessThan(0.002);
      covered = Math.min(covered, seen.before.visible);
    }
    expect(covered, `most covered Kept, direction ${turn}`).toBeLessThan(0.5);
  }
});

test('people move as the game says: they walk, wind up, and rock back when hit', async ({ page }) => {
  await hold(page, 0);
  const seen = await page.evaluate(() => {
    const { sim, engine } = window.__game;
    const p = sim.state.player;
    window.pose(p.x, p.y, 0);
    window.enemy(0, 5, 'charge');
    const foe = sim.state.kept[0]!;
    Object.assign(foe, { until: 9, t: 0 });
    const turnOf = (b: Person, bone: number) => b.figure.bones[bone]!.rotation.x;
    const out = { walk: [] as number[], charge: [] as number[], arms: [] as number[], hurt: [] as number[], bent: 0, struck: 9 };
    let hit = -1;
    for (let i = 0; i < 90 && (hit < 0 || i < hit + 6); i++) {
      sim.step({ move: { x: i < 20 ? -0.8 : 0, y: 0 }, action: false, dodge: false, quick: false, commands: [] });
      engine.onEvents(sim.events);
      engine.render(1, 1 / 30, null);
      const view = engine.kept.get(foe.id)!;
      if (i < 20) out.walk.push(turnOf(engine.player, 5));
      if (foe.mode === 'charge') out.charge.push(turnOf(view, 5));
      if (foe.mode === 'strike') out.arms.push(turnOf(view, 4));
      if (hit < 0 && p.hp < 100) hit = i;
      if (hit >= 0) out.hurt.push(turnOf(engine.player, 1));
    }
    // Now the player hits back, with bare hands. The Kept is bent forward until the blow lands.
    window.enemy(0, 1, 'recover');
    Object.assign(foe, { until: 9, t: 0 });
    const full = foe.hp;
    for (let i = 0; i < 60; i++) {
      sim.step({ move: { x: 0, y: 0 }, action: true, dodge: false, quick: false, commands: [] });
      engine.onEvents(sim.events);
      engine.render(1, 1 / 30, null);
      const body = turnOf(engine.kept.get(foe.id)!, 1);
      if (foe.hp < full) {
        out.struck = body;
        break;
      }
      out.bent = body;
    }
    return out;
  });
  const spread = (n: number[]) => Math.max(...n) - Math.min(...n);
  for (const legs of [seen.walk, seen.charge]) {
    expect(spread(legs)).toBeGreaterThan(0.8);
    expect(Math.max(...legs)).toBeGreaterThan(0.2);
  }
  expect(Math.min(...seen.arms)).toBeLessThan(-2.4);
  expect(Math.min(...seen.hurt)).toBeLessThan(-0.2);
  expect(seen.struck).toBeLessThan(seen.bent - 0.3);
});

test('the next survivor stands on finished ground', async ({ page }) => {
  await start(page);
  const first = await page.evaluate(() => {
    const g = window.__game;
    const { player, kept } = g.sim.state;
    window.advance(1, 16);
    const ground = g.engine.terrain.chunks.size;
    // The last defeat. The first one leads somewhere else.
    Object.assign(player, { hp: 3, captured: true });
    Object.assign(kept[0]!, { x: player.x + 1.2, y: player.y, prevX: player.x + 1.2, prevY: player.y, mode: 'charge', t: 0, until: 9 });
    for (let i = 0; i < 60 && player.hp > 0; i++) window.advance(1, 100);
    return { ground, hp: player.hp };
  });
  expect(first.hp).toBe(0);
  expect(first.ground).toBeGreaterThan(6);
  // The fall is shown first, in play time.
  await page.evaluate(() => window.advance(20, 100));
  await page.getByRole('button', { name: 'Next survivor' }).tap();
  const again = await page.evaluate(() => {
    const g = window.__game;
    const { terrain } = g.engine as unknown as { terrain: { chunks: Map<unknown, unknown>; waiting: boolean } };
    window.advance(1, 16);
    const { hp } = g.sim.state.player;
    const now = { ground: terrain.chunks.size, waiting: terrain.waiting };
    // Another shore has another number of pieces of ground around it. All of them are there from the first frame, so none is added while nobody moves.
    window.advance(40, 100);
    return { now, then: { ground: terrain.chunks.size, waiting: false }, hp };
  });
  expect(again.hp).toBe(100);
  expect(again.now).toEqual(again.then);
  expect(again.now.ground).toBeGreaterThan(3);
});

test('dense forest stays far inside the drawing budget at the highest quality', async ({ page }) => {
  await hold(page, 3);
  const costs = await page.evaluate(() => {
    const { sim, engine } = window.__game;
    const a = sim.area;
    let best = { n: -1, x: 0, y: 0 };
    for (let y = 12; y < a.h - 12; y++) {
      for (let x = 12; x < a.w - 12; x++) {
        if (a.nodeAt[y * a.w + x]! >= 0 || a.height[y * a.w + x]! < 2) continue;
        const n = a.nodes.filter((k) => k.kind === 'pine' && Math.hypot(k.x - x, k.y - y) < 11).length;
        if (n > best.n) best = { n, x: x + 0.5, y: y + 0.5 };
      }
    }
    return [0, 1, 2, 3].map((turn) => {
      window.pose(best.x, best.y, turn);
      return { ...engine.stats, trees: best.n };
    });
  });
  for (const c of costs) {
    console.log(`forest: ${c.triangles} triangles, ${c.calls} calls`);
    expect(c.trees).toBeGreaterThan(25);
    // Shadows on, or this would measure half the work.
    expect(c.triangles).toBeGreaterThan(20_000);
    // Leaves room for structures, enemies and effects.
    expect(c.triangles).toBeLessThan(Math.min(220_000, budgets.triangles!));
    expect(c.calls).toBeLessThan(budgets.drawCalls! * 0.6);
    expect(c.textureBytes).toBeLessThan(budgets.textureBytes!);
  }
});
