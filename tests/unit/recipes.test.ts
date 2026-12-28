import { describe, expect, it } from 'vitest';
import type { ItemId } from '../../src/data/items.ts';
import { RECIPE_IDS } from '../../src/data/recipes.ts';
import { newGame } from '../../src/sim/newGame.ts';
import type { Sim } from '../../src/sim/sim.ts';
import { recipeList, recipeState } from '../../src/sim/systems/crafting.ts';
import { inOrder, useVerb, whyNot } from '../../src/ui/recipes.ts';

function carrying(...pack: [ItemId, number][]): Sim {
  const sim = newGame({ seed: 1, peaceful: true });
  sim.state.player.pack.push(...pack.map(([item, n]) => ({ item, n })));
  return sim;
}
const bench = (sim: Sim) => {
  const { area, x, y } = sim.state.player;
  sim.stations.push({ kind: 'workbench', area, x: x + 1, y });
  return sim;
};
const order = (sim: Sim) => inOrder(recipeList(sim));

describe('the order of the recipes', () => {
  it('is that of the design for someone with nothing', () => {
    const list = order(carrying());
    expect(list.slice(0, 5)).toEqual(['rope', 'club', 'stoneAxe', 'stonePick', 'spear']);
    expect([...list].sort()).toEqual([...RECIPE_IDS].sort());
  });

  it('puts first what can be made, then what only lacks its place, then what lacks least', () => {
    // Enough for a satchel but no bench, half a hide coat, and one wood short of a club.
    const list = order(carrying(['hide', 4], ['rope', 2], ['wood', 4]));
    expect(list[0]).toBe('waterskin');
    expect(list[1]).toBe('satchel');
    expect(list.indexOf('hideCoat')).toBeLessThan(list.indexOf('club'));
    expect(list.indexOf('club')).toBeLessThan(list.indexOf('stoneAxe'));
    expect(list.indexOf('stoneAxe')).toBeLessThan(list.indexOf('bandage'));
  });

  it('counts a station that is near', () => {
    expect(order(bench(carrying(['hide', 4], ['rope', 2]))).slice(0, 2)).toEqual(['waterskin', 'satchel']);
    expect(order(bench(carrying(['hide', 4], ['rope', 2])))).not.toEqual(order(carrying(['hide', 4], ['rope', 2], ['wood', 4])));
  });
});

describe('why something cannot be made', () => {
  const full: [ItemId, number][] = Array.from({ length: 12 }, () => ['stoneAxe', 1]);
  it('names what is missing and how much, then the place, then the full bag', () => {
    expect(whyNot(recipeState(carrying(['wood', 1], ['rope', 2]), 'stoneAxe'))).toBe('Missing: 3 wood, 6 stone');
    expect(whyNot(recipeState(carrying(['hide', 4], ['rope', 2]), 'satchel'))).toBe('Stand next to a workbench.');
    expect(whyNot(recipeState(carrying(...full, ['wood', 30], ['berries', 1]), 'club'))).toMatch(/bag is full/);
    expect(whyNot(recipeState(bench(carrying(['hide', 4], ['rope', 2])), 'satchel'))).toBeNull();
  });
});

it('food is eaten, drinks are drunk and bandages are used', () => {
  expect((['berries', 'stew', 'dirtyWater', 'herbTea', 'bandage'] as const).map(useVerb)).toEqual(['Eat', 'Eat', 'Drink', 'Drink', 'Use']);
});
