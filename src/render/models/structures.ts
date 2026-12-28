import type { BufferGeometry } from 'three';
import { STRUCTURES, type StructureKind } from '../../data/structures.ts';
import { hash2 } from '../../sim/world/noise.ts';
import { emptyMesh, meshShadow, meshVox, shade, toGeometry, Vox } from '../voxel.ts';

/** First, plain models. A tile is ten blocks wide. Issue #14 makes the stages of building and damage look like more than cuts and holes. */

const WOOD = 0x8a673d;
const CUT = 0xc7a676;
const BARK = 0x5b4433;
const STONE = 0x8f9189;
const ROPE = 0xcbb98c;
const LEAF = 0x5d7d3c;

const SIZE = 0.1;

const MAKERS: Record<StructureKind, () => Vox> = {
  campfire() {
    const v = new Vox(10, 4, 10);
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2;
      v.box(Math.round(4 + Math.cos(a) * 3.6), 0, Math.round(4 + Math.sin(a) * 3.6), 2, i % 3 ? 1 : 2, 2, shade(STONE, (hash2(i, 3) - 0.5) * 0.3));
    }
    return v.box(3, 0, 3, 4, 1, 4, 0x35302c).box(2, 1, 4, 6, 1, 2, BARK).box(4, 2, 2, 2, 1, 6, shade(BARK, 0.2));
  },
  shelter() {
    const v = new Vox(20, 17, 20);
    v.box(3, 0, 2, 14, 1, 16, 0x6d5a3c).box(4, 1, 3, 5, 1, 13, 0xa79c7e).box(4, 2, 3, 5, 1, 3, 0xd9cfb6);
    // A ridge pole, and leaves laid in rows down both sides.
    for (let x = 0; x < 10; x++) {
      const y = 1 + Math.round(x * 1.45);
      for (const at of [x, 19 - x]) v.box(at, y, 1, 1, 2, 18, shade(LEAF, x % 3 === 0 ? -0.2 : (x % 3) * 0.08));
    }
    v.box(9, 15, 0, 2, 2, 20, BARK);
    for (const z of [1, 18]) for (let x = 0; x < 10; x++) for (const at of [x, 19 - x]) v.box(at, Math.round(x * 1.45), z, 1, 2, 1, WOOD);
    // Closed at the back.
    for (let x = 2; x < 18; x++) v.box(x, 0, 2, 1, Math.max(1, Math.round(Math.min(x, 19 - x) * 1.45)), 1, shade(LEAF, x % 4 < 2 ? -0.12 : -0.25));
    return v;
  },
  wall() {
    const v = new Vox(10, 17, 10);
    // Logs packed over the whole tile, so that walls close up in every direction.
    for (const [i, x, w] of [[0, 0, 3], [1, 3, 4], [2, 7, 3]] as const) {
      for (const [j, z, d] of [[0, 0, 3], [1, 3, 4], [2, 7, 3]] as const) {
        const h = 13 + Math.floor(hash2(i, j, 4) * 4);
        const c = shade(WOOD, (hash2(i, j, 9) - 0.5) * 0.24);
        v.box(x, 0, z, w, h - 1, d, c).box(x, h - 1, z, w, 1, d, CUT);
      }
    }
    v.paint((x, y, z, c) => (y === 9 && (x === 0 || x === 9 || z === 0 || z === 9) ? ROPE : c));
    return v;
  },
  stoneWall() {
    const v = new Vox(10, 15, 10);
    v.box(0, 0, 0, 10, 14, 10, STONE);
    v.paint((x, y, z, c) => {
      const row = Math.floor(y / 3);
      return shade(c, (hash2(Math.floor((x + (row % 2) * 2) / 5) + Math.floor((z + (row % 2) * 2) / 5) * 7, row, 12) - 0.5) * 0.36 - row * 0.01);
    });
    return v.box(0, 14, 0, 10, 1, 2, WOOD).box(0, 14, 8, 10, 1, 2, WOOD).box(0, 14, 2, 2, 1, 6, WOOD).box(8, 14, 2, 2, 1, 6, WOOD);
  },
  gate: () => gate(false),
  storage() {
    const v = new Vox(10, 9, 10);
    v.box(0, 0, 1, 10, 5, 8, WOOD).box(0, 5, 1, 10, 1, 8, 0x4a3823).box(0, 6, 1, 10, 2, 8, 0x9a7446).box(1, 8, 2, 8, 1, 6, 0xa98050);
    for (const x of [1, 7]) v.box(x, 0, 0, 2, 8, 1, 0x4a3823).box(x, 0, 9, 2, 8, 1, 0x4a3823).box(x, 8, 2, 2, 1, 6, 0x4a3823);
    return v.box(4, 4, 9, 2, 3, 1, 0xa9bac2);
  },
  spikeTrap() {
    const v = new Vox(10, 5, 10);
    v.box(0, 0, 0, 10, 1, 10, 0x4a3b2a).box(0, 0, 0, 10, 1, 1, WOOD).box(0, 0, 9, 10, 1, 1, WOOD).box(0, 0, 4, 10, 1, 1, ROPE);
    for (let i = 0; i < 9; i++) {
      const [x, z] = [1 + (i % 3) * 3 + (Math.floor(i / 3) % 2), 2 + Math.floor(i / 3) * 3];
      v.box(x, 1, z, 1, 3, 1, WOOD).set(x, 4, z, 0xf0e2c0);
    }
    return v;
  },
  snare() {
    const v = new Vox(10, 8, 10);
    v.box(1, 0, 4, 1, 7, 1, BARK).box(1, 7, 4, 5, 1, 1, BARK).box(6, 2, 4, 1, 5, 1, ROPE);
    for (let i = 0; i < 12; i++) v.set(6 + Math.cos((i / 12) * Math.PI * 2) * 2.4, i % 2, 4.5 + Math.sin((i / 12) * Math.PI * 2) * 2.4, ROPE);
    return v.box(8, 0, 8, 1, 2, 1, CUT).box(3, 0, 1, 1, 2, 1, CUT);
  },
  collector() {
    const v = new Vox(10, 13, 10);
    for (const [x, z] of [[0, 0], [9, 0], [0, 9], [9, 9]] as const) v.box(x, 0, z, 1, 12, 1, BARK);
    v.box(3, 0, 3, 4, 5, 4, WOOD).box(3, 2, 3, 4, 1, 4, 0x4a3823).box(4, 4, 4, 2, 1, 2, 0x4d9a98);
    // Big leaves that slope toward the middle.
    for (let r = 0; r < 4; r++) {
      const c = shade(LEAF, r % 2 ? 0.1 : -0.06);
      const n = 10 - r * 2;
      v.box(r, 12 - r, r, n, 1, 1, c).box(r, 12 - r, 9 - r, n, 1, 1, c).box(r, 12 - r, r, 1, 1, n, c).box(9 - r, 12 - r, r, 1, 1, n, c);
    }
    return v;
  },
  dryingRack() {
    const v = new Vox(10, 13, 10);
    for (const x of [0, 9]) for (let y = 0; y < 12; y++) v.set(x, y, 1 + y / 3.4, BARK).set(x, y, 8 - y / 3.4, BARK);
    return v.box(0, 11, 4, 10, 2, 2, WOOD).box(0, 6, 2, 10, 1, 1, WOOD).box(0, 6, 7, 10, 1, 1, WOOD).box(2, 10, 4, 1, 3, 2, ROPE).box(7, 10, 4, 1, 3, 2, ROPE);
  },
  workbench() {
    const v = new Vox(10, 11, 10);
    for (const [x, z] of [[0, 1], [8, 1], [0, 7], [8, 7]] as const) v.box(x, 0, z, 2, 6, 2, BARK);
    v.box(0, 2, 2, 10, 1, 6, shade(WOOD, -0.2)).box(0, 6, 0, 10, 2, 10, CUT);
    v.paint((_x, y, z, c) => (y >= 6 && z % 4 === 3 ? shade(c, -0.18) : c));
    return v.box(1, 8, 1, 3, 2, 3, STONE).box(6, 8, 3, 1, 1, 6, BARK).box(5, 8, 2, 3, 2, 2, shade(STONE, -0.2));
  },
  standingTorch() {
    const v = new Vox(6, 17, 6);
    v.box(2, 0, 2, 2, 14, 2, BARK).box(1, 0, 1, 4, 1, 4, STONE).box(1, 13, 1, 4, 3, 4, ROPE).box(2, 16, 2, 2, 1, 2, 0x35302c);
    return v;
  },
};

