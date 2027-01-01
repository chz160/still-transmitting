import { PARTS, PART_IDS, type PartId } from '../data/puzzles.ts';
import type { Sim } from '../sim/sim.ts';
import { icon } from './icons.ts';

/** The ring with the parts for the puzzles on it. They have no place in the bag, so they are shown above it. Empty if there is nothing on it. `news` is what has just come onto it or gone from it: then only that has its name beside it, because there is little room in the game. */
export function ringOf(sim: Sim, news?: PartId): string {
  const { parts } = sim.state;
  return PART_IDS.filter((id) => parts[id] === 'held' || id === news)
    .map((id) => `<span class="part${id === news ? ' news' : ''}${parts[id] === 'held' ? '' : ' gone'}" role="img" aria-label="${PARTS[id].name}${parts[id] === 'held' ? '' : ', fitted'}">${icon(id)}${!news || id === news ? `<b>${PARTS[id].name}</b>` : ''}</span>`).join('');
}
