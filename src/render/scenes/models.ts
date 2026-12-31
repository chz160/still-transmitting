import type { BufferGeometry } from 'three';
import type { LightKind } from '../../data/light.ts';
import type { NodeKind } from '../../data/nodes.ts';
import type { PlaceId } from '../../data/places.ts';
import type { CrewId, ModelRef, RoomModel, SceneModel, Who } from '../../data/scenes.ts';
import { FLOTILLA } from '../../data/survivors.ts';
import { hash2 } from '../../sim/world/noise.ts';
import { keptGeometry } from '../actors.ts';
import { deadHeart } from '../caverns.ts';
import { lampGeometry } from '../fittings.ts';
import { relayGeometry, VALE_OUTFIT, valeGeometry, valeRootGeometry } from '../models/chamber.ts';
import { landmarkGeometry } from '../models/landmarks.ts';
import { once } from '../models/once.ts';
import { outfitFor, outfitOf, personGeometry, type Outfit } from '../models/people.ts';
import { propGeometry } from '../models/props.ts';
import { DECOR_MODELS } from '../models/underground.ts';
import { emptyMesh, meshVox, shade, toGeometry, Vox } from '../voxel.ts';

/** What is only ever seen in a scene, built from blocks like everything else. All of it faces south (+z). */

const grain = (v: Vox, seed: number, by = 0.06) => v.paint((x, y, z, c) => shade(c, (hash2(x + 31 * z, y * 7 + z, seed) - 0.5) * by * 2));

/** The outline of a boat from its stern to its bow: half its width at each block of its length. */
const hullOf = (long: number, half: number) => (z: number) => {
  const k = (z + 0.5) / long;
  const bow = k > 0.55 ? 1 - ((k - 0.55) / 0.45) ** 2 : 1;
  return Math.max(0.6, half * Math.min(bow, 0.82 + k));
};

interface Paint {
  hull: number;
  rail: number;
  bottom: number;
  deck: number;
}

/** An open hull with a deck in it. */
function hull(v: Vox, long: number, half: number, high: number, { hull: side, rail, bottom, deck }: Paint, deckAt = 2): void {
  const wide = hullOf(long, half);
  const mid = v.w / 2;
  for (let z = 0; z < long; z++) {
    const w = wide(z);
    // The bow stands higher than the rest.
    const top = high + (z > long * 0.8 ? 1 : 0);
    for (let x = 0; x < v.w; x++) {
      const d = Math.abs(x + 0.5 - mid);
      if (d > w) continue;
      const edge = d > w - 1 || z === 0 || wide(z + 1) < d;
      for (let y = 0; y < (edge ? top : deckAt); y++) {
        // Narrower under the water.
        if (y === 0 && d > w - 0.9) continue;
        v.set(x, y, z, y === top - 1 && edge ? rail : y < 1 ? bottom : edge ? side : deck);
      }
    }
  }
}

/** The boat of the expedition: a grey-blue work launch with an open wheelhouse and cases on deck. Nothing of it is orange. */
function launch(): Vox {
  const v = new Vox(15, 20, 42);
  hull(v, 42, 7, 6, { hull: 0x3f6478, rail: 0xe6e2d2, bottom: 0x7c3b30, deck: 0xb08c5c }, 3);
  // Wheelhouse, open behind
  v.box(3, 3, 9, 9, 7, 1, 0xe6e2d2).box(3, 3, 9, 1, 9, 1, 0xe6e2d2).box(11, 3, 9, 1, 9, 1, 0xe6e2d2).box(4, 7, 9, 7, 3, 1, 0x26343c).box(3, 3, 2, 1, 9, 1, 0xe6e2d2).box(11, 3, 2, 1, 9, 1, 0xe6e2d2);
  v.box(2, 12, 1, 11, 1, 10, 0xd8d3c0).box(7, 13, 6, 1, 6, 1, 0x5d4630);
  // What they bring ashore
  v.box(3, 3, 14, 4, 4, 5, 0x9a7446).box(3, 5, 14, 4, 1, 5, 0x5f7350).box(8, 3, 15, 4, 3, 4, 0x8a673d).box(8, 3, 21, 3, 3, 4, 0x9a7446);
  return grain(v, 301, 0.04);
}

