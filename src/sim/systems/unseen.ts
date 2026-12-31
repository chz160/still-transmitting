import { KNOCKS, PROBE, TRAIL, type Stage } from '../../data/attention.ts';
import { LIGHTS, TIME } from '../../data/light.ts';
import { TICK_RATE } from '../../data/tuning.ts';
import type { Point } from '../path.ts';
import type { Sim } from '../sim.ts';
import type { AreaId, Structure } from '../types.ts';
import type { Area } from '../world/area.ts';
import { isHaven } from './after.ts';
import { canGetAt, outside, spotAt } from './keptErrands.ts';
import { gapTo, hurtStructure, isRuin, middleOf } from './structures.ts';
import { rob } from './theft.ts';
import { flagWay, leaveTrace } from './traces.ts';

/** What happened at the base in a night that the player slept through or spent elsewhere. Only its signs are there in the morning. */

/** Whether a fire kept them away from a piece for most of the night that has just ended. */
function wasLit(sim: Sim, area: AreaId, at: Point): boolean {
  const midnight = sim.state.tick - ((TIME.day - TIME.nightStarts) / 2) * TICK_RATE;
  return sim.state.structures.some((s) => {
    if (!s.done || s.area !== area || (s.burns ?? 0) < midnight || (s.kind !== 'campfire' && s.kind !== 'standingTorch')) return false;
    const m = middleOf(s);
    return Math.hypot(m.x - at.x, m.y - at.y) < LIGHTS[s.kind].radius;
  });
}

/** One of those who were there and whom nobody saw. */
const NOBODY = { type: 'watcher', group: 0 } as const;

/** Footprints from one place to another, or to where a hand gets to a piece, as far as they go. Returns how many there is room for: none in water. */
function track(sim: Sim, a: Area, from: Point, to: Point | Structure, most: number): number {
  const route = sim.paths.find(a, from, 'kind' in to ? middleOf(to) : to, { limit: 3000, ...('kind' in to ? { accept: spotAt(sim, a, NOBODY, to) } : { near: 1 }) }) ?? [];
  let last = from;
  let n = 0;
  for (const at of route) {
    if (n >= most) break;
    if (Math.hypot(at.x - last.x, at.y - last.y) < TRAIL.step) continue;
    if (leaveTrace(sim, 'print', at, Math.atan2(at.y - last.y, at.x - last.x), a)) n++;
    last = at;
  }
  return n;
}

/** Wherever the player is by then, also under the ground. Those who only watch leave nothing. Scouts leave tracks and flags. Those who probe have been at a wall as well, and at a box that they could get to. */
export function nightVisit(sim: Sim, stage: Stage): void {
  const { home } = sim;
  if (stage === 'watch' || home?.area !== 'island' || isHaven(sim, home, home.area)) return;
  const a = sim.areaOf(home.area);
  let from: Point | null = null;
  for (let i = 0; i < TRAIL.flags; i++) {
    const at = outside(sim, home);
    if (at && leaveTrace(sim, 'flag', at, flagWay(sim), a)) from ??= at;
  }
  from ??= outside(sim, home);
  if (!from) return;
  // Once round a part of the base, by whatever way there is.
  let left: number = TRAIL.prints;
  let here = from;
  for (let i = 0; i < 5 && left > 0; i++) {
    const to = outside(sim, home);
    if (!to) break;
    left -= track(sim, a, here, to, left);
    here = to;
  }
  if (stage === 'scout') return;
  const canReach = (s: Structure) => canGetAt(sim, a, { ...here, ...NOBODY }, s);
  const near = sim.breakables.filter((s) => KNOCKS.has(s.kind) && !isRuin(s) && s.area === a.id && !isHaven(sim, middleOf(s), a.id) && Math.hypot(s.x - home.x, s.y - home.y) <= home.r + 1 && !wasLit(sim, a.id, middleOf(s))).sort((p, q) => gapTo(p, here) - gapTo(q, here));
  const box = near.find((s) => s.kind === 'storage' && canReach(s) && rob(sim, s));
  if (box) track(sim, a, here, box, TRAIL.prints);
  const wall = near.find((s) => s.kind !== 'storage' && s.hp > PROBE.damage * PROBE.unseen * 2 && canReach(s));
  if (!wall) return;
  if (!box) track(sim, a, here, wall, TRAIL.prints);
  hurtStructure(sim, wall, PROBE.damage * PROBE.unseen, 0, 0, true);
}
