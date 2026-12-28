import type { ItemId } from './items.ts';
import type { Region } from './needs.ts';

/** The animals of the island. Distances are metres, times seconds, speeds metres per second. */
export type AnimalKind = 'crab' | 'hare' | 'deer' | 'boar';

/** How far away an animal notices the player, by how they move. Someone behind it gets nearer: see `ANIMAL_AI.behind`. */
export interface Wary {
  still: number;
  quiet: number;
  walk: number;
  run: number;
}

export interface AnimalDef {
  name: string;
  hp: number;
  radius: number;
  /** While it feeds, and while it runs for its life. The player walks at 4.2 and runs at 5.6. */
  walk: number;
  run: number;
  /** Speed with less than half of its health left, as a part of `run`. This is what makes a chase after the first arrow worth it. */
  lame: number;
  wary: Wary;
  /** Seconds that it stares at the player before it bolts, unless they stop or go away. */
  nerve: number;
  /** It does not wait that long for someone this near. */
  bolt: number;
  /** It runs from any of the Kept this near, and stares at them from farther away than that. */
  fears: number;
  stares: number;
  /** It stops running when it has got this far from what it ran from. */
  safe: number;
  drops: readonly { item: ItemId; n: number }[];
  /** Only those that hit back have this. */
  fights?: Charge;
}

/** How a boar attacks: it scrapes the ground, then runs in a straight line, then stands there and pants. */
export interface Charge {
  /** It attacks whoever comes this near, also without having been hurt. */
  within: number;
  damage: number;
  /** Never below 0.45. It turns with the player for the first part of it only. */
  windup: number;
  aims: number;
  speed: number;
  /** An angry one comes this near before it charges. */
  from: number;
  /** Longest straight run. */
  distance: number;
  /** From middle to middle, beyond the two bodies. */
  touch: number;
  /** The player's opening. It is longer if the run ended at a tree, a wall or a rock. */
  recover: number;
  stunned: number;
  /** An angry one trots after the player, but not for longer than this, not farther than that, and not if it cannot get there. */
  trot: number;
  angry: number;
  givesUp: number;
  /** Seconds that it looks for a way to somebody it cannot run straight at, and how long it leaves them alone when it has found none. */
  seeks: number;
  spares: number;
  /** Seconds that it stays angry after the pause that follows a hit, so that whoever runs away then gets away. */
  sated: number;
}

/**
 * The boar's health, damage and distance are those of GAME_DESIGN section 10. The rest is set so that an arrow kills a hare, that a deer takes one
 * arrow and a short chase, and that three deer or boars make a coat. A hare gives as much as a snare does, because that is what a snare catches.
 */
export const ANIMALS: Record<AnimalKind, AnimalDef> = {
  crab: {
    name: 'Shore crab', hp: 12, radius: 0.22, walk: 0.5, run: 1.7, lame: 0.8,
    wary: { still: 1, quiet: 1.6, walk: 3, run: 4 }, nerve: 0.5, bolt: 2, fears: 3, stares: 4, safe: 6,
    drops: [{ item: 'rawMeat', n: 1 }],
  },
  hare: {
    name: 'Hare', hp: 10, radius: 0.2, walk: 1.3, run: 7.8, lame: 0.6,
    wary: { still: 2, quiet: 3.4, walk: 8, run: 11 }, nerve: 1, bolt: 3, fears: 8, stares: 13, safe: 14,
    drops: [{ item: 'rawMeat', n: 2 }],
  },
  deer: {
    name: 'Deer', hp: 50, radius: 0.4, walk: 1.2, run: 7.4, lame: 0.58,
    wary: { still: 3, quiet: 5, walk: 10, run: 14 }, nerve: 1.4, bolt: 4, fears: 9, stares: 14, safe: 19,
    drops: [{ item: 'hide', n: 2 }, { item: 'rawMeat', n: 2 }],
  },
  boar: {
    name: 'Boar', hp: 60, radius: 0.42, walk: 0.9, run: 5.4, lame: 0.9,
    wary: { still: 5, quiet: 6, walk: 9, run: 11 }, nerve: 99, bolt: 0, fears: 7, stares: 11, safe: 14,
    drops: [{ item: 'hide', n: 2 }, { item: 'rawMeat', n: 3 }],
    fights: { within: 5, damage: 16, windup: 0.8, aims: 0.4, speed: 9, from: 7, distance: 8.5, touch: 0.12, recover: 1.05, stunned: 1.8, trot: 5.2, angry: 12, givesUp: 16, seeks: 2, spares: 20, sated: 0.5 },
  },
};
export const ANIMAL_KINDS = Object.keys(ANIMALS) as AnimalKind[];

/**
 * How many live in each region, and how many days pass before another one takes the place of one that is gone. Twelve hides walk about in the
 * Pinewood and eight in the Fen at any time: enough for a coat and a satchel from either before the first new ones come.
 */
export const LIVES: Record<AnimalKind, { region: Region; n: number; days: number }> = {
  crab: { region: 'coast', n: 14, days: 1 },
  hare: { region: 'pinewood', n: 8, days: 1 },
  deer: { region: 'pinewood', n: 6, days: 1.5 },
  boar: { region: 'fen', n: 4, days: 2 },
};

export const ANIMAL_AI = {
  /** Those farther from the player than this stand still and cost next to nothing. Well beyond the edge of the picture and what can be heard. */
  awake: 38,
  accel: 14,
  /** Seconds between two looks around, and between two choices of the way to run. */
  look: 0.2,
  steer: 0.25,
  /** The part of its `wary` distances at which it notices someone behind it, and how far to its side that begins, in radians. */
  behind: 0.6,
  blind: 1.9,
  /** A noise that carries this much farther than to the animal makes it run. A fainter one makes it look up. */
  startle: 3,
  /** Seconds that it goes on staring after the last thing that it noticed. */
  calm: 2.6,
  /** Seconds of feeding between two walks, and how far such a walk leads. It stays about this near to where it lives. */
  feeds: [2.5, 6.5] as const,
  strolls: [1.5, 4.5] as const,
  home: 9,
  /** Seconds that it runs at the least, and the most that it keeps it up. */
  flees: [1.2, 7] as const,
  /** Others of its kind this near run with it. */
  herd: 7,
  /** What counts when it picks a way to run: away from danger, room ahead, and going on as it goes. */
  away: 1,
  room: 1.3,
  onward: 0.25,
  /** How far ahead it looks for that. */
  ahead: 3,
  /** Knocked back by a hit. */
  knock: 0.35,
  staggers: 0.25,
  /** Damage is multiplied by this for one that has not noticed the player, except a boar: that would be dead before it is dangerous. */
  ambush: 1.5,
  /** Seconds of getting nowhere before it gives up on where it was going. */
  stuck: 0.5,
  /** Seconds that a dead one lies there, and before what it gives can be picked up. */
  lies: 3,
  dropDelay: 0.5,
};

/** Where new ones may turn up. */
export const ARRIVAL = {
  /** Not in sight, and not in the picture either. */
  player: 30,
  /** Nowhere near anything built. */
  base: 9,
  /** Of the same kind. Any closer they would be a crowd in one place and nobody elsewhere. */
  apart: 6,
  tries: 60,
  /** Crabs live this near to the water. */
  shore: 5,
};
