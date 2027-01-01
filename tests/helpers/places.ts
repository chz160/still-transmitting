import type { CaveId } from '../../src/data/places.ts';
import { cloneState } from '../../src/sim/save.ts';
import { newGame } from '../../src/sim/newGame.ts';
import type { Sim } from '../../src/sim/sim.ts';
import type { GameState } from '../../src/sim/types.ts';
import { heightAt } from '../../src/sim/world/area.ts';
import { TIME } from '../../src/data/light.ts';
import { TICK_RATE } from '../../src/data/tuning.ts';
import { dayTime } from '../../src/sim/systems/time.ts';
import { KEYS } from './underground.ts';

/** Games in which somebody is about to come to a place for the first time, for the scenes that belong to it. Made outside the browser. */

/** A morning on which nobody is about, with the player so far from the middle of a place. */
function morning(seed: number, x: number, y: number): Sim {
  const sim = newGame({ seed, area: 'island' });
  const { state } = sim;
  Object.assign(state, { kept: [], animals: [], visits: null });
  Object.assign(state.player, { x, y, prevX: x, prevY: y, facing: -Math.PI / 2, sinceHurt: 100, pack: ['spear', ...KEYS].map((item) => ({ item, n: 1 })), weapon: 'spear' });
  return sim;
}

/** In front of the mouth of a cave, with all in the bag that opens it. */
export function atMouth(id: CaveId, change: (sim: Sim) => void = () => {}, seed = 5): GameState {
  const { mouth } = newGame({ seed, area: 'island' }).area.places.find((p) => p.id === id)!;
  const sim = morning(seed, mouth!.x, mouth!.y + 1);
  change(sim);
  return cloneState(sim.state);
}

/** South of the mast, just before it is found. `after` is how long after sunrise. */
export function nearMast(change: (sim: Sim) => void = () => {}, { seed = 5, after = 100, off = 10 } = {}): GameState {
  const { x, y } = newGame({ seed, area: 'island' }).area.places.find((p) => p.id === 'mast')!;
  const sim = morning(seed, x + 1, y + off);
  sim.state.tick += Math.round((after - dayTime(sim)) * TICK_RATE);
  if (heightAt(sim.area, Math.floor(x + 1), Math.floor(y + off)) < 1) throw new Error('In the sea');
  change(sim);
  return cloneState(sim.state);
}
export const NIGHT = TIME.day - 60;
