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

/**
 * What spores do to somebody without the mask (GAME_DESIGN section 10). They stop a body like a wall, but nothing says so in words: whoever goes on into them coughs, loses some health and
 * is driven back out.
 */
export const SPORES = {
  /** From here on the figure clears its throat, once in so many seconds, before anything hurts. */
  near: 2.6,
  nearAgain: 20,
  /** From how near the button is for going in, which is no less a try than walking. Nearer than at other caves, or somebody would choke in clean air. From the front of a mouth, or the middle of a gap. */
  reach: 1.4,
  /** Half as wide as the mouth of a cave. */
  mouth: 1.5,
  /** Seconds of leaning into them that it takes, so that whoever only reaches over them for something, or brushes past, is left alone. A dodge is no mistake and needs none. */
  leans: 0.2,
  /** How near counts as touching them, and what part of a step has to point into them. */
  touch: 0.4,
  into: 0.35,
  /** Each time that somebody goes in, and to the last of their health: nobody is stopped from trying until it kills them. Nine tries from full health. */
  damage: 12,
  /** Seconds after such a loss in which they take no more. Whoever goes in again before that coughs and goes back all the same. */
  again: 3,
  /** Seconds that they are driven back, and how far. */
  push: 0.5,
  back: 1.8,
  /** Seconds that it all lasts, and how fast the feet are in what is left of it. */
  lasts: 1.3,
  pace: 0.4,
};
