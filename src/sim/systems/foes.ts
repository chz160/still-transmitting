import { ANIMALS } from '../../data/animals.ts';
import { COMBAT, DODGE, PLAYER } from '../../data/tuning.ts';
import { moveBody } from '../move.ts';
import type { Sim } from '../sim.ts';
import type { Animal, Kept } from '../types.ts';
import { sees } from './light.ts';

/** Whoever the player can hit. */
export type Foe = Kept | Animal;

export const isAnimal = (f: Foe): f is Animal => 'kind' in f;

/** Whether an animal would hurt the player if it is left alone now. */
export const isAngry = (an: Animal): boolean => an.angry > 0 && an.mode !== 'down';

/**
 * The blow that is about to land on the player: the direction to dodge away from, or null. With `seen`, only from those that the player can see.
 * The dodge button lights up for this, and a dodge without a direction goes by it. From a raised arm that is straight back. A charge would catch
 * up, so out of its line.
 */
export function incoming(sim: Sim, seen = false): number | null {
  const p = sim.state.player;
  let near: number = DODGE.threatRange;
  let ang: number | null = null;
  for (const k of sim.state.kept) {
    const d = Math.hypot(k.x - p.x, k.y - p.y);
    if (k.area !== p.area || (k.mode !== 'strike' && k.mode !== 'sweep') || k.prey || d >= near || (seen && !sees(sim, k))) continue;
    near = d;
    ang = Math.atan2(k.y - p.y, k.x - p.x);
  }
  if (ang !== null) return ang;
  for (const an of sim.state.animals) {
    const side = an.area === p.area ? offLine(an, sim) : null;
    if (side !== null && !(seen && !sees(sim, an))) return an.facing - (side * Math.PI) / 2;
  }
  return null;
}

/** Whether what is on its way is a blow that nothing but a dodge avoids, from somebody whom the player sees. */
export const mustDodge = (sim: Sim): boolean => {
  const p = sim.state.player;
  return sim.state.kept.some((k) => k.mode === 'sweep' && k.area === p.area && Math.hypot(k.x - p.x, k.y - p.y) < DODGE.threatRange && sees(sim, k));
};

/** On which side of a charge the player is best off, or null if none is coming at them. Only once it has chosen its line: before that it turns with them. */
function offLine(an: Animal, sim: Sim): 1 | -1 | null {
  const { fights, radius } = ANIMALS[an.kind];
  if (!fights || !(an.mode === 'charge' ? !an.struck : an.mode === 'strike' && an.t >= fights.aims)) return null;
  const p = sim.state.player;
  const [c, s] = [Math.cos(an.facing), Math.sin(an.facing)];
  const [dx, dy] = [p.x - an.x, p.y - an.y];
  const along = dx * c + dy * s;
  const aside = dy * c - dx * s;
  const left = fights.distance - (an.mode === 'charge' ? an.t * fights.speed : 0);
  if (along < 0 || along > left + radius + PLAYER.radius || Math.abs(aside) > radius + PLAYER.radius + fights.touch + COMBAT.touch) return null;
  const own = aside < 0 ? -1 : 1;
  // Not against a trunk, if the other side is free.
  const room = (side: number) => moveBody(sim, sim.area, { ...p }, -s * side * DODGE.distance, c * side * DODGE.distance, PLAYER.radius);
  return room(own) >= DODGE.distance / 2 || room(-own) < DODGE.distance / 2 ? own : (-own as 1 | -1);
}
