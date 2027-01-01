import type { KeptType } from './enemies.ts';
import type { StructureKind } from './structures.ts';

/** How interested the Kept are in the player, GAME_DESIGN section 5. Times are seconds, distances metres. */

/** What they do about it, from the least to the most. */
export type Stage = 'watch' | 'scout' | 'probe' | 'raid';
/** The attention from which on each stage counts. */
export const STAGES: Record<Stage, number> = { watch: 0, scout: 25, probe: 50, raid: 75 };

export const ATTENTION = {
  most: 100,
  /** What each of these adds. `fight` is a blow that lands, whoever strikes it and whoever is hit, animals too. `kill` is for one of the Kept only. */
  gains: { chop: 0.25, treeFall: 1.5, mine: 0.3, kill: 4, fight: 0.3 },
  /**
   * Per minute, for each campfire that burns at night. This and `sleep` tell those with several fires, or who sit up beside one, from those who only work and fight by day. With less from the fire and
   * less that fades, the clumsy pay for the raids of others (`docs/BALANCE.md`, "Raids").
   */
  fire: 8,
  /**
   * Once in a night, if visitors have given up because of a campfire at the player's home: they tell the others. It is about what the fire added while they stood there all night, before they went home
   * (`keptLeave.ts`). Nothing for those whom walls in the dark have kept out.
   */
  told: 10,
  /** Per minute, always, and what comes on top of it for a player who is this far from both the base and the last loud noise. */
  fades: 2,
  fadesAway: 2,
  away: 60,
  /** Sounds that carry this far are the ones that leave a trail to a place. */
  loud: 10,
  /** What a raid leaves behind. More than what the next survivor begins with (`ASHORE`), or a death would be a way to get rid of them. */
  afterRaid: 25,
  /** Taken off for a night that was slept through. */
  sleep: 8,
  /** Taken off per minute while a decoy rattles on the island, however many there are. */
  decoy: 6,
  /** The most that there can be on the first days. */
  caps: [30, 55] as readonly number[],
};

/** Where the player lives, worked out from what they have built. */
export const HOME = {
  /** Pieces this near to the shelter belong to the base. */
  reach: 14,
  /** Without a shelter it takes this many pieces close together. */
  least: 3,
  /** They go for the base while the player is this near to it. From farther off they come to the player instead. */
  about: 40,
};

/** What a group has come to do before it turns to the player. */
export type Errand = 'scout' | 'probe';

export interface Party {
  who: readonly KeptType[];
  errand?: Errand;
}

/** Who comes by day, after the lull of the region. Null is for whoever belongs to that region. */
export const BY_DAY: Record<Stage, Party | null> = {
  watch: null,
  scout: { who: ['watcher', 'watcher'], errand: 'scout' },
  probe: { who: ['watcher', 'watcher'], errand: 'scout' },
  raid: { who: ['watcher', 'watcher'], errand: 'scout' },
};

/** Who comes after dark, by the second of the day. On the night of a raid nobody comes before it or after it. No Hollows: those stay in the caves. */
export const BY_NIGHT: Record<Stage, readonly (Party & { at: number })[]> = {
  watch: [{ at: 345, who: ['watcher'] }],
  scout: [{ at: 345, who: ['watcher', 'watcher'], errand: 'scout' }, { at: 420, who: ['caller', 'watcher'] }],
  probe: [{ at: 350, who: ['caller', 'watcher', 'watcher'], errand: 'probe' }, { at: 425, who: ['watcher', 'watcher'], errand: 'probe' }],
  raid: [],
};

/** A round of the base. */
export const SCOUT = {
  /** The ring that they walk on: this far outside the outermost piece, but never nearer to the middle than `least`. */
  outside: [3.5, 6.5] as const,
  least: 8,
  /** How far they go at a time, in radians, and how long they stand there and look. */
  leg: 0.8,
  pause: [0.8, 2] as const,
  /** Part of their speed. */
  pace: 0.5,
  /** Seconds until they have seen enough and turn to the player. Whom they cannot get at, because of a fire or closed walls, they have seen enough of so much sooner, and go. */
  time: 50,
  sooner: 10,
  /** If they come upon such a player late in their round, they still wait this long at the edge of the light or at the walls. */
  stares: 10,
  /** A player who comes this near has found them, and the round is over. */
  shy: 6.5,
  /** Survey flags that a pair puts up on one round, and the chance at each stop. */
  flags: 2,
  flagChance: 0.6,
  /** Seconds between two calls on the radio: clicks from scouts, two notes from those who probe. */
  signals: 7,
};

