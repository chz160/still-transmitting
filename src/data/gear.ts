import type { ItemId } from './items.ts';

/** What the things of GAME_DESIGN section 9 do that neither fill a need nor strike a blow. Times are seconds, distances metres. */

export const GEAR = {
  /** What is left of a blow of the Kept or of a boar for whoever carries a padded vest. */
  vest: 0.75,
  /** What counts as a drink. Stew is a meal. */
  drinks: new Set<ItemId>(['dirtyWater', 'cleanWater', 'herbTea']) as ReadonlySet<ItemId>,
  /** How many drinks of all kinds together a player carries, without a waterskin and with one. */
  carries: { bare: 3, waterskin: 10 },
};

/** A tin full of scrap on a twisted cord. It rattles until the cord has run down. */
export const DECOY = {
  /** How far it flies from somebody who stands: no farther than can be seen up and down the picture, which shows about 7.7 m each way. Whoever is on the move, faster than `walks`, lets it fall where they are. */
  throws: 7,
  walks: 1.5,
  /** Seconds in the air for all of that way, and the least part of them for a shorter one. */
  flight: 0.55,
  shortest: 0.3,
  /** How long it rattles, and how often that is heard and seen. How far it carries is in `NOISE`. */
  rattles: 20,
  beat: 1,
  /** What is left of it, whether it has run down or was trodden on. */
  leaves: 'scrap' as ItemId,

  /* Those who can see */
  /** A player whom they see this near is more interesting than any tin. */
  sees: 4.5,
  /** They stop and turn their head, then go there at this part of their speed. */
  startle: 0.6,
  pace: 0.7,
  /** They stand this near to it, look at it for so long, and then tread on it. */
  near: 0.8,
  looks: 2.5,
  /** Where it has fallen silent they look about for this long. So does one that finds no way to it. */
  puzzled: 2,
  /** They give up on one that takes them longer to get to. */
  patience: 14,

  /* The blind */
  /** Blows of a Hollow until it is broken. */
  blows: 3,

  /** This long after it has come down it is said if nobody in sight cares. */
  verdict: 1,
};
