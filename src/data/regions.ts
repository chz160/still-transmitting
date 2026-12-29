import type { KeptType } from './enemies.ts';
import type { ItemId } from './items.ts';
import type { Region } from './needs.ts';

/** In the order in which the map stores them. The first is also the region of any area that has none. */
export const REGION_IDS = ['coast', 'pinewood', 'fen', 'orchard', 'ridge'] as const satisfies readonly Region[];

export interface RegionDef {
  name: string;
  /** Where something is that is there, inside a sentence. */
  where: string;
  /** What it is the place to go for (GAME_DESIGN section 10). A test holds the map to this. */
  gives: readonly ItemId[];
  /** Who turns up while they only watch, and after how many seconds without anybody. That time holds in every stage: see `data/attention.ts`. */
  kept: { group: readonly KeptType[]; lull: number };
}

export const REGIONS: Record<Region, RegionDef> = {
  coast: { name: 'Wreck Coast', where: 'on the Wreck Coast', gives: ['wood', 'scrap'], kept: { group: ['watcher'], lull: 80 } },
  pinewood: { name: 'Pinewood', where: 'in the Pinewood', gives: ['wood', 'resin', 'herbs', 'leaves'], kept: { group: ['watcher'], lull: 45 } },
  fen: { name: 'Drowned Fen', where: 'in the Drowned Fen', gives: ['fibre', 'herbs', 'dirtyWater'], kept: { group: ['watcher'], lull: 55 } },
  // The expedition's own camp. More of them, and sooner.
  orchard: { name: 'Pale Orchard', where: 'in the Pale Orchard', gives: ['berries', 'scrap'], kept: { group: ['watcher', 'watcher'], lull: 25 } },
  ridge: { name: 'Cinder Ridge', where: 'on Cinder Ridge', gives: ['stone'], kept: { group: ['watcher'], lull: 80 } },
};

/** Nobody comes to the coast for so many seconds of a new game, so that the first lesson is the island and not a fight. */
export const QUIET_START = 240;
/** Nor for so many seconds after somebody has come out from under the ground. Whoever has just got away must be able to look round first. */
export const QUIET_OUT = 60;
/** Another such moment comes only this long after the end of the last one, or whoever goes in and out would never be found. Half a day, so there is one in a night. */
export const QUIET_AGAIN = 240;

/** Nobody new comes after dark while this many are about. */
export const NIGHT_CROWD = 3;
/** One that the player has left this far behind is forgotten, in metres, so that it does not keep others from coming. */
export const LEFT_BEHIND = 45;
