import type { Stage } from './attention.ts';
import type { ButtonSize } from './controls.ts';

/** Numbers a designer would tune. Times are seconds, distances metres (1 tile = 1 m). */

export const TICK_RATE = 30;
export const DT = 1 / TICK_RATE;

export const PLAYER = {
  radius: 0.3,
  quietSpeed: 2.2,
  walkSpeed: 4.2,
  runSpeed: 5.6,
  /** Joystick tilt up to this is no step at all. */
  deadZone: 0.12,
  /** Joystick tilt below this is a quiet walk. */
  quietTilt: 0.55,
  /** Joystick tilt at or above this is a run. */
  runTilt: 0.97,
  /** How fast velocity follows the stick, per second. High is snappy. */
  accel: 16,
  wadeFactor: 0.6,
  noise: { still: 0, quiet: 1, walk: 4, run: 8 },
  maxHealth: 100,
  maxStamina: 100,
};

/** `breath` is what is enough for a dodge: it takes whatever there is, up to its full price. */
export const STAMINA = { chop: 5, attack: 8, dodge: 18, breath: 1, run: 3.5, regen: 16, regenDelay: 0.6, tiredSwing: 1.4 };

export const DODGE = {
  distance: 3,
  time: 0.28,
  invulnerable: 0.24,
  cooldown: 0.7,
  threatRange: 4,
  /**
   * Without a direction from the stick it looks for room: in how many steps it turns from straight away to right past the enemy, how far it has to get,
   * and how far outside the arc of a blow it has to end if it goes past, in radians.
   */
  turns: 8,
  room: 2,
  aside: 0.2,
};

export const HARVEST = {
  /** Fraction of the swing at which the hit lands. */
  hitAt: 0.42,
  gatherTime: 0.35,
  openTime: 0.7,
  /** Edge-to-edge reach for gathering. */
  reach: 1.15,
  /** Half-metre steps up or down that a hand or tool still reaches. */
  rise: 2,
  /** Seconds for one stroke at a tree or rock. */
  swing: 0.55,
  /** A stroke that takes off less than this looks and sounds feeble. */
  weakBelow: 10,
  /** Seconds before what was harvested can be collected. Wood waits for the trunk to come down. */
  woodDelay: 0.8,
  dropDelay: 0.15,
};

/** How the context button chooses between things of the same priority. Distances are metres. */
export const TARGET = {
  /** What looking straight at something is worth, compared with having it right behind. */
  facing: 1.5,
  /** Something else must be this much better before the button lets go of what it is on. */
  keep: 0.7,
  /** What the button is on may be this much further away than something new. */
  linger: 0.5,
  /** The same for an enemy: less, because this comes off the distance at which the button first lights up. */
  lingerFoe: 0.15,
  /** What the player looks at is within this angle of where they face, in radians. This decides about animals that mean no harm. */
  meant: 0.7,
  /** Something in reach goes before such an animal farther away, unless the player looks past it by this much more than past the animal. */
  square: 0.35,
  /** What the button is on may be this much farther to the side, so that it does not change with every small turn. */
  steady: 0.12,
  /** During a raid the button waits for a damaged piece that the player looks at and that is this many metres out of reach, rather than turn to a tree beside them. */
  rescue: 1,
  /** Unless what they look at goes through this much of a tree or a box that stands in the way, as a share of its width. */
  squarely: 0.25,
  /** Or unless they cannot get past it: they touch it, or nearly do, which is this many metres, and a step ahead takes them less than this share of its length. */
  touch: 0.15,
  wedged: 0.1,
  /** Nobody is asked to cook while someone who fights them is in sight and this near, in metres. */
  fight: 8,
};

/** The landmarks and cave mouths, in metres. */
export const PLACE = { enterReach: 2.4, leaveReach: 1.6, /** The same for what there is to look at in a cave. */ lookReach: 1.6, /** And for a barrier, from its edge. */ barrierReach: 1.7 };

export const PICKUP = {
  autoRadius: 0.95,
  buttonRadius: 1.9,
  delay: 0.35,
  /** Whoever is this near to something that they put down stands on it. With their back to what is there for ever (a way in or out, a box, water, a bag that nothing more fits out of, a page that they have read) they get it, where otherwise that would always come first. In the middle of a pond they need not turn. */
  under: 0.6,
  /** Milliseconds that it is said for how much of a pack was taken, how much is left, and why. That is three things to read, and other messages are one. */
  told: 4000,
};

