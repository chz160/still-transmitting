import type { AnimalKind } from './animals.ts';
import type { SimEvent } from '../sim/types.ts';
import type { NodeKind } from './nodes.ts';

/** What the player sees of others, and what they get instead when they do not. Times are seconds, distances metres. */

export const SIGHT = {
  /**
   * Somebody is hidden only if something covers all of them: both shoulders, this far to each side of the middle, also for a player who
   * leans over a little. One thin trunk far away hides nobody, a trunk that the player stands behind does.
   */
  shoulder: 0.3,
  lean: 0.15,
  /** The picture keeps showing someone for this long after they went out of sight, or they would flicker behind every trunk that they pass. */
  linger: 0.3,
  /** Then they fade. Coming into sight is quicker, because it may matter at once. */
  fadeOut: 0.3,
  fadeIn: 0.14,
  /** Whoever was hit shows a health bar for this long, and trees open in front of them so that there is somebody under the bar. */
  struck: 4,
};

/**
 * A dark shape, shown for a moment at the place of someone whom only the dark hides. It is kept for the two moments that decide a
 * night: one that has watched long enough and comes for the player, and one that calls others.
 */
export const GLIMPSE = { time: 0.6, within: 12, fade: 0.12, at: ['keptSpot', 'keptCall'] as readonly string[] };

/** Nine looks, from the least to the most urgent. They differ in size and shape, not only in colour: those with a paw are animals, and the ring is a bird. */
export const MARKS = {
  /** Only a bird. Nobody has to look there. */
  bird: { ms: 900, size: 18 },
  /** An animal that does no harm. Smaller than any that may be a danger, so that nobody takes it for one of the Kept. */
  beast: { ms: 1000, size: 22 },
  /** The beacon, from where it leads. Nobody has to hurry, and it is no animal and none of the Kept, so it is no drop at all: an arrow with waves behind it, because it is there to be followed. */
  beacon: { ms: 3000, size: 38 },
  /** The beacon again, while somebody takes power from it: only the waves, thin and broken. Nobody is to follow that, so there is no arrow. */
  thin: { ms: 3000, size: 38 },
  /** The beacon says its warning, over there. Nobody is to follow that, so it is no arrow: a point with waves around it. */
  voice: { ms: 3000, size: 38 },
  /** Somebody is there. */
  sign: { ms: 1000, size: 24 },
  /** An animal that is a reason to take care: it has run from the Kept, or it is a boar. */
  alarm: { ms: 1200, size: 32 },
  /** Something happened there. */
  call: { ms: 900, size: 32 },
  /** A blow or a charge is coming from there. */
  threat: { ms: 900, size: 38 },
} as const;
export type MarkLook = keyof typeof MARKS;

/** How long the mark for something that has power again stays, in ms. There is a line to read first. */
export const HUM_CUE = 5000;

/** Of more marks than this the least urgent goes, then the oldest. */
export const MOST_MARKS = 5;

/**
 * How each sound is shown, so that the game can be played on mute. `mark`: it comes from a place, and gets this mark at the edge of the
 * screen when its source cannot be seen. With `far`, also when it can but is some way off, because it matters. That does not go for what the player does. `told`: it has no direction,
 * and this is what says the same. With `like`, the player has to notice it no less than what has that mark: it is as urgent, and everything else steps back for it. A sound that is
 * missing here does not compile.
 */
