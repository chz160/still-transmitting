import { describe, expect, it } from 'vitest';
import { SIGHT } from '../../src/data/cues.ts';
import { DAY_SIGHT } from '../../src/data/light.ts';
import type { ItemId } from '../../src/data/items.ts';
import { NODES } from '../../src/data/nodes.ts';
import { REGION_IDS } from '../../src/data/regions.ts';
import { STRUCTURE_IDS, STRUCTURES } from '../../src/data/structures.ts';
import { newGame } from '../../src/sim/newGame.ts';
import { lineClear } from '../../src/sim/path.ts';
import { Rng } from '../../src/sim/rng.ts';
import type { Sim } from '../../src/sim/sim.ts';
import { pickTarget } from '../../src/sim/systems/context.ts';
import { spawnKept } from '../../src/sim/systems/kept.ts';
import { arrive } from '../../src/sim/systems/keptArrive.ts';
import { canHit, offRing } from '../../src/sim/systems/keptMove.ts';
import { dismantle } from '../../src/sim/systems/build.ts';
import { inSight, sees } from '../../src/sim/systems/light.ts';
import { hurtStructure, seesPlace } from '../../src/sim/systems/structures.ts';
import { G } from '../../src/sim/world/area.ts';
import { bare, camp, FIELD, fill, mark, raise } from '../helpers/build.ts';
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

