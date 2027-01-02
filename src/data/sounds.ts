import type { G } from '../sim/world/area.ts';
import type { AnimalKind } from './animals.ts';
import type { MarkLook, SoundName } from './cues.ts';
import type { ItemId } from './items.ts';
import type { NodeKind } from './nodes.ts';
import { SUMP } from './puzzles.ts';
import type { StructureKind } from './structures.ts';
import type { Weather } from './weather.ts';

/** What things sound like and how loud. How each sound is made is in `audio/recipes.ts`. Times are seconds, distances metres. */

/** The three that have a volume of their own. */
export const BUSES = ['effects', 'music', 'ambience'] as const;
export type Bus = (typeof BUSES)[number];
/** Steps on the volume page, 0 is off. The ear takes the square of them for even steps. */
export const VOLUME = { most: 10, first: { effects: 8, music: 7, ambience: 7 } satisfies Record<Bus, number>, step: 1 };

/**
 * Pieces of sound that take the place of the plain one where it is known what is struck, trodden on or used. The first of two is the tool, the second
 * the material, so that every tool sounds different on everything without a recipe for each pair.
 */
export const PARTS = [
  'step/sand', 'step/shingle', 'step/grass', 'step/litter', 'step/mud', 'step/rock', 'step/ash', 'step/earth', 'step/wood', 'step/water', 'step/cave', 'step/growth', 'step/roots',
  'with/hands', 'with/club', 'with/stone', 'with/steel', 'with/point', 'with/arrow', 'with/hammer',
  'on/wood', 'on/dry', 'on/rock', 'on/planks', 'on/boughs', 'on/gear', 'on/hide', 'on/shell', 'on/growth',
  'take/leaves', 'take/reeds', 'take/wood', 'take/stones', 'take/metal', 'take/crate',
  'break/rock', 'break/planks', 'break/apart', 'break/growth',
  'get/wood', 'get/stone', 'get/metal', 'get/soft', 'get/food',
  'fire/light', 'fire/feed', 'water/fill', 'use/drink', 'use/bind', 'use/make',
  'ui/open', 'ui/close', 'ui/no',
] as const;
export type Part = (typeof PARTS)[number];

/** The sound of a step on each kind of ground. Nobody can walk where the water is deep: it is only heard as the sea. */
export const GROUND_STEPS: Record<keyof typeof G, Part> = {
  deep: 'step/water', shallow: 'step/water', sand: 'step/sand', dune: 'step/sand', shingle: 'step/shingle', cinder: 'step/shingle', grass: 'step/grass', sedge: 'step/grass',
  forest: 'step/litter', mud: 'step/mud', rock: 'step/rock', wall: 'step/rock', ash: 'step/ash', pale: 'step/ash', path: 'step/earth', plank: 'step/wood', cave: 'step/cave', growth: 'step/growth',
  roots: 'step/roots', chill: 'step/water', pores: 'step/growth',
};

/** All that a step can sound like. Only the player's own are made of these; those of others are `tread` and `charge`. */
export const FEET: ReadonlySet<Part> = new Set(Object.values(GROUND_STEPS));

/** What a blow with each thing sounds like. Whatever is missing here is no tool. */
export const TOOL_PARTS: Partial<Record<ItemId, Part>> = {
  club: 'with/club', torch: 'with/club', stoneAxe: 'with/stone', stonePick: 'with/stone', spear: 'with/point', bow: 'with/arrow', machete: 'with/steel', steelPick: 'with/steel',
};
/** The pitch of a stroke through the air. Light things are higher. */
export const SWING_RATES: Partial<Record<ItemId, number>> = { club: 0.8, torch: 0.9, stoneAxe: 0.85, stonePick: 0.75, spear: 1.3, machete: 1.45, steelPick: 0.7 };

