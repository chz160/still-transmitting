import { Matrix4, Vector3, type BufferGeometry, type Material } from 'three';
import { hash2 } from '../../sim/world/noise.ts';
import { applyPose, restPose } from '../anim.ts';
import { emptyMesh, meshShadow, meshVox, shade, toGeometry, Vox } from '../voxel.ts';
import { once } from './once.ts';
import { Figure, personGeometry, type Outfit } from './people.ts';

/** What belongs to the machine in the Sump: the board with its levers, the desk of the pumps, the wheel of the sluice, the case for the masks, and whoever is on shift. Bought, painted and brought here, as all of the expedition's. */

/** Metres to a block. */
const FINE = 1 / 16;
const PANEL = 0x62716c;
const FRAME = 0x7c8a83;
const DARK = 0x232b29;
const STEEL = 0xa4afab;
const YELLOW = 0xe2b230;
const LABEL = 0xd9d3bd;
const RED = 0xc9452f;
const COPPER = 0xc4773a;
const AMBER = 0xffc257;
const SCREEN = 0x8dffb4;

function make(v: Vox, { size = FINE, origin, upright = true, shadow = true }: { size?: number; origin?: [number, number, number]; upright?: boolean; shadow?: boolean } = {}): BufferGeometry {
  const o = { size, origin: origin ?? ([v.w / 2, 0, v.d / 2] as [number, number, number]), upright };
  const m = meshVox(emptyMesh(), v, o);
  return toGeometry(shadow ? meshShadow(m, v, o) : m);
}

/** What each lever takes, for the bars over them, in their order from the left. They are as long as on the page. */
const TAKES = [1, 2, 3, 3, 5] as const;
/** Where the levers turn: metres from the middle of the board's foot, from one to the next, how high and how far before it. */
export const LEVERS_AT = { x: -6 * FINE, apart: 3 * FINE, y: 10.5 * FINE, z: -2.5 * FINE };
/** The board on the wall of the workshop, without its levers. `load` is how many of its nine lamps burn. */
export const boardGeometry = (load: number, wire: boolean): BufferGeometry => once(`sump board ${load} ${wire}`, () => {
  const v = new Vox(16, 30, 8);
  v.box(0, 3, 0, 16, 26, 3, PANEL).box(0, 28, 0, 16, 1, 4, FRAME).box(0, 3, 0, 16, 1, 4, FRAME).box(0, 3, 0, 1, 26, 4, FRAME).box(15, 3, 0, 1, 26, 4, FRAME);
  v.box(1, 0, 0, 2, 3, 3, DARK).box(13, 0, 0, 2, 3, 3, DARK);
  TAKES.forEach((takes, i) => {
    const x = 1 + i * 3;
    v.box(x, 7, 3, 2, 8, 1, DARK);
    v.box(x, 16, 3, 2, 5, 1, shade(PANEL, -0.3)).box(x, 16, 3, 2, takes, 1, LABEL);
    for (let y = 1; y < takes; y++) v.set(x, 16 + y, 3, shade(LABEL, -0.25));
  });
  // Nine lamps in a row, and the thick line behind the ninth.
  v.box(2, 23, 2, 12, 4, 1, DARK);
  for (let k = 0; k < 9; k++) v.box(3 + k, 24, 3, 1, 2, 1, k < load ? AMBER : k % 2 ? 0x45504c : 0x525e59, k < load);
  v.box(12, 23, 3, 1, 4, 1, RED);
  // Turn after turn of it round the last lever and up to a screw.
  if (wire) v.box(12, 12, 4, 4, 1, 3, COPPER).box(12, 14, 4, 4, 1, 3, shade(COPPER, 0.15)).box(13, 15, 4, 1, 4, 1, COPPER).box(13, 19, 3, 2, 1, 2, STEEL);
  // Two cables go in at the bottom, one from each side.
  v.box(3, 0, 1, 1, 4, 2, YELLOW).box(11, 0, 1, 1, 4, 2, YELLOW);
  return make(v, { origin: [8, 0, 8] });
});
/** One of its levers, pointing up from where it turns. */
export const boardLeverGeometry = (): BufferGeometry => once('sump lever', () => {
  const v = new Vox(2, 8, 2);
  v.box(0, 0, 0, 2, 5, 1, STEEL).box(0, 4, 0, 2, 4, 2, RED).box(0, 5, 0, 2, 1, 2, LABEL);
  return make(v, { upright: false, origin: [1, 0.5, 0.5] });
});

