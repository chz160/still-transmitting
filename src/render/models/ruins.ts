import type { BufferGeometry } from 'three';
import type { StructureKind } from '../../data/structures.ts';
import { hash2 } from '../../sim/world/noise.ts';
import { emptyMesh, meshShadow, meshVox, shade, toGeometry, Vox } from '../voxel.ts';

/**
 * What the island makes of a camp that nobody looks after, and what lies there of those who have died. A ruin must never be taken for the player's own camp, nor for a sound one after a
 * raid. That one is dark with fresh breaks in it; this one is grey, green and crooked, and nothing about it is recent.
 */

const MOSS = 0x7d9a3e;
const DEEP = 0x55752f;
const VINE = 0x4a6b2e;
const LEAF = 0x8fb04a;
const BLOOM = 0xe6ecd0;
const GREY = 0x8b8c7c;
const ASH = 0x9d9a92;
const COAL = 0x34312d;

/** How many ways there are for the same piece to go to ruin, so that a row of walls does not look like one wall many times. */
export const WAYS = 3;
/** Room around a piece for what grows on it, in blocks. */
const ROOM = 2;

const mix = (a: number, b: number, t: number): number => [16, 8, 0].reduce((c, s) => c | (Math.round(((a >> s) & 255) * (1 - t) + ((b >> s) & 255) * t) << s), 0);

/** How far each way leans, to the side for each metre of height, along its own x and z. */
const LEANS: readonly (readonly [number, number])[] = [[0.2, 0.07], [-0.15, 0.13], [0.06, -0.22]];
/** Too low to lean, or it holds something. */
const UPRIGHT: ReadonlySet<StructureKind> = new Set(['campfire', 'spikeTrap', 'snare', 'storage', 'workbench']);
export const leanOf = (kind: StructureKind, way: number): readonly [number, number] => (UPRIGHT.has(kind) ? [0, 0] : LEANS[way % LEANS.length]!);

/** How much of the height is still there, at the best and at the worst place. */
const STANDS: Partial<Record<StructureKind, readonly [number, number]>> = {
  wall: [0.95, 0.4], stoneWall: [0.95, 0.35], gate: [1, 0.6], shelter: [0.95, 0.4], storage: [1, 1], workbench: [1, 0.7], campfire: [1, 1], spikeTrap: [0.8, 0.4], snare: [0.7, 0.7], collector: [1, 0.55], dryingRack: [1, 0.5], standingTorch: [0.75, 0.75],
};

/** The finished piece, `way` it went. Whatever is broken off is gone: here it has been lying about for years and has sunk into the ground. */
export function overgrow(was: Vox, kind: StructureKind, way: number): Vox {
  const v = new Vox(was.w + ROOM * 2, was.h + 1, was.d + ROOM * 2);
  const [best, worst] = STANDS[kind]!;
  const luck = (x: number, z: number, n: number) => hash2(Math.floor(x / 3) + way * 31, Math.floor(z / 3) + 7, n);
  for (let z = 0; z < was.d; z++) {
    for (let x = 0; x < was.w; x++) {
      const side = [x / was.w, z / was.d, 1 - x / was.w][way % 3]!;
      const high = Math.max(1, Math.round(was.h * (best - (best - worst) * Math.min(1, luck(x, z, 5) * 0.5 + side * 0.7))));
      for (let y = 0; y < Math.min(high, was.h); y++) {
        const c = was.get(x, y, z);
        // Leaves rot away first, and the poles show.
        if (c < 0 || (kind === 'shelter' && y > 1 && x > 0 && z > 1 && z < 18 && luck(y, z, 11 + (x < 10 ? 0 : 1)) < 0.4)) continue;
        // Grey with age, and in patches, not block by block: that would cost four times the triangles.
        v.set(x + ROOM, y, z + ROOM, shade(mix(c & 0xffffff, GREY, 0.55), (hash2(Math.floor(y / 5), way, 3) - 0.6) * 0.2));
      }
    }
  }
  if (kind === 'campfire') coldAshes(v);
  settle(v);
  grow(v, kind, way);
  return v;
}

/** No wood, no black: rain has made one grey cake of it, with a few coals in it. */
function coldAshes(v: Vox): void {
  const m = v.w / 2;
  for (let y = 0; y < v.h; y++) for (let z = 4; z < v.d - 4; z++) for (let x = 4; x < v.w - 4; x++) if (Math.hypot(x + 0.5 - m, z + 0.5 - m) < 3.2) v.set(x, y, z, y ? -1 : ASH);
  v.box(m - 2, 1, m - 1, 2, 1, 1, COAL).box(m + 1, 1, m, 1, 1, 2, COAL);
}

