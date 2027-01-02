import type { BufferGeometry } from 'three';
import { CAVE_TABLE, CAVES } from '../../data/caves.ts';
import type { CaveId } from '../../data/places.ts';
import { hash2 } from '../../sim/world/noise.ts';
import { emptyMesh, meshShadow, meshVox, shade, mergeUpright, toGeometry, toLinear, Vox, type MeshData, type Part } from '../voxel.ts';
import { once } from './once.ts';
import { sumpModels } from './sump.ts';

/** What belongs to the puzzles of the caves: lamps, the box, the screen, the safe, the panels and the cable between them. All of it was bought and brought here, so it is straight and painted, unlike what the Kept have made. */

const SMALL = 0.1;
const STEEL = 0x7e8a8a;
const PAINT = 0x8d9790;
const DARK = 0x2a3230;
const YELLOW = 0xe2b230;
const STRIPE = 0x2b2a24;
/** The screens, and whatever has power again. Never told by its colour alone: it shines, and has something on it. */
const SCREEN = 0x8dffb4;
const WHITE = 0xf4ffe9;

function build(v: Vox, { shadow = true, upright = true, size = SMALL, origin }: { shadow?: boolean; upright?: boolean; size?: number; origin?: [number, number, number] } = {}): BufferGeometry {
  const o = { size, origin: origin ?? ([v.w / 2, 0, v.d / 2] as [number, number, number]), upright };
  const m = meshVox(emptyMesh(), v, o);
  return toGeometry(shadow ? meshShadow(m, v, o) : m);
}

export type LampState = 'dark' | 'lit' | 'broken';
/** A lamp of the expedition on a bracket, with the rock behind it. Higher than anybody's head, so that one sees them all over whatever stands there. A broken one hangs askew without its glass, and that lies below it. */
export const watchLamp = (state: LampState): BufferGeometry => once(`watch lamp ${state}`, () => {
  const v = new Vox(11, 24, 12);
  v.box(5, 0, 0, 1, 22, 1, STEEL).box(4, 20, 0, 3, 3, 1, shade(STEEL, -0.15)).box(5, 22, 0, 1, 1, 7, STEEL).box(5, 21, 1, 1, 1, 1, STEEL);
  if (state === 'broken') {
    // The hood has slipped down on one side, and there is only the socket in it.
    v.box(5, 20, 6, 1, 2, 1, STEEL);
    v.box(3, 19, 4, 2, 1, 5, PAINT).box(5, 18, 4, 2, 1, 5, PAINT).box(7, 17, 4, 1, 1, 5, PAINT);
    v.box(5, 17, 6, 1, 1, 1, DARK).set(3, 18, 5, 0x5d6a68).set(3, 17, 5, 0x5d6a68).set(6, 17, 8, 0x5d6a68).set(6, 16, 8, 0x5d6a68);
    for (const [x, z] of [[2, 6], [4, 8], [5, 5], [7, 7], [8, 9], [3, 10], [6, 10]] as const) v.set(x, 0, z, 0xb9cbc8);
    return build(v, { origin: [5.5, 0, 6.5] });
  }
  v.box(3, 21, 4, 5, 1, 5, PAINT).box(4, 22, 5, 3, 1, 3, PAINT);
  v.box(4, 17, 5, 3, 4, 3, state === 'lit' ? WHITE : 0x74827f, state === 'lit');
  // The cage around the glass. It is what makes it a lamp when it is dark.
  for (const [x, z] of [[3, 4], [7, 4], [3, 8], [7, 8]] as const) v.box(x, 17, z, 1, 4, 1, state === 'lit' ? shade(STEEL, 0.25) : STEEL);
  v.box(4, 16, 5, 3, 1, 3, STEEL);
  return build(v, { origin: [5.5, 0, 6.5] });
});

/** What the Kept have where the lamps of the expedition hang: a tin on the floor with embers in it, low and red. */
export const embersGeometry = (): BufferGeometry => once('embers', () => {
  const v = new Vox(8, 7, 8);
  v.box(1, 0, 1, 6, 5, 6, 0x6b4a3a).box(2, 1, 2, 4, 4, 4, -1).box(2, 3, 2, 4, 1, 4, 0xc4441c, true);
  v.box(0, 1, 3, 1, 1, 2, 0x4a342a).box(7, 1, 3, 1, 1, 2, 0x4a342a);
  for (const [x, y] of [[2, 1], [4, 2], [5, 1]] as const) v.set(x, y, 0, -1).set(x, y, 1, 0xff7a3c, true).set(x, y, 6, 0xff7a3c, true);
  v.set(3, 4, 3, 0xffa050, true).set(4, 4, 4, 0xff7a3c, true).set(2, 4, 4, 0x3a2a24).set(4, 4, 2, 0x3a2a24);
  return build(v);
});

