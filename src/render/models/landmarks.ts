import type { BufferGeometry } from 'three';
import { PLACES, type Barrier, type PlaceId } from '../../data/places.ts';
import { hash2 } from '../../sim/world/noise.ts';
import { emptyMesh, meshShadow, meshVox, shade, toGeometry, Vox } from '../voxel.ts';

/**
 * The landmarks, built on their plans in `data/places.ts`: four blocks to a tile. What is bulky stays below about two and a half metres,
 * because from the camera's angle it hides more ground behind it than its own height. Only thin things reach higher.
 */
const T = 4;
export const LANDMARK_BLOCK = 1 / T;

/** Rust, moss or dirt in patches. */
const worn = (v: Vox, seed: number, color: number, part: number, below = 99) =>
  v.paint((x, y, z, c) => (y < below && hash2((x >> 1) + 57 * (z >> 1), y >> 1, seed) < part ? color : c));
const grain = (v: Vox, seed: number, by = 0.1) => v.paint((x, y, z, c) => shade(c, (hash2(x >> 1, (y >> 1) * 31 + (z >> 1), seed) - 0.5) * by * 2));

/** A blank model as large as a place's plan, and a way to go over the tiles where something stands. */
function ground(id: PlaceId, height: number) {
  const { plan } = PLACES[id];
  const v = new Vox(plan[0]!.length * T, height, plan.length * T);
  const at = (x: number, z: number) => plan[Math.floor(z / T)]?.[Math.floor(x / T)] ?? '.';
  /** Whether a column is on tiles of these kinds, and how many blocks it is from their edge. */
  const depth = (x: number, z: number, kinds: string) => {
    if (!kinds.includes(at(x, z))) return 0;
    for (let r = 1; r < 9; r++) for (const [dx, dz] of [[r, 0], [-r, 0], [0, r], [0, -r]] as const) if (!kinds.includes(at(x + dx, z + dz))) return r;
    return 9;
  };
  const each = (f: (x: number, z: number, kind: string) => void) => {
    for (let z = 0; z < v.d; z++) for (let x = 0; x < v.w; x++) f(x, z, at(x, z));
  };
  return { v, at, depth, each };
}

/** The Patient Margaret: rusty stern with her wheelhouse, and the bow lying apart from it. */
function wreck(): Vox {
  const { v, each, depth, at } = ground('wreck', 26);
  const [red, black, deck, white] = [0x8f3f2e, 0x2d3a45, 0x9b7a50, 0xd9d6c8];
  each((x, z, kind) => {
    if (kind === '.') return;
    const edge = depth(x, z, 'o#');
    // Corners of the plan are rounded off, so that it reads as a hull.
    const high = kind === '#' ? 7 : edge > 3 ? 6 : 3 + edge;
    for (let y = 0; y < high; y++) v.set(x, y, z, y < 2 ? red : y < high - 1 || edge < 3 ? black : deck);
    if (kind === '#') v.set(x, high - 1, z, deck);
  });
  // A white line along the rail, and planks across the deck.
  v.paint((x, y, _z, c) => (c === black && y === 5 ? white : c === deck && x % 4 === 0 ? shade(deck, -0.14) : c));
  // Wheelhouse
  v.box(8, 7, 5, 9, 4, 7, white).box(7, 11, 4, 11, 1, 9, 0xb9573a);
  for (const x of [9, 12, 15]) v.box(x, 8, 11, 2, 2, 1, 0x26343c).box(x, 8, 5, 2, 2, 1, 0x26343c);
  v.box(16, 8, 7, 1, 2, 3, 0x26343c);
  // Funnel and leaning mast with its boom
  v.box(18, 7, 7, 3, 4, 3, 0xb9573a).box(18, 10, 7, 3, 1, 3, 0x26292c);
  for (let y = 7; y < 25; y++) v.set(5 - Math.floor((y - 7) / 6), y, 8, 0x6f5a42);
  for (let k = 0; k < 8; k++) v.set(4 - (k >> 2), 15 + (k >> 1), 9 + k, 0x6f5a42);
  // The break: ribs stand out of the open end, on both halves.
  for (const z of [3, 6, 9, 12]) v.box(at(24, z) === '.' ? 22 : 24, 3, z, 2, 4, 1, 0x7a4630);
  for (const z of [10, 14, 18, 21]) if (at(33, z) !== '.') v.box(33, 3, z, 2, 5, 1, 0x7a4630);
  // Cargo hatch on the bow
  v.box(39, 7, 14, 7, 1, 6, 0x6f5230).box(40, 8, 15, 5, 1, 4, 0x8a673d);
  worn(v, 3, 0x9a5434, 0.2, 7);
  return grain(v, 4, 0.05);
}

