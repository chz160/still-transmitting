import { Bot } from '../../src/bot/bot.ts';
import type { Ears } from '../../src/bot/view.ts';
import { CAPTURE } from '../../src/data/caves.ts';
import { newGame } from '../../src/sim/newGame.ts';
import type { Sim } from '../../src/sim/sim.ts';
import { defeat } from '../../src/sim/systems/needs.ts';
import { idleInput, type AreaId, type Cause, type Player, type SimEvent } from '../../src/sim/types.ts';

/** What somebody carries who has got by for a while: every place in the bag is taken. */
export const FULL_PACK: Player['pack'] = [
  { item: 'stoneAxe', n: 1 }, { item: 'spear', n: 1 }, { item: 'torch', n: 1, wear: 77.25 }, { item: 'wood', n: 30 }, { item: 'stone', n: 18 }, { item: 'fibre', n: 20 },
  { item: 'berries', n: 7 }, { item: 'bandage', n: 2 }, { item: 'cookedMeat', n: 3 }, { item: 'cleanWater', n: 3 }, { item: 'rope', n: 2 }, { item: 'leaves', n: 14 },
];

export const armed = (sim: Sim): Sim => {
  Object.assign(sim.state.player, { pack: structuredClone(FULL_PACK), weapon: 'spear', quick: 'berries' });
  return sim;
};

/** Steps until the player wakes in the cell, and gives back everything that happened on the way. */
export function untilCell(sim: Sim, input = idleInput()): SimEvent[] {
  const all: SimEvent[] = [];
  for (let i = 0; i < (CAPTURE.fall + 1) * 30; i++) {
    sim.step(input);
    all.push(...sim.events);
    if (sim.events.some((e) => e.type === 'captured')) return all;
  }
  throw new Error('nobody was taken to the cell');
}

/** A game in which the player has just woken in the cell. */
export function captive({ seed = 1, area = 'island' as AreaId, cause = 'kept' as Cause, pack = true } = {}): Sim {
  const sim = newGame({ seed, area, peaceful: true });
  if (pack) armed(sim);
  defeat(sim, cause);
  untilCell(sim);
  return sim;
}

/** Lets the bot play from here until it is on the island again or `max` seconds are over. Returns the seconds that it took, or -1. */
export function breakOut(sim: Sim, seed: number, { ears = [] as Ears[], max = 300, log }: { ears?: Ears[]; max?: number; log?: (line: string) => void } = {}): { seconds: number; bot: Bot } {
  const bot = new Bot({ seed, ears, ...(log && { log }) });
  for (let i = 0; i < max * 30; i++) {
    sim.step(bot.think(sim));
    if (!sim.area.cave) return { seconds: i / 30, bot };
  }
  return { seconds: -1, bot };
}
