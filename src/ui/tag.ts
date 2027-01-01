import type { ItemId } from '../data/items.ts';
import { ITEMS } from '../data/items.ts';
import { STRUCTURES } from '../data/structures.ts';
import type { Sim } from '../sim/sim.ts';
import { missing, repairNeeds, salvage } from '../sim/systems/build.ts';
import type { Target } from '../sim/systems/context.ts';
import type { MoveProblem, StayProblem } from '../sim/systems/relocate.ts';
import { contents, isRuin, middleOf, type GateLine } from '../sim/systems/structures.ts';
import type { Drop, Stack, Structure } from '../sim/types.ts';
import { icon, itemIcon } from './icons.ts';
import { haveNeed } from './materials.ts';
import { nameOfPack, things } from './packs.ts';
import { hardPressed, type Placing } from './placing.ts';

/** Why nothing can be placed there, or a piece has to stay where it is. A few words: they stand over the world, next to the outline. */
const PROBLEMS: Record<Exclude<MoveProblem, 'same' | 'fixed'>, string> = {
  offMap: 'Edge of the world', far: 'Too far away', water: 'Not on water', rock: 'Solid rock', uneven: 'Not level', overgrown: 'Something grows here', taken: 'Something is here', player: 'You stand here',
  landmark: 'Not on a landmark', keepFree: 'Keep this way free', grave: 'Somebody rests here', underground: 'Not under ground',
  noBase: 'Only within the base', raid: 'Not during a raid', danger: 'Not while they are near', ruin: 'Repair it first',
};

/** Why a gate cannot be turned. */
export const STANDS: Record<GateLine['by'], string> = { walls: 'Walls decide how it stands', land: 'Land decides how it stands' };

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
      if (placing.explains && spot.by) return { ...at, look: '', html: STANDS[spot.by] };
      if (spot.fresh) return { ...at, look: '', html: `${icon('check')}Walk on for the next` };
      if (spot.problem === 'same') return { ...at, look: '', html: 'Walk to its new place' };
      if (spot.problem && spot.problem !== 'fixed') return { ...at, look: 'bad', html: `${icon('close')}${PROBLEMS[spot.problem]}` };
      const { name, cost } = STRUCTURES[spot.kind];
      if (tool === 'move') return { ...at, look: '', html: `<b>${name}</b> goes here` };
      return { ...at, look: '', html: `<b>${name}</b> ${haveNeed(p.pack, (Object.entries(cost) as [ItemId, number][]).map(([item, n]) => ({ item, n })))}` };
    }
    if (tool !== 'clear' && tool !== 'move') return null;
    if (!piece) return { x: p.x, y: p.y, half: 0.3, id: null, look: '', html: 'Walk up to a piece' };
    if (tool === 'move') {
      const { name } = STRUCTURES[piece.kind];
      if (placing.fixed) return { ...by(piece), look: 'bad', html: `${icon('close')}${placing.fixed === 'fixed' ? `<b>${name}</b> cannot be moved` : PROBLEMS[placing.fixed]}` };
      return { ...by(piece), look: '', html: placing.moved === piece.id ? `${icon('check')}It stands here now` : `<b>${name}</b> Tap to move` };
    }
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
  // What the player has put down is taken up again by nothing but the button, so it says what it is on.
  if (target?.verb === 'pickup' && target.drop.shed && !target.obstacle && !hardPressed(sim)) {
    const { drop } = target;
    return { x: drop.x, y: drop.y, half: 0.3, id: null, look: '', html: `<b>Pick up</b> <span>${itemIcon(drop.item)}${drop.n > 1 ? drop.n : ''}</span>` };
  }
  if (target?.verb === 'read' && !hardPressed(sim)) return { x: target.x, y: target.y, half: 0.45, id: null, look: '', html: `Journal of <b>${target.of.name}</b>` };
  // Without it nobody would know by the button alone that something has been taken already, and that this is what did not fit.
  if (target?.verb === 'recover' && (target.lost.opened || target.obstacle) && !hardPressed(sim)) {
    const { lost } = target;
    return { x: target.x, y: target.y, half: 0.45, id: null, look: '', html: `<b>${lost.opened ? 'What is left' : nameOfPack(sim, lost)}</b> ${things(lost.pack.length)}` };
  }
  if (!target || (target.verb !== 'build' && target.verb !== 'repair') || hardPressed(sim)) return null;
  const { piece } = target;
  const needs = target.verb === 'build' ? missing(piece) : repairNeeds(piece);
  return { ...by(piece), look: '', html: `<b>${nameOf(piece)}</b> ${haveNeed(p.pack, needs)}` };
}

/** What the button would take of what the player has put down, for a screen reader. The words over the thing have a picture instead of the name. */
export const shedLabel = ({ item, n }: Drop): string => `Pick up ${n > 1 ? `${n} ` : ''}${ITEMS[item].name.toLowerCase()}`;

/** What a press on the button for taking down does, for a screen reader. */
export function clearLabel(sim: Sim, piece: Structure | null): string {
  if (!piece) return 'Take down: nothing near';
  const { list, stacks } = comesBack(sim, piece);
  const back = list.map(({ item, n }) => `${n} ${ITEMS[item].name.toLowerCase()}`).join(', ');
  return `Hold to take down the ${nameOf(piece).toLowerCase()}. ${[back, stacks].filter(Boolean).join(' and ') || 'Nothing'} back`;
}

/** The same for the button that picks a piece up. */
export function moveLabel(piece: Structure | null, why: StayProblem | null): string {
  if (!piece) return 'Move: nothing near';
  const name = nameOf(piece).toLowerCase();
  return !why ? `Pick up the ${name} to move it` : why === 'fixed' ? `The ${name} cannot be moved` : `The ${name} cannot be moved now. ${PROBLEMS[why]}`;
}
