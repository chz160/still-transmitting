import type { ItemId } from '../../src/data/items.ts';
import type { Stage } from '../../src/data/warden.ts';
import { newGame } from '../../src/sim/newGame.ts';
import type { Sim } from '../../src/sim/sim.ts';
import { wardenOf } from '../../src/sim/systems/warden.ts';
import { putDown } from '../../src/sim/systems/ways.ts';
import type { Kept, Player } from '../../src/sim/types.ts';
import { getArea } from '../../src/sim/world/world.ts';
import { standAt } from './build.ts';

/** The last room of the Choir: where he stands, where she stands, and the relays. */
export const ROOM = { ...(getArea('choir').cave!.later as Record<'vale' | 'warden' | 'wayOut', { x: number; y: number }>), relays: getArea('choir').cave!.relays, /** In the room before it. */ outside: { x: 38.5, y: 34.5 } };

/** What somebody can have with them who has got that far. */
export const KITS = {
  spear: [['spear', 1], ['paddedVest', 1], ['bandage', 2]],
  bow: [['bow', 1], ['arrow', 20], ['arrow', 20], ['spear', 1], ['bandage', 2]],
  axe: [['stoneAxe', 1], ['bandage', 2]],
  machete: [['machete', 1], ['paddedVest', 1], ['poultice', 2]],
  fists: [],
} as const satisfies Record<string, readonly (readonly [ItemId, number])[]>;

/** A game in which the player stands in that room, so far from him, and nobody else is in the cave. */
export function inTheRoom({ seed = 1, kit = 'spear' as keyof typeof KITS, stage = 0 as Stage, at = [1, 5] as readonly [number, number], met = ['vale', 'warden'] as readonly ('vale' | 'warden')[] } = {}): Sim {
  const sim = newGame({ seed, area: 'island' });
  putDown(sim, 'choir', { x: ROOM.warden.x + at[0], y: ROOM.warden.y + at[1] }, -Math.PI / 2);
  Object.assign(sim.state, { kept: [], animals: [], finale: { ...sim.state.finale, stage, met: [...met] } });
  // All rooms are lit.
  sim.state.caves.choir!.rooms = 1023;
  const p = sim.state.player;
  p.pack = KITS[kit].map(([item, n]) => ({ item, n })) as Player['pack'];
  p.weapon = p.pack[0]?.item ?? null;
  standAt(sim, ROOM.warden.x + at[0], ROOM.warden.y + at[1]);
  return sim;
}

export function him(sim: Sim): Kept {
  const k = wardenOf(sim);
  if (!k) throw new Error('he is not there');
  return k;
}
