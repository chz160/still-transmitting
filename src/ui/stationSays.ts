import { SAFE, SAID, STATIONS, SUMP, type StationId, type StationLabel } from '../data/puzzles.ts';
import type { Sim } from '../sim/sim.ts';
import { gateOpen, isDone, poweredAt } from '../sim/systems/puzzles.ts';
import { knowsSluice } from '../sim/systems/sump.ts';
import { levelAt, pumpsOn } from '../sim/systems/water.ts';

/** What is said of a station and of what somebody has done at it, as a line on the screen. Where a page opens there is none. */
export type Said = keyof typeof SAID;

/** How long the words of a station stay, in ms. They are all that somebody gets to think about. */
const STAYS = 4500;
/** Except for what is in the safe and in the case: there is more in it than what they have come for. */
const READS: Partial<Record<Said, number>> = { safeFull: SAFE.reads, caseFull: SAFE.reads };
export const staysFor = (said: Said): number => READS[said] ?? STAYS;
/** A thumb that taps on has just been told that and more, and may read it in peace. */
export const SAID_BEFORE: Partial<Record<Said, Said>> = { safeLeft: 'safeFull', caseLeft: 'caseFull' };

/** What is said of a station at which there is no more to do than to look, and of the safe and the case when somebody finds what is in them. */
export function stationSays(sim: Sim, id: StationId, job: StationLabel): Said | null {
  if (id === 'tideSafe' && job === 'Take') return 'safeFull';
  if (id === 'sumpCase' && job === 'Take') return 'caseFull';
  if (id === 'sumpWheel') return 'wheel';
  if (id === 'sumpSluice' && job !== 'Look') return job === 'Fit' ? 'fitted' : 'shut';
  if (job !== 'Look') return null;
  switch (id) {
    case 'tideSafe': return gateOpen(sim, 'tidewell') ? 'safeLeft' : poweredAt(sim, 'tidewell') === undefined ? 'safe' : 'safeShut';
    case 'tideScreen': return poweredAt(sim, 'tidewell') === undefined ? 'dead' : null;
    case 'rootTable': return poweredAt(sim, 'rootcellar') === undefined ? 'bell' : 'rung';
    case 'towerWinch': return 'winch';
    case 'sumpGlow': return 'glow';
    case 'sumpDesk': return isDone(sim, 'sumpPump') ? null : 'desk';
    case 'sumpSluice': return isDone(sim, 'sumpShut') ? 'sluiceShut' : !knowsSluice(sim) ? 'shaft' : sim.state.parts.handle === 'held' ? 'sluiceHandle' : 'sluice';
    case 'sumpCase': return gateOpen(sim, 'sump') ? 'caseLeft' : 'case';
    default: return STATIONS[id].label === 'Wipe' ? 'panels' : null;
  }
}

/** How the water stands, as the desk of the pumps has it. */
export function deskSays(sim: Sim): Said {
  const n = pumpsOn(sim);
  if (isDone(sim, 'sumpDry')) return 'allDry';
  if (isDone(sim, 'sumpShut')) return n ? 'someShut' : 'noneShut';
  return n === 2 ? 'bothOpen' : n ? 'oneOpen' : 'noneOpen';
}

/** What somebody has set off at the board who walks away from it now and had so many pumps running when they came. Nothing if they have only tried the other levers, or taken a pump off again. */
export function pumpsSay(sim: Sim, before: number): Said | null {
  const n = pumpsOn(sim);
  if (n <= before || isDone(sim, 'sumpDry')) return null;
  if (isDone(sim, 'sumpShut')) return n === 2 ? 'runsBothShut' : 'runsOneShut';
  // One alone does not hold the water where both have had it.
  return n === 2 ? 'runsBothOpen' : levelAt(sim) > SUMP.hand ? 'runsOneOpen' : 'oneOpen';
}
/** The lever of the mast has gone up by itself. */
export const springsSay = (sim: Sim, drops: boolean): Said => (!drops ? 'back' : isDone(sim, 'sumpShut') ? 'backShut' : 'backOpen');
