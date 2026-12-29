import { GEAR } from '../../data/gear.ts';
import { ITEMS, type Consumable, type ItemId } from '../../data/items.ts';
import { has } from '../pack.ts';
import type { Cause, Player } from '../types.ts';

/** What is worn works for as long as it is in the bag. The coat is in `needs.ts` and `weather.ts`, the satchel in `pack.ts`, the lantern in `light.ts`, and the mask in `hazards.ts`. */

/** What something that is eaten, drunk or put on gives to this player. A waterskin makes the most of a drink. */
export function gives(p: Pick<Player, 'pack'>, item: ItemId): Consumable {
  const use = ITEMS[item].use!;
  if (!use.thirst || !GEAR.drinks.has(item) || !has(p.pack, 'waterskin')) return use;
  return { ...use, thirst: Math.round(use.thirst * GEAR.waterskin) };
}

/** The part of a blow that comes through what is worn. Padding helps against fists and tusks, not against what one breathes. */
export const softened = (p: Pick<Player, 'pack'>, by: Cause): number => ((by === 'kept' || by === 'boar') && has(p.pack, 'paddedVest') ? GEAR.vest : 1);
