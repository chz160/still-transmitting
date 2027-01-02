import type { LightKind } from './light.ts';

/** Numbers of GAME_DESIGN section 3. Every need runs from 100, all is well, down to 0. */

export type Need = 'thirst' | 'warmth' | 'hunger';

export const NEEDS = {
  full: 100,
  /** Below this the need weakens the player. */
  weakBelow: 25,
  /** A warning is given again only after the need has been this far above the point where it was given. */
  rearm: 10,
};

/** Seconds from full to empty. Warmth has no such time: it follows the surroundings. */
export const LASTS = { hunger: 14 * 60, thirst: 10 * 60 };

/** Health lost per second at 0. They add up. */
export const DRAIN: Record<Need, number> = { thirst: 0.45, warmth: 0.4, hunger: 0.35 };

/** What a low need does. The first follows from hunger, the second from thirst, and the others from cold. */
export const WEAK = {
  staminaCap: 60,
  regen: 0.5,
  pace: 0.88,
  /** Swings take this much longer, on top of what empty stamina adds. */
  swing: 1.15,
};

/** Health comes back while hunger and thirst are both above a point and nothing has hurt for a while. */
export const HEALING = { rate: 0.35, above: 50, after: 8 };

export type Region = 'coast' | 'pinewood' | 'fen' | 'orchard' | 'ridge';

/** The warmth that the player settles at: `day` or `night`, plus all that applies, within 0 to 100. */
export const WARMTH = {
  day: 80,
  /** Low enough to weaken but not to harm: that takes water, rain or the ridge as well. A torch is just enough to prevent it. */
  night: 15,
  /** Under the ground, whatever the hour. Cool, but nobody has to hurry. */
  cave: 50,
  region: { coast: 0, pinewood: 0, fen: 0, orchard: 0, ridge: -25 } satisfies Record<Region, number>,
  /**
   * In the open, without a coat, by day and at night, and between the two at dusk and dawn. By day it takes somebody from well to weak in three quarters of a minute, but no lower than `least`,
   * on the ridge either: it is a reason to go to a fire, not a way to die. A wet night was hard enough before.
   */
  rain: { day: -60, night: -25, least: 10 },
  /** The same on the first day, as long as no fire has been built: whoever has only just come ashore has nothing yet to go to. */
  firstRain: -25,
  wading: -15,
  /** Up to the chest in the black water of the Sump. Nobody settles at anything there, with a coat either: it is a matter of seconds. */
  chill: -100,
  torch: 15,
  coat: 30,
  /** What gives off heat, and how near one has to be in metres. */
  heat: { campfire: { warmth: 80, within: 5 }, heater: { warmth: 40, within: 3 } } as Partial<Record<LightKind, { warmth: number; within: number }>>,
  /** Points per second toward that warmth. */
  cooling: 1.2,
  /** The same in that water, and what it takes from health besides, once there is no warmth left. */
  chilling: 5,
  freezing: 2.5,
  warming: 5,
};

/** What the cold looks like. They begin to shiver at the first number, which in the rain is a good quarter of a minute before it weakens them, and do it most from the second down. A cave is just warm enough not to. */
export const SHIVER = { from: 45, most: 25 };

/** Seconds in the rain until they are wet through to look at, and until they are dry again beside a fire and away from one. Only what is seen: the rules go by warmth. */
export const SOAKS = { wet: 15, fire: 6, air: 25 };
