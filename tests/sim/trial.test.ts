import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import type { SimEvent } from '../../src/sim/types.ts';
import { hashState } from '../../src/sim/save.ts';
import { player } from '../../src/trial/player.ts';
import { LASTS, TRIAL_SCENES } from '../../src/trial/scenes.ts';
import { skyOver } from '../../src/sim/systems/weather.ts';
import { phase } from '../../src/sim/systems/time.ts';

/** The three scenes that a phone is measured in (#41): they stay as heavy as they begin, and a tick of them costs no more than the budget says. */

const budgets = JSON.parse(readFileSync('docs/budgets.json', 'utf8')) as Record<'simTickMeanMs' | 'simTickP99Ms', number>;
const RUNS = 3;
const TICKS = LASTS * 30;

/** The most and the least that must be true of each, from the first second to the last. */
const HOLDS = {
  raid: (t) => {
    const s = t.sim.state;
    expect(s.kept.filter((k) => k.mode !== 'down' && Math.hypot(k.x - s.player.x, k.y - s.player.y) < 20).length).toBe(7);
    expect(s.structures.length).toBeGreaterThan(45);
    expect([skyOver(t.sim), phase(t.sim)]).toEqual(['rain', 'night']);
    expect(t.sim.lamps.length).toBeGreaterThanOrEqual(4);
  },
  forest: (t) => {
    expect(t.sim.area.nodes.filter((n) => n.kind === 'pine' && t.sim.nodeOn(t.sim.area, n.tile) && Math.hypot(n.x - t.sim.state.player.x, n.y - t.sim.state.player.y) < 12).length).toBeGreaterThan(20);
    expect(Math.hypot(t.sim.state.player.x - t.around.x, t.sim.state.player.y - t.around.y)).toBeLessThan(14);
  },
  warden: (t) => {
    expect(t.sim.state.finale.stage).toBeLessThan(4);
    expect(t.sim.state.player.area).toBe('choir');
  },
} satisfies Record<keyof typeof TRIAL_SCENES, (t: ReturnType<(typeof TRIAL_SCENES)['raid']>) => void>;

/** What has to happen in it, or it would stand still. */
const HAPPENS: Record<keyof typeof TRIAL_SCENES, readonly SimEvent['type'][]> = {
  raid: ['keptStrike', 'pieceHit', 'pieceGone', 'swing', 'keptHit', 'playerHurt', 'dodge', 'step'],
  forest: ['animalBolt', 'nodeHit', 'nodeGone', 'step'],
  warden: ['wardenWindup', 'wardenStrike', 'wardenTurn', 'relay', 'keptHit', 'dodge'],
};

it.each(['raid', 'forest', 'warden'] as const)('the scene "%s" goes on for its whole time, the same every time, inside the budget of a tick', (name) => {
  const times = new Array<number>(TICKS).fill(Infinity);
  const ends = new Set<string>();
  const happened = new Map<string, number>();
  const stages = new Set<number>();
  for (let run = 0; run < RUNS; run++) {
    const t = TRIAL_SCENES[name]();
    const next = player(t);
    for (let i = 0; i < TICKS; i++) {
      const input = next(t.sim);
      const from = performance.now();
      t.sim.step(input);
      times[i] = Math.min(times[i]!, performance.now() - from);
      expect(t.sim.state.player.defeated).toBe(false);
      t.hold(t.sim, i / 30);
      if (run) continue;
      for (const e of t.sim.events) happened.set(e.type, (happened.get(e.type) ?? 0) + 1);
      stages.add(t.sim.state.finale.stage);
      if (i % 30 === 0) HOLDS[name](t);
    }
    ends.add(`${hashState(t.sim.state)}`);
  }
  times.sort((a, b) => a - b);
  const mean = times.reduce((a, b) => a + b, 0) / TICKS;
  const p99 = times[Math.floor(TICKS * 0.99)]!;
  console.log(`${name}: tick mean ${mean.toFixed(3)} ms, p99 ${p99.toFixed(3)} ms, longest ${times.at(-1)!.toFixed(1)} ms`);
  expect(ends.size).toBe(1);
  for (const type of HAPPENS[name]) expect(happened.get(type) ?? 0, type).toBeGreaterThan(0);
  if (name === 'warden') expect([...stages]).toEqual([1, 2, 3]);
  expect(mean).toBeLessThan(budgets.simTickMeanMs);
  expect(p99).toBeLessThan(budgets.simTickP99Ms);
});