/** Second Wind, on her side: the round of the hull up, the keel in the air. */
function yacht(): Vox {
  const { v, each, depth } = ground('yacht', 12);
  each((x, z, kind) => {
    if (kind !== 'o') return;
    const edge = depth(x, z, 'o');
    const high = Math.min(6, 2 + edge);
    for (let y = 0; y < high; y++) v.set(x, y, z, y < 1 ? 0x35586b : 0xe4e2d8);
  });
  // The painted bottom shows on one side, with the keel standing out of it.
  v.paint((x, y, _z, c) => (x < 6 && y > 1 ? 0x2f6f86 : x === 8 && y > 2 ? 0xc9623a : c));
  v.box(2, 5, 8, 2, 4, 6, 0x4c5258).box(1, 8, 7, 3, 2, 8, 0x3c4246);
  v.box(9, 6, 9, 4, 1, 5, 0x9b7a50).box(10, 5, 17, 2, 1, 3, 0x26343c);
  worn(v, 8, 0xb9b7a6, 0.16);
  return grain(v, 9, 0.04);
}

function lifeboats(): Vox {
  const { v } = ground('lifeboats', 6);
  const orange = 0xd8693f;
  const boat = (x0: number, z0: number, long: number, cover: boolean) => {
    for (let z = 0; z < long; z++) {
      // Pointed at both ends
      const slim = z < 2 ? 2 - z : z > long - 3 ? z - long + 3 : 0;
      for (let x = slim; x < 8 - slim; x++) {
        const wall = x === slim || x === 7 - slim || z === 0 || z === long - 1;
        for (let y = 0; y < 4; y++) if (y === 0 || wall) v.set(x0 + x, y, z0 + z, y === 3 ? 0xe9e2cf : orange);
        if (cover && !wall) v.set(x0 + x, 3, z0 + z, 0x5c7f8c).set(x0 + x, 4, z0 + z, x === 3 || x === 4 ? 0x4f707c : -1);
      }
    }
    if (!cover) for (const z of [3, 6, 9]) v.box(x0 + 1, 2, z0 + z, 6, 1, 1, 0xa98050);
  };
  boat(0, 0, 12, true);
  boat(12, 2, 14, false);
  boat(24, 0, 12, false);
  v.box(26, 1, 4, 3, 2, 2, 0x9a7446).box(5, 0, 0, 1, 1, 1, orange);
  return grain(v, 12, 0.05);
}

function cabin(): Vox {
  const { v, each, at } = ground('cabin', 14);
  const log = 0x7d5b3c;
  each((x, z, kind) => {
    if (kind !== 'o') return;
    // Walls half a tile thick in the middle of their tiles, lower toward the door.
    const inX = at(x + T, z) === '=' || at(x - T, z) === '=';
    const [mx, mz] = [x % T, z % T];
    const corner = !inX && at(x, z + T) !== '=' && at(x, z - T) !== '=';
    if ((inX && !corner && (mx === 0 || mx === 3)) || (!inX && !corner && (mz === 0 || mz === 3))) return;
    if (corner && (mx === 0 || mz === 0 || mx === 3 || mz === 3)) return;
    const high = 6 - (hash2(x >> 2, z >> 2, 5) < 0.3 ? 2 : 0) - (z > 19 ? 1 : 0);
    for (let y = 0; y < high; y++) v.set(x, y, z, y % 2 ? log : shade(log, -0.18));
  });
  // Corner posts, one with what is left of the roof.
  for (const [x, z] of [[1, 1], [25, 1], [1, 21], [25, 21]] as const) v.box(x, 0, z, 2, 8, 2, 0x5b4433);
  v.box(1, 8, 1, 26, 1, 1, 0x6b4f36);
  // Hearth and chimney in the back wall
  v.box(12, 0, 0, 6, 7, 4, 0x82857f).box(13, 7, 1, 4, 5, 3, 0x787b76).box(13, 0, 3, 4, 3, 1, 0x26292c);
  worn(v, 21, 0x5f7a45, 0.12, 5);
  return grain(v, 22, 0.08);
}

