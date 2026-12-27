import type { BufferGeometry } from 'three';
import type { NodeKind } from '../../data/nodes.ts';
import { hash2 } from '../../sim/world/noise.ts';
import { emptyMesh, meshVox, shade, toGeometry, Vox } from '../voxel.ts';

const PINE = [0x2f5a3c, 0x376746, 0x2a5036];
const BIRCH = [0x7f9a45, 0x8fa94e, 0x6f8a3d];
const PALE = [0xd8d3bd, 0xe6e0cb, 0xc6c2ac];

const pick3 = (c: number[], x: number, y: number, z: number, seed: number) => {
  const r = hash2(x + z * 31, y * 7 + z, seed);
  return r < 0.62 ? c[0]! : r < 0.84 ? c[1]! : c[2]!;
};

function geo(v: Vox, size: number, ground = 0): BufferGeometry {
  return toGeometry(meshVox(emptyMesh(), v, { size, origin: [v.w / 2, ground, v.d / 2] }));
}

/** Layered skirts that narrow upward, each drooping at the edge. */
function pine(seed: number): BufferGeometry {
  const s = 15;
  const h = 24 + Math.floor(hash2(seed, 1) * 5);
  const v = new Vox(s, h, s);
  const c = Math.floor(s / 2);
  const bark = 0x5b4433;
  v.box(c - 1, 0, c - 1, 2, h - 6, 2, bark);
  v.set(c - 2, 0, c, bark).set(c + 1, 0, c - 1, bark).set(c, 0, c + 1, bark);
  const tiers = 5;
  for (let t = 0; t < tiers; t++) {
    const y0 = 5 + Math.round((t * (h - 9)) / tiers);
    const r0 = 6.6 - t * 1.15;
    for (let k = 0; k < 5; k++) {
      const r = r0 * (1 - k / 5.5);
      for (let z = 0; z < s; z++) {
        for (let x = 0; x < s; x++) {
          const d = Math.hypot(x + 0.5 - c, z + 0.5 - c) + (hash2(x + t * 5, z, seed) - 0.5) * 1.3;
          if (d > r) continue;
          // The lowest layer of a tier is only a rim, so light gets in under it.
          if (k === 0 && d < r - 2.2) continue;
          let col = pick3(PINE, x, y0 + k, z, seed);
          if (k >= 3) col = shade(col, 0.16);
          if (k === 0) col = shade(col, -0.15);
          v.set(x, y0 + k, z, col);
        }
      }
    }
  }
  v.box(c - 1, h - 4, c - 1, 2, 3, 2, PINE[1]!).set(c, h - 1, c, shade(PINE[1]!, 0.2));
  return geo(v, 0.17);
}

function leafy(seed: number, trunk: number, marks: number, leaves: number[]): BufferGeometry {
  const v = new Vox(17, 21, 17);
  const c = 8;
  for (let y = 0; y < 13; y++) {
    const col = hash2(y, seed, 4) < 0.35 ? marks : trunk;
    v.box(c, y, c, 2, 1, 2, col);
    if (hash2(y, seed, 9) < 0.5) v.set(c + (y % 2), y, c, marks);
  }
  const puffs = [[8.5, 14.5, 8.5, 5.6, 4.6, 5.6], [5.4, 12, 7, 3.8, 3, 3.6], [11.6, 12.4, 10, 3.6, 3, 3.8], [8, 17, 10, 3.4, 3, 3.4]];
  for (const [x, y, z, rx, ry, rz] of puffs) {
    v.blob(x!, y!, z!, rx!, ry!, rz!, (i, j, k, r) => {
      if (r > 0.8 && hash2(i * 3 + k, j + k * 5, seed) < 0.38) return -1;
      const col = pick3(leaves, i, j, k, seed);
      return j > y! + 1 ? shade(col, 0.12) : j < y! - 1.5 ? shade(col, -0.16) : col;
    });
  }
  return geo(v, 0.17);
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
  return geo(v, 0.17);
}

function boulder(seed: number, base = 0x868983): BufferGeometry {
  const v = new Vox(10, 8, 10);
  const lump = (x: number, y: number, z: number, r: number) =>
    v.blob(x, y, z, r, r * 0.8, r, (i, j, k) => {
      const n = hash2(i + k * 9, j * 5 + k, seed);
      const col = shade(base, (j - 3) * 0.035 + (n - 0.5) * 0.09);
      return n > 0.94 && j > 3 ? 0x71805a : col;
    });
  lump(5, 1.8, 5, 4.6);
  lump(3.6 + hash2(seed, 2) * 3, 4, 4.6, 3);
  return geo(v, 0.125);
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
  return geo(v, 0.1);
}

function bush(seed: number): BufferGeometry {
  const v = new Vox(9, 7, 9);
  v.blob(4.5, 2.6, 4.5, 4.4, 3.6, 4.4, (i, j, k, r) => {
    const n = hash2(i * 5 + k, j * 3 + k, seed);
    if (r > 0.75 && n < 0.3) return -1;
    if (r > 0.6 && n > 0.86) return 0xb8323f;
    return shade(pick3([0x4b7440, 0x568349, 0x406838], i, j, k, seed), (j - 2) * 0.05);
  });
  return geo(v, 0.125);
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
  return geo(v, 0.11);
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
  return geo(v, 0.1);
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
  return geo(v, 0.1);
}

function driftwood(seed: number): BufferGeometry {
  const v = new Vox(14, 5, 8);
  const c = 0xb5a68c;
  v.box(0, 0, 3, 13, 2, 2, c).box(3, 2, 3, 8, 1, 2, shade(c, 0.08)).box(8, 1, 1, 2, 2, 3, shade(c, -0.08)).box(2, 0, 5, 7, 1, 2, shade(c, -0.12));
  v.set(12, 2, 4, c).set(13, 3, 4, c).set(1, 2, 3, shade(c, 0.1));
  v.paint((x, y, z, col) => shade(col, (hash2(x, y * 9 + z, seed) - 0.5) * 0.14));
  return geo(v, 0.11);
}

function crate(seed: number): BufferGeometry {
  const v = new Vox(9, 8, 9);
  v.box(0, 0, 0, 9, 7, 9, 0x9a7446);
  v.paint((_x, y, _z, c) => (y % 3 === 2 ? shade(c, -0.18) : c));
  for (const [x, z] of [[0, 0], [8, 0], [0, 8], [8, 8]] as const) v.box(x, 0, z, 1, 7, 1, 0x6f5230);
  v.box(0, 6, 0, 9, 1, 9, 0x7d5d37).box(1, 6, 1, 7, 1, 7, 0xa98050);
  v.box(3, 3, 8, 3, 2, 1, 0xd8693f);
  v.paint((x, y, z, c) => shade(c, (hash2(x * 3 + z, y, seed) - 0.5) * 0.1));
  return geo(v, 0.1);
}

export const VARIANTS = 3;

const MAKERS: Record<NodeKind, (seed: number) => BufferGeometry> = {
  pine,
  birch: (s) => leafy(s, 0xd9d6cb, 0x4a4843, BIRCH),
  paleTree: (s) => leafy(s, 0xb9b3a2, 0x8a8576, PALE),
  deadTree, driftwood, boulder, stones, bush, fern, reeds, herb, crate,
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

export function tuftGeometry(color: number): BufferGeometry {
  const v = new Vox(5, 4, 5);
  v.box(1, 0, 2, 1, 3, 1, color).box(3, 0, 1, 1, 2, 1, shade(color, 0.12)).box(2, 0, 3, 1, 4, 1, shade(color, 0.2)).set(4, 0, 3, shade(color, -0.1));
  return geo(v, 0.08);
}