export const SOUND_CUES = {
  step: { mark: 'call' },
  splash: { mark: 'call' },
  swing: { mark: 'call' },
  chop: { mark: 'call' },
  mine: { mark: 'call' },
  crack: { mark: 'call', far: true },
  thud: { mark: 'call', far: true },
  creak: { mark: 'call', far: true },
  rustle: { mark: 'call' },
  open: { mark: 'call' },
  pickup: { mark: 'call' },
  hit: { mark: 'call' },
  hurt: { mark: 'call' },
  dodge: { mark: 'call' },
  shoot: { mark: 'call' },
  windup: { mark: 'threat', far: true },
  heave: { mark: 'threat', far: true },
  sweep: { mark: 'threat', far: true },
  gasp: { mark: 'threat', far: true },
  charge: { mark: 'threat' },
  slam: { mark: 'threat' },
  call: { mark: 'call', far: true },
  prick: { mark: 'call', far: true },
  radio: { mark: 'call', far: true },
  lost: { mark: 'call', far: true },
  scrape: { mark: 'call' },
  brush: { mark: 'sign' },
  tread: { mark: 'sign' },
  murmur: { mark: 'sign' },
  snap: { mark: 'sign', far: true },
  chirp: { mark: 'bird' },
  flutter: { mark: 'sign', far: true },
  click: { mark: 'sign', far: true },
  tones: { mark: 'call', far: true },
  knock: { mark: 'call', far: true },
  surge: { mark: 'threat', far: true },
  hum: { told: 'a glow at the edge of the picture on the side that they will come from', like: 'sign' },
  /** The beacon says what it warns of. The words are on the screen at the same time. */
  warning: { mark: 'voice', far: true },
  ping: { told: 'the lamps of the beacon light up, and a glow at the edge of the picture while they are outside of it' },
  forage: { mark: 'beast' },
  patter: { mark: 'beast' },
  grunt: { mark: 'alarm' },
  alarm: { mark: 'alarm', far: true },
  snort: { mark: 'threat', far: true },
  gallop: { mark: 'threat' },
  /** Dry roots under the player's own feet. */
  splinter: { mark: 'call' },
  /** The root under the mast draws breath, and lets it go. */
  swell: { mark: 'call' },
  blow: { mark: 'call' },
  /** A decoy, at every beat. */
  rattle: { mark: 'call' },
  /* The Warden (`warden.ts`). Each of his four blows has a warning of its own, so that a player who does not look at him knows what to do. */
  /** The heavy arm goes back. */
  bough: { mark: 'threat', far: true },
  /** Both arms go up. */
  hoist: { mark: 'threat', far: true },
  /** Something comes up under the player's feet. */
  well: { mark: 'threat', far: true },
  /** He is about to run. */
  stamp: { mark: 'threat', far: true },
  /** A foot of his comes down. */
  footfall: { mark: 'call' },
  /** The root tears, or he gets up out of it. */
  tear: { mark: 'call', far: true },
  /** He has run into a relay. */
  crash: { mark: 'call', far: true },
  /** A relay starts up, or fails. */
  valves: { mark: 'call', far: true },
  dies: { mark: 'call', far: true },
  /** A blow that has only met bark. */
  glance: { mark: 'call' },
  mask: { told: 'a message, and the mask on the face' },
  /** Spores in the throat. Quietly before them, and loud in them. */
  cough: { told: 'the figure bends over with a hand at its mouth, and in them the spores fly up around it, it is driven back, and health goes' },
  eat: { told: 'the item leaves the hand and its meter fills' },
  warn: { told: 'a message and a label on the need', like: 'sign' },
  fizzle: { told: 'a message, and it gets darker' },
  tap: { told: 'the button changes' },
  defeat: { told: 'the fall and a page' },
  signal: { mark: 'beacon', far: true },
  /** Its note while somebody takes power from it. */
  thin: { told: 'the two waves of the mark of the beacon, thin and broken, for as long as it lasts, and the Kept lift their heads' },
  /* The stations of the puzzles. All of them are right where the player has a hand on them, so none has a mark, which would say that somebody is there. */
  /** The big lever stays up, or falls back on its stop. */
  clack: { told: 'the lever that stays up, and the lamps that come on' },
  drops: { told: 'the lever that falls back, and a line' },
  /** Something outside has power again. Heard from wherever the player is. */
  mains: { told: 'a line on the screen, a mark at the edge on the side where it is, and a needle that moves' },
  wipe: { told: 'the button that fills up, dust, and a clean panel' },
  /** A lamp of the expedition comes on. */
  lampOn: { told: 'the lamp itself and its light. One that is outside of the picture is not heard' },
  safe: { told: 'the door of the safe that swings open' },
  /** The door of the cell goes up by itself. */
  slides: { told: 'the door that is gone' },
  /** The screen has heard what it wanted, or not. */
  agrees: { told: 'another page' },
  denied: { told: 'a line in the place of the question, and a frame around it' },
  /** A spoon on a pan. It is only heard while the one who holds it is in the picture, where a mark would say that he is a danger. */
  tapLong: { told: 'the arm that swings wide, and a wide ring that spreads from it' },
  tapShort: { told: 'the arm that hardly moves, and a small ring' },
  /** The bell for supper, and the same on its page. */
  bellLong: { told: 'a wide ring that spreads from it, or a long bar on the page, and they all come' },
  bellShort: { told: 'a small ring, or a short bar' },
  /** Something in the box goes up. */
  burns: { told: 'smoke over the box, the lever that falls back, and a line' },
  /** A winch that has not turned for years. */
  winds: { told: 'the button that fills up, the handle that turns, and the box that comes down' },
  /* The machine in the Sump. Its pumps stand in another room than the board, so a line says what they do. */
  pumpUp: { told: 'a line as soon as the page is closed, and the wheels of the pumps that turn' },
  pumpDown: { told: 'a line, and the wheels that stand still' },
  /** The lever of the mast is about to go up by itself. Only heard while the board is in the picture. */
  tick: { told: 'the lever that trembles, and the bar beside it that runs out' },
} as const satisfies Record<string, { mark: MarkLook; far?: true } | { told: string; like?: MarkLook }>;
export type SoundName = keyof typeof SOUND_CUES;

