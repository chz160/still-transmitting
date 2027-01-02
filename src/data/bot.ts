import type { StructureKind } from './structures.ts';
import type { ItemId } from './items.ts';
import type { CaveId } from './places.ts';

/** How the automated player plays. Nothing here changes the game. Times are seconds, distances metres, health and needs in points. */

/**
 * What a phone held sideways shows of the ground around the player: half its width and half its depth, on the Pixel 9 Pro's screen. The camera
 * stays as it is when a game begins. A test compares this with the camera of the game.
 */
export const SCREEN = { across: 11.6, deep: 8.5, yaw: Math.PI / 4 };

/** How much the bot takes care. The differences between two styles are what balance is measured by; neither is a model of a real player. */
export interface Style {
  /** From seeing a raised arm to the thumb on Dodge. Each time it is a little shorter or longer. */
  react: number;
  /** Part of the raised arms that it does not notice. */
  slips: number;
  /** Eats and drinks when a need is below this. */
  eatBelow: number;
  drinkBelow: number;
  /** Takes medicine below this much health, and drinks water that makes ill only above it. */
  healBelow: number;
  /** Gives up a fight below this much health. */
  leaveBelow: number;
  /** Walks up to Watchers until they go. */
  chases: boolean;
  /** Makes a wide berth around boars that mean no harm. */
  shunsBoars: boolean;
  /** Boils water before drinking it, if there is a fire to be had. */
  boils: boolean;
  /** Starts for home so many seconds before dusk, the walk not counted. Null for one that lies down only when it gets dark, wherever that is. */
  homeEarly: number | null;
  /** Goes to bed at all. One that does not stays up beside its fire, to see what the night brings. */
  sleeps: boolean;
  /** How much food and drink it wants to carry. */
  food: number;
  water: number;
  bandages: number;
  /** The day from which on it goes into a cave for what is there. Null for one that stays out of them. */
  cavesFrom: number | null;
  /** Seconds that it stands around and looks before it goes for the next thing. */
  dawdle: number;
  /** Goes to its fire at this much warmth in the rain, which chills to nothing at night. */
  wetBelow: number;
  /** How it plays once it has lost somebody for good. Left out, it does not learn from that. */
  learns?: 'careful';
  /** The same by day, when rain weakens but does not harm, and only if the fire is near (`BOT.fireNear`). */
  wetByDay: number;
  /** Puts up the whole ring of walls before it goes into any cave, and what they are made of. Left out, it does that when it has the machete, and of wood. */
  settles?: 'wall' | 'stoneWall';
  /** Goes for the boars and deer that it sees, and looks for some where they live, as long as it has a use for hides. */
  hunts?: true;
  /** Sits by the fire for so many seconds after dark before it goes to bed. */
  sitsUp?: number;
}

