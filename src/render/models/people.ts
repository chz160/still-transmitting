import { Bone, Matrix4, Skeleton, SkinnedMesh, type BufferGeometry, type Material } from 'three';
import type { KeptType } from '../../data/enemies.ts';
import { hash2, noise2 } from '../../sim/world/noise.ts';
import { addGear, type Gear } from './keptGear.ts';
import { emptyMesh, meshVox, shade, toGeometry, Vox } from '../voxel.ts';

/** Bones shared by every two-legged figure. */
export const B = { root: 0, body: 1, head: 2, armL: 3, armR: 4, legL: 5, legR: 6 } as const;

export interface Outfit {
  skin: number;
  hair: number;
  hairStyle: 'short' | 'long' | 'bun' | 'bald' | 'cap' | 'hood';
  coat: number;
  coatTrim: number;
  /** Worn over the coat. */
  over: 'none' | 'lifeVest' | 'harness' | 'poncho' | 'straps';
  overColor: number;
  legs: number;
  boots: number;
  beard?: boolean;
  headset?: boolean;
  /** Choir growth: 0 for ordinary people, up to 1. */
  growth?: number;
  /** Overall size. */
  scale?: number;
  bulk?: number;
  /** Large things worn or carried, which set its outline. */
  gear?: Gear;
}

const S = 1 / 12;
const LICHEN = 0x7df0c8;

/**
 * Growth breaking through on one side, denser toward the shoulder and head. It grows in patches with a few glowing points in the middle:
 * scattered single blocks would read as noise at game size and hide what the person was wearing.
 */
function grow(v: Vox, amount: number, seed: number): void {
  if (!amount) return;
  const spots: [number, number, number][] = [];
  for (let z = 0; z < v.d; z++) {
    for (let y = 0; y < v.h; y++) {
      for (let x = 0; x < v.w; x++) {
        if (v.get(x, y, z) < 0) continue;
        const open = v.get(x + 1, y, z) < 0 || v.get(x - 1, y, z) < 0 || v.get(x, y + 1, z) < 0 || v.get(x, y, z - 1) < 0 || v.get(x, y, z + 1) < 0;
        if (!open) continue;
        const patch = noise2(x * 0.45 + z * 0.4, y * 0.45 + z * 0.17, seed);
        const reach = amount * 0.62 * (0.25 + 0.75 * (x / v.w));
        if (patch < reach * 0.62) spots.push([x, y, z]);
        else if (patch < reach) v.set(x, y, z, hash2(x + z, y, seed) < 0.5 ? 0xb9c8b4 : 0x9fb39c);
      }
    }
  }
  for (const [x, y, z] of spots) {
    const lit = hash2(x + z * 13, y + z * 7, seed) < 0.55;
    v.set(x, y, z, lit ? LICHEN : 0x6fae96, lit);
  }
}

