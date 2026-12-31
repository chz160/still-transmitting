import type { Region } from './needs.ts';

/** What a player steers by, and can find again on the map. */
export type CaveId = 'tidewell' | 'rootcellar' | 'sump' | 'choir';
export type PlaceId =
  | 'wreck' | 'yacht' | 'lifeboats' | 'cabin' | 'tower' | 'giant' | 'seaplane' | 'gauge' | 'camp' | 'glasshouse' | 'mast' | 'pipes'
  | CaveId;

/** What closes a cave, and what stands in some gaps inside. The key gear for each is the item whose tool `clears` it. */
export type Barrier = 'growth' | 'rubble' | 'spores';
/**
 * What the player is told about each: at the button, and on the map for as long as a mouth is shut. It tells what the stuff is like and what will not do, never which thing it takes nor where
 * that is: finding out is the puzzle. Every edge and pick that can be made is of stone, so nobody is sent to look for it among the recipes. Both have to be true inside a cave as well. Spores say
 * nothing at the button. They show what they do (`SPORES`).
 */
export const BARRIERS = {
  growth: { asks: 'Tough as cable. It wants a proper edge', shut: 'Growth as tough as cable fills its mouth. It wants a proper edge.' },
  rubble: { asks: 'Jammed tight. It wants more than stone', shut: 'Rubble blocks the way down, jammed tight. It wants more than stone.' },
  spores: { asks: null, shut: 'The air at its mouth is thick with yellow dust.' },
} as const satisfies Record<Barrier, { asks: string | null; shut: string }>;

export interface PlaceDef {
  name: string;
  /** One line for the map page. No clues: those are found only in caves. */
  about: string;
  region: Region;
  /** The tile in the middle of the plan. */
  x: number;
  y: number;
  /**
   * What stands there, a letter for each tile: `#` is too high to see over, `o` can be seen over but not walked over, `=` is a floor of planks,
   * `*` is where one goes in, `.` is left as it is. Its model in `render/models/landmarks.ts` fills exactly the first two.
   * Whatever is drawn higher than a person's eyes needs a `#`, unless it is as thin as a post, or a Kept would be shown through it.
   */
  plan: readonly string[];
  /** Set for a cave: what is in the way there. */
  cave?: Barrier | 'open';
}

export const PLACES: Record<PlaceId, PlaceDef> = {
  wreck: {
    name: 'The Patient Margaret', about: 'The largest boat of the flotilla. The rocks broke her in two.', region: 'coast', x: 122, y: 178,
    plan: [
      '.ooooo.......',
      'o#####o......',
      'o#####o.ooooo',
      '.ooooo..o####',
      '........o####',
      '........ooooo',
    ],
  },
  yacht: {
    name: 'Second Wind', about: 'A small yacht from the flotilla, thrown up on her side.', region: 'coast', x: 158, y: 158,
    plan: ['.oo.', 'oooo', '#ooo', '#ooo', '.oo.', '.oo.'],
  },
  lifeboats: {
    name: 'The lifeboats', about: 'Three boats, pulled up in a row. Nobody is with them.', region: 'coast', x: 72, y: 172,
    plan: ['oo.oo.oo', 'oo.oo.oo', 'oo.oo.oo', '...oo...'],
  },
  cabin: {
    name: 'The cabin', about: 'Four log walls and no roof. A salvage crew wintered here.', region: 'pinewood', x: 106, y: 128,
    plan: ['ooo#ooo', 'o=====o', 'o=====o', 'o=====o', 'o=====o', 'oo===oo'],
  },
  tower: {
    name: 'Survey tower', about: 'The expedition measured the island from the top.', region: 'pinewood', x: 84, y: 94,
    plan: ['o..o', '....', '....', 'o..o'],
  },
  giant: {
    name: 'The fallen giant', about: 'It was the tallest pine here. It fell long ago.', region: 'pinewood', x: 60, y: 122,
    plan: ['##..........', '##ooooooooo.', '##ooooooooo.', '##..........'],
  },
  seaplane: {
    name: 'The seaplane', about: 'It came down in the fen. Both doors stand open.', region: 'fen', x: 146, y: 114,
    plan: ['....oo....', '....oo....', '....oo....', '.oooooooo.', '....oo....', '....oo....', '....oo....', '...o##o...'],
  },
  gauge: {
    name: 'Gauge house', about: 'A hut on stilts. Somebody measured the water here.', region: 'fen', x: 164, y: 124,
    plan: ['.....', '.###.', '.###.', '=====', '====='],
  },
  camp: {
    name: 'Vale’s camp', about: 'Tents for six. The beds are made.', region: 'orchard', x: 60, y: 56,
    plan: [
      'o#o....o#o..',
      'o#o....o#o..',
      'o#o....o#o..',
      '............',
      '....oo.....o',
      '....oo.....o',
      '............',
      'o#o.........',
      'o#o......oo.',
      'o#o......oo.',
    ],
  },
  glasshouse: {
    name: 'The glasshouse', about: 'Panes in an iron frame, and something pale growing behind them.', region: 'orchard', x: 50, y: 38,
    plan: ['oooooooo', '########', '####o###', 'oooooooo'],
  },
  mast: {
    name: 'The beacon', about: 'Her beacon. It has not stopped in eleven years.', region: 'ridge', x: 132, y: 36,
    plan: ['.......', '.oo....', '.oo.##.', '....##.', '....##.'],
  },
  pipes: {
    name: 'The stone pipes', about: 'Black columns. The wind plays on them.', region: 'ridge', x: 106, y: 48,
    plan: ['.##.o.', '####..', '.###oo', '..o.o.'],
  },
  tidewell: {
    name: 'The Tidewell', about: 'A cave at the foot of the rocks. It smells of the sea.', region: 'coast', x: 42, y: 156, cave: 'open',
    plan: ['.#####.', '#######', '##***##', 'oo***oo'],
  },
  rootcellar: {
    name: 'The Rootcellar', about: 'A cave under the roots of the oldest pines.', region: 'pinewood', x: 44, y: 100, cave: 'growth',
    plan: ['.#####.', '#######', '##***##', 'oo***oo'],
  },
  sump: {
    name: 'The Sump', about: 'A shaft in the fen. Somebody has shored it up with planks.', region: 'fen', x: 170, y: 94, cave: 'rubble',
    plan: ['.#####.', '#######', '##***##', 'oo***oo'],
  },
  choir: {
    name: 'The Choir', about: 'A cave under the beacon. It hums.', region: 'ridge', x: 134, y: 50, cave: 'spores',
    plan: ['.#####.', '#######', '##***##', 'oo***oo'],
  },
};

export const PLACE_IDS = Object.keys(PLACES) as PlaceId[];

/** From how near a place counts as found, in metres from the edge of what stands there. */
export const FOUND_WITHIN = 6;

/** How much of the map one look around adds, in metres. At night it is no more than the player sees. */
export const MAP_SIGHT = 11;
/** The map remembers squares of this many tiles. */
export const MAP_CELL = 4;
