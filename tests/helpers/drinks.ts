import { drinksIn, mostDrinks } from '../../src/sim/pack.ts';
import type { Sim } from '../../src/sim/sim.ts';

/** Call it after each tick. Says what is wrong if drinks have come into the bag beyond what there is room for, or null. Those that were there before may stay. */
export function drinksRise(sim: Sim): () => string | null {
  const { player: p } = sim.state;
  let was = drinksIn(p.pack);
  return () => {
    const now = drinksIn(p.pack);
    const wrong = now > was && now > mostDrinks(p) ? `${was} drinks became ${now}, with room for ${mostDrinks(p)}` : null;
    was = now;
    return wrong;
  };
}
