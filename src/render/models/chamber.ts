import type { BufferGeometry } from 'three';
import { hash2 } from '../../sim/world/noise.ts';
import { emptyMesh, meshShadow, meshVox, shade, toGeometry, Vox } from '../voxel.ts';
import { once } from './once.ts';
import { personGeometry, type Outfit } from './people.ts';

/** What stands in the last room of the Choir besides the root itself (`render/chamber.ts`). */

const BARK = 0x4a3436;
const AMBER = 0xffb648;
const STEEL = 0x59656c;
const RACK = 0x3a4348;
const RUST = 0x8a4b32;
const COLD = 0xa8e4ff;

function make(v: Vox, size: number, origin?: [number, number, number]): BufferGeometry {
  const o = { size, origin: origin ?? ([v.w / 2, 0, v.d / 2] as [number, number, number]), upright: true };
  return toGeometry(meshShadow(meshVox(emptyMesh(), v, o), v, o));
}

/**
 * A relay of the beacon: a rack as high as a man's chest, with a coil on it and three valves on top. Whether it runs shows from far off by the valves, from near by the needle and the lamp, and for somebody who sees no
 * colours by their being bright or black.
 */
export const relayGeometry = (on: boolean): BufferGeometry => once(`relay ${on}`, () => {
  const v = new Vox(12, 22, 12);
  v.box(0, 0, 0, 12, 1, 12, RACK).box(1, 1, 1, 10, 13, 10, STEEL);
  for (const [x, z] of [[1, 1], [10, 1], [1, 10], [10, 10]] as const) v.box(x, 1, z, 1, 14, 1, RACK);
  v.box(1, 14, 1, 10, 1, 10, RACK).box(1, 7, 1, 10, 1, 10, RACK);
  // A dial, a lamp and a row of switches on every side that can be looked at.
  for (const z of [1, 10]) v.box(3, 9, z, 3, 3, 1, 0xe9e4d2).set(on ? 5 : 3, on ? 11 : 9, z, 0x24282a).box(8, 10, z, 1, 2, 1, on ? COLD : 0x23282b, on).box(3, 3, z, 6, 1, 1, 0x24282a);
  for (const x of [1, 10]) v.box(x, 9, 3, 1, 3, 3, 0xe9e4d2).box(x, 10, 8, 1, 2, 1, on ? COLD : 0x23282b, on).box(x, 3, 3, 1, 1, 6, 0x24282a);
  v.paint((x, y, z, c) => (c === STEEL && hash2(x >> 1, y * 3 + (z >> 1), 131) < 0.13 ? RUST : c));
  const glass = on ? 0xd8f4ff : 0x4a5559;
  for (const [x, z, h] of [[2, 3, 5], [7, 2, 6], [5, 8, 5]] as const) v.box(x, 15, z, 3, 1, 3, RACK).box(x, 16, z, 3, h - 1, 3, glass, on).box(x + 1, 15 + h, z + 1, 1, 1, 1, on ? 0xffffff : 0x6b777b, on);
  return make(v, 0.1);
});

/** What has grown round Vale's feet: a low tangle that she stands in, with one arm of it up her side. */
export const valeRootGeometry = (): BufferGeometry => once('vale root', () => {
  const v = new Vox(18, 8, 16);
  for (let i = 0; i < 9; i++) {
    const a = i * 0.72;
    for (let r = 3; r < 9 - (i % 3); r++) v.box(Math.round(9 + Math.cos(a + r * 0.07) * r), 0, Math.round(8 + Math.sin(a + r * 0.07) * r * 0.9), 2, r < 5 ? 3 - (i % 2) : 1, 2, shade(BARK, (hash2(i, r, 132) - 0.4) * 0.3));
  }
  v.box(6, 0, 5, 7, 2, 7, BARK).box(7, 2, 5, 5, 1, 2, shade(BARK, 0.12)).box(12, 2, 6, 1, 5, 2, shade(BARK, 0.1));
  for (const [x, y, z] of [[3, 1, 8], [13, 7, 6], [11, 2, 11], [6, 2, 4]] as const) v.set(x, y, z, AMBER, true);
  return make(v, 1 / 12);
});

/** One metre of what holds the Warden to the root, along z from the middle. It is stretched to wherever he is. */
export const tetherGeometry = (): BufferGeometry => once('tether', () => {
  const v = new Vox(10, 7, 24);
  for (let z = 0; z < 24; z++) for (const [k, thick] of [[0, 3], [1, 2], [2, 2]] as const) {
    const [x, y] = [3 + Math.sin(z * 0.26 + k * 2.1) * 2.6 + k, 2 + Math.cos(z * 0.3 + k * 2.1) * 1.8];
    v.box(Math.max(0, Math.round(x)), Math.max(0, Math.round(y)), z, thick, thick, 1, z % 8 === k * 2 ? AMBER : shade(BARK, (hash2(z >> 1, k, 133) - 0.4) * 0.3), z % 8 === k * 2);
  }
  return make(v, 1 / 24, [5, 3.5, 0]);
});

/**
 * Vale as she is now. The scarf and the light coat are those of the opening (`render/scenes/models.ts`), eleven years on. The root has one side of her. Her eyes are open, unlike those of
 * the Kept: she is the only one down here who looks at anybody.
 */
export const VALE_OUTFIT: Outfit = {
  skin: 0xcdb39c, hair: 0x9a8f86, hairStyle: 'bun', coat: 0xcfc7b0, coatTrim: 0x9c5a49, over: 'straps', overColor: 0x5d4630, legs: 0x55636f, boots: 0x4a3527, growth: 0.85, awake: true, own: { what: 'scarf', color: 0xa8523f },
};
export const valeGeometry = (): BufferGeometry => once('vale', () => personGeometry(VALE_OUTFIT));
