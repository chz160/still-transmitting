import { hash2, noise2 } from '../../sim/world/noise.ts';
import { meshVox, shade, Vox, type MeshData } from '../voxel.ts';

/**
 * What makes each type of Kept recognisable by its outline: a poncho that hides the arms, a radio with a long aerial, a sledgehammer, and
 * growth that has swallowed the person. All of it is what these people were wearing, carrying or sleeping in. Nothing here may look like a
 * costume: no masks, horns, feathers, paint or bones.
 */
export type Gear = 'cape' | 'radio' | 'maul' | 'overgrown' | 'rooted' | 'apron';

export interface GearColors {
  main: number;
  trim: number;
}

const LICHEN = 0x7df0c8;
const SHELF = 0xd3d8c4;
const CRUST = [0xb9c8b4, 0x9fb39c, 0x8aa38c] as const;

interface Bones {
  body: number;
  head: number;
  armL: number;
  armR: number;
}

/** Sizes are in voxels of `size` metres; the origin of the body is at the hips, of the head at the neck, and of an arm at the shoulder. */
export function addGear(m: MeshData, gear: Gear, c: GearColors, size: number, bone: Bones): void {
  switch (gear) {
    case 'cape':
      return cape(m, c, size, bone);
    case 'radio':
      return radio(m, c, size, bone);
    case 'maul':
      return maul(m, c, size, bone);
    case 'overgrown':
      return overgrown(m, size, bone);
    case 'rooted':
      return rooted(m, c, size, bone);
    case 'apron':
      return apron(m, c, size, bone);
  }
}

/** An apron from the chest to the shins, which he has gone on washing, and a wooden spoon as long as an arm. It hangs straight down from the hand, so that a raised arm holds it up. */
function apron(m: MeshData, c: GearColors, size: number, bone: Bones): void {
  const v = new Vox(12, 15, 9);
  v.box(1, 0, 8, 10, 8, 1, c.main).box(2, 8, 8, 8, 5, 1, c.main).box(0, 0, 5, 1, 7, 3, c.main).box(11, 0, 5, 1, 7, 3, c.main);
  // The band round the waist is tied behind, and another goes over the neck. A pocket in front, with a cloth in it.
  v.box(0, 7, 0, 12, 1, 9, shade(c.main, -0.22)).box(1, 7, 1, 10, 1, 7, -1).box(3, 12, 2, 1, 1, 6, c.main).box(8, 12, 2, 1, 1, 6, c.main).box(4, 3, 8, 5, 3, 1, shade(c.main, -0.12)).box(7, 2, 8, 2, 3, 1, 0x8f3f34);
  v.box(1, 0, 8, 10, 1, 1, shade(c.main, -0.12));
  meshVox(m, v, { size, origin: [6, 5, 4.9], bone: bone.body });
  const spoon = new Vox(4, 13, 3);
  spoon.box(1, 4, 1, 1, 9, 1, 0xc08a52).box(0, 0, 1, 3, 4, 1, 0xd29c62).box(0, 1, 1, 3, 2, 2, 0xb9834c);
  meshVox(m, spoon, { size: size * 1.05, origin: [1.5, 20, 0.6], bone: bone.armR });
}

/** Hangs from the shoulders to the thighs, so that the arms only show when they are raised. Plain cloth with a reflective band. */
function cape(m: MeshData, c: GearColors, size: number, bone: Bones): void {
  const v = new Vox(15, 12, 13);
  // Two tiers only. More of them would look like straw instead of cloth.
  v.box(1, 1, 2, 13, 5, 8, c.main).box(2, 6, 2, 11, 4, 8, c.main).box(3, 10, 3, 9, 1, 6, c.main);
  // Open at the sides, shorter behind.
  v.box(1, 1, 5, 1, 3, 2, -1).box(13, 1, 5, 1, 3, 2, -1).box(1, 1, 2, 13, 1, 2, -1);
  v.paint((x, y, z, now) => (y < 6 && (z === 9 || z === 2) && (x === 4 || x === 10) ? shade(c.main, -0.16) : y === 1 || (y === 2 && z < 4) ? c.trim : now));
  v.paint((_x, y, _z, now) => (y === 7 ? 0xd5d6c4 : now));
  v.box(2, 0, 3, 11, 5, 6, -1).box(3, 5, 3, 9, 4, 6, -1);
  // Creeps up from one shoulder.
  for (let y = 4; y < 11; y++) for (let x = 8; x < 15; x++) for (let z = 0; z < 13; z++) if (v.get(x, y, z) >= 0 && noise2(x * 0.45 + z * 0.4, y * 0.45, 9) < 0.3) v.set(x, y, z, hash2(x, y + z, 4) < 0.14 ? LICHEN : CRUST[0], hash2(x, y + z, 4) < 0.14);
  meshVox(m, v, { size, origin: [7.5, 1.4, 6.5], bone: bone.body });
  // The top of the hood, a little higher than the head in it.
  const hood = new Vox(8, 1, 7);
  hood.box(1, 0, 2, 6, 1, 4, c.main);
  meshVox(m, hood, { size, origin: [4, -8.4, 4], bone: bone.head });
}