export type StyleId = 'careful' | 'careless' | 'wakeful' | 'reckless' | 'settler' | 'newcomer';
const CAREFUL: Style = {
  react: 0.3, slips: 0.1, eatBelow: 80, drinkBelow: 75, healBelow: 60, leaveBelow: 35, chases: true, shunsBoars: true, boils: true, homeEarly: 15, sleeps: true, food: 6, water: 4, bandages: 2, cavesFrom: 3, dawdle: 0.4, wetBelow: 25, wetByDay: 25,
};
export const STYLES: Record<StyleId, Style> = {
  careful: CAREFUL,
  /** Just as careful, but awake all night. Those who sleep skip the night, so only this one says what a night is like. */
  wakeful: { ...CAREFUL, sleeps: false },
  /** Notices half of the blows, eats when the game warns, drinks from the pond, ignores whoever stares, runs into boars, and lets the night come. */
  careless: {
    react: 0.4, slips: 0.5, eatBelow: 25, drinkBelow: 25, healBelow: 25, leaveBelow: 0, chases: false, shunsBoars: false, boils: false, homeEarly: null, sleeps: true, food: 2, water: 1, bandages: 0, cavesFrom: null, dawdle: 1.2, wetBelow: 8, wetByDay: 8,
  },
  /** Sees no blow coming, treats no wound, picks a fight with everybody who only stares, never sleeps and goes under the ground on the first day. That kills somebody sooner or later, and the next one plays carefully. */
  reckless: {
    react: 0.6, slips: 1, eatBelow: 25, drinkBelow: 25, healBelow: 0, leaveBelow: 0, chases: true, shunsBoars: false, boils: false, homeEarly: null, sleeps: false, food: 2, water: 1, bandages: 0, cavesFrom: 1, dawdle: 1.2, wetBelow: 8, wetByDay: 8, learns: 'careful',
  },
  /** As good as the careful one, but at home on the island: a ring of stone first, hunts for clothes, sits by the fire in the evening. That is work, and work is heard. */
  settler: { ...CAREFUL, shunsBoars: false, settles: 'stoneWall', hunts: true, sitsUp: 60 },
  /** Somebody who plays for the first time, as far as a program can be that: slower to see and to decide, late home, and with a base of wood before anything else. */
  newcomer: {
    ...CAREFUL, react: 0.42, slips: 0.25, eatBelow: 55, drinkBelow: 55, healBelow: 50, leaveBelow: 30, shunsBoars: false, homeEarly: 5, food: 4, water: 3, bandages: 1, dawdle: 2.5, wetBelow: 20, wetByDay: 20,
    settles: 'wall', hunts: true, sitsUp: 60,
  },
};

/** What somebody who hunts takes along, and what for: `most` seconds a day, not before the first and not after the second number of the day. */
export const HUNT = {
  most: 100,
  hours: [30, 270] as const,
  /** It goes for one in the picture that is as near as this, and softly from this near while it has noticed nothing. */
  from: 13,
  softly: 9,
  /** Seconds that it stays after one, and then leaves it alone for so long. */
  after: 25,
  leaves: 40,
};

/** What it carries at most of each thing that lies by the way. What is not here it leaves, unless it needs it for something. */
export const CARRY: Partial<Record<ItemId, number>> = {
  wood: 30, stone: 24, fibre: 20, leaves: 14, resin: 6, rope: 4, herbs: 4, berries: 10, ration: 4, cleanWater: 8, bandage: 4, rawMeat: 4, cookedMeat: 6, driedMeat: 6, scrap: 4, feather: 6, dirtyWater: 6, hide: 5, decoy: 1,
};

/** What goes first when the bag is full. */
export const JUNK: readonly ItemId[] = ['club', 'scrap', 'feather', 'herbs', 'dirtyWater', 'resin', 'leaves', 'fibre', 'stone', 'wood'];
/** What goes instead if it has a use for all of that right now. The bag of somebody who has died is full of good things, and with those alone in it nobody builds a new camp. */
export const LUXURY: readonly ItemId[] = ['rawMeat', 'hide', 'decoy', 'rope', 'ration', 'driedMeat', 'poultice'];
/** What stays in the box at home when places in the bag are short: it has a use only much later, or there is better. */
export const HOARD: readonly ItemId[] = ['modulator', 'filterMask', 'ration', 'driedMeat'];
/** What is of no more use to somebody who has found the better one. A bag has few places. */
export const OUTDONE: Partial<Record<ItemId, ItemId>> = { spear: 'machete', torch: 'lantern', stonePick: 'steelPick' };

/** What it sews as soon as it has the hides, the best first. It does not go hunting for them: they come from what stood in its way. */
export const SEWS: readonly ItemId[] = ['waterskin', 'paddedVest', 'satchel', 'hideCoat'];

/** What it goes into each cave for. With all of that it leaves. Where there is nothing it wants to have seen everything. `visit` is how many seconds it stays at most. */
export const CAVE_AIMS: Record<CaveId, { gear: readonly ItemId[]; visit: number }> = {
  tidewell: { gear: ['machete', 'lantern'], visit: 260 },
  rootcellar: { gear: ['steelPick'], visit: 260 },
  sump: { gear: ['filterMask', 'modulator'], visit: 420 },
  choir: { gear: [], visit: 270 },
};