/** Where the needle on the dial stands: at zero, or up, with a tremble between the last two. */
export type Needle = 0 | 1 | 2;
/** Draws a dial that lies on top of something, 5 by 5 blocks, so that it is seen from all sides. */
function dial(v: Vox, x: number, y: number, z: number, needle: Needle): void {
  v.box(x, y, z, 5, 1, 5, 0xe9e4cf);
  // The part of the scale in which it does what it should.
  v.box(x + 3, y, z, 2, 1, 1, 0x3d9a66).set(x, y, z, 0x9a3527);
  for (const [dx, dz] of ([[[2, 4], [1, 3], [0, 3]], [[2, 4], [2, 3], [3, 2], [3, 1]], [[2, 4], [3, 3], [3, 2], [4, 1]]] as const)[needle]) v.set(x + dx, y, z + dz, DARK);
}

/** The box with the big lever, without that. Its dial lies on top. */
export const boxGeometry = (needle: Needle): BufferGeometry => once(`power box ${needle}`, () => {
  const v = new Vox(12, 11, 9);
  v.box(1, 0, 1, 9, 9, 7, 0x707c7c).box(1, 0, 1, 9, 1, 7, DARK).box(1, 9, 1, 9, 1, 7, shade(0x707c7c, 0.18));
  dial(v, 3, 9, 2, needle);
  // The door with its hinges, and the lightning on it.
  v.box(2, 2, 7, 7, 6, 1, 0x7f8c8b).box(2, 2, 8, 1, 1, 1, DARK).box(2, 7, 8, 1, 1, 1, DARK);
  for (const [x, y] of [[5, 6], [4, 5], [5, 4], [4, 3], [6, 6], [5, 5]] as const) v.set(x, y, 7, YELLOW);
  // The hub that the lever turns on, and where the cable goes in.
  v.box(10, 4, 3, 1, 3, 3, DARK).box(0, 0, 4, 1, 2, 1, YELLOW);
  return build(v, { origin: [6, 0, 4.5] });
});
/** Where the lever turns, from the foot of the box. */
export const LEVER_AT = { x: 0.52, y: 0.55, z: 0 };
/** The lever alone, pointing up from where it turns. */
export const leverGeometry = (): BufferGeometry => once('lever', () => {
  const v = new Vox(2, 11, 2);
  v.box(0, 0, 0, 1, 9, 1, 0xb9c2bf).box(0, 7, 0, 2, 4, 2, 0xc9452f).box(0, 8, 0, 2, 1, 2, WHITE);
  return build(v, { upright: false, origin: [0.5, 0.5, 0.5] });
});

/** A screen on a cupboard. Lit, it has lines on it, and light on its keys. */
export const screenGeometry = (lit: boolean): BufferGeometry => once(`screen ${lit}`, () => {
  const v = new Vox(11, 17, 9);
  v.box(1, 0, 1, 9, 7, 6, 0x66726f).box(1, 0, 1, 9, 1, 6, DARK).box(0, 7, 0, 11, 1, 9, 0x7c8884);
  v.box(1, 8, 1, 9, 8, 5, 0xa9a68f).box(2, 16, 2, 7, 1, 3, 0x8f8d79);
  // The glass is set in, and what is on it is as wide as words.
  v.box(2, 9, 5, 7, 6, 1, lit ? 0x15402b : 0x1a2220, lit);
  if (lit) for (const [y, x, w] of [[14, 3, 4], [12, 3, 5], [11, 3, 3], [9, 3, 1]] as const) v.box(x, y, 5, w, 1, 1, SCREEN, true);
  else v.set(7, 14, 5, 0x4c5a56).set(8, 13, 5, 0x4c5a56);
  v.box(2, 8, 6, 7, 1, 2, 0x3c4644);
  for (const x of [2, 4, 6, 8]) v.set(x, 8, 7, lit ? SCREEN : 0x5b6764, lit);
  v.box(10, 1, 4, 1, 1, 1, YELLOW);
  return build(v, { origin: [5.5, 0, 4] });
});

/** Metres to a block of the safe, which is the one thing here with a drawing on it. */
const FINE = 1 / 16;
const ENAMEL = 0x4f7062;
const HOLLOW = 0x3a423c;
const RUSTED = [0x8f4a26, 0x7a3d22, 0xa3592f] as const;
/** Three rifles in a rack, each red from end to end: a stock, a body with a bolt, a barrel, and what has come off them below. */
function rifles(v: Vox, z: number): void {
  for (const [k, x] of [3, 6, 13].entries()) {
    const red = (y: number) => RUSTED[Math.floor(hash2(k * 7 + x, y >> 1, 131) * 3)]!;
    v.box(x, 2, z, 2, 6, 2, shade(0x5a3a28, k * 0.06));
    for (let y = 8; y < 21 - k; y++) v.box(x, y, z, y < 12 ? 2 : 1, 1, y < 12 ? 2 : 1, red(y));
    v.set(x + 1, 9, z + 2, red(9)).set(x, 2, z + 3, RUSTED[1]).set(x + 1, 2, z + 2, RUSTED[2]);
  }
  v.box(3, 15, z - 1, 13, 1, 1, 0x6b5a44).box(3, 2, z - 1, 5, 1, 1, RUSTED[1]);
}
/**
 * A gun safe: steel as high as the rock behind it, a handle with four spokes on its door, and a rifle stencilled above that. Its door is a model of its own (`safeDoorGeometry`). Shut it is solid, also where the picture is cut
 * open, so that nobody sees what is in it before its time.
 */
