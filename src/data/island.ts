import type { Region } from './needs.ts';
import type { NodeKind } from './nodes.ts';

/**
 * The drawing of the island. `sim/world/island.ts` turns it into ground, heights and things to gather, with a fixed seed for the small
 * unevenness only, so it is the same in every game. `npx tsx scripts/draw-island.ts out.png` shows the result from above.
 *
 * All positions are in tiles: x to the east, y to the south. The map is SIZE tiles on a side.
 */
export const SIZE = 208;
export const SEED = 1147;

/** Tiles to a letter of the drawing. */
export const CELL = 4;

/**
 * The regions and their ground, north at the top:
 * Wreck Coast `s` sand `g` shingle `d` dunes; Pinewood `P` dense `p` open `b` birch glade; Drowned Fen `f` sedge `F` reeds `w` pool;
 * Pale Orchard `o` meadow `O` rows of trees `c` choir growth; Cinder Ridge `r` ash `R` rock.
 */
export const DRAWING: readonly string[] = [
  '',
  '',
  '',
  '',
  '                            rrrrrr',
  '                          rrRRRRRRRRrr',
  '         ooo             rrRRRRRRRRRRRrr',
  '       oooooooo         rrRRRRRRRRRRRRRrrr',
  '      ooooOOOOooo     rrrRRRRRRRRRRRRRRrrrr',
  '      ooOOOOOOOooooorrrRRRRRRRRRRRRRRRRrrrr',
  '      oooOOOOOOOOooooorrRRRRRRRRRRRRRRRRRrrr',
  '      ooooOOccOOOOOooorrrRRRRRRRRRRRRRRRRrrr',
  '      ooooccccoOOOOoooorrrRRRRRRRRRRRRRRRrrr',
  '     ooOOOocccoooooOOoorrrrRRRRRRRRRRRRRrrr',
  '     ooOOOOooooooooOOOoorrrrRRRRRRRRRRRrrrr',
  '     oooOOOoooccoooOOOoorrrrrRRRRRRRRRrrrrr',
  '     pooooOOocccooooOooopprrrrRRRRRRrrrrrrr',
  '      pooooOOOcoooooooopppprrrrrRRRrrrrrrrrr',
  '        oooOOOooooooppppPPpprrrrrrrrrrrrrrRrr',
  '         poooooooopppPPPPPPPpprrrrrrrrrffffff',
  '        PPppppppppPPPPPPPPPPPpprrrrrffffffffff',
  '      PPPPPPPPPPPPPPPPPPPPPPPPppffffffFFfffFFff',
  '     ppPPPPPPPPPPPppPPPPPPPPPPppfFFffffFFFFffff',
  '     ppPPPPPPPPPpppppPPPPPPPPppffwwFfffwwFfffff',
  '     ppPPPPPPPPPpppppPPPPPPPPpffFwwFffffwFFfff',
  '     pppPPPPPPPPPpppPPPPPPPPPpffFFffffFffffFwwf',
  '     pppPPPPPPPPPPPPPPPppPPPPpfffffFwwFfffFFwwF',
  '       ppPPPPPPPPPPPPPPpppPPPpffFFfFwwwFffffFFf',
  '       pPPPPPPPPPPPPPPPpppPPPpfFwwFFwwwwFfFffff',
  '      pPPPPPPPPPPPPPPPPPpppPPpfFwwwFwwwwFFwwFf',
  '     ppPPPPPPppPPPPPPPPPppppPpffFwFffwwFffwww',
  '     PPPPPPPppppPPPPPPPPpppppppffffffFFffFww',
  '     PPPPPPPPppPPPPPPPPPpppppppfffFfffffffF',
  '      pPPPPPPPPPPPPPPPppppppPPpffFwwFffffff',
  '        PPPPPPPPPPPPPPpppppPPPPpfFwwFfffww',
  '         ppPPPPPPPPPPppppddpPPPPpfffffFfww',
  '        ddpppPPPPPppppdddddddppppdffffffFfff',
  '       dddddpppppppppdddddddddddddddddfffffddd',
  '       ggddddddpppdddddddddddddddddddddddddddfd',
  '       ggggdddddddddddddddddddddddddddddddddddd',
  '        gggggdddddddddddddddddddddddddddddddddg',
  '          ggggggdddddddddddddddddddddddddddddds',
  '            sggggssdddddddddddddddddddddddddds',
  '              sssgssssdddddddddddddddddddddd',
  '                ssssssssddddddddddddddddds',
  '                   sssss   sssssssssssss',
  '                            sssssssss',
  '',
  '',
  '',
  '',
  '',
];

