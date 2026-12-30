import { GEAR } from '../../data/gear.ts';
import { has } from '../pack.ts';
import type { Cause, Player } from '../types.ts';

/** What is worn works for as long as it is in the bag. The coat is in `needs.ts` and `weather.ts`, the satchel and the waterskin in `pack.ts`, the lantern in `light.ts`, and the mask in `hazards.ts`. */

/** The part of a blow that comes through what is worn. Padding helps against fists and tusks, not against what one breathes. */
export const softened = (p: Pick<Player, 'pack'>, by: Cause): number => ((by === 'kept' || by === 'boar') && has(p.pack, 'paddedVest') ? GEAR.vest : 1);
