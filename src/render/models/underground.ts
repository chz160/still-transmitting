import type { BufferGeometry } from 'three';
import type { DecorKind } from '../../data/caves.ts';
import type { HazardId } from '../../data/hazards.ts';
import type { NodeKind } from '../../data/nodes.ts';
import type { CaveId } from '../../data/places.ts';
import { hash2 } from '../../sim/world/noise.ts';
import { emptyMesh, meshShadow, meshVox, shade, toGeometry, Vox } from '../voxel.ts';
import { casesGeometry, coilsGeometry, heaterGeometry, rackGeometry, shelfGeometry, tinsGeometry } from './store.ts';

/** What makes each cave look like itself, and what closes the gaps in them. */

const ROOT = 0x7a5c3c;
const ROOT_PALE = 0xb39468;
const STONE = [0x9a9c94, 0x82857f, 0x6f726c];
const LEAF = [0x4f8f7a, 0x3f7a68, 0x5fa58c];
const TIP = 0x6fc4a4;
const IRON = 0x5b6670;
const RUST = 0x8a4b32;
/** The root under the mast: bark that has gone black, and what shines through it. */
const BARK = 0x4a3436;
const AMBER = 0xffb648;
const AMBER_DEEP = 0xc9782c;
/** The same once the root has burnt out: bark, and what is left of the light in it. */
const CHARRED = 0x2a2224;
const ASH = 0x5d5552;

const pick = (from: readonly number[], ...at: [number, number, number]) => from[Math.floor(hash2(...at) * from.length)]!;

function make(v: Vox, size: number, shadow = false): BufferGeometry {
  const o = { size, origin: [v.w / 2, 0, v.d / 2] as [number, number, number], upright: true };
  const m = meshVox(emptyMesh(), v, o);
  return toGeometry(shadow ? meshShadow(m, v, o) : m);
}

/** Stalks as thick as an arm, grown into each other from side to side and from the floor to the top, with a rim that shines. */
function growth(wide: number, deep: number, high: number, seed: number): Vox {
  const v = new Vox(wide, high + 2, deep);
  for (let x = 0; x < wide; x++) for (let z = 0; z < deep; z++) {
    const edge = Math.min(z, deep - 1 - z);
    const h = high - 2 + Math.round(hash2(x >> 1, z >> 1, seed) * 3) - (edge ? 0 : 2);
    if (!edge && hash2(x >> 1, z, seed + 1) < 0.35) continue;
    for (let y = 0; y < h; y++) v.set(x, y, z, y === h - 1 ? TIP : shade(pick(LEAF, x >> 1, (y >> 2) + z * 5, seed + 2), -0.2 + (y / h) * 0.3), y === h - 1 && hash2(x, z, seed + 3) < 0.4);
  }
  // Shoots that wind across the front and the back of it.
  for (const z of [0, deep - 1]) for (let x = 0; x < wide; x++) for (const k of [0.3, 0.6]) v.set(x, Math.round(high * k + Math.sin(x * 0.9 + k * 9 + z) * 1.6), z, ROOT_PALE);
  return v;
}

function rubble(wide: number, deep: number, high: number, seed: number): Vox {
  const v = new Vox(wide, high + 1, deep);
  for (let x = 0; x < wide; x++) for (let z = 0; z < deep; z++) {
    const slope = Math.abs(z - (deep - 1) / 2) / (deep / 2);
    const h = Math.round(high * (1 - slope * 0.45) - hash2(x >> 1, z >> 1, seed) * 2.6);
    for (let y = 0; y < h; y++) v.set(x, y, z, shade(pick(STONE, x >> 1, (y >> 1) * 7 + (z >> 1), seed + 1), (hash2(x >> 1, y >> 1, seed + 2) - 0.5) * 0.14));
  }
  // A beam that did not hold it.
  const mid = Math.floor(high * 0.55);
  v.box(0, mid, 0, wide, 1, 1, 0x8a6a45).box(Math.floor(wide * 0.6), 1, 0, 1, mid, 1, 0x7d5d37);
  return v;
}

/** Bracts that stand open like cups and never stop smoking. One can see past them and over them. */
function spores(): Vox {
  const v = new Vox(12, 13, 12);
  for (const [x, z, h] of [[1, 5, 8], [4, 2, 5], [5, 8, 10], [8, 4, 7], [10, 7, 9], [3, 9, 4], [8, 10, 5]] as const) {
    v.box(x, 0, z, 1, h, 1, 0xc9bfa2).box(x - 1, h, z - 1, 3, 1, 3, 0xd9a53a).set(x, h + 1, z, 0xffe0a0, true);
    v.set(x - 1, h + 1, z - 1, 0xffc65c, true).set(x + 1, h + 1, z + 1, 0xffc65c, true);
  }
  return v;
}