/** A field radio on the back, with an aerial well above the head. */
function radio(m: MeshData, c: GearColors, size: number, bone: Bones): void {
  const pack = new Vox(10, 32, 6);
  pack.box(1, 0, 0, 8, 10, 4, c.main).box(1, 9, 0, 8, 1, 4, shade(c.main, 0.14)).box(2, 3, 0, 6, 1, 1, shade(c.main, -0.3)).box(0, 1, 1, 1, 6, 2, shade(c.main, -0.2)).box(9, 1, 1, 1, 6, 2, shade(c.main, -0.2));
  pack.box(1, 0, 4, 2, 10, 2, c.trim).box(7, 0, 4, 2, 10, 2, c.trim);
  // Two voxels wide where it starts, or it would be lost on a phone.
  pack.box(7, 10, 1, 2, 9, 2, 0x25282c).box(7, 19, 1, 1, 11, 1, 0x3a3f44).box(6, 24, 1, 3, 1, 1, 0x3a3f44).box(7, 30, 1, 1, 1, 1, 0xffb04a, true);
  pack.set(3, 7, 0, 0xffb04a, true);
  meshVox(m, pack, { size, origin: [5, 1, 9], bone: bone.body });
  // Ear cups and a microphone in front of the mouth, bigger than life.
  const set = new Vox(12, 9, 9);
  set.box(0, 2, 2, 2, 4, 4, 0x25282c).box(10, 2, 2, 2, 4, 4, 0x25282c).box(1, 6, 3, 1, 2, 2, 0x3a3f44).box(10, 6, 3, 1, 2, 2, 0x3a3f44).box(1, 8, 3, 10, 1, 2, 0x3a3f44);
  set.box(0, 1, 4, 1, 1, 4, 0x3a3f44).box(0, 0, 7, 4, 2, 2, 0x25282c);
  meshVox(m, set, { size, origin: [6, 0.4, 4], bone: bone.head });
}

/** Two hands' worth of hammer in the right hand. It hangs forward and down, so that a raised arm holds it straight up. */
function maul(m: MeshData, c: GearColors, size: number, bone: Bones): void {
  const v = new Vox(9, 20, 22);
  for (let i = 0; i < 12; i++) v.box(4, 17 - Math.floor(i * 0.42), 1 + i, 1, 1, 1, 0x9a774d);
  // The head lies across, painted once, with the faces worn bright.
  v.box(1, 10, 12, 7, 5, 5, 0x9c4a33).box(0, 10, 12, 2, 5, 5, 0xa3adb1).box(7, 10, 12, 2, 5, 5, 0xa3adb1);
  meshVox(m, v, { size, origin: [4.5, 25, 2.5], bone: bone.armR });
  // Rope over one shoulder, and pads on both.
  const rope = new Vox(18, 14, 13);
  for (let i = 0; i < 9; i++) rope.box(4 + i, 11 - i, 10, 2, 1, 1, c.trim).box(4 + i, 11 - i, 2, 2, 1, 1, c.trim);
  rope.box(1, 11, 3, 4, 2, 7, c.main).box(13, 11, 3, 4, 2, 7, c.main);
  meshVox(m, rope, { size, origin: [9, 3, 6.5], bone: bone.body });
}

