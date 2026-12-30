import type { CaveId } from './places.ts';

/**
 * Who was on the island before the player, and when. This is the list that the notes (`data/clues.ts`) are checked against, and GAME_DESIGN section 12 tells it in order. Years are counted from
 * the landing of the expedition. `kept` is the year in which somebody stopped being able to write.
 */
export type PersonId = 'vale' | 'tobias' | 'judith' | 'stefan' | 'agnes' | 'hugh' | 'bette' | 'dan' | 'clara' | 'edmund' | 'peter' | 'joss';
export interface Person {
  name: string;
  /** What stands behind the name under a note. */
  as: string;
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
  bette: { name: 'Bette Harrow', as: 'salvage boat Constance', came: 3, kept: 4 },
  dan: { name: 'Dan Sorley', as: 'salvage boat Constance', came: 3, kept: 3 },
  clara: { name: 'Clara Wenning', as: 'passenger, the Marigold', came: 4, kept: 5 },
  edmund: { name: 'Edmund Thole', as: 'cutter Good Intent', came: 6, kept: 6 },
  peter: { name: 'Peter Lunn', as: 'the Linnet', came: 8, kept: 8 },
  joss: { name: 'Joss Merrick', as: 'the Linnet', came: 8, kept: 8 },
};
/** Boats that are named in the notes. Those of the player's own flotilla are places on the map. */
export const BOATS = ['Constance', 'Good Intent', 'Marigold', 'Linnet'] as const;

const TIMES = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven'];
/** How long ago something was written, as the survivor would put it. */
export const ago = (year: number): string => (year >= NOW ? 'not long ago' : `${TIMES[NOW - year] ?? NOW - year} year${NOW - year === 1 ? '' : 's'} ago`);

/** The first words of a new game. Under 60 of them, and whoever comes ashore after the first does not get them again. */
export const OPENING = [
  'Eleven years ago Dr. Imogen Vale’s expedition fell silent on this island. Only her beacon still sends.',
  'Your boats followed it to help. Last night the rocks broke them, and you are alone on the beach.',
  'Stay alive. Find Vale. Her beacon will show you the way.',
] as const;

/** Where Vale is. The signal leads there in the end. */
export const LAST_CAVE: CaveId = 'choir';

/** What the player is to do now, for the journal. Each has to be true whenever it is said, and names only what somebody has seen or held. */
export const GOALS = {
  /** `{cave}` is one that has been found, `{item}` gear that was in somebody's bag before. */
  cave: 'Find Vale. The signal leads to {cave}.',
  unseen: 'Find Vale. The signal leads to a place that you have not seen yet.',
  gear: 'Find Vale. There is something in {cave} that you will need, and the signal leads there.',
  here: 'Find Vale. There is something in this cave that you will need first.',
  fetch: 'Find Vale. You need the {item} for that, and the signal leads to where it lies.',
  out: 'Find Vale. The signal leads out of this cave.',
  end: 'Find Vale. The signal ends in this cave.',
} as const;
