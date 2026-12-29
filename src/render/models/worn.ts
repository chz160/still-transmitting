import { BufferAttribute, BufferGeometry } from 'three';
import type { ItemId } from '../../data/items.ts';
import { FLOTILLA } from '../../data/survivors.ts';
import { emptyMesh, meshVox, setRanges, shade, toGeometry, Vox, type MeshData } from '../voxel.ts';
import { lantern } from './tools.ts';
import { B, EDGE, headVox, trunkSize, trunkVox, type Outfit } from './people.ts';

/**
 * What the player wears and carries, apart from what they look like. It is cut to whoever wears it: every block goes by the blocks of that body (`trunkVox`, `headVox`), so it lies on what is
 * there and never in it, however broad somebody is and whatever they have on already. `dress` puts it into one geometry with that body: however much somebody carries, the figure is one draw call.
 *
 * The orange of the flotilla is how one finds oneself in the picture, at night and behind trees. So nothing covers all of it: a coat goes under a vest, a jacket or a bib and shows as skirt, sleeves and
 * collar, padding lies around the belly, and only two straps, one block wide, go over the chest. The sleeves and pads that hide it from the side have orange cloth of their own.
 * Things of their own stay in front of all this. A strap goes under them.
 */

/** Things that show on the figure, from the innermost outwards. */
export const SHOWN = ['hideCoat', 'paddedVest', 'satchel', 'waterskin', 'lantern', 'filterMask'] as const satisfies readonly ItemId[];
export type Shown = (typeof SHOWN)[number];

const S = 1 / 12;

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

/** From which block upwards the piece in orange goes all the way round. What is worn under it shows below that. */
const RIM: Partial<Record<Outfit['over'], number>> = { lifeVest: 3, floatJacket: 1, bib: 0 };
/** The lowest block of the coat. It ends higher over bib trousers, whose legs are orange. */
const HEM = { usual: -4, bib: -3 };

/** Blocks around a part of somebody, whose own blocks are taken. What is left of, below or behind that part is below 0. */
export class Around extends Vox {
  constructor(private readonly body: Vox, private readonly own: Vox, readonly from: { x: number; y: number; z: number }, size: { w: number; h: number; d: number }) {
    super(size.w, size.h, size.d);
  }
  /** Whether the body is there, or something that is worn. Not the small things of their own. */
  full(x: number, y: number, z: number): boolean {
    return this.is(this.body, x, y, z) || this.get(x + this.from.x, y + this.from.y, z + this.from.z) >= 0;
  }
  /** Whether the body or anything of their own is there. */
  taken(x: number, y: number, z: number): boolean {
    return this.is(this.body, x, y, z) || this.is(this.own, x, y, z);
  }
  /** Whether something small of their own is there, also where the body would be without it. */
  protected small(x: number, y: number, z: number): boolean {
    return this.is(this.own, x, y, z) && !(this.is(this.body, x, y, z) && this.of(this.own, x, y, z) === this.of(this.body, x, y, z));
  }
  protected of(v: Vox, x: number, y: number, z: number): number {
    return v.get(x, y, z);
  }
  private is(v: Vox, x: number, y: number, z: number): boolean {
    return this.of(v, x, y, z) >= 0;
  }
  /** Fills what is free of a box. Of two things that are worn the later one shows, unless it goes `under`. */
  put(x: number, y: number, z: number, w: number, h: number, d: number, color: number, under = false): this {
    for (let k = z; k < z + d; k++) for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) if (!this.taken(i, j, k) && !(under && this.full(i, j, k))) this.set(i + this.from.x, j + this.from.y, k + this.from.z, color);
    return this;
  }
}

