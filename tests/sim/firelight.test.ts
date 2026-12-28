import { describe, expect, it } from 'vitest';
import { LIGHTS, TIME } from '../../src/data/light.ts';
import { KEPT_AI, PACK, TICK_RATE } from '../../src/data/tuning.ts';
import { newGame } from '../../src/sim/newGame.ts';
import type { Sim } from '../../src/sim/sim.ts';
import { spawnKept } from '../../src/sim/systems/kept.ts';
import { bind } from '../../src/sim/systems/keptGroup.ts';
import { dryCost, planLookout } from '../../src/sim/systems/keptMove.ts';
import { hurtStructure } from '../../src/sim/systems/structures.ts';
import type { Kept, Structure } from '../../src/sim/types.ts';
import { G } from '../../src/sim/world/area.ts';
import { bare, camp, FIELD, raise, standAt } from '../helpers/build.ts';
import { evening } from '../helpers/night.ts';

/** What a search for a way knows of fires. */

const NIGHT = Math.round((TIME.nightStarts + 5 - TIME.start) * TICK_RATE);

const litAt = (sim: Sim, x: number, y: number) => sim.lamps.some((l) => l.area === sim.area.id && Math.hypot(l.x - (x + 0.5), l.y - (y + 0.5)) < LIGHTS[l.kind].radius);

/** What a tile costs, written out as plainly as can be. */
const rule = (sim: Sim, shuns: boolean) => (x: number, y: number) =>
  (sim.area.ground[y * sim.area.w + x] === G.shallow ? KEPT_AI.waterCost : 0) + (shuns && litAt(sim, x, y) ? PACK.lightCost : 0);

/** What each tile of the map costs, against the rule. Returns how many of them are lit. */
function compare(sim: Sim, k: Kept, shuns: boolean): number {
  const { area: a } = sim;
  const plain = rule(sim, shuns);
  const cost = dryCost(sim, a, k);
  const wrong: string[] = [];
  let lit = 0;
  for (let y = 0; y < a.h; y++) {
    for (let x = 0; x < a.w; x++) {
      if (shuns && litAt(sim, x, y)) lit++;
      const right = plain(x, y);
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

it('knows of each fire that is lit, dies or is broken in the same tick, while another one burns', () => {
  const sim = bare(newGame({ seed: 1, peaceful: true }));
  sim.state.tick = NIGHT;
  standAt(sim, 5.5, 5.5);
  const { x: X, y: Y } = FIELD;
  const from = { x: X - 8.5, y: Y + 0.5 };
  const to = { x: X + 9.5, y: Y + 0.5 };
  const k = spawnKept(sim, 'watcher', from.x, from.y);
  /** Every tile of the map and a way across the field. Returns how many tiles are lit. */
  const check = () => {
    const lit = compare(sim, k, true);
    expect(sim.paths.find(sim.area, from, to, { cost: dryCost(sim, sim.area, k) })).toEqual(sim.paths.find(sim.area, from, to, { cost: rule(sim, true) }));
    return lit;
  };
  const burn = (s: Structure, until: number) => {
    s.burns = until;
    sim.base.refresh();
  };
  expect(check()).toBe(0);

  const west = raise(sim, 'standingTorch', X - 4, Y);
  const burns = west.burns!;
  const one = check();
  expect(one).toBeGreaterThan(50);
  const east = raise(sim, 'standingTorch', X + 5, Y);
  const both = check();
  expect(both).toBeGreaterThan(one);

  burn(west, NIGHT);
  const other = check();
  expect(other).toBeGreaterThan(both - one);
  expect(other).toBeLessThan(both);
  burn(west, burns);
  expect(check()).toBe(both);

  // One for the other, so that there are as many as before.
  burn(east, NIGHT);
  expect(check()).toBe(one);
  west.burns = NIGHT;
  burn(east, burns);
  expect(check()).toBe(other);
  burn(west, burns);
  expect(check()).toBe(both);

  hurtStructure(sim, east, 999);
  expect(sim.lamps).toHaveLength(1);
  expect(check()).toBe(one);
  hurtStructure(sim, west, 999);
  expect(check()).toBe(0);
  expect(sim.state.tick).toBe(NIGHT);
});

it('chooses no place to watch from right at the edge of firelight, only a little farther out', () => {
  const sim = bare(newGame({ seed: 1, peaceful: true }));
  sim.state.tick = NIGHT;
  const { x: X, y: Y } = FIELD;
  standAt(sim, X + 2.5, Y + 0.5);
  /** How far outside the light the places are that it chooses. */
  const chosen = () => {
    const out: number[] = [];
    for (let n = 0; n < 400; n++) {
      const k = spawnKept(sim, 'watcher', X + 0.5 + Math.cos(n) * 9, Y + 0.5 + Math.sin(n) * 9);
      if (planLookout(sim, k)) out.push(Math.hypot(k.route.at(-1)!.x - X - 0.5, k.route.at(-1)!.y - Y - 0.5) - LIGHTS.standingTorch.radius);
      sim.state.kept = [];
    }
    return out;
  };
  const atTheEdge = (d: number) => d >= 0 && d < PACK.edge[0];
  // They are good places otherwise.
  expect(chosen().filter(atTheEdge).length).toBeGreaterThan(10);
  raise(sim, 'standingTorch', X, Y);
  const places = chosen();
  expect(Math.min(...places)).toBeGreaterThanOrEqual(PACK.edge[0]);
  expect(places.filter((d) => d < PACK.edge[1]).length).toBeGreaterThan(10);
});