/** Lumps and shelves, the way fungus takes a stump: heavy on one side, nothing pointed. The face is under it. */
function overgrown(m: MeshData, size: number, bone: Bones): void {
  // In patches, not block by block, which would flicker at this size.
  const crust = (x: number, y: number, z: number) => CRUST[Math.min(2, Math.floor(noise2(x * 0.5 + z * 0.4, y * 0.5 + z * 0.3, 21) * 3.4))]!;
  const sprinkle = (v: Vox, part: number, seed: number) => {
    for (let z = 0; z < v.d; z++) {
      for (let y = 0; y < v.h; y++) {
        for (let x = 0; x < v.w; x++) {
          const open = v.get(x, y + 1, z) < 0 || v.get(x, y, z + 1) < 0 || v.get(x, y, z - 1) < 0 || v.get(x + 1, y, z) < 0 || v.get(x - 1, y, z) < 0;
          if (v.get(x, y, z) >= 0 && open && noise2(x * 0.7 + z * 0.3, y * 0.7 + z * 0.5, seed) < part) v.set(x, y, z, LICHEN, true);
        }
      }
    }
  };
  // Coarser than people are, so that it reads as lumps and not as noise.
  const big = size * 1.75;
  const back = new Vox(13, 10, 9);
  back.blob(8.5, 6, 3.5, 4, 3.8, 3.2, crust).blob(4, 4.5, 3, 2.6, 2.6, 2.4, crust).blob(11, 3.5, 5, 1.8, 2, 2, crust);
  // Shelves down the back and side.
  back.box(4, 3, 0, 6, 1, 2, SHELF).box(9, 6, 0, 4, 1, 4, SHELF);
  sprinkle(back, 0.2, 5);
  meshVox(m, back, { size: big, origin: [6.5, 0.4, 5.6], bone: bone.body });
  const head = new Vox(9, 8, 8);
  head.blob(4.6, 4.2, 3.4, 3.2, 3, 3.1, crust).blob(6.6, 3, 4.4, 2, 2, 2.2, crust).box(6, 5, 2, 3, 1, 3, SHELF);
  // The mouth and chin are all that is left to see.
  head.box(2, 0, 5, 4, 2, 3, -1);
  sprinkle(head, 0.2, 8);
  meshVox(m, head, { size: big, origin: [4.4, 0, 3.5], bone: bone.head });
  const shoulder = new Vox(5, 5, 5);
  shoulder.blob(2.5, 2.5, 2.5, 1.9, 2.3, 1.9, crust);
  sprinkle(shoulder, 0.2, 13);
  meshVox(m, shoulder, { size: big, origin: [2.2, 3.4, 2.5], bone: bone.armR });
  // Threads hang from the hands almost to the ground.
  for (const b of [bone.armL, bone.armR]) {
    const threads = new Vox(3, 7, 3);
    for (const [x, z, n] of [[0, 1, 4], [2, 0, 6], [1, 2, 5]] as const) threads.box(x, 7 - n, z, 1, n, 1, CRUST[(x + z) % 3]!);
    meshVox(m, threads, { size, origin: [1.5, 14.5, 1.5], bone: b });
  }
}

/**
 * An engineer at work, with the root of the beacon grown in at one shoulder and out at the hand: a belt with his tools and a coil of cable are his, the arm as thick as a leg is the root's. So the arm
 * that he strikes with can be told from the other one at any size.
 */
function rooted(m: MeshData, c: GearColors, size: number, bone: Bones): void {
  const bark = (x: number, y: number, z: number) => shade(0x5a4038, (hash2(x >> 1, (y >> 1) + (z >> 1) * 5, 141) - 0.45) * 0.32);
  // The arm, from the shoulder to a fist of knuckles below the hand. What shines runs down it in one line.
  const arm = new Vox(9, 17, 9);
  for (let y = 0; y < 17; y++) {
    const [ox, oz, r] = [4.5 + Math.sin(y * 0.55) * 0.7, 4.5 + Math.cos(y * 0.6) * 0.6, y < 4 ? 3.6 - Math.abs(y - 1.6) * 0.35 : y > 12 ? 3.3 : 2.5];
    for (let x = 0; x < 9; x++) for (let z = 0; z < 9; z++) if (Math.hypot(x + 0.5 - ox, z + 0.5 - oz) < r) arm.set(x, y, z, bark(x, y, z));
    for (const z of [8, 7, 6]) if (arm.get(Math.round(ox) - 1, y, z) >= 0) { if (y % 4 !== 3) arm.set(Math.round(ox) - 1, y, z, 0xffb648, true); break; }
  }
  meshVox(m, arm, { size, origin: [4.2, 14.6, 4.5], bone: bone.armR });
  // Over the shoulder and down the back, where it came in.
  const back = new Vox(18, 16, 9);
  for (let i = 0; i < 14; i++) back.box(15 - i, 13 - Math.round(i * 0.75), i < 4 ? 3 : 1, 3, 3, 3, bark(i, i, 2)).box(12 - (i >> 1), 12 - i, 0, 2, 2, 2, bark(i, 3, i));
  for (const [x, y] of [[12, 10], [8, 6], [5, 4]] as const) back.set(x, y, 0, 0xffb648, true);
  meshVox(m, back, { size, origin: [9, 1.5, 8.6], bone: bone.body });
  // His own: pouches, a spanner, and cable over the other shoulder.
  const belt = new Vox(16, 9, 13);
  belt.box(1, 2, 1, 14, 2, 11, 0x2d2a26).box(3, 0, 11, 3, 3, 2, 0x6b4d2e).box(7, 1, 11, 2, 2, 2, c.main).box(10, 0, 11, 3, 3, 2, 0x6b4d2e).box(0, 0, 4, 1, 5, 1, 0xaeb7ba).box(0, 5, 3, 1, 2, 3, 0xaeb7ba);
  belt.box(2, 3, 2, 12, 1, 9, -1);
  meshVox(m, belt, { size, origin: [8, 1.6, 6.5], bone: bone.body });
  const coil = new Vox(4, 11, 11);
  for (let y = 0; y < 11; y++) for (let z = 0; z < 11; z++) { const r = Math.hypot(y - 5, z - 5); if (r > 3.2 && r < 5.5) coil.box(0, y, z, 3, 1, 1, (y + z) % 5 ? 0x23282b : 0xb5502f); }
  meshVox(m, coil, { size, origin: [10, -1, 5.5], bone: bone.body });
}
