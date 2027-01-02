import type { ClueId } from './clues.ts';
import type { KeptType } from './enemies.ts';
import type { HazardId } from './hazards.ts';
import type { ItemId } from './items.ts';
import type { LightKind } from './light.ts';
import type { Mood } from './music.ts';
import type { NodeKind } from './nodes.ts';
import type { CaveId } from './places.ts';
import type { StationId } from './puzzles.ts';
import type { Bed } from './sounds.ts';

/**
 * The places under the ground, drawn as text maps: one letter for each square metre, north at the top. "Under the ground" in docs/ARCHITECTURE.md says
 * what becomes of them. What is not drawn is solid rock, and the builder puts more of it all around, so that the picture never shows an edge. Another
 * cave is one more entry in `CAVES`: nothing else knows how many there are or how large they are. What lies on the floor needs floor on all eight sides, or the
 * rock beside it hides it from the camera (a test looks at that).
 */
export interface CavePlan {
  rows: readonly string[];
  /** What lies there from the beginning, by its letter in the plan. */
  gear: Readonly<Record<string, ItemId>>;
  /** What can be looked at there and is remembered, by its letter. */
  clues: Readonly<Record<string, ClueId>>;
  /** Where its puzzle is worked on, by its letter, which can be that of something that is locked in there, and the line that joins that up: points in the plan, from tile to tile. */
  stations?: Readonly<Record<string, StationId>>;
  cable?: readonly (readonly [x: number, y: number])[];
  /** More such lines, which leave it somewhere. */
  branches?: readonly (readonly (readonly [x: number, y: number])[])[];
  /** Stations that stand where a letter would be in the way of what the ground is there: on planks, under water or in the pit. `holds`: what is locked in it. */
  sits?: Partial<Record<StationId, { at: readonly [x: number, y: number]; holds?: ItemId }>>;
  /** Where the bed of the water goes down further, tile for tile from its north-west corner, in half metres below the floor of the cave. Nobody gets in there before all of the water is gone (`systems/water.ts`). */
  pit?: { at: readonly [x: number, y: number]; depth: readonly string[]; /** Where what fills it runs in: a point on the face of the rock, north of the water. */ runsIn: readonly [x: number, y: number] };
  /** Where gear lay in games from before there was a puzzle around it, for those who have been near it there. */
  before?: Partial<Record<ItemId, readonly [x: number, y: number]>>;
  /** The tile from which the lamps of the expedition are counted in saved games. It must stay when what gives them power moves. Without it that is where it stands. */
  lampsFrom?: readonly [x: number, y: number];
  look: CaveLook;
  /** The music in there, and what is always heard. Neither says anything about who else is there. */
  sound: { mood: Mood; bed: Bed };
}

/** Colours of one cave. Three tones for what is seen from above, one for the sides. */
export interface CaveLook {
  /** A room that is under water, by its digit: so many metres lower than what leads to it, and with so much water over its floor. It only looks like that (`render/sunk.ts`). */
  sunk?: { room: number; by: number; water: number };
  floor: { top: readonly [number, number, number]; side: number; /** In a doorway. */ worn: number };
  rock: { top: readonly [number, number, number]; side: number };
  /** The ground of its hazard. It has a shape of its own as well, so nobody has to go by the colour. */
  hazard?: { top: readonly [number, number, number]; side: number };
  /** The little light that is everywhere, from above and from below, and how strong it is. */
  sky: number;
  ground: number;
  ambient: number;
  /** Where nothing is to be seen. */
  dark: number;
}

/** What a letter stands for that is more than ground. Everything here stands on the floor of the cave. */
export const CAVE_THINGS: Record<string, NodeKind> = { D: 'cellDoor', O: 'boulder', o: 'boulder', c: 'crate', s: 'stones', w: 'wreckage', d: 'driftwood', G: 'growth', R: 'rubble', S: 'spores' };
/** Ground that asks for care. A cave has one kind at most. */
export const CAVE_HAZARDS: Record<string, HazardId> = { r: 'roots', '^': 'chill', '*': 'pores' };
/** Who keeps watch at a letter. The guards of captives are at `H`. */
export const CAVE_KEPT: Record<string, KeptType> = { h: 'hollow', v: 'watcher', y: 'caller', b: 'breaker' };
/**
 * Solid things that are only there for the look of the place: roots that hold up the roof, pumps, and the heart of the root, which is three metres across. And the relays of the beacon, which the Warden can run
 * into (`data/warden.ts`). Then what the expedition had in its store: nobody can take any of it, so none of it looks like what can be taken (`crate`, `wreckage`).
 */
