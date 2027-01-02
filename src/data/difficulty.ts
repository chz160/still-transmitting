import type { SoundName } from './cues.ts';
import type { Moment } from './feel.ts';

/**
 * How hard the game is, which is mostly how much of it is shown (GAME_DESIGN section 6, "How hard"). The one who made the game decided on this table. It is called "difficulty" in the code, because a
 * "level" is how fine the picture is.
 */
export const DIFFICULTIES = ['easy', 'normal', 'hard'] as const;
export type Difficulty = (typeof DIFFICULTIES)[number];

/** What a new game has until somebody chooses, and what is suggested to somebody new. Games from before there was a choice go on as they were, on Easy (`save.ts`). */
export const SUGGESTED: Difficulty = 'normal';

/** The rows of the table. */
export const SHOWN = {
  /** A blow is coming. */
  attack: { easy: true, normal: true, hard: false },
  /** A raid is coming, and from where. */
  raid: { easy: true, normal: true, hard: false },
  /** The Kept who are near and cannot be seen. */
  kept: { easy: true, normal: false, hard: false },
  /** Animals, birds, and the player's own work. */
  around: { easy: true, normal: false, hard: false },
  /** Where the beacon leads. */
  signal: { easy: true, normal: false, hard: false },
  /** How far the player is heard, in caves. */
  earshot: { easy: true, normal: false, hard: false },
  /** Where something stands that is no danger. It is not in the table of #231: "On hard you see none of them", and Normal keeps it. */
  landmark: { easy: true, normal: true, hard: false },
} as const satisfies Record<string, Record<Difficulty, boolean>>;
export type Row = keyof typeof SHOWN;

/**
 * The row that each sound belongs to, or `told` if it has no mark at the edge and something in the world or a line says the same on every difficulty. A sound that is missing here does not compile.
 * `tests/unit/difficulty.test.ts` holds that none with a mark is `told`.
 */
export const SOUND_ROWS: Record<SoundName, Row | 'told'> = {
  windup: 'attack', heave: 'attack', sweep: 'attack', gasp: 'attack', charge: 'attack', slam: 'attack', snort: 'attack', gallop: 'attack',
  bough: 'attack', hoist: 'attack', well: 'attack', stamp: 'attack',
  surge: 'raid', hum: 'raid',
  call: 'kept', prick: 'kept', radio: 'kept', lost: 'kept', scrape: 'kept', brush: 'kept', tread: 'kept', murmur: 'kept', snap: 'kept', click: 'kept', tones: 'kept', knock: 'kept',
  // What they do to a base, and what becomes of it.
  thud: 'kept', creak: 'kept', crack: 'kept',
  // The Warden, as far as it is no blow.
  footfall: 'kept', tear: 'kept', crash: 'kept', glance: 'kept', valves: 'kept', dies: 'kept',
  chirp: 'around', flutter: 'around', forage: 'around', patter: 'around', grunt: 'around', alarm: 'around',
  step: 'around', splash: 'around', swing: 'around', chop: 'around', mine: 'around', rustle: 'around', open: 'around', pickup: 'around', hit: 'around', hurt: 'around', dodge: 'around', shoot: 'around',
  splinter: 'around', rattle: 'around', swell: 'around', blow: 'around',
  signal: 'signal', thin: 'signal', warning: 'signal',
  ping: 'told', mask: 'told', cough: 'told', eat: 'told', warn: 'told', fizzle: 'told', tap: 'told', defeat: 'told', clack: 'told', drops: 'told', mains: 'told', wipe: 'told', lampOn: 'told', safe: 'told',
  slides: 'told', agrees: 'told', denied: 'told', tapLong: 'told', tapShort: 'told', bellLong: 'told', bellShort: 'told', burns: 'told', winds: 'told',
  pumpUp: 'told', pumpDown: 'told', tick: 'told',
};

/** Whatever else is drawn only to tell the player something. What draws one of them asks `tells` with its name, so a new one needs a row here. */
export const SIGNAL_ROWS = {
  /** The Dodge button that lights up, and the phone that buzzes with it. */
  dodge: 'attack',
  /** Where a blow of the Warden will land. */
  ground: 'attack',
  /** The glow of an arm that is raised, of a boar that scrapes, and of the Warden. */
  glow: 'attack',
  /** Those who stand around a sleeper that wakes up. */
  woken: 'attack',
  /** The glow in the trees before a raid. */
  gathering: 'raid',
  /** They come. */
  arrival: 'raid',
  /** The trace of the radio at the lower edge. */
  wire: 'kept',
  /** A dark shape of one that only the dark hides. */
  glimpse: 'kept',
  /** The ring from a footfall of the Warden in the dark. */
  footfall: 'kept',
  /** The ring of a decoy. */
  decoy: 'around',
  beacon: 'signal',
  thin: 'signal',
  /** The ring around the feet, and the line on the stick. */
  ring: 'earshot',
  /** The red flash at the edge for the lamps of the mast. Without it they are seen on the mast itself, and heard near it. */
  mast: 'landmark',
  /** What has power again in a puzzle. Without the mark it hums from its side, and the words and the journal say that something does. */
  power: 'landmark',
} as const satisfies Record<string, Row>;
export type SignalName = keyof typeof SIGNAL_ROWS;

/**
 * The same for what is felt: the sign that each buzz of the phone goes with, or `felt` for what the player's own hand or foot does, what hits them, and what comes down right beside them. That is no help
 * but what happens, and it is there on every difficulty.
 */
export const FELT_ROWS: Record<Moment, SignalName | 'felt'> = {
  coming: 'dodge', raid: 'arrival',
  hurt: 'felt', falls: 'felt', underfoot: 'felt', stroke: 'felt', weakStroke: 'felt', struck: 'felt', placed: 'felt', takenDown: 'felt', treeDown: 'felt', refused: 'felt',
};
export const feels = (on: Difficulty, moment: Moment): boolean => {
  const sign = FELT_ROWS[moment];
  return sign === 'felt' || tells(on, sign);
};

/** Whether something that only tells the player is drawn. */
export const tells = (on: Difficulty, what: SignalName): boolean => SHOWN[SIGNAL_ROWS[what]][on];

/** Whether a sound gets its mark at the edge. */
export const marks = (on: Difficulty, sound: SoundName): boolean => {
  const row = SOUND_ROWS[sound];
  return row !== 'told' && SHOWN[row][on];
};

/** Whether the player goes by ear for what is around them. Then the side of a sound is told as clearly as two ears can. */
export const byEar = (on: Difficulty): boolean => !SHOWN.kept[on];

/**
 * Of those who would come only to watch or to scout (`islandVisits.ts`), by day and in the evening, such a part stays away. Whoever comes is mostly fought, which the others hear, so with fewer of them there
 * would be fewer raids as well. `brings` is the attention that one such visit brings on average (`docs/BALANCE.md`), and it comes without them.
 */
export const STAY_AWAY: Record<Difficulty, { part: number; brings: number }> = {
  easy: { part: 0.24, brings: 1.5 },
  normal: { part: 0, brings: 0 },
  hard: { part: 0, brings: 0 },
};
