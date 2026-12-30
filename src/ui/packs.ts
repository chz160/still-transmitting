import type { Sim } from '../sim/sim.ts';
import type { LostPack } from '../sim/types.ts';
import { notTheirs } from '../sim/systems/ways.ts';

/** How one speaks of a pack that lies there, whoever left it. */

/** The first name, by which one speaks of somebody. */
export const firstOf = (name: string): string => name.split(' ')[0]!;

/** What somebody else has left there is not the player's. */
export function nameOfPack(sim: Sim, lost: LostPack): string {
  const { of } = notTheirs(sim, lost);
  return of === undefined ? 'Your pack' : of ? `${firstOf(of)}’s bag` : 'A bag';
}

export const things = (n: number): string => `${n} thing${n === 1 ? '' : 's'}`;

/** What a press does there. `opens` if there is no room for anything in it. */
export function packLabel(sim: Sim, lost: LostPack, opens: boolean): string {
  return `${opens ? 'Open' : 'Take'} ${lost.opened ? 'what is left' : sim.state.player.lost?.pack === lost.id ? 'your pack' : 'the bag'}`;
}