/** What has nothing under it any more has come down long ago. */
function settle(v: Vox): void {
  const held = new Uint8Array(v.w * v.h * v.d);
  const todo: number[] = [];
  const visit = (x: number, y: number, z: number) => {
    const i = x + v.w * (y + v.h * z);
    if (v.get(x, y, z) < 0 || held[i]) return;
    held[i] = 1;
    todo.push(x, y, z);
  };
  for (let z = 0; z < v.d; z++) for (let x = 0; x < v.w; x++) visit(x, 0, z);
  while (todo.length) {
    const [z, y, x] = [todo.pop()!, todo.pop()!, todo.pop()!];
    for (let i = 0; i < 27; i++) visit(x + (i % 3) - 1, y + (Math.floor(i / 3) % 3) - 1, z + Math.floor(i / 9) - 1);
  }
  held.forEach((ok, i) => ok || (v.data[i] = -1));
}

/** Moss on what is flat, vines down the sides, and tufts around the foot. */
function grow(v: Vox, kind: StructureKind, way: number): void {
  const tops: [number, number, number][] = [];
  for (let z = 0; z < v.d; z++) {
    for (let x = 0; x < v.w; x++) {
      let y = v.h - 1;
      while (y >= 0 && v.get(x, y, z) < 0) y--;
      if (y >= 0) tops.push([x, y, z]);
    }
  }
  const cold = kind === 'campfire';
  for (const [x, y, z] of tops) {
    const here = hash2(Math.floor(x / 4) + way * 13, Math.floor(z / 4), 21);
    if (here < (cold ? 0.25 : 0.72) && !(cold && y === 0)) v.set(x, y, z, here < 0.4 ? MOSS : DEEP);
  }
  // Each vine keeps to its own side and hangs from wherever the piece still reaches there.
  if (!cold && kind !== 'spikeTrap' && kind !== 'snare') {
    for (const [i, [dx, dz]] of ([[0, 1], [1, 0], [0, -1], [-1, 0]] as const).entries()) {
      const from = ROOM + 1 + Math.floor(hash2(i, way, 33) * (v.w - ROOM * 2 - 5));
      const wide = 2 + Math.floor(hash2(i, way, 35) * 2);
      for (let k = from; k < from + wide; k++) {
        const bare = Math.floor(hash2(k, i + way * 5, 37) * 5);
        for (let y = v.h - 1, hung = false; y >= (hung ? 0 : bare); y--) {
          // The outermost block on this side at this height.
          let n = 0;
          const at = (n: number) => (dx ? [dx > 0 ? v.w - 1 - n : n, k] : [k, dz > 0 ? v.d - 1 - n : n]) as [number, number];
          while (n < ROOM + 4 && v.get(at(n)[0], y, at(n)[1]) < 0) n++;
          if (n < 1 || n >= ROOM + 4) continue;
          hung = true;
          v.set(at(n - 1)[0], y, at(n - 1)[1], (y + k) % 5 === 0 ? LEAF : VINE);
        }
      }
    }
  }
  for (let i = 0; i < 5; i++) {
    const edge = hash2(i, way, 41);
    const along = Math.floor(hash2(i, way, 43) * v.w);
    const [x, z] = [[along, 0], [along, v.d - 1], [0, along], [v.w - 1, along]][Math.floor(edge * 4)]! as [number, number];
    const h = 2 + Math.floor(hash2(i, way, 45) * 3);
    if (v.get(x, 0, z) < 0) v.box(x, 0, z, 1, h, 1, i % 2 ? LEAF : MOSS);
  }
}

function make(v: Vox, size: number, shadow = true): BufferGeometry {
  const o = { size, origin: [v.w / 2, 0, v.d / 2] as [number, number, number], upright: true };
  const m = meshVox(emptyMesh(), v, o);
  return toGeometry(shadow ? meshShadow(m, v, o) : m);
}
const made = new Map<string, BufferGeometry>();
const once = (name: string, build: () => BufferGeometry) => made.get(name) ?? made.set(name, build()).get(name)!;

