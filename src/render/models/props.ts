import type { BufferGeometry } from 'three';
import type { NodeKind } from '../../data/nodes.ts';
import { hash2 } from '../../sim/world/noise.ts';
import { emptyMesh, meshShadow, meshVox, shade, toGeometry, Vox } from '../voxel.ts';
import { doorGeometry } from './caves.ts';
import { BARRIER_MODELS } from './underground.ts';

const PINE = [0x2f5a3c, 0x376746, 0x2a5036];
const BIRCH = [0x7f9a45, 0x8fa94e, 0x6f8a3d];
const PALE = [0xd8d3bd, 0xe6e0cb, 0xc6c2ac];

/** Mostly the first colour. Blocks of 2×2×2 share a tone, which reads as clumps rather than noise and lets faces merge. */
const pick3 = (c: number[], x: number, y: number, z: number, seed: number) => {
  const r = hash2((x >> 1) + (z >> 1) * 31, (y >> 1) * 7 + (z >> 1), seed);
  return r < 0.62 ? c[0]! : r < 0.84 ? c[1]! : c[2]!;
};

/** `coarse` shadows suit anything solid. Thin things keep their own shape. */
function geo(v: Vox, size: number, coarse = true): BufferGeometry {
  const o = { size, origin: [v.w / 2, 0, v.d / 2] as [number, number, number], upright: true };
  const m = meshVox(emptyMesh(), v, o);
  return toGeometry(coarse ? meshShadow(m, v, o) : m);
}

/** Layered skirts that narrow to a single block, each drooping at the edge. */
function pine(seed: number): BufferGeometry {
  const s = 13;
  const v = new Vox(s, 26, s);
  const c = 6;
  const bark = 0x5a4836;
  v.box(c, 0, c, 1, 14, 1, bark);
  for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) v.box(c + dx, 0, c + dz, 1, 5, 1, bark);
  const tiers = 5;
  let y = 4 + Math.floor(hash2(seed, 1) * 2);
  for (let t = 0; t < tiers; t++) {
    const r0 = 6.1 - t * 1.12;
    const layers = t === tiers - 1 ? 3 : 4;
    for (let k = 0; k < layers; k++) {
      const r = r0 - k * 0.95;
      for (let z = 0; z < s; z++) {
        for (let x = 0; x < s; x++) {
          // Ragged at the rim only, in the same places on every layer of a tier, so branches look like branches.
          const d = Math.hypot(x - c, z - c) + (k < 2 && t < tiers - 1 ? hash2(x + t * 5, z, seed) * 1.1 : 0);
          if (d > r || r < 0) continue;
          let col = pick3(PINE, x + t, y + k, z, seed);
          if (k === 0) col = shade(col, -0.14);
          else if (d > r - 1.1) col = shade(col, 0.13);
          v.set(x, y + k, z, col);
        }
      }
    }
    y += t < 2 ? 4 : 3;
  }
  // The last tier ends in a single block, so the tip only needs one more.
  v.set(c, y - 1, c, shade(PINE[1]!, 0.14));
  return geo(v, 0.2);
}

function leafy(seed: number, trunk: number, marks: number, leaves: number[]): BufferGeometry {
  const v = new Vox(15, 18, 15);
  const c = 7;
  for (let y = 0; y < 11; y++) v.box(c, y, c, 2, 1, 2, hash2(y, seed, 4) < 0.35 ? marks : trunk);
  for (let y = 1; y < 8; y += 2) if (hash2(y, seed, 9) < 0.6) v.set(c + (y % 4 > 1 ? 1 : 0), y, c, marks).set(c, y, c + 1, marks);
  const puffs = [[7.5, 12.2, 7.5, 4.8, 3.9, 4.8], [4.7, 10.2, 6.2, 3.3, 2.6, 3.1], [10.2, 10.5, 8.8, 3.1, 2.6, 3.3], [7, 14.4, 8.8, 2.9, 2.6, 2.9]];
  for (const [x, y, z, rx, ry, rz] of puffs) {
    v.blob(x!, y!, z!, rx!, ry!, rz!, (i, j, k, r) => {
      if (r > 0.82 && hash2((i >> 1) * 3 + k, j + (k >> 1) * 5, seed) < 0.3) return -1;
      const col = pick3(leaves, i, j, k, seed);
      return j > y! + 1 ? shade(col, 0.12) : j < y! - 1.5 ? shade(col, -0.16) : col;
    });
  }
  return geo(v, 0.2);
}