/** One block is 0.1 m, and the mouths are three metres wide. */
export type BarrierKind = 'growth' | 'rubble' | 'spores' | 'mouthGrowth' | 'mouthRubble';
export const BARRIER_MODELS: Record<BarrierKind, (seed: number) => BufferGeometry> = {
  growth: (s) => make(growth(10, 6, 13, s + 1), 0.1, true),
  rubble: (s) => make(rubble(10, 9, 12, s + 2), 0.1, true),
  spores: () => make(spores(), 0.1),
  mouthGrowth: (s) => make(growth(24, 8, 14, s + 3), 0.125, true),
  mouthRubble: (s) => make(rubble(24, 10, 14, s + 4), 0.125, true),
};

/** Cut stalks and stones to the sides, low enough to walk over, with a clear way between them. */
const leftovers = (wide: number, stone: boolean): Vox => {
  const v = new Vox(wide, 4, 10);
  for (let x = 0; x < wide; x++) for (let z = 0; z < 10; z++) {
    const side = Math.min(x, wide - 1 - x) / wide;
    if (hash2(x >> 1, z >> 1, 71) > 0.62 - side * 1.6) continue;
    const h = side < 0.12 ? 3 : 1;
    for (let y = 0; y < h; y++) v.set(x, y, z, stone ? pick(STONE, x >> 1, z >> 1, 72) : y === h - 1 && h > 1 ? 0xc3d9a8 : pick(LEAF, x >> 1, z >> 1, 73));
  }
  return v;
};
export const BARRIER_REMAINS: Partial<Record<NodeKind, () => BufferGeometry>> = {
  growth: () => make(leftovers(10, false), 0.1),
  rubble: () => make(leftovers(10, true), 0.1),
  mouthGrowth: () => make(leftovers(24, false), 0.125),
  mouthRubble: () => make(leftovers(24, true), 0.125),
};

/** One square metre of a hazard, in a few versions, so that no pattern shows. They lie so low that they can be walked over. */
export const HAZARD_VARIANTS = 3;
export const HAZARD_MODELS: Record<HazardId, (seed: number) => BufferGeometry> = {
  /** Dry roots as thick as a wrist that run over the ground and over each other, with ends that stick up. */
  roots: (s) => {
    const v = new Vox(12, 4, 12);
    const strand = (along: boolean, from: number, bend: number, y: number, c: number) => {
      for (let i = 0; i < 12; i++) {
        const o = Math.round(from + Math.sin(i * 0.5 + bend) * 1.7);
        const tone = shade(c, (hash2(i >> 2, from, s + 83) - 0.5) * 0.16);
        // It arches over what it crosses.
        const h = y + (i > 3 && i < 8 && y ? 1 : 0);
        for (const w of [0, 1]) if (along) v.set(i, h, o + w, w ? tone : shade(tone, 0.16)); else v.set(o + w, h, i, w ? tone : shade(tone, 0.16));
      }
    };
    strand(true, 2 + (s % 3), s, 0, 0x86684a);
    if (s % 2) strand(true, 8, s * 1.7, 0, 0x7a5c3c);
    strand(false, 4 + (s % 4), s * 2.3, 1, 0xa88a62);
    const [x, z] = [1 + (s % 9), 2 + ((s * 5) % 8)];
    v.box(x, 0, z, 1, 4, 1, 0xc9ac7c).box(11 - x, 0, 11 - z, 1, 3, 1, 0xb39468);
    return make(v, 1 / 12);
  },
  /** A plate of thin ice, cracked off at the corners. It lies on the water, so its floor is the surface. */
  chill: (s) => {
    const v = new Vox(12, 1, 12);
    const [w, d] = [7 + (s % 4), 6 + ((s * 3) % 5)];
    v.box(1, 0, 1, w, 1, d, 0xbfdbe6).box(2, 0, 2, w - 3, 1, d - 3, 0xdcedf4);
    v.box(1, 0, 1, 2 + (s % 2), 1, 1, -1).box(1, 0, 1, 1, 1, 3, -1).box(w - 1, 0, d - 1, 2, 1, 2, -1).box(w, 0, 1, 1, 1, 2, -1);
    v.box(w >> 1, 0, d - 1, 1, 1, 2, 0x8fb4c4);
    return make(v, 1 / 12);
  },
  /** Knuckles of the root with a hole in each. They stand up while it swells (`caverns.ts`). */
  pores: (s) => {
    const v = new Vox(12, 3, 12);
    for (let i = 0; i < 12; i++) v.set(i, 0, Math.round(5 + Math.sin(i * 0.6 + s) * 2), BARK);
    for (const [x, z] of [[1 + (s % 3), 1], [6, 6 + (s % 3)]] as const) {
      v.box(x, 0, z, 4, 1, 4, AMBER_DEEP).box(x, 0, z, 1, 1, 1, -1).box(x + 3, 0, z + 3, 1, 1, 1, -1).box(x + 3, 0, z, 1, 1, 1, -1).box(x, 0, z + 3, 1, 1, 1, -1);
      v.box(x + 1, 1, z, 2, 1, 1, 0xe39a3c).box(x + 1, 1, z + 3, 2, 1, 1, 0xe39a3c).box(x, 1, z + 1, 1, 1, 2, 0xe39a3c).box(x + 3, 1, z + 1, 1, 1, 2, 0xe39a3c);
      v.box(x + 1, 0, z + 1, 2, 1, 2, 0x2a1410);
    }
    return make(v, 1 / 12);
  },
};