export const safeGeometry = (open: boolean, lit: boolean): BufferGeometry => once(`safe ${open} ${lit}`, () => {
  const v = new Vox(18, 27, 12);
  v.box(2, 1, 0, 15, 25, 11, ENAMEL).box(2, 25, 0, 15, 1, 11, shade(ENAMEL, 0.16)).box(3, 0, 1, 13, 1, 9, DARK);
  if (open) {
    v.box(3, 2, 2, 13, 22, 9, -1).box(3, 2, 1, 13, 22, 1, HOLLOW).box(3, 1, 2, 13, 1, 9, 0x6b5a44);
    // A lamp inside the top, which comes on with the lock.
    v.box(5, 23, 4, 9, 1, 2, WHITE, true);
    rifles(v, 4);
    // The cloth that it was wrapped in, behind it and under it. It stands in the middle at the front, where the walls of the safe hide it from neither side.
    v.box(8, 2, 7, 4, 5, 1, 0xd9c48a).box(8, 2, 8, 4, 1, 2, 0xd9c48a);
  }
  // The lock, with a light, and where the cable goes in.
  v.box(0, 13, 6, 2, 6, 5, DARK).box(0, 16, 11, 2, 2, 1, open ? SCREEN : lit ? 0xffd37a : 0x55302a, open || lit).box(0, 0, 8, 2, 13, 2, YELLOW);
  return build(v, { size: FINE, origin: [9.5, 0, 8] });
});
/** Where the clean thing stands in it, upright, with its flat side to the front. */
export const SAFE_PLACE = { x: 0.5 * FINE, y: 0.78, z: 0.08 };
/** Where the door turns, from the middle of the safe's foot. */
export const SAFE_HINGE = { x: 7.5 * FINE, y: FINE, z: 5 * FINE };
/** The door, shut, from its hinge. On the back of it is the list of what belongs in there. */
export const safeDoorGeometry = (): BufferGeometry => once('safe door', () => {
  const v = new Vox(15, 25, 5);
  v.box(0, 0, 1, 15, 24, 2, ENAMEL).box(1, 1, 3, 13, 22, 1, shade(ENAMEL, 0.1));
  // A rifle, as such a thing has one on it: barrel, body, stock.
  v.box(6, 18, 3, 7, 1, 1, WHITE).box(4, 17, 3, 4, 2, 1, WHITE).box(2, 16, 3, 3, 2, 1, WHITE).box(6, 16, 3, 1, 1, 1, WHITE);
  // A plate with a handle of four spokes on it, and two hinges.
  const bright = 0xd8dcd6;
  v.box(5, 7, 3, 5, 5, 1, DARK).box(7, 6, 4, 1, 7, 1, bright).box(4, 9, 4, 7, 1, 1, bright).box(6, 8, 4, 3, 3, 1, bright);
  v.box(14, 3, 3, 1, 3, 1, DARK).box(14, 18, 3, 1, 3, 1, DARK);
  v.box(4, 9, 0, 7, 9, 1, 0xe9e4cf);
  for (const [y, w] of [[16, 4], [14, 5], [12, 3], [10, 4]] as const) v.box(5, y, 0, w, 1, 1, INK);
  return build(v, { size: FINE, upright: false, origin: [15, 0, 3] });
});

/** The button inside the cell, on a post beside the rock. Without power there is nothing to it. */
export const buttonGeometry = (lit: boolean): BufferGeometry => once(`button ${lit}`, () => {
  const v = new Vox(5, 11, 5);
  v.box(1, 0, 1, 3, 8, 3, STEEL).box(0, 8, 0, 5, 1, 5, 0x5e6a68).box(1, 9, 1, 3, 1, 3, lit ? WHITE : 0x4a5452, lit);
  if (lit) v.box(2, 10, 2, 1, 1, 1, WHITE, true);
  return build(v);
});