export const COMBAT = {
  hitAt: 0.35,
  /** Total width of a melee arc in radians. */
  arc: 2.1,
  /** A blow touches a body whose middle is this far beyond the weapon's reach. */
  touch: 0.35,
  /** The step in that goes with a blow, so that it lands on someone just out of reach. The button lights up as far out as this carries. */
  lunge: 0.75,
  /** Where that step ends, beyond the weapon's reach. Well inside `touch`, so that a small move of the enemy does not spoil the blow. */
  stepTo: 0.02,
  /** How far beyond its reach a bow takes aim. A Kept steps back from a swing that starts about this near. */
  aimSlack: 1.1,
  playerKnock: 0.55,
  /** Grace after being hit, so that two enemies cannot land a hit together. */
  hurtGrace: 0.45,
  /** Damage multiplier for hitting someone who is open: a Kept after its blow, or a player in the middle of a swing. */
  openBonus: 1.5,
  /** Damage multiplier for hitting a Kept whose arm is already up. */
  graze: 0.35,
  arrowSpeed: 18,
};

interface Hidden {
  from: number;
  to: number;
  low: number;
  high: number;
}
/** Covered whatever the size of the buttons. */
const ALWAYS: Hidden[] = [
  { from: -Infinity, to: Infinity, low: 6.5, high: Infinity },
  { from: -Infinity, to: Infinity, low: -Infinity, high: -7.3 },
  // At the top left: health, stamina and the clock, and below them the needs.
  { from: -Infinity, to: -4.8, low: 2.5, high: Infinity },
  { from: -Infinity, to: -6.4, low: 1.7, high: Infinity },
  // The stick.
  { from: -Infinity, to: -5.5, low: -Infinity, high: 1.8 },
];
/**
 * Where the controls cover a figure that stands on the ground: between `from` and `to` to the right of the player, and between `low` and `high` up
 * the picture from them, in metres on the ground. For the right hand, by the size of the buttons, and on every screen from 740x360 to 915x412. For the left
 * hand everything is on the other side. The first two of `ALWAYS` are the ends of the picture itself. A Watcher is 2.3 m tall with its hood, so what lies above
 * it begins well below its edge on the screen. A browser test holds this against the real controls.
 */
export const COVERED: Record<ButtonSize, readonly Hidden[]> = {
  small: [
    ...ALWAYS,
    // At the top right: the buttons that turn the picture and pause.
    { from: 6.6, to: Infinity, low: 3.6, high: Infinity },
    // The bag, the quick item with Dodge, and Dodge alone, each with the action button below or beside it.
    { from: 7.8, to: Infinity, low: -Infinity, high: 0.4 },
    { from: 5.8, to: Infinity, low: -Infinity, high: -1.4 },
    { from: 5.4, to: Infinity, low: -Infinity, high: -4.4 },
  ],
  normal: [
    ...ALWAYS,
    { from: 6.6, to: Infinity, low: 3.6, high: Infinity },
    { from: 7.4, to: Infinity, low: -Infinity, high: 1.6 },
    { from: 5, to: Infinity, low: -Infinity, high: -0.4 },
    { from: 4.6, to: Infinity, low: -Infinity, high: -4 },
  ],
  // Here no room is left between the bag and the corner.
  large: [
    ...ALWAYS,
    { from: 6.2, to: Infinity, low: 3.2, high: Infinity },
    { from: 6.6, to: Infinity, low: -Infinity, high: Infinity },
    { from: 3.8, to: Infinity, low: -Infinity, high: 1.2 },
    { from: 3.4, to: Infinity, low: -Infinity, high: -3.2 },
  ],
};
/**
 * Where there is the most room between the controls, so far to the right and up: beside the player between the lower and the upper buttons, since on the other side
 * what shows the needs is in between. The largest buttons leave none there, only above and below. For the left hand it is on the other side as well.
 */
export const OPEN: Record<ButtonSize, readonly { right: readonly [number, number]; up: readonly [number, number] }[]> = {
  small: [{ right: [6.8, 9.6], up: [0.6, 3.4] }],
  normal: [{ right: [6.8, 9.6], up: [1.8, 3.6] }],
  large: [{ right: [-4.6, 5.8], up: [4, 6.2] }, { right: [-5.2, 3.2], up: [-7, -4.6] }],
};
/** So much farther up the picture a step of the ground lifts whoever stands on it, in metres on the ground. */
export const STEP_LIFTS = 0.64;

