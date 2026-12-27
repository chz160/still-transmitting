import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';

const budgets = JSON.parse(readFileSync('docs/budgets.json', 'utf8')) as Record<string, number>;

/** The parts of the preview build's debug hook that these tests use. Private members are fair game here: the tests pose exact scenes. */
interface Node { kind: string; x: number; y: number; tile: number }
interface Hook {
  play(): void;
  mode: string;
  sim: {
    area: { w: number; h: number; height: Int8Array; ground: Uint8Array; nodes: Node[]; nodeAt: Int32Array };
    state: { player: { x: number; y: number; prevX: number; prevY: number; facing: number }; kept: object[] };
  };
  engine: {
    cameraYaw: number;
    yaw: number;
    turn: number;
    swing: { from: number; t: number };
    dirty: boolean;
    settings: { quality: number };
    stats: { calls: number; triangles: number; textureBytes: number };
    focus: { set(x: number, y: number, z: number): void };
    terrain: { group: { visible: boolean }; update(...a: unknown[]): boolean; mat: object };
    props: { group: { visible: boolean }; mat: object };
    renderer: { properties: { get(m: object): { uniforms: { uCut: { value: { z: number } } } } }; domElement: HTMLCanvasElement };
    light(at: object): void;
    applyQuality(): void;
    rotate(by: 1 | -1): void;
    render(alpha: number, dt: number, target: null): void;
  };
}
declare global {
  interface Window {
    __game: Hook;
    pose(x: number, y: number, turn: number): void;
    /** Share of the player's outline that is really drawn, and how much of the area around them is bare background. */
    look(cutAway: boolean): { visible: number; sky: number };
  }
}

/** Starts a game, then holds it still so that every render call shows exactly the scene that was set up. */
async function hold(page: Page, quality: number): Promise<void> {
  await page.goto('/');
  await page.getByRole('button', { name: /play/i }).click();
  await page.evaluate((q) => {
    const g = window.__game;
    const e = g.engine;
    g.mode = 'paused';
    g.sim.state.kept.length = 0;
    e.settings.quality = q;
    e.applyQuality();
    window.pose = (x, y, turn) => {
      const a = g.sim.area;
      Object.assign(g.sim.state.player, { x, y, prevX: x, prevY: y, facing: 0.6 });
      e.turn = turn;
      e.swing = { from: Math.PI / 4 + (turn * Math.PI) / 2, t: 1 };
      e.terrain.update(a, x, y, 23, true);
      e.dirty = true;
      e.focus.set(x, a.height[Math.floor(y) * a.w + Math.floor(x)]! / 2 + 0.7, y);
      // The first settles the figure onto the ground, the second draws it there.
      e.render(1, 1, null);
      e.render(1, 0, null);
    };
    const light = e.light.bind(e);
    let cut = true;
    e.light = (at) => {
      light(at);
      if (cut) return;
      const u = e.renderer.properties.get(e.terrain.mat).uniforms;
      u.uCut.value.z = 1e6;
    };
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
    const SIZE = 130;
    const grab = () => {
      e.render(1, 0, null);
      const src = e.renderer.domElement;
      canvas.width = canvas.height = SIZE;
      ctx.drawImage(src, (src.width - SIZE) / 2, (src.height - SIZE) / 2, SIZE, SIZE, 0, 0, SIZE, SIZE);
      return ctx.getImageData(0, 0, SIZE, SIZE).data;
    };
    window.look = (cutAway) => {
      e.terrain.group.visible = e.props.group.visible = false;
      const alone = grab();
      e.terrain.group.visible = e.props.group.visible = true;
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

test('the turn button turns the camera', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: /play/i }).click();
  const yaw = () => page.evaluate(() => window.__game.engine.yaw);
  const before = await yaw();
  await page.getByRole('button', { name: /turn|rotate/i }).click();
  await expect.poll(yaw, { timeout: 20_000 }).toBeCloseTo(before + Math.PI / 2, 2);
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
