import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { ITEM_IDS } from '../../src/data/items.ts';
import type { KeptType } from '../../src/data/enemies.ts';
import { newGame } from '../../src/sim/newGame.ts';
import { spill } from '../../src/sim/systems/drops.ts';
import { spawnKept } from '../../src/sim/systems/kept.ts';
import type { Sim } from '../../src/sim/sim.ts';
import { idleInput, type Input } from '../../src/sim/types.ts';
import { scriptedInputs } from '../helpers/inputs.ts';

const budgets = JSON.parse(readFileSync('docs/budgets.json', 'utf8')) as Record<'simTickMeanMs' | 'simTickP99Ms' | 'saveBytes', number>;

/** GAME_DESIGN section 5: a raid is at most seven, with Breakers. */
const RAID: KeptType[] = ['breaker', 'breaker', 'caller', 'watcher', 'watcher', 'watcher', 'watcher'];

const TICKS = 4000;
const RUNS = 3;

/**
 * Plays the same game several times. The sim is deterministic, so each tick does the same work in every run, and its shortest time is the one
 * that other programs on the machine disturbed least.
 */
function measure(name: string, play: () => { sim: Sim; next: () => Input; each?: () => void }): void {
  const times = new Array<number>(TICKS).fill(Infinity);
  for (let run = 0; run < RUNS; run++) {
    const { sim, next, each } = play();
    for (let i = 0; i < TICKS; i++) {
      each?.();
      const input = next();
      const t = performance.now();
      sim.step(input);
      times[i] = Math.min(times[i]!, performance.now() - t);
    }
  }
  times.sort((a, b) => a - b);
  const mean = times.reduce((a, b) => a + b, 0) / TICKS;
  const p99 = times[Math.floor(TICKS * 0.99)]!;
  console.log(`${name}: tick mean ${mean.toFixed(3)} ms, p99 ${p99.toFixed(3)} ms, longest ${times.at(-1)!.toFixed(1)} ms`);
  expect(mean).toBeLessThan(budgets.simTickMeanMs);
  expect(p99).toBeLessThan(budgets.simTickP99Ms);
}

it('keeps simulation time per tick inside the budget while wandering', () => {
  measure('wandering', () => ({ sim: newGame({ seed: 2 }), next: scriptedInputs(2) }));
});

it('keeps simulation time per tick inside the budget in a full raid', () => {
  let fighting = 0;
  let searches = 0;
  measure('raid', () => {
    const sim = newGame({ seed: 3, peaceful: true });
    const s = sim.state;
    const p = s.player;
    // Opposite ends of the test island. Kept that have reached the player only circle, so the player has to keep getting away.
    const ends = [{ x: p.x, y: p.y }, { x: 20.5, y: 20.5 }];
    const find = sim.paths.find.bind(sim.paths);
    sim.paths.find = (...a) => (searches++, find(...a));
    let n = 0;
    const each = () => {
      // Nobody may win, or the fight ends and the rest of the ticks cost nothing.
      p.hp = 100;
      if (s.kept.some((k) => k.mode === 'charge' || k.mode === 'strike')) fighting++;
      // Planning an escape is the dearest search of all, so the beaten ones stay for a moment.
      s.kept = s.kept.filter((k) => k.mode !== 'down' && !(k.mode === 'flee' && k.t > 2));
      // Newcomers start across the island, behind trees and cliffs, so that they need paths.
      for (; s.kept.length < RAID.length; n++) spawnKept(sim, RAID[n % RAID.length]!, 20 + (n % 5) * 4, 24 + (n % 3) * 3).mode = 'circle';
      if (s.tick % 120 === 0) Object.assign(p, ends[(s.tick / 120) % 2]);
      if (s.tick % 90 === 0) s.arrows.push({ id: sim.id(), area: 'test', x: p.x, y: p.y, prevX: p.x, prevY: p.y, vx: 18, vy: 0, left: 11, damage: 1 });
      if (s.drops.length < 60) spill(sim, 'test', p.x + 4, p.y, 'wood', 1);
    };
    return { sim, next: scriptedInputs(3), each };
  });
  console.log(`raid: attacks under way in ${((100 * fighting) / (RUNS * TICKS)).toFixed(0)}% of ticks, ${searches / RUNS} path searches`);
  // Otherwise this measured seven bystanders.
  expect(fighting).toBeGreaterThan(RUNS * TICKS * 0.25);
  expect(searches).toBeGreaterThan(RUNS * 1000);
});

it('keeps the save inside the budget when everything on the map has changed', () => {
  const sim = newGame({ seed: 4 });
  for (const n of sim.area.nodes) Object.assign(sim.nodeChange('test', n.tile), { hp: 12.345678, back: 1e6 });
  for (const type of RAID) spawnKept(sim, type, 28.123456789, 30.123456789);
  for (let i = 0; i < 200; i++) spill(sim, 'test', 28, 40, ITEM_IDS[i % ITEM_IDS.length]!, 1);
  for (const item of ITEM_IDS) sim.state.player.pack.push({ item, n: 1, wear: 123.456789 });
  for (let i = 0; i < 30; i++) sim.step(idleInput());
  const bytes = new TextEncoder().encode(JSON.stringify(sim.state)).length;
  console.log(`save: ${(bytes / 1024).toFixed(0)} KB with ${sim.area.nodes.length} nodes changed`);
  expect(Object.keys(sim.state.nodes.test!)).toHaveLength(sim.area.nodes.length);
  expect(bytes).toBeLessThan(budgets.saveBytes);
});
