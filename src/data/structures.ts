import { ANIMALS } from './animals.ts';
import type { ItemId } from './items.ts';
import { TIME } from './light.ts';

/** Everything that a survivor can build. Numbers follow docs/GAME_DESIGN.md section 8. */

export type StructureKind =
  | 'campfire' | 'shelter' | 'wall' | 'stoneWall' | 'gate' | 'storage' | 'spikeTrap' | 'snare' | 'collector' | 'dryingRack' | 'workbench' | 'standingTorch';

export interface StructureDef {
  name: string;
  /** One short line for the bag screen. */
  about: string;
  /** Tiles along x and y before it is turned. */
  size: readonly [number, number];
  cost: Partial<Record<ItemId, number>>;
  hp: number;
  /** Whom it stops once it stands. What has to be stepped on to work stops nobody. */
  blocks: 'all' | 'kept' | 'none';
  /** Too tall to see, shoot or strike over. */
  tall: boolean;
  /** Built in rows, so whoever has marked one out goes on with the next. */
  row?: true;
  /** One person could carry it, so it can be put somewhere else within the base. What is not marked like this holds the base in its place. */
  movable?: true;
}

export const STRUCTURES: Record<StructureKind, StructureDef> = {
  campfire: { name: 'Campfire', about: 'Light, warmth and cooking. Burns wood.', size: [1, 1], cost: { wood: 4, stone: 3 }, hp: 40, blocks: 'all', tall: false },
  shelter: { name: 'Shelter', about: 'A dry place to sleep.', size: [2, 2], cost: { wood: 10, leaves: 6, rope: 2 }, hp: 120, blocks: 'all', tall: true },
  wall: { name: 'Wall', about: 'Keeps them out for a while.', size: [1, 1], cost: { wood: 4 }, hp: 160, blocks: 'all', tall: true, row: true },
  stoneWall: { name: 'Stone wall', about: 'Keeps them out for longer.', size: [1, 1], cost: { wood: 3, stone: 6 }, hp: 380, blocks: 'all', tall: true, row: true },
  gate: { name: 'Gate', about: 'Opens for you and nobody else.', size: [1, 1], cost: { wood: 5, rope: 1 }, hp: 180, blocks: 'kept', tall: true },
  storage: { name: 'Storage box', about: 'Room for sixteen stacks.', size: [1, 1], cost: { wood: 8 }, hp: 100, blocks: 'all', tall: false, movable: true },
  spikeTrap: { name: 'Spike trap', about: 'Hurts what steps on it, five times.', size: [1, 1], cost: { wood: 4, rope: 2 }, hp: 60, blocks: 'none', tall: false, row: true },
  snare: { name: 'Snare', about: 'Catches a hare if you give it time, five times.', size: [1, 1], cost: { wood: 2, rope: 1 }, hp: 30, blocks: 'none', tall: false, movable: true },
  collector: { name: 'Water collector', about: 'Clean water, drop by drop.', size: [1, 1], cost: { wood: 5, leaves: 3 }, hp: 60, blocks: 'all', tall: false, movable: true },
  dryingRack: { name: 'Drying rack', about: 'Dries three pieces of meat.', size: [1, 1], cost: { wood: 5, rope: 1 }, hp: 60, blocks: 'all', tall: false, movable: true },
  workbench: { name: 'Workbench', about: 'For things that hands alone cannot make.', size: [1, 1], cost: { wood: 8, stone: 4 }, hp: 120, blocks: 'all', tall: false, movable: true },
  standingTorch: { name: 'Standing torch', about: 'Burns through the night.', size: [1, 1], cost: { wood: 2, resin: 1 }, hp: 40, blocks: 'all', tall: false, movable: true },
};

export const STRUCTURE_IDS = Object.keys(STRUCTURES) as StructureKind[];

/** What a gate stands in line with. */
export const FENCES: ReadonlySet<StructureKind> = new Set<StructureKind>(['wall', 'stoneWall', 'gate']);

export const BUILD = {
  /** How far the hands reach, from the player's middle to the edge of a piece, in metres. */
  reach: 1.15,
  /** How far away a piece may be placed or taken down. */
  placeReach: 3.5,
  /** Seconds for one material, one armful of fuel, or one thing taken out. */
  time: 0.35,
  /** Part of the materials that a finished piece gives back. */
  back: 0.5,
  /** A gate stands open while the player is this near to it, beyond their own width. */
  ajar: 0.15,
  /** Nothing may be built this near to a cave mouth or a landing point, in metres: whoever comes out there needs room to stand and to get away. */
  keepFree: 4,
  /** Trees do not grow back within this many metres of a finished piece. */
  clearing: 6,
};

/** Marking out and taking down, with the outline that goes ahead of the player. Metres and seconds. */
export const PLACING = {
  /** How far past the edge of a tile the player has to aim before the outline moves on. Keeps it still while a thumb wavers. */
  steady: 0.12,
  /** It makes room for a fight when a Kept in a fight is this near, or any other. It comes back after so long without either. */
  fight: 8,
  near: 5,
  calm: 2.5,
  /** Buttons that have just changed under a thumb wait this long, except Dodge. */
  settle: 0.5,
  /** What is to be taken down is no farther than this from where the player looks. */
  clearWithin: 0.9,
  /** How long to hold the button for taking down something that has materials in it, and something finished. */
  hold: 0.5,
  holdDone: 1,
  /** How long it says why a gate cannot be turned, unless the outline moves on before. */
  says: 3,
};

/** Seconds that a piece of wood burns in a campfire, how many it holds, and how many are in it when it is finished. It is offered more below `low`. */
export const FIRE = { fuel: 'wood', burns: 90, holds: 5, first: 1, low: 90 } as const;

/** A standing torch burns until first light, whenever it was lit. */
export const POLE = { fuel: 'wood' } as const;

/** Stacks in a storage box. */
export const BOX = 16;

/**
 * Each use wears a trap by its share of the health. A worn-out one stays where it is and can be repaired. `rearm` is in seconds. One step is to bring
 * nobody down and to send no fighter off, or a raid is over as soon as its Caller sets a foot on one (`tests/sim/siege.test.ts`).
 */
export const SPIKES = { damage: 30, uses: 5, rearm: 1.2 };

/** Seconds between two tries, and what is in it then: what a hare gives. Every hare wears it, as a foot does the spikes. */
export const SNARE = { every: TIME.day / 2, chance: 0.4, uses: 5, ...ANIMALS.hare.drops[0]! };

/** How often each trap works before it has to be repaired. */
export const USES: Partial<Record<StructureKind, number>> = { spikeTrap: SPIKES.uses, snare: SNARE.uses };

/** Seconds for one water. */
export const COLLECTOR = { item: 'cleanWater', every: 60, inRain: 8, holds: 5 } as const;

export const RACK = { from: 'rawMeat', to: 'driedMeat', seconds: 120, holds: 3 } as const;

/** How near one has to be to a shelter to be under its roof, in metres from its edge. */
export const ROOF = 1;
