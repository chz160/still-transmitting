import type { BufferGeometry } from 'three';
import type { ItemId } from '../../data/items.ts';
import { STRUCTURES, type StructureKind } from '../../data/structures.ts';
import { hash2 } from '../../sim/world/noise.ts';
import { overgrow } from './ruins.ts';
import { emptyMesh, meshShadow, meshVox, shade, toGeometry, Vox } from '../voxel.ts';

/** A tile is ten blocks wide. Models face +z. */

const WOOD = 0x8a673d;
const CUT = 0xc7a676;
const BARK = 0x5b4433;
const STONE = 0x8f9189;
const ROPE = 0xcbb98c;
const LEAF = 0x5d7d3c;
const DARK = 0x4a3823;
const DRY = 0x241a10;
const WATER = 0x5fc4c4;

const SIZE = 0.1;

/** How far a piece has come: 1 begun, 2 at least half done, 3 finished. */
type Stage = 1 | 2 | 3;

/**
 * Each piece goes up in the order in which somebody would build it: first what carries, then most of the rest, and last what makes it work. So
 * nobody has to know the finished piece to see that this is not it.
 */
const MAKERS: Record<StructureKind, (stage: Stage) => Vox> = {
  campfire(stage) {
    const v = new Vox(10, 4, 10);
    // The ring closes first, and then the wood is laid.
    for (let i = 0; i < (stage === 1 ? 6 : 10); i++) {
      const a = (i / 10) * Math.PI * 2;
      v.box(Math.round(4 + Math.cos(a) * 3.6), 0, Math.round(4 + Math.sin(a) * 3.6), 2, i % 3 ? 1 : 2, 2, shade(STONE, (hash2(i, 3) - 0.5) * 0.3));
    }
    if (stage === 1) return v;
    v.box(3, 0, 3, 4, 1, 4, 0x35302c).box(2, 1, 4, 6, 1, 2, BARK);
    return stage === 2 ? v : v.box(4, 2, 2, 2, 1, 6, shade(BARK, 0.2));
  },
  shelter(stage) {
    const v = new Vox(20, 17, 20);
    // A ridge pole on rafters.
    v.box(9, 15, 0, 2, 2, 20, BARK);
    for (const z of stage === 3 ? [1, 18] : [1, 7, 13, 18]) for (let x = 0; x < 10; x++) for (const at of [x, 19 - x]) v.box(at, Math.round(x * 1.45), z, 1, 2, 1, WOOD);
    if (stage === 1) return v;
    v.box(3, 0, 2, 14, 1, 16, 0x6d5a3c);
    // Leaves laid in rows, from the ground up.
    for (let x = 0; x < (stage === 2 ? 5 : 10); x++) {
      const y = 1 + Math.round(x * 1.45);
      for (const at of [x, 19 - x]) v.box(at, y, 1, 1, 2, 18, shade(LEAF, x % 3 === 0 ? -0.2 : (x % 3) * 0.08));
    }
    if (stage === 2) return v;
    v.box(4, 1, 3, 5, 1, 13, 0xa79c7e).box(4, 2, 3, 5, 1, 3, 0xd9cfb6);
    // Closed at the back.
    for (let x = 2; x < 18; x++) v.box(x, 0, 2, 1, Math.max(1, Math.round(Math.min(x, 19 - x) * 1.45)), 1, shade(LEAF, x % 4 < 2 ? -0.12 : -0.25));
    return v;
  },
  wall(stage) {
    const v = new Vox(10, 17, 10);
    // Logs packed over the whole tile, so that walls close up in every direction. The corner logs stand first.
    for (const [i, x, w] of [[0, 0, 3], [1, 3, 4], [2, 7, 3]] as const) {
      for (const [j, z, d] of [[0, 0, 3], [1, 3, 4], [2, 7, 3]] as const) {
        const h = 13 + Math.floor(hash2(i, j, 4) * 4);
        const c = shade(WOOD, (hash2(i, j, 9) - 0.5) * 0.24);
        const corner = i !== 1 && j !== 1;
        if (stage === 1 && i === j) v.box(x, 0, z, w, 9, d, c).box(x, 9, z, w, 1, d, CUT);
        else if (stage === 2 && (corner || i === 1)) v.box(x, 0, z, w, corner ? h - 1 : 6, d, c).box(x, corner ? h - 1 : 6, z, w, 1, d, CUT);
        else if (stage === 3) v.box(x, 0, z, w, h - 1, d, c).box(x, h - 1, z, w, 1, d, CUT);
      }
    }
    if (stage < 3) return v;
    v.paint((x, y, z, c) => (y === 9 && (x === 0 || x === 9 || z === 0 || z === 9) ? ROPE : c));
    return v;
  },
  stoneWall(stage) {
    const v = new Vox(10, 15, 10);
    // Dry stones, course by course, inside a frame of four posts.
    v.box(0, 0, 0, 10, [0, 3, 8, 14][stage]!, 10, STONE);
    if (stage < 3) for (let i = 0; i < 9; i++) if (hash2(i, 5, stage) < 0.5) v.box(1 + (i % 3) * 3, [0, 3, 8][stage]!, 1 + Math.floor(i / 3) * 3, 3, 2, 3, STONE);
    v.paint((x, y, z, c) => {
      const row = Math.floor(y / 3);
      return shade(c, (hash2(Math.floor((x + (row % 2) * 2) / 5) + Math.floor((z + (row % 2) * 2) / 5) * 7, row, 12) - 0.5) * 0.36 - row * 0.01);
    });
    if (stage < 3) {
      for (const [x, z] of [[0, 0], [9, 0], [0, 9], [9, 9]] as const) v.box(x, 0, z, 1, 14, 1, WOOD);
      return v;
    }
    return v.box(0, 14, 0, 10, 1, 2, WOOD).box(0, 14, 8, 10, 1, 2, WOOD).box(0, 14, 2, 2, 1, 6, WOOD).box(8, 14, 2, 2, 1, 6, WOOD);
  },
  gate: (stage) => gate(stage, false),
  storage(stage) {
    const v = new Vox(10, 9, 10);
    if (stage === 1) {
      v.box(0, 0, 1, 10, 1, 8, WOOD);
      for (const [x, z] of [[0, 1], [9, 1], [0, 8], [9, 8]] as const) v.box(x, 0, z, 1, 6, 1, DARK);
      return v;
    }
    v.box(0, 0, 1, 10, 5, 8, WOOD);
    if (stage === 2) v.box(1, 1, 2, 8, 4, 6, -1).box(1, 0, 2, 8, 1, 6, DARK);
    else v.box(0, 5, 1, 10, 1, 8, DARK).box(0, 6, 1, 10, 2, 8, 0x9a7446).box(1, 8, 2, 8, 1, 6, 0xa98050);
    const top = stage === 2 ? 5 : 8;
    for (const x of [1, 7]) v.box(x, 0, 0, 2, top, 1, DARK).box(x, 0, 9, 2, top, 1, DARK);
    if (stage === 2) return v;
    for (const x of [1, 7]) v.box(x, 8, 2, 2, 1, 6, DARK);
    return v.box(4, 4, 9, 2, 3, 1, 0xa9bac2);
  },
  spikeTrap(stage) {
    const v = new Vox(10, 5, 10);
    if (stage > 1) v.box(0, 0, 0, 10, 1, 10, 0x4a3b2a);
    v.box(0, 0, 0, 10, 1, 1, WOOD).box(0, 0, 9, 10, 1, 1, WOOD).box(0, 0, 4, 10, 1, 1, stage === 1 ? WOOD : ROPE);
    for (let i = 0; i < [0, 0, 3, 9][stage]!; i++) {
      const [x, z] = [1 + (i % 3) * 3 + (Math.floor(i / 3) % 2), 2 + Math.floor(i / 3) * 3];
      v.box(x, 1, z, 1, 3, 1, WOOD).set(x, 4, z, 0xf0e2c0);
    }
    return v;
  },
  snare(stage) {
    const v = new Vox(10, 8, 10);
    v.box(1, 0, 4, 1, stage === 1 ? 4 : 7, 1, BARK);
    v.box(8, 0, 8, 1, 2, 1, CUT);
    if (stage === 1) return v;
    v.box(1, 7, 4, 5, 1, 1, BARK).box(3, 0, 1, 1, 2, 1, CUT);
    if (stage === 2) return v;
    v.box(6, 2, 4, 1, 5, 1, ROPE);
    for (let i = 0; i < 12; i++) v.set(6 + Math.cos((i / 12) * Math.PI * 2) * 2.4, i % 2, 4.5 + Math.sin((i / 12) * Math.PI * 2) * 2.4, ROPE);
    return v;
  },
  collector(stage) {
    const v = new Vox(10, 13, 10);
    for (const [x, z] of [[0, 0], [9, 0], [0, 9], [9, 9]] as const) v.box(x, 0, z, 1, stage === 1 ? 7 : 12, 1, BARK);
    if (stage === 1) return v;
    // The barrel, open and dry until the leaves are on.
    v.box(3, 0, 3, 4, 5, 4, WOOD).box(3, 2, 3, 4, 1, 4, DARK).box(4, 4, 4, 2, 1, 2, DRY);
    if (stage === 2) return v.box(0, 11, 0, 10, 1, 1, CUT).box(0, 11, 9, 10, 1, 1, CUT);
    // Big leaves that slope toward the middle.
    for (let r = 0; r < 4; r++) {
      const c = shade(LEAF, r % 2 ? 0.1 : -0.06);
      const n = 10 - r * 2;
      v.box(r, 12 - r, r, n, 1, 1, c).box(r, 12 - r, 9 - r, n, 1, 1, c).box(r, 12 - r, r, 1, 1, n, c).box(9 - r, 12 - r, r, 1, 1, n, c);
    }
    return v;
  },
  dryingRack(stage) {
    const v = new Vox(10, 13, 10);
    for (const x of stage === 1 ? [0] : [0, 9]) for (let y = 0; y < 12; y++) v.set(x, y, 1 + y / 3.4, BARK).set(x, y, 8 - y / 3.4, BARK);
    if (stage === 1) return v;
    v.box(0, 11, 4, 10, 2, 2, WOOD);
    if (stage === 2) return v;
    return v.box(0, 6, 2, 10, 1, 1, WOOD).box(0, 6, 7, 10, 1, 1, WOOD).box(2, 10, 4, 1, 3, 2, ROPE).box(7, 10, 4, 1, 3, 2, ROPE);
  },
  workbench(stage) {
    const v = new Vox(10, 11, 10);
    for (const [x, z] of [[0, 1], [8, 1], [0, 7], [8, 7]] as const) v.box(x, 0, z, 2, 6, 2, BARK);
    if (stage === 1) return v.box(0, 2, 2, 10, 1, 1, shade(WOOD, -0.2)).box(0, 2, 7, 10, 1, 1, shade(WOOD, -0.2));
    v.box(0, 2, 2, 10, 1, 6, shade(WOOD, -0.2));
    // The top goes on board by board.
    v.box(0, 6, 0, 10, 2, stage === 2 ? 4 : 10, CUT);
    v.paint((_x, y, z, c) => (y >= 6 && z % 4 === 3 ? shade(c, -0.18) : c));
    if (stage === 2) return v;
    return v.box(1, 8, 1, 3, 2, 3, STONE).box(6, 8, 3, 1, 1, 6, BARK).box(5, 8, 2, 3, 2, 2, shade(STONE, -0.2));
  },
  standingTorch(stage) {
    const v = new Vox(6, 17, 6);
    v.box(1, 0, 1, 4, 1, 4, STONE).box(2, 0, 2, 2, [0, 6, 14, 14][stage]!, 2, BARK);
    if (stage === 2) v.box(2, 13, 2, 2, 1, 2, CUT);
    return stage < 3 ? v : v.box(1, 13, 1, 4, 3, 4, ROPE).box(2, 16, 2, 2, 1, 2, 0x35302c);
  },
};