/** The desk of the pumps. Its screen is dead until one of them has had power. What is painted on its back: water in a basin, a pipe out of it, and a hut on four legs at the end of that. */
export const pumpDeskGeometry = (lit: boolean, runs: number): BufferGeometry => once(`pump desk ${lit} ${runs}`, () => {
  const v = new Vox(18, 27, 13);
  v.box(0, 0, 1, 18, 9, 10, PANEL).box(0, 0, 1, 18, 1, 10, DARK).box(0, 9, 0, 18, 1, 12, FRAME).box(0, 10, 0, 18, 16, 2, FRAME).box(1, 11, 2, 16, 14, 1, 0xe3dcc4);
  const paint = (x: number, y: number, w: number, h: number, c: number) => v.box(x, y, 2, w, h, 1, c);
  const [line, blue] = [0x3a3f3c, 0x3f7fa6];
  paint(2, 13, 1, 5, line).box(6, 13, 2, 1, 5, 1, line);
  paint(2, 12, 5, 1, line);
  paint(3, 13, 3, 3, blue);
  // The pipe, and along it the way that the water takes.
  paint(7, 14, 7, 1, blue);
  paint(13, 14, 1, 3, blue);
  // The hut stands on its legs over the end of it.
  paint(11, 16, 1, 3, line).box(15, 16, 2, 1, 3, 1, line);
  paint(11, 19, 5, 3, 0xa65a38);
  paint(10, 22, 7, 1, line);
  paint(12, 20, 1, 1, line);
  paint(13, 17, 1, 2, blue);
  // Two dials, each with a lamp, and a little screen with its keys. All of it on a slope.
  v.box(1, 10, 3, 16, 2, 5, shade(PANEL, -0.12)).box(1, 10, 8, 16, 1, 3, shade(PANEL, -0.12));
  for (const [i, x] of [2, 6].entries()) {
    const on = i < runs;
    v.box(x, 12, 4, 3, 1, 3, 0xe9e4cf).set(x + (on ? 2 : 0), 12, 5, RED).set(x + 1, 12, 6, DARK).set(x + 1, 11, 9, on ? SCREEN : 0x45504c, on);
  }
  v.box(11, 12, 3, 6, 5, 4, 0xa9a68f).box(12, 13, 6, 4, 3, 1, lit ? 0x15402b : 0x1a2220, lit);
  if (lit) v.box(12, 15, 6, 3, 1, 1, SCREEN, true).box(12, 13, 6, 2, 1, 1, SCREEN, true);
  v.box(11, 11, 8, 6, 1, 2, 0x3c4644).box(16, 0, 11, 1, 3, 1, YELLOW);
  return make(v, { origin: [9, 0, 8] });
});

/** The wheel of the sluice: as red as it was, with a round hole. */
export const wheelGeometry = (): BufferGeometry => once('sluice wheel', () => {
  const v = new Vox(11, 11, 2);
  rim(v, 0, RED);
  return make(v, { size: 0.062, upright: false, origin: [5.5, 0, 1] });
});
/** Draws it flat to the front of a model of 11 by 11, turned by so many eighths. */
function rim(v: Vox, z: number, color: number, eighths = 0): void {
  for (let y = 0; y < 11; y++) for (let x = 0; x < 11; x++) {
    const [dx, dy] = [x - 5, y - 5];
    const r = Math.hypot(dx, dy);
    const spoke = eighths % 2 ? Math.abs(Math.abs(dx) - Math.abs(dy)) < 1 : Math.abs(dx) < 1 || Math.abs(dy) < 1;
    if (r > 5.4 || (r < 3.7 && !spoke && r > 1.9) || r < 0.9) continue;
    v.box(x, y, z, 1, 1, 2, r > 3.7 ? shade(color, (x + y) % 5 === 0 ? -0.2 : 0) : r < 1.9 ? 0x8d3326 : shade(color, 0.12));
  }
}

/** Where the lid of the case turns, from the middle of its foot, and where the mask is in it. Its front is at +z. */
export const CASE = { hinge: { y: 10 * FINE, z: -6 * FINE }, place: { x: 0, y: 3 * FINE, z: 0.03 }, opens: 1.9 };
const CASE_PAINT = 0x7b8a5c;
/** A case of steel in which masks were handed out, without its lid: a seal of black rubber all round its edge, and the cloth that is left in it. */
export const caseGeometry = (): BufferGeometry => once('mask case', () => {
  const v = new Vox(16, 11, 12);
  v.box(0, 0, 0, 16, 9, 12, CASE_PAINT).box(0, 9, 0, 16, 1, 12, DARK).box(1, 2, 1, 14, 8, 10, -1).box(1, 1, 1, 14, 1, 10, 0xcfc39d);
  v.box(0, 0, 0, 16, 1, 12, shade(CASE_PAINT, -0.3)).box(0, 4, 11, 16, 1, 1, shade(CASE_PAINT, -0.22));
  // What is stencilled on its front is what is in it, as on all that the expedition packed: a face with two round glasses and a can before its mouth.
  v.box(6, 3, 11, 4, 4, 1, LABEL).set(6, 6, 11, CASE_PAINT).set(9, 6, 11, CASE_PAINT).set(6, 5, 11, DARK).set(9, 5, 11, DARK).box(7, 3, 11, 2, 1, 1, DARK);
  for (const x of [2, 12]) v.box(x, 7, 11, 2, 2, 1, STEEL);
  return make(v);
});
/** Its lid, shut, from the hinge. Inside it are six hooks. */
export const caseLidGeometry = (): BufferGeometry => once('mask case lid', () => {
  const v = new Vox(16, 4, 12);
  v.box(0, 1, 0, 16, 2, 12, shade(CASE_PAINT, 0.1)).box(1, 3, 2, 14, 1, 8, shade(CASE_PAINT, 0.18));
  for (let k = 0; k < 6; k++) v.box(2 + k * 2 + (k > 2 ? 1 : 0), 0, 5, 1, 1, 2, 0xe6ece9);
  return make(v, { upright: false, origin: [8, 1, 0] });
});

