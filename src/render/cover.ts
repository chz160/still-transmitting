import type { BufferGeometry } from 'three';
import type { Turn } from '../sim/types.ts';
import { heightAt, type Area } from '../sim/world/area.ts';
import { ELEVATION } from './direction.ts';
import { cutOpen } from './lighting.ts';
import { rangesOf, type Vox } from './voxel.ts';

/** Metres along the ground for each metre that a line to the camera rises. */
const SLOPE = 1 / Math.tan(ELEVATION);

/** How many slices the outline of a model has, from its foot to its top. */
const SLICES = 24;
/** Blocks stand out at the corners. A circle of the same area is a little smaller than one around them. */
const ROUND = 0.92;

/** Four numbers for each slice: the ground that a model covers there, from west to east and from north to south, before it is turned. */
type Outline = Float32Array;
const outlines = new WeakMap<BufferGeometry, Outline>();

/**
 * What of a model could cover somebody. Takes about a millisecond, so whoever makes models ahead of time has this made too. Plants are taken
 * for round, because they nearly are; for anything `square` that would leave gaps between walls.
 */
export function outlineOf(g: BufferGeometry, square = false): Outline {
  let out = outlines.get(g);
  if (out) return out;
  outlines.set(g, (out = new Float32Array(SLICES * 4)));
  if (!g.boundingBox) g.computeBoundingBox();
  const top = g.boundingBox!.max.y;
  const pos = g.getAttribute('position');
  const index = g.index!;
  const [start, count] = rangesOf(g).main;
  for (let i = start; i < start + count; i += 3) {
    let [low, high, west, east, north, south] = [Infinity, 0, 0, 0, 0, 0];
    for (let k = i; k < i + 3; k++) {
      const v = index.getX(k);
      low = Math.min(low, pos.getY(v));
      high = Math.max(high, pos.getY(v));
      const [x, z] = [pos.getX(v), pos.getZ(v)];
      const wide = Math.hypot(x, z) * ROUND;
      west = Math.min(west, square ? x : -wide);
      east = Math.max(east, square ? x : wide);
      north = Math.min(north, square ? z : -wide);
      south = Math.max(south, square ? z : wide);
    }
    const last = Math.min(SLICES - 1, Math.floor((high / top) * SLICES));
    for (let s = Math.max(0, Math.floor((low / top) * SLICES)); s <= last; s++) {
      out[s * 4] = Math.min(out[s * 4]!, west);
      out[s * 4 + 1] = Math.max(out[s * 4 + 1]!, east);
      out[s * 4 + 2] = Math.min(out[s * 4 + 2]!, north);
      out[s * 4 + 3] = Math.max(out[s * 4 + 3]!, south);
    }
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
  /** Set for what is built, which has corners: the quarter turns that it is turned by. */
  rot?: Turn;
}

/**
 * Something too large and too open for an outline, such as a hut that people walk into: block by block. `x`, `y`, `z` is its lowest corner, and
 * `block` the size of one.
 */
export interface Bulk {
  x: number;
  y: number;
  z: number;
  block: number;
  vox: Vox;
}

/** A line of sight from a place on a body to the camera, which looks from the direction (s, c). */
interface Line {
  x: number;
  y: number;
  z: number;
  s: number;
  c: number;
  /** The picture is one that is not cut open for anybody. */
  whole?: boolean;
}

/** Places on a body that are looked for: metres to the side and above the ground. */
const BODY = [0.3, 0.7, 1.1, 1.5, 1.8].flatMap((up) => [-0.22, 0, 0.22].map((side) => [side, up] as const));
/** From the middle of a body to its near side, or branches that somebody only touches would cover them. */
const FRONT = 0.25;
/** Someone of whom no more of these places than this can be seen is covered. A hand between two branches tells nobody anything. */
const LEAST = 1;
/** Nothing on the map is so tall that it covers anyone from farther off, in metres. The highest cliffs of the ridge come to 11.2. */
export const COVER_REACH = 14;
/** Steps in which the ground is looked at, in metres. */
const STEP = 0.2;

/**
 * Whether trees, slopes, landmarks or what is built cover somebody who stands there from the camera. That has nothing to do with what the player
 * could see from where they stand. Where the picture is cut open (see `Cut`) nothing covers. Worked out from outlines rather than pixels, because pixels are only
 * there after drawing and slow to read back.
 */
export function coveredFromCamera(area: Area, standing: Iterable<Standing>, x: number, y: number, floor: number, yaw: number, bulks: readonly Bulk[] = []): boolean {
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
    if (!things.some((t) => crosses(t, line)) && !bulks.some((b) => blocked(b, line)) && !underground(area, line) && ++seen > LEAST) return false;
  }
  return true;
}

