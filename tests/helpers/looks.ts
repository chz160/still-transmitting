import { FIRST_LOOK, LOOKS, type Look } from '../../src/data/survivors.ts';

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
