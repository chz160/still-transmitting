import type { BufferGeometry } from 'three';
import { ITEM_IDS, type ItemId } from '../../data/items.ts';
import { emptyMesh, meshVox, shade, toGeometry, Vox } from '../voxel.ts';

const WOOD = 0x8a6a45;
const STONE = 0x9b9d95;
const STEEL = 0xb9c4c9;
const CORD = 0xcbb98c;
const IRON = 0x4a4f55;

/** Models point up from the grip at the origin. */
function make(item: ItemId): [Vox, number] | null {
  const v = new Vox(11, 22, 5);
  const stick = (h: number) => v.box(5, 0, 2, 1, h, 1, WOOD);
  switch (item) {
    case 'club':
      return [stick(6).box(4, 6, 1, 3, 7, 3, shade(WOOD, 0.12)).box(4, 5, 2, 3, 1, 1, CORD), 3];
    case 'stoneAxe':
      return [stick(13).box(5, 9, 1, 5, 4, 3, STONE).box(9, 8, 2, 2, 6, 1, shade(STONE, 0.18)).box(4, 10, 1, 1, 2, 3, CORD), 3];
    case 'stonePick':
    case 'steelPick': {
      const c = item === 'steelPick' ? STEEL : STONE;
      return [stick(13).box(2, 11, 2, 7, 2, 1, c).box(0, 10, 2, 2, 2, 1, shade(c, 0.15)).box(9, 10, 2, 2, 2, 1, shade(c, 0.15)).box(4, 10, 1, 3, 3, 3, item === 'steelPick' ? 0xd8693f : CORD), 3];
    }
    case 'spear':
      return [stick(18).box(4, 17, 2, 3, 2, 1, STONE).box(5, 19, 2, 1, 2, 1, shade(STONE, 0.2)).box(4, 16, 1, 3, 1, 3, CORD), 7];
    case 'bow':
      v.box(5, 0, 2, 1, 4, 1, WOOD).box(6, 4, 2, 1, 3, 1, WOOD).box(7, 7, 2, 1, 5, 1, shade(WOOD, -0.2)).box(6, 12, 2, 1, 3, 1, WOOD).box(5, 15, 2, 1, 4, 1, WOOD).box(4, 1, 2, 1, 17, 1, 0xd9d4c2);
      return [v, 9];
    case 'torch':
      return [stick(10).box(4, 9, 1, 3, 3, 3, 0x5a4a3a).box(4, 12, 1, 3, 2, 3, 0xffb03a, true).set(5, 14, 2, 0xffe08a, true), 3];
    case 'machete':
      return [v.box(5, 0, 2, 1, 4, 1, 0x2d3034).box(4, 4, 2, 3, 1, 1, 0x2d3034).box(5, 5, 2, 2, 11, 1, STEEL).box(7, 8, 2, 1, 7, 1, shade(STEEL, 0.15)), 2];
    case 'decoy':
      return [v.box(3, 3, 0, 5, 6, 5, 0xb9c4c9).box(3, 5, 0, 5, 2, 5, 0xd8693f).box(5, 0, 2, 1, 3, 1, CORD), 1];
    default:
      return null;
  }
}

/** A dented tin on a cord, with what rattles in it showing at the top. Larger than life, like the finds. */
export const tin = (): Vox => new Vox(7, 9, 7).box(1, 0, 1, 5, 6, 5, 0xb9c4c9).box(1, 2, 1, 5, 2, 5, 0xd8693f).box(1, 0, 1, 5, 1, 5, 0x7f8a90).box(2, 6, 2, 3, 1, 3, 0x7f8a90).box(3, 7, 3, 1, 2, 1, CORD).set(4, 8, 3, CORD).set(5, 7, 3, CORD);

let rattles: BufferGeometry | null = null;
export const tinGeometry = (): BufferGeometry => (rattles ??= toGeometry(meshVox(emptyMesh(), tin(), { size: 0.075, origin: [3.5, 0, 3.5] })));

const cache = new Map<ItemId, BufferGeometry | null>();
export function toolGeometry(item: ItemId): BufferGeometry | null {
  let g = cache.get(item);
  if (g === undefined) {
    const m = make(item);
    g = m ? toGeometry(meshVox(emptyMesh(), m[0], { size: 1 / 13, origin: [5.5, m[1], 2.5] })) : null;
    cache.set(item, g);
  }
  return g;
}