/** The room around a trunk. (0, 0, 0) is the left lower back corner of the trunk itself. */
class Trunk extends Around {
  static readonly by = { x: 6, y: 8, z: 7 };
  readonly tw: number;
  readonly td: number;
  constructor(o: Outfit) {
    const { w, d } = trunkSize(o);
    super(trunkVox({ ...o, own: undefined }), trunkVox(o), Trunk.by, { w: w + Trunk.by.x * 2, h: 11 + Trunk.by.y, d: d + Trunk.by.z * 2 });
    [this.tw, this.td] = [w, d];
  }
  protected override of(v: Vox, x: number, y: number, z: number): number {
    return v.get(x + EDGE, y, z + EDGE);
  }
  /** Blocks of the straps. They lie side by side where they meet, not on each other, so they are put on all at once. */
  private readonly straps: [x: number, y: number, z: number, color: number][] = [];
  lay(x: number, y: number, z: number, color: number): void {
    this.straps.push([x, y, z, color]);
  }
  tie(): void {
    for (const [x, y, z, color] of this.straps) if (![-1, 0, 1].some((k) => this.small(x, y, z + k))) this.put(x, y, z, 1, 1, 1, color);
  }
  /** Just off whatever lies there already, in front or behind. */
  off(side: 'front' | 'back', x: number, y: number): number {
    const inwards = side === 'front' ? -1 : 1;
    let z = side === 'front' ? this.td + 3 : -4;
    while (!this.full(x, y, z + inwards) && z !== (this.td >> 1)) z += inwards;
    return z;
  }
}

function coat(v: Trunk, m: MeshData, over: Outfit['over']): void {
  const { tw: w, td: d } = v;
  const rim = RIM[over] ?? 9;
  const hem = over === 'bib' ? HEM.bib : HEM.usual;
  // Under the orange, so it shows below that and at its open sides, then a skirt that gets wider down to the hem.
  v.put(-1, hem + 2, -1, w + 2, rim - hem - 2, d + 2, HIDE).put(-1, rim, 0, w + 2, 9 - rim, d, HIDE).put(0, rim, -1, w, 9 - rim, d + 2, HIDE);
  v.put(-2, hem, -2, w + 4, 2, d + 4, HIDE).put(-2, hem, -2, w + 4, 1, d + 4, FUR);
  v.put(w / 2 - 1, hem + 1, d + 1, 1, 1, 1, shade(HIDE, -0.35)).put(w / 2 - 1, hem + 2, d, 1, rim - hem - 2, 1, shade(HIDE, -0.35));
  // A collar around the neck, higher at the back.
  v.put(-1, 9, -1, w + 2, 1, 1, FUR).put(-1, 9, d, w + 2, 1, 1, FUR).put(-1, 9, 0, 1, 1, d, FUR).put(w, 9, 0, 1, 1, d, FUR).put(0, 10, -1, w, 1, 1, FUR);
  // The sleeves of a float jacket go over those of the coat, which come out at the wrists.
  const [from, rows] = over === 'floatJacket' ? [3, 4] : [2, 2];
  for (const bone of [B.armL, B.armR]) meshVox(m, new Vox(4, 7, 4).box(0, 0, 0, 4, 7, 4, HIDE).box(0, 0, 0, 4, 1, 4, FUR).box(0, from, 0, 4, rows, 4, FLOTILLA), { size: S, origin: [2, 5.7, 2], bone });
}

/** What the straps lie on, and the quilt around them. Both of it together is two blocks thick. */
function lining(v: Trunk): void {
  v.put(-1, -1, -1, v.tw + 2, 4, v.td + 2, QUILT);
}
function padding(v: Trunk, m: MeshData): void {
  const { tw: w, td: d } = v;
  // Seams, and plates out of scrap between them. The straps are there already, and press it down.
  for (const x of [-2, w + 1]) v.put(x, 0, 2, 1, 2, 2, PLATE, true).put(x, -1, 1, 1, 4, 1, shade(QUILT, -0.35), true);
  for (const z of [-2, d + 1]) {
    for (let x = 1; x + 1 < w; x += 3) v.put(x, 0, z, 2, 2, 1, PLATE, true);
    for (let x = 0; x < w; x += 3) v.put(x, -1, z, 1, 4, 1, shade(QUILT, -0.35), true);
  }
  v.put(-2, -1, -2, w + 4, 4, d + 4, QUILT, true);
  for (const bone of [B.armL, B.armR]) meshVox(m, new Vox(5, 4, 5).box(0, 0, 0, 5, 4, 5, QUILT).box(0, 1, 0, 5, 1, 5, shade(QUILT, -0.35)).box(0, 2, 0, 5, 2, 5, FLOTILLA).box(2, 3, 0, 1, 1, 5, shade(FLOTILLA, -0.3)), { size: S, origin: [2.5, 2.2, 2.5], bone });
}

