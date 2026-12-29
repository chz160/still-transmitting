import type { BufferGeometry } from 'three';
import { FIRST_LOOK, LOOKS, type Look } from '../../src/data/survivors.ts';
import { outfitFor, personGeometry } from '../../src/render/models/people.ts';
import { SHOWN, wornGeometry } from '../../src/render/models/worn.ts';

const at = <T>(list: readonly T[], i: number): T => list[i % list.length]!;

/**
 * Survivors to try a picture with: the first one, then those of whom the least orange shows (`tests/unit/survivors.test.ts` finds out which that are), and then all parts in turn, in many combinations.
 * Every part of a look is in the first thirty at least twice.
 */
export const MANY_LOOKS: readonly Look[] = [
  FIRST_LOOK,
  { skin: 'umber', hair: 'black', cut: 'long', build: 'slight', clothes: 'wetsuit', orange: 'vest', own: 'scarf' },
  { skin: 'fair', hair: 'copper', cut: 'long', build: 'slight', clothes: 'oilskin', orange: 'vest', own: 'ropeCoil' },
  { skin: 'brown', hair: 'black', cut: 'curls', build: 'slight', clothes: 'wine', orange: 'vest', own: 'binoculars' },
  ...Array.from({ length: 56 }, (_, i): Look => ({
    skin: at(LOOKS.skin, i), hair: at(LOOKS.hair, i * 5 + 1), cut: at(LOOKS.cut, i), build: at(LOOKS.build, i + (i >> 2)), clothes: at(LOOKS.clothes, i * 3 + 1), orange: at(LOOKS.orange, i + (i >> 3)), own: at(LOOKS.own, i + (i >> 1)),
  })),
];

/**
 * Two of every cut, and at least that of every other part, in changing company: somebody to put all things on that can be worn. So every part of a look meets every piece of gear at least twice,
 * and the pictures of it stay few. `tests/unit/worn-looks.test.ts` makes sure of that.
 */
export const SOME_LOOKS: readonly Look[] = Array.from({ length: 18 }, (_, i): Look => ({
  skin: at(LOOKS.skin, i), hair: at(LOOKS.hair, i * 5 + 1), cut: at(LOOKS.cut, i), build: at(LOOKS.build, i + 1), clothes: at(LOOKS.clothes, i * 3 + 1), orange: at(LOOKS.orange, i + Math.floor(i / 3)), own: at(LOOKS.own, i + Math.floor(i / 6)),
}));

/** The one who costs the most triangles with everything on, of all shapes that there are. Colours make no difference worth looking for. */
export function heaviestLook(): Look {
  let best = { n: 0, look: FIRST_LOOK };
  const count = (g: BufferGeometry | null) => {
    const n = g?.index?.count ?? 0;
    g?.dispose();
    return n;
  };
  for (const build of ['middle', 'broad'] as const) for (const orange of LOOKS.orange) for (const own of LOOKS.own) for (const cut of LOOKS.cut) {
    const look: Look = { ...FIRST_LOOK, build, orange, own, cut };
    const outfit = outfitFor(look);
    const n = count(personGeometry(outfit)) + count(wornGeometry(new Set(SHOWN), outfit));
    if (n > best.n) best = { n, look };
  }
  return best.look;
}
