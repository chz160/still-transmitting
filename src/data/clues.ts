import type { CaveId } from './places.ts';

/**
 * What can be found out, and only in caves (GAME_DESIGN section 12). Each stands at a letter in the plan of its cave (`data/caves.ts`), and which ones were found is part of the
 * saved game under these names. So far there is one sentence for each. The notes themselves and the journal come with #32.
 */
export type ClueId = 'marks' | 'chart' | 'logbook';

export interface ClueDef {
  cave: CaveId;
  /** What it is, also for the journal. */
  name: string;
  /** What is said on looking at it, until there is a note to read. */
  about: string;
  /** What stands there. */
  look: 'marks' | 'chart' | 'book';
}

export const CLUES: Record<ClueId, ClueDef> = {
  marks: { cave: 'tidewell', name: 'Marks on the wall', about: 'Someone counted the tides here.', look: 'marks' },
  chart: { cave: 'tidewell', name: 'A torn chart', about: 'A chart of the island. Half of it is gone.', look: 'chart' },
  logbook: { cave: 'tidewell', name: 'A ship’s log', about: 'A ship’s log. The last pages are cut out.', look: 'book' },
};
export const CLUE_IDS = Object.keys(CLUES) as ClueId[];
