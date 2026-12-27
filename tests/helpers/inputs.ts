import { Rng } from '../../src/sim/rng.ts';
import type { Sim } from '../../src/sim/sim.ts';
import { idleInput, type Input } from '../../src/sim/types.ts';

/** A repeatable stream of messy human-like input. */
export function scriptedInputs(seed: number): () => Input {
  const r = Rng.seeded(seed);
  let hold = 0;
  let cur = idleInput();
  return () => {
    if (hold-- <= 0) {
      hold = r.int(3, 40);
      const ang = r.range(0, Math.PI * 2);
      const tilt = r.pick([0, 0.4, 0.8, 1, 1]);
      cur = { ...idleInput(), move: { x: Math.cos(ang) * tilt, y: Math.sin(ang) * tilt }, action: r.chance(0.5) };
    }
    return { ...cur, dodge: r.chance(0.03) };
  };
}

export function run(sim: Sim, seconds: number, input: Partial<Input> | ((sim: Sim) => Partial<Input>) = {}): void {
  for (let i = 0; i < Math.round(seconds * 30); i++) sim.step({ ...idleInput(), ...(typeof input === 'function' ? input(sim) : input) });
}

/** Runs until the condition holds; returns seconds taken or -1. */
export function until(sim: Sim, max: number, done: (sim: Sim) => boolean, input: (sim: Sim) => Partial<Input> = () => ({})): number {
  for (let i = 0; i < max * 30; i++) {
    sim.step({ ...idleInput(), ...input(sim) });
    if (done(sim)) return i / 30;
  }
  return -1;
}
