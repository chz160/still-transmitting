import { describe, it } from 'vitest';
import { toil } from '../helpers/busy.ts';

/** `tests/helpers/limit.ts`, which every test of the simulation runs under. */
describe('the time that a test may take', () => {
  it.fails('is over for one that works for longer', { meta: { seconds: 0.2 } }, () => toil(300));

  it('is not over for one that has to wait for the processor', { meta: { seconds: 0.2 } }, () => {
    // Off the processor, as while another program runs.
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 600);
  });
});