/** What is heard when something that grows or lies there is worked on, and when it is gone. Trees come down with their own noise. */
export const NODE_PARTS: Record<NodeKind, { hit: Part; gone?: Part }> = {
  pine: { hit: 'on/wood' }, birch: { hit: 'on/wood' }, paleTree: { hit: 'on/wood' }, deadTree: { hit: 'on/dry' }, boulder: { hit: 'on/rock', gone: 'break/rock' },
  driftwood: { hit: 'take/wood', gone: 'take/wood' }, stones: { hit: 'take/stones', gone: 'take/stones' }, wreckage: { hit: 'take/metal', gone: 'take/metal' }, crate: { hit: 'take/crate', gone: 'take/crate' }, cellDoor: { hit: 'on/planks', gone: 'break/planks' },
  bush: { hit: 'take/leaves', gone: 'take/leaves' }, fern: { hit: 'take/leaves', gone: 'take/leaves' }, herb: { hit: 'take/leaves', gone: 'take/leaves' }, reeds: { hit: 'take/reeds', gone: 'take/reeds' },
  growth: { hit: 'on/growth', gone: 'break/growth' }, mouthGrowth: { hit: 'on/growth', gone: 'break/growth' }, rubble: { hit: 'on/rock', gone: 'break/rock' }, mouthRubble: { hit: 'on/rock', gone: 'break/rock' }, spores: { hit: 'on/growth' },
};
export const HIDES: Record<AnimalKind, Part> = { crab: 'on/shell', hare: 'on/hide', deer: 'on/hide', boar: 'on/hide' };
/** What a piece is made of, for whoever builds it, mends it or beats on it. */
export const PIECE_PARTS: Record<StructureKind, Part> = {
  campfire: 'on/rock', stoneWall: 'on/rock', shelter: 'on/boughs', collector: 'on/boughs', snare: 'on/boughs', wall: 'on/planks', gate: 'on/planks', storage: 'on/planks', spikeTrap: 'on/planks', dryingRack: 'on/planks', workbench: 'on/planks', standingTorch: 'on/planks',
};
/** What goes into the bag. The rest is soft. */
export const ITEM_PARTS: Partial<Record<ItemId, Part>> = {
  wood: 'get/wood', club: 'get/wood', bow: 'get/wood', spear: 'get/wood', torch: 'get/wood', arrow: 'get/wood', stone: 'get/stone', stoneAxe: 'get/stone', stonePick: 'get/stone',
  scrap: 'get/metal', machete: 'get/metal', steelPick: 'get/metal', lantern: 'get/metal', decoy: 'get/metal', modulator: 'get/metal', ration: 'get/metal',
  berries: 'get/food', rawMeat: 'get/food', cookedMeat: 'get/food', driedMeat: 'get/food', herbs: 'get/food', stew: 'get/food', dirtyWater: 'get/food', cleanWater: 'get/food', herbTea: 'get/food',
};

export const VOICES = {
  /** Sounds at once. For more, the least urgent and quietest stops, so that a raid costs a phone no more than this. */
  effects: 14,
  /** Of the same one. Seven that strike in one moment sound like three. */
  alike: 3,
  music: 12,
  /** How far each sound may be off its pitch, up or down, so that strokes one after another do not sound mechanical. */
  vary: 0.05,
};
/** Which one stops when there are too many. The marks have the same order. */
export const URGENCY: Record<MarkLook, number> = { bird: 1, beast: 1, beacon: 2, thin: 2, voice: 2, sign: 3, alarm: 4, call: 4, threat: 5 };
/** Of what the player does, and of what has no direction. */
export const OWN_URGENCY = 2;

/**
 * Music and surroundings step back for whatever the player has to notice. A part of their loudness, and seconds. Down quickly, because the shortest cues, such as a knock, are half
 * over after a tenth of one, and a note that has just begun would cover them.
 */
export const DUCK = { for: ['beacon', 'voice', 'sign', 'alarm', 'call', 'threat'] as readonly MarkLook[], music: 0.16, ambience: 0.16, down: 0.01, up: 0.6, after: 0.35 };

/** With the bag open music and surroundings are quieter, and any other page is silent. It takes this long to get there. */
export const QUIET = { bag: 0.5, fade: 0.5, /** Then the phone may rest. */ rest: 20 };

/** The end of the chain. `room` is how far over full scale it may come in before it is flattened: nothing ever leaves above `ceiling`. */
export const LIMIT = { threshold: -9, knee: 6, ratio: 14, attack: 0.002, release: 0.16, room: 4, ceiling: 0.95 };

/**
 * Rock around gives back what is heard, later and duller. How much, seconds, how much again, and in Hz. `feet` is the share of the player's own steps that goes into it: they come every
 * 0.3 s, so with all of it their echoes filled the pauses between them. It multiplies with `FEET_UNDER`, and what is left has to be heard over the bed of the cave.
 */
export const ECHO = { send: 0.35, time: 0.19, again: 0.42, dull: 2200, feet: 0.6 };