export function personGeometry(o: Outfit): BufferGeometry {
  const m = emptyMesh();
  const g = o.growth ?? 0;
  const bulk = o.bulk ?? 0;
  const seed = o.coat % 97;
  const tw = 8 + bulk * 2;
  const td = 5 + bulk;

  // Head: faces +z
  const head = new Vox(10, 11, 10);
  head.box(2, 1, 2, 6, 7, 6, o.skin);
  head.box(4, 0, 3, 2, 1, 3, shade(o.skin, -0.12));
  if (g) {
    // The Kept have closed, sunken eyes. No whites, no glowing stare.
    head.set(3, 4, 7, shade(o.skin, -0.45)).set(6, 4, 7, shade(o.skin, -0.45));
  } else head.set(3, 4, 7, 0x24262b).set(6, 4, 7, 0x24262b);
  head.set(4, 3, 8, shade(o.skin, -0.08)).set(5, 3, 8, shade(o.skin, -0.08));
  if (o.beard) head.box(2, 1, 7, 6, 2, 1, o.hair).box(3, 0, 6, 4, 1, 2, o.hair);
  switch (o.hairStyle) {
    case 'bald':
      break;
    case 'cap':
      head.box(2, 7, 2, 6, 2, 6, o.overColor).box(2, 7, 8, 6, 1, 1, shade(o.overColor, -0.2)).box(2, 3, 1, 6, 4, 1, o.hair);
      break;
    case 'hood':
      head.box(1, 1, 1, 8, 8, 6, o.coat).box(2, 1, 3, 6, 6, 5, o.skin).box(2, 7, 2, 6, 2, 6, o.coat);
      head.set(3, 4, 7, g ? shade(o.skin, -0.45) : 0x24262b).set(6, 4, 7, g ? shade(o.skin, -0.45) : 0x24262b);
      break;
    default:
      head.box(2, 7, 2, 6, 2, 6, o.hair).box(2, 4, 1, 6, 4, 1, o.hair).box(1, 5, 2, 1, 3, 4, o.hair).box(8, 5, 2, 1, 3, 4, o.hair).box(2, 7, 7, 3, 1, 1, o.hair);
      if (o.hairStyle === 'long') head.box(2, 0, 1, 6, 5, 1, o.hair).box(1, 2, 2, 1, 4, 2, o.hair).box(8, 2, 2, 1, 4, 2, o.hair);
      if (o.hairStyle === 'bun') head.box(3, 6, 0, 4, 3, 1, o.hair).box(4, 9, 3, 2, 1, 3, o.hair);
  }
  if (o.headset) head.box(1, 4, 3, 1, 3, 3, 0x2d3034).box(8, 4, 3, 1, 3, 3, 0x2d3034).box(2, 9, 4, 6, 1, 1, 0x2d3034).box(8, 2, 6, 1, 1, 3, 0x2d3034);
  grow(head, g, seed + 1);
  meshVox(m, head, { size: S, origin: [5, 0.5, 5], bone: B.head });

  // Body
  const body = new Vox(tw + 4, 11, td + 4);
  body.box(2, 1, 2, tw, 8, td, o.coat).box(2, 0, 2, tw, 1, td, shade(o.coat, -0.25));
  body.box(2 + tw / 2 - 1, 1, 2 + td - 1, 1, 8, 1, o.coatTrim);
  body.box(3, 8, 3, tw - 2, 1, td - 1, o.coatTrim);
  const c = o.overColor;
  if (o.over === 'lifeVest') {
    body.box(2, 3, 1 + td + 1, tw, 6, 1, c).box(2, 3, 1, tw, 6, 1, c).box(1, 5, 2, 1, 4, td, c).box(tw + 2, 5, 2, 1, 4, td, c);
    body.box(2, 5, td + 2, tw, 1, 1, 0xe9e4d2).box(2, 5, 1, tw, 1, 1, 0xe9e4d2);
    body.box(2 + tw / 2 - 1, 3, td + 2, 2, 6, 1, shade(c, -0.3));
  } else if (o.over === 'harness') {
    body.box(3, 1, td + 2, 1, 8, 1, c).box(tw, 1, td + 2, 1, 8, 1, c).box(2, 3, td + 2, tw, 1, 1, c).box(3, 1, 1, 1, 8, 1, c).box(tw, 1, 1, 1, 8, 1, c).box(1, 0, 1, tw + 2, 1, td + 2, 0x3a3835);
  } else if (o.over === 'poncho') {
    body.box(1, 2, 1, tw + 2, 7, td + 2, c).box(1, 2, 1, tw + 2, 1, td + 2, shade(c, -0.22)).box(2, 0, 2, tw, 2, td, o.coat);
    for (let i = 1; i < tw + 3; i += 3) body.set(i, 1, td + 2, c).set(i + 1, 1, 1, c);
  } else if (o.over === 'straps') {
    for (let i = 0; i < 8; i++) body.set(2 + Math.round((i * (tw - 1)) / 7), 1 + i, td + 2, c);
    body.box(3, 2, 0, tw - 2, 6, 2, shade(c, 0.15)).box(3, 6, 0, tw - 2, 2, 2, c);
  }
  grow(body, g, seed + 2);
  meshVox(m, body, { size: S, origin: [2 + tw / 2, 0, 2 + td / 2], bone: B.body });

  for (const side of [-1, 1] as const) {
    const arm = new Vox(3, 9, 3);
    arm.box(0, 2, 0, 3, 7, 3, o.over === 'poncho' ? shade(o.coat, -0.05) : o.coat).box(0, 2, 0, 3, 1, 3, shade(o.coat, -0.2)).box(0, 0, 0, 3, 2, 3, o.skin);
    grow(arm, side > 0 ? g * 1.4 : g * 0.4, seed + 3 + side);
    meshVox(m, arm, { size: S, origin: [1.5, 8, 1.5], bone: side < 0 ? B.armL : B.armR });

    const leg = new Vox(3 + (bulk ? 1 : 0), 8, 5);
    const lw = leg.w;
    leg.box(0, 2, 1, lw, 6, 3, o.legs).box(0, 0, 1, lw, 2, 4, o.boots).box(0, 2, 1, lw, 1, 3, shade(o.boots, 0.12));
    grow(leg, g * 0.5, seed + 7 + side);
    meshVox(m, leg, { size: S, origin: [lw / 2, 8, 2.5], bone: side < 0 ? B.legL : B.legR });
  }
  if (o.gear) addGear(m, o.gear, { main: o.overColor, trim: o.coatTrim }, S, B);
  return toGeometry(m, true);
}

