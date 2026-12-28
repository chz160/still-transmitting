import type { ItemId } from '../data/items.ts';
import { ITEMS } from '../data/items.ts';
import { STRUCTURES } from '../data/structures.ts';
import type { Sim } from '../sim/sim.ts';
import { missing, repairNeeds, salvage } from '../sim/systems/build.ts';
import type { Target } from '../sim/systems/context.ts';
import { middleOf, type PlaceProblem } from '../sim/systems/structures.ts';
import type { Structure } from '../sim/types.ts';
import { icon, itemIcon } from './icons.ts';
import { haveNeed } from './materials.ts';
import { hardPressed, type Placing } from './placing.ts';

/** Why nothing can be placed there. A few words: they stand over the world, next to the outline. */
const PROBLEMS: Record<PlaceProblem, string> = {
  offMap: 'Edge of the world', far: 'Too far away', water: 'Not on water', rock: 'Solid rock', uneven: 'Not level', overgrown: 'Something grows here', taken: 'Something is here', player: 'You stand here',
  landmark: 'Not on a landmark', keepFree: 'Keep this way free',
};

/** A few words that stand in the world next to what they are about. */
export interface Tag {
  html: string;
  look: '' | 'bad' | 'away';
  /** Where it stands, and how much room to leave: half the width of the thing, and its id if it has a height of its own. */
  x: number;
  y: number;
  half: number;
  id: number | null;
}

const by = (s: Structure) => ({ ...middleOf(s), half: STRUCTURES[s.kind].size[0] / 2, id: s.id });
const got = (list: { item: ItemId; n: number }[]) => list.map(({ item, n }) => `<span>${itemIcon(item)}${n}</span>`).join('');

/** What there is to say about the outline, or about the piece that the button would build or repair. Nothing in a fight, which it could cover. */
export function tagFor(sim: Sim, placing: Placing, target: Target | null): Tag | null {
  const p = sim.state.player;
  if (p.defeated) return null;
  if (placing.on) {
    const { spot, piece, tool } = placing;
    if (spot) {
      const [w] = STRUCTURES[spot.kind].size;
      const at = { x: spot.x + w / 2, y: spot.y + w / 2, half: w / 2, id: null };
      if (spot.fresh) return { ...at, look: '', html: `${icon('check')}Walk on for the next` };
      if (spot.problem) return { ...at, look: 'bad', html: `${icon('close')}${PROBLEMS[spot.problem]}` };
      const { name, cost } = STRUCTURES[spot.kind];
      return { ...at, look: '', html: `<b>${name}</b> ${haveNeed(p.pack, (Object.entries(cost) as [ItemId, number][]).map(([item, n]) => ({ item, n })))}` };
    }
    if (tool !== 'clear') return null;
    if (!piece) return { x: p.x, y: p.y, half: 0.3, id: null, look: '', html: 'Walk up to a piece' };
    if (placing.hasty) return { ...by(piece), look: 'away', html: 'Hold the button' };
    const back = salvage(piece);
    return { ...by(piece), look: 'away', html: `<b>${STRUCTURES[piece.kind].name}</b> ${back.length ? `gives back${got(back)}` : 'only marked out'}` };
  }
  if (!target || (target.verb !== 'build' && target.verb !== 'repair') || hardPressed(sim)) return null;
  const { piece } = target;
  const needs = target.verb === 'build' ? missing(piece) : repairNeeds(piece);
  return { ...by(piece), look: '', html: `<b>${STRUCTURES[piece.kind].name}</b> ${haveNeed(p.pack, needs)}` };
}

/** What a press on the button for taking down does, for a screen reader. */
export const clearLabel = (piece: Structure | null): string => (piece ? `Hold to take down the ${STRUCTURES[piece.kind].name.toLowerCase()}. ${salvage(piece).map(({ item, n }) => `${n} ${ITEMS[item].name.toLowerCase()}`).join(', ') || 'Nothing'} back` : 'Take down: nothing near');
