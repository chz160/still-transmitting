import { expect as base, test, type Page } from '@playwright/test';
import type { ItemId } from '../../src/data/items.ts';
import type { NodeKind } from '../../src/data/nodes.ts';
import type { Animal, Kept } from '../../src/sim/types.ts';
import { compare, holdFrames, holdMessages, ON_ISLAND, type TestWindow } from '../helpers/page.ts';

// Drawing in software can take seconds a frame on CI. Nothing here waits for real time: every frame is asked for.
const expect = base.configure({ timeout: 60_000 });
test.describe.configure({ timeout: 240_000 });

interface Item { node: { kind: NodeKind; tile: number; x: number; y: number } | null; standing: boolean }
/** The private parts that these tests pose or look at. */
interface Inside {
  react(events: object[]): void;
  sound: { log: string[] };
  engine: {
    marker: { group: { visible: boolean }; line: { visible: boolean }; brackets: { visible: boolean; position: { x: number; z: number } } };
    player: { group: { visible: boolean } };
    particles: { mesh: { visible: boolean; removeFromParent(): void }; bits: object[] };
    actors: { visible: boolean };
    bump: { x: number; y: number };
    focus: { set(x: number, y: number, z: number): void };
    props: { byTile: Map<number, Item>; falling: object[] };
    sun: { castShadow: boolean };
  };
}
declare const window: Window & TestWindow & {
  __in: Inside;
  /** Messages shown. */
  __said: string[];
  /** Vibrations asked for. */
  __buzz: (number | number[])[];
  /** Puts the player beside a lone node of a kind, with everything else gone, and returns its tile. */
  __beside(kind: NodeKind, turn?: number, gap?: number): number;
  /** Runs ticks, one a frame, with the world as the thumbs left it. */
  __tick(n: number): void;
  /** Draws frames in which no time passes in the simulation. */
  __still(n: number, ms?: number): void;
};

async function start(page: Page): Promise<void> {
  await holdFrames(page);
  await page.addInitScript(() => {
    window.__buzz = [];
    navigator.vibrate = (p) => {
      window.__buzz.push(p as number);
      return true;
    };
  });
  await page.goto('/');
  await page.evaluate(() => {
    const g = window.__game;
    window.__in = g as unknown as Inside;
    const clock = (g as unknown as { clock: { advance(s: number): number } }).clock;
    g.play();
    g.sim.state.kept.length = 0;
    g.engine.settings.quality = 0;
    g.engine.applyQuality();
    window.__tick = (n) => {
      clock.advance = () => 1;
      window.__frames(n, 1000 / 30);
    };
    window.__still = (n, ms = 100) => {
      clock.advance = () => 0;
      window.__frames(n, ms);
    };
    window.__beside = (kind, turn = 0, gap = 0.6) => {
      const { sim, engine } = g;
      const a = sim.area;
      const p = sim.state.player;
      const h = (x: number, y: number) => a.height[Math.floor(y) * a.w + Math.floor(x)]!;
      const d = ({ pine: 0.36, birch: 0.3, crate: 0.42, boulder: 0.48 }[kind as string] ?? 0) + gap;
      // From the side asked for if there is room, or else from another one.
      const at = [0, 1, 2, 3].flatMap((i) => a.nodes.filter((n) => n.kind === kind).map((n) => ({ n, ang: turn + (i * Math.PI) / 2 }))).map(({ n, ang }) => ({ n, ang, x: n.x + Math.cos(ang) * d, y: n.y + Math.sin(ang) * d }))
        .find(({ x, y }) => h(x, y) >= 2 && [0, 1, 2, 3, 4, 5, 6, 7].every((i) => Math.abs(h(x + Math.cos(i * 0.785), y + Math.sin(i * 0.785)) - h(x, y)) < 2))!;
      sim.state.nodes = { test: Object.fromEntries(a.nodes.filter((n) => n !== at.n).map((n) => [n.tile, { back: 1e9 }])) };
      Object.assign(p, { x: at.x, y: at.y, prevX: at.x, prevY: at.y, vx: 0, vy: 0, facing: at.ang + Math.PI, act: null, aim: null });
      window.__in.engine.focus.set(at.x, h(at.x, at.y) / 2 + 0.7, at.y);
      (engine as unknown as { dirty: boolean }).dirty = true;
      return at.n.tile;
    };
  });
}

const button = (page: Page) => page.locator('[data-b=action]');