export type DecorKind = 'trunk' | 'pump' | 'heart' | 'relay' | 'tins' | 'coils' | 'rack' | 'cases' | 'shelf' | 'heater';
/** How many tiles each fills on every side of its own, whether it is too high to see over, and whether it has the rock at its back and its face to the room, or to which side its face is anyway, in quarters. */
export const DECOR: Record<DecorKind, { half: number; high: boolean; wall?: true; faces?: number }> = {
  trunk: { half: 0, high: true }, pump: { half: 0, high: false }, heart: { half: 1, high: true }, relay: { half: 0, high: false },
  tins: { half: 0, high: false, wall: true }, coils: { half: 0, high: false, wall: true }, rack: { half: 0, high: false, wall: true }, cases: { half: 0, high: false, wall: true },
  shelf: { half: 0, high: true, faces: 1 }, heater: { half: 0, high: false, faces: 0 },
};
export const CAVE_DECOR: Record<string, DecorKind> = { t: 'trunk', p: 'pump', Q: 'heart', '&': 'relay', '[': 'tins', ']': 'coils', '|': 'rack', '%': 'cases', '/': 'shelf', u: 'heater' };
/** Where Vale stands and the Warden before somebody wakes him, and a place that is kept free: behind it is the way out, which only the endings show. */
export type LaterId = 'vale' | 'warden' | 'wayOut';
export const CAVE_LATER: Record<string, LaterId> = { V: 'vale', K: 'warden', Z: 'wayOut' };
/**
 * Lights that nobody carries. The first is a lamp of the Kept, the second a tin of embers, which is what they have where lamps are counted, the third belongs to the root, the fourth is the sky at the
 * mouth of the cave.
 */
export const CAVE_LIGHTS: Record<string, LightKind> = { L: 'cageLamp', e: 'embers', l: 'rootLight', X: 'mouth' };
/** A lamp of the expedition. It hangs out from the rock beside it, above everybody's head, and burns only once the cave has power (`ROUND`). */
export const CAVE_LAMP = 'i';
/** A long table, one letter for each metre of it, in one row. Where the cave gets power there is a light over it. */
export const CAVE_TABLE = 'T';
/** Where somebody stands who lets nobody through (`systems/supper.ts`). It is a doorway one tile wide, and as shut as the rock until they have gone. */
export const CAVE_KEEPER = 'W';
/**
 * Where one room ends and the next begins. `:` is open, a door, a boulder and a barrier (`G`, `R`, `S`) have to be got out of the way first. Nor does anybody get past the one at `W`. Whoever stands in it is in both rooms. Each room
 * has a digit somewhere on its floor, which is its name in saved games: it must stay when the plan changes.
 */
export const CAVE_DOORWAYS = `:DOGRS${CAVE_KEEPER}`;
/**
 * The other letters: `#` rock, `.` floor, `~` salt water to wade through, `=` planks, `X` where the cave opens to the island, `@` where a captive wakes, `P` where their
 * pack is thrown, `H` where a guard stands between a captive and the way out.
 */
export const CAVE_FLOOR = '.=@PH:0123456789';