export const HEARING = {
  /** Nothing is heard from farther away. */
  earshot: 24,
  /** What the player does (`OWN_EVENTS`) happens within this distance and needs no mark, even if it is dark there. */
  own: 5,
  /** A sound that matters is marked beyond this distance even if its source can be seen. */
  far: 5,
};

/** The ring around the player that shows how far they are heard. It is there while one of the blind is near, because nobody else goes by nothing but that. */
export const EARSHOT = {
  /** It comes when one of them is this near, which is as far as nearly anything that the player does under the ground is heard, and goes when all have been farther away than `leaves` for `lingers` seconds. */
  comes: 14,
  leaves: 17,
  lingers: 1.5,
  /** A noise from this near to the player is their own. */
  own: 1.5,
  /** Of the ring around somebody who makes no sound: close around the feet. */
  least: 0.45,
  /** Seconds that a noise is shown at least, because a crack or a blow is over within a tick, and those in which the ring comes and goes. */
  holds: 0.35,
  fade: 0.4,
  /** How fast it follows, per second. */
  grows: 22,
  shrinks: 8,
};

/**
 * What the player does themselves. Everything else that happens is somebody else's doing, and is marked at any distance if it cannot be seen,
 * so an event that is forgotten here gets a mark too many rather than one too few. `pieceGone` is theirs only if nobody broke the piece.
 */
export const OWN_EVENTS: ReadonlySet<string> = new Set<SimEvent['type']>([
  'step', 'swing', 'rummage', 'nodeHit', 'nodeGone', 'pickup', 'packBack', 'fill', 'playerHurt', 'cough', 'tickle', 'dodge', 'shoot', 'placed', 'relocated', 'worked', 'crack', 'thrown', 'rattle', 'read',
  'rubs', 'lever', 'lampOn', 'gate', 'slides', 'tap', 'bell', 'handed', 'through', 'seat', 'salt', 'ticks', 'springs',
]);

/**
 * What is marked, and heard as clearly as ever, through fog, however far off: whatever is done to something that was built, so that nobody loses their base without knowing; the player's own decoy, because they know
 * where they have put it; and the warning of the beacon, which stands still and shows its light through fog as well. A blow on the decoy is not among them: that somebody is there is what the fog hides. The rest that must
 * not be missed does not go by distance: the hum and the glow before a raid, its arrival, the radio in the pack, and the signal of the beacon.
 */