/** One of the flotilla: small, white and orange, with a lamp on a short mast. */
function boat(): Vox {
  const v = new Vox(13, 14, 26);
  hull(v, 26, 5.6, 5, { hull: 0xeae6d8, rail: FLOTILLA, bottom: 0x8a3b26, deck: 0xb08c5c });
  // A cover over the bow, a thwart, and the mast with its lamp
  for (let z = 15; z < 23; z++) for (let x = 2; x < 11; x++) if (v.get(x, 4, z) < 0 && v.get(x, 1, z) >= 0) v.box(x, 4, z, 1, z === 15 ? 2 : 1, 1, z % 4 === 3 ? shade(FLOTILLA, -0.18) : FLOTILLA);
  v.box(2, 3, 5, 9, 1, 2, 0x8a673d).box(6, 2, 16, 1, 9, 1, 0x5d4630).box(5, 10, 16, 3, 1, 2, 0x3a3835).box(5, 1, 0, 3, 6, 1, 0x3a3f44);
  return grain(v, 302, 0.04);
}

/** The same boat in two, with torn planks where it broke. */
function half(front: boolean): Vox {
  const whole = boat();
  const v = new Vox(whole.w, whole.h, whole.d);
  for (let z = 0; z < v.d; z++) {
    for (let y = 0; y < v.h; y++) {
      for (let x = 0; x < v.w; x++) {
        const torn = 12 + Math.round((hash2(x, y, 303) - 0.5) * 5);
        const c = whole.get(x, y, z);
        if (c >= 0 && (front ? z >= torn : z < torn)) v.set(x, y, z, Math.abs(z - torn) < 2 ? 0xc9a56e : c & 0xffffff);
      }
    }
  }
  return v;
}

/** A roller: steep in front, with foam along its crest that is torn here and there. It is as long as three of the boats. */
function wave(): Vox {
  const v = new Vox(44, 7, 14);
  for (let x = 0; x < v.w; x++) {
    const ends = Math.min(1, Math.min(x + 1, v.w - x) / 13);
    const high = 6 * Math.sin((ends * Math.PI) / 2) * (0.86 + 0.14 * Math.sin(x * 0.55));
    for (let z = 0; z < v.d; z++) {
      const k = z < 9 ? z / 9 : (v.d - z) / 5;
      const h = Math.round(high * k * k * (3 - 2 * k));
      for (let y = 0; y < h; y++) {
        const crest = y === h - 1 && z > 5 && z < 11 && hash2(x >> 1, z, 304) < (z > 7 ? 0.85 : 0.35) * ends;
        v.set(x, y, z, crest ? 0xe3efe9 : y > 3 ? 0x3f8389 : 0x2b6571);
      }
    }
  }
  return v;
}

const CANVAS = 0xd8c794;
/** A ridge tent, its door to the south. */
function tent(): Vox {
  const v = new Vox(16, 12, 18);
  for (let z = 1; z < 17; z++) {
    for (let k = 0; k < 8; k++) {
      const c = shade(CANVAS, k % 3 === 2 ? -0.1 : 0);
      v.box(k, k, z, 1, 2, 1, c).box(15 - k, k, z, 1, 2, 1, shade(c, -0.06));
      if (z === 2 || z === 15) v.box(k, 0, z, 16 - k * 2, k + 1, 1, shade(CANVAS, -0.12));
    }
  }
  v.box(6, 0, 15, 4, 6, 1, 0x33291f).box(7, 8, 0, 2, 1, 18, 0x6f5230).box(7, 0, 17, 1, 9, 1, 0x6f5230);
  return grain(v, 305, 0.04);
}

/** What is left of it after some winters: a heap of grey canvas with one pole still up. */
function tentDown(): Vox {
  const v = new Vox(18, 10, 18);
  for (let z = 0; z < 18; z++) {
    for (let x = 0; x < 18; x++) {
      const d = Math.hypot((x - 8.5) / 9, (z - 8.5) / 9);
      const h = d > 1 ? 0 : Math.round(1 + 2.6 * (1 - d) * hash2(x >> 2, z >> 2, 306) + (z < 5 && Math.abs(x - 8.5) < 5 - z * 0.4 ? 2 : 0));
      const c = hash2(x >> 1, z >> 1, 307) < 0.3 ? 0x7d8a5e : shade(0xa8a288, -0.12 * hash2(x, z, 308));
      for (let y = 0; y < h; y++) v.set(x, y, z, c);
    }
  }
  for (let y = 0; y < 9; y++) v.set(8 + (y >> 2), y, 3, 0x6f5230);
  return v;
}

