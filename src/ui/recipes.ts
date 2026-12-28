import { ITEMS, type ItemId } from '../data/items.ts';
import type { RecipeId, Station } from '../data/recipes.ts';
import type { RecipeState } from '../sim/systems/crafting.ts';

/** What the crafting list says and in which order. No page needed, so that it can be tested by itself. */

export const STATIONS: Record<Station, { name: string; where: string }> = {
  workbench: { name: 'Workbench', where: 'Stand next to a workbench.' },
  fire: { name: 'Fire', where: 'Stand next to a burning fire.' },
  dryingRack: { name: 'Drying rack', where: 'Stand next to a drying rack.' },
};

/** 0 can be made now. Up to 1 only the place or room is missing, and above that the share of the materials that is. */
function lack(r: RecipeState): number {
  if (r.ready) return 0;
  if (!r.missing.length) return 1;
  const need = r.needs.reduce((n, m) => n + m.need, 0);
  const missing = r.missing.reduce((n, m) => n + m.need - m.have, 0);
  return 1 + missing / need + (r.near ? 0 : 0.01);
}

/** What can be made first, then what lacks least. Where that is equal, the order of the design, which starts with what a new player needs. */
export const inOrder = (list: RecipeState[]): RecipeId[] =>
  list
    .map((r, i) => ({ id: r.id, i, lack: lack(r) }))
    .sort((a, b) => a.lack - b.lack || a.i - b.i)
    .map((r) => r.id);

/** Why it cannot be made now, or null if it can. One reason at a time: the one to deal with first. */
export function whyNot(r: RecipeState): string | null {
  if (r.missing.length) return `Missing: ${r.missing.map((m) => `${m.need - m.have} ${ITEMS[m.item].name.toLowerCase()}`).join(', ')}`;
  if (!r.near) return STATIONS[r.station!].where;
  return r.full ? 'Your bag is full. Drop something first.' : null;
}

/** The word on the button that uses it up. */
export function useVerb(item: ItemId): string {
  const { kind, use } = ITEMS[item];
  if (kind === 'medicine') return 'Use';
  return (use?.thirst ?? 0) > (use?.hunger ?? 0) ? 'Drink' : 'Eat';
}