/** What has grown where a piece of the camp once stood: ferns, a mound with something of the camp in it, or flowers. Nobody is hidden by it. */
export const SPROUTS = 3;
export const sproutGeometry = (n: number): BufferGeometry =>
  once(`sprout ${n}`, () => {
    const v = new Vox(11, 6, 11);
    if (n === 0) {
      // Fronds that rise from the middle and hang over at the end.
      for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) v.box(5 + dx, 0, 5 + dz, 1, 3, 1, VINE).box(5 + dx * 2, 3, 5 + dz * 2, 1, 1, 1, MOSS).box(5 + dx * 3, 3, 5 + dz * 3, 1, 1, 1, LEAF).box(5 + dx * 4, 2, 5 + dz * 4, 1, 1, 1, LEAF);
      return make(v.box(5, 0, 5, 1, 4, 1, DEEP), 0.1, false);
    }
    if (n === 1) {
      v.box(2, 0, 3, 7, 1, 6, DEEP).box(3, 1, 4, 5, 1, 4, MOSS);
      v.box(1, 0, 1, 1, 1, 9, mix(0x8a673d, GREY, 0.6)).box(8, 0, 0, 1, 2, 5, mix(0x8a673d, GREY, 0.5)).box(5, 2, 5, 1, 2, 1, LEAF);
      return make(v, 0.1, false);
    }
    for (const [x, z, h] of [[2, 3, 3], [5, 6, 4], [8, 2, 2], [7, 8, 3], [3, 8, 2]] as const) v.box(x, 0, z, 1, h, 1, VINE).box(x, h, z, 1, 1, 1, BLOOM);
    return make(v.box(3, 0, 3, 4, 1, 4, MOSS), 0.1, false);
  });

/** Somebody has laid a sail over them, and stones on its edge. Nothing of them is to be seen, only that a person lies there. */
export const shroudGeometry = (): BufferGeometry =>
  once('shroud', () => {
    const CLOTH = 0xd6cfb6;
    const v = new Vox(17, 5, 9);
    v.box(1, 0, 1, 15, 1, 7, shade(CLOTH, -0.16)).box(2, 1, 2, 13, 1, 5, shade(CLOTH, -0.05)).box(2, 2, 3, 4, 1, 3, CLOTH).box(7, 2, 2, 4, 1, 5, CLOTH).box(12, 2, 3, 3, 1, 3, shade(CLOTH, -0.05));
    for (const [x, z] of [[0, 0], [15, 1], [0, 7], [15, 7]] as const) v.box(x, 0, z, 2, 2, 1, shade(GREY, (hash2(x, z) - 0.3) * 0.3));
    // Something has begun to grow at the foot.
    return make(v.box(13, 0, 8, 1, 2, 1, MOSS).box(3, 0, 0, 1, 2, 1, LEAF).box(10, 1, 1, 1, 1, 7, 0xe0672f).box(10, 2, 2, 1, 1, 5, 0xe0672f), 0.09);
  });

/** A book in oilcloth on a flat stone, open, with a ribbon in the orange of the expedition. Its pages are what is palest about a ruin. */
export const journalGeometry = (): BufferGeometry =>
  once('journal', () => {
    const v = new Vox(12, 6, 10);
    v.box(0, 0, 1, 12, 2, 8, shade(GREY, 0.05)).box(1, 0, 0, 10, 1, 10, shade(GREY, -0.12)).box(0, 1, 6, 3, 1, 3, MOSS);
    v.box(1, 2, 2, 10, 1, 7, 0x5a4636).box(2, 3, 3, 4, 1, 5, 0xf6eed6, true).box(6, 3, 3, 4, 1, 5, 0xe8dec0, true).box(3, 3, 4, 2, 1, 1, 0x9a907a).box(3, 3, 6, 2, 1, 1, 0x9a907a).box(7, 3, 4, 2, 1, 1, 0x9a907a);
    return make(v.box(9, 3, 6, 1, 1, 4, 0xe0672f).box(9, 1, 9, 1, 2, 1, 0xe0672f), 0.075);
  });

/** All that is left of the oldest camps: stones piled up around a plank, which has something orange tied to it. Whoever wrote a name on it did so long ago. */
export const markerGeometry = (): BufferGeometry =>
  once('marker', () => {
    const v = new Vox(14, 15, 10);
    for (let i = 0; i < 9; i++) v.box(1 + Math.round((i % 3) * 4 + hash2(i, 1) * 1.4), 0, 1 + Math.round(Math.floor(i / 3) * 2.6), 3, 2, 3, shade(GREY, (hash2(i, 2) - 0.5) * 0.36));
    v.box(4, 2, 3, 6, 2, 4, shade(GREY, 0.1)).box(4, 3, 3, 3, 1, 4, MOSS).box(1, 1, 6, 3, 1, 3, DEEP);
    const plank = mix(0x8a673d, GREY, 0.45);
    v.box(5, 4, 4, 4, 9, 1, plank).box(6, 13, 4, 2, 1, 1, plank);
    for (const y of [9, 7]) v.box(6, y, 5, y === 9 ? 2 : 3, 1, 1, shade(plank, -0.45));
    return make(v.box(4, 11, 3, 6, 1, 3, 0xe0672f).box(9, 8, 5, 1, 3, 1, 0xe0672f), 0.1);
  });
