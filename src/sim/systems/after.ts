import { AFTER, cut, type EndId } from '../../data/after.ts';
import type { KeptType } from '../../data/enemies.ts';
import { ASHORE } from '../../data/survivors.ts';
import { TICK_RATE } from '../../data/tuning.ts';
import type { Point } from '../path.ts';
import type { Sim } from '../sim.ts';
import type { AreaId } from '../types.ts';
import type { Area } from '../world/area.ts';
import { getArea } from '../world/world.ts';

/**
 * What is different on the island once somebody has decided at the root (GAME_DESIGN section 1, "Afterwards"). Every system that has to do something else then asks here, and nothing of it is saved: it all
 * follows from `state.finale.end`. The choice itself is in `ending.ts`.
 */

/** What has been decided, or null. */
export const endOf = (sim: Sim): EndId | null => sim.state.finale.end?.choice ?? null;
/** The beacon is cut and the root is dead. */
export const isSilent = (sim: Sim): boolean => endOf(sim) === 'silence';

/** Nobody is on the island: they are in the tender. */
export const isAway = ({ state: { finale: { end } } }: Sim): boolean => end !== null && end.at !== 'back';

/** Tells whoever comes later what was decided before them, and lets the beacon say its warning. */
export function stepAfter(sim: Sim): void {
  const { finale: { end }, player: p, tick } = sim.state;
  if (!end) return;
  if (end.told !== p.nth && tick - p.ashore.tick >= (ASHORE.tells + AFTER.told) * TICK_RATE) {
    end.told = p.nth;
    sim.emit({ type: 'decided', choice: end.choice, by: end.by.name });
  }
  const mast = end.choice === 'transmit' && mastOf(sim.area);
  const { every, heard } = AFTER.transmit;
  if (mast && tick % (every * TICK_RATE) === 0 && Math.hypot(mast.x - p.x, mast.y - p.y) < heard) sim.emit({ type: 'warning', x: mast.x, y: mast.y, line: tick / (every * TICK_RATE) });
}

const mastOf = (a: Area): Point | undefined => a.places.find((o) => o.id === 'mast');

/** Whether none of the Kept goes there: near the mast, once it says what it is for. `more` metres around that count as well. */
export function isHaven(sim: Sim, at: Point, area: AreaId = sim.state.player.area, more = 0): boolean {
  if (endOf(sim) !== 'transmit') return false;
  const mast = mastOf(getArea(area));
  return mast !== undefined && Math.hypot(at.x - mast.x, at.y - mast.y) < AFTER.transmit.haven + more;
}

/** How much of what would add to their attention does. */
export const interest = (sim: Sim): number => (isSilent(sim) ? AFTER.silence.gains : 1);

/** Those of a raid who still come. */
export const muster = (sim: Sim, party: readonly KeptType[]): readonly KeptType[] => (isSilent(sim) ? cut(party, AFTER.silence.raid) : party);

