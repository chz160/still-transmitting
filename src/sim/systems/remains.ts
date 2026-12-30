import { ITEMS } from '../../data/items.ts';
import { NODES } from '../../data/nodes.ts';
import { PLACES, type PlaceId } from '../../data/places.ts';
import { RUIN } from '../../data/ruins.ts';
import { PLAYER } from '../../data/tuning.ts';
import { canStand, obstacleDepth } from '../move.ts';
import type { Point } from '../path.ts';
import type { Sim } from '../sim.ts';
import type { AreaId, Drop } from '../types.ts';
import { G, HAZARD_GROUND, heightAt, isWater, solidGround, type Area } from '../world/area.ts';
import { getArea } from '../world/world.ts';
import { backToSource } from './required.ts';
import { tilesAround } from './structures.ts';

/**
 * What the dead leave behind has to be within reach of whoever comes next, who has nothing but their hands: no machete for the growth, no mask for the spores, and no way over
 * walls that closed behind somebody else. GAME_DESIGN section 7, rules 4 and 8.
 */

/** 1 for every tile that can be walked to from a place with bare hands. The door of a cell can be broken with those. Trees and boulders are left where they are. */
export function bareReach(sim: Sim, a: Area, from: Point): Uint8Array {
  const { w, h, height } = a;
  const out = new Uint8Array(w * h);
  const start = Math.floor(from.y) * w + Math.floor(from.x);
  const todo = [start];
  out[start] = 1;
  for (let t = todo.pop(); t !== undefined; t = todo.pop()) {
    const x = t % w;
    for (let d = 0; d < 4; d++) {
      const nx = d === 0 ? x - 1 : d === 1 ? x + 1 : x;
      const o = d === 0 ? t - 1 : d === 1 ? t + 1 : d === 2 ? t - w : t + w;
      if (out[o] || solidGround(a, nx, Math.floor((o - nx) / w)) || Math.abs(height[o]! - height[t]!) > 1 || sim.base.blocks(a, o, 'player')) continue;
      const n = sim.nodeOn(a, o);
      if (n && NODES[n.kind].radius > 0 && NODES[n.kind].harvest !== 'force') continue;
      out[o] = 1;
      todo.push(o);
    }
  }
  return out;
}

const HARMFUL: ReadonlySet<number> = new Set(Object.values(HAZARD_GROUND));
/** Whether a heap can lie there: on a tile of `reach`, with room to stand at it, and not on or in anything built. `dry` if it may not be in water or where it is dangerous either. */
function lies(sim: Sim, a: Area, reach: Uint8Array, x: number, y: number, dry: boolean): boolean {
  const tile = Math.floor(y) * a.w + Math.floor(x);
  if (!reach[tile] || sim.base.at(a, tile)) return false;
  const ground = a.ground[tile]!;
  if (dry && (isWater(ground) || (HARMFUL.has(ground) && ground !== G.roots))) return false;
  return canStand(sim, a, x, y, PLAYER.radius, heightAt(a, Math.floor(x), Math.floor(y)), 'player') && obstacleDepth(sim, a, x, y, PLAYER.radius, 'player') === 0;
}

/** Where a heap can lie that is nearest to a place, which is the place itself if that will do. Without anything else it is the way in. */
function restingPlace(sim: Sim, a: Area, reach: Uint8Array, at: Point, ok: (at: Point) => boolean = () => true): Point {
  for (const dry of [true, false]) {
    if (ok(at) && lies(sim, a, reach, at.x, at.y, dry)) return { x: at.x, y: at.y };
    let best: Point | null = null;
    let least = Infinity;
    for (let t = 0; t < reach.length; t++) {
      if (!reach[t]) continue;
      const [x, y] = [(t % a.w) + 0.5, Math.floor(t / a.w) + 0.5];
      const d = Math.hypot(x - at.x, y - at.y);
      if (d >= least || !ok({ x, y }) || !lies(sim, a, reach, x, y, dry)) continue;
      least = d;
      best = { x, y };
    }
    if (best) return best;
  }
  return { x: a.spawn.x, y: a.spawn.y };
}