describe('what is built', () => {
  /** Level ground with nothing on it, by day. The pieces of these tests stand on `x`, `y`. */
  const field = (seconds = NOON) => bare(at(seconds));
  const { x, y } = FIELD;

  it.each(STRUCTURE_IDS)('%s: the player sees a Kept behind it exactly if an arrow would get there', (kind) => {
    const sim = field();
    const s = raise(sim, kind, x, y);
    const [w, d] = STRUCTURES[kind].size;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
      const from = (far: number) => ({ x: x + w / 2 + dx * (w / 2 + far), y: y + d / 2 + dy * (d / 2 + far) });
      const p = from(-w - 1.2);
      stand(sim, p.x, p.y);
      const k = spawnKept(sim, 'watcher', from(1).x, from(1).y);
      expect(sees(sim, k), `toward ${dx}, ${dy}`).toBe(!STRUCTURES[kind].tall);
      sim.state.arrows.push({ id: sim.id(), area: 'test', x: p.x, y: p.y, prevX: p.x, prevY: p.y, vx: dx * 18, vy: dy * 18, left: 0.4, damage: 5 });
      const hp = k.hp;
      until(sim, 0.4, () => {
        Object.assign(k, from(1));
        return false;
      });
      expect(k.hp < hp, `arrow toward ${dx}, ${dy}`).toBe(!STRUCTURES[kind].tall);
      sim.state.kept.length = 0;
      expect(sim.state.structures).toContain(s);
    }
  });

  it('hides nobody before it is finished or after it is broken, nor a gate that stands open', () => {
    const sim = field();
    stand(sim, x - 1.5, y + 0.5);
    const k = { x: x + 2, y: y + 0.5 };
    const wall = mark(sim, 'wall', x, y);
    expect(sees(sim, k)).toBe(true);
    fill(sim, wall);
    expect(sees(sim, k)).toBe(false);
    hurtStructure(sim, wall, 999);
    expect(sees(sim, k)).toBe(true);
    // Taken down by hand. Until it is gone it is a wall like any other.
    const other = raise(sim, 'wall', x, y);
    expect(sees(sim, k)).toBe(false);
    dismantle(sim, other.id);
    expect(sees(sim, k)).toBe(true);
    raise(sim, 'gate', x, y);
    expect(sees(sim, k)).toBe(false);
    stand(sim, x + 0.2, y + 0.5);
    expect(sees(sim, k)).toBe(true);
  });

  it('gives light only once it is finished, and none after it was taken down', () => {
    for (const kind of ['campfire', 'standingTorch'] as const) {
      const sim = field(MIDNIGHT);
      const at = { x: x + 1.5, y: y + 0.5 };
      const lit = () => {
        stand(sim, x - 7, y + 0.5);
        return [sim.lamps.length, sees(sim, at)];
      };
      const dark = lit();
      expect(dark, kind).toEqual([0, false]);
      const s = mark(sim, kind, x, y);
      expect(lit(), `${kind}, marked out`).toEqual(dark);
      fill(sim, s, 1);
      expect(lit(), `${kind}, begun`).toEqual(dark);
      fill(sim, s);
      expect(lit(), kind).toEqual([1, true]);
      stand(sim, x - 1, y + 0.5);
      dismantle(sim, s.id);
      expect(lit(), `${kind}, taken down`).toEqual(dark);
    }
  });

  it('is closed where two walls touch only at a corner', () => {
    const sim = field();
    raise(sim, 'wall', x, y);
    raise(sim, 'stoneWall', x + 1, y + 1);
    // Across the corner, so near to it that neither wall is in the way: only the corner itself can stop these.
    for (const off of [0, 0.03, -0.03, 0.08, -0.08]) for (const d of [0.4, 0.55, 0.7, 1.1]) {
      stand(sim, x + 1 + d + off, y + 1 - d);
      expect(sees(sim, { x: x + 1 - d + off, y: y + 1 + d }), `${d} m from the corner, ${off} m aside`).toBe(false);
    }
    for (let i = -4; i <= 4; i++) {
      const off = i * 0.05;
      stand(sim, x + 2 + off, y + off);
      expect(sees(sim, { x: x + off, y: y + 2 + off }), `${off} m aside`).toBe(false);
      // Along the other diagonal the walls themselves are in the way.
      stand(sim, x - 0.7 + off, y - 0.7);
      expect(sees(sim, { x: x + 2.7, y: y + 2.7 + off })).toBe(false);
    }
  });

  it('is seen all round by somebody in a closed ring, with the corners, and by nobody behind one of its walls', () => {
    const sim = field();
    const ring = Array.from({ length: 5 }, (_, i) => i - 2).flatMap((i) => Array.from({ length: 5 }, (_, j) => j - 2).map((j) => ({ i, j }))).filter(({ i, j }) => Math.max(Math.abs(i), Math.abs(j)) === 2);
    for (const { i, j } of ring) raise(sim, 'wall', x + i, y + j);
    const middle = ({ i, j }: { i: number; j: number }) => ({ x: x + i + 0.5, y: y + j + 0.5 });
    for (const [px, py] of [[0.5, 0.5], [-0.6, 1.4], [1.6, -0.3]] as const) {
      stand(sim, x + px, y + py);
      expect(ring.filter((o) => !seesPlace(sim, middle(o)))).toEqual([]);
    }
    // From outside, the far side stays hidden.
    stand(sim, x - 5, y + 0.5);
    expect(ring.filter((o) => seesPlace(sim, middle(o))).every(({ i }) => i === -2)).toBe(true);
  });

  it('gives light to see by for as long as it burns, but not through a wall', () => {
    const sim = field(MIDNIGHT);
    stand(sim, x - 7, y + 0.5);
    const k = { x: x + 1.5, y: y + 0.5 };
    expect(sees(sim, k)).toBe(false);
    raise(sim, 'campfire', x, y);
    expect(sees(sim, k)).toBe(true);
    const wall = raise(sim, 'wall', x - 2, y);
    expect(sees(sim, k)).toBe(false);
    hurtStructure(sim, wall, 999);
    expect(sees(sim, k)).toBe(true);
    sim.state.structures[0]!.burns = sim.state.tick;
    sim.base.refresh();
    expect(sees(sim, k)).toBe(false);
  });

  it('can itself be seen from every side that light and an open view reach', () => {
    const sim = field();
    for (let i = -2; i <= 2; i++) raise(sim, 'wall', x, y + i);
    const wall = { x: x + 0.5, y: y + 0.5 };
    // Its middle is inside it, where nobody could be seen.
    for (const px of [x - 3, x + 4]) {
      stand(sim, px, y + 0.5);
      expect([sees(sim, wall), seesPlace(sim, wall)]).toEqual([false, true]);
    }
    // From the end of the row only the last one shows.
    stand(sim, x + 0.5, y + 6);
    expect([0, 2].map((i) => seesPlace(sim, { x: wall.x, y: wall.y + i }))).toEqual([false, true]);
    // Behind another wall, and in the dark.
    stand(sim, x + 4, y + 0.5);
    for (let i = -1; i <= 1; i++) raise(sim, 'wall', x + 2, y + i);
    expect(seesPlace(sim, wall)).toBe(false);
    sim.state.tick = (MIDNIGHT - 40) * 30;
    stand(sim, x - 5, y + 0.5);
    expect(seesPlace(sim, wall)).toBe(false);
    raise(sim, 'campfire', x - 2, y);
    expect(seesPlace(sim, wall)).toBe(true);
    // A low piece is like open ground.
    expect(seesPlace(sim, { x: x - 1.5, y: y + 0.5 })).toBe(true);
  });

  it('keeps sight mutual: nobody in or around a base strikes from where they cannot be seen', () => {
    const sim = field();
    const a = sim.area;
    camp(sim, 23, 14);
    const r = Rng.seeded(11);
    const free = (at: { x: number; y: number }) => !sim.base.blocks(a, Math.floor(at.y) * a.w + Math.floor(at.x), 'kept');
    let hidden = 0;
    let blows = 0;
    for (let i = 0; i < 20_000; i++) {
      const p = { x: r.range(14, 32), y: r.range(5, 23) };
      const [turn, d] = [r.range(0, 6.28), r.range(0.6, 3.9)];
      const k = { x: p.x + Math.cos(turn) * d, y: p.y + Math.sin(turn) * d };
      if (!free(p) || !free(k)) continue;
      stand(sim, p.x, p.y);
      const seen = sees(sim, k);
      if (!seen) hidden++;
      if (canHit(sim, a, k, p)) blows++;
      if (canHit(sim, a, k, p) || lineClear(sim, a, k, p, 'sight')) expect(seen, `${p.x}, ${p.y} from ${k.x}, ${k.y}`).toBe(true);
    }
    expect(blows).toBeGreaterThan(2000);
    expect(hidden).toBeGreaterThan(1000);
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

it.each(REGION_IDS)('on the island a Watcher takes up posts by day from where it can be seen: %s', (region) => {
  let post = 0;
  let seen = 0;
  let all = 0;
  let seenAtAll = 0;
  let longest = 0;
  const r = Rng.seeded(REGION_IDS.indexOf(region) + 1);
  for (let run = 0; run < 40; run++) {
    const sim = newGame({ seed: run + 1, area: 'island', peaceful: true });
    const { area: a, state } = sim;
    const p = state.player;
    state.tick = (NOON - 40) * 30;
    for (;;) {
      const [x, y] = [Math.floor(r.range(3, a.w - 3)), Math.floor(r.range(3, a.h - 3))];
      if (a.region[y * a.w + x] !== REGION_IDS.indexOf(region) || !sim.paths.open(a, x, y)) continue;
      stand(sim, x + 0.5, y + 0.5);
      if (arrive(sim, 'watcher')) break;
    }
    const k = state.kept[0]!;
    let hidden = 0;
    until(sim, 40, () => {
      if (k.mode !== 'watch') return k.mode === 'circle' || !state.kept.includes(k);
      if (Math.hypot(k.x - p.x, k.y - p.y) > 9.5) return false;
      const shows = sees(sim, k);
      all++;
      if (shows) seenAtAll++;
      if (offRing(p, k) <= 0) {
        post++;
        if (shows) seen++;
      }
      hidden = shows ? 0 : hidden + 1 / 30;
      longest = Math.max(longest, hidden);
      return false;
    }, (s) => ({ move: Math.floor(s.seconds / 4) % 3 === 1 ? { x: Math.cos(run + s.seconds) * 0.5, y: Math.sin(run * 2) * 0.5 } : { x: 0, y: 0 } }));
  }
  console.log(`${region}: a Watcher at its post is seen ${((100 * seen) / post).toFixed(1)}% of the time, ${((100 * seenAtAll) / all).toFixed(1)}% with the way there; longest gap ${longest.toFixed(1)} s`);
  expect(post).toBeGreaterThan(10_000);
  // The Pinewood is thick. It is the only one that comes in below the others.
  expect(seen / post).toBeGreaterThan(region === 'pinewood' ? 0.95 : 0.97);
  // One that has lost sight of the player does not stay there.
  expect(longest).toBeLessThan(6);
});