export const THROUGH_FOG: ReadonlySet<string> = new Set<SimEvent['type']>(['pieceHit', 'pieceGives', 'pieceGone', 'sprung', 'stolen', 'rattle', 'warning']);

export type SignName = 'brush' | 'tread' | 'murmur';

/** The small sounds that give away someone who is near and cannot be seen. `every`: seconds until the same one is heard again. */
export const SIGNS: Record<SignName, { within: number; every: number }> = {
  /** Leaves move where it goes. */
  brush: { within: 14, every: 2.5 },
  /** Feet on open ground. */
  tread: { within: 11, every: 3 },
  /** It stands still: a breath of static. */
  murmur: { within: 11, every: 7 },
};
/**
 * One of the Kept that the fog hides is heard as far off as birds would fall silent for it, and not only as far as one is heard in clear air: otherwise nobody would know that something is out there. It has
 * no mark, and it comes from no side.
 */
export const IN_FOG = { within: 17, every: 5 };
/**
 * One that comes out of the fog is heard clearly and marked in that moment, also if it can be seen: until then nobody could know from where. So near they need more than two seconds to land a
 * blow. At least so many seconds between two times for the same one, or somebody who walks along the edge of the fog would be announced at every step.
 */
export const LOOMS = { every: 5 };
export const SIGN = {
  /** Someone who is hidden for less than this, by a trunk that they pass, is not announced. */
  after: 0.4,
  /** At least this long between two signs, whoever makes them, so that a group does not fill the screen. */
  apart: 0.6,
  /** Slower than this counts as standing, in m/s. */
  moves: 0.6,
  /** For how long after it touched a plant the sound is that of leaves. */
  leaves: 0.5,
};

/**
 * What animals sound like while nothing is wrong, whether they can be seen or not. One that has noticed something makes no sound at all, so the
 * wood falls silent before anything happens. `rate` is the pitch.
 */
export const ANIMAL_SIGNS: Record<AnimalKind, { sound: 'forage' | 'grunt'; within: number; every: number; rate: number }> = {
  crab: { sound: 'forage', within: 9, every: 9, rate: 1.9 },
  hare: { sound: 'forage', within: 10, every: 9, rate: 1.3 },
  deer: { sound: 'forage', within: 13, every: 8, rate: 0.8 },
  // More often, because walking into one hurts.
  boar: { sound: 'grunt', within: 14, every: 5, rate: 1 },
};
/** At least so many seconds between two of them, whoever makes them: they must not fill the edge of the screen. */
export const ANIMALS_APART = 3;

/** How near the middle of a plant somebody brushes against it. Only what has leaves to move is here. */
export const BRUSHES: Partial<Record<NodeKind, number>> = { pine: 1, birch: 0.95, paleTree: 0.95, bush: 0.8, fern: 0.75, reeds: 0.75, herb: 0.55 };

/** How a plant moves then: how far it leans in radians, for how long, and how often it goes to and fro. Trees move less and slower. */
export const SWAY = {
  tree: { lean: 0.055, time: 1.1, beats: 3 },
  plant: { lean: 0.3, time: 0.9, beats: 3 },
};

/** How a piece of a base moves when it is struck: like a plant, but stiffer and quicker. `gives` is how much farther when that blow leaves it about to fall. */
export const STRUCK = { lean: 0.07, time: 0.45, beats: 4, gives: 2.5 };

/** And when it is broken: how quickly it comes down, in m/s², and how far it leans over by then, as a share of its height. */
export const COLLAPSE = { gravity: 11, lean: 0.55 };

/**
 * The ground before a blow that the body alone does not show in time, on every difficulty. Seconds between two times that it stirs, how many more bits fly up each time when the blow is due, and from how far
 * away a boar in the dark is given away by the earth that it throws up.
 */
export const STIRS = { every: 0.07, most: 4, within: 10 } as const;
