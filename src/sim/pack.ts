import { GEAR } from '../data/gear.ts';
import { ITEMS, type ItemId } from '../data/items.ts';
import type { Barrier } from '../data/places.ts';
import type { Obstacle, Stack } from './types.ts';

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

/** Drinks of all kinds together. */
export const drinksIn = (pack: readonly Stack[]): number => pack.reduce((n, s) => n + (GEAR.drinks.has(s.item) ? s.n : 0), 0);
/**
 * How many drinks the owner of this pack has room for. Only asked when something goes in. Whoever has more, because the waterskin is gone or the game is from before
 * there was a limit, keeps them and takes no more until there is room.
 */
export const mostDrinks = (owner: { pack: Stack[] }): number => (has(owner.pack, 'waterskin') ? GEAR.carries.waterskin : GEAR.carries.bare);

/** The only way into a player's own pack: up to its size, and to so many drinks. */
function put(pack: Stack[], item: ItemId, n: number, wear?: number, most = mostDrinks({ pack })): number {
  const k = GEAR.drinks.has(item) ? Math.min(n, Math.max(0, most - drinksIn(pack))) : n;
  return n - k + add(pack, limitWith(pack, item), item, k, wear);
}
/** Adds to a player's own pack. Returns how many did not fit. */
export const stow = (owner: { pack: Stack[] }, item: ItemId, n: number, wear?: number): number => put(owner.pack, item, n, wear);

/** What keeps one more of this out of the bag, or null if it fits. The drinks come first: with too many of those, a free place would not help. */
export function keepsOut(owner: { pack: Stack[] }, item: ItemId, wear?: number): Obstacle | null {
  const { pack } = owner;
  if (GEAR.drinks.has(item) && drinksIn(pack) >= mostDrinks(owner)) return has(pack, 'waterskin') ? 'enoughWater' : 'noWaterskin';
  return pack.length < limitWith(pack, item) || pack.some((s) => alike(s, item, wear) && s.n < ITEMS[item].stack) ? null : 'bagFull';
}
/** Whether there is room for at least one more. */
export const fits = (owner: { pack: Stack[] }, item: ItemId, wear?: number): boolean => keepsOut(owner, item, wear) === null;

/** Puts in whatever fits of many stacks, and leaves the rest in the list. First what brings room of its own, and what must not be lost. `took` hears how many of each went in. */
export function stowAll(owner: { pack: Stack[] }, stacks: Stack[], took: (s: Stack, n: number) => void = () => {}): void {
  const worth = ({ item }: Stack) => (item === 'satchel' ? 0 : ITEMS[item].required ? 1 : item === 'waterskin' ? 2 : 3);
  // A pack that could be carried just so stays in the order that its owner gave it.
  if (!owner.pack.length && stacks.length <= packSize({ pack: stacks }) && drinksIn(stacks) <= mostDrinks({ pack: stacks })) {
    owner.pack.push(...stacks.splice(0));
    for (const s of owner.pack) took(s, s.n);
    return;
  }
  stacks.sort((a, b) => worth(a) - worth(b));
  for (const s of stacks) {
    const rest = stow(owner, s.item, s.n, s.wear);
    took(s, s.n - rest);
    s.n = rest;
  }
  stacks.splice(0, stacks.length, ...stacks.filter((s) => s.n > 0));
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

/** Takes materials out and puts in what they become. Returns how many did not fit. A drink that is boiled or brewed is still one drink, so that works with too many of them as well. */
export function turnInto(owner: { pack: Stack[] }, used: Partial<Record<ItemId, number>>, item: ItemId, n: number): number {
  const { pack } = owner;
  const had = drinksIn(pack);
  for (const [id, k] of Object.entries(used) as [ItemId, number][]) remove(pack, id, k);
  return put(pack, item, n, undefined, Math.max(mostDrinks(owner), had));
}

/** Whether all of n would fit then. Changes nothing. */
export const fitsAfter = (owner: { pack: Stack[] }, used: Partial<Record<ItemId, number>>, item: ItemId, n: number): boolean => turnInto({ pack: owner.pack.map((s) => ({ ...s })) }, used, item, n) === 0;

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
