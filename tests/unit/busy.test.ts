import { expect, it } from 'vitest';
import { busyMs, toil } from '../helpers/busy.ts';

it('counts what the work itself takes, and not the time in which something else has the processor', () => {
  // The limits of the tests that use it: a step over them is noticed.
  for (const ms of [12, 40]) expect(busyMs(() => toil(ms + 1))).toBeGreaterThan(ms);
  const costs = Array.from({ length: 5 }, () => busyMs(() => {
    toil(10);
    // Off the processor, as while another program runs.
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 60);
  }));
  expect(Math.min(...costs)).toBeGreaterThanOrEqual(10);
  expect(Math.min(...costs)).toBeLessThan(20);
});
