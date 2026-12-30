import { Bone, Matrix4, Skeleton, SkinnedMesh, Sphere, Vector3, type BufferGeometry, type Material } from 'three';
import { ANIMAL_KINDS, type AnimalKind } from '../../data/animals.ts';
import { hash2 } from '../../sim/world/noise.ts';
import { emptyMesh, meshVox, shade, toGeometry, Vox, type MeshData } from '../voxel.ts';

/** Bones of every animal. `extra` is what tells its mood from afar: the tail of a deer, the ears of a hare, the claws of a crab. */
export const Q = { root: 0, body: 1, head: 2, foreL: 3, foreR: 4, hindL: 5, hindR: 6, extra: 7 } as const;

/** As on people, so that a deer and a player are made of the same blocks. */
const S = 1 / 12;

type Point = readonly [number, number, number];
/** Where the joints are, in voxels: the hip above the ground, then each from the hip, and `extra` from the bone that it hangs on. */
interface Joints {
  hip: number;
  neck: Point;
  /** Half the width between the legs, then how far the front and the back pair are from the hip, and how far below it. */
  legs: Point;
  fore: number;
  extra: Point;
  extraOn: 'body' | 'head';
  /** Larger than it is made, so that it can be told from the ground. */
  scale: number;
  /** Everything of it stays within so many metres of its middle, whatever it does. */
  within: number;
}

export const JOINTS: Record<AnimalKind, Joints> = {
  crab: { hip: 2, neck: [0, 1, 2], legs: [2.4, 0.4, -1.4], fore: 1.2, extra: [0, 0, 2.2], extraOn: 'body', scale: 0.95, within: 0.9 },
  hare: { hip: 3, neck: [0, 2.6, 3], legs: [1.1, 0, -2], fore: 2.4, extra: [0, 2.6, 0.2], extraOn: 'head', scale: 0.95, within: 1.15 },
  deer: { hip: 9, neck: [0, 4, 5.2], legs: [1.6, 0.4, -4.6], fore: 4.4, extra: [0, 4.4, -6.2], extraOn: 'body', scale: 0.96, within: 1.9 },
  boar: { hip: 5, neck: [0, 3.6, 5.6], legs: [2.2, 0.4, -4.4], fore: 4.2, extra: [0, 4.6, -6.6], extraOn: 'body', scale: 1.08, within: 1.7 },
};

const EYE = 0x1d1a18;
/** Bristles and fur are not one flat colour, but in patches: single blocks would be noise at this size. */
const coat = (v: Vox, color: number, seed: number, by: number) => v.paint((x, y, z, c) => (c === color && hash2(Math.floor(x / 2) + z, Math.floor(y / 2) + Math.floor(z / 2) * 5, seed) < 0.3 ? shade(c, by) : c));

function deer(m: MeshData, stag: boolean): void {
  const [fur, back, belly, pale, dark] = [0xa5683a, 0x8a5230, 0xd9b98c, 0xf6efe0, 0x3b2a20];
  const body = new Vox(6, 8, 14);
  body.box(1, 1, 1, 4, 5, 12, fur).box(0, 2, 2, 6, 3, 10, fur).box(1, 6, 1, 4, 1, 12, back).box(1, 1, 2, 4, 1, 10, belly);
  coat(body, fur, 3, 0.07);
  // The pale patch around the tail shows when it runs away.
  body.box(1, 2, 0, 4, 4, 1, pale).box(1, 2, 1, 4, 4, 1, pale);
  meshVox(m, body, { size: S, origin: [3, 1.5, 7], bone: Q.body });

  const head = new Vox(8, 16, 11);
  // Neck, leaning forward, then the head on top of it.
  for (let y = 0; y < 6; y++) head.box(2.5, y, 1 + y * 0.5, 3, 1, 3, y < 5 ? fur : back).set(3, y, 4 + Math.round(y * 0.5) - 1, belly);
  head.box(2, 5, 3, 4, 4, 4, fur).box(3, 5, 7, 2, 2, 3, shade(fur, -0.12)).box(3, 5, 9, 2, 2, 1, dark).box(3, 5, 6, 2, 1, 3, belly);
  head.set(2, 7, 6, EYE).set(5, 7, 6, EYE);
  head.box(0, 8, 3, 2, 2, 1, back).box(6, 8, 3, 2, 2, 1, back);
  if (stag) {
    const horn = 0xd8c6a0;
    head.box(2, 9, 4, 1, 4, 1, horn).box(5, 9, 4, 1, 4, 1, horn).box(1, 11, 4, 1, 3, 1, horn).box(6, 11, 4, 1, 3, 1, horn).box(2, 11, 5, 1, 1, 2, horn).box(5, 11, 5, 1, 1, 2, horn).set(0, 13, 4, horn).set(7, 13, 4, horn);
  }
  meshVox(m, head, { size: S, origin: [4, 1, 2.5], bone: Q.head });

  for (const bone of [Q.foreL, Q.foreR, Q.hindL, Q.hindR]) {
    const hind = bone === Q.hindL || bone === Q.hindR;
    const leg = new Vox(2, 10, 4);
    leg.box(0, 5, hind ? 0 : 1, 2, 5, hind ? 4 : 2, fur).box(0, 1, 1, 2, 5, 2, shade(fur, -0.2)).box(0, 0, 1, 2, 1, 2, dark);
    if (!hind) leg.box(0, 6, 1, 2, 4, 3, fur);
    meshVox(m, leg, { size: S, origin: [1, 9.4, 2], bone });
  }
  const tail = new Vox(2, 4, 2);
  tail.box(0, 0, 0, 2, 4, 1, pale).box(0, 0, 1, 2, 4, 1, back);
  meshVox(m, tail, { size: S, origin: [1, 4, 1], bone: Q.extra });
}

