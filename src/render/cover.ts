import type { BufferGeometry } from 'three';
import { heightAt, type Area } from '../sim/world/area.ts';
import { ELEVATION } from './direction.ts';
import { cutOpen } from './lighting.ts';
import { rangesOf } from './voxel.ts';

/** Metres along the ground for each metre that a line to the camera rises. */
const SLOPE = 1 / Math.tan(ELEVATION);

/** How many slices the outline of a model has, from its foot to its top. */
const SLICES = 24;
/** Blocks stand out at the corners. A circle of the same area is a little smaller than one around them. */
const ROUND = 0.92;

const outlines = new WeakMap<BufferGeometry, Float32Array>();

/** Half the width of a model at each height, as if it were turned on a lathe. Trees nearly are. */
function outlineOf(g: BufferGeometry): Float32Array {
  let out = outlines.get(g);
  if (out) return out;
  outlines.set(g, (out = new Float32Array(SLICES)));
  if (!g.boundingBox) g.computeBoundingBox();
  const top = g.boundingBox!.max.y;
  const pos = g.getAttribute('position');
  const index = g.index!;
  const [start, count] = rangesOf(g).main;
  for (let i = start; i < start + count; i += 3) {
    let [low, high, wide] = [Infinity, 0, 0];
    for (let k = i; k < i + 3; k++) {
      const v = index.getX(k);
      low = Math.min(low, pos.getY(v));
      high = Math.max(high, pos.getY(v));
      wide = Math.max(wide, Math.hypot(pos.getX(v), pos.getZ(v)));
    }
    const last = Math.min(SLICES - 1, Math.floor((high / top) * SLICES));
    for (let s = Math.max(0, Math.floor((low / top) * SLICES)); s <= last; s++) out[s] = Math.max(out[s]!, wide * ROUND);
  }
  return out;
}

/** Something that stands on the map, as drawn. */
export interface Standing {
  x: number;
  y: number;
  z: number;
  /** Height, and how much larger than its model it is drawn. */
  h: number;
  size: number;
  model: BufferGeometry;
}

/** A line of sight from a place on a body to the camera, which looks from the direction (s, c). */
interface Line {
  x: number;
  y: number;
  z: number;
  s: number;
  c: number;
}

/** Places on a body that are looked for: metres to the side and above the ground. */
const BODY = [0.3, 0.7, 1.1, 1.5, 1.8].flatMap((up) => [-0.22, 0, 0.22].map((side) => [side, up] as const));
/** From the middle of a body to its near side, or branches that somebody only touches would cover them. */
const FRONT = 0.25;
/** Someone of whom no more of these places than this can be seen is covered. A hand between two branches tells nobody anything. */
const LEAST = 1;
/** Nothing on the map is so tall that it covers anyone from farther off, in metres. */
export const COVER_REACH = 14;
/** Steps in which the ground is looked at, in metres. */
const STEP = 0.2;

/**
 * Whether trees or slopes cover somebody who stands there from the camera. That has nothing to do with what the player could see from where
 * they stand. Where the picture is cut open (see `Cut`) nothing covers. Worked out from outlines rather than pixels, because pixels are only
 * there after drawing and slow to read back.
 */
export function coveredFromCamera(area: Area, standing: Iterable<Standing>, x: number, y: number, floor: number, yaw: number): boolean {
  const s = Math.sin(yaw);
  const c = Math.cos(yaw);
  const things = [...standing].filter((t) => {
    const right = (t.x - x) * c - (t.z - y) * s;
    const toward = (t.x - x) * s + (t.z - y) * c;
    return Math.abs(right) < 2 && toward > -2 && toward < COVER_REACH;
  });
  let seen = 0;
  for (const [side, up] of BODY) {
    const line = { x: x + side * c + FRONT * s, y: floor + up, z: y - side * s + FRONT * c, s, c };
    if (!things.some((t) => crosses(t, line)) && !underground(area, line) && ++seen > LEAST) return false;
  }
  return true;
}

function crosses(t: Standing, line: Line): boolean {
  const outline = outlineOf(t.model);
  const step = t.h / SLICES;
  let inside = false;
  for (let i = Math.max(0, Math.floor((line.y - t.y) / step)); i <= SLICES; i++) {
    const y = t.y + (i + 0.5) * step;
    const flat = Math.max(0, y - line.y) * SLOPE;
    const x = line.x + line.s * flat;
    const z = line.z + line.c * flat;
    const within = i < SLICES && Math.hypot(x - t.x, z - t.z) < outline[i]! * t.size;
    // Only the side toward the camera is drawn, so that is where a way through must be.
    if (inside && !within && !cutOpen('scene', x, y, z, line.s, line.c)) return true;
    inside = within;
  }
  return false;
}

function underground(area: Area, line: Line): boolean {
  let inside = false;
  for (let flat = 0; flat < COVER_REACH; flat += STEP) {
    const x = line.x + line.s * flat;
    const y = line.y + flat / SLOPE;
    const z = line.z + line.c * flat;
    const within = heightAt(area, Math.floor(x), Math.floor(z)) / 2 > y;
    if (inside && !within && !cutOpen('ground', x, y, z, line.s, line.c)) return true;
    inside = within;
  }
  return false;
}
