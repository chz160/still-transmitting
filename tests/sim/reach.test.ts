import { describe, expect, it } from 'vitest';
import { KEPT, type KeptType } from '../../src/data/enemies.ts';
import { DT, PACK } from '../../src/data/tuning.ts';
import { canStand, obstacleDepth } from '../../src/sim/move.ts';
import { newGame } from '../../src/sim/newGame.ts';
import type { Point } from '../../src/sim/path.ts';
import type { Sim } from '../../src/sim/sim.ts';
import { hurtKept, spawnKept } from '../../src/sim/systems/kept.ts';
import { gapTo } from '../../src/sim/systems/structures.ts';
import type { StructureKind } from '../../src/data/structures.ts';
import { bind } from '../../src/sim/systems/keptGroup.ts';
import { chase } from '../../src/sim/systems/keptMove.ts';
import type { Kept, KeptMode } from '../../src/sim/types.ts';
import { heightAt } from '../../src/sim/world/area.ts';
import { raise, tryRaise } from '../helpers/build.ts';
import { run, until } from '../helpers/inputs.ts';

/** That a Kept gets to where it can do what it came for, also between trees and at ledges, and never stands there short of it. */

const gap = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
const island = newGame({ seed: 1, peaceful: true });

/** Every place that a body of this width can get to, a tenth of a metre apart. By the rules for bodies alone, not by the route search. */
function places(radius: number): Point[] {
  const a = island.area;
  const w = a.w * 10;
  const seen = new Uint8Array(w * a.h * 10);
  const queue = [205 * w + 255];
  for (const i of queue) {
    const x = i % w;
    const y = (i - x) / w;
    const h = heightAt(a, Math.floor(x / 10), Math.floor(y / 10));
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
      const j = (y + dy) * w + x + dx;
      const at = { x: (x + dx) / 10, y: (y + dy) / 10 };
      if (seen[j] || !canStand(island, a, at.x, at.y, radius, h) || obstacleDepth(island, a, at.x, at.y, radius) > 0.002) continue;
      seen[j] = 1;
      queue.push(j);
    }
  }
  return queue.map((i) => ({ x: (i % w) / 10, y: Math.floor(i / w) / 10 }));
}
const PLACES = places(KEPT.watcher.radius);

/** Whether something stands or rises so close to a place that a route to it has to end beside it. */
const isTight = (at: Point) => {
  const a = island.area;
  const h = heightAt(a, Math.floor(at.x), Math.floor(at.y));
  return [-1, 0, 1].some((dy) => [-1, 0, 1].some((dx) => !island.paths.open(a, Math.floor(at.x) + dx, Math.floor(at.y) + dy) || Math.abs(heightAt(a, Math.floor(at.x) + dx, Math.floor(at.y) + dy) - h) > 1));
};
const TIGHT = PLACES.filter(isTight);
/** So many of them, spread evenly. */
const some = (from: Point[], n: number) => Array.from({ length: n }, (_, i) => from[Math.floor(((i + 0.5) * from.length) / n)]!);

/** A tile about this far from a place, from which there is a way there that is not much longer. */
function near(to: Point, far: number, turn: number): Point | null {
  // Into a nook that no route can enter, one goes as far as the tile beside it.
  const beside = island.paths.canLeave(island.area, Math.floor(to.x), Math.floor(to.y)) ? 0 : 1;
  for (let i = 0; i < 12; i++) {
    const ang = turn + i * 2.4;
    const at = { x: Math.floor(to.x + Math.cos(ang) * far) + 0.5, y: Math.floor(to.y + Math.sin(ang) * far) + 0.5 };
    if (!island.paths.canLeave(island.area, Math.floor(at.x), Math.floor(at.y))) continue;
    const way = island.paths.find(island.area, at, to, { near: beside, limit: 300 });
    if (way && way.length < far * 2) return at;
  }
  return null;
}

/** The longest that it does not move at all while it is in a mode. Call it after every step. */
function halts(k: Kept, mode: KeptMode): () => number {
  let last = { x: NaN, y: NaN };
  let since = 0;
  let longest = 0;
  return () => {
    since = k.mode === mode && gap(k, last) < 0.01 ? since + DT : 0;
    longest = Math.max(longest, since);
    last = { x: k.x, y: k.y };
    return longest;
  };
}
const spot = (at: Point) => `${at.x}, ${at.y}`;