/** Four legs, braces and what is left of a platform: see-through from every side. */
function tower(): Vox {
  const { v } = ground('tower', 34);
  const [wood, dark] = [0x9b7a50, 0x6f5638];
  const legs = [[1, 1], [13, 1], [1, 13], [13, 13]] as const;
  for (const [x, z] of legs) v.box(x, 0, z, 2, 22, 2, wood);
  for (const y of [10, 20]) v.box(1, y, 1, 14, 1, 1, dark).box(1, y, 14, 14, 1, 1, dark).box(1, y, 1, 1, 1, 14, dark).box(14, y, 1, 1, 1, 14, dark);
  for (let k = 0; k < 10; k++) v.set(3 + k, 10 + k, 1, dark).set(12 - k, 10 + k, 14, dark).set(1, 10 + k, 12 - k, dark).set(14, 10 + k, 3 + k, dark);
  for (let z = 2; z < 14; z += 2) if (hash2(z, 3) < 0.6) v.box(2, 21, z, 8 + Math.floor(hash2(z, 4) * 5), 1, 1, wood);
  // The ladder goes up one of the legs, on the side that is seen.
  v.box(12, 0, 15, 1, 21, 1, 0xc2a070).box(15, 0, 15, 1, 21, 1, 0xc2a070);
  for (let y = 2; y < 21; y += 2) v.box(13, y, 15, 2, 1, 1, 0xd3b27e);
  // Flag on a pole, in the expedition's orange
  v.box(13, 22, 13, 1, 11, 1, dark).box(6, 29, 13, 7, 4, 1, 0xd8693f).box(6, 29, 13, 2, 1, 1, -1);
  return grain(v, 31, 0.08);
}

function giant(): Vox {
  const { v } = ground('giant', 16);
  const bark = 0x5f4a38;
  // The trunk, round and getting thinner toward the tip
  for (let x = 5; x < 44; x++) {
    const r = 3.9 - (x - 5) * 0.035;
    for (let z = 0; z < 16; z++) for (let y = 0; y < 8; y++) {
      const d = Math.hypot(z + 0.5 - 8, y + 0.5 - 3);
      if (d < r) v.set(x, y, z, d < r - 1 ? 0xb98f5a : bark);
    }
  }
  // Roots with earth still in them
  for (let z = 0; z < 16; z++) for (let y = 0; y < 14; y++) {
    const d = Math.hypot(z + 0.5 - 8, y + 0.5 - 5);
    const n = hash2(z >> 1, y >> 1, 41);
    if (d < 7.6 + n) v.set(3, y, z, 0x57452f).set(4, y, z, 0x4a3a28);
    if (d < 7.6 && n < 0.45) v.box(n < 0.2 ? 0 : 1, y, z, 3, 1, 1, 0x7a6248);
  }
  // Stumps of branches
  for (const [x, z, h] of [[14, 6, 4], [22, 9, 3], [30, 7, 5], [37, 8, 3]] as const) v.box(x, 6, z, 1, h, 1, shade(bark, 0.15));
  // Moss on the upper side
  v.paint((x, y, z, c) => (y > 5 && x > 4 && x < 44 && hash2(x >> 2, z >> 1, 43) < 0.6 ? 0x6b8a45 : c));
  return grain(v, 44, 0.08);
}

