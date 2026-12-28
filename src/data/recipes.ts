import type { ItemId } from './items.ts';

/** What has to stand near the player for some recipes. */
export type Station = 'workbench' | 'fire' | 'dryingRack';

export type RecipeId =
  // by hand
  | 'rope' | 'club' | 'stoneAxe' | 'stonePick' | 'spear' | 'bow' | 'arrows' | 'torch' | 'bandage' | 'waterskin' | 'decoy'
  // at a station
  | 'poultice' | 'hideCoat' | 'paddedVest' | 'satchel' | 'cookedMeat' | 'cleanWater' | 'herbTea' | 'stew' | 'driedMeat';

export interface RecipeDef {
  makes: ItemId;
  n: number;
  needs: Partial<Record<ItemId, number>>;
  /** None means that hands are enough. */
  station?: Station;
  /** The result is of no use without this. */
  goesWith?: ItemId;
}

/**
 * The twenty recipes of GAME_DESIGN section 9, in the order in which they are listed there. The costs are set so that the first axe or pick is
 * a couple of minutes' work for a new player: some two pieces of driftwood, three heaps of stones and two clumps of reeds.
 */
export const RECIPES: Record<RecipeId, RecipeDef> = {
  rope: { makes: 'rope', n: 1, needs: { fibre: 4 } },
  club: { makes: 'club', n: 1, needs: { wood: 5 } },
  stoneAxe: { makes: 'stoneAxe', n: 1, needs: { wood: 4, stone: 6, rope: 2 } },
  stonePick: { makes: 'stonePick', n: 1, needs: { wood: 4, stone: 8, rope: 2 } },
  spear: { makes: 'spear', n: 1, needs: { wood: 6, stone: 3, rope: 2 } },
  bow: { makes: 'bow', n: 1, needs: { wood: 6, resin: 2, rope: 3 } },
  arrows: { makes: 'arrow', n: 5, needs: { wood: 2, stone: 1, feather: 2 }, goesWith: 'bow' },
  torch: { makes: 'torch', n: 1, needs: { wood: 2, resin: 1 } },
  bandage: { makes: 'bandage', n: 1, needs: { fibre: 3, leaves: 2 } },
  waterskin: { makes: 'waterskin', n: 1, needs: { hide: 2, rope: 1 } },
  decoy: { makes: 'decoy', n: 1, needs: { scrap: 2, rope: 1 } },

  poultice: { makes: 'poultice', n: 1, needs: { herbs: 3, resin: 1, leaves: 2 }, station: 'workbench' },
  hideCoat: { makes: 'hideCoat', n: 1, needs: { hide: 5, rope: 2 }, station: 'workbench' },
  paddedVest: { makes: 'paddedVest', n: 1, needs: { hide: 3, scrap: 4, rope: 2 }, station: 'workbench' },
  satchel: { makes: 'satchel', n: 1, needs: { hide: 4, rope: 2 }, station: 'workbench' },

  cookedMeat: { makes: 'cookedMeat', n: 1, needs: { rawMeat: 1 }, station: 'fire' },
  cleanWater: { makes: 'cleanWater', n: 1, needs: { dirtyWater: 1 }, station: 'fire' },
  herbTea: { makes: 'herbTea', n: 1, needs: { cleanWater: 1, herbs: 2 }, station: 'fire' },
  stew: { makes: 'stew', n: 1, needs: { rawMeat: 1, cleanWater: 1, herbs: 1 }, station: 'fire' },

  driedMeat: { makes: 'driedMeat', n: 1, needs: { rawMeat: 1 }, station: 'dryingRack' },
};

export const RECIPE_IDS = Object.keys(RECIPES) as RecipeId[];

/** How near a station has to be, in metres. */
export const STATION_REACH = 3;

/**
 * Where things will come from that no node, water or recipe gives yet, with the GitHub issue that brings the source. The entry goes when the
 * source is there. A test fails if an item has neither, or both, but it only knows those three kinds of source: whoever adds another kind, such as
 * animals or caves, adds it to `given` in tests/sim/crafting.test.ts as well.
 */
export const AWAITED: Partial<Record<ItemId, { from: string; issue: number }>> = {
  // A snare gives a little already, but only to someone who can wait for days.
  rawMeat: { from: 'crabs, hares, deer and boars', issue: 26 },
  hide: { from: 'deer and boars', issue: 26 },
  machete: { from: 'the Tidewell', issue: 24 },
  lantern: { from: 'the Tidewell', issue: 24 },
  steelPick: { from: 'the Rootcellar', issue: 25 },
  filterMask: { from: 'the Sump', issue: 25 },
  modulator: { from: 'the Sump', issue: 25 },
};
