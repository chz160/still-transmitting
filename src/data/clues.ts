import type { CaveId } from './places.ts';
import type { PersonId } from './story.ts';

/**
 * The notes that tell the story, found only in caves (GAME_DESIGN section 12, which has the course of events that they are taken from). Each stands at a letter in the plan of its cave
 * (`data/caves.ts`), and which ones were found is part of the saved game under these names.
 */
export type ClueId =
  | 'marks' | 'chart' | 'logbook'
  | 'seedJars' | 'storeBook' | 'sixCoats' | 'rootSketch'
  | 'pumpLog' | 'waterMarks' | 'wiringPlan' | 'openRadio'
  | 'nameRows' | 'noteSheets' | 'cutCoat' | 'lastDiary';

export interface ClueDef {
  cave: CaveId;
  /** What it is, also in the journal. */
  name: string;
  /** What one sees of it. It stands above the note, and has to go with what lies there. */
  about: string;
  /** What stands there. */
  look: 'wall' | 'halfChart' | 'log' | 'jars' | 'book' | 'coats' | 'drawing' | 'pencil' | 'plan' | 'radio' | 'names' | 'sheets' | 'coat' | 'diary';
  /** The words themselves, a paragraph each. */
  note: readonly string[];
  by: PersonId;
  /** The last day on it, as they wrote it, or nothing. Only those of the expedition count its years. */
  date: string;
  /** The year in which it was written, counted from the landing of the expedition. `NOW` is that of the player. */
  year: number;
}