/** What one sees of the box near the mouth of the Rootcellar: shut as the other one is, open with a burnt breaker, and with a new one in its place, and then with power. */
export type Fuse = 'shut' | 'burnt' | 'spare' | 'on';
/** It is made like the box of the Tidewell, with the same lever. Its front has come off its latch with a bang and hangs open to one side, and on the inside of that somebody has drawn something. */
export const fuseBoxGeometry = (state: Fuse): BufferGeometry => state === 'shut' ? boxGeometry(0) : once(`fuse box ${state}`, () => {
  const v = new Vox(19, 11, 13);
  const [x, z] = [7, 2];
  v.box(x + 1, 0, z + 1, 9, 9, 7, 0x707c7c).box(x + 1, 0, z + 1, 9, 1, 7, DARK).box(x + 1, 9, z + 1, 9, 1, 7, shade(0x707c7c, 0.18));
  dial(v, x + 3, 9, z + 2, state === 'on' ? 1 : 0);
  v.box(x + 2, 1, z + 5, 7, 7, 3, -1).box(x + 2, 1, z + 4, 7, 7, 1, 0x1d2322);
  // Three places for breakers. The outer two are empty holders, and the one in the middle is what it is about.
  for (const k of [2, 7]) v.box(x + k + 1, 3, z + 5, 1, 3, 1, 0x56615f);
  if (state === 'burnt') {
    v.box(x + 4, 2, z + 5, 3, 5, 1, 0x0f0e0d).set(x + 5, 3, z + 5, 0x6b3a22).set(x + 4, 5, z + 5, 0x3a332e);
    // Soot on the edge above it.
    v.box(x + 3, 9, z + 7, 5, 1, 1, 0x2a2624).box(x + 4, 8, z + 7, 3, 1, 1, 0x1d1a18);
  } else v.box(x + 4, 2, z + 5, 3, 5, 2, 0xe9e4cf).box(x + 5, state === 'on' ? 5 : 3, z + 7, 1, 1, 1, 0xc9452f).box(x + 4, 6, z + 6, 3, 1, 1, state === 'on' ? SCREEN : 0x4c5a56, state === 'on');
  // The lid stands open on its hinges, turned toward whoever stands before it. Pale inside, with lines on it.
  v.box(x - 6, 1, z + 7, 7, 8, 1, 0xd9d3bd).box(x - 6, 1, z + 7, 7, 1, 1, 0x7f8c8b).box(x - 6, 8, z + 7, 7, 1, 1, 0x7f8c8b);
  for (const [lx, ly] of [[-5, 2], [-5, 3], [-4, 4], [-4, 5], [-3, 6], [-2, 6], [-1, 5], [-1, 4], [0, 3], [0, 2], [-3, 4], [-2, 4]] as const) v.set(x + lx, ly, z + 7, INK);
  v.box(x + 10, 4, z + 3, 1, 3, 3, DARK).box(x, 0, z + 4, 1, 2, 1, YELLOW);
  return build(v, { origin: [x + 6, 0, z + 4.5] });
});

/** The bell at the near end of the long table: a gong of brass on a post, with two knobs for a wide and a narrow ring and a tag with the cable in it. */
export const bellGeometry = (lit: boolean): BufferGeometry => once(`bell ${lit}`, () => {
  const v = new Vox(11, 18, 11);
  const brass = 0xc79a3c;
  v.box(1, 0, 1, 9, 7, 9, shade(WOOD, -0.18)).box(0, 7, 0, 11, 1, 11, WOOD).box(1, 0, 1, 9, 1, 9, shade(WOOD, -0.35));
  // Dust lies on it for as long as nobody has rung it.
  v.box(2, 8, 2, 7, 1, 5, 0x707c7c).box(5, 9, 3, 1, 7, 1, STEEL);
  v.box(3, 12, 4, 5, 5, 1, brass).box(4, 11, 4, 3, 7, 1, brass).box(4, 13, 5, 3, 3, 1, shade(brass, 0.22)).box(5, 14, 6, 1, 1, 1, shade(brass, -0.3));
  v.box(2, 8, 8, 4, 1, 2, lit ? WHITE : 0x8a938d, lit).box(8, 8, 8, 1, 1, 2, lit ? WHITE : 0x8a938d, lit);
  v.box(8, 9, 3, 1, 1, 1, lit ? SCREEN : 0x55302a, lit).box(0, 6, 5, 1, 2, 1, YELLOW);
  return build(v, { origin: [5.5, 0, 5.5] });
});