/** What the button looks like right now. */
const face = (page: Page) =>
  button(page).evaluate((b) => ({ verb: (b as HTMLElement).dataset.verb, label: b.getAttribute('aria-label'), drawing: b.innerHTML, off: b.classList.contains('off') }));

/** The picture alone, without buttons or page. */
async function picture(page: Page): Promise<Buffer> {
  await page.evaluate(() => (window.__game.hud.root.style.opacity = '0'));
  const shot = await page.screenshot();
  await page.evaluate(() => (window.__game.hud.root.style.opacity = ''));
  return shot;
}

/** Puts a thumb on the context button, through the browser's own touch input. */
async function press(page: Page): Promise<() => Promise<void>> {
  const cdp = await page.context().newCDPSession(page);
  const b = (await button(page).boundingBox())!;
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: b.x + b.width / 2, y: b.y + b.height / 2, id: 1 }] });
  await expect(button(page)).toHaveClass(/down/);
  return async () => {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await expect(button(page)).not.toHaveClass(/down/);
  };
}

test('the button changes its picture and name with the target', async ({ page }) => {
  await start(page);
  const seen: Record<string, Awaited<ReturnType<typeof face>>> = {};
  const show = async (name: string) => {
    await page.evaluate(() => window.__still(3));
    return (seen[name] = await face(page));
  };
  const labels: Record<string, string> = { pine: 'Chop', fern: 'Gather', crate: 'Open' };
  for (const kind of ['pine', 'fern', 'crate'] as const) {
    await page.evaluate((k) => window.__beside(k), kind);
    expect(await show(kind)).toMatchObject({ verb: labels[kind]!.toLowerCase(), label: labels[kind], off: false });
  }
  await page.evaluate(() => window.__beside('boulder'));
  expect(await show('rock')).toMatchObject({ verb: 'mine', label: 'Mine: you need a pick', off: true });
  await page.evaluate(() => window.__game.sim.state.player.pack.push({ item: 'stonePick', n: 1 }));
  expect(await show('rock with a pick')).toMatchObject({ verb: 'mine', label: 'Mine', off: false });

  // At one tree: wood falls beside it, then a Kept steps up, then both are gone again.
  await page.evaluate(() => {
    window.__beside('pine');
    const s = window.__game.sim.state;
    s.drops.push({ id: 900, area: 'test', x: s.player.x + 0.9, y: s.player.y + 0.6, item: 'wood', n: 2, delay: 0 });
  });
  expect(await show('drop')).toMatchObject({ verb: 'pickup', label: 'Pick up' });
  await page.evaluate(() => {
    const s = window.__game.sim.state;
    const [x, y] = [s.player.x + 1.5, s.player.y];
    const foe: Kept = {
      id: 901, area: 'test', type: 'watcher', x, y, prevX: x, prevY: y, facing: Math.PI, vx: 0, vy: 0, hp: 45, mode: 'circle', t: 0, until: 9, next: 'circle',
      spin: 1, feint: false, bold: 0, chased: 0, route: [], plan: 0, stuck: 0, group: 0, dead: false, ward: 0, prey: 0, heard: null, quiet: 9, calls: 0, callIn: 0, grudge: 0,
    };
    s.kept.push(foe);
  });
  expect(await show('foe')).toMatchObject({ verb: 'attack', label: 'Attack' });
  // The picture is what the blow will come from, so it changes with what is held. A new weapon in the bag alone changes nothing.
  const hits = new Set<string>();
  for (const [weapon, item] of [[null, 'club'], ['club'], ['stoneAxe'], ['stonePick'], ['spear'], ['bow', 'arrow'], ['torch'], ['machete'], ['steelPick']] as [ItemId | null, ItemId?][]) {
    await page.evaluate(([weapon, item]) => {
      const p = window.__game.sim.state.player;
      p.weapon = weapon;
      p.pack = [weapon, item].flatMap((i) => (i ? [{ item: i, n: 1 }] : []));
    }, [weapon, item] as const);
    hits.add((await show(weapon ?? 'fists')).drawing);
    await expect(button(page)).toHaveAttribute('data-weapon', weapon ?? 'fist');
  }
  expect(hits.size).toBe(9);
  await page.evaluate(() => Object.assign(window.__game.sim.state.player, { weapon: 'bow', pack: [{ item: 'bow', n: 1 }] }));
  expect((await show('bow without arrows')).drawing).toBe(seen.fists!.drawing);
  // The axe strikes at someone or at a tree, and the two must not look alike.
  expect(seen.stoneAxe!.drawing).not.toBe(seen.pine!.drawing);
  await page.evaluate(() => Object.assign(window.__game.sim.state.player, { weapon: null, pack: [] }));
  await page.evaluate(() => (window.__game.sim.state.kept.length = window.__game.sim.state.drops.length = 0));
  expect(await show('pine again')).toEqual(seen.pine);
  await page.evaluate(() => (window.__game.sim.state.nodes.test = Object.fromEntries(window.__game.sim.area.nodes.map((n) => [n.tile, { back: 1e9 }]))));
  expect(await show('nothing')).toMatchObject({ verb: 'none', label: 'Nothing nearby' });
  // Every verb has a drawing of its own.
  const drawings = ['pine', 'fern', 'crate', 'rock', 'drop', 'foe', 'nothing'].map((k) => seen[k]!.drawing);
  expect(new Set(drawings).size).toBe(drawings.length);
});

