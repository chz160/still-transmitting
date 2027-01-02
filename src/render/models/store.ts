import type { BufferGeometry } from 'three';
import { hash2 } from '../../sim/world/noise.ts';
import { emptyMesh, meshShadow, meshVox, shade, toGeometry, Vox } from '../voxel.ts';

/**
 * What stands at the walls of the store of the expedition. It was bought by the dozen and painted, so all of it is straight and alike, unlike what the Kept have made and what the sea has brought. Whatever is on it is
 * small, rusty or broken, and none of it has the shape or the colour of what can be picked up. Each has the rock at its back, at -z.
 */

const SMALL = 1 / 16;
/** The frames of the shelves, and the boards in them. */
const FRAME = 0x6f8078;
const BOARD = 0x8b9a90;
const INSIDE = 0x29312e;
const RUST = 0x7c4a30;
const LABEL = 0xb9b294;
const YELLOW = 0xc79c2e;

function make(v: Vox): BufferGeometry {
  const o = { size: SMALL, origin: [v.w / 2, 0, 8] as [number, number, number], upright: true };
  return toGeometry(meshShadow(meshVox(emptyMesh(), v, o), v, o));
}

/** Posts, a back of sheet metal and three boards, a little lower than the rock. What is on a board stands on these heights. */
const BOARDS = [1, 8, 15] as const;
function shelf(): Vox {
  const v = new Vox(16, 23, 10);
  v.box(1, 0, 0, 14, 22, 1, INSIDE);
  for (const x of [0, 15]) for (const z of [0, 7]) v.box(x, 0, z, 1, 22, 1, FRAME);
  for (const y of BOARDS) v.box(0, y - 1, 0, 16, 1, 8, BOARD).box(0, y - 1, 8, 16, 1, 1, shade(BOARD, -0.16));
  v.box(0, 21, 0, 16, 1, 8, BOARD);
  // A strip of labels along the front of each board, as in any store.
  for (const y of BOARDS) for (const x of [3, 10]) v.box(x, y - 1, 8, 3, 1, 1, LABEL);
  return v;
}

/** Tins in rows, with gaps where somebody has eaten, and a few that have burst. */
export function tinsGeometry(): BufferGeometry {
  const v = shelf();
  BOARDS.forEach((y, k) => {
    for (let x = 1; x < 14; x += 3) for (const z of [1, 4]) {
      const r = hash2(x + k * 17, z, 121);
      if (r < 0.24) continue;
      const tall = r > 0.7 ? 4 : 3;
      const paper = [0xa5674a, 0x6c8791, 0xb7a66c][Math.floor(hash2(x, k, 122) * 3)]!;
      v.box(x, y, z, 2, tall, 2, r < 0.42 ? RUST : shade(0x96a09c, -0.1));
      if (r >= 0.42) v.box(x, y + 1, z, 2, tall - 2, 2, paper);
    }
  });
  return make(v);
}

/** Cable and rope in rings that hang over the edge, a drum of it, and boxes with a label each. */
export function coilsGeometry(): BufferGeometry {
  const v = shelf();
  const ring = (x: number, y: number, c: number) => v.box(x + 1, y, 5, 3, 5, 3, c).box(x, y + 1, 5, 5, 3, 3, c).box(x + 2, y + 1, 5, 1, 3, 3, INSIDE).box(x + 1, y + 2, 5, 3, 1, 3, INSIDE);
  ring(1, 15, YELLOW);
  ring(7, 15, 0x35403d);
  ring(9, 8, shade(YELLOW, -0.25));
  v.box(2, 8, 1, 6, 4, 6, 0x64736c).box(3, 9, 7, 3, 2, 1, LABEL).box(13, 15, 2, 2, 4, 4, RUST);
  v.box(2, 1, 1, 5, 5, 6, 0x59706e).box(3, 3, 7, 3, 2, 1, LABEL).box(8, 1, 1, 6, 4, 6, 0x64736c).box(9, 2, 7, 3, 2, 1, LABEL);
  return make(v);
}

/** A board for tools. Most places have only the painted outline of what hung there. What is left has no handle or is broken, and a chain runs through all of it. */
export function rackGeometry(): BufferGeometry {
  const v = new Vox(16, 23, 8);
  v.box(0, 2, 0, 16, 20, 1, 0x56685f).box(0, 21, 0, 16, 1, 2, FRAME).box(0, 2, 0, 1, 20, 2, FRAME).box(15, 2, 0, 1, 20, 2, FRAME);
  // A spade with half of its handle, and the outline of the other half.
  v.box(2, 13, 1, 1, 7, 1, LABEL).box(2, 9, 1, 1, 4, 2, 0x7a6248).box(1, 4, 1, 3, 5, 1, RUST);
  // The head of a pick, and where its handle was.
  v.box(5, 18, 1, 6, 1, 2, RUST).set(5, 17, 1, RUST).set(10, 17, 1, RUST).box(7, 8, 1, 1, 10, 1, LABEL);
  // A saw without its teeth, and the outline of a hammer.
  v.box(12, 8, 1, 2, 9, 1, shade(RUST, 0.12)).box(12, 17, 1, 2, 3, 2, 0x7a6248);
  v.box(9, 6, 1, 4, 1, 1, LABEL).box(10, 3, 1, 1, 3, 1, LABEL);
  for (let x = 0; x < 16; x++) v.set(x, x % 2 ? 11 : 12, 2, x % 2 ? 0x9aa6a2 : 0x7c8884);
  v.box(13, 10, 2, 2, 3, 2, YELLOW);
  // Two feet.
  v.box(0, 0, 1, 1, 2, 5, FRAME).box(15, 0, 1, 1, 2, 5, FRAME);
  return make(v);
}

/** Flat cases of steel, one on the other, no higher than a knee: the door of the safe lies in front of them when it is open. */
export function casesGeometry(): BufferGeometry {
  const v = new Vox(16, 10, 10);
  v.box(1, 0, 0, 14, 4, 9, 0x5f7370).box(1, 3, 0, 14, 1, 9, shade(0x5f7370, 0.14)).box(2, 4, 1, 11, 4, 7, 0x71806f).box(2, 7, 1, 11, 1, 7, shade(0x71806f, 0.14));
  for (const [x, y, z] of [[3, 2, 9], [11, 2, 9], [4, 6, 8], [10, 6, 8]] as const) v.set(x, y, z, 0xb4bcb6);
  v.box(6, 1, 9, 4, 1, 1, LABEL).box(6, 5, 8, 3, 1, 1, LABEL);
  return make(v);
}