/** What rises from a pore: loose flakes up to a man's height, which are stretched and thinned while it blows. Few and large, because there are hundreds of pores. */
export function cloudGeometry(): BufferGeometry {
  const v = new Vox(6, 9, 6);
  for (const [x, y, z] of [[2, 0, 2], [4, 1, 3], [1, 2, 4], [3, 4, 1], [0, 5, 3], [4, 6, 4], [2, 8, 2]] as const) v.set(x, y, z, y % 3 ? 0xffc65c : 0xfff0c0, true);
  return make(v, 0.16);
}

export type ScenicKind = Exclude<DecorKind, 'relay'>;
export const DECOR_MODELS: Record<ScenicKind, () => BufferGeometry> = {
  /** A quarter of the trunk that goes down through the great cellar. Four of them stand together. */
  trunk: () => {
    const v = new Vox(12, 26, 12);
    for (let x = 0; x < 12; x++) for (let z = 0; z < 12; z++) {
      const h = 23 + Math.round(hash2(x >> 1, z >> 1, 91) * 3);
      for (let y = 0; y < h; y++) v.set(x, y, z, shade(ROOT, (hash2(x >> 1, (y >> 3) + (z >> 1) * 5, 92) - 0.5) * 0.3 - (hash2(x >> 1, z >> 1, 93) < 0.3 ? 0.12 : 0)));
    }
    return make(v, 1 / 12, true);
  },
  /** A pump that has not run for years: a drum, a wheel and a pipe into the floor. */
  pump: () => {
    const v = new Vox(12, 13, 12);
    v.box(1, 0, 1, 10, 2, 10, 0x4a525a).box(2, 2, 3, 6, 6, 6, IRON).box(3, 8, 4, 4, 1, 4, shade(IRON, 0.15)).box(4, 9, 5, 2, 3, 2, RUST).box(2, 11, 5, 6, 1, 2, 0xb5502f).box(4, 11, 3, 2, 1, 6, 0xb5502f);
    v.box(8, 3, 5, 3, 2, 2, RUST).box(9, 0, 5, 2, 5, 2, RUST).box(2, 4, 9, 6, 1, 1, shade(IRON, -0.2)).set(3, 6, 9, 0xe9e4d2).set(6, 6, 9, 0xe9e4d2);
    v.paint((x, y, z, c) => (hash2(x >> 1, y * 3 + (z >> 1), 94) < 0.16 ? shade(RUST, -0.1) : c));
    return make(v, 1 / 12, true);
  },
  /** Where all of the root comes together. Bark that has split over what shines inside it, and arms that run off to every side. */
  heart: () => heart(true),
  tins: tinsGeometry,
  coils: coilsGeometry,
  rack: rackGeometry,
  cases: casesGeometry,
  shelf: shelfGeometry,
  heater: heaterGeometry,
};