/** Measures what the marker adds to the picture, by taking it away. */
async function mark(page: Page) {
  await page.evaluate(() => window.__still(8));
  const on = await picture(page);
  await page.evaluate(() => {
    window.__in.engine.marker.group.visible = false;
    window.__still(1, 0);
  });
  const off = await picture(page);
  await page.evaluate(() => (window.__in.engine.marker.group.visible = true));
  return page.evaluate(async (pair) => {
    const [x, y] = await Promise.all(pair.map(async (s) => {
      const map = await createImageBitmap(await (await fetch(`data:image/png;base64,${s}`)).blob());
      const c = new OffscreenCanvas(map.width, map.height).getContext('2d')!;
      c.drawImage(map, 0, 0);
      return c.getImageData(0, 0, map.width, map.height);
    }));
    const { width: w, height: h, data } = x!;
    const light = (d: Uint8ClampedArray, i: number) => d[i]! * 0.3 + d[i + 1]! * 0.59 + d[i + 2]! * 0.11;
    let [bright, dark, far] = [0, 0, 0];
    const red: { x: number; y: number }[] = [];
    const seen = new Uint8Array(w * h);
    for (let n = 0; n < w * h; n++) {
      const i = n * 4;
      const [px, py] = [n % w, Math.floor(n / w)];
      // Anything that the marker touched clearly.
      if ([0, 1, 2].some((k) => Math.abs(data[i + k]! - y!.data[i + k]!) > 24)) seen[n] = 1;
      if (Math.abs(light(data, i) - light(y!.data, i)) < 8) continue;
      const v = light(data, i);
      if (v > 215) bright++;
      if (v < 60) dark++;
      if (data[i]! > 200 && data[i + 2]! < 120 && data[i]! - y!.data[i + 1]! > 60) red.push({ x: px, y: py });
      if (Math.hypot(px - w / 2, py - h / 2) > 170) far++;
    }
    // Paint poured in at a corner of the screen gets everywhere except inside an unbroken line.
    let inside = seen.length - seen.reduce((a, b) => a + b, 0);
    const todo = [0];
    seen[0] = 1;
    while (todo.length) {
      const n = todo.pop()!;
      inside--;
      const px = n % w;
      for (const m of [px > 0 ? n - 1 : -1, px < w - 1 ? n + 1 : -1, n - w, n + w]) {
        if (m < 0 || m >= seen.length || seen[m]) continue;
        seen[m] = 1;
        todo.push(m);
      }
    }
    return { bright, dark, far, inside, red };
  }, [on.toString('base64'), off.toString('base64')]);
}

/** Puts the forest back around the player and holds the button on one node. */
const forest = (page: Page, tile: number) =>
  page.evaluate((t) => {
    const { sim, engine } = window.__game;
    sim.state.nodes = {};
    sim.state.player.aim = { on: 'node', id: t };
    (engine as unknown as { dirty: boolean }).dirty = true;
  }, tile);

test('the target is ringed in light and dark, on pale sand and among dark trees', async ({ page }) => {
  await start(page);
  for (const kind of ['pine', 'crate', 'driftwood', 'stones'] as const) {
    const tile = await page.evaluate((k) => window.__beside(k, k === 'pine' ? 0 : Math.PI / 2), kind);
    if (kind === 'pine') await forest(page, tile);
    const ring = await mark(page);
    // Both lines are really there, and nothing else on the screen changes.
    expect(ring.bright, kind).toBeGreaterThan(kind === 'stones' ? 25 : 60);
    expect(ring.dark, kind).toBeGreaterThan(kind === 'stones' ? 10 : 25);
    expect(ring.far, kind).toBe(0);
  }
});

