import type { KeptType } from './enemies.ts';
import type { ItemId } from './items.ts';
import type { Region } from './needs.ts';

/** In the order in which the map stores them. The first is also the region of any area that has none. */
export const REGION_IDS = ['coast', 'pinewood', 'fen', 'orchard', 'ridge'] as const satisfies readonly Region[];

export interface RegionDef {
  name: string;
  /** What it is the place to go for (GAME_DESIGN section 10). A test holds the map to this. */
  gives: readonly ItemId[];
  /** Until attention decides (#18): who turns up, and after how many seconds without anybody. */
  kept: { group: readonly KeptType[]; lull: number };
}

export const REGIONS: Record<Region, RegionDef> = {
  coast: { name: 'Wreck Coast', gives: ['wood', 'scrap'], kept: { group: ['watcher'], lull: 80 } },
  pinewood: { name: 'Pinewood', gives: ['wood', 'resin', 'herbs', 'leaves'], kept: { group: ['watcher'], lull: 45 } },
  fen: { name: 'Drowned Fen', gives: ['fibre', 'herbs', 'dirtyWater'], kept: { group: ['watcher'], lull: 55 } },
  // The expedition's own camp. More of them, and sooner.
  orchard: { name: 'Pale Orchard', gives: ['berries', 'scrap'], kept: { group: ['watcher', 'watcher'], lull: 25 } },
  ridge: { name: 'Cinder Ridge', gives: ['stone'], kept: { group: ['watcher'], lull: 80 } },
};

/** Nobody comes to the coast for so many seconds of a new game, so that the first lesson is the island and not a fight. */
export const QUIET_START = 240;

/** Who comes after dark whatever the region, in seconds of the day, and from which day on. No Hollows: those stay in the caves. */
export const NIGHT_VISITS: readonly { at: number; from: number; types: readonly KeptType[] }[] = [
  { at: 345, from: 1, types: ['watcher'] },
  { at: 395, from: 2, types: ['caller', 'watcher'] },
  { at: 430, from: 3, types: ['breaker', 'watcher'] },
];
/** Nobody new comes while this many are about. */
export const NIGHT_CROWD = 3;
/** One that the player has left this far behind is forgotten, in metres, so that it does not keep others from coming. */
export const LEFT_BEHIND = 45;
