import type { KeptType } from './enemies.ts';

/** What is different on the island once somebody has decided at the root (GAME_DESIGN section 1, "Afterwards"). Times are seconds, distances metres. */

/** The two ends of the story. */
export const ENDS = ['silence', 'transmit'] as const;
export type EndId = (typeof ENDS)[number];

export const AFTER = {
  /** The beacon is silent and the root is dead: nobody leads the Kept any more. */
  silence: {
    /** The part that is left of everything that adds to their attention. */
    gains: 0.5,
    /** The most who come in a raid, also with those whom a Caller would bring. */
    raid: 3,
  },
  /** The beacon says what it was meant to say, and none of the Kept goes near it. */
  transmit: {
    /** How far around the mast. */
    haven: 14,
    /** They turn round a little before that, so that nobody stands on the line. */
    edge: 1,
    /** From one line of the warning to the next. */
    every: 30,
    /** How far it is heard, which is a little farther than nobody comes. */
    heard: 18,
  },
  /** After the next survivor has come ashore, until they are told what was decided before them. By then their name and the first message have gone. */
  told: 12,
} as const;

/** The root can be reached from so far off its bark. */
export const ROOT = { reach: 1.3 } as const;

/** Those who are left of a raid that is made for more. The first of them are always there (`RAID.party`). */
export const cut = (party: readonly KeptType[], most: number): readonly KeptType[] => party.slice(0, most);

/** What the beacon says for good. Vale wrote it eleven years ago, and it is the one text of hers that is meant for everybody. The ending shows the same lines. */
export const WARNING = [
  'This is Imogen Vale. Do not come to this light.',
  'There is nobody here to save. Turn your boat round.',
  'The light is a warning. It was always meant as one.',
  'We are well enough. Stay away, and stay as you are.',
] as const;