/** A frame with a door in it. Open, the door stands along the way through. */
function gate(stage: Stage, open: boolean): Vox {
  const v = new Vox(10, 17, 10);
  v.box(0, 0, 3, 2, stage === 1 ? 9 : 16, 4, BARK).box(8, 0, 3, 2, stage === 1 ? 9 : 16, 4, BARK);
  if (stage === 1) return v;
  v.box(0, 15, 3, 10, 2, 4, WOOD);
  if (stage === 2) return v;
  if (open) v.box(2, 1, 0, 1, 12, 6, CUT).box(2, 4, 0, 2, 1, 6, BARK).box(2, 9, 0, 2, 1, 6, BARK);
  else {
    v.box(2, 1, 4, 6, 12, 2, CUT);
    v.paint((x, y, _z, c) => (c === CUT && (y === 4 || y === 9) ? BARK : c === CUT && x % 2 ? shade(c, -0.12) : c));
    v.box(6, 6, 6, 1, 2, 1, ROPE);
  }
  return v;
}

/** Pegs with a line around them, where something is to stand. They stay until it is finished. */
function marks(v: Vox): Vox {
  const { w, d } = v;
  const line = (x: number, z: number) => v.get(x, 1, z) < 0 && v.set(x, 1, z, 0xf0e8cf);
  for (const z of [0, d - 1]) for (let x = 0; x < w; x++) line(x, z);
  for (const x of [0, w - 1]) for (let z = 0; z < d; z++) line(x, z);
  for (const [x, z] of [[0, 0], [w - 1, 0], [0, d - 1], [w - 1, d - 1]] as const) for (let y = 0; y < 4; y++) if (v.get(x, y, z) < 0) v.set(x, y, z, CUT);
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

/** What each of the three states of damage leaves standing at the lowest place, as a share of the height, how much is knocked out below that, and how many bits lie around. */
const WRECK = [
  { stands: 1, holes: 0, rubble: 0 },
  { stands: 0.72, holes: 0.05, rubble: 2 },
  { stands: 0.44, holes: 0.16, rubble: 7 },
  { stands: 0.16, holes: 0.3, rubble: 16 },
] as const;

/** Made of poles. They also keep their own shape as shadows. */
const THIN = new Set<StructureKind>(['snare', 'dryingRack', 'collector', 'standingTorch']);

/** First splintered edges and cracks, then the top is broken off here and there, and in the end a stump stands in its own rubble. */
function wreck(v: Vox, damage: 1 | 2 | 3, thin: boolean): void {
  const { stands, rubble } = WRECK[damage];
  // A pole with a hole in it is only a shorter pole.
  const holes = thin ? 0 : WRECK[damage].holes;
  const whole = v.data.slice();
  const at = (x: number, y: number, z: number) => whole[x + v.w * (y + v.h * z)]!;
  const cell = (x: number, z: number) => Math.floor(x / 2) + Math.floor(z / 2) * 11;
  /** Broken off above this, in pieces of two blocks each way, with one side always worse than the other. */
  const breaks = (x: number, z: number) => {
    const lean = (x / v.w + z / v.d) / 2;
    const luck = hash2(cell(x, z), 3, 41) * 0.65 + lean * 0.35;
    // The first state only takes a bite out of the worse half.
    if (damage === 1 && luck < 0.5) return v.h;
    return Math.max(1, Math.round(v.h * (1 - (1 - stands) * (0.35 + luck))));
  };
  carve(v, (x, y, z) => y >= breaks(x, z) || (y > 0 && hash2(cell(x, z), Math.floor(y / 2), 77) < holes));
  drop(v);
  // Fresh wood or stone where it broke, dark cracks further down, and soot over all.
  const lost = (x: number, y: number, z: number) => x >= 0 && z >= 0 && x < v.w && z < v.d && y < v.h && at(x, y, z) >= 0 && v.get(x, y, z) < 0;
  const crack = (x: number, y: number, z: number) => y > 0 && Math.abs(((x + z + Math.round(hash2(Math.floor(y / 2), 7, 5) * 3)) % 7) - 3) < 1 && hash2(Math.floor((x + z) / 7), Math.floor(y / 5), 19) < 0.3 + damage * 0.2;
  v.paint((x, y, z, c) => (lost(x, y + 1, z) ? shade(c, 0.22) : crack(x, y, z) ? shade(c, -0.55) : shade(c, -0.06 * damage)));
  // What it was mostly made of lies around its foot.
  const share = new Map<number, number>();
  for (const c of whole) if (c >= 0) share.set(c, (share.get(c) ?? 0) + 1);
  const colours = [...share].sort((a, b) => b[1] - a[1]).slice(0, 4).map(([c]) => c & 0xffffff);
  for (let i = 0; i < rubble; i++) {
    const x = Math.floor(hash2(i, 1, 23) * (v.w - 1));
    const z = Math.floor(hash2(i, 2, 29) * (v.d - 1));
    const size = 1 + Math.floor(hash2(i, 3, 31) * 2);
    for (let k = 0; k < size * size; k++) {
      const [px, pz] = [x + (k % size), z + Math.floor(k / size)];
      if (v.get(px, 0, pz) < 0) v.set(px, 0, pz, shade(colours[i % colours.length]!, -0.1));
      else if (v.get(px, 1, pz) < 0 && damage === 3) v.set(px, 1, pz, shade(colours[i % colours.length]!, 0.05));
    }
  }
}

/** The loop of a snare comes apart bit by bit, while the post still stands. */
function fray(v: Vox, damage: 1 | 2): void {
  let i = 0;
  carve(v, (x, y, z) => y < 2 && v.get(x, y, z) === ROPE && i++ % 4 < damage);
  v.paint((_x, _y, _z, c) => shade(c, -0.12 * damage));
}

/** How a piece looks: 0 to 3 for how far it has come, and for how badly it is hurt. */
export interface Look {
  kind: StructureKind;
  stage: number;
  damage: number;
  open: boolean;
  /** How far a collector has filled, up to `FULL`, which it is if nothing is said. */
  water?: number;
  /** Which way it has gone to ruin, from 1. Not at all if nothing is said. */
  ruin?: number;
}
export const FULL = 3;

function model({ kind, stage, damage, open, water = FULL, ruin }: Look): Vox {
  const [w, d] = STRUCTURES[kind].size;
  if (stage === 0) return marks(new Vox(w * 10, 5, d * 10));
  // A box without its lid looks as it did before it had one.
  const v = open ? (kind === 'storage' ? MAKERS.storage(2) : gate(3, true)) : MAKERS[kind](stage as Stage);
  if (ruin) return overgrow(v, kind, ruin);
  if (kind === 'collector' && stage === 3) level(v, water);
  if (stage < 3) return marks(widened(v, w * 10, d * 10));
  // It is so slight that a bit broken off would leave nothing of it, although it still works.
  if (kind === 'snare' && (damage === 1 || damage === 2)) fray(v, damage);
  else if (damage) wreck(v, damage as 1 | 2 | 3, THIN.has(kind));
  return v;
}

/** The same model in the middle of a wider space. */
function widened(v: Vox, w: number, d: number): Vox {
  if (v.w === w && v.d === d) return v;
  const out = new Vox(w, v.h, d);
  const [dx, dz] = [(w - v.w) / 2, (d - v.d) / 2];
  for (let z = 0; z < v.d; z++) for (let y = 0; y < v.h; y++) for (let x = 0; x < v.w; x++) out.set(x + dx, y, z + dz, v.get(x, y, z));
  return out;
}

const SPLINTERS: Partial<Record<ItemId, readonly number[]>> = { wood: [WOOD, CUT, BARK], stone: [STONE, shade(STONE, 0.2), shade(STONE, -0.25)], leaves: [LEAF, shade(LEAF, -0.2)], rope: [ROPE] };
/** The colours of what flies off a piece: those of its materials, as often as it has them. */
export const splinters = (kind: StructureKind): number[] =>
  (Object.entries(STRUCTURES[kind].cost) as [ItemId, number][]).flatMap(([item, n]) => Array.from({ length: n }, () => SPLINTERS[item] ?? [])).flat();

/** The water in a collector, in the barrel and through a gap between its staves on every side, so that it shows how full it is from wherever one stands. */
function level(v: Vox, water: number): void {
  if (water === FULL) v.box(4, 4, 4, 2, 1, 2, WATER);
  for (let y = 1; y <= FULL; y++) {
    const c = y <= water ? WATER : DRY;
    v.box(4, y, 3, 2, 1, 1, c).box(4, y, 6, 2, 1, 1, c).box(3, y, 4, 1, 1, 2, c).box(6, y, 4, 1, 1, 2, c);
  }
}

const cache = new Map<string, BufferGeometry>();
export function structureGeometry(look: Look): BufferGeometry {
  const key = `${look.kind} ${look.stage} ${look.damage} ${look.open} ${look.ruin ?? 0} ${look.kind === 'collector' ? look.water ?? FULL : ''}`;
  let g = cache.get(key);
  if (g) return g;
  const v = model(look);
  const o = { size: SIZE, origin: [v.w / 2, 0, v.d / 2] as [number, number, number], upright: true };
  const m = meshVox(emptyMesh(), v, o);
  cache.set(key, (g = toGeometry(THIN.has(look.kind) || look.stage < 3 ? m : meshShadow(m, v, o))));
  return g;
}

/** The blocks of a finished piece, for a picture of it. */
export const structureVox = (kind: StructureKind): Vox => model({ kind, stage: 3, damage: 0, open: false });

export function flameVox(): Vox {
  const v = new Vox(5, 8, 5);
  v.box(1, 0, 1, 3, 3, 3, 0xff7a2a, true).box(0, 0, 1, 5, 2, 3, 0xf0581c, true).box(1, 0, 0, 3, 2, 5, 0xf0581c, true);
  return v.box(1, 3, 2, 2, 2, 2, 0xffa53c, true).box(2, 2, 1, 2, 3, 2, 0xffc45a, true).box(2, 5, 2, 1, 3, 1, 0xffdf8a, true);
}

/** Stands with its foot at the origin. */
export function flameGeometry(): BufferGeometry {
  return toGeometry(meshVox(emptyMesh(), flameVox(), { size: SIZE, origin: [2.5, 0, 2.5], upright: true }));
}
