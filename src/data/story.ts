import type { CaveId } from './places.ts';

/**
 * Who was on the island before the player, and when. This is the list that the notes (`data/clues.ts`) are checked against, and GAME_DESIGN section 12 tells it in order. Years are counted from
 * the landing of the expedition. `kept` is the year in which somebody stopped being able to write.
 */
export type PersonId = 'vale' | 'tobias' | 'judith' | 'stefan' | 'agnes' | 'hugh' | 'bette' | 'dan' | 'clara' | 'edmund' | 'peter' | 'joss';
/** Boats that are named in the notes. Those of the player's own flotilla are places on the map. */
export type BoatId = 'constance' | 'marigold' | 'goodIntent' | 'linnet';
export interface Boat {
  name: string;
  /** What kind of boat it was. Only where "passenger on the" stands before the name can that be left out, because nobody could take it for anything else. */
  kind: string;
}
export const BOATS: Record<BoatId, Boat> = {
  constance: { name: 'Constance', kind: 'salvage boat' },
  marigold: { name: 'Marigold', kind: '' },
  goodIntent: { name: 'Good Intent', kind: 'cutter' },
  linnet: { name: 'Linnet', kind: 'fishing boat' },
};

export interface Person {
  name: string;
  /** What they were: the job in the expedition, or on the boat. Empty if there is nothing to say but the boat. */
  as: string;
  /** What they came with, if not with the expedition. The pages put the two into words (`ui/people.ts`). */
  boat?: BoatId;
  came: number;
  kept: number;
}

/** The year in which the player comes, the eleventh after the landing. */
export const NOW = 12;

export const PEOPLE: Record<PersonId, Person> = {
  vale: { name: 'Imogen Vale', as: '', came: 1, kept: Infinity },
  tobias: { name: 'Tobias Renn', as: 'engineer', came: 1, kept: 6 },
  judith: { name: 'Judith Crane', as: 'surveyor', came: 1, kept: 1 },
  stefan: { name: 'Stefan Moll', as: 'radio', came: 1, kept: 3 },
  agnes: { name: 'Agnes Pell', as: 'doctor', came: 1, kept: 5 },
  hugh: { name: 'Hugh Lomax', as: 'stores', came: 1, kept: 4 },
  bette: { name: 'Bette Harrow', as: '', boat: 'constance', came: 3, kept: 4 },
  dan: { name: 'Dan Sorley', as: '', boat: 'constance', came: 3, kept: 3 },
  clara: { name: 'Clara Wenning', as: 'passenger', boat: 'marigold', came: 4, kept: 5 },
  edmund: { name: 'Edmund Thole', as: '', boat: 'goodIntent', came: 6, kept: 6 },
  peter: { name: 'Peter Lunn', as: '', boat: 'linnet', came: 8, kept: 8 },
  joss: { name: 'Joss Merrick', as: '', boat: 'linnet', came: 8, kept: 8 },
};

const TIMES = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven'];
/** How long ago something was written, as the survivor would put it. */
export const ago = (year: number): string => (year >= NOW ? 'not long ago' : `${TIMES[NOW - year] ?? NOW - year} year${NOW - year === 1 ? '' : 's'} ago`);

/** Where Vale is. The signal leads there in the end. */
export const LAST_CAVE: CaveId = 'choir';

/**
 * What the player is to do now, for the journal. Each has to be true whenever it is said, can be understood alone, and names only what somebody has seen or held. Those with `Near` are for
 * somebody who is so close that the signal keeps quiet (`SIGNAL.near`): a sentence that sends them after it would have them wait for nothing.
 */
export const GOALS = {
  /** `{cave}` is one that has been found, `{item}` gear that was in somebody's bag before. */
  cave: 'Find Vale. The signal leads to {cave}.',
  caveNear: 'Find Vale. You are close to {cave}, so the signal is quiet.',
  unseen: 'Find Vale. The signal leads to a place that you have not seen yet.',
  unseenNear: 'Find Vale. You are close to a place that you have not seen yet, so the signal is quiet.',
  gear: 'Find Vale. There is something in {cave} that you will need, and the signal leads there.',
  gearNear: 'Find Vale. There is something in {cave} that you will need, and you are close to it.',
  here: 'Find Vale. There is something in this cave that you will need first.',
  fetch: 'Find Vale. The {item} will be of use yet, and the signal leads to where it lies.',
  fetchNear: 'Find Vale. The {item} will be of use yet, and you are close to it.',
  out: 'Find Vale. The signal leads out of this cave.',
  outNear: 'Find Vale. You are close to the way out of this cave, so the signal is quiet.',
  /**
   * Taken alive, still in the cave that they woke in, and what they carried lies there outside the cell as it was thrown down. Once they have opened it this is not said any more, also if some of it has to
   * stay there for want of room (`withoutRadio` in `sim/systems/signal.ts`).
   */
  captive: 'Find Vale. The signal comes once you have your things back, and they are in this cave.',
  end: 'Find Vale. The signal ends in this cave.',
} as const;

/** Once somebody has met her. She is where she was, so all that leads to her goes on, but nobody has to find her any more: `met` stands in the place of `find`. */
export const GOALS_MET = {
  find: 'Find Vale.',
  met: 'Get to Vale.',
  talk: 'Talk to Vale. She is in the last room of this cave.',
  warden: 'Get past the engineer. He keeps the root in the last room of this cave, and goes on where he was.',
  root: 'Something is to be decided at the root, in the last room of this cave. The engineer has sat down, and the way to it is open.',
} as const;

/** For whoever has asked at the root to be led to the modulator. What is not in here is said as above, with `find` in front of it. */
export const GOALS_SEEK = {
  find: 'Fetch the modulator for the beacon.',
  here: 'Fetch the modulator for the beacon. The signal leads to where it lies.',
  close: 'Fetch the modulator for the beacon. You are close to it, so the signal is quiet.',
  cave: 'Fetch the modulator for the beacon. It is in {cave}, and the signal leads there.',
  caveClose: 'Fetch the modulator for the beacon. It is in {cave}, and you are close to that.',
} as const;

/** Once it is decided. Nobody has to do anything any more. */
export const GOALS_AFTER = {
  silence: 'The beacon is silent, and nobody will follow it here again. You are still on the island. Live.',
  transmit: 'The beacon says what it was put up to say. No Kept goes near the mast. You are still on the island. Live.',
  captive: 'What you carried lies in this cave, outside the cell.',
} as const;
