import { BOT } from '../data/bot.ts';
import { STRUCTURES } from '../data/structures.ts';
import type { Point } from '../sim/path.ts';
import { footprint, gapTo, middleOf } from '../sim/systems/structures.ts';
import type { Structure } from '../sim/types.ts';
import { FAR } from './memory.ts';
import type { Mind } from './mind.ts';

/** Where to live and where to look next. */

export const middle = (s: Readonly<Structure>): Point => middleOf(s as Structure);

/** Level, dry ground near fresh water with little growing on it, or null if none is known yet. */
export function campSite(m: Mind): Point | null {
  const { memory, view: { me } } = m;
  const { w, h, height, solid } = memory.area;
  if (!memory.fresh.size) return null;
  const flood = memory.flood(me);
  const grown = new Set([...memory.standing()].filter((n) => n.kind !== 'reeds' && n.kind !== 'fern').map((n) => n.tile));
  const boars = m.style.shunsBoars ? memory.boars : [];
  const water = [...memory.fresh].filter((_, i) => i % 5 === 0);
  for (const r of BOT.level) {
    let best: Point | null = null;
    let least = Infinity;
    for (let k = 0; k < flood.n; k++) {
      const tile = flood.order[k]!;
      const [x, y] = [tile % w, Math.floor(tile / w)];
      if ((x + y) % 2 || memory.avoided(`camp ${tile}`) || boars.some((b) => Math.hypot(b.x - x, b.y - y) < BOT.neighbours)) continue;
      const wet = water.reduce((d, t) => Math.min(d, Math.hypot((t % w) - x, Math.floor(t / w) - y)), Infinity);
      if (wet > BOT.toWater || flood.dist[tile]! + wet > least) continue;
      let things = 0;
      let level = true;
      for (let dy = -Math.ceil(r); dy <= r && level; dy++) {
        for (let dx = -Math.ceil(r); dx <= r && level; dx++) {
          if (Math.hypot(dx, dy) > r) continue;
          const o = (y + dy) * w + x + dx;
          level = x + dx > 1 && y + dy > 1 && x + dx < w - 2 && y + dy < h - 2 && memory.known[o] === 1 && height[o] === height[tile] && !memory.isWater(o) && !solid[o];
          if (grown.has(o)) things++;
        }
      }
      const cost = flood.dist[tile]! + wet + things * 4;
      if (!level || cost >= least) continue;
      least = cost;
      best = { x: x + 0.5, y: y + 0.5 };
    }
    if (best) return best;
  }
  return null;
}

/** A place from which something new will be seen. Near ones first, but not always the nearest, and rather near home. `far` says how many more steps it would go for one that is somewhere else. */
export function frontier(m: Mind, far: (x: number, y: number) => number = () => 0): Point | null {
  const { memory, view: { me } } = m;
  const { w, h } = memory.area;
  const flood = memory.flood(me, 220);
  const home = m.camp ?? me;
  let best: Point | null = null;
  let least = Infinity;
  for (let k = 0; k < flood.n; k++) {
    const tile = flood.order[k]!;
    const [x, y] = [tile % w, Math.floor(tile / w)];
    if (x % 3 || y % 3 || flood.dist[tile] === FAR || memory.isWater(tile) || memory.avoided(`see ${tile}`)) continue;
    let news = 0;
    for (const [dx, dy] of [[4, 0], [-4, 0], [0, 4], [0, -4], [3, 3], [-3, 3], [3, -3], [-3, -3]] as const) if (x + dx >= 0 && y + dy >= 0 && x + dx < w && y + dy < h && !memory.known[(y + dy) * w + x + dx]) news++;
    if (news < 2) continue;
    // Behind a beach there is only the sea. One sees it from the shape of the shore.
    let sea = 0;
    for (const [dx, dy] of [[3, 0], [-3, 0], [0, 3], [0, -3]] as const) if (memory.isWater(Math.min(h - 1, Math.max(0, y + dy)) * w + Math.min(w - 1, Math.max(0, x + dx))) && memory.known[(y + dy) * w + x + dx]) sea++;
    const cost = flood.dist[tile]! + 0.4 * Math.hypot(x - home.x, y - home.y) + sea * 15 - news * 2 + far(x, y) + m.rng.range(0, 12);
    if (cost >= least) continue;
    least = cost;
    best = { x: x + 0.5, y: y + 0.5 };
  }
  return best;
}