test('the ring around a tree is whole in a forest, from whichever side', async ({ page }) => {
  await start(page);
  for (const side of [1, 3, 5, 7]) {
    // The camera looks from between two of these, so the tree is behind the player, beside, and in front, where it is cut away.
    const tile = await page.evaluate((k) => window.__beside('pine', (k * Math.PI) / 4), side);
    await forest(page, tile);
    const ring = await mark(page);
    expect(ring.inside, `side ${side}`).toBeGreaterThan(4000);
    expect(ring.far, `side ${side}`).toBe(0);
  }
});

/** Stands to the left of a tree, and says where things are on the ground that lie `away` metres behind the tree and `right` of it, as seen on the screen. */
const besideTree = (page: Page, away: number, right: number) =>
  page.evaluate(([a, r]) => {
    const { sim, engine } = window.__game;
    const [sin, cos] = [Math.sin(engine.cameraYaw), Math.cos(engine.cameraYaw)];
    const tile = window.__beside('pine', Math.atan2(sin, -cos));
    const n = sim.area.nodes.find((o) => o.tile === tile)!;
    return { tile, x: n.x - sin * a! + cos * r!, y: n.y - cos * a! - sin * r! };
  }, [away, right]);

test('a loose item is ringed, also behind a tree', async ({ page }) => {
  await start(page);
  for (const hidden of [false, true]) {
    const at = await besideTree(page, hidden ? 0.7 : -0.9, hidden ? 0.45 : 0);
    if (hidden) await forest(page, at.tile);
    await page.evaluate(({ x, y }) => (window.__game.sim.state.drops = [{ id: 900, area: 'test', x, y, item: 'wood', n: 2, delay: 0 }]), at);
    const ring = await mark(page);
    expect(await face(page)).toMatchObject({ verb: 'pickup' });
    expect(ring.inside, `hidden: ${hidden}`).toBeGreaterThan(120);
    expect(ring.inside, `hidden: ${hidden}`).toBeLessThan(2000);
    expect(ring.bright, `hidden: ${hidden}`).toBeGreaterThan(60);
    expect(ring.far, `hidden: ${hidden}`).toBe(0);
  }
});

test('at a pool with a bow in hand the button draws water, and shoots when the player turns to the deer', async ({ page }) => {
  await start(page);
  await page.evaluate(() => {
    const { sim } = window.__game;
    const a = sim.area;
    const p = sim.state.player;
    sim.state.nodes = { test: Object.fromEntries(a.nodes.map((n) => [n.tile, { back: 1e9 }])) };
    // On the bank, with the water to the west and ground to the east over which an arrow gets.
    const i = a.fresh.findIndex((f, t) => f === 1 && [1, 2, 3, 4, 5].every((d) => !a.fresh[t + d] && Math.abs(a.height[t + d]! - a.height[t + 1]!) < 2) && a.height[t + 1]! - a.height[t]! < 2);
    if (i < 0) throw new Error('no bank');
    const [x, y] = [(i % a.w) + 1.4, Math.floor(i / a.w) + 0.5];
    p.pack = [{ item: 'bow', n: 1 }, { item: 'arrow', n: 5 }];
    p.weapon = 'bow';
    Object.assign(p, { x, y, prevX: x, prevY: y, facing: Math.PI, act: null, aim: null });
    window.__in.engine.focus.set(x, a.height[i + 1]! / 2 + 0.7, y);
    const deer: Animal = {
      id: sim.id(), area: a.id, x: x + 4, y, prevX: x + 4, prevY: y, facing: 0, vx: 0, vy: 0, kind: 'deer', hp: 50, mode: 'feed', t: 0, until: 999, home: { x: x + 4, y }, from: null, fright: 'player',
      way: null, steer: 0, stuck: 0, nerve: 0, angry: 0, spares: 0, struck: false,
    };
    sim.state.animals = [deer];
    window.__tick(3);
  });
  expect((await face(page)).verb).toBe('fill');
  const up = await press(page);
  await page.evaluate(() => window.__tick(30));
  await up();
  expect(await page.evaluate(() => window.__game.sim.state.player.pack.map((s) => [s.item, s.n]))).toEqual([['bow', 1], ['arrow', 5], ['dirtyWater', 1]]);
  await page.evaluate(() => {
    const { sim } = window.__game;
    sim.state.player.facing = 0;
    // It may have looked up at the sound.
    Object.assign(sim.state.animals[0]!, { mode: 'feed', t: 0, until: 999 });
    window.__tick(3);
  });
  expect(await face(page)).toMatchObject({ verb: 'attack', off: false });
});