/** What glows in the heater while its lever is up. It stands in the same place as that (`models/store.ts`). */
export const heaterBarsGeometry = (): BufferGeometry => once('heater bars', () => {
  const v = new Vox(16, 12, 10);
  for (const y of [4, 6, 8]) v.box(2, y, 7, 12, 1, 1, y === 6 ? 0xffa14a : 0xff6a30, true);
  return make(v, { origin: [8, 0, 8], shadow: false });
});

/** The wheel on top of a pump, which turns while that runs. One of its spokes is pale, or nobody would see it turn. */
export const pumpWheelGeometry = (): BufferGeometry => once('pump wheel', () => {
  const v = new Vox(11, 2, 11);
  for (let z = 0; z < 11; z++) for (let x = 0; x < 11; x++) {
    const [dx, dz] = [x - 5, z - 5];
    const r = Math.hypot(dx, dz);
    if (r > 5.4 || (r < 3.8 && r > 1.2 && dx && dz)) continue;
    v.box(x, 0, z, 1, 1, 1, r > 3.8 ? 0xb5502f : dx > 0 && !dz ? LABEL : 0x8d4630);
  }
  v.set(5, 1, 5, STEEL);
  return make(v, { size: 1 / 12 });
});

/** How high the pipe is over the bed of the basin, in metres, and how far from it the edge of the pit is. */
export const GUSH = { frames: 3, reaches: 6.5 };
/** What runs in, out of the rock: a pipe as thick as a leg, and while the sluice is open a stream out of it, which crosses the bed to the pit. Its blocks are those of the ground, and in each of its pictures others of them shine. */
export const gushGeometry = (frame: number | null): BufferGeometry => once(`gush ${frame}`, () => {
  const size = 0.125;
  const v = new Vox(9, 8, 60);
  // Its back end is in the rock. The mouth of it is a little way out.
  v.box(2, 3, 0, 5, 5, 5, 0x7a4630).box(3, 4, 0, 3, 3, 5, DARK).box(2, 3, 4, 5, 5, 1, 0x9a5434).box(3, 4, 4, 3, 3, 1, 0x141c20);
  if (frame !== null) {
    const shine = (k: number, x: number) => [0x5f9c97, 0x7fb9b4, 0xd9ece4][(k + x * 2 + GUSH.frames * 4 - frame) % GUSH.frames]!;
    v.box(3, 4, 4, 3, 2, 2, 0x7fb9b4);
    for (const [k, [y, z]] of ([[5, 5], [5, 6], [4, 7], [3, 7], [2, 8], [1, 8], [0, 8]] as const).entries()) for (let x = 3; x < 6; x++) v.box(x, y, z, 1, 1, 2, shine(k, x));
    for (let z = 8; z < 60; z++) {
      const mid = 4 + Math.round(Math.sin(z * 0.16) * 1.2);
      const wide = z < 12 ? 4 : 2 + (hash2(z >> 2, 3, 217) > 0.5 ? 1 : 0);
      for (let x = mid - (wide >> 1); x < mid - (wide >> 1) + wide; x++) v.set(x, 0, z, shine(z >> 1, x));
    }
  }
  const o = { size, origin: [4.5, 0, 4] as [number, number, number], upright: true };
  return toGeometry(meshVox(emptyMesh(), v, o));
});

/**
 * Judith Crane, surveyor, in what she wore on the day when the water came: waders up to the chest and an oilskin jacket. Ten years of it have left what shines in her hair and on her shoulders. Her eyes are shut until
 * somebody relieves her.
 */