export const KEPT_AI = {
  accel: 12,

  /* Watching */
  watchMin: 6.8,
  watchMax: 8.8,
  /**
   * The picture is wide but low, and stands diagonally on the map whichever way it is turned. So this is the farthest that a Watcher
   * stands from the player along either diagonal: straight north, east, south or west it has more room than between them.
   */
  watchAcross: 6.6,
  /**
   * By day, and if it is known how the picture is turned, it goes much farther out to the left and right of it: so far to the side, and so far in all.
   * On a screen of 740x360, the narrowest phone, the picture ends 10.8 m to the side, and it runs up to 0.8 m ahead of a player who walks.
   */
  watchSide: 9.6,
  watchFar: 10.4,
  /** While stared at it holds still even if it is this far outside that ring, or every shuffle of the player would move it. */
  watchSlack: 0.3,
  retreatAt: 6,
  /** On its way round the player it cuts no corner that leads nearer than this much more. */
  passBy: 0.3,
  /**
   * Choosing a lookout: how near a tree gives it an edge to stand at, and what that is worth; what it costs for each side that it would be
   * hidden from; and what a metre of walking costs.
   */
  coverNear: 2.3,
  coverWorth: 4,
  hiddenCost: 3,
  walkCost: 0.25,
  /** In that wide ring: what a metre farther from the player is worth, and what it costs to stand where the controls would cover it (`COVERED`). */
  farWorth: 2,
  /** How many places it looks at there where `OPEN` says that there is room. */
  sideTries: 16,
  /** A player who is faster than this is on their way, and it keeps up instead of looking for the best place. */
  walksOff: 1,
  coveredCost: 14,
  /** Parts of its speed that it uses to move from lookout to lookout, and to keep up with a player who walks away. */
  creep: 0.4,
  keepUp: 0.9,
  /** It hurries when it is this far outside the ring. */
  hurryAt: 1,
  /** Seconds of being chased before it leaves for good, and how fast that is forgotten. */
  leaveAfterChase: 6,
  calm: 0.2,
  /** It holds still while the player faces it to within this angle. */
  staredAt: 0.6,
  /** Seconds between moves from one lookout to the next. */
  shiftAfter: [2, 4.5] as const,
  /** How far it goes at least, so that it is seen to have moved. */
  shiftBy: 1.5,
  /** Seconds of watching before it attacks. They pass more slowly while it is stared at. */
  boldAfter: [14, 26] as const,
  boldWatched: 0.75,
  /**
   * How fast they pass in full daylight, by how interested the Kept are. Only while they do no more than watch do they take their time: watching
   * longer must not keep a player safe from those who have come for more. In the dark it is always 1.
   */
  boldByDay: { watch: 0.5, scout: 1, probe: 1, raid: 1 } satisfies Record<Stage, number>,
  /** How fast they pass for one that cannot get at the player at night, because of a fire or closed walls, whether it is stared at or not. */
  boldHeld: 2,

  /* Fighting */
  circleMin: 4,
  circleMax: 6,
  maxAttackers: 2,
  /** Seconds on the ring before a charge: at first, after a real exchange, and after a feint. */
  waitFirst: [4, 5.5] as const,
  waitLong: [3.2, 5] as const,
  waitShort: [1, 1.8] as const,
  /** Part of that wait when the player's back is turned. */
  waitBehind: 0.6,
  /** Seconds that it keeps up a charge, and the most that it spends on a way round first. */
  chargeTime: 2.2,
  detourTime: 12,
  feintChance: 0.35,
  feintStop: 2.5,
  /** The lunge fills the last moments of the wind-up. */
  leapTime: 0.16,
  /** Total width of its blow in radians. */
  strikeArc: 1.9,
  recoverAfterHit: 0.1,
  staggerTime: 0.35,
  hopSpeed: 7.5,
  hopTime: 0.13,

  /* Leaving */
  woundedBelow: 0.3,
  fleeSpeed: 1.05,
  /** Part of its speed that is left to one that is wounded, whatever it does. Below the player's walk, so that also somebody out of breath gains on it. */
  limp: 0.65,
  goneAt: 19,
  goneAfter: 8,
  bodyStays: 10,
  arriveAt: [18, 26] as const,

  /* Getting about */
  sightRange: 18,
  /** Shortest time between two route searches. */
  replan: 0.4,
  /** Seconds of getting nowhere before it drops its route, or, with the player close, turns and fights. */
  stuckFor: 0.6,
  /** The same when a ledge or trunk is between it and the next point of its route. */
  offItsWay: 0.2,
  searchLimit: 1500,
  /** The same for one that is about to turn up, and how many places it tries before it stays away. */
  arriveSearch: 2000,
  arriveTries: 6,
  /** Of two that want the same place before a wall, one is ahead of the other by at least this much, in metres. */
  level: 0.3,
  /** A way round to another part of the ring is short, or not worth it. */
  ringSearch: 150,
  waterCost: 4,
};

