import type { ItemId } from '../data/items.ts';
import { ITEMS } from '../data/items.ts';
import { STRUCTURES } from '../data/structures.ts';
import type { Sim } from '../sim/sim.ts';
import { missing, repairNeeds, salvage } from '../sim/systems/build.ts';
import type { Target } from '../sim/systems/context.ts';
import { contents, isRuin, middleOf, type PlaceProblem } from '../sim/systems/structures.ts';
import type { Stack, Structure } from '../sim/types.ts';
import { icon, itemIcon } from './icons.ts';
import { haveNeed } from './materials.ts';
import { hardPressed, type Placing } from './placing.ts';

/** Why nothing can be placed there. A few words: they stand over the world, next to the outline. */
const PROBLEMS: Record<PlaceProblem, string> = {
  offMap: 'Edge of the world', far: 'Too far away', water: 'Not on water', rock: 'Solid rock', uneven: 'Not level', overgrown: 'Something grows here', taken: 'Something is here', player: 'You stand here',
  landmark: 'Not on a landmark', keepFree: 'Keep this way free', grave: 'Somebody rests here', underground: 'Not under ground',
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

/** What is left of somebody else's camp is called that, or a player would take it for their own that has been damaged. */
const nameOf = (s: Structure) => (isRuin(s) ? `Ruined ${STRUCTURES[s.kind].name.toLowerCase()}` : STRUCTURES[s.kind].name);
const by = (s: Structure) => ({ ...middleOf(s), half: STRUCTURES[s.kind].size[0] / 2, id: s.id });

/** What taking a piece down gives back. The stacks in a box are only counted: there can be sixteen, and their owner knows them. */
function comesBack(sim: Sim, piece: Structure): { list: Stack[]; stacks: string } {
  const n = piece.box?.length ?? 0;
  const list: Stack[] = [];
  for (const o of [...salvage(piece), ...(piece.box ? [] : contents(sim, piece))]) {
    const same = list.find((s) => s.item === o.item);
    if (same) same.n += o.n;
    else list.push({ item: o.item, n: o.n });
  }
  return { list, stacks: n ? `${n} stack${n > 1 ? 's' : ''}` : '' };
}

/** What there is to say about the outline, or about the piece that the button would build, repair or cook at. Nothing in a fight, which it could cover. */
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
    const { list, stacks } = comesBack(sim, piece);
    const back = list.map(({ item, n }) => `<span>${itemIcon(item)}${n}</span>`).join('') + (stacks && ` and ${stacks}`);
    // With all that is in it there is no room for the name. The piece is crossed out, so it is clear which one is meant.
    if (contents(sim, piece).length) return { ...by(piece), look: 'away', html: `Gives back${back}` };
    // "Ruined stone wall" would not fit beside that on a small phone, and what counts is whose it was.
    const name = isRuin(piece) ? 'Ruin' : nameOf(piece);
    return { ...by(piece), look: 'away', html: `<b>${name}</b> ${back ? `gives back${back}` : 'only marked out'}` };
  }
  // The button has only a picture. Whoever has never cooked learns here what it means.
  if (target?.verb === 'cook' && target.item && !hardPressed(sim)) return { ...by(target.piece), look: '', html: `<b>Cook</b> <span>${itemIcon(target.item)}</span>` };
  if (target?.verb === 'read' && !hardPressed(sim)) return { x: target.x, y: target.y, half: 0.45, id: null, look: '', html: `Journal of <b>${target.of.name}</b>` };
  if (!target || (target.verb !== 'build' && target.verb !== 'repair') || hardPressed(sim)) return null;
  const { piece } = target;
  const needs = target.verb === 'build' ? missing(piece) : repairNeeds(piece);
  return { ...by(piece), look: '', html: `<b>${nameOf(piece)}</b> ${haveNeed(p.pack, needs)}` };
}

/** What a press on the button for taking down does, for a screen reader. */
export function clearLabel(sim: Sim, piece: Structure | null): string {
  if (!piece) return 'Take down: nothing near';
  const { list, stacks } = comesBack(sim, piece);
  const back = list.map(({ item, n }) => `${n} ${ITEMS[item].name.toLowerCase()}`).join(', ');
  return `Hold to take down the ${nameOf(piece).toLowerCase()}. ${[back, stacks].filter(Boolean).join(' and ') || 'Nothing'} back`;
}