/**
 * Somewhere in a cave from where there is more to see: the nearest ground that borders on what it does not know. A place near one of `guards` is
 * the last choice.
 */
export function unlit(m: Mind, guards: readonly Point[]): Point | null {
  const { memory, view: { me } } = m;
  const { w } = memory.area;
  const flood = memory.flood(me);
  let best: Point | null = null;
  let least = Infinity;
  for (let k = 0; k < flood.n; k++) {
    const tile = flood.order[k]!;
    if (memory.isWater(tile) || memory.avoided(`see ${tile}`) || [tile - 1, tile + 1, tile - w, tile + w].every((o) => memory.known[o])) continue;
    const at = { x: (tile % w) + 0.5, y: Math.floor(tile / w) + 0.5 };
    const cost = flood.dist[tile]! + guards.reduce((sum, g) => sum + Math.max(0, BOT.shy - Math.hypot(g.x - at.x, g.y - at.y)) * 6, 0);
    if (cost < least) [least, best] = [cost, at];
  }
  return best;
}

/** Any dry place that it knows and can walk to, but not one right here. Null if there is none. */
export function somewhere(m: Mind): Point | null {
  const { memory, view: { me } } = m;
  const { w } = memory.area;
  const flood = memory.flood(me);
  // Nearest first, so all of those that are far enough away are at the end.
  let from = 0;
  while (from < flood.n && flood.dist[flood.order[from]!]! < BOT.stroll) from++;
  const dry = [...flood.order.subarray(from, flood.n)].filter((tile) => !memory.isWater(tile));
  if (!dry.length) return null;
  const tile = m.rng.pick(dry);
  return { x: (tile % w) + 0.5, y: Math.floor(tile / w) + 0.5 };
}

/** Whether a piece would leave a step of free ground around itself, so that one can walk through the camp. */
export function roomy(m: Mind, kind: Structure['kind'], x: number, y: number): boolean {
  const r = footprint(kind, x, y, 0);
  return m.memory.everything().every((s) => {
    const o = footprint(s.kind, s.x, s.y, s.rot);
    return STRUCTURES[s.kind].blocks === 'none' || r.x0 > o.x1 || r.x1 < o.x0 || r.y0 > o.y1 || r.y1 < o.y0;
  });
}

/** The free tile along the sides of a piece that is farthest from the other pieces, of those that can be walked to and were not tried. */
export function standBeside(m: Mind, s: Readonly<Structure>, tried: readonly Point[]): Point | null {
  const { memory, view: { me } } = m;
  const { w } = memory.area;
  const { x0, y0, x1, y1 } = footprint(s.kind, s.x, s.y, s.rot);
  const flood = memory.flood(me, 60);
  const others = memory.everything().filter((o) => o.id !== s.id);
  let best: Point | null = null;
  let most = -Infinity;
  for (let y = y0 - 1; y <= y1; y++) {
    for (let x = x0 - 1; x <= x1; x++) {
      const beside = (x >= x0 && x < x1) !== (y >= y0 && y < y1);
      const at = { x: x + 0.5, y: y + 0.5 };
      if (!beside || flood.dist[y * w + x] === FAR || tried.some((o) => o.x === at.x && o.y === at.y)) continue;
      const room = Math.min(3, ...others.map((o) => gapTo(o as Structure, at)));
      const score = room * 4 - flood.dist[y * w + x]! * 0.2;
      if (score > most) [most, best] = [score, at];
    }
  }
  return best;
}
