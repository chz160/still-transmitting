import { describe, expect, it } from 'vitest';
import { newGame } from '../../src/sim/newGame.ts';
import { hashState } from '../../src/sim/save.ts';
import { applyNow } from '../../src/sim/systems/commands.ts';
import { idleInput, type Command } from '../../src/sim/types.ts';

const start = () => {
  const sim = newGame({ seed: 7 });
  sim.state.player.pack.push({ item: 'fibre', n: 20 }, { item: 'spear', n: 1 }, { item: 'berries', n: 4 }, { item: 'torch', n: 1, wear: 20 }, { item: 'torch', n: 1 });
  for (let i = 0; i < 30; i++) sim.step(idleInput());
  return sim;
};
const commands: Command[] = [
  { type: 'craft', recipe: 'rope' }, { type: 'craft', recipe: 'rope' }, { type: 'equip', item: 'spear' }, { type: 'setQuick', item: 'berries' },
  { type: 'move', from: 3, to: 9 }, { type: 'drop', item: 'torch', count: 1 }, { type: 'use', item: 'berries' },
];

describe('commands while the game is paused', () => {
  it('take no time and move nobody', () => {
    const sim = start();
    const { tick, kept, player } = structuredClone(sim.state);
    const events = commands.flatMap((c) => applyNow(sim, [c]));
    expect(events.filter((e) => e.type === 'crafted')).toHaveLength(2);
    expect([sim.state.tick, sim.state.kept]).toEqual([tick, kept]);
    const p = sim.state.player;
    expect([p.x, p.y, p.needs, p.stamina]).toEqual([player.x, player.y, player.needs, player.stamina]);
    expect([p.weapon, p.quick, p.wants]).toEqual(['spear', 'berries', 'berries']);
    // The burning one was moved to the end and dropped with its wear. The fresh one stays.
    expect(sim.state.drops).toMatchObject([{ item: 'torch', n: 1, wear: 20 }]);
    expect(p.pack.find((s) => s.item === 'torch')).toEqual({ item: 'torch', n: 1 });
  });

  it('leave the same game as if they had come with the next tick', () => {
    const [paused, live] = [start(), start()];
    for (const c of commands) applyNow(paused, [c]);
    paused.step(idleInput());
    live.step({ ...idleInput(), commands });
    expect(hashState(paused.state)).toBe(hashState(live.state));
  });
});
