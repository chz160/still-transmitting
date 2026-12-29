import { ITEMS, type ItemId } from '../data/items.ts';
import type { RecipeId, Station } from '../data/recipes.ts';
import type { RecipeState } from '../sim/systems/crafting.ts';

/** What the crafting list says and in which order. No page needed, so that it can be tested by itself. */

export const STATIONS: Record<Station, { name: string; where: string }> = {
  workbench: { name: 'Workbench', where: 'Stand next to a workbench.' },
  fire: { name: 'Fire', where: 'Stand next to a burning fire.' },
  dryingRack: { name: 'Drying rack', where: 'Stand next to a drying rack.' },
};

/** Can be made now, and there is a use for it. */
export const worthMaking = (r: RecipeState): boolean => r.ready && !r.early;

/** 0 can be made now, and a little more if it would only be a second one of its kind. At 1 only the place or room is missing, and above that the share of the materials that is. */
function lack(r: RecipeState): number {
  if (r.ready) return r.owned && ITEMS[r.recipe.makes].stack === 1 ? 0.5 : 0;
  if (!r.missing.length) return 1;
  const need = r.needs.reduce((n, m) => n + m.need, 0);
  const missing = r.missing.reduce((n, m) => n + m.need - m.have, 0);
  return 1 + missing / need + (r.near ? 0 : 0.01);
}

/** Among those at the top of the list: it can be made, there is a use for it, and it is not a second one of its kind. */
export const firstChoice = (r: RecipeState): boolean => worthMaking(r) && lack(r) === 0;

/** Whether it belongs to a station that the player stands at. */
export const atStation = (r: RecipeState): boolean => r.station !== null && r.near;

/**
 * What belongs to a station in reach comes first, because that is what one goes there for. Several stations count as one. Within that, and then among the rest:
 * what can be made first, then what lacks least. What goes with something that is not there yet comes after that: no arrows before the bow. Where
 * all is equal, the order of the design, which starts with what a new player needs. `keep` stays with what can be made, although it no longer can.
 */
export function inOrder(list: RecipeState[], keep?: RecipeId): RecipeId[] {
  const place = (r: RecipeState): number => {
    const first = r.early ? list.find((o) => o.recipe.makes === r.recipe.goesWith) : undefined;
    const own = Math.max(lack(r), first ? lack(first) + 0.001 : 0);
    return r.id === keep ? Math.min(own, 0.9) : own;
  };
  return list
    .map((r, i) => ({ id: r.id, i, here: atStation(r) ? 0 : 1, at: place(r) }))
    .sort((a, b) => a.here - b.here || a.at - b.at || a.i - b.i)
    .map((r) => r.id);
}

/** Why it cannot be made now, or null if it can. One reason at a time: the one to deal with first. */
export function whyNot(r: RecipeState): string | null {
  if (r.missing.length) return `Missing: ${r.missing.map((m) => `${m.need - m.have} ${ITEMS[m.item].name.toLowerCase()}`).join(', ')}`;
  if (!r.near) return STATIONS[r.station!].where;
  if (r.full) return r.station === 'dryingRack' ? 'The rack is full for now.' : 'Your bag is full. Drop something first.';
  return null;
}

/** For tools that do their work without being held. Otherwise the button that takes them in hand looks like the way to use them. */
export function justCarry(item: ItemId): string {
  const { tool } = ITEMS[item];
  return tool?.chop ? 'To chop, just carry it.' : tool?.mine ? 'To mine, just carry it.' : '';
}

/** The word on the button that uses it up. */
export function useVerb(item: ItemId): string {
  const { kind, use } = ITEMS[item];
  if (kind === 'medicine') return 'Use';
  if (kind === 'gadget') return 'Throw';
  return (use?.thirst ?? 0) > (use?.hunger ?? 0) ? 'Drink' : 'Eat';
}