export const CLUES: Record<ClueId, ClueDef> = {
  marks: {
    cave: 'tidewell', name: 'Marks on the wall', about: 'Scratched into the rock with a nail.', look: 'wall', by: 'joss', date: '', year: 8,
    note: [
      'No sun here. I count tides.',
      'Tide 3. They carried me in and shut the door. Nobody hurt me.',
      'Tide 15. The one who brings water has a jacket from our boat. It is Peter. He does not know me.',
      'Tide 22. Asleep on the floor, I hear singing. I sleep standing now.',
      'Tide 24. Out. The ones down here listen. They cannot see.',
    ],
  },
  chart: {
    cave: 'tidewell', name: 'Half a chart', about: 'A letter on one half of a torn chart.', look: 'halfChart', by: 'bette', date: '24 November', year: 3,
    note: [
      'Do not look for the other half. I tore it off for Dan, so that he could walk north to the beacon and see who was calling. This half is only the shore.',
      'He came back on the 20th without it, and without a word. He took me by the sleeve and pulled, quite gently, the way that he had come.',
    ],
  },
  logbook: {
    cave: 'tidewell', name: 'A ship’s log', about: 'The last pages are cut out.', look: 'log', by: 'edmund', date: '', year: 6,
    note: [
      '12 March. A beacon without a voice, two days now. That is how a ship sounds when nobody is left to speak. We go in.',
      '13 March. A woman on the rocks waved us off with both arms. We took it for joy.',
      '17 March. Nine slept ashore. None of them will come aboard. I have cut out the last pages for letters home.',
    ],
  },

  rootSketch: {
    cave: 'rootcellar', name: 'A drawing of the root', about: 'One root, drawn across a map of the whole island.', look: 'drawing', by: 'judith', date: '2 June, first year', year: 1,
    note: [
      'I dug in the orchard, under the pines, in the fen and by the sea. It is one root. It comes from the hill in the north.',
      'Knock on it here and it lights up at the camp. What it hears in one place, it knows everywhere.',
      'I slept with my ear on it. I am not tired any more.',
    ],
  },
  seedJars: {
    cave: 'rootcellar', name: 'Jars of seed', about: 'Barley in jars. Each label has a number of nights.', look: 'jars', by: 'vale', date: '20 June, first year', year: 1,
    note: [
      'Each jar lay beside the root before I sowed it.',
      'One night: it comes up late.',
      'Three nights: a finger high, and no higher.',
      'Nine nights: nothing. It is not dead. It does not rot. It waits.',
      'Judith cut her thumb in May. It has not healed, and it has not bled. Her bed is the nearest to the root.',
    ],
  },
  storeBook: {
    cave: 'rootcellar', name: 'A store book', about: 'Rations, neatly counted.', look: 'book', by: 'hugh', date: '8 January, fourth year', year: 4,
    note: [
      '1 November. Thirty at supper, with everybody from the boats.',
      '1 December. Twenty-four.',
      '8 January. Nineteen. Nobody has died. First they stop being hungry, then they stop talking, and then they go and stand by the root.',
      'I still lay thirty places. Sometimes one comes in and sits with us for a while.',
    ],
  },
  sixCoats: {
    cave: 'rootcellar', name: 'Six coats', about: 'Six coats on hooks. The name tags are cut out.', look: 'coats', by: 'agnes', date: '10 February, fourth year', year: 4,
    note: [
      'They do not feel the cold, but they come for their coats. I had to cut the names out. Stefan stood in front of his for two days, with a thumb on it.',
      'He is not ill and he is not dead. In my book I write: kept.',
      'Please leave the coats where they are.',
    ],
  },

  pumpLog: {
    cave: 'sump', name: 'A pump log', about: 'The last entry is longer than the others.', look: 'log', by: 'tobias', date: '30 September, second year', year: 2,
    note: [
      'We dug here to find where the root ends. It does not end. On Tuesday it came through the east wall.',
      'Cold slows it. So I have stopped the pumps and opened the sluice, and by winter the basin is full, with a year of work at the bottom.',
      'It slows people as well. Cross quickly, or go round.',
    ],
  },
  waterMarks: {
    cave: 'sump', name: 'Water marks', about: 'Pencil lines on a post, each higher than the last.', look: 'pencil', by: 'agnes', date: '4 November, second year', year: 2,
    note: [
      '7 October. The first step.',
      '14 October. Judith’s knees.',
      '21 October. Her belt. She will not come out. She does not shiver.',
      '28 October. Hugh and I carried her up. In the morning she was back.',
      '4 November. I say good night to her, in case she hears it.',
    ],
  },
  wiringPlan: {
    cave: 'sump', name: 'A plan of the beacon', about: 'One part has a ring around it.', look: 'plan', by: 'tobias', date: '18 March, third year', year: 3,
    note: [
      'One steady note keeps the root drowsy. The ringed part, the modulator, put Imogen’s voice on it: do not come.',
      'It burnt out in January. Now there is only the note, and to a ship that sounds like somebody in need.',
      'I have mended it. Every morning I mean to carry it up to her. Every night I stay and listen instead.',
    ],
  },
  openRadio: {
    cave: 'sump', name: 'An open radio', about: 'Taken apart with care, the screws in a row.', look: 'radio', by: 'stefan', date: '12 October, third year', year: 3,
    note: [
      'This set can hear, but it cannot speak. The rest of it went into the beacon.',
      'Ships find a note without a voice and think that somebody is dying. They call: we hear you, hold on. Tonight it is the Constance.',
      'I shout no until I am hoarse. Then I take the set apart once more. There must be a way.',
    ],
  },

  noteSheets: {
    cave: 'choir', name: 'Sheets of music', about: 'Written by hand, on the backs of labels.', look: 'sheets', by: 'clara', date: '6 May', year: 5,
    note: [
      'One long note from the mast, and under it the root, always a little behind.',
      'In last night’s storm the note went thin for nine minutes. All of them lifted their heads, and they were quick. Then it came back, and they were slow again.',
      'While the root lives, nobody must simply switch that beacon off.',
    ],
  },
  cutCoat: {
    cave: 'choir', name: 'A mended coat', about: 'An engineer’s coat, folded. One elbow is new.', look: 'coat', by: 'vale', date: '2 November, seventh year', year: 7,
    note: [
      'Tobias, this is yours. I have done the elbow.',
      'When I came with fire, you stood in front of the root. You did not hurt me. You held my wrists until it was out. You always took such care of what you were given to run.',
      'It has grown around you now. If I burn it, I burn you.',
    ],
  },
  nameRows: {
    cave: 'choir', name: 'Rows of names', about: 'Scratched into the rock. None is crossed out.', look: 'names', by: 'vale', date: '1 January, ninth year', year: 9,
    note: [
      'Judith Crane. Stefan Moll. Agnes Pell. Hugh Lomax. Tobias Renn. Dan Sorley. Bette Harrow. Clara Wenning. Edmund Thole. Peter Lunn. Joss Merrick.',
      'And those who could no longer tell me theirs.',
      'They came because of me. I cross nobody out, because nobody here has died. There is still room below.',
    ],
  },
  lastDiary: {
    cave: 'choir', name: 'A diary', about: 'Half way down the page the hand changes.', look: 'diary', by: 'vale', date: '', year: 12,
    note: [
      'Eleven years. If the beacon stops, the root wakes. If it goes on, somebody comes. I saw your lights go out on the rocks.',
      'We do not sleep now. We listen. We are not unhappy.',
      'No. I. I am Imogen Vale, and I am sorry about the boats.',
      'Come and call me by my name. I still answer to it, most days.',
    ],
  },
};
export const CLUE_IDS = Object.keys(CLUES) as ClueId[];

/** How many there are to be found, for whoever tells the player. Nothing counts on it. */
export const CLUE_COUNT = CLUE_IDS.length;
