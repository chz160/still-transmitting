/**
 * The beacon in the survivor's radio, which leads from cave to cave (GAME_DESIGN section 12). Times are seconds, distances metres. It is meant to be heard now and then by somebody who is
 * busy with something else, so it is rare: about three times in a day.
 */
export const SIGNAL = {
  /** From one time to the next, by day, at night and in caves. */
  every: { day: 100, night: 180, cave: 180 },
  /** How loud it is then. At night it must not cover anything. */
  gain: { day: 1, night: 0.65, cave: 0.65 },
  /** After a landing. That one has a few words of its own. */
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
  /** The same where there is no arrow (`data/difficulty.ts`): then it takes ears to know the way. */
  byEar: 0.95,
  /** Milliseconds that one with words stays, mark and words: there are two lines to read, and then to look which way that is. Every other is as `MARKS` says. */
  explained: 5000,
} as const;

/** Who gets `SIGNAL_WORDS`, and what counts as following the signal. A player who missed them among all that is new took it for a sound of the place (#200). */
export const SIGNAL_TOLD = {
  /** To one survivor at most, with one signal each, as long as nobody in this game follows it. Once that is so, or without tips, every survivor is told once. */
  times: 3,
  /** So many of them may come on one day. Each after that waits for a later day than the one before it, for whoever has too much else to think of at first. */
  together: 2,
  /** They follow it once they have got there so often. Once may be luck. */
  follows: 2,
  /**
   * Got there: heard from at least so many metres away, and within so many seconds they are so close to where it leads that it keeps quiet (`near`). To have come some way nearer says little: of 24 players
   * who only wandered about for seven minutes, 21 had come 25 m nearer at some time, and 8 had got there.
   */
  from: 25,
  within: 60,
} as const;

/** What it is there for. It also says what the player is here for, because whoever skipped the opening has only read of a beacon. It does not say what is there. */
export const SIGNAL_WORDS = 'Find Vale. Your radio picks up her signal. Follow the arrow.';
/** The same where no arrow shows it. */
export const SIGNAL_BY_EAR = 'Find Vale. Your radio picks up her signal. Listen which side it comes from.';
/** Under the goal in the journal where there is no arrow, whenever reading it brings the signal again (`asked`). */
export const SIGNAL_AGAIN = 'Close this to hear the signal again.';
