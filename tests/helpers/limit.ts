import { afterEach, beforeEach } from 'vitest';
import { WAITS } from './busy.ts';

declare module 'vitest' {
  interface TaskMeta {
    /** How long the test may work, if that is not `SECONDS`. */
    seconds?: number;
  }
}

/**
 * How long a test of the simulation may work, in seconds of processor time. Vitest's own `timeout` goes by the clock on the wall. It cannot end a test
 * that is at work, only call it too slow afterwards, and then one that is fine fails because other programs had the processor in the meantime.
 */
const SECONDS = 120;

let before = process.cpuUsage();
beforeEach(() => void (before = process.cpuUsage()));
afterEach(({ task }) => {
  const { user, system } = process.cpuUsage(before);
  const spent = (user + system) / 1e6;
  // One that has set a `timeout` of its own is held to that by both clocks.
  const most = task.meta.seconds ?? (task.timeout === WAITS ? SECONDS : task.timeout / 1000);
  if (spent > most) throw new Error(`worked for ${spent.toFixed(1)} s of processor time, and may take ${most}`);
});
