import type { BufferGeometry } from 'three';
import type { TraceKind } from '../../data/attention.ts';
import { emptyMesh, meshVox, toGeometry, Vox } from '../voxel.ts';

/** What the Kept leave behind. Everything is a little larger than life, or nobody would find it on a phone. Models face +x. */

const SIZE: Record<TraceKind, number> = { print: 0.06, flag: 0.08, lid: 0.06 };
const TREAD = 0x4b3b2b;
/** What grows on them rubs off, and glows. */
const LICHEN = 0x7df0c8;
const TAPE = 0xff5a2c;
const WIRE = 0xd8d5c4;

const MAKERS: Record<TraceKind, () => Vox> = {
  /** Two steps, one in front of the other: a sole, a gap and a heel. */
  print() {
    const v = new Vox(20, 1, 10);
    for (const [x, z] of [[0, 0], [10, 6]] as const) {
      v.box(x, 0, z, 3, 1, 4, TREAD).box(x + 4, 0, z, 6, 1, 4, TREAD);
      v.box(x + 5, 0, z + 1, 1, 1, 1, LICHEN, true).box(x + 8, 0, z + 2, 1, 1, 1, LICHEN, true).box(x + 1, 0, z + 2, 1, 1, 1, LICHEN, true);
    }
    return v;
  },
  /** A wire pin with a square of tape, as surveyors put into the ground by the hundred. The hem of the tape is reflective. */
  flag() {
    const v = new Vox(11, 20, 3);
    v.box(0, 0, 1, 1, 20, 1, WIRE).box(1, 12, 1, 9, 7, 1, TAPE).box(10, 13, 1, 1, 5, 1, TAPE);
    v.box(1, 15, 1, 9, 1, 1, 0xffd9a0, true);
    return v;
  },
  /** Leaning on whatever it fell against, with a corner broken off. */
  lid() {
    const v = new Vox(12, 5, 15);
    for (let z = 0; z < 15; z++) for (let x = 0; x < 12; x++) if (x + z > 3) v.box(x, Math.floor(x / 4), z, 1, 1, 1, z % 5 === 4 ? 0x5b4433 : 0xb98f5a);
    return v.box(3, 1, 0, 2, 1, 15, 0x6d4c33).box(9, 3, 0, 2, 1, 15, 0x6d4c33);
  },
};

const made = new Map<TraceKind, BufferGeometry>();
export function traceGeometry(kind: TraceKind): BufferGeometry {
  let g = made.get(kind);
  if (!g) {
    const v = MAKERS[kind]();
    const m = emptyMesh();
    meshVox(m, v, { size: SIZE[kind], origin: [kind === 'flag' ? 0.5 : v.w / 2, 0, v.d / 2] });
    made.set(kind, (g = toGeometry(m)));
  }
  return g;
}