const WOOD = 0x7d5c3d;
const INK = 0x2e3a52;
/** How high the top of the long table is, in metres. */
export const TABLE_HIGH = 0.72;
/** A table of so many metres, laid on both sides and at its far end. Everything on it has dust on it, until somebody sits there. */
export const tableGeometry = (long: number): BufferGeometry => once(`long table ${long}`, () => {
  const v = new Vox(long * 10, 11, 10);
  for (let x = 0; x < v.w; x++) v.box(x, 6, 0, 1, 1, 10, shade(WOOD, (hash2(Math.floor(x / 9), 7, 211) - 0.5) * 0.22 + (x % 10 === 0 ? -0.2 : 0)));
  for (let x = 1; x < v.w; x += 19) v.box(x, 0, 1, 1, 6, 1, shade(WOOD, -0.3)).box(x, 0, 8, 1, 6, 1, shade(WOOD, -0.3)).box(x, 2, 2, 1, 1, 6, shade(WOOD, -0.3));
  for (let k = 0; k < long; k++) for (const z of [0, 7]) {
    const x = k * 10 + 3;
    // A plate with a spoon beside it, and a mug behind.
    v.box(x, 7, z, 4, 1, 3, 0xd2cdbd).box(x + 1, 7, z + 1, 2, 1, 1, 0xa9a493).box(x + 5, 7, z, 1, 1, 3, 0x8d9790);
    v.box(x + 4, 7, z ? 5 : 4, 1, 2, 1, [0x4f7485, 0xb9573a, 0xd9d6c8][(k + z) % 3]!);
  }
  // At the head of it.
  v.box(v.w - 4, 7, 3, 3, 1, 4, 0xe4dfcf).box(v.w - 3, 7, 4, 1, 1, 2, 0xb9b4a2);
  for (const k of [1, 4]) v.box(k * 10 + 1, 7, 4, 1, 3, 1, 0x8d9790).box(k * 10, 7, 3, 3, 1, 3, 0x6d746f);
  return build(v);
});
/** Somebody has hung lamps over the table on two poles. They are all on one line, and come on at once. */
export const garlandGeometry = (long: number, lit: boolean): BufferGeometry => once(`lamps over a table ${long} ${lit}`, () => {
  const n = long * 10 + 4;
  const v = new Vox(n, 24, 3);
  for (const x of [0, n - 1]) v.box(x, 0, 1, 1, 24, 1, shade(WOOD, -0.25));
  const sag = (x: number) => 22 - Math.round(Math.sin(((x % (n / 2)) / (n / 2)) * Math.PI) * 3);
  for (let x = 1; x < n - 1; x++) v.set(x, sag(x), 1, DARK);
  for (let x = 6; x < n - 4; x += 9) v.box(x, sag(x) - 1, 1, 1, 1, 1, STEEL).box(x - 1, sag(x) - 3, 0, 3, 2, 3, lit ? WHITE : 0x6f7b76, lit);
  return build(v, { shadow: false });
});
/** What one sits on at the table, and the chair of whoever sits at its head. */
export const stoolGeometry = (): BufferGeometry => once('stool', () => {
  const v = new Vox(4, 4, 4);
  v.box(0, 3, 0, 4, 1, 4, 0x946d48);
  for (const [x, z] of [[0, 0], [3, 0], [0, 3], [3, 3]] as const) v.box(x, 0, z, 1, 3, 1, 0x5f4630);
  return build(v);
});
/** The one chair that is free. It has a back and a blanket over it, so that it is no stool like the others. */
export const chairGeometry = (): BufferGeometry => once('free chair', () => {
  const v = new Vox(5, 10, 5);
  v.box(0, 3, 0, 5, 1, 5, 0xa98050).box(0, 4, 4, 5, 5, 1, 0x946d48).box(1, 5, 4, 3, 3, 1, 0xa98050);
  for (const [x, z] of [[0, 0], [4, 0], [0, 4], [4, 4]] as const) v.box(x, 0, z, 1, 3, 1, 0x5f4630);
  v.box(0, 7, 4, 5, 2, 1, 0xd8693f).box(0, 4, 1, 5, 1, 3, 0x4f7485);
  return build(v);
});
/** What he passes. */
export const saltGeometry = (): BufferGeometry => once('salt', () => {
  const v = new Vox(3, 5, 3);
  v.box(0, 0, 0, 3, 3, 3, 0xe9f2f4).box(0, 1, 0, 3, 1, 3, 0x3f78ad).box(0, 3, 0, 3, 1, 3, 0xaeb9ba).box(1, 4, 1, 1, 1, 1, 0xaeb9ba);
  return build(v, { size: 0.07 });
});

/** A crank with a square hole, hung up by its bend: of bright steel with a red grip, which no hook has. Its blocks are smaller than those of the coats beside it. */
export const handleGeometry = (): BufferGeometry => once('winch handle', () => {
  const v = new Vox(8, 12, 4);
  v.box(1, 9, 1, 3, 3, 2, 0xd5dcda).box(2, 10, 1, 1, 1, 2, DARK).box(2, 2, 1, 1, 7, 1, 0xd5dcda).box(3, 2, 1, 1, 1, 1, 0xd5dcda).box(3, 1, 1, 4, 2, 2, 0xc9452f).box(6, 1, 1, 1, 2, 2, WHITE);
  return build(v, { size: 0.065, upright: false, origin: [2.5, 0, 2] });
});

/** A desk with a small terminal that asks for no name, and sheets of paper in rows. */
export const deskGeometry = (): BufferGeometry => once('stores desk', () => {
  const v = new Vox(15, 15, 9);
  v.box(0, 6, 0, 15, 1, 9, WOOD).box(0, 0, 1, 4, 6, 7, shade(WOOD, -0.18)).box(11, 0, 1, 1, 6, 1, shade(WOOD, -0.3)).box(14, 0, 1, 1, 6, 1, shade(WOOD, -0.3)).box(14, 0, 7, 1, 6, 1, shade(WOOD, -0.3)).box(11, 0, 7, 1, 6, 1, shade(WOOD, -0.3));
  v.box(1, 2, 8, 2, 1, 1, STEEL).box(1, 4, 8, 2, 1, 1, STEEL);
  v.box(5, 7, 1, 7, 7, 5, 0xa9a68f).box(6, 8, 5, 5, 5, 1, 0x15402b, true);
  for (const [y, w] of [[12, 3], [10, 4], [9, 2]] as const) v.box(6, y, 5, w, 1, 1, SCREEN, true);
  v.box(5, 7, 6, 6, 1, 2, 0x3c4644).box(1, 7, 2, 3, 1, 4, 0xe9dcc0).box(1, 7, 3, 3, 1, 1, 0xa39b86);
  // A sack of sugar with a string round it. He has nothing else to hide.
  v.box(12, 7, 2, 3, 3, 3, 0xe4dcc4).box(12, 9, 2, 3, 1, 3, 0x9a7446);
  return build(v, { origin: [7.5, 0, 4.5] });
});

