import type { BufferGeometry } from 'three';
import type { ClueDef } from '../../data/clues.ts';
import { hash2 } from '../../sim/world/noise.ts';
import { emptyMesh, meshShadow, meshVox, shade, toGeometry, Vox } from '../voxel.ts';

const PLANK = 0x6f5a40;
const IRON = 0x5a4a44;
const CANVAS = 0x8c7a52;

/** Metres to a block of the smaller things. */
const SMALL = 0.1;

function make(v: Vox, size: number, shadow = true): BufferGeometry {
  const o = { size, origin: [v.w / 2, 0, v.d / 2] as [number, number, number], upright: true };
  const m = meshVox(emptyMesh(), v, o);
  return toGeometry(shadow ? meshShadow(m, v, o) : m);
}

/**
 * A door of old ship's planks, with a gap that light falls through. It fills its square metre from side to side, along x, and is as high as the rock beside
 * it, so that it can be told from the rock at a glance.
 */
export function doorGeometry(seed: number): BufferGeometry {
  const v = new Vox(10, 15, 3);
  for (let x = 0; x < 10; x++) {
    const c = shade(PLANK, (hash2(x >> 1, seed) - 0.5) * 0.3);
    v.box(x, x % 4 === 1 ? 1 : 0, 1, 1, x % 5 === 3 ? 13 : 14, 1, c);
  }
  v.box(4, 9, 1, 2, 2, 1, -1);
  for (const y of [3, 11]) v.box(0, y, 0, 10, 1, 3, IRON);
  // The bolt, on both sides, because the door is seen from both.
  v.box(7, 6, 0, 3, 2, 3, shade(IRON, 0.25));
  return make(v, SMALL);
}

/** What is left of it: the posts, and planks on the floor that anybody can walk over. */
export function brokenDoorGeometry(): BufferGeometry {
  const v = new Vox(12, 9, 12);
  v.box(1, 0, 5, 1, 9, 2, IRON).box(10, 0, 5, 1, 6, 2, IRON);
  v.box(2, 0, 7, 2, 1, 5, shade(PLANK, 0.1)).box(5, 0, 6, 2, 1, 6, PLANK).box(8, 0, 1, 1, 1, 5, shade(PLANK, -0.15)).box(3, 0, 2, 5, 1, 1, shade(PLANK, 0.05));
  return make(v, SMALL, false);
}

/** A ship's lamp on a bent pipe. */
export function cageLampGeometry(): BufferGeometry {
  const v = new Vox(7, 20, 5);
  v.box(1, 0, 1, 3, 1, 3, IRON).box(2, 1, 2, 1, 18, 1, IRON).box(2, 18, 2, 4, 1, 1, IRON);
  v.box(4, 16, 1, 3, 1, 3, shade(IRON, 0.15)).box(4, 13, 1, 3, 3, 3, 0xffd08a, true).box(4, 12, 1, 3, 1, 3, shade(IRON, 0.15)).set(5, 17, 2, IRON);
  return make(v, SMALL);
}

/** A bag with a bedroll across it, thrown down among bits of other people's gear. Large and pale enough to be found by the light of the lamp. */
export function lostPackGeometry(): BufferGeometry {
  const v = new Vox(14, 9, 12);
  v.box(3, 0, 3, 7, 6, 5, CANVAS).box(4, 6, 4, 5, 1, 3, shade(CANVAS, 0.12)).box(4, 1, 8, 5, 3, 1, shade(CANVAS, -0.12));
  v.box(4, 2, 9, 1, 2, 1, 0xd8693f).box(8, 2, 9, 1, 2, 1, 0xd8693f);
  v.box(2, 6, 4, 9, 2, 2, 0xd8693f).box(3, 6, 4, 1, 2, 2, 0xe9dcc0).box(9, 6, 4, 1, 2, 2, 0xe9dcc0);
  v.box(11, 0, 6, 3, 1, 4, 0x5c7f8c).box(0, 0, 7, 2, 1, 3, 0x9a7446).box(0, 0, 1, 4, 1, 1, PLANK).box(11, 1, 7, 1, 1, 2, 0x6d929f);
  return make(v, 0.085);
}

/**
 * The same after somebody has been at it: slack and half as high, tipped open with the dark of its inside to be seen, and the bedroll undone beside it. Told from the other by its outline alone, so
 * also in the light of a lamp. Nothing of it is higher than a hand, and it lies where the other lay.
 */