/** Where the remains of the player will lie, once somebody else has come ashore at `landing`. Changes nothing, so the page that tells of the death can ask as well. */
export function remainsAt(sim: Sim, landing: Point): Point {
  const a = sim.area;
  return restingPlace(sim, a, bareReach(sim, a, a.cave ? a.spawn : landing), sim.state.player);
}

/** It lies where the cave has had it from the beginning. What closes the way to it there is meant to be opened, and what that takes is looked after like everything else. */
const atSource = (a: Area, d: Drop): boolean => a.cave?.gear.some((g) => g.item === d.item && Math.hypot(g.x - d.x, g.y - d.y) < 0.1) ?? false;

/**
 * Brings every heap, the place of everybody who is remembered and their journals to where the next one can get at them, and whatever is needed to finish and lies elsewhere out of reach
 * back to where it came from. What lies well already stays where it is. A journal keeps clear of everything else that the button could be for.
 */
export function rescue(sim: Sim, landArea: AreaId, landing: Point): void {
  const s = sim.state;
  for (const id of new Set<AreaId>([landArea, ...s.packs.map((k) => k.area), ...s.fallen.map((o) => o.area), ...s.fallen.map((o) => o.journal.area), ...s.drops.map((d) => d.area)])) {
    const a = getArea(id);
    // Another open map than the one that they come ashore on is not theirs to get to. Whoever comes to it does so where that one begins.
    const other = !a.cave && id !== landArea;
    const reach = bareReach(sim, a, a.cave || other ? a.spawn : landing);
    /** From its own tile or over one of its sides. Over a corner there may be two walls that a hand does not get past. */
    const atHand = ({ x, y }: Point) => {
      const t = Math.floor(y) * a.w + Math.floor(x);
      return reach[t] === 1 || [t - 1, t + 1, t - a.w, t + a.w].some((o) => reach[o] === 1 && Math.abs(a.height[o]! - a.height[t]!) <= 1);
    };
    if (other) {
      layJournals(sim, a, reach);
      continue;
    }
    // Remains and the heap beside them begin at the same place, so they come to the same place.
    for (const k of [...s.packs, ...s.fallen].filter((o) => o.area === id)) if (!reach[Math.floor(k.y) * a.w + Math.floor(k.x)]) Object.assign(k, restingPlace(sim, a, reach, k));
    // What it takes to finish is no part of anybody's remains when it lies about or in a box. Out of reach it goes back to its cave, where whoever knows nothing of it looks for it.
    for (const d of s.drops.filter((o) => o.area === id && ITEMS[o.item].required && !atSource(a, o))) {
      // Behind spores as well. The mouth would let the next one in for it (`shutBy`), but it looks as closed as ever.
      const shut = a.cave && PLACES[id as PlaceId].cave === 'spores';
      if (!shut && atHand(d)) continue;
      s.drops.splice(s.drops.indexOf(d), 1);
      backToSource(sim, d.item);
    }
    for (const o of s.structures) {
      const needed = o.ruin !== undefined && o.area === id && o.box?.filter((b) => ITEMS[b.item].required);
      if (!needed || !needed.length || tilesAround(sim, o).some((t) => reach[t])) continue;
      o.box = o.box!.filter((b) => !needed.includes(b));
      for (const b of needed) backToSource(sim, b.item);
    }
    layJournals(sim, a, reach);
  }
}

/** Comes after everything else has found its place. */
export function layJournals(sim: Sim, a: Area, reach = bareReach(sim, a, a.spawn)): void {
  const { fallen, packs } = sim.state;
  for (const { journal: j } of fallen) {
    if (j.area !== a.id) continue;
    const others = [...packs, ...fallen, ...fallen.flatMap((o) => (o.journal === j ? [] : o.journal))].filter((o) => o.area === a.id);
    Object.assign(j, restingPlace(sim, a, reach, j, (at) => others.every((o) => Math.hypot(o.x - at.x, o.y - at.y) >= RUIN.apart)));
  }
}
