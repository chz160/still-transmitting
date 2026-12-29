/**
 * The few moments that are felt, in ms: on, off, on. Short, or they would drown the next one, and never the only sign of anything: each of them is seen and
 * heard as well, because an iPhone cannot vibrate and many players switch it off.
 */
export const FEEL = {
  /* What the player has to notice */
  hurt: [30, 30, 50],
  /** The Dodge button lights up: a blow or a charge is on its way. */
  coming: [45],
  /** Somebody breaks a piece nearby. */
  falls: [60],
  /** They come out of the trees. */
  raid: [40, 60, 40],
  /** A dry root cracks, and the blind have heard it. */
  underfoot: [12],
  /* What the player's own hand does */
  stroke: [14],
  weakStroke: [8],
  /** A Kept or an animal is hit. */
  struck: [20],
  placed: [12],
  takenDown: [20],
  /** The tree that was felled lands. */
  treeDown: [35],
  /** A press that did nothing. */
  refused: [25],
} as const;
export type Moment = keyof typeof FEEL;

/** Seconds from one warning to the next. A second Kept that raises its arm meanwhile is seen on the button all the same. */
export const COMING_AGAIN = 1.2;
/** How near a piece has to fall, in metres. Farther off it is only heard. */
export const FALLS_WITHIN = 6;
