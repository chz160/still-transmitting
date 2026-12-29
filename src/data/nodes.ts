import type { ItemId } from './items.ts';
import type { Barrier } from './places.ts';

/** Things that stand on the map and can be gathered. One per tile. */
export type NodeKind =
  | 'pine' | 'birch' | 'deadTree' | 'paleTree' | 'driftwood' | 'boulder' | 'stones' | 'bush' | 'fern' | 'reeds' | 'herb' | 'crate' | 'wreckage'
  | 'cellDoor' | 'growth' | 'rubble' | 'spores' | 'mouthGrowth' | 'mouthRubble';

/**
 * `force` breaks open what is locked. It needs no tool, and none makes it quicker. `cut` and `break` clear a barrier for good, with its key gear and with nothing else. `pass` is never
 * done: whoever has the key gear walks through, and the others are told why they cannot.
 */
export type Harvest = 'chop' | 'mine' | 'gather' | 'open' | 'force' | 'cut' | 'break' | 'pass';

export interface NodeDef {
  name: string;
  harvest: Harvest;
  /** Hit points for chop and mine, and strokes for force, cut and break. Gather and open take one action. */
  hp: number;
  /** Collision radius; 0 means the player walks through it. */
  radius: number;
  blocksSight: boolean;
  drops: { item: ItemId; min: number; max: number; chance?: number }[];
  /** Days until it is back. Never for a barrier that was cleared. */
  regrowDays: number;
  /** What it takes the key gear for. */
  barrier?: Barrier;
}

export const NODES: Record<NodeKind, NodeDef> = {
  pine: { name: 'Pine', harvest: 'chop', hp: 100, radius: 0.36, blocksSight: true, regrowDays: 5, drops: [{ item: 'wood', min: 4, max: 5 }, { item: 'resin', min: 1, max: 1, chance: 0.45 }, { item: 'leaves', min: 1, max: 2 }] },
  birch: { name: 'Birch', harvest: 'chop', hp: 80, radius: 0.3, blocksSight: true, regrowDays: 5, drops: [{ item: 'wood', min: 3, max: 4 }, { item: 'leaves', min: 2, max: 3 }] },
  deadTree: { name: 'Dead tree', harvest: 'chop', hp: 60, radius: 0.3, blocksSight: false, regrowDays: 5, drops: [{ item: 'wood', min: 3, max: 3 }] },
  paleTree: { name: 'Pale tree', harvest: 'chop', hp: 80, radius: 0.32, blocksSight: true, regrowDays: 5, drops: [{ item: 'wood', min: 3, max: 4 }, { item: 'berries', min: 1, max: 2, chance: 0.6 }] },
  driftwood: { name: 'Driftwood', harvest: 'gather', hp: 1, radius: 0, blocksSight: false, regrowDays: 1, drops: [{ item: 'wood', min: 2, max: 3 }, { item: 'feather', min: 1, max: 2, chance: 0.3 }] },
  boulder: { name: 'Boulder', harvest: 'mine', hp: 100, radius: 0.48, blocksSight: true, regrowDays: 6, drops: [{ item: 'stone', min: 5, max: 7 }] },
  stones: { name: 'Loose stones', harvest: 'gather', hp: 1, radius: 0, blocksSight: false, regrowDays: 1.5, drops: [{ item: 'stone', min: 2, max: 3 }] },
  bush: { name: 'Berry bush', harvest: 'gather', hp: 1, radius: 0.25, blocksSight: false, regrowDays: 1.5, drops: [{ item: 'berries', min: 2, max: 3 }, { item: 'leaves', min: 1, max: 1 }] },
  fern: { name: 'Fern', harvest: 'gather', hp: 1, radius: 0, blocksSight: false, regrowDays: 1.5, drops: [{ item: 'leaves', min: 2, max: 3 }, { item: 'fibre', min: 1, max: 1 }] },
  reeds: { name: 'Reeds', harvest: 'gather', hp: 1, radius: 0, blocksSight: false, regrowDays: 1.5, drops: [{ item: 'fibre', min: 3, max: 4 }, { item: 'feather', min: 1, max: 1, chance: 0.35 }] },
  herb: { name: 'Herbs', harvest: 'gather', hp: 1, radius: 0, blocksSight: false, regrowDays: 1.5, drops: [{ item: 'herbs', min: 1, max: 2 }] },
  crate: { name: 'Crate', harvest: 'open', hp: 1, radius: 0.42, blocksSight: false, regrowDays: 8, drops: [{ item: 'scrap', min: 2, max: 3 }, { item: 'ration', min: 1, max: 1, chance: 0.6 }, { item: 'bandage', min: 1, max: 1, chance: 0.4 }, { item: 'cleanWater', min: 1, max: 1, chance: 0.5 }, { item: 'rope', min: 1, max: 1, chance: 0.5 }] },
  // Scrap that does not come out of a box, so that no recipe can end up waiting for eight days.
  wreckage: { name: 'Wreckage', harvest: 'gather', hp: 1, radius: 0, blocksSight: false, regrowDays: 3, drops: [{ item: 'scrap', min: 1, max: 1 }, { item: 'wood', min: 1, max: 1, chance: 0.5 }] },
  // Only in caves. As wide as the gap that it closes. The Kept put it right again, but never before it is needed: `capture.ts` does not wait for that.
  cellDoor: { name: 'Door', harvest: 'force', hp: 7, radius: 0.5, blocksSight: true, regrowDays: 3, drops: [] },
  // The barriers (GAME_DESIGN section 10). The first three close a gap in a cave, the others its mouth. They give nothing: what is behind them is enough.
  growth: { name: 'Choir growth', harvest: 'cut', hp: 5, radius: 0.5, blocksSight: true, regrowDays: Infinity, drops: [], barrier: 'growth' },
  rubble: { name: 'Rubble', harvest: 'break', hp: 6, radius: 0.5, blocksSight: true, regrowDays: Infinity, drops: [], barrier: 'rubble' },
  spores: { name: 'Spores', harvest: 'pass', hp: 1, radius: 0.5, blocksSight: false, regrowDays: Infinity, drops: [], barrier: 'spores' },
  mouthGrowth: { name: 'Choir growth', harvest: 'cut', hp: 6, radius: 0.5, blocksSight: true, regrowDays: Infinity, drops: [], barrier: 'growth' },
  mouthRubble: { name: 'Rubble', harvest: 'break', hp: 7, radius: 0.5, blocksSight: true, regrowDays: Infinity, drops: [], barrier: 'rubble' },
};

/** What fills the mouth of a cave. Spores do not: they are in the air there. */
export const MOUTH_NODES: Partial<Record<Barrier, NodeKind>> = { growth: 'mouthGrowth', rubble: 'mouthRubble' };

/** Work that goes on stroke by stroke, until what is there gives way. The rest is taken in one go. */
export const isStroke = (kind: string): kind is 'chop' | 'mine' | 'force' | 'cut' | 'break' => STROKES.has(kind);
const STROKES: ReadonlySet<string> = new Set<Harvest>(['chop', 'mine', 'force', 'cut', 'break']);