/** Hangs from its ring at the origin, as it is carried. */
export const lantern = (): Vox => new Vox(7, 11, 7).box(3, 9, 3, 1, 2, 1, IRON).box(1, 8, 1, 5, 1, 5, IRON).box(2, 3, 2, 3, 5, 3, 0xffe0a0, true)
  .box(1, 3, 1, 1, 5, 1, IRON).box(5, 3, 1, 1, 5, 1, IRON).box(1, 3, 5, 1, 5, 1, IRON).box(5, 3, 5, 1, 5, 1, IRON).box(1, 1, 1, 5, 2, 5, shade(IRON, 0.15)).box(0, 0, 0, 7, 1, 7, IRON);

/** What is found only once has to be known for what it is while it lies there: larger than life, and not in a bundle. */
const FINDS: Partial<Record<ItemId, () => [Vox, number]>> = {
  machete: () => [new Vox(22, 2, 7).box(0, 0, 3, 5, 2, 1, 0x2d3034).box(5, 0, 2, 1, 2, 3, 0x2d3034).box(6, 0, 3, 14, 1, 2, STEEL).box(9, 0, 5, 9, 1, 1, shade(STEEL, 0.15)).box(6, 1, 3, 13, 1, 1, shade(STEEL, 0.3)), 0.055],
  lantern: () => [lantern(), 0.065],
  decoy: () => [tin(), 0.065],
};
const found = new Map<ItemId, BufferGeometry>();

/** Small models for loose items on the ground. */
export function dropGeometry(item: ItemId): BufferGeometry {
  const find = FINDS[item];
  if (find) {
    if (!found.has(item)) {
      const [v, size] = find();
      found.set(item, toGeometry(meshVox(emptyMesh(), v, { size, origin: [v.w / 2, 0, v.d / 2] })));
    }
    return found.get(item)!;
  }
  // A tool looks like itself, whether it was in the hand first or on the ground.
  let g = toolGeometry(item) ?? found.get(item);
  if (g) return g;
  const v = new Vox(9, 6, 9);
  switch (item) {
    case 'wood':
      v.box(0, 0, 2, 9, 2, 2, WOOD).box(0, 0, 5, 9, 2, 2, shade(WOOD, 0.1)).box(1, 2, 3, 8, 2, 2, shade(WOOD, 0.05));
      for (const [y, z] of [[0, 2], [0, 5]] as const) v.box(0, y, z, 1, 2, 2, 0xc7a676).box(8, y, z, 1, 2, 2, 0xc7a676);
      break;
    case 'stone':
      v.box(1, 0, 2, 4, 3, 4, STONE).box(5, 0, 4, 3, 2, 3, shade(STONE, -0.1)).box(2, 3, 3, 2, 1, 2, shade(STONE, 0.12));
      break;
    case 'leaves':
      v.box(1, 0, 1, 6, 1, 6, 0x5d8740).box(2, 1, 3, 5, 1, 4, 0x7aa04c).box(4, 2, 2, 3, 1, 3, 0x5d8740);
      break;
    case 'fibre':
      v.box(1, 0, 3, 7, 2, 3, 0xa3ab62).box(3, 0, 2, 2, 3, 5, CORD);
      break;
    case 'resin':
      v.box(3, 0, 3, 3, 2, 3, 0xe09a2e).box(4, 2, 4, 1, 1, 1, 0xffc861);
      break;
    case 'berries':
      v.box(2, 0, 2, 2, 2, 2, 0xb8323f).box(5, 0, 3, 2, 2, 2, 0xc9434f).box(3, 0, 5, 2, 2, 2, 0xa62835).box(4, 2, 3, 1, 1, 1, 0x4b7440);
      break;
    case 'scrap':
      v.box(1, 0, 1, 5, 1, 4, 0x8f9a9e).box(4, 1, 3, 4, 1, 4, 0xb3643c).box(2, 1, 2, 1, 2, 1, 0xd8693f);
      break;
    default:
      v.box(2, 0, 2, 5, 4, 5, 0xc2a878).box(2, 4, 2, 5, 1, 5, 0xd6bf90).box(4, 0, 2, 1, 5, 5, 0xd8693f);
  }
  g = toGeometry(meshVox(emptyMesh(), v, { size: 0.065, origin: [4.5, 0, 4.5] }));
  found.set(item, g);
  return g;
}

/** Which way a loose thing with this id lies, in radians. */
export const dropTurn = (id: number): number => id * 1.3;

/** Makes each of them, one at a time. What is a tool and also a find has a model for each. */
export const allItemModels: readonly (() => void)[] = [
  ...ITEM_IDS.map((item) => () => void (toolGeometry(item) ?? dropGeometry(item))),
  ...(Object.keys(FINDS) as ItemId[]).filter(make).map((item) => () => void dropGeometry(item)),
  () => void tinGeometry(),
];
