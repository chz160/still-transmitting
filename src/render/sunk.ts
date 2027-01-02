import { CAVES } from '../data/caves.ts';
import { SEA, type Area } from '../sim/world/area.ts';

/**
 * A room under water (`sunk` in the look of a cave) is drawn lower than it is, with water over all of its floor. Only drawn: for the simulation it is the dry floor that it always was, so nobody walks, hears or fights
 * differently in there, and no saved game sees another map. Whatever stands on the ground gets its height from `floorOf`.
 */
interface Sunk {
  /** Metres that each tile is drawn lower. */
  by: Float32Array;
  /** 1 where there is water over the floor. The step at each way in is between the two heights, and dry. */
  wet: Uint8Array;
  surface: number;
}
const known = new WeakMap<Area, Sunk | null>();

export function sunkOf(a: Area): Sunk | null {
  let s = known.get(a);
  if (s !== undefined) return s;
  const look = a.cave && CAVES[a.cave.id].look.sunk;
  s = null;
  if (look) {
    s = { by: new Float32Array(a.w * a.h), wet: new Uint8Array(a.w * a.h), surface: SEA / 2 - look.by + look.water };
    const bit = 1 << look.room;
    for (const [tile, bits] of a.cave!.rooms.entries()) {
      if (!(bits & bit)) continue;
      const inside = bits === bit;
      // What was under water already goes down by half of it, or the rock in front would hide whoever wades there.
      s.by[tile] = inside && a.height[tile]! >= SEA ? look.by : look.by / 2;
      s.wet[tile] = inside ? 1 : 0;
    }
  }
  known.set(a, s);
  return s;
}

const tileOf = (a: Area, x: number, y: number) => Math.max(0, Math.min(a.h - 1, Math.floor(y))) * a.w + Math.max(0, Math.min(a.w - 1, Math.floor(x)));

/** The height at which the ground of a tile is drawn, in metres. */
export const floorOf = (a: Area, tile: number): number => a.height[tile]! / 2 - (sunkOf(a)?.by[tile] ?? 0);
export const groundY = (a: Area, x: number, y: number): number => floorOf(a, tileOf(a, x, y));

/** Where something lies that is smaller than the water is deep: it floats, so that it can be seen. Everywhere else that is the ground. */
export function lieY(a: Area, x: number, y: number): number {
  return isSunk(a, x, y) ? sunkOf(a)!.surface - AFLOAT : groundY(a, x, y);
}
/** Whether somebody who stands there has their feet in water that is only drawn. */
export const isSunk = (a: Area, x: number, y: number): boolean => sunkOf(a)?.wet[tileOf(a, x, y)] === 1;
/** So far a thing that floats is under the surface. */
const AFLOAT = 0.03;