/** Metres from one panel to the next, how far one leans back for each metre of height, and how high its foot is. The blocks of a panel are half as large, for what is on its glass. */
const PANEL = { from: 0.55, lean: -0.55, foot: 0.12, w: 10, h: 19 };
const panel = (clean: boolean, n: number): BufferGeometry => once(`panel ${clean} ${n}`, () => {
  const { w, h } = PANEL;
  const v = new Vox(w, h, 2);
  v.box(0, 0, 0, w, h, 1, 0x59635f);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const rim = x === 0 || x === w - 1 || y === 0 || y === h - 1;
    // Salt, and what gulls leave, in runs from the top. Underneath one can only guess what it is.
    const crust = hash2((x >> 1) + n * 9, y >> 2, 205) * 0.7 + hash2(x, y >> 1, 207) * 0.3;
    if (clean) v.set(x, y, 1, rim ? 0xd5dcda : y % 6 === 0 || x === 5 ? 0x7ba3cf : 0x1f3f78);
    else v.set(x, y, 1, rim ? (crust < 0.6 ? 0xa9a695 : 0xc9cdc4) : crust < 0.36 ? 0xe6e2d1 : crust < 0.62 ? 0xbab39e : crust < 0.78 ? 0x958e7a : 0x34466b);
  }
  // A streak of light, as on glass.
  if (clean) for (let k = 0; k < 5; k++) v.box(2 + k, 11 + k, 1, 1, 2, 1, 0xc6e6ff);
  return build(v, { size: SMALL / 2, origin: [w / 2, 0, 1] });
});
const meter = (needle: Needle): BufferGeometry => once(`meter ${needle}`, () => {
  const v = new Vox(5, 6, 5);
  v.box(0, 0, 0, 5, 5, 5, 0x707c7c);
  dial(v, 0, 5, 0, needle);
  return build(v);
});
/** What the racks are put together from, each on its own, because one takes as long as any other model. */
export const rackModels: readonly (() => void)[] = [
  ...[false, true].flatMap((clean) => [0, 1, 2].map((n) => () => void panel(clean, n))),
  ...([0, 1, 2] as const).map((n) => () => void meter(n)),
];
/** Panels for the sun in one rack, leaning back. `clean` has one for each, `needle` is that of the meter beside them, if there is one. The middle of the model is that of the panels. */
export function panelsGeometry(clean: readonly boolean[], needle: Needle | null): BufferGeometry {
  return once(`panels ${clean.map(Number).join('')} ${needle}`, () => {
    const at = { y: PANEL.foot, z: 0.2, quarters: 0, casts: true };
    const parts: Part[] = clean.map((is, n) => ({ geometry: panel(is, n), x: (n - (clean.length - 1) / 2) * PANEL.from, lean: [0, PANEL.lean] as const, ...at }));
    if (needle !== null) {
      parts.push({ geometry: meter(needle), x: (clean.length / 2) * PANEL.from + 0.28, ...at, y: 0, z: 0 });
    }
    return mergeUpright(parts);
  });
}

/** The low rock in the shallows that the panels stand on, two tiles wide, and how high its top is above the bottom of the sea there, in metres. */
export const SHORE_ROCK = { high: 1 };
export const shoreRock = (): BufferGeometry => once('shore rock', () => {
  const [w, h, d] = [9, 4, 5];
  const v = new Vox(w, h, d);
  for (let z = 0; z < d; z++) for (let x = 0; x < w; x++) {
    const rim = x === 0 || x === w - 1 || z === 0 || z === d - 1;
    const corner = (x === 0 || x === w - 1) && (z === 0 || z === d - 1);
    const top = corner ? 2 : rim ? 3 + Math.round(hash2(x, z, 235)) : h;
    for (let y = 0; y < top; y++) {
      const spot = hash2(x >> 1, (z >> 1) + y * 7, 236);
      // Weed up to where the tide comes, then bare stone, and white on top where the gulls sit.
      v.set(x, y, z, y < 2 ? (spot < 0.5 ? 0x4d5340 : 0x5d5f52) : y === top - 1 && spot < 0.3 ? 0xd6d2c4 : spot < 0.65 ? 0x8b887b : 0x7c7a70);
    }
  }
  return build(v, { size: SHORE_ROCK.high / h, origin: [w / 2, 0, d / 2] });
});

