import { HOME } from '../../data/attention.ts';
import { STRUCTURES } from '../../data/structures.ts';
import type { Point } from '../path.ts';
import type { Sim } from '../sim.ts';
import type { Structure, Turn } from '../types.ts';
import { hardPressed, keptNear, raidOn } from './danger.ts';
import { canPlace, footprint, isRuin, middleOf, pieceById, settlePiece, type PlaceProblem } from './structures.ts';
import { withLid } from './theft.ts';

/**
 * Putting a piece somewhere else within the base. The state knows nothing of a piece that is being carried: it stands where it stood until it is put down, and
 * whatever happens in between, it is still there. So everything is asked again at that moment.
 */

/** Why a piece has to stay where it is, wherever it was to go. */
export type StayProblem = 'fixed' | 'ruin' | 'noBase' | 'raid' | 'danger';
export type MoveProblem = PlaceProblem | StayProblem | 'same';

const apart = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);

/**
 * What holds the base in its place near a piece: finished, not of a ruin, and not to be moved itself. Without that two boxes could be carried across the island, each a little
 * past the other in turn.
 */
const anchors = (sim: Sim, s: Structure): Point[] =>
  sim.state.structures.filter((o) => o.done && !isRuin(o) && o.area === s.area && !STRUCTURES[o.kind].movable).map(middleOf).filter((at) => apart(at, middleOf(s)) <= HOME.reach);

/** Whether a piece can be picked up now: null for yes, or what is wrong. */
export function canLift(sim: Sim, s: Structure): StayProblem | null {
  if (!STRUCTURES[s.kind].movable) return 'fixed';
  // It stands where somebody else has put it, until it is the player's own.
  if (isRuin(s)) return 'ruin';
  if (raidOn(sim)) return 'raid';
  if (hardPressed(sim) || keptNear(sim, [sim.state.player, middleOf(s)])) return 'danger';
  return anchors(sim, s).length ? null : 'noBase';
}

/** Whether a piece can be put there: null for yes, or what is wrong. Like `canPlace` it only reads, and answers the screen and the command alike. */
export function canMove(sim: Sim, s: Structure, x: number, y: number, rot: Turn): MoveProblem | null {
  const why = canLift(sim, s);
  if (why) return why;
  if (s.x === x && s.y === y && s.rot === rot) return 'same';
  const no = canPlace(sim, s.kind, x, y, rot, s);
  if (no) return no;
  const r = footprint(s.kind, x, y, rot);
  const at = { x: (r.x0 + r.x1) / 2, y: (r.y0 + r.y1) / 2 };
  if (!anchors(sim, s).some((o) => apart(o, at) <= HOME.reach)) return 'noBase';
  if (keptNear(sim, [at])) return 'danger';
  // It stands there at once. What is built takes long enough for a tin to run down or a bag to be taken up.
  const under = (o: { area: string } & Point) => o.area === s.area && o.x >= r.x0 && o.x < r.x1 && o.y >= r.y0 && o.y < r.y1;
  return sim.state.decoys.some(under) || sim.state.packs.some(under) ? 'taken' : null;
}

/** Puts a piece somewhere else. Nothing else about it changes, and it stays the same piece to everybody. */
export function relocate(sim: Sim, id: number, x: number, y: number, rot: Turn): boolean {
  const s = pieceById(sim, id);
  const { player: p, kept } = sim.state;
  if (!s || s.area !== p.area || !Number.isInteger(x) || !Number.isInteger(y) || ![0, 1, 2, 3].includes(rot) || canMove(sim, s, x, y, rot)) return false;
  withLid(sim, s, () => {
    // Whoever has stepped into its place by now walks out first, as with a new one.
    Object.assign(s, { x, y, rot, solid: false });
    sim.base.refresh();
    settlePiece(sim, s);
  });
  // Whoever is after it goes on to where it is now.
  for (const k of kept) if (k.prey === id) Object.assign(k, { route: [], plan: 0 });
  // The hands were on it. A thumb that is still down for that needs a press of its own again.
  if (p.act?.kind === 'work' && p.act.piece === id) Object.assign(p, { act: null, pressed: p.pressed && { verb: 'moved', id: 0 } });
  if (p.aim?.on === 'piece' && p.aim.id === id) p.aim = null;
  sim.emit({ type: 'relocated', id, kind: s.kind, ...middleOf(s) });
  return true;
}