/** Alive, or burnt out: the same bark, and nothing behind it that shines. */
export function heart(alive: boolean): BufferGeometry {
  const v = new Vox(25, 18, 25);
  v.blob(12.5, 6, 12.5, 11, 11, 11, (x, y, z, r) => (y < 0 || (r < 0.8 && r > 0.6) ? -1 : r > 0.8 && hash2(x >> 2, (y >> 2) + (z >> 2) * 9, 95) < 0.52 ? shade(alive ? BARK : CHARRED, (hash2(x >> 1, y + z, 96) - 0.5) * 0.2) : -1));
  for (let x = 0; x < 25; x++) for (let z = 0; z < 25; z++) for (let y = 0; y < 16; y++) {
    if (Math.hypot((x - 12) / 9.4, (y - 6) / 9.4, (z - 12) / 9.4) < 1 && v.get(x, y, z) < 0) v.set(x, y, z, alive ? (hash2(x >> 1, y >> 1, 97 + z) < 0.5 ? AMBER : 0xffd27a) : hash2(x >> 1, y >> 1, 97 + z) < 0.3 ? ASH : 0x1d1819, alive);
  }
  for (let k = 0; k < 8; k++) for (let i = 8; i < 13; i++) v.box(Math.round(12 + Math.cos(k * 0.785) * i), 0, Math.round(12 + Math.sin(k * 0.785) * i), 2, 2, 2, alive ? BARK : CHARRED);
  return make(v, 0.125, true);
}

/** Knots of the root that light the Choir. Told from the ship's lamps of the other caves by their shape. */
export function rootLightGeometry(alive = true): BufferGeometry {
  const v = new Vox(12, 16, 12);
  const [bark, knot, tip] = alive ? [BARK, AMBER, 0xffe0a0] : [CHARRED, ASH, ASH];
  v.box(5, 0, 5, 3, 9, 3, bark).box(3, 0, 6, 2, 3, 2, bark).box(8, 0, 4, 2, 4, 2, bark).box(6, 0, 2, 1, 2, 3, bark).box(5, 0, 8, 2, 2, 3, bark);
  v.box(4, 8, 4, 5, 5, 5, knot, alive).box(5, 13, 5, 3, 1, 3, tip, alive);
  for (const [x, z] of [[3, 3], [9, 3], [3, 9], [9, 9]] as const) v.box(x, 6, z, 1, 6, 1, shade(bark, 0.12));
  return make(v, 0.1, true);
}

/** What is on the rock walls. A piece is a metre wide, stands at the foot of the wall behind it, and is drawn against the wall at -z. */
export const WALL_MODELS: Partial<Record<CaveId, { share: number; make: () => BufferGeometry }>> = {
  /** Roots that have come through the rock and hang down to the floor. */
  rootcellar: {
    share: 0.5,
    make: () => {
      const v = new Vox(12, 18, 4);
      for (const [x, k] of [[2, 0], [5, 1], [9, 2]] as const) for (let y = 0; y < 18 - k * 2; y++) {
        const o = Math.round(x + Math.sin(y * 0.4 + k * 2) * 1.3);
        v.box(o, y, 0, y < 4 ? 2 : 1, 1, y < 3 ? 3 : 1, shade(k === 1 ? ROOT_PALE : ROOT, (hash2(y >> 1, k, 98) - 0.5) * 0.2));
      }
      return make(v, 1 / 12);
    },
  },
  /** Two pipes along the wall, and a mark that shows how high the water once stood. */
  sump: {
    share: 1,
    make: () => {
      const v = new Vox(12, 14, 3);
      v.box(0, 10, 0, 12, 2, 2, IRON).box(0, 7, 0, 12, 1, 1, RUST).box(5, 9, 0, 2, 4, 3, shade(IRON, -0.25)).box(0, 3, 0, 12, 1, 1, 0xb9c4c8).box(8, 7, 0, 1, 4, 1, RUST);
      return make(v, 1 / 12);
    },
  },
  choir: { share: 0.4, make: () => threads(true) },
};

/** Threads of the root that shine through the rock, or did. */
export function threads(alive: boolean): BufferGeometry {
  const v = new Vox(12, 18, 2);
  for (const [x, k] of [[3, 0], [8, 1]] as const) for (let y = 0; y < 18 - k * 5; y++) v.set(Math.round(x + Math.sin(y * 0.5 + k * 3) * 1.8), y, 0, y % 5 === 4 ? (alive ? 0xffd27a : ASH) : alive ? AMBER_DEEP : CHARRED, alive);
  return make(v, 1 / 12);
}
