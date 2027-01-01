import { BOT } from '../data/bot.ts';
import { WATER } from '../data/items.ts';
import { NODES } from '../data/nodes.ts';
import { BUILD, STRUCTURES } from '../data/structures.ts';
import { HARVEST, TARGET } from '../data/tuning.ts';
import { fits } from '../sim/pack.ts';
import type { Point } from '../sim/path.ts';
import { missing, repairNeeds } from '../sim/systems/build.ts';
import { bestTool } from '../sim/systems/context.ts';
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

/**
 * The piece of its own behind which there is most ground, if that is more than where it can walk now, or null. For one that has shut itself in: whoever builds a wall where they stand goes on through it,
 * and the next walls may close the way on both sides of it (#221).
 */
export function wayOut(m: Mind): Readonly<Structure> | null {
  const { memory, view: { me } } = m;
  const { w, height } = memory.area;
  const inside = memory.flood(me);
  let best: Readonly<Structure> | null = null;
  let most = inside.n;
  for (const s of memory.pieces()) {
    if (!s.solid || STRUCTURES[s.kind].blocks !== 'all' || !m.laid.has(`${s.x},${s.y}`)) continue;
    const { x0, y0, x1, y1 } = footprint(s.kind, s.x, s.y, s.rot);
    const sides: number[] = [];
    for (let y = y0 - 1; y <= y1; y++) for (let x = x0 - 1; x <= x1; x++) if ((x >= x0 && x < x1) !== (y >= y0 && y < y1) && Math.abs(height[y * w + x]! - height[y0 * w + x0]!) <= 1) sides.push(y * w + x);
    if (!sides.some((t) => inside.dist[t] !== FAR)) continue;
    for (const t of sides) {
      const at = { x: t % w, y: Math.floor(t / w) };
      if (inside.dist[t] !== FAR || !memory.open(at.x, at.y)) continue;
      const { n } = memory.flood(at);
      if (n > most) [most, best] = [n, s];
    }
  }
  return best;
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

/** What the button has no use for as long as it is whole. Every other piece may want something, or have something in it. */
const IDLE: ReadonlySet<Structure['kind']> = new Set<Structure['kind']>(['wall', 'stoneWall', 'gate', 'workbench', 'spikeTrap']);

/** Whether the button may be for a piece. One that lacks what is not in the bag comes after everything else. */
function wantsHand(m: Mind, s: Structure): boolean {
  if (s.done && !IDLE.has(s.kind)) return true;
  return (s.done ? repairNeeds(s) : missing(s)).some(({ item }) => m.have(item) > 0);
}

/** How far the hand would be, at a place, from the nearest thing that the bot knows of and that has work for the button. Below 0 it is in reach. */
function elbowRoom(m: Mind, at: Point): number {
  const { memory, view: { me } } = m;
  const { w, fresh } = memory.area;
  const mines = bestTool(me, 'mine').power > 0;
  const draws = fits(me, WATER.item);
  let room = Infinity;
  for (let y = Math.floor(at.y) - 2; y <= at.y + 2; y++) {
    for (let x = Math.floor(at.x) - 2; x <= at.x + 2; x++) {
      const n = memory.nodes.get(y * w + x);
      if (n && n.gone === undefined && !NODES[n.kind].barrier && (NODES[n.kind].harvest !== 'mine' || mines)) room = Math.min(room, Math.hypot(n.x - at.x, n.y - at.y) - NODES[n.kind].radius - HARVEST.reach);
      if (draws && fresh[y * w + x]) room = Math.min(room, Math.hypot(Math.max(x - at.x, 0, at.x - x - 1), Math.max(y - at.y, 0, at.y - y - 1)) - WATER.reach);
    }
  }
  for (const s of memory.everything()) if (wantsHand(m, s as Structure)) room = Math.min(room, gapTo(s as Structure, at) - BUILD.reach);
  return room;
}

/**
 * Where to stand to press for something that it has put down. The button is for that only where nothing else in reach has work for it, so this is a place from which the hand
 * gets to it and not to the bush beside it. Null if it knows of none that was not tried.
 */
export function standClear(m: Mind, it: Point, tried: readonly Point[], flood = m.memory.flood(m.view.me, BOT.farthest)): Point | null {
  const { memory, view: { me } } = m;
  let best: Point | null = null;
  let most = -Infinity;
  for (const r of BOT.stoops) {
    for (let i = 0; i < (r ? 8 : 1); i++) {
      const at = { x: it.x + Math.cos((i * Math.PI) / 4) * r, y: it.y + Math.sin((i * Math.PI) / 4) * r };
      const steps = flood.dist[Math.floor(at.y) * memory.area.w + Math.floor(at.x)] ?? FAR;
      if (steps === FAR || tried.some((o) => Math.hypot(o.x - at.x, o.y - at.y) < 0.1) || !m.lineClear(at, it)) continue;
      const room = elbowRoom(m, at);
      if (room <= 0) continue;
      // The button lets go of what it is on only a little out of reach, and the bot stops a little short. So much room it wants, even if it has to go around for that.
      const score = Math.min(room, TARGET.linger + BOT.spot) * 20 - (steps > 3 ? steps : Math.hypot(at.x - me.x, at.y - me.y));
      if (score > most) [most, best] = [score, at];
    }
  }
  return best;
}
