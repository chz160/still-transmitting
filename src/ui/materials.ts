import { ITEMS, type ItemId } from '../data/items.ts';
import { count } from '../sim/pack.ts';
import type { Stack } from '../sim/types.ts';
import { itemIcon } from './icons.ts';

/** More than this is as good as plenty, and would only take room. */
const PLENTY = 99;

/** What is there of each material and what it takes, as pictures and numbers. What is short is underlined as well as red. */
export const haveNeed = (pack: Stack[], needs: readonly { item: ItemId; n: number }[]): string =>
  needs.map(({ item, n }) => {
    const have = count(pack, item);
    return `<span class="${have < n ? 'short' : 'enough'}">${itemIcon(item)}${Math.min(PLENTY, have)}/${n}</span>`;
  }).join('');

/** The same for a screen reader. */
export const sayNeeds = (pack: Stack[], needs: readonly { item: ItemId; n: number }[]): string => needs.map(({ item, n }) => `${count(pack, item)} of ${n} ${ITEMS[item].name.toLowerCase()}`).join(', ');