/** The radio on its table, with a chart beside it. */
function table(): Vox {
  const v = new Vox(12, 12, 8);
  v.box(1, 0, 1, 1, 5, 1, 0x6f5230).box(10, 0, 1, 1, 5, 1, 0x6f5230).box(1, 0, 6, 1, 5, 1, 0x6f5230).box(10, 0, 6, 1, 5, 1, 0x6f5230).box(0, 5, 0, 12, 1, 8, 0xa98050);
  v.box(1, 6, 1, 5, 4, 3, 0x4f5b52).box(2, 7, 4, 1, 1, 1, 0xffb04a, true).box(4, 8, 4, 1, 1, 1, 0x26292c).box(7, 6, 2, 4, 1, 4, 0xe9e2cf);
  return v;
}

function one(v: Vox, x: number, y: number, z: number, w: number, h: number, d: number, band: number): Vox {
  return v.box(x, y, z, w, h, d, 0x9a7446).box(x, y + (h >> 1), z, w, 1, d, band).box(x + (w >> 1), y + h - 1, z, 1, 1, d, 0x6f5230);
}
const cases = () => grain(one(one(one(new Vox(18, 12, 12), 0, 0, 0, 8, 6, 9, 0x5f7350), 9, 0, 2, 8, 5, 9, 0x44576b), 3, 6, 1, 8, 5, 8, 0x5f7350), 309);
const single = () => grain(one(new Vox(7, 5, 5), 0, 0, 0, 7, 5, 5, 0x5f7350), 310);

/** What a boat leaves on a beach: two broken planks, a torn piece of orange cover, a ring to hold on to, and a coil of rope. Flat, because somebody walks over it. */
function flotsam(): Vox {
  const v = new Vox(20, 3, 18);
  for (let i = 0; i < 13; i++) v.box(2 + i, 0, 3 + (i >> 2), 1, 1, 3, i > 10 && i % 2 ? -1 : 0xc9a56e);
  for (let i = 0; i < 9; i++) v.box(9 + i, i < 3 ? 1 : 0, 12 - (i >> 1), 1, 1, 2, 0xeae6d8);
  v.box(1, 0, 10, 5, 1, 5, FLOTILLA).box(5, 0, 14, 1, 1, 1, -1).box(1, 0, 10, 2, 1, 1, -1).box(2, 1, 12, 3, 1, 2, shade(FLOTILLA, -0.15));
  // The ring is white, with four orange bands.
  for (let z = 0; z < 6; z++) for (let x = 0; x < 6; x++) {
    const d = Math.hypot(x - 2.5, z - 2.5);
    if (d > 1.4 && d < 3.1) v.set(12 + x, 0, 1 + z, Math.abs(x - 2.5) < 1 || Math.abs(z - 2.5) < 1 ? FLOTILLA : 0xf2efe4);
  }
  return v;
}

const lantern = () => new Vox(4, 7, 4).box(0, 0, 0, 4, 1, 4, 0x3a3835).box(1, 1, 1, 2, 3, 2, 0xffd79a, true).box(0, 4, 0, 4, 1, 4, 0x3a3835).box(1, 5, 1, 2, 1, 2, 0x3a3835);

/** The boat that lay ready behind the last room: for one person, orange all over, and smaller than any of the flotilla. */
function tender(): Vox {
  const v = new Vox(11, 10, 19);
  hull(v, 19, 4.6, 5, { hull: FLOTILLA, rail: 0xf2efe4, bottom: 0x3a3f44, deck: 0x8a673d });
  v.box(2, 3, 5, 7, 1, 2, 0x5d4630).box(4, 2, 0, 3, 5, 1, 0x3a3f44).box(4, 6, 0, 3, 2, 2, 0x26292c).box(3, 2, 12, 5, 2, 3, 0x44576b);
  return grain(v, 311, 0.04);
}

