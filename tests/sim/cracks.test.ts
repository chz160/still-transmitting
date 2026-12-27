import { expect, it } from 'vitest';
import { PLAYER } from '../../src/data/tuning.ts';
import { KEPT } from '../../src/data/enemies.ts';
import { canStand, obstacleDepth } from '../../src/sim/move.ts';
import { newGame } from '../../src/sim/newGame.ts';
import { Rng } from '../../src/sim/rng.ts';
import type { Sim } from '../../src/sim/sim.ts';
import { spawnKept } from '../../src/sim/systems/kept.ts';
import { canHit, strikeRange } from '../../src/sim/systems/keptMove.ts';
import { heightAt } from '../../src/sim/world/area.ts';
import { run } from '../helpers/inputs.ts';

/** Steps to the metre. Fine enough for a gap that leaves a body half a centimetre on either side. */
const FINE = 40;

/** Everywhere that a body of this width can walk to from the start of the game, by the rules for bodies alone. */
function reachable(sim: Sim, radius: number): { tiles: Uint8Array; list: number[]; w: number } {
  const a = sim.area;
  const w = a.w * FINE;
  const tiles = new Uint8Array(w * a.h * FINE);
  const list = [Math.floor(a.spawn.y * FINE) * w + Math.floor(a.spawn.x * FINE)];
  tiles[list[0]!] = 1;
  for (const at of list) {
    const x = ((at % w) + 0.5) / FINE;
    const y = (Math.floor(at / w) + 0.5) / FINE;
    const h = heightAt(a, Math.floor(x), Math.floor(y));
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
      const to = at + dy * w + dx;
      if (tiles[to] || !canStand(sim, a, x + dx / FINE, y + dy / FINE, radius, h) || obstacleDepth(sim, a, x + dx / FINE, y + dy / FINE, radius) > 0.004) continue;
      tiles[to] = 1;
      list.push(to);
    }
  }
  return { tiles, list, w };
}

it('leaves the player no place on the map that a Kept cannot strike', () => {
  const sim = newGame({ seed: 1, peaceful: true });
  const player = reachable(sim, PLAYER.radius);
  expect(player.list.length / FINE ** 2).toBeGreaterThan(1200);
  const k = spawnKept(sim, 'watcher', 0, 0);
  const far = strikeRange(k) - 0.05;
  for (const type of ['watcher', 'hollow'] as const) {
    const { tiles, w } = reachable(sim, KEPT[type].radius);
    const safe = new Map<string, number>();
    const STEP = 5;
    for (const at of player.list) {
      const [i, j] = [at % w, Math.floor(at / w)];
      if (i % STEP || j % STEP) continue;
      const to = { x: (i + 0.5) / FINE, y: (j + 0.5) / FINE };
      let struck = false;
      const n = Math.floor((far * FINE) / STEP);
      for (let dy = -n; dy <= n && !struck; dy++) {
        for (let dx = -n; dx <= n && !struck; dx++) {
          if (Math.hypot(dx, dy) > n || !tiles[at + (dy * w + dx) * STEP]) continue;
          struck = canHit(sim, sim.area, { x: to.x + (dx * STEP) / FINE, y: to.y + (dy * STEP) / FINE }, to);
        }
      }
      if (!struck) safe.set(`${Math.floor(to.x)}, ${Math.floor(to.y)}`, (safe.get(`${Math.floor(to.x)}, ${Math.floor(to.y)}`) ?? 0) + (STEP / FINE) ** 2);
    }
    expect([...safe], `square metres out of reach of a ${type}, by tile`).toEqual([]);
  }
});

it('does not let the player squeeze or skip in behind the trees at 39, 19, with any mix of walking, running and dodging', () => {
  const inside: number[] = [];
  for (let seed = 0; seed < 400; seed++) {
    const sim = newGame({ seed, peaceful: true });
    const r = Rng.seeded(seed);
    const p = Object.assign(sim.state.player, { x: 38.45, y: 19.5, prevX: 38.45, prevY: 19.5 });
    const turn = r.range(-0.7, 0.7);
    const tilt = r.pick([0.4, 0.8, 1]);
    // Toward the shelf behind them, and against the trunks on either side of the gap.
    run(sim, 5, () => {
      const ang = -0.76 + turn * Math.sin(sim.state.tick / 9);
      return { move: { x: Math.cos(ang) * tilt, y: Math.sin(ang) * tilt }, dodge: sim.state.tick % 25 === 0 };
    });
    if (p.x < 40 && p.y < 18.3) inside.push(seed);
  }
  expect(inside).toEqual([]);
});
