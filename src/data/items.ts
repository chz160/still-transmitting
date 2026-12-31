import type { Barrier } from './places.ts';

/** Everything a survivor can carry. Numbers follow docs/GAME_DESIGN.md section 9. */

export type ItemId =
  // resources
  | 'wood' | 'stone' | 'fibre' | 'leaves' | 'resin' | 'hide' | 'feather' | 'scrap' | 'rope'
  // food and drink
  | 'berries' | 'rawMeat' | 'cookedMeat' | 'driedMeat' | 'dirtyWater' | 'cleanWater' | 'herbTea' | 'stew' | 'herbs' | 'ration'
  // other
  | 'bandage' | 'poultice' | 'arrow' | 'decoy' | 'hideCoat' | 'paddedVest' | 'waterskin' | 'satchel' | 'modulator'
  // the ten tools
  | 'club' | 'stoneAxe' | 'stonePick' | 'spear' | 'bow' | 'torch' | 'machete' | 'steelPick' | 'lantern' | 'filterMask';

export type ItemKind = 'resource' | 'food' | 'medicine' | 'ammo' | 'gadget' | 'worn' | 'tool' | 'story';

/** What it adds to a need or to health. Below 0 it takes that away. */
export interface Consumable {
  hunger?: number;
  thirst?: number;
  warmth?: number;
  health?: number;
  /** Stamina that comes back at once. */
  breath?: number;
  /** Seconds the player is busy while using it. */
  time: number;
}

export interface ToolStats {
  damage: number;
  /** Reach in metres from the player's centre. */
  reach: number;
  /** Seconds for one full swing. */
  swing: number;
  /** Damage per hit to trees. */
  chop?: number;
  /** Damage per hit to rock. */
  mine?: number;
  /** Shoots an arrow instead of swinging. */
  ranged?: boolean;
  /** Light radius while held or worn. */
  light?: number;
  /** Total seconds of use before it is spent. */
  burns?: number;
  /** The barrier that it gets one past. It only has to be in the bag. */
  clears?: Barrier;
}

export interface ItemDef {
  name: string;
  kind: ItemKind;
  stack: number;
  /** One short line for the bag screen. */
  about: string;
  use?: Consumable;
  tool?: ToolStats;
  /** Key gear is never lost for good; see legacy rules. */
  required?: boolean;
}

const R = (name: string, about: string): ItemDef => ({ name, kind: 'resource', stack: 30, about });