/** Metres: how wide and high the cable is, its stripe, and how long a piece of it is at most, so that it follows the ground. */
const CABLE = { wide: 0.17, high: 0.09, stripe: 0.05, piece: 0.4 };
/** The line on the floor through these points. `floor` is the height of the ground. */
export function cableGeometry(points: readonly { x: number; y: number }[], floor: (x: number, y: number) => number): BufferGeometry {
  const m = emptyMesh();
  const at: { x: number; y: number }[] = [];
  points.forEach((p, i) => {
    const q = points[i + 1];
    if (!q) return void at.push(p);
    const n = Math.ceil(Math.hypot(q.x - p.x, q.y - p.y) / CABLE.piece);
    // It was thrown down there, not laid with a ruler.
    for (let k = 0; k < n; k++) {
      const sway = k ? Math.sin((k / n) * Math.PI) * (hash2(i, k, 206) - 0.5) * 0.12 : 0;
      at.push({ x: p.x + ((q.x - p.x) * k) / n + sway, y: p.y + ((q.y - p.y) * k) / n - sway });
    }
  });
  at.forEach((p, i) => {
    const q = at[i + 1];
    if (!q) return;
    const d = Math.hypot(q.x - p.x, q.y - p.y);
    const [ux, uy] = [(q.x - p.x) / d, (q.y - p.y) / d];
    // Joined a little beyond their ends, or a gap would show on the outside of every bend.
    const a = { x: p.x - ux * 0.05, y: p.y - uy * 0.05 };
    const b = { x: q.x + ux * 0.05, y: q.y + uy * 0.05 };
    const [ha, hb] = [floor(p.x, p.y), floor(q.x, q.y)];
    const side = (o: { x: number; y: number }, by: number, y: number): [number, number, number] => [o.x - uy * by, y, o.y + ux * by];
    const { wide, high, stripe } = CABLE;
    const face = (corners: [number, number, number][], normal: [number, number, number], color: number) => flat(m, corners, normal, color);
    const top = Math.max(ha, hb);
    const [ya, yb] = Math.abs(ha - hb) > 0.01 ? [top + high, top + high] : [ha + high, hb + high];
    face([side(a, wide / 2, ya), side(b, wide / 2, yb), side(b, -wide / 2, yb), side(a, -wide / 2, ya)], [0, 1, 0], YELLOW);
    face([side(a, stripe / 2, ya + 0.006), side(b, stripe / 2, yb + 0.006), side(b, -stripe / 2, yb + 0.006), side(a, -stripe / 2, ya + 0.006)], [0, 1, 0], STRIPE);
    const low = Math.min(ha, hb);
    face([side(a, wide / 2, low), side(b, wide / 2, low), side(b, wide / 2, yb), side(a, wide / 2, ya)], [-uy, 0, ux], shade(YELLOW, -0.3));
    face([side(b, -wide / 2, low), side(a, -wide / 2, low), side(a, -wide / 2, ya), side(b, -wide / 2, yb)], [uy, 0, -ux], shade(YELLOW, -0.3));
  });
  return toGeometry(m);
}

function flat(m: MeshData, corners: [number, number, number][], normal: [number, number, number], color: number): void {
  const base = m.pos.length / 3;
  const c = toLinear(color);
  for (const p of corners) {
    m.pos.push(...p);
    m.nor.push(...normal);
    m.col.push(...c);
    m.glow.push(0);
    m.bone.push(0);
  }
  m.idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
}