// The small map has no such corner.
test.describe('on the island', () => {
  test.use(ON_ISLAND);
  test('in the corner of a pool the marker stays on one bank while the facing trembles, and goes to the other when the player turns', async ({ page }) => {
    await start(page);
    const seen = await page.evaluate(() => {
      const { sim, engine } = window.__game;
      const a = sim.area;
      const p = sim.state.player;
      // Where the marker is can be read without a picture.
      engine.renderer.render = () => {};
      sim.state.nodes = { [a.id]: Object.fromEntries(a.nodes.map((n) => [n.tile, { back: 1e9 }])) };
      const step = (i: number, o: number) => Math.abs(a.height[i + o]! - a.height[i]!) < 2;
      // Dry ground with water beside it on two sides that meet.
      const [i, dx, dy] = [...a.fresh.keys()].flatMap((i) => [[i, 1, 1], [i, 1, -1], [i, -1, 1], [i, -1, -1]] as const)
        .find(([i, dx, dy]) => !a.fresh[i] && a.fresh[i + dx] && a.fresh[i + dy * a.w] && step(i, dx) && step(i, dy * a.w)) ?? [-1, 0, 0];
      if (i < 0) throw new Error('no corner');
      const [x, y] = [(i % a.w) + 0.5, Math.floor(i / a.w) + 0.5];
      Object.assign(p, { x, y, prevX: x, prevY: y, act: null, aim: null, facing: Math.atan2(dy, dx) });
      window.__in.engine.focus.set(x, a.height[i]! / 2 + 0.7, y);
      const { position } = window.__in.engine.marker.brackets;
      const look = (off: number) => {
        p.facing = Math.atan2(dy, dx) + off;
        window.__still(1);
        return `${position.x.toFixed(1)}, ${position.z.toFixed(1)}`;
      };
      look(0);
      return { trembling: Array.from({ length: 12 }, (_, k) => look(k % 2 ? 0.05 : -0.05)), turned: [look(-0.4), look(0.4)] };
    });
    expect(new Set(seen.trembling).size).toBe(1);
    expect(seen.turned[0]).not.toBe(seen.turned[1]);
    expect(seen.turned).toContain(seen.trembling[0]);
  });
});

test('an enemy stands in red brackets, also behind the player', async ({ page }) => {
  await start(page);
  for (const hidden of [false, true]) {
    const at = await besideTree(page, hidden ? 1.2 : -1, hidden ? -0.8 : 0.2);
    if (hidden) await forest(page, at.tile);
    await page.evaluate(({ x, y }) => {
      const foe: Kept = {
        id: 901, area: 'test', type: 'watcher', x, y, prevX: x, prevY: y, facing: Math.PI, vx: 0, vy: 0, hp: 45, mode: 'circle', t: 0, until: 9, next: 'circle',
        spin: 1, feint: false, bold: 0, chased: 0, route: [], plan: 0, stuck: 0, group: 0, dead: false, ward: 0, prey: 0, heard: null, quiet: 9, calls: 0, callIn: 0, grudge: 0,
      };
      window.__game.sim.state.kept = [foe];
    }, at);
    const { red, far } = await mark(page);
    expect(await face(page)).toMatchObject({ verb: 'attack' });
    expect(far).toBe(0);
    expect(red.length, `hidden: ${hidden}`).toBeGreaterThan(60);
    // All four corners: right, left, below and above on the screen.
    const mid = { x: red.reduce((a, r) => a + r.x, 0) / red.length, y: red.reduce((a, r) => a + r.y, 0) / red.length };
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
      expect(red.filter((r) => (r.x - mid.x) * dx + (r.y - mid.y) * dy > 10).length, `hidden: ${hidden}, corner ${dx}, ${dy}`).toBeGreaterThan(8);
    }
  }
});

