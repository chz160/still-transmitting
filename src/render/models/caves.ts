import type { BufferGeometry } from 'three';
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
