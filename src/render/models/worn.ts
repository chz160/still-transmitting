import { BufferAttribute, BufferGeometry } from 'three';
import type { ItemId } from '../../data/items.ts';
import { emptyMesh, meshVox, setRanges, shade, toGeometry, Vox, type MeshData } from '../voxel.ts';
import { lantern } from './tools.ts';
import { B } from './people.ts';

/**
 * What the player wears and carries, apart from what they look like. Everything here is fixed to the bones that every two-legged figure has, so it sits on any body whose trunk is `TRUNK`
 * blocks wide and deep. `dress` puts it into one geometry with that body: however much somebody carries, the figure is one draw call.
 *
 * The orange life vest is how one finds oneself in the picture, at night and behind trees. So nothing covers it: a coat ends below it and shows as sleeves, a skirt and a collar, and only two
 * straps, one block wide, go over it. The sleeves and pads that hide it from the side have orange cloth of their own.
 */

/** Things that show on the figure, from the innermost outwards. */
export const SHOWN = ['hideCoat', 'paddedVest', 'satchel', 'waterskin', 'lantern', 'filterMask'] as const satisfies readonly ItemId[];
export type Shown = (typeof SHOWN)[number];

const S = 1 / 12;
/** Blocks of the trunk that all of this is cut for, as in `personGeometry`. */
const TRUNK = { w: 8, d: 5 };

const HIDE = 0x8d5c34;
const FUR = 0xeadbb8;
const QUILT = 0xb3ab8f;
const PLATE = 0x93a0a6;
const LEATHER = 0x5a3b28;
const BRASS = 0xe3b45a;
const SKIN = 0xc98f55;
const WATER = 0x5fb4cf;
const RUBBER = 0x2f3835;
const GLASS = 0xb6e4ea;
const ORANGE = 0xf07a2e;

/** A block grid around the trunk. (0, 0, 0) is the left lower back corner of the trunk itself, and what is left of, below or behind that is below 0. */
class Around extends Vox {
  static readonly by = { x: 6, y: 8, z: 6 };
  constructor() {
    super(TRUNK.w + Around.by.x * 2, 11 + Around.by.y, TRUNK.d + Around.by.z * 2);
  }
  put(x: number, y: number, z: number, w: number, h: number, d: number, color: number): this {
    return this.box(x + Around.by.x, y + Around.by.y, z + Around.by.z, w, h, d, color) as this;
  }
}

function coat(v: Around, m: MeshData): void {
  const { w, d } = TRUNK;
  // Below the life vest and at its open sides, then a skirt that gets wider down to the hem.
  v.put(-1, -2, -1, w + 2, 5, d + 2, HIDE).put(-1, 3, 0, 1, 2, d, HIDE).put(w, 3, 0, 1, 2, d, HIDE);
  v.put(-2, -4, -2, w + 4, 2, d + 4, HIDE).put(-2, -4, -2, w + 4, 1, d + 4, FUR);
  v.put(w / 2 - 1, -3, d + 1, 1, 1, 1, shade(HIDE, -0.35)).put(w / 2 - 1, -2, d, 1, 5, 1, shade(HIDE, -0.35));
  // A collar around the neck, higher at the back.
  v.put(-1, 9, -1, w + 2, 1, 1, FUR).put(-1, 9, d, w + 2, 1, 1, FUR).put(-1, 9, 0, 1, 1, d, FUR).put(w, 9, 0, 1, 1, d, FUR).put(0, 10, -1, w, 1, 1, FUR);
  for (const bone of [B.armL, B.armR]) meshVox(m, new Vox(4, 7, 4).box(0, 0, 0, 4, 7, 4, HIDE).box(0, 0, 0, 4, 1, 4, FUR).box(0, 2, 0, 4, 2, 4, ORANGE), { size: S, origin: [2, 5.7, 2], bone });
}

function padding(v: Around, m: MeshData): void {
  const { w, d } = TRUNK;
  v.put(-2, -1, -2, w + 4, 4, d + 4, QUILT);
  // Seams, and plates out of scrap between them.
  for (let x = 0; x < w; x += 3) for (const z of [-2, d + 1]) v.put(x, -1, z, 1, 4, 1, shade(QUILT, -0.35));
  for (const x of [-2, w + 1]) v.put(x, -1, 1, 1, 4, 1, shade(QUILT, -0.35)).put(x, 0, 2, 1, 2, 2, PLATE);
  for (const z of [-2, d + 1]) v.put(1, 0, z, 2, 2, 1, PLATE).put(4, 0, z, 2, 2, 1, PLATE);
  for (const bone of [B.armL, B.armR]) meshVox(m, new Vox(5, 4, 5).box(0, 0, 0, 5, 4, 5, QUILT).box(0, 1, 0, 5, 1, 5, shade(QUILT, -0.35)).box(0, 2, 0, 5, 2, 5, ORANGE).box(2, 3, 0, 1, 1, 5, shade(ORANGE, -0.3)), { size: S, origin: [2.5, 2.2, 2.5], bone });
}

/** A strap over the left shoulder, in front and behind: straight down along the edge of the life vest, or across it to the other hip. Two that cross would leave little of the orange. */
function strap(v: Around, way: 'down' | 'across', color: number): void {
  const { w, d } = TRUNK;
  for (const z of [-2, d + 1]) {
    if (way === 'down') v.put(0, 0, z, 1, 10, 1, color);
    else for (let i = 0; i < w; i++) v.put(i, 8 - i, z, 1, 2, 1, color);
  }
  v.put(way === 'down' ? 0 : 1, 9, -2, 1, 1, d + 4, color);
}