export function openedPackGeometry(): BufferGeometry {
  const v = new Vox(16, 5, 14);
  const inside = 0x2a2218;
  // The cloth has sunk down, and the mouth of it lies towards the front.
  v.box(4, 0, 2, 7, 2, 6, CANVAS).box(5, 2, 2, 5, 1, 3, shade(CANVAS, 0.12)).box(3, 0, 5, 9, 1, 3, shade(CANVAS, -0.1));
  v.box(5, 2, 5, 5, 1, 2, inside).box(5, 1, 7, 5, 1, 1, inside).box(4, 2, 5, 1, 1, 3, shade(CANVAS, 0.2)).box(10, 2, 5, 1, 1, 3, shade(CANVAS, 0.2));
  // The flap is thrown back over the ground, with its straps.
  v.box(5, 0, 8, 5, 1, 3, shade(CANVAS, 0.12)).box(5, 0, 11, 1, 1, 2, 0xd8693f).box(9, 0, 11, 1, 1, 2, 0xd8693f);
  // A bedroll that has come undone.
  v.box(12, 0, 1, 3, 1, 9, 0xd8693f).box(12, 0, 3, 3, 1, 1, 0xe9dcc0).box(12, 0, 8, 3, 1, 1, 0xe9dcc0).box(12, 1, 1, 3, 1, 2, shade(0xd8693f, -0.1));
  v.box(0, 0, 9, 2, 1, 2, 0x9a7446).box(1, 0, 3, 1, 1, 3, 0x5c7f8c);
  return make(v, 0.085);
}

/** Paper, and what is written on it. The paper shines a little, so that a clue is found by eyes that look for it and not by luck. */
const PAPER = 0xf0e6c8;
const INK = 0x5a5648;

/** A slab of rock, as rough as the wall behind it, to scratch something into. */
function slab(): Vox {
  const v = new Vox(16, 13, 6);
  for (let x = 0; x < 16; x++) v.box(x, 0, 1, 1, 11 + Math.round(hash2(x >> 2, 3) * 2), 3, shade(0x5d6866, (hash2(x >> 1, 4) - 0.5) * 0.16));
  return v.box(0, 0, 0, 16, 1, 6, 0x4b5553);
}

/** A table made of a crate. Its top is six blocks high, and what lies on it is the seventh. */
function crate(): Vox {
  const v = new Vox(15, 9, 11);
  return v.box(1, 0, 1, 13, 6, 9, PLANK).box(0, 6, 0, 15, 1, 11, shade(PLANK, 0.12)).box(1, 2, 0, 13, 1, 11, shade(PLANK, -0.2));
}

/** An open book on a sea chest. */
function chest(): Vox {
  const v = new Vox(14, 9, 10);
  v.box(1, 0, 1, 12, 6, 8, 0x5b4632).box(0, 0, 1, 1, 7, 8, IRON).box(13, 0, 1, 1, 7, 8, IRON).box(1, 6, 1, 12, 1, 8, 0x6b533b);
  return v.box(3, 7, 2, 8, 1, 6, 0x7c3a30);
}

