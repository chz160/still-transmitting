import { expect, it } from 'vitest';
import { Rng } from '../../src/sim/rng.ts';

it('repeats from a saved state and stays in range', () => {
  const a = Rng.seeded(42);
  for (let i = 0; i < 50; i++) a.next();
  const b = new Rng([...a.s]);
  for (let i = 0; i < 1000; i++) {
    const v = a.next();
    expect(v).toBe(b.next());
    expect(v).toBeGreaterThanOrEqual(0);
    expect(v).toBeLessThan(1);
  }
  for (let i = 0; i < 200; i++) expect([1, 2, 3]).toContain(a.int(1, 3));
});
