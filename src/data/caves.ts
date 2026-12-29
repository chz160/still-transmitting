import type { LightKind } from './light.ts';
import type { NodeKind } from './nodes.ts';
import type { CaveId } from './places.ts';

/**
 * The places under the ground, drawn as text maps: one letter for each square metre, north at the top. "Under the ground" in docs/ARCHITECTURE.md says
 * what becomes of them. What is not drawn is solid rock, and the builder puts more of it all around, so that the picture never shows an edge.
 */
export interface CavePlan {
  rows: readonly string[];
}

/** What a letter stands for that is more than ground. Everything here stands on the floor of the cave. */
export const CAVE_THINGS: Record<string, NodeKind> = { D: 'cellDoor', o: 'boulder', c: 'crate', s: 'stones', w: 'wreckage', d: 'driftwood' };
/** Lights that nobody carries. The first is a lamp of the Kept, the second is the sky at the mouth of the cave. */
export const CAVE_LIGHTS: Record<string, LightKind> = { L: 'cageLamp', X: 'mouth' };
/**
 * The other letters: `#` rock, `.` floor, `~` salt water to wade through, `X` where the cave opens to the island, `@` where a captive wakes, `P` where their
 * pack is thrown, `H` where a guard stands.
 */
export const CAVE_FLOOR = '.@PH';

export const CAVES: Partial<Record<CaveId, CavePlan>> = {
  // The cells and the way out. The rest of the cave comes with #24 and joins on wherever there is rock now.
  tidewell: {
    rows: [
      '######################',
      '#L..###..#############',
      '#.@.#.......s.########',
      '#...D............L####',
      '#...##...........P.###',
      '######.............###',
      '#..s##.............###',
      '#w.##.......~......###',
      '#...o......~~~.....###',
      '#...#.H...~~~~~....###',
      '#####....~~~~~~.H..###',
      '#####.....~~~~~....###',
      '######.....~~~....####',
      '#######.o........#####',
      '########........######',
      '##########.....#######',
      '###########...########',
      '##########o...########',
      '##########...#########',
      '##########...o########',
      '##########....########',
      '###########...########',
      '###########.X.########',
      '######################',
    ],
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