/** A frame with a door in it. Open, the door stands along the way through. */
function gate(open: boolean): Vox {
  const v = new Vox(10, 17, 10);
  v.box(0, 0, 3, 2, 16, 4, BARK).box(8, 0, 3, 2, 16, 4, BARK).box(0, 15, 3, 10, 2, 4, WOOD);
  if (open) v.box(2, 1, 0, 1, 12, 6, CUT).box(2, 4, 0, 2, 1, 6, BARK).box(2, 9, 0, 2, 1, 6, BARK);
  else {
    v.box(2, 1, 4, 6, 12, 2, CUT);
    v.paint((x, y, _z, c) => (c === CUT && (y === 4 || y === 9) ? BARK : c === CUT && x % 2 ? shade(c, -0.12) : c));
    v.box(6, 6, 6, 1, 2, 1, ROPE);
  }
  return v;
}

/** Pegs with a line around them, where something is to stand. */
function marks(v: Vox): Vox {
  const { w, d } = v;
  for (const z of [0, d - 1]) v.box(0, 1, z, w, 1, 1, 0xf0e8cf);
  for (const x of [0, w - 1]) v.box(x, 1, 0, 1, 1, d, 0xf0e8cf);
  for (const [x, z] of [[0, 0], [w - 1, 0], [0, d - 1], [w - 1, d - 1]] as const) v.box(x, 0, z, 1, 4, 1, CUT);
  return v;
}

