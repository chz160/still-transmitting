import { BY_DAY, BY_NIGHT, type Party } from '../../data/attention.ts';
import { STAY_AWAY } from '../../data/difficulty.ts';
import { VISITORS_LEAVE } from '../../data/enemies.ts';
import { TIME } from '../../data/light.ts';
import { LEFT_BEHIND, NIGHT_CROWD, QUIET_OUT, QUIET_START, REGIONS } from '../../data/regions.ts';
import { DT, TICK_RATE } from '../../data/tuning.ts';
import type { Sim } from '../sim.ts';
import type { Kept } from '../types.ts';
import { regionAt } from '../world/area.ts';
import { hash2 } from '../world/noise.ts';
import { interest, isHaven } from './after.ts';
import { homeHere, stir } from './attention.ts';
import { arriveTogether } from './keptArrive.ts';
import { giveErrand } from './keptErrands.ts';
import { groupOf } from './keptGroup.ts';
import { endsQuiet, isQuiet } from './keptLeave.ts';
import { stepRaid } from './raid.ts';
import { dayTime, phase } from './time.ts';

/** Whether the player is so far away that they will not see one of them again. Raiders at the base stay there: nobody gets rid of them by walking off. */
function isLost(sim: Sim, k: Kept): boolean {
  const p = sim.state.player;
  if (k.area !== p.area || Math.hypot(k.x - p.x, k.y - p.y) < LEFT_BEHIND) return false;
  const home = homeHere(sim);
  return !(home && groupOf(sim, k)?.raid && Math.hypot(k.x - home.x, k.y - home.y) < home.r + LEFT_BEHIND / 2);
}

/**
 * Whether these stay away, because the game is on easy, and what they would have stirred up if they do. Not by the dice of the world, or a game would be another one from there on. Those who come to try the
 * walls always come.
 */
function staysAway(sim: Sim, { errand }: Party): boolean {
  const { part, brings } = STAY_AWAY[sim.state.difficulty];
  if (errand === 'probe' || hash2(sim.state.tick, 0, sim.state.seed) >= part) return false;
  stir(sim, brings * interest(sim));
  return true;
}

/**
 * Who comes to the player on the island. What they come for goes by the stage of attention, how often by the region, and who it is while they only
 * watch as well. They always come to where the player is, so nobody has to be kept track of elsewhere.
 */
export function stepIslandVisits(sim: Sim): void {
  const { attention, groups, player: p, quiet, tick, visits } = sim.state;
  if (p.area !== 'island' || !visits) return;
  if (tick % TICK_RATE === 0) sim.state.kept = sim.state.kept.filter((k) => !isLost(sim, k));
  // Those who sit in a ruin do not count, or somebody who lives near one would have no other visitors.
  const about = sim.state.kept.filter((k) => k.area === p.area && k.mode !== 'down' && !(k.ruin !== undefined && k.mode === 'guard')).length;
  const { group, lull } = REGIONS[regionAt(sim.area, p.x, p.y)].kept;
  const come = ({ who, errand }: Party) => {
    const all = arriveTogether(sim, who);
    if (errand) giveErrand(sim, all, errand);
  };
  // Those who have given up are gone, but there are others, and whoever goes out into the dark is seen by them at once. They would have been followed out if the first had stayed.
  if (!about && !attention.raid && tick >= quiet && !isHaven(sim, p) && endsQuiet(sim)) come({ who: group });
  // Those who only watch come at any hour. The others keep to their plan for the night, and from dusk until then nobody is there: that is a sign too.
  const planned = attention.stage !== 'watch' && dayTime(sim) >= TIME.duskStarts;
  // Nobody comes to where the beacon tells them to stay away.
  const haven = isHaven(sim, p);
  visits.lull = about || planned || haven || isQuiet(sim) ? 0 : visits.lull + DT;
  if (visits.lull >= lull && sim.seconds > QUIET_START && tick >= quiet) {
    const party = BY_DAY[attention.stage] ?? { who: group };
    if (!staysAway(sim, party)) come(party);
    // Also if there was no place for them, so that the search is not repeated in every tick.
    visits.lull = 0;
  }
  const clock = Math.round(dayTime(sim) * TICK_RATE);
  // Whoever would come in the moments after the player has got out of a cave comes at the end of them.
  const calm = clock + quiet - tick;
  // The tick in which they get out is one of them.
  const waits = (at: number) => at < calm && at >= calm - QUIET_OUT * TICK_RATE;
  const passes = (at: number) => clock === (waits(at * TICK_RATE) ? calm : at * TICK_RATE);
  if (clock === VISITORS_LEAVE * TICK_RATE) for (const g of Object.values(groups)) g.broken = true;
  if (phase(sim) === 'night' && !haven) for (const v of BY_NIGHT[attention.stage]) if (passes(v.at) && about < NIGHT_CROWD && !staysAway(sim, v)) come(v);
  stepRaid(sim);
}
