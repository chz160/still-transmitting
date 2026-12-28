import { VISITORS_LEAVE } from '../../data/enemies.ts';
import { LEFT_BEHIND, NIGHT_CROWD, NIGHT_VISITS, QUIET_START, REGIONS } from '../../data/regions.ts';
import { DT, TICK_RATE } from '../../data/tuning.ts';
import type { Sim } from '../sim.ts';
import { regionAt } from '../world/area.ts';
import { arriveTogether } from './keptArrive.ts';
import { dayNumber, dayTime } from './time.ts';

/**
 * Who comes to the player on the island, until attention decides that (#18): by day whoever belongs to the region, after a while without
 * anybody, and more of them after dark. They always come to where the player is, so nobody has to be kept track of elsewhere.
 */
export function stepIslandVisits(sim: Sim): void {
  const { groups, kept, player: p, visits } = sim.state;
  if (p.area !== 'island' || !visits) return;
  if (sim.state.tick % TICK_RATE === 0) {
    sim.state.kept = kept.filter((k) => k.area !== p.area || Math.hypot(k.x - p.x, k.y - p.y) < LEFT_BEHIND);
  }
  const about = sim.state.kept.filter((k) => k.area === p.area && k.mode !== 'down').length;
  const { group, lull } = REGIONS[regionAt(sim.area, p.x, p.y)].kept;
  visits.lull = about ? 0 : visits.lull + DT;
  if (visits.lull >= lull && sim.seconds > QUIET_START) {
    arriveTogether(sim, group);
    // Also if there was no place for them, so that the search is not repeated in every tick.
    visits.lull = 0;
  }
  const passes = (at: number) => Math.round(dayTime(sim) * TICK_RATE) === at * TICK_RATE;
  if (passes(VISITORS_LEAVE)) for (const g of Object.values(groups)) g.broken = true;
  for (const v of NIGHT_VISITS) if (passes(v.at) && dayNumber(sim) >= v.from && about < NIGHT_CROWD) arriveTogether(sim, v.types);
}
