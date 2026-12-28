import { describe, expect, it } from 'vitest';
import { SIGHT } from '../../src/data/cues.ts';
import { DAY_SIGHT } from '../../src/data/light.ts';
import type { ItemId } from '../../src/data/items.ts';
import { NODES } from '../../src/data/nodes.ts';
import { newGame } from '../../src/sim/newGame.ts';
import { lineClear } from '../../src/sim/path.ts';
import { Rng } from '../../src/sim/rng.ts';
import type { Sim } from '../../src/sim/sim.ts';
import { pickTarget } from '../../src/sim/systems/context.ts';
import { spawnKept } from '../../src/sim/systems/kept.ts';
import { canHit } from '../../src/sim/systems/keptMove.ts';
import { inSight, sees } from '../../src/sim/systems/light.ts';
import { G } from '../../src/sim/world/area.ts';
import { until } from '../helpers/inputs.ts';

const NOON = 190;
const MIDNIGHT = 400;

function at(seconds: number, held: ItemId | null = null): Sim {
  const sim = newGame({ seed: 5, peaceful: true });
  sim.state.tick = (seconds - 40) * 30;
  if (held) {
    sim.state.player.pack.push({ item: held, n: 1 });
    sim.state.player.weapon = held;
  }
  return sim;
}

/** Fells everything but one node, or everything. */
function clear(sim: Sim, keep = -1): void {
  for (const n of sim.area.nodes) if (n.tile !== keep) sim.nodeChange('test', n.tile).back = 1e9;
}

function stand(sim: Sim, x: number, y: number): void {
  Object.assign(sim.state.player, { x, y, prevX: x, prevY: y });
}

/** Level ground with a tree in the middle, 9 m to each side of it. */
function glade(sim: Sim) {
  const a = sim.area;
  for (const n of a.nodes) {
    const h = a.height[n.tile]!;
    const row = Array.from({ length: 19 }, (_, i) => n.tile - 9 + i);
    if (n.kind === 'pine' && Math.floor(n.x) > 9 && Math.floor(n.x) < a.w - 10 && h >= 2 && row.every((t) => Math.abs(a.height[t]! - h) <= 1 && a.height[t - a.w]! <= h + 1 && a.height[t + a.w]! <= h + 1)) return n;
  }
  throw new Error('no tree on level ground');
}

describe('what the player sees of others', () => {
  it('ends with the light at night: 4 m with bare hands, 7 with a torch, and beside a fire however far away', () => {
    for (const [held, radius] of [[null, 4], ['torch', 7], ['lantern', 8.5]] as const) {
      const sim = at(MIDNIGHT, held);
      clear(sim);
      const { x, y } = sim.state.player;
      for (const a of [0, 1, 2, 3, 4, 5]) {
        const from = (d: number) => ({ x: x + Math.cos(a) * d, y: y + Math.sin(a) * d });
        expect(sees(sim, from(radius - 0.1)), `${held} at ${radius - 0.1}`).toBe(true);
        expect(sees(sim, from(radius + 0.1)), `${held} at ${radius + 0.1}`).toBe(false);
      }
      const far = { x, y: y - 14 };
      expect(sees(sim, far)).toBe(false);
      sim.lamps.push({ kind: 'campfire', area: 'test', x, y: y - 12 });
      expect(sees(sim, far)).toBe(true);
    }
  });

  it('never loses one that stands in the open by day, as far as the day reaches', () => {
    const sim = at(NOON);
    clear(sim);
    const p = sim.state.player;
    let far = 0;
    for (let y = 1; y < sim.area.h; y += 2) {
      for (let x = 1; x < sim.area.w; x += 2) {
        const d = Math.hypot(x - p.x, y - p.y);
        if (d >= DAY_SIGHT) continue;
        // The test island has no hill in between that would be high enough.
        expect(sees(sim, { x, y }), `${x}, ${y}`).toBe(true);
        if (d > 15) far++;
      }
    }
    expect(far).toBeGreaterThan(50);
  });

  it('is cut off by a trunk, by day too, and only right behind it', () => {
    const sim = at(NOON);
    const tree = glade(sim);
    clear(sim, tree.tile);
    for (const [near, off] of [[1, 5], [2, 6], [4, 4]] as const) {
      stand(sim, tree.x - near, tree.y);
      expect(sees(sim, { x: tree.x + off, y: tree.y }), `${near} m before the tree and ${off} behind`).toBe(false);
      // A step to the side and both are clear of it.
      const aside = ((near + off) / near) * (NODES.pine.radius + 0.05) + 0.5;
      expect(sees(sim, { x: tree.x + off, y: tree.y + aside })).toBe(true);
    }
    // A tree that somebody stands beside, as Watchers do, hides nobody.
    stand(sim, tree.x - 7, tree.y);
    expect(sees(sim, { x: tree.x + 1, y: tree.y + 0.7 })).toBe(true);
    // Felled, it hides nobody either.
    sim.nodeChange('test', tree.tile).back = 1e9;
    expect(sees(sim, { x: tree.x + 5, y: tree.y })).toBe(true);
  });

  it('is cut off by walls and by hills higher than both, but not by a ledge that one of the two stands on', () => {
    const sim = at(NOON);
    const tree = glade(sim);
    clear(sim);
    // A copy of the map, which all games share.
    const a = { ...sim.area, height: sim.area.height.slice(), ground: sim.area.ground.slice() };
    Object.defineProperty(sim, 'area', { value: a });
    const h = a.height[tree.tile]!;
    const column = (x: number, set: (tile: number) => void) => {
      for (let y = 0; y < a.h; y++) set(y * a.w + x);
    };
    const mid = Math.floor(tree.x);
    stand(sim, mid - 3.5, tree.y);
    const k = { x: mid + 4.5, y: tree.y };
    column(mid, (t) => (a.height[t] = h + 6));
    expect(sees(sim, k)).toBe(false);
    column(mid, (t) => (a.height[t] = h + 1));
    expect(sees(sim, k)).toBe(true);
    column(mid, (t) => (a.ground[t] = G.wall));
    expect(sees(sim, k)).toBe(false);
    column(mid, (t) => (a.ground[t] = G.grass));
    // Everything on that side lies high: each of them stands at an edge of the same ledge.
    for (let x = mid; x < a.w; x++) column(x, (t) => (a.height[t] = h + 5));
    expect(sees(sim, k)).toBe(true);
    const p = { ...sim.state.player };
    stand(sim, k.x, k.y);
    expect(sees(sim, p)).toBe(true);
  });

  it('is mutual, and nobody strikes from where they cannot be seen', () => {
    const sim = at(MIDNIGHT);
    const a = sim.area;
    const r = Rng.seeded(8);
    let clearViews = 0;
    let blows = 0;
    for (let i = 0; i < 40_000; i++) {
      const [x, y, turn] = [r.range(2, a.w - 2), r.range(2, a.h - 2), r.range(0, 6.28)];
      const d = r.range(0.6, 3.9);
      const k = { x: x + Math.cos(turn) * d, y: y + Math.sin(turn) * d };
      if (k.x < 1 || k.y < 1 || k.x > a.w - 1 || k.y > a.h - 1) continue;
      stand(sim, x, y);
      if (canHit(sim, a, k, sim.state.player)) blows++;
      else if (!lineClear(sim, a, k, sim.state.player, 'sight')) continue;
      clearViews++;
      expect(sees(sim, k), `${x}, ${y} from ${k.x}, ${k.y}`).toBe(true);
    }
    expect(blows).toBeGreaterThan(5000);
    expect(clearViews).toBeGreaterThan(blows);
  });

  it('works for anybody with a place, such as the animals that come with #26, and shrinks with the weather of #27', () => {
    const sim = at(NOON);
    clear(sim);
    const { x, y } = sim.state.player;
    sim.clearFor = 11;
    expect([sees(sim, { x, y: y - 10.9 }), sees(sim, { x, y: y - 11.1 })]).toEqual([true, false]);
    sim.state.tick = (MIDNIGHT - 40) * 30;
    expect([sees(sim, { x, y: y - 3.9 }), sees(sim, { x, y: y - 4.1 })]).toEqual([true, false]);
  });
});