const SIDES = ['front', 'back'] as const;
/** A strap over the left shoulder, in front and behind: straight down along the edge of the orange, or across it to the other hip. Two that cross would leave little of that. */
function strap(v: Trunk, way: 'down' | 'across', color: number): void {
  const { tw: w } = v;
  for (const side of SIDES) {
    if (way === 'down') for (let y = 0; y < 9; y++) v.lay(0, y, v.off(side, 0, y), color);
    else for (let x = 0; x < w; x++) for (const y of [0, 1].map((k) => k + 8 - Math.round((x * 7) / (w - 1)))) v.lay(x, y, v.off(side, x, Math.min(8, y)), color);
  }
  const x = way === 'down' ? 0 : 1;
  for (let z = v.off('back', x, 8); z <= v.off('front', x, 8); z++) v.lay(x, 9, z, color);
}

/** Where things at the hip hang: at the strap, but outside of a coat or padding. */
const hip = (v: Trunk, side: (typeof SIDES)[number], x: number, thick: boolean): number => {
  const at = v.off(side, x, 0);
  return thick ? (side === 'front' ? Math.max(at, v.td + 1) : Math.min(at, -2)) : at;
};

function satchel(v: Trunk, thick: boolean): void {
  strap(v, 'down', shade(LEATHER, 0.3));
  const [front, back] = SIDES.map((side) => hip(v, side, 0, thick)) as [number, number];
  // From the front the strap alone would be all that there is: a buckle on it, and a pouch at its end, below the orange.
  for (const y of [5, 6]) v.lay(0, y, v.off('front', 0, y), BRASS);
  v.put(-1, -4, front, 3, 4, 2, shade(LEATHER, 0.3)).put(-1, -1, front, 3, 1, 3, LEATHER).put(0, -2, front + 2, 1, 1, 1, BRASS);
  // At the back of the left hip, clear of the hand and of what hangs from it.
  v.put(-4, -5, back - 3, 7, 6, 3, shade(LEATHER, 0.3)).put(-4, -1, back - 4, 7, 2, 4, LEATHER).put(-1, -3, back - 4, 1, 2, 1, BRASS);
}

function waterskin(v: Trunk, thick: boolean): void {
  const color = shade(WATER, -0.25);
  strap(v, 'across', color);
  // Its ends meet below the right hand, where the skin hangs beside the thigh.
  const { tw: w } = v;
  const [front, back] = SIDES.map((side) => v.off(side, w - 1, 1)) as [number, number];
  const x = thick || v.taken(w, 0, 0) ? w + 1 : w;
  for (const z of [front, back]) v.put(w, -1, z, x - w + 1, 3, 1, color);
  v.put(x, -1, back, 1, 1, front - back + 1, color);
  v.put(x, -7, 0, 3, 1, 4, SKIN).put(x, -6, -1, 4, 2, 6, SKIN).put(x, -4, -1, 4, 1, 6, WATER).put(x, -3, 0, 3, 1, 4, SKIN).put(x, -2, 1, 2, 1, 2, SKIN);
}

