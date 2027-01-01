import type { BufferGeometry } from 'three';
import { hash2 } from '../../sim/world/noise.ts';
import { emptyMesh, meshShadow, meshVox, shade, mergeUpright, toGeometry, toLinear, Vox, type MeshData, type Part } from '../voxel.ts';
import { once } from './once.ts';

/** What belongs to the puzzles of the caves: lamps, the box, the screen, the cage, the panels and the cable between them. All of it was bought and brought here, so it is straight and painted, unlike what the Kept have made. */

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

/** A cage of wire for tools, a metre wide. Its bars are thin and far apart, because what is in there is to be seen. */
export const cageGeometry = (open: boolean): BufferGeometry => once(`cage ${open}`, () => {
  const v = new Vox(16, 15, 21);
  const wire = 0x9aa6a4;
  const post = shade(STEEL, -0.2);
  const [x0, x1, z0, z1] = [3, 13, 1, 11];
  for (const x of [x0, x1]) for (const z of [z0, z1]) v.box(x, 0, z, 1, 14, 1, post);
  for (const y of [0, 13]) {
    v.box(x0, y, z0, 11, 1, 1, post).box(x0, y, z1, 11, 1, 1, post).box(x0, y, z0, 1, 1, 11, post).box(x1, y, z0, 1, 1, 11, post);
  }
  v.box(x0 + 5, 1, z0, 1, 12, 1, wire).box(x0, 1, z0 + 5, 1, 12, 1, wire).box(x1, 1, z0 + 5, 1, 12, 1, wire);
  v.box(x0, 7, z0, 11, 1, 1, wire).box(x0, 7, z0, 1, 1, 11, wire).box(x1, 7, z0, 1, 1, 11, wire);
  if (open) {
    // The door has swung out to one side.
    v.box(x0, 1, z1 + 1, 1, 12, 1, post).box(x0, 1, z1 + 9, 1, 12, 1, post);
    for (const y of [1, 7, 12]) v.box(x0, y, z1 + 1, 1, 1, 9, wire);
    v.box(x0, 1, z1 + 5, 1, 12, 1, wire);
  } else {
    v.box(x0 + 5, 1, z1, 1, 12, 1, wire).box(x0, 7, z1, 11, 1, 1, wire);
  }
  // The lock, with a light that is on when it is open. The cable goes in there.
  v.box(x0 - 2, 5, z1 - 1, 2, 4, 3, DARK).box(x0 - 2, 7, z1 + 2, 1, 1, 1, open ? SCREEN : 0x55302a, open);
  if (open) v.box(x0 - 2, 6, z1 + 2, 1, 1, 1, SCREEN, true);
  return build(v, { origin: [8.5, 0, 6.5] });
});

/** The button inside the cell, on a post beside the rock. Without power there is nothing to it. */
export const buttonGeometry = (lit: boolean): BufferGeometry => once(`button ${lit}`, () => {
  const v = new Vox(5, 11, 5);
  v.box(1, 0, 1, 3, 8, 3, STEEL).box(0, 8, 0, 5, 1, 5, 0x5e6a68).box(1, 9, 1, 3, 1, 3, lit ? WHITE : 0x4a5452, lit);
  if (lit) v.box(2, 10, 2, 1, 1, 1, WHITE, true);
  return build(v);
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

/** Everything that stands under the ground, for a queue that makes it ahead of time, one at a time. */
export const allPuzzleModels: readonly (() => void)[] = [
  ...(['dark', 'lit', 'broken'] as const).map((s) => () => void watchLamp(s)),
  ...([0, 1, 2] as const).map((n) => () => void boxGeometry(n)),
  () => void leverGeometry(),
  ...[false, true].flatMap((on) => [() => void screenGeometry(on), () => void cageGeometry(on), () => void buttonGeometry(on)]),
];
