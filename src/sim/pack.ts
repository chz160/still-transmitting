import { ITEMS, type ItemId } from '../data/items.ts';
import type { Player, Stack } from './types.ts';

export const PACK_STACKS = 14;
export const SATCHEL_STACKS = 6;

export function packSize(p: Player): number {
  return PACK_STACKS + (has(p.pack, 'satchel') ? SATCHEL_STACKS : 0);
}

export function count(pack: Stack[], item: ItemId): number {
  let n = 0;
  for (const s of pack) if (s.item === item) n += s.n;
  return n;
}

export const has = (pack: Stack[], item: ItemId) => pack.some((s) => s.item === item);

/** Adds as many as fit and returns how many did not. */
export function add(pack: Stack[], limit: number, item: ItemId, n: number, wear?: number): number {
  const max = ITEMS[item].stack;
  if (wear === undefined) {
    for (const s of pack) {
      if (s.item !== item || s.wear !== undefined || s.n >= max) continue;
      const k = Math.min(n, max - s.n);
      s.n += k;
      n -= k;
      if (!n) return 0;
    }
  }
  while (n > 0 && pack.length < limit) {
    const k = Math.min(n, max);
    pack.push(wear === undefined ? { item, n: k } : { item, n: k, wear });
    n -= k;
  }
  return n;
}

/** Whether there is room for at least one more. */
export function fits(pack: Stack[], limit: number, item: ItemId, wear?: number): boolean {
  return pack.length < limit || (wear === undefined && pack.some((s) => s.item === item && s.wear === undefined && s.n < ITEMS[item].stack));
}

/** Removes exactly n, or nothing if there are not enough. */
export function take(pack: Stack[], item: ItemId, n: number): boolean {
  if (count(pack, item) < n) return false;
  for (let i = pack.length - 1; i >= 0 && n > 0; i--) {
    const s = pack[i]!;
    if (s.item !== item) continue;
    const k = Math.min(n, s.n);
    s.n -= k;
    n -= k;
    if (!s.n) pack.splice(i, 1);
  }
  return true;
}