function seaplane(): Vox {
  const { v } = ground('seaplane', 14);
  const [body, stripe, dark] = [0xe0dccb, 0xc9623a, 0x26343c];
  for (let z = 0; z < 32; z++) {
    // Nose to the north, thin at the tail
    const half = z < 3 ? 2 + z * 0.6 : z > 20 ? 4 - (z - 20) * 0.17 : 4;
    for (let x = 0; x < 40; x++) for (let y = 0; y < 7; y++) {
      const d = Math.hypot((x + 0.5 - 20) / half, (y + 0.5 - 2.5) / 3.6);
      if (d < 1.06) v.set(x, y, z, y === 3 ? stripe : body);
    }
  }
  // Cockpit, and doors that stand open
  v.box(17, 5, 5, 6, 2, 5, dark).box(17, 6, 9, 6, 1, 2, body).box(16, 1, 12, 1, 4, 3, dark).box(23, 1, 12, 1, 4, 3, dark);
  // Wings, one of them bent down into the mud, with their floats
  v.box(4, 5, 12, 13, 1, 4, body).box(23, 5, 12, 12, 1, 4, body).box(4, 5, 12, 2, 1, 4, stripe).box(33, 5, 12, 2, 1, 4, stripe);
  v.box(7, 0, 12, 3, 5, 3, 0x9aa39f).box(30, 0, 12, 3, 5, 3, 0x9aa39f).box(8, 2, 13, 25, 1, 1, 0x7d8783);
  // Propeller and tail
  v.box(19, 1, 0, 2, 7, 1, 0x4c5258).box(12, 3, 28, 16, 1, 4, body).box(12, 0, 29, 2, 3, 2, 0x7d8783).box(26, 0, 29, 2, 3, 2, 0x7d8783);
  v.box(19, 4, 27, 2, 8, 5, body).box(19, 9, 27, 2, 3, 5, stripe).box(19, 10, 27, 2, 2, 1, -1);
  worn(v, 51, 0x7f8a5c, 0.16, 5);
  return grain(v, 52, 0.04);
}

function gauge(): Vox {
  const { v } = ground('gauge', 20);
  const plank = 0x8a6a45;
  v.box(4, 0, 4, 12, 8, 8, plank);
  v.paint((x, _y, z, c) => shade(c, (x + (z > 4 && z < 11 ? z : 0)) % 3 === 0 ? -0.16 : 0));
  // Window with a lamp that somebody left on, door, tin roof
  v.box(12, 3, 11, 3, 3, 1, 0xffd27a, true).box(6, 0, 11, 3, 6, 1, 0x4a3823);
  for (let k = 0; k < 4; k++) v.box(3, 8 + (k >> 1), 3 + k, 14, 1, 10 - k * 2, 0x7f9298);
  v.paint((x, y, z, c) => (y >= 8 && hash2(x >> 1, z >> 1, 61) < 0.22 ? 0x9a5434 : c));
  // The gauge itself: red and white, half a metre to a stripe
  for (let y = 0; y < 18; y++) v.box(4, y, 4, 1, 1, 1, (y >> 1) % 2 ? 0xd8d6cb : 0xc23b32);
  return grain(v, 62, 0.05);
}