export const CAVES: Record<CaveId, CavePlan> = {
  // From the mouth in the south up to the hall with the pool, on to the store in the north-east, down to the drowned room, and by a narrow passage back to the
  // mouth. The cells are off the hall. A captive has to get from `@` to `X`, and whoever walks in meets the same guards from the other side.
  tidewell: {
    rows: [
      '##############################################',
      '#L..###...#################[|i][]L############',
      '#.@1#.i.C...s.########.io#........############',
      '#...D............e.###....#...c...EM%]########',
      '#..k##...........P.##...5.:...........########',
      '######.............###i...:...6h.....#########',
      '#..s##.....2........i.:...##.........#########',
      '#w3##.......~.........:....##......s##########',
      '#...O......~~~........:...i###..A..###########',
      '#...#.H...~~~~~....###.....####...############',
      '#####i...~~~~~~.H..####...o###################',
      '#####.....~~~~~....####i.#####################',
      '######.....~~~...i#####::#####################',
      '#######.o........#####i...~~...iw#############',
      '########e.......#####...~~~~~.....d###########',
      '##########.....######..7~~~~~~......##########',
      '###########:::#######...~~~~~~~.h.e..#########',
      '##########o...#######....~~~~~~......#########',
      '##########i..#########...~~~~~...T..##########',
      '#########..4.o####.J.:......~~~.....i#########',
      '#########.....:.i....:.......~~...B.##########',
      '#########.....:....8..####..........##########',
      '###########.X.############i......#############',
      '##############################################',
    ],
    gear: { M: 'machete', T: 'lantern' },
    clues: { A: 'marks', B: 'chart', C: 'logbook' },
    stations: { E: 'tideScreen', J: 'tideBox', k: 'cellButton', M: 'tideSafe' },
    // Saved games know the lamps by the way from here, where the box stood at first.
    lampsFrom: [10, 20],
    // From the lock by the screen through the gallery, the drowned room and the passage with the box, and out.
    cable: [
      [35.03, 3.7], [35, 3.98], [34.8, 4.1], [34.5, 4.1], [34.3, 4.6], [31, 4.9], [27.5, 4.7], [25.5, 4.9], [24.6, 6.5], [24.8, 9.5], [24, 11.6], [23.9, 13], [23.3, 15], [23, 18], [22.6, 20.3], [20.9, 20.6], [19.8, 20.15], [19.2, 20.15],
      [18.1, 20.5], [15.5, 20.4], [13.4, 20.3], [12.3, 20.8], [12.1, 21.8], [12.4, 23],
    ],
    // Wet, with the green of what grows below the tide line.
    look: {
      sunk: { room: 7, by: 0.5, water: 0.2 },
      floor: { top: [0x56625f, 0x4d5957, 0x616d69], side: 0x434d4c, worn: 0x93a19a }, rock: { top: [0x262b2e, 0x23282b, 0x2c3235], side: 0x46524f },
      sky: 0x8ea6c0, ground: 0x4a4540, ambient: 1.35, dark: 0x030405,
    },
    sound: { mood: 'cave', bed: 'cave' },
  },
  // Round cellars dug among the roots of the wood. The great one in the middle has the trunk in it and is full of dry roots, and the pick lies behind it. Those who hear are there. On the
  // eastern side are those who see. What has just been found opens the short way between the two.
  rootcellar: {
    rows: [
      '##############################################',
      '###################.....######################',
      '#################.k.......####################',
      '################.....M..h..###################',
      '################...........R....##############',
      '#####.....######.L.4.......##....#############',
      '###.........#####....rrr..####.....###########',
      '###....A.....######rrrrr######......##########',
      '##............########W########..5..##########',
      '##...h........####.......L######....##########',
      '###......2...:....rrrrr.....#####....#########',
      '####.........:...rrrrr.....h.####....#########',
      '######....####..rrrttrr..rr...###..B..########',
      '#######..#####..rr.ttrr.rrrr...###....########',
      '##############.h.r.....rrrrrr..####::#########',
      '##############....1...rrrrr....###....########',
      '###############..rrr...rr.....###..Cj..#######',
      '################........F...######..v...L#####',
      '#################.........#####..........#####',
      '##################:::#########i.nTTTTTT..#####',
      '####..6...#######....xi######:....3...q..#####',
      '###..c..s..G.............i..i:..........######',
      '###......######..0......#####:....v.....######',
      '####....c.#####........########........#######',
      '################..X..#########################',
      '##############################################',
    ],
    gear: { M: 'steelPick' },
    clues: { A: 'seedJars', B: 'rootSketch', C: 'sixCoats', F: 'storeBook' },
    stations: { x: 'rootBox', n: 'rootTable', j: 'rootHook', k: 'rootDesk', q: 'rootSeat' },
    // From the bell on the long table along the passage to the box.
    cable: [[32.5, 20], [31.9, 20.5], [30.6, 21.3], [28, 21.8], [25.5, 21.7], [23.6, 21.9], [22.4, 21.6], [21.8, 21.1]],
    // Dry and brown, like the inside of a cupboard.
    look: {
      floor: { top: [0x6e4f35, 0x644730, 0x7a593d], side: 0x4a3423, worn: 0xa98a63 }, rock: { top: [0x30231a, 0x2b1f17, 0x37291e], side: 0x5c4029 },
      hazard: { top: [0x8d7348, 0x7d653f, 0x9c8154], side: 0x5c4a2e }, sky: 0xc9a98a, ground: 0x4f3f30, ambient: 1.3, dark: 0x050302,
    },
    sound: { mood: 'cave', bed: 'cave' },
  },
  // What the expedition built: square rooms around one great basin. Straight through the black water to the pump house, or round by the workshop and the gallery, past everybody. Behind the
  // spores in its north wall one needs what was given out at the bottom of the basin.
  sump: {
    rows: [
      '#####################################################',
      '#######################################...........###',
      '###L.............................L#####..N.....C..###',
      '###....................y..........#####.....4.....###',
      '###..........2....B..........b.......##...........###',
      '###.......v..........................#######S########',
      '###..................................#######.########',
      '#####::###########################...:.....i..k...###',
      '#####::###########################...:............###',
      '#####::###############################...p......p.###',
      '###....i|q]L###L.i~^^^^^^^^^^^^^^~i..#........h...###',
      '###.c./.....###...~^^^^^^^^^^^^^^~...#............###',
      '###.v./.....###...~^^^^^^^^^^^^^^~...#............###',
      '###.../.....###...~^^^^^^^^^^^^^^~...:............###',
      '###.../.A...###...~^^^^^^^^^^^^^^~...:...h........###',
      '###.../.....###..=====~^^^^^^^^^^~...#............###',
      '###.../.....###..=====~^^^^^^^^^^~...#...3........###',
      '###.../.....###..u~^^^^^^^^^^^^^^~...#............###',
      '###.5./.....###.1.~^^^^^^^^^^^^^^~...#...........L###',
      '###.../...w.###...~^^^^^^^^^^^^^^~...################',
      '###.........###...~^^^^^^^^^^^^^^~...################',
      '######::#######...~^^^^^^^^^^^^^^~...################',
      '######::#######...~^^^^^^^^^^^^^^~..L################',
      '######::#######::####################################',
      '###L...............##################################',
      '###.......0........###....c........##################',
      '###.................R..........E...##################',
      '###................###..6..........##################',
      '###....X...........###.s...w.......##################',
      '#####################################################',
      '#####################################################',
    ],
    gear: { N: 'modulator' },
    clues: { A: 'pumpLog', B: 'waterMarks', C: 'wiringPlan', E: 'openRadio' },
    stations: { q: 'sumpBoard', k: 'sumpDesk' },
    sits: { sumpGlow: { at: [21, 15] }, sumpWheel: { at: [25, 17] }, sumpScreen: { at: [28, 17] }, sumpCase: { at: [24, 19], holds: 'filterMask' } },
    // Steps go down along its north side, from west to east.
    pit: { at: [24, 17], depth: ['33455', '55555', '55555', '55555'], runsIn: [26.5, 10] },
    before: { filterMask: [46, 14] },
    // From the desk of the pumps through the gallery to the board, and from there by way of the room at the mouth to the heater.
    cable: [[46.5, 8.05], [45.4, 8.4], [41, 8.3], [38.2, 7.9], [36, 7.7], [34.9, 6.3], [30, 5.9], [20, 6.2], [10, 5.8], [6.7, 6.3], [6, 7.3], [5.9, 9], [6.3, 10.4], [7.9, 11.3], [9.3, 11.05]],
    branches: [[[9.7, 11.05], [9.9, 12], [9.6, 16], [8.4, 19.2], [7.3, 21], [7.1, 23.5], [8.2, 25.1], [12, 25.6], [15.4, 25], [16, 23.5], [16.1, 21], [16.7, 19], [17.4, 18.05]]],
    // Wet concrete.
    look: {
      floor: { top: [0x6b737c, 0x616972, 0x78818b], side: 0x4a525a, worn: 0xa9b3ba }, rock: { top: [0x272d34, 0x232930, 0x2d343c], side: 0x59636d },
      hazard: { top: [0x39454a, 0x333f45, 0x414d50], side: 0x2b353b }, sky: 0x9db4da, ground: 0x3f4752, ambient: 1.3, dark: 0x020407,
    },
    sound: { mood: 'cave', bed: 'drip' },
  },
  // A nave that leads north to the root under the mast, with a chapel on either side. It is lit by the root, which breathes across the whole width of it. In the last room the
  // root itself stands among four relays, with the Warden before it and Vale beside it. There is room to run between them.
  choir: {
    rows: [
      '#############################################',
      '###################.......###################',
      '################......Z......################',
      '##############.................##############',
      '#############..&.............&..#############',
      '############l...................l############',
      '###########...........Q...........###########',
      '###########.......................###########',
      '###########..V.................E..###########',
      '###########...........K...........###########',
      '############l...................l############',
      '#############..&.............&..#############',
      '##############........5........##############',
      '################.............################',
      '###################.......###################',
      '#####################:::#####################',
      '#####################:::#####################',
      '##############l...............l##############',
      '##############...v....b....v...##############',
      '##############.................##############',
      '##############*****************##############',
      '##############*****************##############',
      '##############***...***********##############',
      '##############***...*****...***##############',
      '##############***********...***##############',
      '##############*****************##############',
      '##############*****************##############',
      '##############.................##############',
      '##############...C....2....y...##############',
      '##############l...............l##############',
      '####################:::::####################',
      '####################:::::####################',
      '##############l...............l##############',
      '###********###........1........###********###',
      '###********###*****************###********###',
      '###........###*****************###........###',
      '###..A.....:::...***********...:::.....B..###',
      '###........:::...****...****...:::........###',
      '###.....h..###...****...****...###..h.....###',
      '###..3.....###*****************###.....4..###',
      '###l.......###*****************###.......l###',
      '##############...h.............##############',
      '##############l...............l##############',
      '#####################:::#####################',
      '#####################:::#####################',
      '#################l.........l#################',
      '#################.......0...#################',
      '#################...........#################',
      '#################.....X.....#################',
      '#############################################',
    ],
    gear: {},
    clues: { A: 'nameRows', B: 'noteSheets', C: 'cutCoat', E: 'lastDiary' },
    // Burnt black, and violet where no light falls.
    look: {
      floor: { top: [0x4b3f4e, 0x433746, 0x554858], side: 0x342a38, worn: 0x9a8690 }, rock: { top: [0x1d1620, 0x19131c, 0x231b27], side: 0x4a3a4c },
      hazard: { top: [0x7a5232, 0x6c482b, 0x875d3a], side: 0x4c321e }, sky: 0xb295c4, ground: 0x4a3432, ambient: 1.15, dark: 0x050206,
    },
    sound: { mood: 'cave', bed: 'choir' },
  },
};

/** How the ground of a cave is made, in half-metre steps above the floor, and in metres. */
export const CAVE_GROUND = {
  /** Low enough that the picture only has to be cut open a little around the player. */
  wall: 3,
  /** Rock around the plan. More than the widest phone shows. */
  margin: 16,
};

/** Being taken alive, GAME_DESIGN section 7. */
export const CAPTURE = {
  cave: 'tidewell' as const,
  /** Seconds that the fall is shown. */
  fall: 1.4,
  /** Part of a day that passes until the survivor wakes. */
  away: 0.5,
  health: 40,
  /** Needs are at least this on waking. Somewhat above the 50 at which wounds begin to close, or they would not close at all. */
  needs: 60,
  guards: 2,
  /** With two heaps this near to each other, they are one. */
  heap: 1,
};
