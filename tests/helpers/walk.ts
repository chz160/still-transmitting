import { PLAYER } from '../../src/data/tuning.ts';
import { canStand, obstacleDepth, type Walker } from '../../src/sim/move.ts';
import type { Sim } from '../../src/sim/sim.ts';
import { heightAt } from '../../src/sim/world/area.ts';

/** Steps to the metre. */
export const FINE = 10;

export interface Walked {
  /** Whether a body can stand within `reach` metres of a point. */
  near(x: number, y: number, reach: number): boolean;
  /** Square metres that it can get to. */
  size: number;
  /** Tiles of which it can get to at least a corner. */
  tiles: Uint8Array;
}

/** Everywhere that a body can walk to from a point, by the rules for bodies alone (steps, wading, trees, rocks, crates, pieces), not by the route search. Only `player` goes through gates. */
export function walk(sim: Sim, from: { x: number; y: number }, radius: number = PLAYER.radius, who: Walker = 'kept'): Walked {
  const a = sim.area;
  const w = a.w * FINE;
  const seen = new Uint8Array(w * a.h * FINE);
  const tiles = new Uint8Array(a.w * a.h);
  const list = new Int32Array(seen.length);
  let n = 0;
  const start = Math.floor(from.y * FINE) * w + Math.floor(from.x * FINE);
  seen[start] = 1;
  list[n++] = start;
  // Looking up trees for every point is the slow part, so tiles with none around are found once.
  const clear = new Int8Array(a.w * a.h).fill(-1);
  const isClear = (tx: number, ty: number) => {
    const i = ty * a.w + tx;
    if (clear[i]! < 0) {
      let c = 1;
      for (let y = -1; y <= 1; y++) for (let x = -1; x <= 1; x++) if (sim.nodeOn(a, i + y * a.w + x)) c = 0;
      clear[i] = c;
    }
    return clear[i] === 1;
  };
  for (let k = 0; k < n; k++) {
    const at = list[k]!;
    const i = at % w;
    const j = (at - i) / w;
    const [x, y] = [(i + 0.5) / FINE, (j + 0.5) / FINE];
    tiles[Math.floor(y) * a.w + Math.floor(x)] = 1;
    const h = heightAt(a, Math.floor(x), Math.floor(y));
    for (let d = 0; d < 4; d++) {
      const [dx, dy] = [d === 0 ? 1 : d === 1 ? -1 : 0, d === 2 ? 1 : d === 3 ? -1 : 0];
      const to = at + dy * w + dx;
      if (seen[to]) continue;
      const [nx, ny] = [x + dx / FINE, y + dy / FINE];
      if (!canStand(sim, a, nx, ny, radius, h, who)) continue;
      if (!isClear(Math.floor(nx), Math.floor(ny)) && obstacleDepth(sim, a, nx, ny, radius) > 0.002) continue;
      seen[to] = 1;
      list[n++] = to;
    }
  }
  return {
    size: n / FINE ** 2,
    tiles,
    near(px, py, reach) {
      for (let j = Math.floor((py - reach) * FINE); j <= (py + reach) * FINE; j++) {
        for (let i = Math.floor((px - reach) * FINE); i <= (px + reach) * FINE; i++) {
          if (seen[j * w + i] && Math.hypot((i + 0.5) / FINE - px, (j + 0.5) / FINE - py) <= reach) return true;
        }
      }
      return false;
    },
  };
}