describe('beside trees and ledges', () => {
  it('a Hollow strikes at whoever makes a noise there, and does not wait just out of reach', () => {
    let tried = 0;
    for (const [i, at] of some(TIGHT, 150).entries()) {
      const from = near(at, 4, i);
      if (!from) continue;
      tried++;
      const sim = newGame({ seed: 1, peaceful: true });
      const p = Object.assign(sim.state.player, { x: at.x, y: at.y });
      const k = spawnKept(sim, 'hollow', from.x, from.y);
      k.until = 999;
      const halt = halts(k, 'hunt');
      let longest = 0;
      let arms = 0;
      // Running on the spot is as loud as running away.
      run(sim, 10, () => {
        p.hp = p.stamina = 100;
        longest = halt();
        arms += sim.events.filter((e) => e.type === 'keptWindup').length;
        return { move: { x: Math.floor(sim.state.tick / 4) % 2 ? 1 : -1, y: 0 } };
      });
      expect(longest, `player at ${spot(at)}, Hollow from ${spot(from)}`).toBeLessThan(1);
      expect(arms, `player at ${spot(at)}, Hollow from ${spot(from)}`).toBeGreaterThanOrEqual(2);
    }
    expect(tried).toBeGreaterThan(100);
  });

  /** One that is down at a place, an ally at another, and the player some way off. */
  function fallen(at: Point, from: Point, type: KeptType): { sim: Sim; victim: Kept; helper: Kept } | null {
    const away = some(PLACES, 400).find((q) => gap(q, at) > 7 && gap(q, at) < 9 && gap(q, from) > 7);
    if (!away) return null;
    const sim = newGame({ seed: 1, peaceful: true });
    Object.assign(sim.state.player, { x: away.x, y: away.y });
    const victim = spawnKept(sim, 'watcher', at.x, at.y);
    const helper = spawnKept(sim, type, from.x, from.y);
    bind(sim, [victim, helper]);
    // As if there were more of them, or it would lose its nerve.
    sim.state.groups[victim.id]!.size = 9;
    helper.callIn = 99;
    const { chance } = sim.rng;
    sim.rng.chance = () => true;
    hurtKept(sim, victim, 999, 0, 0);
    sim.rng.chance = chance;
    return { sim, victim, helper };
  }

  it('a helper gets hold of the body, and does not stand beside it until it dies', () => {
    let tried = 0;
    for (const [i, at] of some(TIGHT, 150).entries()) {
      const from = near(at, 4, i);
      const scene = from && fallen(at, from, i % 3 ? 'caller' : 'breaker');
      if (!scene) continue;
      tried++;
      const { sim, victim, helper } = scene;
      const halt = halts(helper, 'fetch');
      let longest = 0;
      const seconds = until(sim, PACK.downTime - 0.5, () => {
        sim.state.player.hp = 100;
        longest = halt();
        return helper.mode === 'drag';
      });
      const where = `body at ${spot(at)}, ${helper.type} from ${spot(from!)}`;
      expect(longest, where).toBeLessThan(1);
      expect(seconds, where).toBeGreaterThanOrEqual(0);
      expect(gap(helper, victim), where).toBeLessThan(PACK.grabAt + 0.1);
    }
    expect(tried).toBeGreaterThan(80);
  });

  it('a helper does not turn back half way because the way round is a long one', () => {
    // The body lies on a ledge. The way up to it leads farther away than an ally may be when it sets out.
    const { sim, helper } = fallen({ x: 32.3, y: 8.3 }, { x: 35.5, y: 6.5 }, 'caller')!;
    let far = 0;
    let turns = 0;
    let last: KeptMode = helper.mode;
    until(sim, PACK.downTime - 0.5, () => {
      far = Math.max(far, gap(helper, { x: 32.3, y: 8.3 }));
      if (helper.mode !== last) turns++;
      last = helper.mode;
      return helper.mode === 'drag';
    });
    expect(far).toBeGreaterThan(PACK.allyRange);
    expect(turns).toBeLessThanOrEqual(2);
  });

  it('a helper that finds no way to the body goes on with the fight', () => {
    // On a ledge that nothing but a fall leads to.
    const { sim } = fallen({ x: 34.3, y: 8.3 }, { x: 31.5, y: 5.5 }, 'breaker')!;
    Object.assign(sim.state.player, { x: 26.7, y: 6.7 });
    let tries = 0;
    const { find } = sim.paths;
    sim.paths.find = (...args) => (tries++, find.apply(sim.paths, args));
    let charged = -1;
    run(sim, PACK.downTime - 0.5, () => {
      sim.state.player.hp = 100;
      if (charged < 0 && sim.events.some((e) => e.type === 'keptCharge')) charged = sim.state.tick / 30;
      return {};
    });
    expect(charged).toBeGreaterThan(0);
    // Not one search in every step.
    expect(tries).toBeLessThan(60);
  });

  it('a Breaker gets to a structure and hits it, wherever that stands', () => {
    const tried = { wall: 0, shelter: 0, storage: 0 };
    for (const [i, at] of some(TIGHT, 360).entries()) {
      const from = near(at, 5, i);
      if (!from) continue;
      const sim = newGame({ seed: 1, peaceful: true });
      const kind = (['wall', 'shelter', 'storage'] as const satisfies StructureKind[])[i % 3]!;
      const piece = tryRaise(sim, kind, Math.floor(at.x), Math.floor(at.y));
      if (!piece || gapTo(piece, from) < 1) continue;
      tried[kind]++;
      const k = spawnKept(sim, 'breaker', from.x, from.y);
      // Out of its way, wherever that is.
      Object.assign(sim.state.player, at.x > 24 ? { x: 8.5, y: 17.5 } : { x: 40.5, y: 24.5 });
      const { hp } = piece;
      k.mode = 'wreck';
      const halt = halts(k, 'wreck');
      let longest = 0;
      until(sim, 12, () => ((longest = halt()), piece.hp < hp));
      const where = `${kind} at ${spot(at)}, Breaker from ${spot(from)}`;
      expect(longest, where).toBeLessThan(1);
      expect(piece.hp, where).toBe(hp - KEPT.breaker.damage);
    }
    for (const kind of ['wall', 'shelter', 'storage'] as const) expect(tried[kind], kind).toBeGreaterThan(20);
  });

  // A body can slip round a trunk into the tile of a tree, or to one between trees that no route leads out of. A Watcher stood in such a
  // place for the rest of the game.
  it.each<KeptType>(['watcher', 'breaker'])('a %s finds its way out of every corner that it can get into', (type) => {
    const corners = places(KEPT[type].radius).filter((at) => !island.paths.canLeave(island.area, Math.floor(at.x), Math.floor(at.y)));
    // A place found by hand, through a gap that a grid of a tenth of a metre misses.
    if (type === 'watcher') corners.push({ x: 20.7228, y: 43.5498 });
    const sim = newGame({ seed: 1, peaceful: true });
    const k = spawnKept(sim, type, 25.5, 20.5);
    for (const at of corners) {
      const to = gap(at, { x: 28.5, y: 13.5 }) < 12 ? { x: 24.5, y: 40.5 } : { x: 28.5, y: 13.5 };
      Object.assign(k, { x: at.x, y: at.y, vx: 0, vy: 0, route: [], plan: 0, stuck: 0 });
      let far = 0;
      for (let i = 0; i < 4 / DT && far < 1.5; i++) {
        k.plan -= DT;
        chase(sim, k, to, 3);
        far = gap(k, at);
      }
      expect(far, `from ${spot(at)}`).toBeGreaterThanOrEqual(1.5);
    }
    expect(corners.length).toBeGreaterThan(type === 'watcher' ? 200 : 0);
  });
});

