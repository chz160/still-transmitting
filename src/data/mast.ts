import { BEACON } from './beacon.ts';
import type { Light, Spot } from './scenes.ts';

/** The mast of the beacon where a scene puts one up. In a file of its own, because the scenes that need it and the list of all scenes need each other otherwise. */

/** Where the lamps of the mast are when it stands at a place in its full size: `MAST_AT` and `MAST_LAMPS` in render/models/landmarks.ts. */
export const lampsOf = (x: number, up: number, z: number, size = 1) => [3.75, 7.25, 11].map((y) => [x - 1.5 * size, up + y * size, z - 0.5 * size] as const);
export const mastLamps = (at: readonly Spot[], power: Light['power'], size: number, from?: number): Light[] =>
  at.map((spot, i) => ({ id: i ? `beacon ${i}` : 'beacon', at: spot, color: BEACON.color, size, power, ...(from !== undefined && { from }) }));

/** The mast on the island as it is seen from the sea (`SETS.sea`). */
export const ISLE = { x: 46, z: 25, size: 0.62 };
