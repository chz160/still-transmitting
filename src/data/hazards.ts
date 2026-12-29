/** What each cave asks of a player besides its keepers (GAME_DESIGN section 10). Each is a kind of ground, so it can be seen before it is stepped on. Times are seconds, distances metres. */

/** Dry roots that crack underfoot, water that is as cold as ice, and pores that the root breathes through. */
export type HazardId = 'roots' | 'chill' | 'pores';

export const HAZARDS = {
  /** From how near a hazard is told in words, and how long somebody has to have been away from it before it is told again. */
  tellWithin: 3,
  again: 90,
};

/** The crack itself. A quiet step makes none. How far it is heard is in `data/noise.ts`. */
export const ROOTS = { dodgeEvery: 0.15 };

/** Water up to the chest. How cold it is stands in `WARMTH`. */
export const CHILL = {
  /** Part of the usual speed. */
  wade: 0.45,
};

/** The root under the mast breathes, always at the same pace: it swells with light and sound, then blows spores out of its pores, then rests. */
export const BREATH = {
  every: 7,
  /** Between the first light and the blow. Enough to walk off the widest field of pores. */
  swell: 2,
  blows: 1.2,
  /** A thick cloud gets through any filter. Twice in one blow at most, for one who stays in it. */
  damage: 10,
  hurts: 0.7,
  /** From how far away it is heard. The light can be seen from farther. */
  within: 14,
  /** How much brighter the root is at its brightest. */
  light: 0.75,
};

/** From how near the mouth of the Choir, or spores in a gap, the mask is on. */
export const MASK = { within: 3.5 };
