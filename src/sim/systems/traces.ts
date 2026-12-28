import { TRACES, TRAIL, type TraceKind } from '../../data/attention.ts';
import { TICK_RATE } from '../../data/tuning.ts';
import type { Point } from '../path.ts';
import type { Sim } from '../sim.ts';
import type { Kept, Trace } from '../types.ts';
import { G, groundAt } from '../world/area.ts';
import { groupOf } from './keptGroup.ts';

/** What the Kept leave on the ground: footprints, survey flags, and the lid of a box that they have been in. */

const RAN: ReadonlySet<Kept['mode']> = new Set(['scout', 'probe', 'flee']);

/** Leaves something at a place, unless there is no room for it or one like it is there already. The oldest makes way. Returns whether it did. */
export function leaveTrace(sim: Sim, kind: TraceKind, at: Point, facing: number): boolean {
  const { traces, player: p, tick } = sim.state;
  const a = sim.area;
  const { most, lasts, apart } = TRACES[kind];
  const [tx, ty] = [Math.floor(at.x), Math.floor(at.y)];
  if (groundAt(a, at.x, at.y) === G.shallow || !sim.paths.open(a, tx, ty) || (kind === 'flag' && sim.base.at(a, ty * a.w + tx))) return false;
  const like = traces.filter((t) => t.kind === kind);
  if (like.some((t) => t.area === p.area && Math.hypot(t.x - at.x, t.y - at.y) < apart)) return false;
  // They are kept in the order in which they were left.
  if (like.length >= most) traces.splice(traces.indexOf(like[0]!), 1);
  const trace: Trace = { kind, area: p.area, x: at.x, y: at.y, facing, until: tick + lasts * TICK_RATE };
  traces.push(trace);
  return true;
}

/** Flags stand square to the ground, so that none is seen from its edge, whichever way the camera is turned. */
export const flagWay = (sim: Sim): number => (sim.rng.int(0, 3) * Math.PI) / 2;

/** Takes away what has been there for long enough, or what has been built over, and lets those who have come for the base leave footprints. */
export function stepTraces(sim: Sim): void {
  const s = sim.state;
  if (s.tick % TICK_RATE === 0 && s.traces.some((t) => gone(sim, t))) s.traces = s.traces.filter((t) => !gone(sim, t));
  for (const k of s.kept) {
    if (k.area !== s.player.area || !RAN.has(k.mode) || !groupOf(sim, k)?.errand || (s.tick + k.id * 7) % Math.round(TRAIL.every * TICK_RATE)) continue;
    if (Math.hypot(k.vx, k.vy) > 0.8) leaveTrace(sim, 'print', k, Math.atan2(k.vy, k.vx));
  }
}

function gone(sim: Sim, t: Trace): boolean {
  const a = sim.areaOf(t.area);
  return t.until <= sim.state.tick || sim.base.at(a, Math.floor(t.y) * a.w + Math.floor(t.x))?.solid === true;
}
