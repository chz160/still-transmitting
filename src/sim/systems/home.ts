import { HOME } from '../../data/attention.ts';
import type { AreaId, Structure } from '../types.ts';
import { middleOf } from './structures.ts';

/** The base: its middle, and how far its outermost piece is from there. */
export interface Home {
  area: AreaId;
  x: number;
  y: number;
  r: number;
}

/**
 * Where the player lives: around the shelter that has most around it, because that is where one sleeps. Without a shelter, wherever a few pieces
 * stand close together. A lone fire on the way is no base (`least`). Before there is one, everything that the Kept do happens around the player.
 */
export function homeFrom(structures: readonly Structure[], least: number = HOME.least): Home | null {
  const all = structures.filter((s) => s.done).map((s) => ({ s, ...middleOf(s) }));
  const shelters = all.filter(({ s }) => s.kind === 'shelter');
  let best: typeof all = [];
  for (const o of shelters.length ? shelters : all) {
    const near = all.filter((b) => b.s.area === o.s.area && Math.hypot(b.x - o.x, b.y - o.y) <= HOME.reach);
    if (near.length > best.length) best = near;
  }
  if (!best.length || (!shelters.length && best.length < least)) return null;
  const x = best.reduce((n, o) => n + o.x, 0) / best.length;
  const y = best.reduce((n, o) => n + o.y, 0) / best.length;
  return { area: best[0]!.s.area, x, y, r: Math.max(...best.map((o) => Math.hypot(o.x - x, o.y - y))) };
}