/** Vale's camp: canvas gone pale, everything squared away, and a radio that still has power. */
function camp(): Vox {
  const { v } = ground('camp', 24);
  const tent = (x0: number, z0: number, canvas: number) => {
    for (let z = 0; z < 12; z++) {
      for (let k = 0; k < 6; k++) {
        const wall = z === 1 || z === 10;
        // A ridge along z, with the ends set in a little
        if (z < 1 || z > 10) continue;
        v.box(x0 + k, k, z0 + z, 1, 2, 1, k % 3 === 2 ? shade(canvas, -0.08) : canvas).box(x0 + 11 - k, k, z0 + z, 1, 2, 1, shade(canvas, -0.05));
        if (wall) v.box(x0 + k, 0, z0 + z, 12 - k * 2, k + 1, 1, shade(canvas, -0.1));
      }
    }
    v.box(x0 + 5, 0, z0 + 10, 2, 4, 1, 0x3a3128).box(x0 + 5, 7, z0 + 1, 2, 1, 10, shade(canvas, 0.1));
  };
  tent(0, 0, 0xd6cfb4);
  tent(28, 0, 0xc98a5a);
  tent(0, 28, 0xc3c4ae);
  // The table with the radio, its lamp, and a wire aerial
  v.box(16, 0, 16, 8, 3, 8, 0x6f5230).box(16, 3, 16, 8, 1, 8, 0xa98050).box(17, 1, 23, 6, 2, 1, -1);
  v.box(17, 4, 17, 5, 3, 3, 0x4f5b52).box(18, 5, 19, 1, 1, 1, 0xffb04a, true).box(20, 5, 19, 1, 1, 1, 0x7df0c8, true);
  v.box(22, 4, 17, 1, 18, 1, 0x8a8f8c).box(19, 20, 17, 7, 1, 1, 0x8a8f8c).box(20, 17, 17, 5, 1, 1, 0x8a8f8c);
  // Stacked cases by the east side, and the generator in the south
  for (const [x, y, z, w] of [[44, 0, 16, 4], [44, 0, 20, 4], [44, 3, 17, 3]] as const) v.box(x, y, z, w, 3, 4, 0x9a7446).box(x, y + 1, z, w, 1, 4, 0xd8693f);
  v.box(36, 0, 32, 8, 5, 7, 0x5c6b62).box(37, 5, 33, 6, 1, 5, 0x4b5850).box(42, 5, 37, 1, 3, 1, 0x26292c).box(37, 2, 38, 3, 2, 1, 0x26292c);
  return grain(v, 71, 0.05);
}

function glasshouse(): Vox {
  const { v } = ground('glasshouse', 10);
  const [iron, glass, lit] = [0x4a5450, 0xa9cfc4, 0x9ff0cf];
  for (let x = 0; x < 32; x++) {
    for (let z = 0; z < 16; z++) {
      const rise = Math.min(z, 15 - z);
      const roof = 5 + Math.min(3, rise >> 1);
      const rib = x % 5 === 0 || x === 31;
      const pane = hash2(Math.floor(x / 5), (z >> 2) + 9, 81);
      const end = x === 0 || x === 31;
      const side = z === 0 || z === 15;
      // Broken panes let the glow out.
      const skin = rib ? iron : pane < 0.24 ? -1 : pane > 0.8 ? 0xc6ded5 : glass;
      if (end || side) for (let y = 0; y < roof; y++) v.set(x, y, z, y === 0 ? 0x7d766a : y === 4 || (end && z % 5 === 0) ? iron : skin);
      if (skin >= 0) v.set(x, roof, z, rise === 7 ? iron : skin);
      // What grows in there has filled it.
      if (!end && !side) {
        const h = 3 + Math.floor(hash2(x >> 1, z >> 1, 82) * 3);
        for (let y = 0; y < h; y++) v.set(x, y, z, hash2(x >> 1, y + (z >> 1) * 7, 83) < 0.3 ? lit : 0x5f9a86, y === h - 1);
      }
    }
  }
  v.box(14, 0, 15, 4, 5, 1, 0x26343c);
  return v;
}

/** Height of the mast in blocks, and of its lamps. */
const MAST = 44;
export const MAST_LAMPS = [15, 29, MAST].map((y) => y * LANDMARK_BLOCK);
/** The mast's middle, in tiles from that of the plan. */
export const MAST_AT = { x: 2 - 3.5, z: 2 - 2.5 };