test('a held thumb shakes the tree with every stroke, fells it and gathers the wood', async ({ page }) => {
  await start(page);
  const tile = await page.evaluate(() => {
    const t = window.__beside('pine', 0);
    window.__game.sim.state.player.pack.push({ item: 'stoneAxe', n: 1 });
    window.__still(20);
    return t;
  });
  const up = await press(page);

  // Everything that a stroke sets off, seen from outside: sound, vibration, chips and the camera's nudge.
  const strokes = await page.evaluate(() => {
    const { sim } = window.__game;
    const g = window.__in;
    const all: { sound: string[]; buzz: number; chips: number; nudge: number; swing: boolean }[] = [];
    for (let i = 0; i < 90 && all.length < 4; i++) {
      const [sounds, buzz, chips] = [g.sound.log.length, window.__buzz.length, g.engine.particles.bits.length];
      window.__tick(1);
      if (!sim.events.some((e) => e.type === 'nodeHit')) continue;
      all.push({
        sound: g.sound.log.slice(sounds), buzz: window.__buzz.length - buzz, chips: g.engine.particles.bits.length - chips,
        nudge: Math.hypot(g.engine.bump.x, g.engine.bump.y), swing: sim.state.player.act?.kind === 'chop',
      });
    }
    return all;
  });
  expect(strokes).toHaveLength(4);
  for (const s of strokes) {
    expect(s.sound).toContain('chop');
    expect(s.buzz).toBe(1);
    expect(s.chips).toBeGreaterThan(3);
    expect(s.nudge).toBeGreaterThan(0.03);
    expect(s.nudge).toBeLessThan(0.3);
    expect(s.swing).toBe(true);
  }
  // Now only the tree itself, so that nothing else can account for a change in the picture.
  const only = () =>
    page.evaluate(() => {
      const e = window.__in.engine;
      e.marker.group.visible = e.actors.visible = false;
      e.particles.mesh.removeFromParent();
      window.__game.engine.settings.shake = 0;
      e.bump.x = e.bump.y = 0;
      // Glints on the water come and go with this.
      Object.defineProperty(e, 'time', { get: () => 5, set: () => {} });
      window.__still(8);
    });
  await only();
  const calm = await picture(page);
  await page.evaluate(() => window.__still(1, 33));
  expect((await compare(page, calm, await picture(page))).changed).toBeLessThan(0.0005);
  // One more stroke, and the tree leans, then stands straight again.
  await page.evaluate((t) => {
    const { x, y } = window.__game.sim.area.nodes.find((n) => n.tile === t)!;
    // Through the same door as the game: an event, not the function itself.
    window.__game.engine.onEvents([{ type: 'nodeHit', node: t, kind: 'pine', x, y, dx: -1, dy: 0, weak: false }]);
    window.__still(1, 40);
  }, tile);
  const leaning = await compare(page, calm, await picture(page));
  expect(leaning.changed).toBeGreaterThan(0.004);
  await page.evaluate(() => window.__still(6, 80));
  expect((await compare(page, calm, await picture(page))).changed).toBeLessThan(0.0005);

  // The last stroke. The camera is held where it is, and so is the player's step.
  const fell = await page.evaluate(() => {
    const { sim } = window.__game;
    for (let i = 0; i < 60; i++) {
      window.__tick(1);
      if (sim.events.some((e) => e.type === 'nodeGone')) return true;
    }
    return false;
  });
  expect(fell).toBe(true);
  // The wood is on its way down, and that is what the thumb is on now.
  expect(await face(page)).toMatchObject({ verb: 'pickup' });
  await up();
  const thud = () => page.evaluate(() => ({ thud: window.__in.sound.log.includes('thud'), buzz: window.__buzz.length, falling: window.__in.engine.props.falling.length }));
  const before = await thud();
  expect(before).toMatchObject({ thud: false, falling: 1 });
  const frames: Buffer[] = [];
  for (const n of [4, 9, 6]) {
    await page.evaluate((k) => window.__still(k, 40), n);
    frames.push(await picture(page));
  }
  // It has landed by now, with a thud at that very moment and not before.
  expect(await thud()).toEqual({ thud: true, buzz: before.buzz + 1, falling: 1 });
  await page.evaluate(() => window.__still(10, 60));
  expect((await thud()).falling).toBe(0);
  const end = await picture(page);
  // Standing, tipping, lying and gone all look different.
  const looks = [calm, ...frames.slice(0, 2), end];
  for (let i = 0; i < looks.length; i++) for (let k = i + 1; k < looks.length; k++) expect((await compare(page, looks[i]!, looks[k]!)).changed, `${i} and ${k}`).toBeGreaterThan(0.006);

  // The thumb goes down again and everything comes to hand.
  const again = await press(page);
  await page.evaluate(() => window.__tick(40));
  await again();
  const got = await page.evaluate(() => ({ wood: window.__game.sim.state.player.pack.find((s) => s.item === 'wood')?.n ?? 0, left: window.__game.sim.state.drops.length }));
  expect(got.wood).toBeGreaterThanOrEqual(4);
  expect(got.left).toBe(0);
});

