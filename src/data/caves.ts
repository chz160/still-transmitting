import type { ClueId } from './clues.ts';
import type { ItemId } from './items.ts';
import type { LightKind } from './light.ts';
import type { Mood } from './music.ts';
import type { NodeKind } from './nodes.ts';
import type { CaveId } from './places.ts';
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
  look: CaveLook;
  /** The music in there, and what is always heard. Neither says anything about who else is there. */
  sound: { mood: Mood; bed: Bed };
}

/** Colours of one cave. Three tones for what is seen from above, one for the sides. */
export interface CaveLook {
  floor: { top: readonly [number, number, number]; side: number; /** In a doorway. */ worn: number };
  rock: { top: readonly [number, number, number]; side: number };
  /** The little light that is everywhere, from above and from below, and how strong it is. */
  sky: number;
  ground: number;
  ambient: number;
  /** Where nothing is to be seen. */
  dark: number;
}

/** What a letter stands for that is more than ground. Everything here stands on the floor of the cave. */
export const CAVE_THINGS: Record<string, NodeKind> = { D: 'cellDoor', O: 'boulder', o: 'boulder', c: 'crate', s: 'stones', w: 'wreckage', d: 'driftwood' };
/** Lights that nobody carries. The first is a lamp of the Kept, the second is the sky at the mouth of the cave. */
export const CAVE_LIGHTS: Record<string, LightKind> = { L: 'cageLamp', X: 'mouth' };
/**
 * Where one room ends and the next begins. `:` is open, a door and a boulder have to be got out of the way first. Whoever stands in it is in both rooms. Each room
 * has a digit somewhere on its floor, which is its name in saved games: it must stay when the plan changes.
 */
export const CAVE_DOORWAYS = ':DO';
/**
 * The other letters: `#` rock, `.` floor, `~` salt water to wade through, `X` where the cave opens to the island, `@` where a captive wakes, `P` where their
 * pack is thrown, `H` where a guard stands between a captive and the way out, `h` where another of the Hollow is.
 */
export const CAVE_FLOOR = '.@PHh:0123456789';

export const CAVES: Partial<Record<CaveId, CavePlan>> = {
  // From the mouth in the south up to the hall with the pool, on to the store in the north-east, down to the drowned room, and by a narrow passage back to the
  // mouth. The cells are off the hall. A captive has to get from `@` to `X`, and whoever walks in meets the same guards from the other side.
  tidewell: {
    rows: [
      '##############################################',
      '#L..###.C##################......L.###########',
      '#.@1#.......s.########..o#............########',
      '#...D............L.###....#...c....M..########',
      '#...##...........P.##...5.:.......h...########',
      '######.............###....:...6......#########',
      '#..s##.....2..........:...##.........#########',
      '#w3##.......~.........:....##......s##########',
      '#...O......~~~........:....###..A..###########',
      '#...#.H...~~~~~....###.....#####..############',
      '#####....~~~~~~.H..####...o###################',
      '#####.....~~~~~....####..#####################',
      '######.....~~~....#####::#####################',
      '#######.o........#####....~~....w#############',
      '########L.......#####...~~~~~.....d###########',
      '##########.....######..7~~~~~~......##########',
      '###########:::#######...~~~~~~~.h.L..#########',
      '##########o...#######....~~~~~~......#########',
      '##########...#########...~~~~~...T..##########',
      '##########.4.o####...:......~~~......#########',
      '##########....:......:.......~~...B.##########',
      '###########...:....8..####..........##########',
      '###########.X.############.......#############',
      '##############################################',
    ],
    gear: { M: 'machete', T: 'lantern' },
    clues: { A: 'marks', B: 'chart', C: 'logbook' },
    // Wet, with the green of what grows below the tide line.
    look: {
      floor: { top: [0x56625f, 0x4d5957, 0x616d69], side: 0x434d4c, worn: 0x93a19a }, rock: { top: [0x262b2e, 0x23282b, 0x2c3235], side: 0x46524f },
      sky: 0x8ea6c0, ground: 0x4a4540, ambient: 1.35, dark: 0x030405,
    },
    sound: { mood: 'cave', bed: 'cave' },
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
