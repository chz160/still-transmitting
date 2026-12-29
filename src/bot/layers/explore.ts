import type { Act, Layer, Mind } from '../mind.ts';
import { frontier, somewhere } from '../places.ts';

/** Goes where it has not been. */
export function explore(m: Mind, why: string, far?: (x: number, y: number) => number): Act | null {
  const { memory, view: { me, tick } } = m;
  const { w } = memory.area;
  if (m.outing && (Math.hypot(m.outing.x - me.x, m.outing.y - me.y) < 3 || memory.avoided(`see ${Math.floor(m.outing.y) * w + Math.floor(m.outing.x)}`))) m.outing = null;
  if (!m.outing && tick >= m.nowhere) {
    m.outing = frontier(m, far);
    // It is a long search. If nothing came of it, that will not be different in the next moment.
    if (!m.outing) m.nowhere = tick + 150;
  }
  const to = m.outing;
  if (!to) return null;
  const move = m.legs.toward(`see ${to.x},${to.y}`, to, 1);
  if (move) return { why, move };
  memory.avoid(`see ${Math.floor(to.y) * w + Math.floor(to.x)}`, 300);
  m.outing = null;
  return null;
}

/**
 * Everything is seen and done: it walks about, from one known place to another. If there is no such place, it is shut in. It does not call that
 * having nothing to do, so that `play` finds it standing there.
 */
function stroll(m: Mind): Act {
  const { me } = m.view;
  if (m.walk && Math.hypot(m.walk.x - me.x, m.walk.y - me.y) < 3) m.walk = null;
  m.walk ??= somewhere(m);
  const move = m.walk && m.legs.toward(`stroll ${m.walk.x},${m.walk.y}`, m.walk, 1);
  if (move) return { why: 'has nothing to do and walks about', move, rest: true };
  m.walk = null;
  return { why: 'finds no way to anywhere' };
}

export const exploring: Layer = { name: 'explore', think: (m) => explore(m, 'looks around the island') ?? stroll(m) };
