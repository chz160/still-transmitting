import { TIME } from '../../data/light.ts';
import { TICK_RATE } from '../../data/tuning.ts';
import type { Sim } from '../sim.ts';

export type Phase = 'dawn' | 'day' | 'dusk' | 'night';

const DAY_TICKS = TIME.day * TICK_RATE;
const START = TIME.start * TICK_RATE;

/** Seconds since the last first light, 0 up to TIME.day. */
export const dayTime = (sim: Sim): number => ((sim.state.tick + START) % DAY_TICKS) / TICK_RATE;

/** The first day is 1. A new day begins at dawn. */
/** The day of the game that a tick is in, from 1. */
export const dayOf = (tick: number): number => Math.floor((tick + START) / DAY_TICKS) + 1;
export const dayNumber = (sim: Sim): number => dayOf(sim.state.tick);

export function phase(sim: Sim): Phase {
  const t = dayTime(sim);
  return t < TIME.dawnEnds ? 'dawn' : t < TIME.duskStarts ? 'day' : t < TIME.nightStarts ? 'dusk' : 'night';
}

export const isNight = (sim: Sim): boolean => phase(sim) === 'night';

/** 0 by day and 1 at night, with a smooth change through dusk and dawn. Under the ground it is always 1. */
export function darkness(sim: Sim): number {
  return sim.area.cave ? 1 : darkAt(dayTime(sim));
}
/** The same under the open sky, by the second of the day. */
export function darkAt(t: number): number {
  const k = t < TIME.dawnEnds ? 1 - t / TIME.dawnEnds : Math.max(0, Math.min(1, (t - TIME.duskStarts) / (TIME.nightStarts - TIME.duskStarts)));
  return k * k * (3 - 2 * k);
}

export const untilDawn = (sim: Sim): number => TIME.day - dayTime(sim);

/** Lets time pass at once. Plants grow back as if it had been waited out. Needs and visitors do not notice: that is what `sleep` is for. */
export function skipTime(sim: Sim, seconds: number): void {
  sim.state.tick += Math.round(seconds * TICK_RATE);
}