function boar(m: MeshData): void {
  const [fur, ridge, dark, snout, tusk] = [0x54402f, 0x2b2220, 0x3a2c23, 0x9a6a58, 0xf2e8cc];
  const body = new Vox(8, 11, 15);
  // Heavy in front, and a crest of bristles along the back that no other animal has.
  body.box(1, 0, 1, 6, 6, 12, fur).box(0, 1, 5, 8, 6, 8, fur).box(1, 6, 3, 6, 2, 9, fur).box(1, 0, 2, 6, 1, 10, dark);
  coat(body, fur, 5, -0.2);
  body.box(3, 7, 1, 2, 1, 3, ridge).box(3, 8, 3, 2, 1, 10, ridge).box(3, 9, 7, 2, 1, 5, ridge).box(3, 6, 0, 2, 2, 1, ridge);
  meshVox(m, body, { size: S, origin: [4, 1.5, 7], bone: Q.body });

  const head = new Vox(9, 9, 12);
  head.box(1.6, 1, 0, 6, 6, 4, fur).box(2, 1, 4, 5, 5, 3, fur).box(3, 1, 7, 3, 3, 3, shade(fur, 0.15)).box(3, 1, 10, 3, 3, 1, snout);
  head.box(4, 6, 0, 1, 2, 4, ridge).box(1, 6, 1, 2, 2, 1, dark).box(6, 6, 1, 2, 2, 1, dark);
  head.set(2, 4, 7, EYE).set(6, 4, 7, EYE);
  // Tusks, larger than life: they say which one this is.
  head.box(2, 1, 8, 1, 1, 2, tusk).box(6, 1, 8, 1, 1, 2, tusk).box(2, 2, 9, 1, 2, 1, tusk).box(6, 2, 9, 1, 2, 1, tusk);
  meshVox(m, head, { size: S, origin: [4.5, 4, 0.5], bone: Q.head });

  for (const bone of [Q.foreL, Q.foreR, Q.hindL, Q.hindR]) {
    const leg = new Vox(2, 6, 3);
    leg.box(0, 2, 0, 2, 4, 3, dark).box(0, 0, 0.5, 2, 2, 2, ridge);
    meshVox(m, leg, { size: S, origin: [1, 5.4, 1.5], bone });
  }
  const tail = new Vox(1, 4, 1);
  tail.box(0, 0, 0, 1, 4, 1, ridge);
  meshVox(m, tail, { size: S, origin: [0.5, 4, 0.5], bone: Q.extra });
}

function hare(m: MeshData): void {
  const [fur, light, pale, dark] = [0xa9855a, 0xc6a67a, 0xf6efe0, 0x2f2620];
  const body = new Vox(4, 6, 8);
  // Low in front and round behind.
  body.box(0, 0, 0, 4, 5, 5, fur).box(0, 0, 5, 4, 4, 2, fur).box(1, 5, 1, 2, 1, 3, fur).box(1, 0, 6, 2, 3, 2, light);
  coat(body, fur, 7, 0.1);
  body.box(1, 2, 0, 2, 2, 1, pale);
  meshVox(m, body, { size: S, origin: [2, 1, 4], bone: Q.body });

  const head = new Vox(4, 4, 5);
  head.box(0, 0, 0, 4, 3, 4, fur).box(1, 0, 4, 2, 2, 1, light).box(1, 3, 0, 2, 1, 2, fur).set(0, 2, 2, EYE).set(3, 2, 2, EYE).set(1, 1, 4, dark);
  meshVox(m, head, { size: S, origin: [2, 0.6, 1], bone: Q.head });

  for (const bone of [Q.foreL, Q.foreR, Q.hindL, Q.hindR]) {
    const hind = bone === Q.hindL || bone === Q.hindR;
    const leg = new Vox(1, 4, 4);
    if (hind) leg.box(0, 0, 0, 1, 1, 4, light).box(0, 1, 0, 1, 3, 3, fur);
    else leg.box(0, 0, 1, 1, 4, 1, light);
    meshVox(m, leg, { size: S, origin: [0.5, 3, 1.5], bone });
  }
  const ears = new Vox(4, 6, 1);
  ears.box(0, 0, 0, 1, 6, 1, light).box(3, 0, 0, 1, 6, 1, light).box(0, 5, 0, 1, 1, 1, dark).box(3, 5, 0, 1, 1, 1, dark);
  meshVox(m, ears, { size: S, origin: [2, 0, 0.5], bone: Q.extra });
}