it('the button never offers anyone that the player does not see, with any weapon', () => {
  const sim = at(MIDNIGHT, 'bow');
  sim.state.player.pack.push({ item: 'arrow', n: 9 });
  const a = sim.area;
  const r = Rng.seeded(3);
  const k = spawnKept(sim, 'watcher', 5, 5);
  let offered = 0;
  let withheld = 0;
  for (let i = 0; i < 8000; i++) {
    sim.state.tick = ((i % 2 ? MIDNIGHT : NOON) - 40) * 30;
    sim.state.player.weapon = i % 4 < 2 ? 'bow' : null;
    const [x, y, turn, d] = [r.range(8, a.w - 8), r.range(8, a.h - 8), r.range(0, 6.28), r.range(0.8, 7)];
    stand(sim, x, y);
    Object.assign(k, { x: x + Math.cos(turn) * d, y: y + Math.sin(turn) * d });
    const seen = sees(sim, k);
    if (pickTarget(sim)?.verb === 'attack') {
      offered++;
      expect(seen).toBe(true);
    } else if (!seen && inSight(sim, k.x, k.y)) withheld++;
  }
  expect(offered).toBeGreaterThan(500);
  expect(withheld).toBeGreaterThan(20);
});

it('by day a Watcher that watches is hardly ever out of sight, whatever it does', () => {
  let seen = 0;
  let all = 0;
  let longest = 0;
  for (let seed = 1; seed <= 6; seed++) {
    const sim = newGame({ seed });
    const p = sim.state.player;
    const k = sim.state.kept[0]!;
    let hidden = 0;
    until(sim, 50, () => {
      if (k.mode !== 'watch') return k.mode === 'circle';
      const d = Math.hypot(k.x - p.x, k.y - p.y);
      // On its way in it comes through the wood, and out of the picture.
      if (d > 9.5) return false;
      all++;
      if (sees(sim, k)) seen++;
      hidden = sees(sim, k) ? 0 : hidden + 1 / 30;
      longest = Math.max(longest, hidden);
      return false;
    }, (s) => ({ move: Math.floor(s.seconds / 4) % 3 === 1 ? { x: Math.cos(seed + s.seconds) * 0.5, y: Math.sin(seed * 2) * 0.5 } : { x: 0, y: 0 } }));
  }
  console.log(`a Watcher at its post by day is seen ${((100 * seen) / all).toFixed(1)}% of the time; longest gap ${longest.toFixed(1)} s, of which the picture bridges ${SIGHT.linger}`);
  expect(all).toBeGreaterThan(1500);
  expect(seen / all).toBeGreaterThan(0.93);
});