/** A figure with its own bones. Shares geometry with others of the same look. */
export class Figure {
  readonly mesh: SkinnedMesh;
  readonly bones: Bone[];
  readonly hipHeight: number;

  constructor(geometry: BufferGeometry, material: Material, o: Outfit) {
    const bulk = o.bulk ?? 0;
    const tw = 8 + bulk * 2;
    const make = (parent: Bone | null, x: number, y: number, z: number) => {
      const b = new Bone();
      b.position.set(x * S, y * S, z * S);
      parent?.add(b);
      return b;
    };
    const root = make(null, 0, 8, 0);
    const body = make(root, 0, 0, 0);
    const head = make(body, 0, 9, 0);
    // Close to the body under a cape, or the hands would come through the cloth.
    const out = tw / 2 + (o.gear === 'cape' ? -0.1 : 1.6);
    const armL = make(body, -out, 8, 0);
    const armR = make(body, out, 8, 0);
    const legL = make(root, -(tw / 4 + 0.05), 0, 0);
    const legR = make(root, tw / 4 + 0.05, 0, 0);
    this.bones = [root, body, head, armL, armR, legL, legR];
    this.hipHeight = 8 * S;
    this.mesh = new SkinnedMesh(geometry, material);
    this.mesh.add(root);
    // The geometry is written in bone-local space, so every bind matrix is the identity. Without the second
    // argument three.js would work out its own from the bones and collapse the figure.
    this.mesh.bind(new Skeleton(this.bones, this.bones.map(() => new Matrix4())), new Matrix4());
    this.mesh.castShadow = true;
    this.mesh.receiveShadow = true;
    // Bones move the mesh well outside its bind-pose bounds.
    this.mesh.frustumCulled = false;
    this.mesh.scale.setScalar(o.scale ?? 1);
  }

  dispose(): void {
    this.mesh.skeleton.dispose();
  }
}

export const PLAYER_OUTFIT: Outfit = {
  skin: 0xd9a27c, hair: 0x4a2f22, hairStyle: 'short', coat: 0x3d5a78, coatTrim: 0x2b4058, over: 'lifeVest', overColor: 0xf07a2e, legs: 0x4b4d55, boots: 0x2f2b2a,
};

export const KEPT_OUTFIT: Record<KeptType, Outfit> = {
  watcher: { skin: 0xb4b9a6, hair: 0x6b6f63, hairStyle: 'hood', coat: 0x968c66, coatTrim: 0x6b6446, over: 'none', overColor: 0x968c66, legs: 0x4a463c, boots: 0x33302a, growth: 0.8, scale: 1.04, gear: 'cape' },
  caller: { skin: 0xbcbfae, hair: 0x8b8f84, hairStyle: 'short', coat: 0x7f5747, coatTrim: 0x4d3a32, over: 'none', overColor: 0x59614c, legs: 0x45423b, boots: 0x33302a, growth: 0.6, gear: 'radio' },
  breaker: { skin: 0xa9ae9b, hair: 0x54574d, hairStyle: 'cap', coat: 0x5a5560, coatTrim: 0xa08a5c, over: 'harness', overColor: 0xb08a35, legs: 0x3e3b40, boots: 0x2a2829, beard: true, growth: 0.7, scale: 1.22, bulk: 2, gear: 'maul' },
  hollow: { skin: 0xc9cdbd, hair: 0xb8beb0, hairStyle: 'bald', coat: 0x5d7072, coatTrim: 0x46585b, over: 'none', overColor: 0, legs: 0x4c5c5f, boots: 0x55574f, growth: 0.3, gear: 'overgrown' },
  warden: { skin: 0xa9ae9b, hair: 0x54574d, hairStyle: 'cap', coat: 0x3f4a4d, coatTrim: 0x2c3436, over: 'harness', overColor: 0xb08a35, legs: 0x32383a, boots: 0x24282a, beard: true, growth: 1.8, scale: 1.9, bulk: 2 },
};

/** Sailors stand among the surveyors: the same cape, but in faded yellow oilskin. */
const SAILOR: Outfit = { ...KEPT_OUTFIT.watcher, coat: 0xa8924a, coatTrim: 0x6f6237, overColor: 0xa8924a, legs: 0x3d4650, boots: 0x2c3138 };

/** Who this one used to be. Goes by its id, so that it looks the same after a reload. */
export const outfitOf = (type: KeptType, id = 0): Outfit => (type === 'watcher' && id % 3 === 2 ? SAILOR : KEPT_OUTFIT[type]);
/** All that `outfitOf` can say. */
export const KEPT_OUTFITS: readonly Outfit[] = [...Object.values(KEPT_OUTFIT), SAILOR];