const ON_SHIFT: Outfit = { skin: 0xbcb5a2, hair: 0x5b4c3f, hairStyle: 'long', coat: 0xb89b3e, coatTrim: 0x6f6237, over: 'bib', overColor: 0x3d5047, legs: 0x3d5047, boots: 0x2b3330, growth: 0.62 };
export const judithOutfit = (awake: boolean): Outfit => ({ ...ON_SHIFT, awake });
export const judithGeometry = (awake: boolean): BufferGeometry => once(`judith ${awake}`, () => personGeometry(judithOutfit(awake)));
/** Her, as she sits in the sun, as a thing among the other things of a camp: no bones, and nothing to work out. The origin is under her, on what she sits on. */
export const judithSitsGeometry = (): BufferGeometry => once('judith sits', () => {
  const figure = new Figure(judithGeometry(true), null as unknown as Material, judithOutfit(true));
  applyPose(figure, { ...restPose(), sits: 1, look: 0.25 });
  const out = still(figure);
  figure.dispose();
  return out;
});

const at = new Vector3();
const turn = new Matrix4();
/** A figure as it stands now, put into a geometry without bones. */
function still(figure: Figure): BufferGeometry {
  const { mesh, bones } = figure;
  mesh.updateMatrixWorld(true);
  const g = mesh.geometry.clone();
  const bone = g.getAttribute('skinIndex').array;
  const pos = g.getAttribute('position');
  const nor = g.getAttribute('normal');
  for (let i = 0; i < pos.count; i++) {
    turn.copy(bones[bone[i * 4]!]!.matrixWorld);
    at.fromBufferAttribute(pos, i).applyMatrix4(turn);
    pos.setXYZ(i, at.x, at.y, at.z);
    at.fromBufferAttribute(nor, i).transformDirection(turn);
    nor.setXYZ(i, at.x, at.y, at.z);
  }
  g.deleteAttribute('skinIndex');
  g.deleteAttribute('skinWeight');
  g.userData.ranges = mesh.geometry.userData.ranges as unknown;
  return g;
}

/** What belongs to the gauge house: a pipe along the foot of its blank wall and into the ground, a shaft out of that wall, and the wheel on it once somebody has brought it. */
export interface Sluice {
  fitted: boolean;
  /** The eighth of a turn that it is in. */
  turn: number;
}
/** How far the wall is from where the station is, and how high the shaft comes out of it, in metres. */
export const SHAFT = { out: 0.5, y: 0.85, turns: 5 };
export const shaftGeometry = ({ fitted, turn: eighth }: Sluice): BufferGeometry => once(`sluice ${fitted} ${eighth % 2}`, () => {
  // Along z, which is along the wall. The wall is at x = 0, and north is at z = 0.
  const v = new Vox(11, 22, 40);
  const iron = 0x5d6a6c;
  // Out of the wall, a bend, down to the ground, and along it until it goes in.
  v.box(0, 2, 24, 4, 4, 4, iron).box(1, 2, 4, 3, 3, 23, iron).box(1, 0, 0, 3, 5, 5, iron).box(0, 0, 0, 6, 1, 6, 0x6b5a44);
  for (const z of [9, 15, 25]) v.box(0, 1, z, 5, 5, 1, shade(iron, 0.22)).box(1, 0, z, 3, 1, 1, DARK);
  v.paint((x, y, z, c) => (c === iron && hash2(x, (y >> 1) + (z >> 2) * 5, 219) < 0.24 ? 0x8a4b32 : c));
  // The block on the pipe that the shaft goes into, and the shaft, round and pale.
  v.box(0, 5, 17, 4, 12, 6, shade(iron, -0.12)).box(0, 15, 17, 4, 2, 6, shade(iron, 0.15)).box(4, 10, 18, 1, 5, 4, shade(iron, 0.22)).box(4, 11, 19, 5, 3, 2, 0xd5dcda);
  if (fitted) {
    const flat = new Vox(11, 11, 2);
    rim(flat, 0, RED, eighth);
    for (let y = 0; y < 11; y++) for (let x = 0; x < 11; x++) {
      const c = flat.get(x, y, 0);
      if (c >= 0) v.box(7, y + 7, x + 14, 2, 1, 1, c);
    }
  }
  return make(v, { origin: [0, 0, 20] });
});

/** All of it, for the queue that makes it ahead of time, one at a time. */
export const sumpModels: readonly (() => void)[] = [
  ...[0, 1, 3, 5, 6, 8].flatMap((load) => [() => void boardGeometry(load, false), ...(load === 5 || load === 6 || load === 8 ? [() => void boardGeometry(load, true)] : [])]),
  () => void boardLeverGeometry(), () => void pumpDeskGeometry(false, 0), ...[0, 1, 2].map((n) => () => void pumpDeskGeometry(true, n)), () => void wheelGeometry(), () => void caseGeometry(), () => void caseLidGeometry(),
  () => void heaterBarsGeometry(), () => void pumpWheelGeometry(), () => void gushGeometry(null), ...Array.from({ length: GUSH.frames }, (_, n) => () => void gushGeometry(n)), () => void judithGeometry(false), () => void judithGeometry(true),
];
