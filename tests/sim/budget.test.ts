import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { newGame } from '../../src/sim/newGame.ts';
import { scriptedInputs } from '../helpers/inputs.ts';

const budgets = JSON.parse(readFileSync('docs/budgets.json', 'utf8')) as Record<string, number>;

it('keeps simulation time per tick inside the budget', () => {
  const sim = newGame({ seed: 2 });
  const next = scriptedInputs(2);
  const times: number[] = [];
  for (let i = 0; i < 4000; i++) {
    const t = performance.now();
    sim.step(next());
    times.push(performance.now() - t);
  }
  times.sort((a, b) => a - b);
  const mean = times.reduce((a, b) => a + b, 0) / times.length;
  const p99 = times[Math.floor(times.length * 0.99)]!;
  console.log(`tick mean ${mean.toFixed(3)} ms, p99 ${p99.toFixed(3)} ms`);
  expect(mean).toBeLessThan(budgets.simTickMeanMs!);
  expect(p99).toBeLessThan(budgets.simTickP99Ms!);
});