/** What there is to be looked at. Each is what its note says that it is. */
export const CLUE_MODELS: Record<ClueDef['look'], () => BufferGeometry> = {
  /** Strokes in rows, as somebody makes them who counts. */
  wall: () => {
    const v = slab();
    for (const z of [1, 3]) for (const y of [3, 6, 9]) for (let x = 2; x < 14; x++) if (x % 5 !== 4 && hash2(x, y) < 0.85) v.box(x, y, z, 1, 2, 1, 0x9fb0a6, true);
    return make(v, SMALL);
  },
  /** Names below each other, two words to a line, and room below. */
  names: () => {
    const v = slab();
    for (const z of [1, 3]) for (const y of [10, 8, 6, 4]) {
      const first = 3 + Math.floor(hash2(y, 5) * 3);
      v.box(2, y, z, first, 1, 1, 0xb7a3bd, true).box(3 + first, y, z, 9 - first - Math.floor(hash2(y, 6) * 3), 1, 1, 0xb7a3bd, true);
    }
    return make(v, SMALL);
  },
  /** A post of concrete with a line for every week, each higher than the last. */
  pencil: () => {
    const v = new Vox(9, 15, 9);
    v.box(2, 0, 2, 5, 15, 5, 0x7b858e).box(1, 0, 1, 7, 1, 7, 0x59636d).box(2, 0, 2, 5, 5, 5, 0x525c66);
    [2, 5, 8, 10, 12].forEach((y, k) => {
      for (const z of [2, 6]) v.box(2, y, z, 3 + (k % 2), 1, 1, PAPER, true);
      for (const x of [2, 6]) v.box(x, y, 3, 1, 1, 2 + (k % 2), PAPER, true);
    });
    return make(v, SMALL);
  },
  /** Half a sheet, nailed down, with a torn edge. */
  halfChart: () => {
    const v = crate();
    v.box(2, 7, 1, 7, 1, 9, PAPER, true);
    for (const [z, long] of [[1, 2], [2, 1], [4, 2], [5, 1], [7, 3], [8, 1]] as const) v.box(9, 7, z, long, 1, 1, PAPER, true);
    // The shore, which ends where the paper does.
    v.box(3, 7, 6, 3, 1, 3, 0x7fa06a).box(6, 7, 5, 3, 1, 3, 0x7fa06a).box(9, 7, 7, 2, 1, 1, 0x7fa06a).box(2, 8, 1, 1, 1, 1, IRON).box(2, 8, 9, 1, 1, 1, IRON);
    return make(v, SMALL);
  },
  /** The island in green with one brown root all over it. */
  drawing: () => {
    const v = crate();
    v.box(1, 7, 1, 13, 1, 9, PAPER, true).box(4, 7, 2, 8, 1, 7, 0x93a878);
    v.box(8, 7, 2, 1, 1, 6, 0x6b3f2a).box(5, 7, 4, 3, 1, 1, 0x6b3f2a).box(9, 7, 5, 2, 1, 1, 0x6b3f2a).box(5, 7, 5, 1, 1, 2, 0x6b3f2a).box(10, 7, 6, 1, 1, 2, 0x6b3f2a).box(13, 8, 3, 1, 1, 4, 0xd8693f);
    return make(v, SMALL);
  },
  /** A blueprint. One of its parts has a ring in red. */
  plan: () => {
    const v = crate();
    v.box(1, 7, 1, 13, 1, 9, 0x4f86ad, true).box(2, 7, 3, 4, 1, 1, PAPER).box(2, 7, 7, 4, 1, 1, PAPER).box(2, 7, 3, 1, 1, 5, PAPER);
    v.box(8, 7, 3, 5, 1, 5, 0xff8a66, true).box(9, 7, 4, 3, 1, 3, 0x4f86ad, true).box(10, 7, 5, 1, 1, 1, PAPER).box(6, 7, 5, 2, 1, 1, PAPER).box(1, 8, 1, 1, 1, 1, IRON).box(13, 8, 9, 1, 1, 1, IRON);
    return make(v, SMALL);
  },
  /** Loose sheets, each with its lines. */
  sheets: () => {
    const v = crate();
    for (const [x, y, z] of [[1, 7, 1], [8, 7, 3], [4, 8, 2]] as const) {
      v.box(x, y, z, 5, 1, 6, PAPER, true);
      for (const line of [1, 3]) v.box(x, y, z + line, 5, 1, 1, 0xa39b86);
      v.box(x + 1, y, z + 1, 1, 1, 2, INK).box(x + 3, y, z + 3, 1, 1, 2, INK);
    }
    return make(v, SMALL);
  },
  /** A log with its last pages gone: a white page on the left, stubs on the right. */
  log: () => {
    const v = chest();
    v.box(3, 8, 3, 4, 1, 5, 0xf3ead2, true).box(4, 8, 4, 2, 1, 1, 0x8a8068).box(4, 8, 6, 2, 1, 1, 0x8a8068).box(7, 8, 3, 1, 1, 5, 0xe4d9ba, true);
    return make(v, SMALL);
  },
  /** A thick book with two columns, and tins beside it. */
  book: () => {
    const v = chest();
    v.box(3, 8, 3, 4, 1, 5, 0xf3ead2, true).box(7, 8, 3, 4, 1, 5, 0xe4d9ba, true).box(5, 8, 3, 1, 1, 5, 0x8a8068).box(9, 8, 3, 1, 1, 4, 0x8a8068);
    v.box(12, 7, 2, 2, 2, 2, 0xa9b4b8).box(12, 7, 5, 2, 2, 2, 0xb5703a);
    return make(v, SMALL);
  },
  /** A small book on a cushion of the root, with a pencil beside it. */
  diary: () => {
    const v = new Vox(12, 8, 10);
    v.box(1, 0, 1, 10, 3, 8, 0x4a3a4c).box(0, 0, 3, 12, 2, 4, 0x3b2d3f).box(2, 3, 2, 8, 2, 6, 0x5d4761).box(1, 3, 7, 1, 1, 1, 0xb9a0ff, true).box(10, 3, 2, 1, 1, 1, 0xb9a0ff, true);
    v.box(3, 5, 3, 6, 1, 4, 0x2f4a4a).box(3, 6, 3, 3, 1, 4, 0xf3ead2, true).box(6, 6, 3, 3, 1, 4, 0xe4d9ba, true).box(4, 6, 4, 1, 1, 2, 0x8a8068).box(9, 5, 5, 1, 1, 3, 0xd8b23f);
    return make(v, SMALL);
  },
  /** One coat, folded on a crate. An elbow has another colour. */
  coat: () => {
    const v = crate();
    v.box(2, 7, 2, 10, 1, 7, 0xd8693f).box(3, 8, 3, 8, 1, 5, shade(0xd8693f, 0.15)).box(5, 8, 3, 4, 1, 1, 0x3d5a78).box(9, 8, 5, 2, 1, 2, 0x9fc3d6, true).box(3, 8, 6, 3, 1, 1, PAPER, true);
    return make(v, SMALL);
  },
  /** Two shelves of jars, each with a pale label. */
  jars: () => {
    const v = new Vox(16, 14, 6);
    v.box(0, 0, 1, 1, 14, 4, PLANK).box(15, 0, 1, 1, 14, 4, PLANK).box(0, 5, 1, 16, 1, 4, shade(PLANK, 0.12)).box(0, 11, 1, 16, 1, 4, shade(PLANK, 0.12)).box(0, 0, 1, 16, 1, 4, shade(PLANK, -0.15));
    for (const y of [1, 6]) for (let k = 0; k < 4; k++) {
      const x = 1 + k * 4 - (k > 1 ? 1 : 0);
      const glass = [0x8fae5a, 0xc9a45a, 0x7d9a8c, 0xb5703a][(k + y) % 4]!;
      v.box(x, y, 1, 3, 3, 4, glass).box(x, y + 3, 1, 3, 1, 4, IRON).box(x + 1, y + 1, 0, 1, 1, 1, 0xf0e6c8, true).box(x + 1, y + 1, 5, 1, 1, 1, 0xf0e6c8, true);
    }
    for (let x = 2; x < 13; x += 4) v.box(x, 12, 2, 2, 1, 2, 0xf0e6c8, true);
    return make(v, SMALL);
  },
  /** Coats on a rail with six hooks, in the orange and blue of the expedition. What is on the last hook has a model of its own (`handleGeometry`). */
  coats: () => {
    const v = new Vox(19, 15, 6);
    v.box(0, 0, 2, 1, 14, 2, IRON).box(18, 0, 2, 1, 14, 2, IRON).box(0, 13, 2, 19, 1, 1, IRON).box(0, 0, 0, 1, 1, 6, IRON).box(18, 0, 0, 1, 1, 6, IRON);
    for (let k = 0; k < 6; k++) v.box(1 + k * 3, 12, 3, 1, 1, 2, 0xb9c2bf);
    for (let k = 0; k < 5; k++) {
      const c = [0x3d5a78, 0xd8693f, 0x6b6446, 0xd8693f, 0x3d5a78][k]!;
      v.box(1 + k * 3, 4 - (k % 2), 1, 2, 9 + (k % 2), 4, c).box(1 + k * 3, 11, 1, 2, 1, 4, shade(c, 0.2)).box(1 + k * 3, 9, 0, 2, 1, 1, 0xf0e6c8, true).box(1 + k * 3, 9, 5, 2, 1, 1, 0xf0e6c8, true);
    }
    return make(v, SMALL);
  },
  /** A radio on a bench, with its lid off and its parts laid out in a row. */
  radio: () => {
    const v = new Vox(16, 13, 10);
    v.box(0, 0, 1, 16, 1, 8, shade(PLANK, -0.2)).box(1, 1, 1, 2, 5, 8, PLANK).box(13, 1, 1, 2, 5, 8, PLANK).box(0, 6, 0, 16, 1, 10, shade(PLANK, 0.12));
    v.box(1, 7, 2, 8, 5, 5, 0x55615c).box(2, 11, 3, 6, 1, 3, 0x2a2f2d).box(2, 11, 4, 1, 1, 1, 0xffd08a, true).box(5, 11, 4, 2, 1, 1, 0xffd08a, true).box(2, 8, 7, 3, 3, 1, 0xa9d4d8).box(6, 9, 7, 2, 2, 1, 0xe9dcc0);
    for (const [x, z] of [[10, 2], [12, 2], [14, 2], [10, 5], [13, 5], [11, 8], [14, 8]] as const) v.box(x, 7, z, 1, 1, 1, 0xf0e6c8, true);
    return make(v, SMALL);
  },
};

/**
 * The opening to the outside: a rough arch of pale light, no higher than the rock around it, and the light that it throws on the floor. That can be seen
 * from every side, also when the camera looks at the back of the wall that the arch is in.
 */
export function mouthGeometry(): BufferGeometry {
  const v = new Vox(20, 12, 14);
  for (let x = 0; x < 20; x++) {
    const high = Math.round(12 - ((x - 9.5) / 9.5) ** 2 * 6 - hash2(x >> 1, 5) * 1.5);
    for (let y = 0; y < high; y++) v.set(x, y, 13, y >= high - 1 || x === 0 || x === 19 ? 0x9fc3d6 : shade(0xcfe6ee, y * 0.015), true);
  }
  for (let z = 0; z < 13; z++) {
    const wide = Math.round(4 + z * 0.4 - hash2(z >> 1, 9));
    v.box(10 - wide, 0, z, wide * 2, 1, 1, shade(0x9db9c4, (z - 13) * 0.045), z > 2);
  }
  return make(v, 0.125, false);
}
