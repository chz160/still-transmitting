import { BUILD } from '../../data/structures.ts';
import type { Act, Layer, Mind } from '../mind.ts';
import { frontier, middle, somewhere, wayOut } from '../places.ts';
import { goNear } from '../work.ts';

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
 * Everything is seen and done: it walks about, from one known place to another. If there is no such place, it is shut in. If it has done that itself, it takes down a piece of its own. Otherwise it does
 * not call that having nothing to do, so that `play` finds it standing there.
 */
function stroll(m: Mind): Act {
  const { me } = m.view;
  if (m.walk && Math.hypot(m.walk.x - me.x, m.walk.y - me.y) < 3) m.walk = null;
  m.walk ??= somewhere(m);
  const move = m.walk && m.legs.toward(`stroll ${m.walk.x},${m.walk.y}`, m.walk, 1);
  if (move) return { why: 'has nothing to do and walks about', move, rest: true };
  // Only if there is no such place. That it finds no way to one of them happens in the open as well.
  const piece = m.walk ? null : wayOut(m);
  m.walk = null;
  const go = piece && goNear(m, `way out ${piece.id}`, middle(piece), BUILD.reach, `goes to take down a ${piece.kind}`);
  if (go) return go;
  if (piece && go === null && m.toolsAway !== null) return { why: `waits with a ${piece.kind} until nobody strikes` };
  if (piece && go === null) return { why: `takes down a ${piece.kind} to get out`, commands: [{ type: 'dismantle', id: piece.id }] };
  return { why: 'finds no way to anywhere' };
}

export const exploring: Layer = { name: 'explore', think: (m) => explore(m, 'looks around the island') ?? stroll(m) };