function deadTree(seed: number): BufferGeometry {
  const v = new Vox(13, 18, 13);
  const bark = 0x7b7466;
  v.box(6, 0, 6, 2, 14, 2, bark);
  const limbs = [[1, 0], [-1, 0], [0, 1], [0, -1]] as const;
  limbs.forEach(([dx, dz], i) => {
    const y = 7 + i * 2 + Math.floor(hash2(i, seed) * 2);
    for (let k = 1; k < 5; k++) v.set(6 + dx * (k + (dx > 0 ? 1 : 0)), y + (k > 2 ? k - 2 : 0), 6 + dz * (k + (dz > 0 ? 1 : 0)), k > 2 ? shade(bark, 0.12) : bark);
  });
  v.box(6, 14, 6, 1, 3, 1, shade(bark, 0.1));
  return geo(v, 0.17, false);
}

function boulder(seed: number, base = 0x868983): BufferGeometry {
  const v = new Vox(8, 7, 8);
  const lump = (x: number, y: number, z: number, r: number) =>
    v.blob(x, y, z, r, r * 0.8, r, (i, j, k) => {
      const n = hash2((i >> 1) + (k >> 1) * 9, (j >> 1) * 5 + (k >> 1), seed);
      const col = shade(base, (j - 2) * 0.04 + (n < 0.3 ? -0.05 : n > 0.75 ? 0.05 : 0));
      return n > 0.88 && j > 2 ? 0x71805a : col;
    });
  lump(4, 1.5, 4, 3.8);
  lump(3 + hash2(seed, 2) * 2, 3.4, 3.7, 2.5);
  return geo(v, 0.155);
}

function stones(seed: number): BufferGeometry {
  const v = new Vox(9, 3, 9);
  for (let i = 0; i < 5; i++) {
    const x = 1 + Math.floor(hash2(i, seed) * 6);
    const z = 1 + Math.floor(hash2(i, seed, 3) * 6);
    const c = shade(0x9b9d95, (hash2(i, seed, 5) - 0.5) * 0.25);
    v.box(x, 0, z, 2, 1, 2, c);
    if (i % 2) v.set(x, 1, z, shade(c, 0.1));
  }
  return geo(v, 0.1, false);
}

function bush(seed: number): BufferGeometry {
  const v = new Vox(8, 6, 8);
  v.blob(4, 2.2, 4, 3.9, 3.1, 3.9, (i, j, k, r) => {
    const n = hash2(i * 5 + k, j * 3 + k, seed);
    if (r > 0.8 && n < 0.25) return -1;
    if (r > 0.6 && n > 0.84) return 0xb8323f;
    return shade(pick3([0x4b7440, 0x568349, 0x406838], i, j, k, seed), (j - 2) * 0.06);
  });
  return geo(v, 0.14);
}

function fern(seed: number): BufferGeometry {
  const v = new Vox(11, 6, 11);
  for (let a = 0; a < 7; a++) {
    const ang = (a / 7) * Math.PI * 2 + hash2(a, seed);
    for (let r = 0; r < 5; r++) {
      const y = [0, 2, 3, 3, 2][r]!;
      v.set(5 + Math.cos(ang) * r, y, 5 + Math.sin(ang) * r, r > 2 ? 0x7aa04c : 0x5d8740);
    }
  }
  return geo(v, 0.11, false);
}

function reeds(seed: number): BufferGeometry {
  const v = new Vox(9, 14, 9);
  for (let i = 0; i < 12; i++) {
    const x = Math.floor(hash2(i, seed) * 9);
    const z = Math.floor(hash2(i, seed, 2) * 9);
    const h = 7 + Math.floor(hash2(i, seed, 3) * 6);
    v.box(x, 0, z, 1, h, 1, i % 3 ? 0x8a9a55 : 0xa39a5c);
    if (i % 3 === 0) v.box(x, h - 3, z, 1, 3, 1, 0x6a4a31);
  }
  return geo(v, 0.1, false);
}

function herb(seed: number): BufferGeometry {
  const v = new Vox(7, 6, 7);
  for (let i = 0; i < 7; i++) {
    const x = 1 + Math.floor(hash2(i, seed) * 5);
    const z = 1 + Math.floor(hash2(i, seed, 2) * 5);
    const h = 2 + Math.floor(hash2(i, seed, 3) * 3);
    v.box(x, 0, z, 1, h, 1, 0x6d9458);
    v.set(x, h, z, i % 2 ? 0xc9a8e0 : 0xe8d9f2);
  }
  return geo(v, 0.1, false);
}

function driftwood(seed: number): BufferGeometry {
  const v = new Vox(14, 5, 8);
  const c = 0xb5a68c;
  v.box(0, 0, 3, 13, 2, 2, c).box(3, 2, 3, 8, 1, 2, shade(c, 0.08)).box(8, 1, 1, 2, 2, 3, shade(c, -0.08)).box(2, 0, 5, 7, 1, 2, shade(c, -0.12));
  v.set(12, 2, 4, c).set(13, 3, 4, c).set(1, 2, 3, shade(c, 0.1));
  // Long streaks along the grain.
  v.paint((x, y, z, col) => shade(col, (hash2(x >> 2, y * 9 + z, seed) - 0.5) * 0.16));
  return geo(v, 0.11);
}

