import type { CaveId } from './places.ts';

/**
 * What can be found out, and only in caves (GAME_DESIGN section 12). Each stands at a letter in the plan of its cave (`data/caves.ts`), and which ones were found is part of the
 * saved game under these names. So far there is one sentence for each. The notes themselves and the journal come with #32.
 */
export type ClueId =
  | 'marks' | 'chart' | 'logbook'
  | 'seedJars' | 'storeBook' | 'sixCoats' | 'rootSketch'
  | 'pumpLog' | 'waterMarks' | 'wiringPlan' | 'openRadio'
  | 'nameRows' | 'noteSheets' | 'cutCoat' | 'lastDiary';

export interface ClueDef {
  cave: CaveId;
  /** What it is, also for the journal. */
  name: string;
  /** What is said on looking at it, until there is a note to read. */
  about: string;
  /** What stands there. */
  look: 'marks' | 'chart' | 'book' | 'jars' | 'coats' | 'radio';
}

export const CLUES: Record<ClueId, ClueDef> = {
  marks: { cave: 'tidewell', name: 'Marks on the wall', about: 'Someone counted the tides here.', look: 'marks' },
  chart: { cave: 'tidewell', name: 'A torn chart', about: 'A chart of the island. Half of it is gone.', look: 'chart' },
  logbook: { cave: 'tidewell', name: 'A ship’s log', about: 'A ship’s log. The last pages are cut out.', look: 'book' },

  seedJars: { cave: 'rootcellar', name: 'Jars on a shelf', about: 'Seeds in jars. Each label has a date and a dose.', look: 'jars' },
  storeBook: { cave: 'rootcellar', name: 'A store book', about: 'Rations for thirty. Later only for nineteen.', look: 'book' },
  sixCoats: { cave: 'rootcellar', name: 'Six coats', about: 'Six coats on hooks. The name tags are cut out.', look: 'coats' },
  rootSketch: { cave: 'rootcellar', name: 'A sketch of the roots', about: 'A drawing of the roots. They are all one plant.', look: 'chart' },

  pumpLog: { cave: 'sump', name: 'A pump log', about: 'A pump log. They let the water in on purpose.', look: 'book' },
  waterMarks: { cave: 'sump', name: 'Water marks', about: 'Water marks with dates, higher every week.', look: 'marks' },
  wiringPlan: { cave: 'sump', name: 'A wiring plan', about: 'A plan of the beacon. One part has a ring around it.', look: 'chart' },
  openRadio: { cave: 'sump', name: 'An open radio', about: 'A radio, taken apart with care. It never sent a word.', look: 'radio' },

  nameRows: { cave: 'choir', name: 'Rows of names', about: 'Names, scratched in rows. None is crossed out.', look: 'marks' },
  noteSheets: { cave: 'choir', name: 'Sheets of notes', about: 'The tones of the beacon, written down as music.', look: 'chart' },
  cutCoat: { cave: 'choir', name: 'Good coats', about: 'Expedition coats, folded. Nobody has worn them for years.', look: 'coats' },
  lastDiary: { cave: 'choir', name: 'A diary', about: 'A diary. Half way through it says we, and not I.', look: 'book' },
};
export const CLUE_IDS = Object.keys(CLUES) as ClueId[];