/** Kept that fight together. */
export const PACK = {
  /**
   * Least time between two blows, from landing to landing. A dodge can be repeated after 0.7 s, so each blow can be dodged by itself.
   */
  blowGap: 0.9,
  /** Each one more on the ring makes all of them wait this much longer, as a part of the wait. */
  waitMore: 0.2,
  /** Angle between two places on the ring, and how far each one paces to either side of its own, in radians. */
  apart: 1,
  sway: 0.35,
  /** Seconds between two looks at which side to go round. */
  thinkAgain: 0.5,
  /** Two that watch stand at least this far from each other. */
  watchApart: 3,

  /* Nerve and the downed */
  /** The nerve goes when this part of the group is down, or the leader. */
  nerve: 0.5,
  /** Chance to be only downed at zero health, if an ally is this near. */
  downChance: 0.6,
  allyRange: 12,
  /** Seconds that a downed one lasts without help. */
  downTime: 10,
  /** Nobody goes to a downed one while the player stands this close to it. */
  guarded: 2.4,
  grabAt: 0.95,
  dragSpeed: 1.9,
  /** Length of an arm and a body: how far behind the downed one is pulled. */
  haul: 1.15,
  /** It is safe at this distance from the player, or at the shorter one when out of view. */
  dragTo: 13,
  dragToHidden: 9,

  /* Light */
  /** How far outside a fire's light they pace, nearest and farthest. */
  edge: [0.4, 2] as const,
  /** Seconds before they lose interest in someone at a fire or behind closed walls. Visitors go away for the night then (`keptLeave.ts`). Less would be no danger, and much more keeps people from their beds. */
  edgeTime: 25,
  /** How long they walk away rather than run, and at which part of their speed. */
  walksOff: 30,
  walkPace: 0.6,
  /** Nobody else comes to somebody who stays this near to where they were when the visitors gave up, or in the light or behind walls. */
  quietWithin: 20,
  /** Milliseconds that it is said for that they have told the others. That is two things to read. */
  toldFor: 4000,
  /** A light in the player's hand moves with them. They stand at the edge of it if that is not out of the picture, and wait longer. */
  torchRing: 6.8,
  torchWait: 1.5,
  /** Extra cost of a step through a fire's light when looking for a way. */
  lightCost: 6,

  /** How far to its right one goes that bumps into another, in radians. */
  slip: 0.5,
  /** Never more than this many in one area. */
  most: 7,
};

export const CALLER = {
  /** Its own ring, outside the fight but in the picture. */
  near: 6.8,
  far: 8.6,
  /** It backs off when the player is this close, and hits out when they are closer still. */
  backOff: 5.5,
  pressed: 2,
  /** Seconds before its first call, between calls, and after one that was broken off. */
  first: 3.5,
  again: 14,
  brokenOff: 7,
  /** Seconds that a call takes. A hit stops it. */
  time: 1.6,
  /** How far it is heard, and how far away the one that it brings in starts. */
  range: 30,
};

export const HOLLOW = {
  /** Seconds for which it goes on toward the last sound. */
  forget: 5,
  /** After this long without a sound it is startled again by the next one, and stops for a moment. */
  settled: 2.5,
  startle: 0.4,
  /** It hits at the place that it heard from this part of its reach. */
  strikeAt: 0.75,
  /** Seconds between two aimless moves, how far they go, and at what part of its speed. */
  wanderAfter: [3, 6] as const,
  wander: 4,
  /** One that keeps guard stays this near to its post. */
  guards: 1.8,
  shuffle: 0.25,
  /** One that comes to the test island heads for a place this far from the player: near enough to be met, too far to be any threat to the silent. */
  comesTo: [6.5, 8.5] as const,
};

/** Those who keep a post in a cave and can see. */
export const GUARD = {
  /** How near the player has to come to be seen, and seconds until it believes that. */
  sees: 9,
  believes: 0.7,
  /** It goes to see about a noise this near to its post, for so many seconds, at this part of its speed, and then back. */
  looks: 8,
  minds: 3,
  pace: 0.45,
  near: 0.5,
  /** How it turns while it looks about, in radians per second. */
  turns: 0.6,
};

export const BREAKER = {
  /** How far away it notices a structure, and how far from one that it is after it may get on the way round. */
  notices: 16,
  givesUp: 26,
  /** Seconds that it spends on the way to one, and seconds before it tries again for one that it could not get to. */
  patience: 30,
  tryAgain: 20,
  /** Seconds that it goes after whoever hit it or stood in its way. */
  grudge: 6,
  /** It also turns on a player who stands this close. */
  inTheWay: 2.6,
};
