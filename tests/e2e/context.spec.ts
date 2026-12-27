import { expect as base, test, type Page } from '@playwright/test';
import type { NodeKind } from '../../src/data/nodes.ts';
import type { Kept } from '../../src/sim/types.ts';
import { compare, holdFrames, type TestWindow } from '../helpers/page.ts';

// Drawing in software can take seconds a frame on CI. Nothing here waits for real time: every frame is asked for.
const expect = base.configure({ timeout: 60_000 });
test.describe.configure({ timeout: 240_000 });

interface Item { node: { kind: NodeKind; tile: number; x: number; y: number } | null; standing: boolean }
/** The private parts that these tests pose or look at. */
interface Inside {
  react(events: object[]): void;
  sound: { log: string[] };
  engine: {
    marker: { group: { visible: boolean }; line: { visible: boolean }; brackets: { visible: boolean } };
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
      spin: 1, feint: false, bold: 0, chased: 0, route: [], plan: 0, stuck: 0,
    };
    s.kept.push(foe);
  });
  expect(await show('foe')).toMatchObject({ verb: 'attack', label: 'Attack' });
  await page.evaluate(() => (window.__game.sim.state.kept.length = window.__game.sim.state.drops.length = 0));
  expect(await show('pine again')).toEqual(seen.pine);
  await page.evaluate(() => (window.__game.sim.state.nodes.test = Object.fromEntries(window.__game.sim.area.nodes.map((n) => [n.tile, { back: 1e9 }]))));
  expect(await show('nothing')).toMatchObject({ verb: 'none', label: 'Nothing nearby' });
  // Every verb has a drawing of its own.
  const drawings = ['pine', 'fern', 'crate', 'rock', 'drop', 'foe', 'nothing'].map((k) => seen[k]!.drawing);
  expect(new Set(drawings).size).toBe(drawings.length);
});

test('the target is ringed in light and dark, on pale sand and among dark trees', async ({ page }) => {
  await start(page);
  for (const kind of ['pine', 'crate', 'driftwood', 'stones'] as const) {
    await page.evaluate((k) => {
      window.__beside(k, k === 'pine' ? 0 : Math.PI / 2);
      if (k === 'pine') {
        // A real forest around it.
        window.__game.sim.state.nodes = {};
        (window.__game.engine as unknown as { dirty: boolean }).dirty = true;
      }
      window.__still(8);
    }, kind);
    const on = await picture(page);
    await page.evaluate(() => {
      window.__in.engine.marker.group.visible = false;
      window.__still(1, 0);
    });
    const off = await picture(page);
    await page.evaluate(() => (window.__in.engine.marker.group.visible = true));
    const ring = await page.evaluate(async (pair) => {
      const [x, y] = await Promise.all(pair.map(async (s) => {
        const map = await createImageBitmap(await (await fetch(`data:image/png;base64,${s}`)).blob());
        const c = new OffscreenCanvas(map.width, map.height).getContext('2d')!;
        c.drawImage(map, 0, 0);
        return c.getImageData(0, 0, map.width, map.height);
      }));
      const light = (d: Uint8ClampedArray, i: number) => d[i]! * 0.3 + d[i + 1]! * 0.59 + d[i + 2]! * 0.11;
      let [bright, dark, far] = [0, 0, 0];
      for (let i = 0; i < x!.data.length; i += 4) {
        if (Math.abs(light(x!.data, i) - light(y!.data, i)) < 8) continue;
        const v = light(x!.data, i);
        if (v > 215) bright++;
        if (v < 60) dark++;
        const [px, py] = [(i / 4) % x!.width, Math.floor(i / 4 / x!.width)];
        if (Math.hypot(px - x!.width / 2, py - x!.height / 2) > 170) far++;
      }
      return { bright, dark, far };
    }, [on.toString('base64'), off.toString('base64')]);
    // Both lines are really there, and nothing else on the screen changes.
    expect(ring.bright, kind).toBeGreaterThan(kind === 'stones' ? 25 : 60);
    expect(ring.dark, kind).toBeGreaterThan(kind === 'stones' ? 10 : 25);
    expect(ring.far, kind).toBe(0);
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
  });
  const up = await press(page);
  await page.evaluate(() => window.__tick(30));
  await expect(page.locator('.toast')).toHaveText(['You need a pick']);
  await up();
});