function crab(m: MeshData): void {
  const [shell, rim, leg, tip] = [0xc9502c, 0xe0723f, 0xa83e24, 0x5a231a];
  const body = new Vox(8, 3, 6);
  body.box(1, 0, 0, 6, 2, 6, shell).box(0, 0, 1, 8, 2, 4, shell).box(1, 2, 1, 6, 1, 4, rim).box(2, 2, 2, 1, 1, 1, shell).box(5, 2, 3, 1, 1, 1, shell);
  meshVox(m, body, { size: S, origin: [4, 0.6, 3], bone: Q.body });

  const eyes = new Vox(4, 2, 1);
  eyes.box(0, 0, 0, 1, 2, 1, rim).box(3, 0, 0, 1, 2, 1, rim).set(0, 1, 0, EYE).set(3, 1, 0, EYE);
  meshVox(m, eyes, { size: S, origin: [2, 0, 0.5], bone: Q.head });

  for (const bone of [Q.foreL, Q.foreR, Q.hindL, Q.hindR]) {
    const left = bone === Q.foreL || bone === Q.hindL;
    const legs = new Vox(4, 3, 3);
    // Two legs to a bone, bent in the knee.
    for (const z of [0, 2]) legs.box(left ? 1 : 0, 2, z, 3, 1, 1, leg).box(left ? 0 : 3, 0, z, 1, 3, 1, leg).set(left ? 0 : 3, 0, z, tip);
    meshVox(m, legs, { size: S, origin: [left ? 3.4 : 0.6, 2.4, 1.5], bone });
  }
  const claws = new Vox(10, 3, 5);
  for (const x of [0, 7]) claws.box(x, 0, 1, 3, 2, 2, shell).box(x, 0, 3, 1, 2, 2, rim).box(x + 2, 0, 3, 1, 2, 2, rim).box(x === 0 ? 2 : 7, 0, 0, 1, 1, 1, leg);
  meshVox(m, claws, { size: S, origin: [5, 0, 0.5], bone: Q.extra });
}

const BUILD: Record<AnimalKind, (m: MeshData, variant: number) => void> = { crab, hare, boar, deer: (m, variant) => deer(m, variant === 0) };
/** One deer in three is a stag. Goes by its id, so that it looks the same after a reload. */
const variantOf = (kind: AnimalKind, id: number) => (kind === 'deer' ? id % 3 : 0);
/** All that there are to make: every kind, and an id for each way that it can look. */
export const ANIMAL_LOOKS: readonly (readonly [AnimalKind, number])[] = [...ANIMAL_KINDS.map((kind) => [kind, 0] as const), ['deer', 1]];

const cache = new Map<string, BufferGeometry>();
export function animalGeometry(kind: AnimalKind, id = 0): BufferGeometry {
  const variant = Math.min(1, variantOf(kind, id));
  const key = kind + variant;
  let g = cache.get(key);
  if (!g) {
    const m = emptyMesh();
    BUILD[kind](m, variant);
    cache.set(key, (g = toGeometry(m, true)));
  }
  return g;
}

/** An animal with its own bones. Shares its geometry with others that look the same. */
export class AnimalFigure {
  readonly mesh: SkinnedMesh;
  readonly bones: Bone[];
  readonly hipHeight: number;

  constructor(kind: AnimalKind, material: Material, id = 0) {
    const j = JOINTS[kind];
    const make = (parent: Bone | null, [x, y, z]: Point) => {
      const b = new Bone();
      b.position.set(x * S, y * S, z * S);
      parent?.add(b);
      return b;
    };
    const root = make(null, [0, j.hip, 0]);
    const body = make(root, [0, 0, 0]);
    const head = make(body, j.neck);
    const [wide, down, back] = j.legs;
    const legs = ([[-wide, j.fore], [wide, j.fore], [-wide, back], [wide, back]] as const).map(([x, z]) => make(root, [x, down, z]));
    const extra = make(j.extraOn === 'head' ? head : body, j.extra);
    this.bones = [root, body, head, ...legs, extra];
    this.hipHeight = j.hip * S;
    this.mesh = new SkinnedMesh(animalGeometry(kind, id), material);
    this.mesh.add(root);
    // As for people: the geometry is written in bone-local space, so every bind matrix is the identity.
    this.mesh.bind(new Skeleton(this.bones, this.bones.map(() => new Matrix4())), new Matrix4());
    this.mesh.receiveShadow = true;
    // Many of them are about outside the picture, and those must cost nothing. The bones move it, so it gets a sphere that always holds it.
    this.mesh.boundingSphere = new Sphere(new Vector3(0, j.within * 0.4, 0), j.within);
    this.mesh.scale.setScalar(j.scale);
  }

  dispose(): void {
    this.mesh.skeleton.dispose();
  }
}
