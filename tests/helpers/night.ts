import type { Stage } from '../../src/data/attention.ts';
import { SITES } from '../../src/data/island.ts';
import { TIME } from '../../src/data/light.ts';
import { TICK_RATE } from '../../src/data/tuning.ts';
import { newGame } from '../../src/sim/newGame.ts';
import type { Sim } from '../../src/sim/sim.ts';
import { dayTime } from '../../src/sim/systems/time.ts';
import { idleInput } from '../../src/sim/types.ts';
import { atStage } from './attention.ts';
import { settle, shelf, standAt, tryRaise } from './build.ts';

/** A base on the island on the evening of the fourth day or of another, with the player inside, and `fires` more fires that burn all night. */
export function evening(stage: Stage, { site = 1, seed = 5, value = undefined as number | undefined, fires = 0, day = 4, from = TIME.duskStarts - 1 } = {}): Sim {
  const sim = newGame({ seed, area: 'island' });
  const at = SITES[site]!;
  sim.state.tick = Math.round(((day - 1) * TIME.day + from - TIME.start) * TICK_RATE);
  settle(sim, at);
  const inside = shelf(at).filter((t) => !t.edge);
  for (const t of inside) if (sim.state.structures.filter((s) => s.kind === 'campfire').length <= fires) tryRaise(sim, 'campfire', t.x, t.y);
  for (const s of sim.state.structures) if (s.burns !== undefined) s.burns = fires ? 1e9 : 0;
  sim.base.refresh();
  const free = inside.find((t) => sim.paths.open(sim.area, t.x, t.y))!;
  standAt(sim, free.x + 0.5, free.y + 0.5);
  Object.assign(sim.state.player, { pack: [{ item: 'spear', n: 1 }], weapon: 'spear' });
  atStage(sim, stage, value);
  return sim;
}

/** Lets the night go on, with a player who stands still and whom nothing can hurt, until something is so. */
export function untilThen(sim: Sim, done: (sim: Sim) => boolean, most = 400): Sim {
  const p = sim.state.player;
  const { x, y } = p;
  for (let i = 0; !done(sim); i++) {
    if (i > most * TICK_RATE) throw new Error(`nothing of that kind until ${dayTime(sim).toFixed(0)} s`);
    Object.assign(p, { x, y, hp: 100, needs: { hunger: 100, thirst: 100, warmth: 100 } });
    sim.step(idleInput());
  }
  return sim;
}