/** A blow against the walls, and away. */
export const PROBE = {
  /** They make up their minds this near to the outermost piece, about whatever is no farther than `notices`: also about the gate on the other side of a cliff. A gate is as good as a wall that is this much nearer. */
  near: 9,
  notices: 30,
  /** Ticks between two looks at what there is. */
  looks: 12,
  gate: 5,
  /** Blows that a group strikes before it runs, and what each does. */
  knocks: 3,
  damage: 16,
  /** Seconds until they give up. */
  time: 60,
  /** They run from a player who comes this near. */
  shy: 5,
  /** How far off the Caller stands. */
  callerAt: [12, 16] as const,
  /** Damage that a night leaves behind which the player did not see. Never enough to break anything. */
  unseen: 2,
};

/**
 * What goes missing from a storage box that one can walk up to in the dark: part of its largest stack of food or materials, and only from a stack
 * that is large enough to spare it. Tools, medicine and anything that is needed for the story are never touched.
 */
export const THEFT = { part: 0.34, most: 8, from: 6, kinds: ['resource', 'food'] as readonly string[] };

export const RAID = {
  /** The first night on which there can be one. */
  firstNight: 3,
  /** They come this long after dark. From dusk until then there are the hum, the glow, and no birds. */
  after: [12, 32] as const,
  /** The signs of one that is put off, because the player slept, are never nearer than this on waking. It is a part of the whole way. */
  nearest: 0.95,
  /** How many: at first, one more for every so many points above the stage and for every so many days after the first night, and at most. */
  least: 3,
  points: 9,
  days: 3,
  most: 7,
  /** Who they are. A raid of n takes the first n. */
  party: ['breaker', 'watcher', 'watcher', 'caller', 'watcher', 'breaker', 'watcher'] as readonly KeptType[],
  /** They come from about this direction, in radians to either side. */
  side: 0.7,
  /** Whoever slips away from them into a cave has at least so many seconds after coming out until they are there again. The hum and the glow are there at once. */
  regroup: 20,
  /** Seconds until they try again if there was no place for them to come from. */
  again: 5,
  /** From how far off a Breaker sees where it could break in: farther than otherwise, but nearer than it gives up on (`BREAKER`). */
  notices: 25,
  /** It goes this many metres farther to a wall that takes one blow less. */
  blow: 1.5,
  /** They stay on the heels of a player who runs until they are this far behind. Others lose interest sooner. */
  follows: 32,
};

/** What they leave on the ground. */
export type TraceKind = 'print' | 'flag' | 'lid';
export const TRACES: Record<TraceKind, { most: number; lasts: number; apart: number }> = {
  /** A pair of footprints, with some of what grows on them rubbed off into it. */
  print: { most: 40, lasts: 360, apart: 0.9 },
  /** A survey flag on a wire, as the expedition used them. */
  flag: { most: 5, lasts: 960, apart: 3 },
  /** The lid of a storage box, thrown aside. */
  lid: { most: 3, lasts: 960, apart: 0.5 },
};
export const TRAIL = {
  /** Seconds between two footprints of someone who walks. */
  every: 0.9,
  /** Signs that a night leaves around the base if the player slept or was this far away. */
  unseen: 30,
  prints: 9,
  flags: 2,
  /** Metres between two of those prints. */
  step: 1.5,
};

/** What a probe or a night goes for. */
export const KNOCKS: ReadonlySet<StructureKind> = new Set(['wall', 'stoneWall', 'gate', 'shelter', 'storage', 'collector', 'dryingRack', 'workbench']);

/** Birds and the hum. They are sound and picture only, so nothing about them is saved. */
export const OMENS = {
  /** Seconds between two birds, and how far away they sit. */
  bird: [7, 14] as const,
  perch: [5, 13] as const,
  /** They stop for a Kept that is this near to the player, and begin again this long after it has gone. So do animals at their food. */
  hush: 17,
  calm: 9,
  /** Seconds from one swell of the hum to the next. */
  hum: 4,
  /** How many metres off it seems to be, and how loud it is there at dusk and just before they come. It has to be heard from the first on. */
  humAt: 6,
  humGain: [0.5, 1] as const,
};
