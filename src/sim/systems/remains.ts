import { PLACES, type PlaceId } from '../../data/places.ts';
import { RUIN } from '../../data/ruins.ts';
import { PLAYER } from '../../data/tuning.ts';
import { canStand, obstacleDepth } from '../move.ts';
import type { Point } from '../path.ts';
import type { Sim } from '../sim.ts';
import type { AreaId } from '../types.ts';
import { G, HAZARD_GROUND, heightAt, isWater, type Area } from '../world/area.ts';
import { getArea } from '../world/world.ts';
import { isDone } from './puzzles.ts';
import { bringBack, isAtHand, reachFrom } from './required.ts';
import { groundNow } from './water.ts';

/**
 * What the dead leave behind has to be within reach of whoever comes next, who has nothing but their hands: no machete for the growth, no mask for the spores, and no way over
 * walls that closed behind somebody else. GAME_DESIGN section 7, rules 4 and 8.
 */

const HARMFUL: ReadonlySet<number> = new Set(Object.values(HAZARD_GROUND));
/** Whether a heap can lie there: on a tile of `reach`, with room to stand at it, and not on or in anything built. `dry` if it may not be in water or where it is dangerous either. */
function lies(sim: Sim, a: Area, reach: Uint8Array, x: number, y: number, dry: boolean): boolean {
  const tile = Math.floor(y) * a.w + Math.floor(x);
  if (!reach[tile] || sim.base.at(a, tile)) return false;
  // Ground that is dry for an hour is not: whoever comes for it may find it under water again.
  const ground = a.cave?.pit && isDone(sim, 'sumpDry') ? groundNow(sim, a, x, y) : a.ground[tile]!;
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
  return restingPlace(sim, a, reachFrom(sim, a, a.cave ? a.spawn : landing), sim.state.player);
}

/**
 * Brings every heap, the place of everybody who is remembered and their journals to where the next one can get at them, and whatever is needed to finish and lies elsewhere out of reach
 * back to where it came from. What lies well already stays where it is. A journal keeps clear of everything else that the button could be for.
 */
export function rescue(sim: Sim, landArea: AreaId, landing: Point): void {
  const s = sim.state;
  const reaches = new Map<AreaId, Uint8Array>();
  for (const id of new Set<AreaId>([landArea, ...s.packs.map((k) => k.area), ...s.fallen.map((o) => o.area), ...s.fallen.map((o) => o.journal.area), ...s.drops.map((d) => d.area)])) {
    const a = getArea(id);
    // Another open map than the one that they come ashore on is not theirs to get to. Whoever comes to it does so where that one begins.
    const other = !a.cave && id !== landArea;
    const reach = reachFrom(sim, a, a.cave || other ? a.spawn : landing);
    // Remains and the heap beside them begin at the same place, so they come to the same place.
    if (!other) {
      reaches.set(id, reach);
      for (const k of [...s.packs, ...s.fallen].filter((o) => o.area === id)) if (!reach[Math.floor(k.y) * a.w + Math.floor(k.x)]) Object.assign(k, restingPlace(sim, a, reach, k));
    }
    layJournals(sim, a, reach);
  }
  // What it takes to finish is no part of anybody's remains when it lies about or in a box. Out of reach it goes back to its cave, where whoever knows nothing of it looks for it.
  bringBack(sim, (o) => {
    const reach = reaches.get(o.area);
    if (!reach || o.in === 'heap') return true;
    const a = getArea(o.area);
    const t = Math.floor(o.y) * a.w + Math.floor(o.x);
    // Under a wall that waits for a deer to step out of it. It will be pushed out to whichever side is nearer to the player then, and that may be the wrong one.
    if (o.in === 'loose' && sim.base.shuts(a, t) && !sim.base.blocks(a, t, 'player')) return false;
    // Behind spores as well. The mouth would let the next one in for it (`shutBy`), but it looks as closed as ever.
    return !(a.cave && PLACES[o.area as PlaceId].cave === 'spores') && isAtHand(sim, reach, o);
  });
}

/** Comes after everything else has found its place. */
export function layJournals(sim: Sim, a: Area, reach = reachFrom(sim, a, a.spawn)): void {
  const { fallen, packs } = sim.state;
  for (const { journal: j } of fallen) {
    if (j.area !== a.id) continue;
    const others = [...packs, ...fallen, ...fallen.flatMap((o) => (o.journal === j ? [] : o.journal))].filter((o) => o.area === a.id);
    Object.assign(j, restingPlace(sim, a, reach, j, (at) => others.every((o) => Math.hypot(o.x - at.x, o.y - at.y) >= RUIN.apart)));
  }
}
