import { afterEach, expect, it, vi } from 'vitest';
import { measureBeside, Yardstick, type Cost } from '../helpers/yardstick.ts';

afterEach(() => void vi.restoreAllMocks());

/** What so many looks of another yardstick cost. */
const looks = (n: number): Cost => measureBeside(200, 6, () => {
  const other = new Yardstick();
  let tick = 0;
  return { before: (i) => (tick = i), work: () => { for (let k = 0; k < n; k++) other.look(tick + k); } };
});

it('is the same piece of work for ever, because limits are counted in it', () => {
  const y = new Yardstick();
  let clear = 0;
  for (let i = 0; i < 1000; i++) clear += y.look(i);
  expect(clear).toBe(12835);
});

it('says how much work something is, and that twice the work is twice as much', () => {
  const [two, four] = [looks(2), looks(4)];
  expect(two.yards).toBeGreaterThan(1.5);
  expect(two.yards).toBeLessThan(2.5);
  expect(four.yards / two.yards).toBeGreaterThan(1.6);
  expect(four.yards / two.yards).toBeLessThan(2.4);
});

it('says the same on a machine that is four times slower, and that it is slower', () => {
  const quick = looks(2);
  const now = performance.now.bind(performance);
  // As if everything took four times as long.
  vi.spyOn(performance, 'now').mockImplementation(() => now() * 4);
  const slow = looks(2);
  expect(slow.yards / quick.yards).toBeGreaterThan(0.75);
  expect(slow.yards / quick.yards).toBeLessThan(1.33);
  expect(slow.slow / quick.slow).toBeGreaterThan(2);
  expect(quick.slow).toBeGreaterThanOrEqual(1);
  expect(slow.mean / slow.slow).toBeLessThan(quick.mean * 2);
});