/** On the face where there are spores, and pushed up onto the forehead where there are none, or onto the hat. The head is `people.ts`'s grid of 10 x 11 x 10. */
function mask(o: Outfit, on: boolean): Around {
  const v = new Around(headVox({ ...o, own: undefined }), headVox(o), { x: 1, y: 0, z: 1 }, { w: 12, h: 14, d: 14 });
  if (on) {
    // The strap lies around the hair, and fills what is free under it. It goes under earmuffs, and over a braid.
    const head = (x: number, z: number) => v.full(x, 4, z) || v.full(x, 5, z);
    for (let z = -1; z < 8; z++) for (let x = -1; x < 11; x++) if (head(x, z) || head(x - 1, z) || head(x + 1, z) || head(x, z + 1)) v.put(x, 4, z, 1, 1, 1, RUBBER);
    v.put(1, 2, 8, 8, 5, 1, RUBBER).put(2, 4, 9, 2, 2, 1, GLASS).put(6, 4, 9, 2, 2, 1, GLASS).put(3, 1, 9, 4, 2, 2, 0x9aa7a8).put(4, 1, 11, 2, 2, 1, 0x6f7d78);
  } else {
    // Lies back over the hair with its glasses up, so that it shows from behind as well.
    v.put(1, 7, 6, 8, 3, 3, RUBBER).put(2, 10, 7, 2, 1, 2, GLASS).put(6, 10, 7, 2, 1, 2, GLASS).put(2, 8, 9, 2, 2, 1, GLASS).put(6, 8, 9, 2, 2, 1, GLASS).put(3, 9, 5, 4, 2, 1, 0x9aa7a8);
    // Pushed up, the strap would look like the brim of a hat if it went all the way round. So it is lost in the hair but for its two ends, which lie on the brim of a hat that has one.
    const y = v.full(0, 7, 7) ? 8 : 7;
    for (let z = 5; z < 8; z++) for (const way of [1, -1]) {
      let x = way > 0 ? -1 : 10;
      while (!v.full(x + way, y, z) && x !== 5) x += way;
      v.put(x, y, z, 1, 1, 1, RUBBER);
    }
  }
  return v;
}

/** What lies around the trunk. Sleeves and shoulders go into `m`. */
function around(m: MeshData, o: Outfit, worn: ReadonlySet<ItemId>): Trunk {
  const v = new Trunk(o);
  const padded = worn.has('paddedVest');
  const thick = padded || worn.has('hideCoat');
  if (worn.has('hideCoat')) coat(v, m, o.over);
  if (padded) lining(v);
  if (worn.has('satchel')) satchel(v, thick);
  if (worn.has('waterskin')) waterskin(v, thick);
  v.tie();
  if (padded) padding(v, m);
  return v;
}

/** The blocks around the trunk and around the head, without a picture: for the test that nothing hangs in the air or is inside somebody. */
export const wornBlocks = (worn: ReadonlySet<ItemId>, o: Outfit, masked = false): Around[] => [around(emptyMesh(), o, worn), ...(worn.has('filterMask') ? [mask(o, masked)] : [])];

/** All of these things in one geometry with bones, cut to this body, or null for nobody who wears any. */
export function wornGeometry(worn: ReadonlySet<ItemId>, o: Outfit, masked = false): BufferGeometry | null {
  if (!SHOWN.some((id) => worn.has(id))) return null;
  const m = emptyMesh();
  const v = around(m, o, worn);
  meshVox(m, v, { size: S, origin: [Trunk.by.x + v.tw / 2, Trunk.by.y, Trunk.by.z + v.td / 2], bone: B.body });
  // On a short stick in the left hand, whatever the other one does. Right at the hand the body would hide it from the other side.
  if (worn.has('lantern')) {
    const stick = new Vox(1, 4, 10);
    for (let z = 0; z < 10; z++) stick.box(0, Math.min(3, z >> 1), z, 1, 1, 1, shade(LEATHER, 0.3));
    meshVox(m, stick, { size: S, origin: [0.5, 0.5, 1], at: [-0.04, -0.58, 0], bone: B.armL });
    meshVox(m, lantern(), { size: 0.045, origin: [3.5, 11, 3.5], at: [-0.04, -0.33, 0.7], bone: B.armL });
  }
  if (worn.has('filterMask')) meshVox(m, mask(o, masked), { size: S, origin: [6, 0.5, 6], bone: B.head });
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