/** Which region a letter belongs to. */
export const LETTERS: Record<string, Region> = {
  s: 'coast', g: 'coast', d: 'coast', P: 'pinewood', p: 'pinewood', b: 'pinewood', f: 'fen', F: 'fen', w: 'fen', o: 'orchard', O: 'orchard', c: 'orchard', r: 'ridge', R: 'ridge',
};

/** Height of each region's ground in half-metre steps, where nothing below raises it. The sea is at 2. */
export const BASE: Record<Region, number> = { coast: 3.4, pinewood: 5, fen: 2.6, orchard: 5, ridge: 6 };

/** How the land meets the sea: tiles of beach at the water's level, then steps up for each tile inland, and tiles that can be waded. */
export const SHORE: Record<Region, { beach: number; rise: number; wade: number }> = {
  coast: { beach: 4.5, rise: 0.4, wade: 3.5 },
  pinewood: { beach: 2, rise: 0.8, wade: 2 },
  fen: { beach: 2.5, rise: 0.5, wade: 3 },
  orchard: { beach: 2, rise: 0.7, wade: 2 },
  // Cliffs, but for the cove in the north-east.
  ridge: { beach: 0, rise: 9, wade: 1 },
};

/** Rises: at most `h` steps in the middle, gone at distance `r`. With `ledge` they go up in cliffs of so many steps. */
export const HILLS: readonly { x: number; y: number; r: number; h: number; ledge?: number }[] = [
  // The ridge and its shoulders
  { x: 132, y: 36, r: 46, h: 14 },
  { x: 108, y: 44, r: 20, h: 3 },
  { x: 158, y: 50, r: 20, h: 3 },
  // Pinewood: the west height above the Rootcellar, the survey knoll, and rolling ground
  { x: 50, y: 90, r: 24, h: 7, ledge: 3 },
  { x: 84, y: 92, r: 15, h: 4 },
  { x: 58, y: 136, r: 18, h: 3 },
  { x: 118, y: 112, r: 14, h: 2.5 },
  // Orchard: two gentle rises with the camp between them
  { x: 46, y: 36, r: 20, h: 3.5 },
  { x: 84, y: 54, r: 16, h: 3 },
  // Fen: dry islands
  { x: 138, y: 130, r: 11, h: 2 },
  { x: 172, y: 92, r: 12, h: 2.5 },
  { x: 156, y: 100, r: 9, h: 1.6 },
  // Coast: headlands at both ends and dunes in between
  { x: 40, y: 150, r: 18, h: 6 },
  { x: 160, y: 164, r: 13, h: 3 },
  { x: 92, y: 158, r: 9, h: 1.8 },
  { x: 134, y: 160, r: 11, h: 2.2 },
];

/** The ridge climbs in terraces of so many steps, too tall to walk up. Trails cut ramps through them. */
export const TERRACE = 3;

/** Where a cliff comes down to the water: a beach of radius `r`, and `rise` steps a tile up from there, which can be walked. */
export const COVES: readonly { x: number; y: number; r: number; rise: number }[] = [{ x: 169, y: 34, r: 5, rise: 0.6 }];