test('a tap on wood that is still coming down dims the button, and the wood comes to hand', async ({ page }) => {
  await start(page);
  await page.evaluate(() => {
    window.__beside('pine');
    window.__game.engine.render = () => {};
    const s = window.__game.sim.state;
    s.player.pack.length = 0;
    s.drops = [{ id: 900, area: 'test', x: s.player.x + 0.5, y: s.player.y + 0.5, item: 'wood', n: 3, delay: 0.5 }];
    window.__still(1);
  });
  expect(await face(page)).toMatchObject({ verb: 'pickup', label: 'Pick up', off: false });
  // A tap, through the browser, that is over long before the wood is down.
  const up = await press(page);
  await page.evaluate(() => window.__tick(2));
  await up();
  await page.evaluate(() => window.__tick(2));
  expect(await face(page)).toMatchObject({ verb: 'pickup', label: 'Pick up: as soon as it lands', off: true });
  const got = () => page.evaluate(() => [window.__game.sim.state.drops.length, window.__game.sim.state.player.pack.find((s) => s.item === 'wood')?.n ?? 0]);
  expect(await got()).toEqual([1, 0]);
  await page.evaluate(() => window.__tick(15));
  expect(await got()).toEqual([0, 3]);
  expect(await face(page)).toMatchObject({ verb: 'chop', off: false });
});

test('says once that the bag is full while a held thumb works on beside the wood', async ({ page }) => {
  await start(page);
  await page.evaluate(() => {
    window.__beside('pine');
    window.__game.engine.render = () => {};
    const s = window.__game.sim.state;
    s.player.pack = Array.from({ length: 14 }, () => ({ item: 'stone', n: 30 }));
    s.drops = [{ id: 900, area: 'test', x: s.player.x + 0.4, y: s.player.y + 0.4, item: 'wood', n: 3, delay: 0 }];
    window.__said = [];
    window.__game.hud.toast = (text) => void window.__said.push(text);
    window.__still(1);
  });
  expect(await face(page)).toMatchObject({ verb: 'chop' });
  const up = await press(page);
  await page.evaluate(() => window.__tick(60));
  await up();
  expect(await page.evaluate(() => [window.__said, window.__game.sim.state.player.pack.length])).toEqual([['Your bag is full'], 14]);
});

test('a crate opens, and what is left of it stays', async ({ page }) => {
  await start(page);
  const tile = await page.evaluate(() => {
    const t = window.__beside('crate', Math.PI / 2);
    window.__in.engine.actors.visible = false;
    window.__in.engine.marker.group.visible = false;
    window.__still(12);
    return t;
  });
  const shut = await picture(page);
  const up = await press(page);
  await page.evaluate(() => window.__tick(24));
  await up();
  expect(await page.evaluate(() => window.__in.sound.log)).toContain('open');
  await page.evaluate(() => {
    window.__game.sim.state.drops.length = 0;
    window.__still(30);
  });
  const open = await picture(page);
  expect((await compare(page, shut, open)).changed).toBeGreaterThan(0.001);
  // The remains are drawn: without them the picture is another one.
  await page.evaluate((t) => {
    const it = window.__in.engine.props.byTile.get(t) as unknown as { m: Float32Array };
    it.m.fill(0);
    (window.__game.engine as unknown as { props: { stale: boolean } }).props.stale = true;
    window.__still(1, 0);
  }, tile);
  expect((await compare(page, open, await picture(page))).changed).toBeGreaterThan(0.0008);
});

test('says once why nothing happens, however long the thumb stays down', async ({ page }) => {
  await start(page);
  await page.evaluate(() => {
    window.__beside('boulder');
    // No drawing: this is about words, and they must not have faded by the time that they are read.
    window.__game.engine.render = () => {};
    window.__still(1);
    window.__said = [];
    const { hud } = window.__game;
    const toast = hud.toast.bind(hud);
    hud.toast = (text) => {
      window.__said.push(text);
      toast(text);
    };
  });
  // Half a minute, on the clock that the messages go by.
  const hold = () =>
    page.evaluate(() => {
      const start = performance.now();
      for (let s = 1; s <= 30; s++) {
        performance.now = () => start + s * 1000;
        window.__tick(3);
      }
      return window.__said;
    });
  await holdMessages(page);
  const up = await press(page);
  expect(await hold()).toEqual(['You need a pick']);
  await expect(page.locator('.toast')).toHaveText('You need a pick');
  await up();
  await page.evaluate(() => window.__tick(1));
  // A new press asks again.
  const again = await press(page);
  expect(await hold()).toEqual(['You need a pick', 'You need a pick']);
  await again();
});


