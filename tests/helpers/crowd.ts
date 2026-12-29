import { ANIMAL_KINDS, LIVES, type AnimalKind } from '../../src/data/animals.ts';
import type { KeptType } from '../../src/data/enemies.ts';
import { REGION_IDS } from '../../src/data/regions.ts';

/** GAME_DESIGN section 5: a raid is at most seven, with Breakers. */
export const RAID: KeptType[] = ['breaker', 'breaker', 'caller', 'watcher', 'watcher', 'watcher', 'watcher'];

/** Everything that lives in the region with the most animals, all in one place. */
export const HERD: AnimalKind[] = REGION_IDS.map((r) => ANIMAL_KINDS.flatMap((k) => (LIVES[k].region === r ? new Array<AnimalKind>(LIVES[k].n).fill(k) : []))).reduce((a, b) => (b.length > a.length ? b : a));