function mast(): Vox {
  const { v } = ground('mast', MAST);
  const steel = 0xb8573f;
  v.box(4, 0, 4, 8, 2, 8, 0x9b9d95);
  for (let y = 2; y < MAST; y++) {
    const color = Math.floor(y / 6) % 2 ? 0xd9d6c8 : steel;
    // Wide below and a single pole above, with braces that wind round it.
    const [a, b] = y < 24 ? [5, 10] : [6, 9];
    if (y > 34) {
      v.box(7, y, 7, 2, 1, 2, color);
      continue;
    }
    for (const x of [a, b]) for (const z of [a, b]) v.set(x, y, z, color);
    const k = a + (y % (b - a + 1));
    v.set(k, y, a, color).set(k, y, b, color).set(a, y, k, color).set(b, y, k, color);
  }
  // Two dishes
  v.box(4, 20, 6, 1, 4, 4, 0xd9d6c8).box(11, 26, 6, 1, 3, 3, 0xd9d6c8);
  // The generator hut, with a light in its window
  v.box(16, 0, 8, 8, 7, 12, 0x7f8a86).box(16, 7, 8, 8, 1, 12, 0x5c6b62).box(19, 0, 19, 3, 5, 1, 0x3c4246).box(16, 3, 12, 1, 2, 4, 0xffb04a, true).box(17, 8, 10, 3, 2, 3, 0x4c5258);
  v.box(12, 0, 9, 4, 1, 1, 0x26292c);
  return grain(v, 91, 0.05);
}

/** Black columns, six-sided as far as blocks allow. */
function pipes(): Vox {
  const { v, at, each } = ground('pipes', 14);
  each((x, z, kind) => {
    if (kind === '.') return;
    const [tx, tz] = [x >> 1, z >> 1];
    const n = hash2(tx, tz, 101);
    const lone = kind === 'o';
    const high = lone ? 2 + Math.floor(n * 4) : 7 + Math.floor(n * 6);
    if (lone && at(x - 1, z) === '.' && x % T === 0 && z % T === 0) return;
    for (let y = 0; y < high; y++) v.set(x, y, z, y === high - 1 ? 0x8b8f92 : (tx + tz) % 2 ? 0x55595e : 0x484b51);
  });
  return grain(v, 102, 0.06);
}