/** Level ground, for camps and for groups to circle in. Nothing solid grows there. */
export const CLEARINGS: readonly { x: number; y: number; r: number }[] = [
  { x: 106, y: 129, r: 11 }, // the cabin
  { x: 84, y: 94, r: 8 }, // the survey tower
  { x: 47, y: 105, r: 6 }, // before the Rootcellar
  { x: 34, y: 112, r: 6 }, // the west cove
  { x: 72, y: 110, r: 6 }, // a glade halfway west
  { x: 100, y: 102, r: 5 }, // where the trails cross
  { x: 62, y: 57, r: 10 }, // Vale's camp
  { x: 50, y: 44, r: 6 }, // before the glasshouse
  { x: 138, y: 130, r: 8 }, // dry island in the fen
  { x: 168, y: 99, r: 6 }, // before the Sump
  { x: 130, y: 39, r: 8 }, // the beacon
  { x: 134, y: 55, r: 6 }, // before the Choir
  { x: 154, y: 62, r: 9 }, // shelf above the tarn
  { x: 44, y: 163, r: 7 }, // before the Tidewell
];

/** Fresh water that can be waded, with banks that can be walked down. */
export const PONDS: readonly { x: number; y: number; r: number }[] = [
  { x: 92, y: 168, r: 3 }, // where the stream ends behind the beach
  { x: 36, y: 122, r: 3.5 }, // west Pinewood
  { x: 50, y: 66, r: 3.2 }, // the orchard's well pond
  { x: 146, y: 70, r: 4 }, // the tarn under the ridge
];

/** Water that runs. The same rules as for ponds. */
export const STREAM = { width: 2.4, points: [[117, 105], [108, 108], [99, 112], [92, 122], [95, 136], [90, 148], [94, 158], [92, 168]] as const };

/** What a trail is made of. `null` only levels the ground, for beaches. */
export type Surface = 'path' | 'plank' | 'cinder' | null;
/** Every trail is levelled, so that it can be walked from end to end, and crosses water on planks. */
export const TRAILS: readonly { surface: Surface; width: number; points: readonly (readonly [number, number])[] }[] = [
  // From the first beach to Vale's camp
  { surface: 'path', width: 3.2, points: [[106, 172], [103, 160], [109, 148], [107, 137], [112, 124], [106, 112], [100, 102], [92, 98], [84, 90], [76, 80], [70, 70], [60, 63]] },
  // Up to the beacon
  { surface: 'path', width: 3, points: [[100, 102], [112, 96], [120, 86], [126, 76]] },
  { surface: 'cinder', width: 3, points: [[126, 76], [137, 70], [143, 62], [136, 56], [126, 54], [121, 46], [124, 38], [131, 40]] },
  // Through the fen and up the ridge from the east
  { surface: 'path', width: 3, points: [[112, 124], [122, 128], [130, 130]] },
  { surface: 'plank', width: 2.4, points: [[130, 130], [138, 124], [144, 121], [152, 121], [160, 126], [166, 118], [166, 108], [168, 100]] },
  { surface: 'plank', width: 2.4, points: [[168, 100], [160, 92], [156, 82], [152, 74]] },
  { surface: 'cinder', width: 3, points: [[152, 74], [153, 64], [143, 62]] },
  { surface: 'plank', width: 2.4, points: [[166, 108], [176, 112], [184, 112]] },
  { surface: 'path', width: 2.8, points: [[160, 126], [160, 138], [156, 148]] },
  // Along the shore, both ways
  { surface: null, width: 5, points: [[156, 148], [152, 164], [138, 170], [122, 172], [106, 174], [88, 176], [72, 168], [56, 166], [44, 162]] },
  // West: the headland, the cove, the Rootcellar, the glade
  { surface: 'path', width: 3, points: [[44, 162], [54, 156], [50, 146], [42, 138], [40, 128], [38, 116], [32, 112]] },
  { surface: 'path', width: 3, points: [[38, 116], [42, 108], [54, 106], [64, 108], [72, 110], [82, 106], [92, 98]] },
  { surface: 'path', width: 3, points: [[72, 110], [74, 120], [68, 130], [74, 142], [84, 152], [86, 160], [84, 172]] },
  { surface: 'path', width: 2.8, points: [[42, 108], [34, 98], [36, 86], [42, 76], [52, 72], [57, 63]] },
  // A lookout above the Rootcellar
  { surface: 'path', width: 2.8, points: [[36, 87], [43, 86], [50, 91]] },
  // Orchard: the glasshouse, the north cove, and over to the ridge
  { surface: 'path', width: 2.8, points: [[58, 51], [54, 47], [50, 44], [42, 40], [38, 32]] },
  { surface: 'path', width: 2.8, points: [[66, 56], [74, 56], [84, 48], [94, 46], [100, 50]] },
  { surface: 'cinder', width: 3, points: [[100, 50], [108, 54], [114, 52], [121, 46]] },
  // Down to the ridge's cove
  { surface: 'cinder', width: 3, points: [[131, 40], [140, 34], [150, 36], [157, 42], [164, 38], [166, 34]] },
  { surface: 'cinder', width: 3, points: [[157, 42], [156, 52], [153, 62]] },
];