export const ITEMS: Record<ItemId, ItemDef> = {
  wood: R('Wood', 'Builds and burns.'),
  stone: R('Stone', 'For tools, walls and fire rings.'),
  fibre: R('Fibre', 'Twist it into rope.'),
  leaves: R('Leaves', 'Roofing, and it catches rain.'),
  resin: R('Resin', 'Sticky pine sap. Burns bright.'),
  hide: R('Hide', 'For warm clothes and bags.'),
  feather: R('Feather', 'Keeps an arrow straight.'),
  scrap: R('Scrap', 'Wire, tin and cable from the wrecks.'),
  rope: R('Rope', 'Holds everything together.'),

  berries: { name: 'Berries', kind: 'food', stack: 10, about: 'A mouthful of sour.', use: { hunger: 10, thirst: 5, time: 0.6 } },
  rawMeat: { name: 'Raw meat', kind: 'food', stack: 10, about: 'Cook it first. It hurts raw.', use: { hunger: 12, health: -12, time: 1 } },
  cookedMeat: { name: 'Cooked meat', kind: 'food', stack: 10, about: 'A proper meal.', use: { hunger: 38, time: 1 } },
  driedMeat: { name: 'Dried meat', kind: 'food', stack: 10, about: 'Filling, but salty. Makes you a little thirsty.', use: { hunger: 50, thirst: -5, time: 0.8 } },
  dirtyWater: { name: 'Dirty water', kind: 'food', stack: 10, about: 'Boil it if you can.', use: { thirst: 25, health: -8, time: 0.8 } },
  cleanWater: { name: 'Clean water', kind: 'food', stack: 10, about: 'Safe to drink.', use: { thirst: 40, time: 0.8 } },
  herbTea: { name: 'Herb tea', kind: 'food', stack: 10, about: 'Warms you and gives you your breath back.', use: { thirst: 35, warmth: 30, health: 8, breath: 100, time: 1 } },
  stew: { name: 'Stew', kind: 'food', stack: 10, about: 'The best meal on this island.', use: { hunger: 60, thirst: 15, warmth: 20, health: 10, time: 1.2 } },
  herbs: { name: 'Herbs', kind: 'food', stack: 10, about: 'For tea, stew and poultices.', use: { hunger: 2, health: 2, time: 0.6 } },
  ration: { name: 'Ration', kind: 'food', stack: 10, about: 'Flotilla issue. Tastes of tin.', use: { hunger: 45, time: 1 } },

  bandage: { name: 'Bandage', kind: 'medicine', stack: 10, about: 'For cuts and bruises.', use: { health: 30, time: 1.6 } },
  poultice: { name: 'Poultice', kind: 'medicine', stack: 10, about: 'Herbs and resin, for deep wounds.', use: { health: 65, time: 1.8 } },
  arrow: { name: 'Arrow', kind: 'ammo', stack: 30, about: 'For the bow. Can often be picked up again.' },
  decoy: { name: 'Decoy', kind: 'gadget', stack: 5, about: 'A rattling tin. Stand still to throw it, or drop it as you walk. They go and look.', use: { time: 0.3 } },
  hideCoat: { name: 'Hide coat', kind: 'worn', stack: 1, about: 'Warm, and keeps off the rain.' },
  paddedVest: { name: 'Padded vest', kind: 'worn', stack: 1, about: 'Takes a quarter off every blow.' },
  waterskin: { name: 'Waterskin', kind: 'worn', stack: 1, about: 'Room for ten drinks instead of three.' },
  satchel: { name: 'Satchel', kind: 'worn', stack: 1, about: 'Room for six more things.' },
  modulator: { name: 'Modulator', kind: 'story', stack: 1, about: 'It gives a signal a voice.', required: true },

  club: { name: 'Driftwood club', kind: 'tool', stack: 1, about: 'Better than fists.', tool: { damage: 14, reach: 1.7, swing: 0.5 } },
  stoneAxe: { name: 'Stone axe', kind: 'tool', stack: 1, about: 'Fells trees.', tool: { damage: 16, reach: 1.7, swing: 0.55, chop: 20 } },
  stonePick: { name: 'Stone pick', kind: 'tool', stack: 1, about: 'Breaks rock.', tool: { damage: 12, reach: 1.7, swing: 0.6, mine: 20 } },
  spear: { name: 'Spear', kind: 'tool', stack: 1, about: 'Keeps them at a distance.', tool: { damage: 22, reach: 2.4, swing: 0.6 } },
  bow: { name: 'Bow', kind: 'tool', stack: 1, about: 'Quiet. Needs arrows.', tool: { damage: 26, reach: 11, swing: 1.3, ranged: true } },
  torch: { name: 'Torch', kind: 'tool', stack: 1, about: 'Light for three minutes.', tool: { damage: 8, reach: 1.6, swing: 0.5, light: 7, burns: 180 } },
  machete: { name: 'Machete', kind: 'tool', stack: 1, about: 'Cuts through choir growth.', required: true, tool: { damage: 30, reach: 1.8, swing: 0.45, chop: 12, clears: 'growth' } },
  steelPick: { name: 'Steel pick', kind: 'tool', stack: 1, about: 'Breaks rubble, and rock twice as fast.', required: true, tool: { damage: 24, reach: 1.8, swing: 0.6, mine: 40, clears: 'rubble' } },
  lantern: { name: 'Lantern', kind: 'tool', stack: 1, about: 'Steady light, with both hands free. Never runs out.', required: true, tool: { damage: 0, reach: 0, swing: 0, light: 8.5 } },
  filterMask: { name: 'Filter mask', kind: 'tool', stack: 1, about: 'Goes on by itself wherever there are spores.', required: true, tool: { damage: 0, reach: 0, swing: 0, clears: 'spores' } },
};

/**
 * What goes into a bag first that has no room for everything, the lowest first. What brings room of its own, key gear and what was in the hand come before all of these. Arrows go with the
 * weapons: a bow is nothing without them.
 */
export const WORTH: Record<ItemKind | 'weapon', number> = { story: 0, weapon: 1, ammo: 1, tool: 2, worn: 3, gadget: 3, medicine: 4, food: 5, resource: 6 };

export const ITEM_IDS = Object.keys(ITEMS) as ItemId[];
export const TOOL_IDS = ITEM_IDS.filter((id) => ITEMS[id].kind === 'tool');
/** Tools that can be chosen as the active weapon. Fists are `null`. */
export const WEAPON_IDS = TOOL_IDS.filter((id) => ITEMS[id].tool!.damage > 0);
export const FISTS: ToolStats = { damage: 6, reach: 1.4, swing: 0.42, chop: 4 };

/** What the quick-item button offers as long as the player has not chosen an item for it. */
export const QUICK = {
  /** Below this much health a bandage comes before food and drink. */
  hurtBelow: 50,
  /** A need above this is left alone, so that a press is not wasted on a player who is fine. */
  needBelow: 90,
  /** Raw meat and dirty water wait until their need is this much worse than one that something harmless would help with. */
  harmful: 50,
  /** But they wait only for something that gives at least this share of what they give. */
  worthwhile: 0.5,
  /** Things that give less are for cooking, not for eating. */
  least: 5,
};

/**
 * Drawing water where it is fresh. One handful at a time, as long as there is room for another drink. `hands` is how far in from the bank they reach.
 */
export const WATER = { item: 'dirtyWater', time: 0.8, reach: 0.9, hands: 0.3 } as const;