/** A mound of rock with a dark mouth to the south, and what closes it. */
function cave(id: PlaceId, rock: number, top: number, barrier: Barrier | 'open'): Vox {
  const { v, at, depth, each } = ground(id, 14);
  each((x, z, kind) => {
    if (kind === '.') return;
    const n = hash2(x >> 2, z >> 2, 111 + rock) * 0.6 + hash2(x >> 1, z >> 1, 112 + rock) * 0.4;
    const edge = depth(x, z, '#o*');
    if (kind === '*') {
      // Dark all the way in. The lintel over the back of it makes it a hole, not a stain.
      v.set(x, 0, z, 0x0c0e10);
      if (z < 12) for (let y = 0; y < 9 + Math.floor(n * 2); y++) v.set(x, y, z, z < 10 ? 0x0c0e10 : y > 6 ? rock : -1);
      return;
    }
    const high = kind === 'o' ? 2 + Math.floor(n * 4) : Math.min(7 + Math.floor(n * 4), 4 + edge * 2);
    for (let y = 0; y < high; y++) v.set(x, y, z, y === high - 1 ? top : hash2(x >> 1, y * 3 + (z >> 1), 113) < 0.25 ? shade(rock, -0.14) : rock);
  });
  const mouth = (f: (x: number, z: number) => void) => each((x, z) => void (at(x, z) === '*' && z >= 11 && f(x, z)));
  if (barrier === 'open') {
    // Wet sand that the tide has carried in, with a few pools left in it, and weed as high as the water comes.
    mouth((x, z) => {
      const n = hash2(x >> 1, z >> 1, 5);
      v.set(x, 0, z, n < 0.2 ? 0x4d9a98 : z < 13 ? 0x4a463a : shade(0x7d735a, (n - 0.5) * 0.2));
    });
    v.paint((x, y, _z, c) => (y > 0 && y < 3 && c !== 0x0c0e10 && hash2(x, y, 6) < 0.4 ? 0x4c6b3c : c));
  }
  // What fills these two can be cleared away, so it is a thing of its own (`underground.ts`). Behind it the way is trodden.
  if (barrier === 'growth') {
    mouth((x, z) => v.set(x, 0, z, shade(0x5d4a35, (hash2(x >> 1, z >> 1, 121) - 0.5) * 0.2)));
    // Roots hang down over the back of it.
    for (const x of [6, 9, 12, 16, 19, 22]) v.box(x, 5 + (x % 3), 11, 1, 5, 1, 0x7a6248);
  }
  if (barrier === 'rubble') {
    mouth((x, z) => v.set(x, 0, z, shade(0x6f6a58, (hash2(x >> 1, z >> 1, 131) - 0.5) * 0.2)));
    // Planks that hold the shaft open.
    v.box(5, 0, 11, 1, 9, 1, 0x8a6a45).box(22, 0, 11, 1, 9, 1, 0x8a6a45).box(5, 9, 11, 18, 1, 1, 0x8a6a45);
  }
  if (barrier === 'spores') {
    mouth((x, z) => v.set(x, 0, z, shade(0x4a3436, (hash2(x >> 1, z >> 1, 141) - 0.5) * 0.3)));
    // The same bracts as in the gaps under the ground, each on a stalk of its own. One sees the dark between them.
    for (const [x, z, h] of [[7, 13, 7], [10, 12, 4], [12, 14, 8], [15, 12, 6], [18, 14, 4], [20, 12, 8]] as const) {
      if (at(x, z) !== '*') continue;
      v.box(x, 1, z, 1, h, 1, 0xc9bfa2).box(x - 1, h, z - 1, 3, 1, 3, 0xd9a53a).set(x, h + 1, z, 0xffe0a0, true).set(x - 1, h + 1, z - 1, 0xffc65c, true).set(x + 1, h + 1, z + 1, 0xffc65c, true);
    }
    v.paint((x, y, z, c) => (y > 4 && hash2(x >> 1, z >> 1, 143) < 0.2 ? 0xd9a53a : c));
  }
  return grain(v, 114, 0.06);
}

/** How high the ledge is in metres on which the panels stand, left of the mouth of the Tidewell. */
export const LEDGE = 2 * LANDMARK_BLOCK;
/** Levels the rock there. It stays as solid as it was. */
function ledge(v: Vox): Vox {
  return v.box(0, 2, 12, 8, v.h - 2, 4, -1).box(0, 0, 12, 8, 2, 4, 0x8b887b);
}

const MAKERS: Record<PlaceId, () => Vox> = {
  wreck, yacht, lifeboats, cabin, tower, giant, seaplane, gauge, camp, glasshouse, mast, pipes,
  tidewell: () => ledge(cave('tidewell', 0x7c7a70, 0x8f8f7a, 'open')),
  rootcellar: () => cave('rootcellar', 0x5f5a4a, 0x5f7a45, 'growth'),
  sump: () => cave('sump', 0x5c5f55, 0x77743f, 'rubble'),
  choir: () => cave('choir', 0x4a464a, 0x6b6466, 'spores'),
};

export const landmarkVox = (id: PlaceId): Vox => MAKERS[id]();

const cache = new Map<PlaceId, { geometry: BufferGeometry; vox: Vox }>();
/** Built on first use, and only once. The blocks are kept for `coveredFromCamera`: 0.8 MB for all sixteen. */
export function landmarkModel(id: PlaceId): { geometry: BufferGeometry; vox: Vox } {
  let m = cache.get(id);
  if (!m) {
    const vox = landmarkVox(id);
    const o = { size: LANDMARK_BLOCK, origin: [vox.w / 2, 0, vox.d / 2] as [number, number, number], upright: true };
    cache.set(id, (m = { geometry: toGeometry(meshShadow(meshVox(emptyMesh(), vox, o), vox, o)), vox }));
  }
  return m;
}
export const landmarkGeometry = (id: PlaceId): BufferGeometry => landmarkModel(id).geometry;
