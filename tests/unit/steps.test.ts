import { expect, it } from 'vitest';
import { areaInSteps, getArea } from '../../src/sim/world/world.ts';

it('the island is made in parts, so that the title can answer in between, and only once', () => {
  let halts = 0;
  let longest = 0;
  const start = performance.now();
  let last = start;
  for (const steps = areaInSteps('island'); !steps.next().done; halts++) {
    longest = Math.max(longest, performance.now() - last);
    last = performance.now();
  }
  longest = Math.max(longest, performance.now() - last);
  // Nothing on a slow phone takes longer than a thumb would notice (#41).
  expect(halts).toBeGreaterThan(12);
  // About a third. A slow machine is slow for all of them.
  expect(longest / (performance.now() - start)).toBeLessThan(0.6);

  const made = getArea('island');
  expect(made.nodes.length).toBeGreaterThan(1000);
  expect(areaInSteps('island').next().done).toBe(true);
  expect(getArea('island')).toBe(made);
});