/** Where the sea puts a survivor down. The first one always wakes on the coast; the others are for those who come after (#30). */
export const LANDINGS: Record<Region, { x: number; y: number }> = {
  coast: { x: 106, y: 176 },
  pinewood: { x: 31, y: 112 },
  fen: { x: 183, y: 112 },
  orchard: { x: 37, y: 30 },
  ridge: { x: 167, y: 34 },
};

/**
 * Good places for a base: level ground of radius `r` on a shelf too tall to climb, near fresh water, with a ramp towards each of the points in
 * `ways`. Tests hold the map to that, and the automated player may use them (#16).
 */
export const SITES: readonly { region: Region; x: number; y: number; r: number; ways: readonly (readonly [number, number])[] }[] = [
  { region: 'coast', x: 85, y: 160, r: 5.5, ways: [[84, 151], [84, 172]] },
  { region: 'pinewood', x: 106, y: 128, r: 8, ways: [[108, 141], [113, 121]] },
  { region: 'fen', x: 180, y: 87, r: 6, ways: [[170, 85], [181, 98]] },
  { region: 'ridge', x: 137, y: 78, r: 5.5, ways: [[136, 70], [146, 73]] },
];

/** Chance for each tile that something grows or lies there. Solid things keep apart from each other, so that a body fits between them. */
export const GROWTH: Record<string, Partial<Record<NodeKind, number>>> = {
  s: { driftwood: 0.03, stones: 0.012 },
  g: { stones: 0.05, driftwood: 0.024, boulder: 0.012 },
  d: { bush: 0.02, birch: 0.012, fern: 0.012, stones: 0.008, reeds: 0.004 },
  P: { pine: 0.15, fern: 0.03, herb: 0.006, deadTree: 0.004 },
  p: { pine: 0.055, birch: 0.022, bush: 0.014, fern: 0.035, herb: 0.01, stones: 0.008, boulder: 0.004 },
  b: { birch: 0.07, bush: 0.02, fern: 0.03, herb: 0.02 },
  f: { reeds: 0.035, deadTree: 0.02, herb: 0.02, fern: 0.008 },
  F: { reeds: 0.16, deadTree: 0.03, herb: 0.01 },
  w: { reeds: 0.05 },
  o: { bush: 0.022, paleTree: 0.01, herb: 0.006, stones: 0.006 },
  O: { bush: 0.012 },
  c: { bush: 0.02, paleTree: 0.02 },
  r: { stones: 0.028, boulder: 0.022, deadTree: 0.006 },
  R: { stones: 0.03, boulder: 0.04, deadTree: 0.004 },
};

/** Pale trees stand in rows, this far apart east to west and north to south. Some have died. */
export const ORCHARD = { across: 4, down: 5, gone: 0.2 };

