import { expect, it } from 'vitest';
import { SIGHT } from '../../src/data/cues.ts';
import { newGame } from '../../src/sim/newGame.ts';
import { lineClear } from '../../src/sim/path.ts';
import { Rng } from '../../src/sim/rng.ts';
import type { Sim } from '../../src/sim/sim.ts';
import { inTheOpen } from '../../src/sim/systems/light.ts';
import type { AreaId } from '../../src/sim/types.ts';
import { heightAt } from '../../src/sim/world/area.ts';
import { camp } from '../helpers/build.ts';

/** The rule as it is written, asked from both sides each time. The game asks only the higher side (#114), which must never be seen in the game. */
function fromBothSides(sim: Sim, at: { x: number; y: number }): boolean {
  const p = sim.state.player;
  const d = Math.hypot(at.x - p.x, at.y - p.y);
  if (d < 0.5) return true;
  const [sx, sy] = [-(at.y - p.y) / d, (at.x - p.x) / d];
  return [0, 1, -1].some((side) => {
    const eye = { x: p.x + sx * side * SIGHT.lean, y: p.y + sy * side * SIGHT.lean };
    const body = { x: at.x + sx * side * SIGHT.shoulder, y: at.y + sy * side * SIGHT.shoulder };
    return lineClear(sim, sim.area, body, eye, 'sight') || lineClear(sim, sim.area, eye, body, 'sight');
  });
}

const SEEDS = 40;
const LOOKS = 1500;

it.each([
  ['test', null], ['test', { x: 23, y: 14 }], ['island', null], ['island', { x: 72, y: 110 }], ['tidewell', null],
] as [AreaId, { x: number; y: number } | null][])('sees whoever can be seen from either side: %s, base at %o', (area, base) => {
  let hidden = 0;
  let steep = 0;
  for (let seed = 1; seed <= SEEDS; seed++) {
    const sim = newGame({ seed, peaceful: true, area: area === 'test' ? 'test' : 'island' });
    const p = sim.state.player;
    if (area !== 'test') p.area = area;
    if (base && seed % 2) camp(sim, base.x, base.y);
    const a = sim.area;
    const rng = Rng.seeded(seed);
    // Also on whole and half tiles, where a step can fall exactly on the line between two of them.
    const near = (v: number, by: number, end: number) => {
      const at = Math.max(1, Math.min(end - 2, v + (rng.next() - 0.5) * 2 * by));
      return [at, Math.round(at * 2) / 2, Math.round(at * 10) / 10][seed % 3]!;
    };
    for (let i = 0; i < LOOKS; i++) {
      const mid = base ?? { x: rng.next() * a.w, y: rng.next() * a.h };
      Object.assign(p, { x: near(mid.x, 10, a.w), y: near(mid.y, 10, a.h) });
      const at = { x: near(p.x, 13, a.w), y: near(p.y, 13, a.h) };
      const seen = inTheOpen(sim, at);
      if (seen !== fromBothSides(sim, at)) expect.fail(`seed ${seed}: ${p.x}, ${p.y} and ${at.x}, ${at.y} on ${area}`);
      if (!seen) hidden++;
      if (heightAt(a, Math.floor(at.x), Math.floor(at.y)) !== heightAt(a, Math.floor(p.x), Math.floor(p.y))) steep++;
    }
  }
  // Enough of both answers, and of ledges, for this to mean something.
  expect(hidden).toBeGreaterThan(SEEDS * LOOKS * 0.02);
  expect(hidden).toBeLessThan(SEEDS * LOOKS * 0.99);
  if (area !== 'tidewell') expect(steep).toBeGreaterThan(SEEDS * LOOKS * 0.1);
});