function crate(seed: number): BufferGeometry {
  const v = new Vox(9, 8, 9);
  v.box(0, 0, 0, 9, 7, 9, 0x9a7446);
  v.paint((_x, y, _z, c) => (y % 3 === 2 ? shade(c, -0.18) : c));
  for (const [x, z] of [[0, 0], [8, 0], [0, 8], [8, 8]] as const) v.box(x, 0, z, 1, 7, 1, 0x6f5230);
  v.box(0, 6, 0, 9, 1, 9, 0x7d5d37).box(1, 6, 1, 7, 1, 7, 0xa98050);
  v.box(3, 3, 8, 3, 2, 1, 0xd8693f);
  // Each plank has one tone.
  v.paint((_x, y, _z, c) => shade(c, (hash2(Math.floor(y / 3), seed) - 0.5) * 0.12));
  return geo(v, 0.1);
}

/** Bent plates, a spar and a coil of wire: what the sea and the years have left of something larger. */
function wreckage(seed: number): BufferGeometry {
  const v = new Vox(12, 6, 10);
  const plate = [0xb9bdb8, 0xc9623a, 0x5c7f8c][seed % 3]!;
  v.box(1, 0, 2, 6, 1, 5, plate).box(5, 1, 3, 3, 1, 4, shade(plate, 0.1)).box(7, 2, 3, 1, 2, 3, shade(plate, 0.16)).box(2, 0, 8, 9, 1, 1, 0x7d5d37);
  v.box(8, 0, 1, 3, 1, 3, 0x4c5258).box(9, 1, 2, 1, 1, 1, -1).set(0, 1, 5, 0x8a4b32).set(3, 1, 4, 0x8a4b32);
  v.paint((x, y, z, c) => (hash2(x >> 1, z * 3 + y, seed) < 0.16 ? 0x8a4b32 : c));
  return geo(v, 0.1, false);
}

export const VARIANTS = 3;

/** Too small or too thin for their shadows to be worth drawing. */
export const SHADOWLESS: ReadonlySet<NodeKind> = new Set(['stones', 'fern', 'reeds', 'herb', 'wreckage']);

const MAKERS: Record<NodeKind, (seed: number) => BufferGeometry> = {
  pine,
  birch: (s) => leafy(s, 0xd9d6cb, 0x4a4843, BIRCH),
  paleTree: (s) => leafy(s, 0xb9b3a2, 0x8a8576, PALE),
  deadTree, driftwood, boulder, stones, bush, fern, reeds, herb, crate, wreckage,
  cellDoor: doorGeometry,
  ...BARRIER_MODELS,
};

/** Three variants of each kind; built on first use. */
const cache = new Map<string, BufferGeometry>();
export function propGeometry(kind: NodeKind, variant: number): BufferGeometry {
  const key = `${kind}${variant}`;
  let g = cache.get(key);
  if (!g) cache.set(key, (g = MAKERS[kind](variant * 17 + 3)));
  return g;
}

/** What is left after a tree is felled. */
export function stumpGeometry(): BufferGeometry {
  const v = new Vox(5, 3, 5);
  v.box(1, 0, 1, 3, 2, 3, 0x5b4433).box(1, 1, 1, 3, 1, 3, 0xc7a676).set(2, 1, 2, 0xa98656).set(0, 0, 2, 0x5b4433).set(4, 0, 2, 0x5b4433);
  return geo(v, 0.15);
}

/** What is left of a crate that has been opened: a shallow tray with its lid pulled half off. Low, because it can be walked over. */
export function openCrateGeometry(): BufferGeometry {
  const v = new Vox(9, 4, 9);
  v.box(0, 0, 0, 9, 3, 9, 0x8a673d).box(1, 1, 1, 7, 2, 7, -1).box(0, 0, 0, 9, 1, 9, 0x4a3823);
  for (const [x, z] of [[0, 0], [8, 0], [0, 8], [8, 8]] as const) v.box(x, 0, z, 1, 3, 1, 0x6f5230);
  v.box(0, 3, 0, 4, 1, 9, 0xa98050).box(0, 3, 0, 4, 1, 1, 0x7d5d37).box(0, 3, 8, 4, 1, 1, 0x7d5d37);
  return geo(v, 0.1);
}

/** Three blades of grass. There are hundreds of these, so each blade is a single block. */
export function tuftGeometry(color: number): BufferGeometry {
  const v = new Vox(5, 4, 5);
  v.box(1, 0, 2, 1, 3, 1, color).box(3, 0, 1, 1, 2, 1, shade(color, 0.12)).box(2, 0, 4, 1, 4, 1, shade(color, 0.2));
  return geo(v, 0.08, false);
}