const open = (cut: 'scene' | 'ground', x: number, y: number, z: number, line: Line): boolean => !line.whole && cutOpen(cut, x, y, z, line.s, line.c);

/** What stands between a point and the camera in a picture that is not cut open for anybody, as in the scenes: the ground and what is large, and whether a thing does. */
export function wayToCamera(x: number, y: number, z: number, yaw: number) {
  const line: Line = { x, y, z, s: Math.sin(yaw), c: Math.cos(yaw), whole: true };
  return {
    /** Whether a slope or a landmark is in the way. */
    buried: (area: Area, bulks: readonly Bulk[]): boolean => underground(area, line) || bulks.some((b) => blocked(b, line)),
    /** Whether this one is. */
    crosses(t: Standing): boolean {
      // Most things are far off to the side, and nothing that grows is wider than this.
      if (Math.abs((t.x - x) * line.c - (t.z - z) * line.s) > WIDEST || (t.x - x) * line.s + (t.z - z) * line.c < -WIDEST) return false;
      return crosses(t, line);
    },
  };
}
const WIDEST = 3;

function crosses(t: Standing, line: Line): boolean {
  const outline = outlineOf(t.model, t.rot !== undefined);
  const [cos, sin] = QUARTERS[t.rot ?? 0];
  const step = t.h / SLICES;
  let inside = false;
  for (let i = Math.max(0, Math.floor((line.y - t.y) / step)); i <= SLICES; i++) {
    const y = t.y + (i + 0.5) * step;
    const flat = Math.max(0, y - line.y) * SLOPE;
    const x = line.x + line.s * flat;
    const z = line.z + line.c * flat;
    const [dx, dz] = [(x - t.x) / t.size, (z - t.z) / t.size];
    const within = i < SLICES && (t.rot === undefined ? Math.hypot(dx, dz) < outline[i * 4 + 1]! : inBlock(outline, i, dx * cos + dz * sin, dz * cos - dx * sin));
    // Only the side toward the camera is drawn, so that is where a way through must be.
    if (inside && !within && !open('scene', x, y, z, line)) return true;
    inside = within;
  }
  return false;
}

/** The same question for blocks, in steps shorter than one. */
function blocked({ x, y, z, block, vox }: Bulk, line: Line): boolean {
  const from = [(line.x - x) / block, (line.y - y) / block, (line.z - z) / block] as const;
  // For each block that the line rises.
  const way = [line.s * SLOPE, 1, line.c * SLOPE] as const;
  const size = [vox.w, vox.h, vox.d] as const;
  let [start, end] = [0, Infinity];
  for (const i of [0, 1, 2] as const) {
    if (Math.abs(way[i]) < 1e-6) {
      if (from[i] < 0 || from[i] >= size[i]) return false;
      continue;
    }
    const [a, b] = [-from[i] / way[i], (size[i] - from[i]) / way[i]];
    start = Math.max(start, Math.min(a, b));
    end = Math.min(end, Math.max(a, b));
  }
  let inside = false;
  for (let t = start; start < end; t += FINE) {
    const [i, j, k] = [from[0] + way[0] * t, from[1] + way[1] * t, from[2] + way[2] * t];
    const within = t < end && vox.get(Math.floor(i), Math.floor(j), Math.floor(k)) >= 0;
    if (inside && !within && !open('scene', x + i * block, y + j * block, z + k * block, line)) return true;
    inside = within;
    if (t >= end) return false;
  }
  return false;
}
const FINE = 0.3;

/** Cosine and sine of a quarter turn as `rot` counts them, clockwise seen from above. */
const QUARTERS = [[1, 0], [0, 1], [-1, 0], [0, -1]] as const;

const inBlock = (o: Outline, slice: number, x: number, z: number) => x > o[slice * 4]! && x < o[slice * 4 + 1]! && z > o[slice * 4 + 2]! && z < o[slice * 4 + 3]!;

function underground(area: Area, line: Line): boolean {
  let inside = false;
  for (let flat = 0; flat < COVER_REACH; flat += STEP) {
    const x = line.x + line.s * flat;
    const y = line.y + flat / SLOPE;
    const z = line.z + line.c * flat;
    const within = heightAt(area, Math.floor(x), Math.floor(z)) / 2 > y;
    if (inside && !within && !open('ground', x, y, z, line)) return true;
    inside = within;
  }
  return false;
}