function satchel(v: Around): void {
  strap(v, 'down', shade(LEATHER, 0.3));
  // From the front the strap alone would be all that there is: a buckle on it, and a pouch at its end, below the vest.
  v.put(0, 5, TRUNK.d + 1, 1, 2, 1, BRASS).put(-1, -4, TRUNK.d + 1, 3, 4, 2, shade(LEATHER, 0.3)).put(-1, -1, TRUNK.d + 1, 3, 1, 3, LEATHER).put(0, -2, TRUNK.d + 3, 1, 1, 1, BRASS);
  // At the back of the left hip, clear of the hand and of what hangs from it.
  v.put(-4, -5, -5, 7, 6, 3, shade(LEATHER, 0.3)).put(-4, -1, -6, 7, 2, 4, LEATHER).put(-1, -3, -6, 1, 2, 1, BRASS);
}

function waterskin(v: Around): void {
  strap(v, 'across', shade(WATER, -0.25));
  // Beside the right thigh, under the hand.
  v.put(9, -7, 0, 3, 1, 4, SKIN).put(9, -6, -1, 4, 2, 6, SKIN).put(9, -4, -1, 4, 1, 6, WATER).put(9, -3, 0, 3, 1, 4, SKIN).put(9, -2, 1, 2, 1, 2, SKIN).put(9, -1, 1, 1, 1, 1, shade(SKIN, -0.35)).put(9, 0, 1, 1, 1, 1, WATER);
}

/** On the face where there are spores, and pushed up onto the forehead where there are none. The head is `people.ts`'s grid of 10 x 11 x 10. */
function mask(m: MeshData, on: boolean): void {
  const v = new Vox(12, 14, 14);
  // The grid begins one block farther out than that of the head.
  const put = (x: number, y: number, z: number, w: number, h: number, d: number, c: number) => v.box(x + 1, y, z + 1, w, h, d, c);
  // The strap goes all the way round only on the face. Pushed up it would look like the brim of a hat, so it is lost in the hair there but for its two ends.
  if (on) {
    put(2, 4, 0, 6, 1, 1, RUBBER);
    for (const [out, over] of [[0, 1], [9, 8]] as const) put(over, 4, 1, 1, 1, 1, RUBBER).box(out + 1, 4, 3, 1, 1, 4, RUBBER).box(over + 1, 4, 7, 1, 1, 2, RUBBER);
  } else for (const x of [0, 9]) put(x, 7, 5, 1, 1, 3, RUBBER);
  if (on) put(1, 2, 8, 8, 5, 1, RUBBER).box(3, 4, 10, 2, 2, 1, GLASS).box(7, 4, 10, 2, 2, 1, GLASS).box(4, 1, 10, 4, 2, 2, 0x9aa7a8).box(5, 1, 12, 2, 2, 1, 0x6f7d78);
  // Lies back over the hair with its glasses up, so that it shows from behind as well.
  else put(1, 7, 6, 8, 3, 3, RUBBER).box(3, 10, 8, 2, 1, 2, GLASS).box(7, 10, 8, 2, 1, 2, GLASS).box(3, 8, 10, 2, 2, 1, GLASS).box(7, 8, 10, 2, 2, 1, GLASS).box(4, 9, 6, 4, 2, 1, 0x9aa7a8);
  meshVox(m, v, { size: S, origin: [6, 0.5, 6], bone: B.head });
}

/** All of these things in one geometry with bones, or null for nobody who wears any. */
export function wornGeometry(worn: ReadonlySet<ItemId>, masked = false): BufferGeometry | null {
  if (!SHOWN.some((id) => worn.has(id))) return null;
  const m = emptyMesh();
  const v = new Around();
  if (worn.has('hideCoat')) coat(v, m);
  if (worn.has('paddedVest')) padding(v, m);
  if (worn.has('satchel')) satchel(v);
  if (worn.has('waterskin')) waterskin(v);
  meshVox(m, v, { size: S, origin: [Around.by.x + TRUNK.w / 2, Around.by.y, Around.by.z + TRUNK.d / 2], bone: B.body });
  // On a short stick in the left hand, whatever the other one does. Right at the hand the body would hide it from the other side.
  if (worn.has('lantern')) {
    const stick = new Vox(1, 4, 10);
    for (let z = 0; z < 10; z++) stick.box(0, Math.min(3, z >> 1), z, 1, 1, 1, shade(LEATHER, 0.3));
    meshVox(m, stick, { size: S, origin: [0.5, 0.5, 1], at: [-0.04, -0.58, 0], bone: B.armL });
    meshVox(m, lantern(), { size: 0.045, origin: [3.5, 11, 3.5], at: [-0.04, -0.33, 0.7], bone: B.armL });
  }
  if (worn.has('filterMask')) mask(m, masked);
  return toGeometry(m, true);
}

/** A body and what it wears as one new geometry. The body's own stays as it is, for whoever else shares it. */
export function dress(body: BufferGeometry, worn: BufferGeometry): BufferGeometry {
  const out = new BufferGeometry();
  const n = body.getAttribute('position').count;
  for (const [name, a] of Object.entries(body.attributes)) {
    const b = worn.getAttribute(name);
    const array = new (a.array.constructor as new (length: number) => Float32Array)(a.array.length + b.array.length);
    array.set(a.array);
    array.set(b.array, a.array.length);
    out.setAttribute(name, new BufferAttribute(array, a.itemSize, a.normalized));
  }
  const idx = [...body.index!.array, ...Array.from(worn.index!.array, (i) => i + n)];
  out.setIndex(idx);
  setRanges(out, { main: [0, idx.length], whole: [0, idx.length], shadow: [0, idx.length] });
  out.computeBoundingSphere();
  return out;
}
