import { STAGES, type Stage } from '../../src/data/attention.ts';
import type { Sim } from '../../src/sim/sim.ts';
import { turnOf } from '../../src/sim/systems/attention.ts';

/** Makes the Kept as interested as this now, as if the last dusk or dawn had found them so. Call it after moving the clock. */
export function atStage(sim: Sim, stage: Stage, value = STAGES[stage] + 12): void {
  Object.assign(sim.state.attention, { value, stage, turned: turnOf(sim), raid: null, came: false });
}