/**
 * How loud the player's own steps are under ground, against 1 outside. There is no wind there to cover them, so at the same strength they stood out more than on grass.
 * `tests/e2e/feet.spec.ts` measures what is heard. How far the Kept hear a step has nothing to do with it: that is `PLAYER.noise`.
 */
export const FEET_UNDER: Partial<Record<Part, number>> = { 'step/cave': 0.65, 'step/roots': 0.6, 'step/water': 0.44, 'step/wood': 0.78, 'step/growth': 0.83 };

/** What is heard only a few times in a whole game. It is made when it is wanted, which costs a phone a few voices for a moment, and not kept in its memory all the time. */
export const LIVE: ReadonlySet<string> = new Set<SoundName>(['mains', 'thin', 'clack', 'drops', 'safe', 'slides', 'bellLong', 'bellShort', 'burns', 'winds', 'pumpUp', 'pumpDown', 'tick']);

/** What is always there. Nothing in them is alive: a cricket that sang on beside one of the Kept would lie, and one that stopped would be a sign that nobody can see. */
export type Bed = 'sea' | 'breeze' | 'dark' | 'fire' | 'mast' | 'rain' | 'fog' | 'cave' | 'drip' | 'choir' | 'pumps';
/** `gain` where it is loudest, how far it carries if it comes from somewhere, and what shows the same on the screen. */
export const BEDS: Record<Bed, { gain: number; within?: number; seconds: number; seen: string }> = {
  sea: { gain: 1, within: 18, seconds: 4, seen: 'the water' },
  breeze: { gain: 1, seconds: 4, seen: 'daylight' },
  dark: { gain: 1, seconds: 5, seen: 'the dark' },
  fire: { gain: 1, within: 9, seconds: 5, seen: 'the flame and its light' },
  mast: { gain: 1, within: 24, seconds: 3, seen: 'its lamps, and a glow at the edge of the picture while they are outside of it' },
  rain: { gain: 1, seconds: 4, seen: 'the rain' },
  fog: { gain: 1, seconds: 4, seen: 'the fog' },
  cave: { gain: 1, seconds: 6, seen: 'the rock around' },
  drip: { gain: 1, seconds: 6, seen: 'the basin and its black water' },
  choir: { gain: 1, within: 11, seconds: 4, seen: 'the glow of the root, and the spores in the mouth of its cave' },
  pumps: { gain: 1, within: SUMP.hum, seconds: 3, seen: 'the wheels of the pumps, which turn for as long as it goes on' },
};
export const BED_NAMES = Object.keys(BEDS) as Bed[];
/**
 * So many seconds of them are kept. It is all that can be heard at once out on the island: the sea, both winds at dusk, a fire, the mast, the mouth of a cave, and the rain. Those of a cave take the place of what has
 * not been heard for the longest, and the other way round. Nothing that is heard ever has to go, so nothing breaks off.
 */
export const BEDS_KEPT = 29;
/** How often they follow the player, and how softly, in seconds. */
export const FOLLOW = { every: 0.1, soft: 0.25 };
/** A swell of the sea and a gust of wind: seconds from one to the next, twice, so that it never sounds like a loop, and how much of it goes away between. */
export const SWELL = { sea: [7.3, 11.9, 0.55], wind: [13.7, 21.1, 0.5] } as const;
/** How much wind there is in each region. */
export const WINDY = { coast: 0.8, pinewood: 1, fen: 0.6, orchard: 0.75, ridge: 1.3 };
export const TORCH_FIRE = 0.35;

/**
 * What comes out of the fog from farther off than one sees: as loud wherever it is, from no side, and without what is above so many Hz. So one hears that something is out there and not where. A phone
 * gives nothing much below 500 Hz, so it may not be any duller than this.
 */
export const DULLED = { gain: 0.6, above: 1000 };
/**
 * What comes from behind where the player has to go by ear: nothing above so many Hz is left of what is right behind them, and of the rest it goes by how far behind it is. Less than `from` is not worth a filter.
 */
export const BEHIND = { from: 0.15, above: 1700, open: 16000 };

/** How much each weather lets through of the rest, and which bed it brings. */
export const WEATHER: Record<Weather, { bed: Bed | null; rest: number }> = { clear: { bed: null, rest: 1 }, rain: { bed: 'rain', rest: 0.5 }, fog: { bed: 'fog', rest: 0.2 } };
