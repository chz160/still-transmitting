import type { Sim } from '../sim.ts';
import type { AreaId, Kept } from '../types.ts';

/**
 * Something other than the player that a Breaker can hit. Structures put themselves in `sim.breakables`; until there are any, a Breaker
 * goes for the player like everyone else.
 */
export interface Breakable {
  id: number;
  area: AreaId;
  x: number;
  y: number;
  /** Half its width in metres. */
  radius: number;
  hurt(damage: number): void;
}

/** The nearest thing to break within reach of its interest. */
export function preyFor(sim: Sim, k: Kept, within: number): Breakable | null {
  let best: Breakable | null = null;
  let least = within;
  for (const b of sim.breakables) {
    const d = Math.hypot(b.x - k.x, b.y - k.y);
    if (b.area !== k.area || d >= least) continue;
    least = d;
    best = b;
  }
  return best;
}
