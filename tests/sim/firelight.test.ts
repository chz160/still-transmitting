import { describe, expect, it } from 'vitest';
import { LIGHTS, TIME } from '../../src/data/light.ts';
import { KEPT_AI, PACK, TICK_RATE } from '../../src/data/tuning.ts';
import { newGame } from '../../src/sim/newGame.ts';
import type { Sim } from '../../src/sim/sim.ts';
import { spawnKept } from '../../src/sim/systems/kept.ts';
import { bind } from '../../src/sim/systems/keptGroup.ts';
import { dryCost } from '../../src/sim/systems/keptMove.ts';
import { hurtStructure } from '../../src/sim/systems/structures.ts';
import type { Kept } from '../../src/sim/types.ts';
import { G } from '../../src/sim/world/area.ts';
import { bare, camp, FIELD, raise, standAt } from '../helpers/build.ts';
import { evening } from '../helpers/night.ts';

/** What a search for a way knows of fires. */

const NIGHT = Math.round((TIME.nightStarts + 5 - TIME.start) * TICK_RATE);

/** What each tile of the map costs, against the rule itself, written out as plainly as can be. Returns how many of them are lit. */
function compare(sim: Sim, k: Kept, shuns: boolean): number {
  const { area: a } = sim;
  const cost = dryCost(sim, a, k);
  const wrong: string[] = [];
  let lit = 0;
  for (let y = 0; y < a.h; y++) {
    for (let x = 0; x < a.w; x++) {
      const light = shuns && sim.lamps.some((l) => l.area === a.id && Math.hypot(l.x - (x + 0.5), l.y - (y + 0.5)) < LIGHTS[l.kind].radius);
      if (light) lit++;
      const right = (a.ground[y * a.w + x] === G.shallow ? KEPT_AI.waterCost : 0) + (light ? PACK.lightCost : 0);
      if (cost(x, y) !== right) wrong.push(`${x}, ${y}: ${cost(x, y)} instead of ${right}`);
    }
  }
  expect(wrong).toEqual([]);
  return lit;
}

describe.each(['test', 'island'] as const)('what a way costs on the %s map', (map) => {
  const base = () => {
    if (map === 'island') return evening('probe', { fires: 2, from: TIME.nightStarts + 5 });
    const sim = bare(newGame({ seed: 1, peaceful: true }));
    sim.state.tick = NIGHT;
    camp(sim, 23, 14);
    return sim;
  };

  it('is more on every tile that a fire or a standing torch lights at night, and on no other', () => {
    const sim = base();
    expect(new Set(sim.lamps.map((l) => l.kind))).toEqual(new Set(['campfire', 'standingTorch']));
    const k = spawnKept(sim, 'watcher', 20.5, 20.5);
    const lit = compare(sim, k, true);
    expect(lit).toBeGreaterThan(200);
    // One in a place where the player is not.
    sim.lamps.push({ kind: 'campfire', area: map === 'test' ? 'island' : 'test', x: 30, y: 40 });
    expect(compare(sim, k, true)).toBe(lit);
  });

  it('is the same with and without fires by day, on a raid and for the blind', () => {
    const sim = base();
    const k = spawnKept(sim, 'watcher', 20.5, 20.5);
    bind(sim, [k], true);
    compare(sim, k, false);
    compare(sim, spawnKept(sim, 'hollow', 20.5, 20.5), false);
    sim.state.groups = {};
    expect(compare(sim, k, true)).toBeGreaterThan(200);
    // Until noon.
    sim.state.tick += Math.round((TIME.day - TIME.nightStarts + 150) * TICK_RATE);
    compare(sim, k, false);
  });
});

it('knows of a fire that is lit, dies or is broken in the same tick', () => {
  const sim = bare(newGame({ seed: 1, peaceful: true }));
  sim.state.tick = NIGHT;
  standAt(sim, 5.5, 5.5);
  const { x: X, y: Y } = FIELD;
  const from = { x: X - 8.5, y: Y + 0.5 };
  const to = { x: X + 9.5, y: Y + 0.5 };
  const k = spawnKept(sim, 'watcher', from.x, from.y);
  const way = () => sim.paths.find(sim.area, from, to, { cost: dryCost(sim, sim.area, k) })!;
  const steps = () => way().filter((p) => Math.hypot(p.x - X - 0.5, p.y - Y - 0.5) < LIGHTS.standingTorch.radius).length;
  const through = steps();
  expect(through).toBeGreaterThan(9);

  const torch = raise(sim, 'standingTorch', X, Y);
  expect(sim.lamps).toHaveLength(1);
  const round = steps();
  expect(round).toBeLessThan(through / 2);

  const { burns } = torch;
  torch.burns = sim.state.tick;
  sim.base.refresh();
  expect(steps()).toBeGreaterThan(9);

  torch.burns = burns!;
  sim.base.refresh();
  expect(steps()).toBe(round);

  hurtStructure(sim, torch, 999);
  expect(sim.lamps).toHaveLength(0);
  expect(steps()).toBe(through);
  expect(sim.state.tick).toBe(NIGHT);
});