/** What belongs to the winch at the survey tower. Its blocks are half as large as those of the tower. */
const drum = (handle: boolean, turn: number): BufferGeometry => once(`winch ${handle} ${turn}`, () => {
  const v = new Vox(12, 14, 9);
  // A frame against the leg, with the drum across it and the wire that goes up from it.
  v.box(0, 0, 0, 1, 9, 5, 0x707c7c).box(7, 0, 0, 1, 9, 5, 0x707c7c).box(0, 0, 0, 8, 1, 5, DARK);
  v.box(1, 5, 1, 6, 3, 3, 0xb9c2bf).box(1, 5, 1, 1, 4, 4, 0x8d9790).box(6, 5, 1, 1, 4, 4, 0x8d9790);
  // The pin is square, pale and alone, or the crank is on it.
  v.box(8, 6, 2, handle ? 1 : 2, 2, 2, 0xe6ece9);
  if (handle) {
    const [dy, dz] = ([[3, 0], [0, 3], [-3, 0], [0, -2]] as const)[turn % 4]!;
    for (let k = 1; k <= 3; k++) v.box(9, 6 + Math.round((dy * k) / 3), 2 + Math.round((dz * k) / 3), 1, 2, 1, 0xd5dcda);
    v.box(9, 6 + dy, 2 + dz, 3, 2, 2, 0xc9452f);
  }
  return build(v, { origin: [4, 0, 0] });
});
/** The box that hangs from it, painted like all that the expedition brought, with the lightning on its front. */
const tinBox = (open: boolean): BufferGeometry => once(`tin box ${open}`, () => {
  const v = new Vox(9, 9, 7);
  v.box(0, 0, 0, 9, 5, 6, 0xc2c8bd).box(0, 0, 0, 9, 1, 6, 0x8d9790).box(1, 1, 1, 7, 4, 4, -1);
  if (open) v.box(0, 5, 0, 9, 4, 1, 0xd8693f).box(2, 1, 2, 1, 3, 2, 0xe9e4cf).box(6, 1, 2, 1, 3, 2, 0xe9e4cf);
  else v.box(0, 5, 0, 9, 1, 6, 0xd8693f).box(4, 6, 2, 1, 3, 1, STEEL);
  for (const [x, y] of [[5, 4], [4, 3], [5, 3], [4, 2], [3, 1]] as const) v.set(x, y, 5, YELLOW);
  return build(v);
});
const rope = (long: number): BufferGeometry => once(`wire ${long}`, () => build(new Vox(1, long, 1).box(0, 0, 0, 1, long, 1, 0x59635f), { size: 0.06 }));
/** The winch at a moment: in how many parts of its way the box has come down, and the quarter of a turn in which the crank is, or null if there is none on it. */
export interface Winch {
  down: number;
  turn: 0 | 1 | 2 | 3 | null;
}
export const WINCH = { steps: 16, turns: 12, up: 3.55, low: 0.3, box: { x: 0.95, z: 0.1 }, wire: { x: 0, z: 0.25 }, top: 5.05 };
const boxAt = (down: number) => WINCH.up + (WINCH.low - WINCH.up) * (down / WINCH.steps);
/** How long the wire from a height to the top is, in steps of more than half a metre, so that few have to be made. */
const wire = (from: number) => Math.round((WINCH.top - from) / 0.6) * 10;
const WIRES = new Set([wire(0.7), ...Array.from({ length: WINCH.steps + 1 }, (_, down) => wire(boxAt(down) + 0.85))]);
export const winchModels: readonly (() => void)[] = [
  () => void drum(false, 0), ...[0, 1, 2, 3].map((n) => () => void drum(true, n)), ...[false, true].map((open) => () => void tinBox(open)), ...[...WIRES].map((long) => () => void rope(long)),
];
/** All of it from where the winch stands, as parts of the tower. */
export function winchParts({ down, turn }: Winch, { x, z }: { x: number; z: number }): Part[] {
  const at = { quarters: 0, y: 0 };
  const y = boxAt(down);
  const open = down === WINCH.steps;
  return [
    { geometry: drum(turn !== null, turn ?? 0), ...at, x, z: z + WINCH.wire.z, casts: true },
    { geometry: rope(wire(0.7)), ...at, x, y: 0.7, z: z + WINCH.wire.z + 0.25 },
    { geometry: tinBox(open), ...at, x: x + WINCH.box.x, y, z: z + WINCH.box.z, casts: true },
    { geometry: rope(wire(y + 0.85)), ...at, x: x + WINCH.box.x, y: y + 0.85, z: z + WINCH.box.z },
  ];
}
/** The winch alone, to put a line around it. */
export const winchGeometry = (): BufferGeometry => drum(false, 0);

/** What is in more than one cave, once, so that the queue does not come to it again. */
const SHARED: readonly (() => void)[] = [() => void watchLamp('dark'), () => void watchLamp('lit'), () => void boxGeometry(0), () => void leverGeometry()];
/** Everything that stands under the ground, by the cave that it is in, for a queue that makes it ahead of time, one at a time. */
export const puzzleModels: Partial<Record<CaveId, readonly (() => void)[]>> = {
  tidewell: [
    ...SHARED, () => void watchLamp('broken'), () => void boxGeometry(1), () => void boxGeometry(2), () => void safeGeometry(false, false), () => void safeGeometry(false, true), () => void safeGeometry(true, true), () => void safeDoorGeometry(),
    ...[false, true].flatMap((on) => [() => void screenGeometry(on), () => void buttonGeometry(on)]),
  ],
  rootcellar: [
    ...SHARED, ...(['burnt', 'spare', 'on'] as const).map((s) => () => void fuseBoxGeometry(s)),
    () => void tableGeometry(TABLE_LONG), () => void stoolGeometry(), () => void chairGeometry(), () => void saltGeometry(), () => void handleGeometry(), () => void deskGeometry(),
    ...[false, true].flatMap((on) => [() => void bellGeometry(on), () => void garlandGeometry(TABLE_LONG, on)]),
  ],
  sump: [() => void watchLamp('dark'), () => void watchLamp('lit'), () => void screenGeometry(false), () => void screenGeometry(true), ...sumpModels],
};
/** How many metres the one table there is has. */
export const TABLE_LONG = Math.max(...CAVES.rootcellar.rows.map((r) => r.split(CAVE_TABLE).length - 1));
export const allPuzzleModels: readonly (() => void)[] = [...new Set(Object.values(puzzleModels).flat())];
