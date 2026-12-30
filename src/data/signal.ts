/**
 * The beacon in the survivor's radio, which leads from cave to cave (GAME_DESIGN section 12). Times are seconds, distances metres. It is meant to be heard now and then by somebody who is
 * busy with something else, so it is rare: about three times in a day.
 */
export const SIGNAL = {
  /** From one time to the next, by day, at night and in caves. */
  every: { day: 100, night: 180, cave: 180 },
  /** How loud it is then. At night it must not cover anything. */
  gain: { day: 1, night: 0.65, cave: 0.65 },
  /** After a landing. The first one then has a few words of its own. */
  ashore: 30,
  /** After the way in or out of a cave, and after a night or half a day has passed at once. */
  moved: 15,
  /** After the goal has been read in the journal, for whoever wants to know which way. */
  asked: 3,
  /** It waits this long and looks again while something else matters more. */
  waits: 3,
  /** Nobody has to be led to where they are, on the island and under ground. */
  near: { land: 14, cave: 5 },
  /** How far to one side it is heard, from 0 to 1. With a phone on its side the other ear must not go without. */
  aside: 0.6,
  /** Milliseconds that the first one stays, mark and words: there are two lines to read, and then to look which way that is. After that it is as `MARKS` says. */
  explained: 5000,
} as const;

/** What is said at the first of them in a game. It also says what the player is here for, because whoever skipped the opening has only read of a beacon. */
export const SIGNAL_WORDS = 'Find Vale. Your radio picks up her beacon, clearest that way.';
