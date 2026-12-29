import { ITEMS, type ItemId } from '../data/items.ts';
import type { Barrier } from '../data/places.ts';
import type { Stack } from './types.ts';

/** The only place that knows how things stack, wear and fit. Everything else asks here. */

export const PACK_STACKS = 14;
export const SATCHEL_STACKS = 6;

/** How many stacks the owner of this pack can carry. */
export const packSize = (owner: { pack: Stack[] }): number => limitWith(owner.pack);
/** The same once they also have this item: a satchel brings its own room. */
const limitWith = (pack: Stack[], item?: ItemId): number => PACK_STACKS + (item === 'satchel' || has(pack, 'satchel') ? SATCHEL_STACKS : 0);

export function count(pack: Stack[], item: ItemId): number {
  let n = 0;
  for (const s of pack) if (s.item === item) n += s.n;
  return n;
}

export const has = (pack: Stack[], item: ItemId) => pack.some((s) => s.item === item);

/** Seconds that something which burns out still lasts. One that was never lit has no wear yet. */
export const secondsLeft = (s: Stack): number => s.wear ?? ITEMS[s.item].tool?.burns ?? Infinity;

/** Whether these two may lie in one stack. What has been lit keeps a place of its own, or its wear would be lost. */
const alike = (a: Stack, item: ItemId, wear?: number) => a.item === item && a.wear === undefined && wear === undefined;

/** Adds as many as fit and returns how many did not. */
export function add(pack: Stack[], limit: number, item: ItemId, n: number, wear?: number): number {
  const max = ITEMS[item].stack;
  for (const s of pack) {
    if (!alike(s, item, wear) || s.n >= max) continue;
    const k = Math.min(n, max - s.n);
    s.n += k;
    n -= k;
    if (!n) return 0;
  }
  while (n > 0 && pack.length < limit) {
    const k = Math.min(n, max);
    pack.push(wear === undefined ? { item, n: k } : { item, n: k, wear });
    n -= k;
  }
  return n;
}

/** Adds to a player's own pack, up to its size. Returns how many did not fit. */
export const stow = (owner: { pack: Stack[] }, item: ItemId, n: number, wear?: number): number => add(owner.pack, limitWith(owner.pack, item), item, n, wear);

/** Whether there is room for at least one more. */
export function fits(owner: { pack: Stack[] }, item: ItemId, wear?: number): boolean {
  const { pack } = owner;
  return pack.length < limitWith(pack, item) || pack.some((s) => alike(s, item, wear) && s.n < ITEMS[item].stack);
}

/** Takes up to n out, from the last stack first, and returns them stack by stack so that each keeps its wear. */
export function remove(pack: Stack[], item: ItemId, n: number): Stack[] {
  const out: Stack[] = [];
  for (let i = pack.length - 1; i >= 0 && n > 0; i--) {
    const s = pack[i]!;
    if (s.item !== item) continue;
    const k = Math.min(n, s.n);
    out.push({ ...s, n: k });
    s.n -= k;
    n -= k;
    if (!s.n) pack.splice(i, 1);
  }
  return out;
}

/** Removes exactly n, or nothing if there are not enough. */
export function take(pack: Stack[], item: ItemId, n: number): boolean {
  if (count(pack, item) < n) return false;
  remove(pack, item, n);
  return true;
}

/** Puts one stack where another is: they become one as far as they can, or else change places. Past the end means last. */
export function move(pack: Stack[], from: number, to: number): void {
  const s = pack[from];
  if (!s || from === to || !Number.isInteger(from) || !Number.isInteger(to) || to < 0) return;
  const o = pack[to];
  if (!o) {
    pack.push(...pack.splice(from, 1));
  } else if (alike(o, s.item, s.wear) && o.n < ITEMS[o.item].stack) {
    const k = Math.min(s.n, ITEMS[o.item].stack - o.n);
    o.n += k;
    s.n -= k;
    if (!s.n) pack.splice(from, 1);
  } else [pack[from], pack[to]] = [o, s];
}

/** Whether all of n would fit once the materials are out of the pack. Changes nothing. */
export function fitsAfter(owner: { pack: Stack[] }, used: Partial<Record<ItemId, number>>, item: ItemId, n: number): boolean {
  const pack = owner.pack.map((s) => ({ ...s }));
  for (const [id, k] of Object.entries(used) as [ItemId, number][]) remove(pack, id, k);
  return stow({ pack }, item, n) === 0;
}

/** How many stacks would no longer fit if this one were gone: a satchel takes its room with it. Changes nothing. */
export function excessWithout(owner: { pack: Stack[] }, gone: Stack): number {
  const pack = owner.pack.filter((s) => s !== gone);
  return Math.max(0, pack.length - packSize({ pack }));
}

/** Takes out whole stacks that are more than the pack holds: the last ones first, and key gear only if there is nothing else (index -1 is the last). */
export function overflow(owner: { pack: Stack[] }): Stack[] {
  const out: Stack[] = [];
  while (owner.pack.length > packSize(owner)) {
    const i = owner.pack.findLastIndex((s) => !ITEMS[s.item].required);
    out.push(...owner.pack.splice(i, 1));
  }
  return out;
}

/** What is carried that gets one past a barrier, or null. It does not have to be in the hand. */
export const keyTo = (pack: readonly Stack[], barrier: Barrier): ItemId | null => KEYS.find((id) => ITEMS[id].tool!.clears === barrier && pack.some((s) => s.item === id)) ?? null;
const KEYS = (Object.keys(ITEMS) as ItemId[]).filter((id) => ITEMS[id].tool?.clears);
