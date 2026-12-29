import { describe, expect, it } from 'vitest';
import { TOOL_IDS, type ItemId } from '../../src/data/items.ts';
import { RECIPE_IDS } from '../../src/data/recipes.ts';
import { newGame } from '../../src/sim/newGame.ts';
import type { Sim } from '../../src/sim/sim.ts';
import { recipeList, recipeState } from '../../src/sim/systems/crafting.ts';
import { inOrder, justCarry, useVerb, whyNot, worthMaking } from '../../src/ui/recipes.ts';
import { bare, FIELD, raise, standAt } from '../helpers/build.ts';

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
    // All that is made at it goes before what hands can make (#104).
    expect(order(bench(carrying(['hide', 4], ['rope', 2]))).slice(0, 5)).toEqual(['satchel', 'hideCoat', 'paddedVest', 'poultice', 'waterskin']);
    expect(order(bench(carrying(['hide', 4], ['rope', 2])))).not.toEqual(order(carrying(['hide', 4], ['rope', 2], ['wood', 4])));
  });

  it('keeps arrows behind the bow until there is one, although they can be made', () => {
    const some: [ItemId, number][] = [['wood', 2], ['stone', 1], ['feather', 2]];
    const list = order(carrying(...some));
    expect(list.indexOf('arrows')).toBe(list.indexOf('bow') + 1);
    expect(list.indexOf('arrows')).toBeGreaterThan(list.indexOf('club'));
    const early = recipeState(carrying(...some), 'arrows');
    expect([early.ready, early.early, worthMaking(early)]).toEqual([true, true, false]);
    // Also with everything for the bow at hand, and with more than enough for the arrows.
    const both = order(carrying(['wood', 30], ['stone', 9], ['feather', 9], ['resin', 9], ['rope', 9]));
    expect(both.indexOf('arrows')).toBeGreaterThan(both.indexOf('bow'));
    expect(order(carrying(...some, ['bow', 1]))[0]).toBe('arrows');
    expect(worthMaking(recipeState(carrying(...some, ['bow', 1]), 'arrows'))).toBe(true);
  });

  it('puts a second tool of the same kind behind what else can be made', () => {
    const things: [ItemId, number][] = [['wood', 30], ['fibre', 9], ['leaves', 9]];
    expect(order(carrying(...things)).slice(0, 3)).toEqual(['rope', 'club', 'bandage']);
    expect(order(carrying(...things, ['club', 1])).slice(0, 3)).toEqual(['rope', 'bandage', 'club']);
    // More of what stacks is no second one.
    expect(order(carrying(...things, ['rope', 1])).slice(0, 3)).toEqual(['rope', 'club', 'bandage']);
  });

  it('keeps what was just made next to what can be made, though its materials are gone', () => {
    const list = recipeList(carrying(['wood', 4], ['stone', 6], ['rope', 2]));
    const last = inOrder(list).at(-1)!;
    expect(inOrder(list, last).slice(0, 2)).toEqual(['stoneAxe', last]);
    expect(inOrder(list, last).filter((id) => id !== last)).toEqual(inOrder(list).filter((id) => id !== last));
    expect(inOrder(list, 'stoneAxe')).toEqual(inOrder(list));
  });
});

describe('the order at a station', () => {
  const FIRE = ['cookedMeat', 'cleanWater', 'herbTea', 'stew'];
  const BENCH = ['poultice', 'hideCoat', 'paddedVest', 'satchel'];
  const EARLY: [ItemId, number][] = [['wood', 9], ['stone', 9], ['fibre', 9], ['leaves', 6], ['rope', 2], ['hide', 5], ['rawMeat', 1], ['dirtyWater', 2], ['herbs', 1]];
  const fire = (sim: Sim) => {
    const { area, x, y } = sim.state.player;
    sim.lamps.push({ kind: 'campfire', area, x: x + 1, y });
    return sim;
  };
  const rack = (sim: Sim) => {
    const { area, x, y } = sim.state.player;
    sim.stations.push({ kind: 'dryingRack', area, x: x - 1, y });
    return sim;
  };

  it('puts what belongs to it first: what can be made, then what lacks least', () => {
    // Water and one herb go a long way for stew, and only half of the herbs for tea.
    expect(order(fire(carrying(...EARLY))).slice(0, 4)).toEqual(['cookedMeat', 'cleanWater', 'stew', 'herbTea']);
    expect(order(bench(carrying(...EARLY))).slice(0, 4)).toEqual(['hideCoat', 'satchel', 'paddedVest', 'poultice']);
    expect(order(rack(carrying(...EARLY)))[0]).toBe('driedMeat');
    // Also with nothing at all for it, so that one sees what to collect.
    expect(order(fire(carrying(['wood', 9], ['fibre', 9]))).slice(0, 5)).toEqual([...FIRE, 'rope']);
  });

  it('leaves the rest in the order that it has away from there', () => {
    const away = order(carrying(...EARLY));
    for (const [at, own] of [[fire, FIRE], [bench, BENCH], [rack, ['driedMeat']]] as const) {
      const list = order(at(carrying(...EARLY)));
      expect(new Set(list.slice(0, own.length))).toEqual(new Set(own));
      expect(list.slice(own.length)).toEqual(away.filter((id) => !(own as readonly string[]).includes(id)));
    }
    expect(away.slice(0, 5)).toEqual(['rope', 'club', 'stoneAxe', 'stonePick', 'spear']);
  });

  it('takes several stations for one', () => {
    const list = order(rack(bench(fire(carrying(...EARLY)))));
    expect(list.slice(0, 5)).toEqual(['hideCoat', 'satchel', 'cookedMeat', 'cleanWater', 'driedMeat']);
    expect(new Set(list.slice(0, 9))).toEqual(new Set([...FIRE, ...BENCH, 'driedMeat']));
  });

  it('keeps what was just made next to what can be made there, though it was the last of the meat', () => {
    const sim = fire(carrying(['dirtyWater', 2], ['fibre', 9]));
    expect(inOrder(recipeList(sim), 'cookedMeat').slice(0, 2)).toEqual(['cleanWater', 'cookedMeat']);
    // Something from elsewhere does not get in among them.
    expect(inOrder(recipeList(sim), 'stoneAxe').slice(4, 6)).toEqual(['rope', 'stoneAxe']);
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

it('a full rack is not called a full bag', () => {
  const sim = carrying(['rawMeat', 2]);
  standAt(bare(sim), FIELD.x - 0.5, FIELD.y + 0.5);
  const rack = raise(sim, 'dryingRack', FIELD.x, FIELD.y);
  rack.hung = [99, 99, 99];
  expect(whyNot(recipeState(sim, 'driedMeat'))).toBe('The rack is full for now.');
  rack.hung.pop();
  expect(whyNot(recipeState(sim, 'driedMeat'))).toBeNull();
});

it('only what works from the bag is said to', () => {
  expect(TOOL_IDS.filter((id) => justCarry(id))).toEqual(['stoneAxe', 'stonePick', 'machete', 'steelPick']);
  expect([justCarry('stoneAxe'), justCarry('stonePick'), justCarry('spear'), justCarry('rope')]).toEqual(['To chop, just carry it.', 'To mine, just carry it.', '', '']);
});

it('food is eaten, drinks are drunk and bandages are used', () => {
  expect((['berries', 'stew', 'dirtyWater', 'herbTea', 'bandage'] as const).map(useVerb)).toEqual(['Eat', 'Eat', 'Drink', 'Drink', 'Use']);
});