test('what was put down out of the bag stays there under a thumb that fells the tree beside it and under the feet, and a press takes it back (#172)', async ({ page }) => {
  await start(page);
  const cdp = await page.context().newCDPSession(page);
  const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', x = 0, y = 0) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y, id: 1 }] });
  await page.evaluate(() => {
    window.__beside('pine');
    window.__game.engine.render = () => {};
    Object.assign(window.__game.sim.state.player, { pack: [{ item: 'stoneAxe', n: 1 }, { item: 'stone', n: 9 }], weapon: null });
    window.__tick(2);
  });
  const now = () => page.evaluate(() => {
    const { player, drops } = window.__game.sim.state;
    const n = (item: string) => player.pack.reduce((all, s) => all + (s.item === item ? s.n : 0), 0);
    return { stone: n('stone'), wood: n('wood'), lies: drops.some((d) => d.item === 'stone') };
  });
  await page.locator('[data-b=bag]').tap();
  await page.locator('.tile[data-item=stone]').tap();
  await page.locator('.menu [data-do=drop]').tap();
  await page.locator('.menu [data-do=close]').tap();
  expect(await now()).toEqual({ stone: 0, wood: 0, lies: true });
  await page.evaluate(() => window.__tick(15));
  // The tree has the button, however near the stones lie, and the thumb stays on it until long after the tree is down.
  expect(await face(page)).toMatchObject({ verb: 'chop', label: 'Chop' });
  const up = await press(page);
  await page.evaluate(() => window.__tick(300));
  await up();
  const felled = await now();
  expect(felled).toMatchObject({ stone: 0, lies: true });
  expect(felled.wood).toBeGreaterThan(0);

  // Straight over them with the stick, to where they are a good step behind.
  const way = await page.evaluate(() => {
    const { sim, engine } = window.__game;
    const p = sim.state.player;
    const d = sim.state.drops.find((o) => o.item === 'stone')!;
    // From where there is room on both sides, which is along the way that the player has come.
    Object.assign(p, { x: d.x - 1.2 * Math.cos(p.facing), y: d.y - 1.2 * Math.sin(p.facing), vx: 0, vy: 0 });
    const { right, up } = engine.bearing(d.x, d.y);
    return { x: right / Math.hypot(right, up), y: -up / Math.hypot(right, up) };
  });
  await touch('touchStart', 160, 280);
  await touch('touchMove', 160 + way.x * 60, 280 + way.y * 60);
  let least = Infinity;
  for (let i = 0; i < 12; i++) {
    least = Math.min(least, await page.evaluate(() => {
      window.__tick(2);
      const { player: p, drops } = window.__game.sim.state;
      const d = drops.find((o) => o.item === 'stone');
      return d ? Math.hypot(d.x - p.x, d.y - p.y) : Infinity;
    }));
  }
  await touch('touchEnd');
  await page.evaluate(() => window.__tick(10));
  expect(least).toBeLessThan(0.5);
  expect(await now()).toMatchObject({ stone: 0, lies: true });

  // Beside them, with nothing else to do, the button says what it would take.
  await page.evaluate(() => {
    const { player: p, drops } = window.__game.sim.state;
    const d = drops.find((o) => o.item === 'stone')!;
    Object.assign(p, { x: d.x - 0.8 * Math.cos(p.facing), y: d.y - 0.8 * Math.sin(p.facing), vx: 0, vy: 0 });
    window.__tick(2);
  });
  expect(await face(page)).toMatchObject({ verb: 'pickup', label: 'Pick up 9 stone', off: false });
  await expect(page.locator('.tag')).toHaveText('Pick up 9');
  const again = await press(page);
  await page.evaluate(() => window.__tick(2));
  await again();
  expect(await now()).toMatchObject({ stone: 9, lies: false });
  await page.evaluate(() => window.__tick(1));
  await expect(page.locator('.tag')).toBeHidden();
});