/** What lies together, put there by hand: so many of each, somewhere within `r` of a point. */
export const GROUPS: readonly { x: number; y: number; r: number; of: Partial<Record<NodeKind, number>> }[] = [
  // The first five minutes: everything for an axe and a fire within sight of where the player wakes
  { x: 101, y: 180, r: 4, of: { driftwood: 4 } },
  { x: 112, y: 179, r: 4, of: { driftwood: 3, stones: 2 } },
  { x: 108, y: 171, r: 4, of: { stones: 4, bush: 2 } },
  { x: 92, y: 168, r: 6, of: { reeds: 9, bush: 2 } },
  { x: 99, y: 168, r: 4, of: { bush: 3, fern: 2 } },
  // Around the wrecks
  { x: 122, y: 178, r: 11, of: { crate: 4, wreckage: 7, driftwood: 5 } },
  { x: 158, y: 158, r: 8, of: { crate: 2, wreckage: 4, driftwood: 3 } },
  { x: 72, y: 172, r: 8, of: { crate: 2, wreckage: 3 } },
  { x: 44, y: 164, r: 9, of: { crate: 1, wreckage: 2, stones: 4, driftwood: 3 } },
  { x: 140, y: 172, r: 8, of: { wreckage: 3, driftwood: 5, crate: 1 } },
  { x: 58, y: 166, r: 7, of: { driftwood: 5, wreckage: 2 } },
  // Pinewood
  { x: 106, y: 128, r: 9, of: { crate: 1, bush: 3, stones: 4 } },
  { x: 50, y: 91, r: 5, of: { crate: 1, wreckage: 1, herb: 2 } },
  { x: 72, y: 110, r: 7, of: { herb: 5, bush: 3 } },
  { x: 60, y: 122, r: 8, of: { herb: 4, fern: 6 } },
  { x: 84, y: 94, r: 8, of: { crate: 1, stones: 3 } },
  { x: 36, y: 122, r: 6, of: { reeds: 6 } },
  { x: 33, y: 112, r: 8, of: { driftwood: 4, stones: 4, bush: 3 } },
  // Fen
  { x: 146, y: 114, r: 9, of: { crate: 2, wreckage: 3 } },
  { x: 164, y: 124, r: 6, of: { crate: 1 } },
  { x: 182, y: 112, r: 7, of: { driftwood: 5, stones: 4, bush: 3 } },
  { x: 138, y: 130, r: 8, of: { bush: 3, stones: 4, herb: 3 } },
  // Orchard
  { x: 62, y: 57, r: 10, of: { crate: 4, wreckage: 9 } },
  { x: 50, y: 40, r: 9, of: { crate: 1, wreckage: 6 } },
  { x: 38, y: 30, r: 8, of: { driftwood: 4, stones: 4, bush: 3 } },
  { x: 50, y: 66, r: 6, of: { reeds: 5, herb: 3 } },
  // Ridge
  { x: 130, y: 38, r: 9, of: { crate: 2, wreckage: 3 } },
  { x: 166, y: 35, r: 7, of: { driftwood: 5, stones: 4 } },
  { x: 146, y: 70, r: 7, of: { reeds: 5, bush: 3, deadTree: 3 } },
  { x: 154, y: 62, r: 9, of: { stones: 5, deadTree: 2 } },
  { x: 137, y: 78, r: 11, of: { deadTree: 5, stones: 5, boulder: 2 } },
  { x: 180, y: 87, r: 11, of: { deadTree: 4, stones: 3, reeds: 5, bush: 2 } },
];

/** Rocks in the sea, for the eye. Nobody gets there. */
export const REEFS: readonly { x: number; y: number; r: number; h: number }[] = [
  { x: 130, y: 193, r: 2.2, h: 4 }, { x: 136, y: 195, r: 1.4, h: 3 }, { x: 118, y: 194, r: 1.6, h: 3 }, { x: 88, y: 194, r: 1.8, h: 4 },
  { x: 40, y: 178, r: 2, h: 5 }, { x: 46, y: 181, r: 1.4, h: 3 }, { x: 190, y: 176, r: 2, h: 4 }, { x: 14, y: 104, r: 1.8, h: 4 }, { x: 16, y: 130, r: 1.5, h: 3 },
  { x: 74, y: 28, r: 2, h: 5 }, { x: 78, y: 24, r: 1.5, h: 4 }, { x: 28, y: 22, r: 1.6, h: 3 }, { x: 178, y: 44, r: 2, h: 5 }, { x: 194, y: 102, r: 1.6, h: 3 },
];