export const BOT = {
  /** Goes to its fire below this much warmth, and stays until it has so much. Beside a fire on the ridge, on a wet night, it gets to 45. */
  coldBelow: 8,
  warmAt: 60,
  warmInRain: 40,
  /** By day it goes no farther than this to warm up in the rain, and then stays until it is warm through, or it would be on its way back at once. */
  fireNear: 25,
  warmThrough: 95,
  /** Seconds between two looks around. */
  look: 1 / 6,
  /** Seconds for which it keeps what a goal had need of. */
  needed: 20,
  /**
   * What is not marked it knows by ear alone (`data/difficulty.ts`). Nobody has measured how well people do that, so these are guesses: one of so many directions, and how far off it seems to be, in metres. For the
   * signal, which comes again and for which one can turn the picture, the directions are finer. `same`: what it hears so near to somebody whom it sees is them. `room`: so much more room it keeps from a blow of
   * the Warden whose edge it cannot see.
   */
  ears: { ways: 8, turning: 16, far: [3, 6, 10, 16], same: 3.5, room: 0.35 },
  /** It takes so many times as long to notice a blow that only the body tells of. */
  unwarned: 1.25,
  /** Seconds for which it remembers a sound. */
  hears: 1.5,
  /** Tilt of the stick on a walk. */
  walk: 0.8,
  /** And where nobody may hear it. */
  creep: 0.5,
  /** Runs when it has farther to go than this, with this much stamina at least, down to the second number. */
  runFrom: 12,
  runWith: [60, 25] as const,

  /* Getting stuck */
  /** If it covers less than `moves` in this many seconds while it wants to walk, it is stuck. */
  stuckAfter: 1,
  moves: 0.35,
  /** Then it goes sideways for this long, and gives a goal up after so many times. */
  shake: 0.45,
  tries: 5,
  /** Seconds for which a place is left alone that it could not get to or do anything at. */
  avoid: 90,
  /** Seconds for which it does not come back to its camp to look for room for a piece that found none, and how much farther from the middle it may be then. */
  noRoom: 300,
  wider: 3,
  /** It throws nothing away as near as this to the mouth of a cave. */
  doorstep: 4,
  /** Seconds beside a thing before that. */
  fumbles: 4,
  /** And for the whole errand. */
  errand: 120,
  /** How far it stands from something that it takes back, so that nothing else is in reach of the hand there. The hand reaches 1.9 m. */
  stoops: [0, 0.8, 1.5] as const,
  /** It has got to where it means to stand when it is this near. */
  spot: 0.35,

  /* Fighting */
  /** An arm that goes up farther away than this is not meant for it. */
  arm: 3.6,
  /** It turns to those who fight from this near. */
  fightWithin: 10,
  /** Walks up to one that only looks on, for so long, and then leaves it alone for so long. */
  chase: 12,
  chaseWithin: 13,
  ignore: 20,
  /** Goes on with its work after so many seconds in which nobody hit anybody. */
  bored: 25,
  /** How far it runs from a fight. */
  away: [14, 26] as const,

  /* Boars */
  /** It stays this far away from one, and backs off if one comes nearer than the second number. A boar attacks from 5 m. */
  berth: 7.5,
  tooNear: 6.2,
  /** Seconds for which it remembers where one was. */
  minds: 60,
  /** It does not settle this near to one. They stay within 9 m or so of where they live. */
  neighbours: 22,
  /** From hearing one scrape the ground to when it has chosen its line. Whoever jumps before that is followed. */
  chooses: 0.4,
  /** It goes this far to hit one that has to get its breath back, and otherwise waits for the next charge. */
  counter: 6,

  /* Out of the cell */
  /** A door this near to it is the one that keeps it in. */
  cell: 8,
  /** It gets out of the way of a guard that comes for it from this near, softly, or at a run if it is nearer than the second number. */
  shakeOff: 6,
  /** Seconds for which it tries to lose one of the blind before it turns round and fights, if it has something to fight with. */
  hunted: 3,
  earshot: 2,
  /** The least that it goes for that, in tiles. */
  aside: 5,
  /** Two sounds this near to each other come from the same guard, and it would rather look around this far from one. */
  sameGuard: 4.5,
  shy: 5,

  /** Somebody with empty hands looks for a pack for so many seconds after waking, and then only for the way out. */
  misses: 60,

  /* Into a cave by its own will */
  /** It sets out early enough in the day to be out again before dusk, with this much health and enough food and drink inside it. */
  setsOut: 170,
  fit: 75,
  fed: 45,
  /** What is left to do in a cave that it stands before it does until this time of the day. And it can tell from so near whether a lamp is broken. */
  goesBack: 220,
  reads: 6,
  /** Half the height of what stands about in a cave, in metres. */
  stands: 0.5,
  /** Seconds that it gives the water in the Sump before it goes to look whether the pumps still run. */
  sinks: 200,
  /** And from so near what somebody does with his hands. */
  watches: 6,
  /** It leaves below this much health. */
  hurt: 45,
  /** It steps onto the pores only between these seconds of a breath, when there is time to get across. */
  crosses: [3.3, 5] as const,

  /* The last room */
  /** It wakes the Warden only with this much of every need. It bandages itself below this much health, and stays between so many metres from him while he is not open. With a bow it shoots at any time from the next number on, and takes something else into the hand only nearer than the last. It strikes only with this much stamina. */
  weary: 25,
  patches: 55,
  keepsOff: [2.8, 3.8] as const,
  bowFrom: 5,
  /** For so many seconds after it has got out of the room by mistake it goes straight in again. */
  returns: 20,
  bowCloses: 4,
  breath: 26,

  /* Camp */
  /** Level ground of this radius, the best first. */
  level: [3.6, 2.9, 2.3] as const,
  /** Water is no farther than this. */
  toWater: 32,
  /** The ring of walls, counted in tiles from the middle to the wall. */
  ring: 6,
  /** It takes this for being where somebody fell. The bag may lie a step or two from there. */
  fell: 2.5,
  /** Degrees off the last bearings of the signal that weigh as much as a step of the way there, how many of them it goes by, and how far to one side of the last it still goes. */
  turns: 5,
  bearings: 3,
  astray: 75,
  /** It goes this far for the bag of somebody who died, and for their journal. */
  bagFrom: 14,
  /** Takes what it can spare to a box that is as near as this, and twice as far once it is on its way there. */
  boxFrom: 10,
  /** Sees to a piece that needs it if it comes this near to it. */
  onTheWay: 14,
  /** How far what a puzzle needs outside may be from the mouth of its cave, for it to go straight on from one to the other. */
  atWork: 24,
  /** Free places in the bag that it wants to have when it leaves its camp. */
  spareStacks: 3,
  /** Mends what has less than this part of its health, and then all of it. */
  mendBelow: 0.6,
  /** Wood that it brings to the fire before the night, and how long before dusk it sees to that. */
  nightWood: 4,
  evening: 80,

  /** Looks for things as far away as this on foot, in tiles. Farther off, somewhere new is worth more. */
  farthest: 70,
  /** When there is nothing left to do it walks at least this many tiles for a change. */
  stroll: 10,
};

/** What it builds, in this order, and how far from the middle of the camp each piece may stand. */
export const CAMP: readonly { kind: StructureKind; from: number; to: number }[] = [
  { kind: 'campfire', from: 0, to: 2 },
  { kind: 'shelter', from: 1.5, to: 4.5 },
  { kind: 'collector', from: 1.5, to: 5 },
  { kind: 'workbench', from: 1.5, to: 5 },
  { kind: 'storage', from: 1.5, to: 5 },
  { kind: 'dryingRack', from: 1.5, to: 5 },
  { kind: 'standingTorch', from: 1.5, to: 5 },
  { kind: 'snare', from: 2, to: 9 },
  { kind: 'spikeTrap', from: 2, to: 9 },
];