function carve(v: Vox, away: (x: number, y: number, z: number) => boolean): void {
  for (let z = 0; z < v.d; z++) for (let y = 0; y < v.h; y++) for (let x = 0; x < v.w; x++) if (away(x, y, z)) v.set(x, y, z, -1);
}

/** Takes away what does not hang together with the ground any more. */
function drop(v: Vox): void {
  const held = new Set<number>();
  const todo: [number, number, number][] = [];
  const visit = (x: number, y: number, z: number) => {
    const key = (z * v.h + y) * v.w + x;
    if (held.has(key) || v.get(x, y, z) < 0) return;
    held.add(key);
    todo.push([x, y, z]);
  };
  for (let z = 0; z < v.d; z++) for (let x = 0; x < v.w; x++) visit(x, 0, z);
  while (todo.length) {
    const [x, y, z] = todo.pop()!;
    // Corners count: rounded and slanted things are built of blocks that touch only there.
    for (let i = 0; i < 27; i++) visit(x + (i % 3) - 1, y + (Math.floor(i / 3) % 3) - 1, z + Math.floor(i / 9) - 1);
  }
  carve(v, (x, y, z) => !held.has((z * v.h + y) * v.w + x));
}

/** How a piece looks: 0 to 3 for how far it has come, and for how badly it is hurt. */
export interface Look {
  kind: StructureKind;
  stage: number;
  damage: number;
  open: boolean;
}

function model({ kind, stage, damage, open }: Look): Vox {
  const [w, d] = STRUCTURES[kind].size;
  if (stage === 0) return marks(new Vox(w * 10, 5, d * 10));
  const v = kind === 'gate' ? gate(open) : MAKERS[kind]();
  if (stage < 3) {
    const flat = v.h < 6;
    const part = stage === 1 ? 0.35 : 0.7;
    carve(v, (_x, y, z) => (flat ? z / v.d : y / v.h) >= part);
    return v.w === w * 10 ? marks(v) : v;
  }
  if (damage) {
    // Clumps are missing, more of them toward the top.
    const gone = [0, 0.13, 0.24, 0.38][damage]!;
    carve(v, (x, y, z) => y > 2 && hash2(Math.floor(x / 3) + Math.floor(z / 3) * 9, Math.floor(y / 3), 77) < gone * (0.5 + y / v.h));
    drop(v);
    v.paint((_x, _y, _z, c) => shade(c, -0.07 * damage));
  }
  return v;
}

const cache = new Map<string, BufferGeometry>();
export function structureGeometry(look: Look): BufferGeometry {
  const key = `${look.kind} ${look.stage} ${look.damage} ${look.open}`;
  let g = cache.get(key);
  if (g) return g;
  const v = model(look);
  const o = { size: SIZE, origin: [v.w / 2, 0, v.d / 2] as [number, number, number], upright: true };
  const m = meshVox(emptyMesh(), v, o);
  // Thin things keep their own shape as shadows.
  cache.set(key, (g = toGeometry(['snare', 'dryingRack', 'collector'].includes(look.kind) || look.stage < 3 ? m : meshShadow(m, v, o))));
  return g;
}

/** Stands with its foot at the origin. */
export function flameGeometry(): BufferGeometry {
  const v = new Vox(5, 8, 5);
  v.box(1, 0, 1, 3, 3, 3, 0xff7a2a, true).box(0, 0, 1, 5, 2, 3, 0xf0581c, true).box(1, 0, 0, 3, 2, 5, 0xf0581c, true);
  v.box(1, 3, 2, 2, 2, 2, 0xffa53c, true).box(2, 2, 1, 2, 3, 2, 0xffc45a, true).box(2, 5, 2, 1, 3, 1, 0xffdf8a, true);
  return toGeometry(meshVox(emptyMesh(), v, { size: SIZE, origin: [2.5, 0, 2.5], upright: true }));
}