describe('two that meet head on in a gap', () => {
  it('get past each other', () => {
    for (const types of [['watcher', 'breaker'], ['breaker', 'watcher'], ['breaker', 'breaker']] as const) {
      const sim = newGame({ seed: 1, peaceful: true });
      // One is on its way round the player to the right, the other to the left, between the trunk of a tree and a ledge.
      const [a, b] = [spawnKept(sim, types[0], 21.8, 44.4), spawnKept(sim, types[1], 22.62, 44.67)];
      Object.assign(sim.state.player, { x: 26, y: 47.95 });
      Object.assign(a, { mode: 'circle', until: 99, spin: 1, route: [{ x: 26.5, y: 43.5 }] });
      Object.assign(b, { mode: 'circle', until: 99, spin: -1 });
      const start = [a, b].map((k) => ({ x: k.x, y: k.y }));
      expect(until(sim, 2, () => gap(a, start[0]!) > 1 || gap(b, start[1]!) > 1), types.join()).toBeGreaterThan(0);
    }
  });
});

describe('a Breaker in a fight', () => {
  it('goes for a structure although the player is far from it', () => {
    const sim = newGame({ seed: 1, peaceful: true });
    const k = spawnKept(sim, 'breaker', 25.5, 20.5);
    Object.assign(k, { mode: 'circle', until: 9 });
    Object.assign(sim.state.player, { x: 24.5, y: 44.5 });
    const wall = raise(sim, 'wall', 25, 26);
    expect(until(sim, 10, () => wall.hp < 160)).toBeGreaterThan(0);
  });

  it('turns on a player who stands in its way, and goes on to the structure when they are gone', () => {
    const sim = newGame({ seed: 1, peaceful: true });
    const p = Object.assign(sim.state.player, { x: 27.3, y: 16.3 });
    const k = spawnKept(sim, 'breaker', 23.5, 17.5);
    k.mode = 'wreck';
    // The way there leads past the player.
    const wall = raise(sim, 'wall', 18, 16);
    expect(until(sim, 12, (s) => s.events.some((e) => e.type === 'keptWindup'), () => ((p.hp = 100), {}))).toBeGreaterThan(0);
    expect(k.prey).toBe(0);
    Object.assign(p, { x: 24.5, y: 44.5 });
    expect(until(sim, 30, () => wall.hp < 160)).toBeGreaterThan(0);
  });
});