/** Fire, for as long as a scene needs one that grows: tongues that burn by themselves, high in the middle. */
function blaze(): Vox {
  const v = new Vox(14, 16, 14);
  for (let z = 0; z < 14; z++) {
    for (let x = 0; x < 14; x++) {
      const d = Math.hypot(x - 6.5, z - 6.5) / 7;
      const h = d > 1 ? 0 : Math.round((1 - d) ** 0.8 * 15 * (0.35 + 0.65 * hash2(x >> 1, z >> 1, 312)));
      for (let y = 0; y < h; y++) v.set(x, y, z, y < h * 0.35 ? 0xffe08a : y < h * 0.7 ? 0xffa63d : 0xe2582a, true);
    }
  }
  return v;
}

/** The blocks, and how large one of them is in metres. */
const MAKERS: Record<SceneModel, [make: () => Vox, block: number]> = {
  launch: [launch, 1 / 6], boat: [boat, 1 / 6], bow: [() => half(true), 1 / 6], stern: [() => half(false), 1 / 6], wave: [wave, 1 / 5],
  tent: [tent, 1 / 6], tentDown: [tentDown, 1 / 6], table: [table, 1 / 7], cases: [cases, 1 / 10], case: [single, 1 / 10], flotsam: [flotsam, 1 / 9], lantern: [lantern, 1 / 14], tender: [tender, 1 / 6], blaze: [blaze, 1 / 9],
};

const ROOM: Record<RoomModel, () => BufferGeometry> = {
  heart: () => once('heart', DECOR_MODELS.heart), deadHeart, relay: () => relayGeometry(true), relayOff: () => relayGeometry(false), valeRoot: valeRootGeometry,
};

const isScene = (ref: string): ref is SceneModel => ref in MAKERS;
export function modelGeometry(ref: ModelRef): BufferGeometry {
  if (isScene(ref)) {
    return once(`scene ${ref}`, () => {
      const [make, size] = MAKERS[ref];
      const v = make();
      return toGeometry(meshVox(emptyMesh(), v, { size, origin: [v.w / 2, 0, v.d / 2] }));
    });
  }
  const [from, id] = ref.split(':') as ['place' | 'node' | 'light' | 'room', string];
  if (from === 'room') return ROOM[id as RoomModel]();
  if (from === 'light') return lampGeometry(id as LightKind);
  return from === 'place' ? landmarkGeometry(id as PlaceId) : propGeometry(id as NodeKind, 0);
}

/** Field gear in greens and blues, and nothing that any of the Kept wears. */
const CREW: Record<CrewId, Outfit> = {
  valeNow: VALE_OUTFIT,
  vale: { skin: 0xe3b08c, hair: 0x6e3426, hairStyle: 'bun', coat: 0xf1ead6, coatTrim: 0xb9543f, over: 'straps', overColor: 0x5d4630, legs: 0x5b6f86, boots: 0x4a3527, own: { what: 'scarf', color: 0xb9543f } },
  surveyor: { skin: 0x8f5f3e, hair: 0x1f1d20, hairStyle: 'short', coat: 0x4f7d5c, coatTrim: 0x35573f, over: 'straps', overColor: 0x8a673d, legs: 0xb9ab86, boots: 0x3a2d28 },
  boatman: { skin: 0xf0c9ac, hair: 0xb9bcbd, hairStyle: 'woolHat', hat: 0x2f4a66, coat: 0x4a6d93, coatTrim: 0x2f4a66, over: 'none', overColor: 0x2f4a66, legs: 0x35506f, boots: 0x26352f, beard: true },
};

/** `player` is nobody that a scene could make: the game has that figure already. */
export const outfitOfWho = (who: Exclude<Who, 'player'>): Outfit => (typeof who === 'string' ? CREW[who] : 'kept' in who ? outfitOf(who.kept, who.id) : outfitFor(who));
export const whoGeometry = (who: Exclude<Who, 'player'>, asleep = false): BufferGeometry =>
  who === 'valeNow' ? valeGeometry() :
  // The Kept are made for the game anyway.
  typeof who === 'object' && 'kept' in who ? keptGeometry(outfitOfWho(who)) : once(`scene who ${JSON.stringify(who)} ${asleep}`, () => personGeometry({ ...outfitOfWho(who), asleep }));
