import { describe, expect, it } from 'vitest';
import { ANIMAL_KINDS, ANIMALS } from '../../src/data/animals.ts';
import { CAVES } from '../../src/data/caves.ts';
import { ITEM_IDS, ITEMS, TOOL_IDS, type ItemId } from '../../src/data/items.ts';
import { NODES, type NodeKind } from '../../src/data/nodes.ts';
import { AWAITED, RECIPE_IDS, RECIPES, STATION_REACH, type RecipeId, type Station } from '../../src/data/recipes.ts';
import { newGame } from '../../src/sim/newGame.ts';
import { add, count } from '../../src/sim/pack.ts';
import { cloneState, hashState } from '../../src/sim/save.ts';
import type { Sim } from '../../src/sim/sim.ts';
import { spawnAnimal } from '../../src/sim/systems/animals.ts';
import { craft, recipeList, recipeState } from '../../src/sim/systems/crafting.ts';
import type { Command } from '../../src/sim/types.ts';
import { hurtStructure } from '../../src/sim/systems/structures.ts';
import { bare, FIELD, raise, standAt } from '../helpers/build.ts';
import { Forager } from '../helpers/forage.ts';
import { run } from '../helpers/inputs.ts';

const peaceful = (seed = 1) => newGame({ seed, peaceful: true });
const send = (sim: Sim, ...commands: Command[]) => run(sim, 1 / 30, { commands });
const pack = (sim: Sim, of: Partial<Record<ItemId, number>>) => {
  for (const [item, n] of Object.entries(of) as [ItemId, number][]) add(sim.state.player.pack, 20, item, n);
};

/** Puts a finished station near the player. Structures do this from #13 on. */
function station(sim: Sim, kind: Station, away = 1): void {
  const p = sim.state.player;
  if (kind === 'fire') sim.lamps.push({ kind: 'campfire', area: p.area, x: p.x + away, y: p.y });
  else sim.stations.push({ kind, area: p.area, x: p.x + away, y: p.y });
}

/** GAME_DESIGN section 9, word for word. Not read from the data, which is what is tested. */
const DESIGN: Record<'hand' | Station, RecipeId[]> = {
  hand: ['rope', 'club', 'stoneAxe', 'stonePick', 'spear', 'bow', 'arrows', 'torch', 'bandage', 'waterskin', 'decoy'],
  workbench: ['poultice', 'hideCoat', 'paddedVest', 'satchel'],
  fire: ['cookedMeat', 'cleanWater', 'herbTea', 'stew'],
  dryingRack: ['driedMeat'],
};

describe('the data', () => {
  it('has the ten tools and exactly the twenty recipes of the design, each at its station', () => {
    expect(TOOL_IDS.map((id) => ITEMS[id].name)).toEqual(['Driftwood club', 'Stone axe', 'Stone pick', 'Spear', 'Bow', 'Torch', 'Machete', 'Steel pick', 'Lantern', 'Filter mask']);
    expect(TOOL_IDS.map((id) => ITEMS[id].tool!.damage)).toEqual([14, 16, 12, 22, 26, 8, 30, 24, 0, 0]);
    expect(RECIPE_IDS).toHaveLength(20);
    for (const [at, ids] of Object.entries(DESIGN)) expect(RECIPE_IDS.filter((id) => (RECIPES[id].station ?? 'hand') === at), at).toEqual(ids);
    expect(RECIPES.arrows.n).toBe(5);
    expect([ITEMS.machete, ITEMS.lantern, ITEMS.steelPick, ITEMS.filterMask, ITEMS.modulator].every((i) => i.required)).toBe(true);
  });

  it('has every item of the design, in stacks of 30 for resources and 10 for food', () => {
    expect(ITEM_IDS).toHaveLength(38);
    expect(ITEM_IDS.filter((id) => ITEMS[id].kind === 'resource')).toEqual(['wood', 'stone', 'fibre', 'leaves', 'resin', 'hide', 'feather', 'scrap', 'rope']);
    expect(ITEM_IDS.filter((id) => ITEMS[id].kind === 'food')).toEqual(['berries', 'rawMeat', 'cookedMeat', 'driedMeat', 'dirtyWater', 'cleanWater', 'herbTea', 'stew', 'herbs', 'ration']);
    for (const id of ITEM_IDS) {
      if (ITEMS[id].kind === 'resource') expect(ITEMS[id].stack).toBe(30);
      if (ITEMS[id].kind === 'food') expect(ITEMS[id].stack).toBe(10);
    }
  });
});

describe('where things come from', () => {
  const map = peaceful().area;
  const standing = [...new Set(map.nodes.map((n) => n.kind))] as NodeKind[];
  // And what lies in the caves.
  const given = new Set<ItemId>([...Object.values(CAVES).flatMap((c) => Object.values(c.gear)), ...ANIMAL_KINDS.flatMap((k) => ANIMALS[k].drops.map((d) => d.item)), ...standing.flatMap((k) => NODES[k].drops.map((d) => d.item)), ...(map.fresh.some((f) => f) ? (['dirtyWater'] as const) : [])]);

  it('every item has a source on this map, or is a named exception with the issue that brings one', () => {
    for (const id of ITEM_IDS) {
      const got = given.has(id) || RECIPE_IDS.some((r) => RECIPES[r].makes === id);
      expect(got !== !!AWAITED[id], `${id}: ${got ? 'has a source, so it must not be listed in AWAITED' : 'comes from nowhere'}`).toBe(true);
    }
    // Grows shorter with each of these issues, never longer.
    expect(Object.fromEntries(Object.entries(AWAITED).map(([id, a]) => [id, a.issue]))).toEqual({
      steelPick: 25, filterMask: 25, modulator: 25,
    });
  });

  it('every one of the twenty recipes can be made by a player who starts with nothing, and gathers and hunts for it all', () => {
    for (const id of RECIPE_IDS) {
      const f = new Forager(peaceful(3));
      // The small map has no animals of its own. On the island they are where the design says, which the tests of animals look at.
      for (const [x, y] of [[20, 24], [36, 26], [26, 36], [38, 38]] as const) spawnAnimal(f.sim, 'deer', x + 0.5, y + 0.5);
      expect(f.sim.state.player.pack).toEqual([]);
      for (const kind of ['workbench', 'fire', 'dryingRack'] as const) stations(f.sim, kind);
      f.make(id);
      expect(f.have(RECIPES[id].makes), id).toBe(RECIPES[id].n);
      // Nothing was handed over because it has no source yet.
      expect([...f.given], id).toEqual([]);
    }
  });

  it('a stone axe is some work, but not much', () => {
    // A person looks around, reads and learns the buttons as well, so for them it is a few times this.
    const time = (seed: number, eyes?: number) => {
      const f = new Forager(peaceful(seed), eyes);
      f.make('stoneAxe');
      return f.sim.seconds;
    };
    const times = [1, 2, 3, 4, 5, 6].map((seed) => ({ knows: time(seed), looks: time(seed, 7) }));
    console.log('seconds to a stone axe, knowing the map / seeing 7 m:', times.map((t) => `${t.knows.toFixed(0)}/${t.looks.toFixed(0)}`).join(' '));
    for (const t of times) {
      expect(t.knows).toBeGreaterThan(12);
      expect(t.looks).toBeGreaterThan(25);
      expect(t.looks).toBeLessThan(120);
    }
  });

  /** A station wherever the player is, all over the map. */
  function stations(sim: Sim, kind: Station): void {
    const { player: p } = sim.state;
    for (let y = 1; y < sim.area.h; y += 3) {
      for (let x = 1; x < sim.area.w; x += 3) {
        if (kind === 'fire') sim.lamps.push({ kind: 'campfire', area: p.area, x, y });
        else sim.stations.push({ kind, area: p.area, x, y });
      }
    }
  }
});

describe('crafting', () => {
  it('takes exactly the materials and gives the result, and says so', () => {
    const sim = peaceful();
    const p = sim.state.player;
    pack(sim, { wood: 8, stone: 7, rope: 3 });
    send(sim, { type: 'craft', recipe: 'stoneAxe' });
    expect(sim.events).toContainEqual({ type: 'crafted', item: 'stoneAxe', n: 1 });
    expect([count(p.pack, 'wood'), count(p.pack, 'stone'), count(p.pack, 'rope'), count(p.pack, 'stoneAxe')]).toEqual([4, 1, 1, 1]);
    // The choice of a weapon stays with the player.
    expect(p.weapon).toBeNull();
    pack(sim, { feather: 2 });
    send(sim, { type: 'craft', recipe: 'arrows' });
    expect(count(p.pack, 'arrow')).toBe(5);
  });

  it('does nothing at all without enough of everything, and tells what is missing', () => {
    const sim = peaceful();
    pack(sim, { wood: 4, stone: 1, rope: 2 });
    const before = cloneState(sim.state).player.pack;
    expect(recipeState(sim, 'stoneAxe')).toMatchObject({ missing: [{ item: 'stone', need: 6, have: 1 }], station: null, near: true, full: false, ready: false });
    send(sim, { type: 'craft', recipe: 'stoneAxe' });
    expect(sim.state.player.pack).toEqual(before);
    expect(sim.events.filter((e) => e.type === 'crafted' || e.type === 'refused')).toEqual([]);
  });

  it.each(RECIPE_IDS.filter((id) => RECIPES[id].station))('%s needs its station near, finished and in the same place', (id) => {
    const { station: kind, needs, makes } = RECIPES[id];
    const others = (['workbench', 'fire', 'dryingRack'] as const).filter((k) => k !== kind);
    const tries: [string, (sim: Sim) => void, boolean][] = [
      ['nothing', () => {}, false],
      ['the other two', (s) => others.forEach((k) => station(s, k)), false],
      ['too far', (s) => station(s, kind!, STATION_REACH + 0.2), false],
      ['another area', (s) => (station(s, kind!), [...s.lamps, ...s.stations].forEach((o) => (o.area = 'tidewell'))), false],
      ['a torch, which is no fire', (s) => s.lamps.push({ kind: 'standingTorch', area: 'test', x: s.state.player.x, y: s.state.player.y }), false],
      ['near', (s) => station(s, kind!, STATION_REACH - 0.2), true],
    ];
    for (const [name, set, works] of tries) {
      const sim = peaceful();
      pack(sim, needs);
      set(sim);
      expect(recipeState(sim, id), name).toMatchObject({ station: kind, near: works, missing: [], ready: works });
      send(sim, { type: 'craft', recipe: id });
      expect(count(sim.state.player.pack, makes), name).toBe(works ? 1 : 0);
    }
  });

  it('with a full bag either has room once the materials are gone, or changes nothing and says why', () => {
    const sim = peaceful();
    const p = sim.state.player;
    // The last four fibres free a place for the rope.
    p.pack.push(...Array.from({ length: 13 }, () => ({ item: 'stone' as const, n: 30 })), { item: 'fibre', n: 4 });
    send(sim, { type: 'craft', recipe: 'rope' });
    expect(p.pack.at(-1)).toEqual({ item: 'rope', n: 1 });
    p.pack.pop();
    p.pack.push({ item: 'fibre', n: 5 });
    const before = structuredClone(p.pack);
    expect(recipeState(sim, 'rope')).toMatchObject({ full: true, missing: [], ready: false });
    send(sim, { type: 'craft', recipe: 'rope' });
    expect(sim.events).toContainEqual({ type: 'refused', why: 'bagFull' });
    expect(p.pack).toEqual(before);
    expect(sim.state.drops).toEqual([]);
  });

  it('a satchel makes its own room, and what no longer fits falls out when it is put down', () => {
    const sim = peaceful();
    const p = sim.state.player;
    station(sim, 'workbench');
    p.pack.push({ item: 'modulator', n: 1 }, ...Array.from({ length: 11 }, () => ({ item: 'stone' as const, n: 30 })), { item: 'hide', n: 5 }, { item: 'rope', n: 3 });
    expect(craft(sim, 'satchel')).toBe(true);
    expect(p.pack).toHaveLength(15);
    for (let i = 0; i < 9; i++) add(p.pack, 20, 'wood', 30);
    expect(p.pack).toHaveLength(20);
    const all = (item: ItemId) => count(p.pack, item) + sim.state.drops.filter((d) => d.item === item).reduce((n, d) => n + d.n, 0);
    const had = ITEM_IDS.map(all);
    send(sim, { type: 'move', from: 0, to: 99 }, { type: 'drop', item: 'satchel', count: 1 });
    expect(p.pack).toHaveLength(14);
    expect(ITEM_IDS.map(all)).toEqual(had);
    // Key gear stays, even from the last place.
    expect(count(p.pack, 'modulator')).toBe(1);
  });

  it('goes by the real pieces that stand nearby, for as long as they stand and burn', () => {
    for (const [kind, recipe] of [['workbench', 'satchel'], ['campfire', 'cleanWater'], ['dryingRack', 'driedMeat']] as const) {
      const sim = bare(peaceful());
      pack(sim, { hide: 4, rope: 2, dirtyWater: 2, rawMeat: 2 });
      standAt(sim, FIELD.x - 0.5, FIELD.y + 0.5);
      const near = () => [recipeState(sim, recipe).near, recipeState(sim, recipe).ready];
      expect(near(), kind).toEqual([false, false]);
      const s = raise(sim, kind, FIELD.x, FIELD.y);
      expect(near(), kind).toEqual([true, true]);
      // One step too far, and back.
      standAt(sim, FIELD.x + 0.5 - STATION_REACH - 0.1, FIELD.y + 0.5);
      expect(near(), kind).toEqual([false, false]);
      standAt(sim, FIELD.x - 0.5, FIELD.y + 0.5);
      if (kind === 'campfire') {
        run(sim, 89);
        expect(near(), kind).toEqual([true, true]);
        run(sim, 2);
        expect(near(), 'burned out').toEqual([false, false]);
        s.burns = sim.state.tick + 900;
        sim.base.refresh();
        expect(near(), 'lit again').toEqual([true, true]);
      }
      hurtStructure(sim, s, 9999);
      expect(near(), `${kind} broken`).toEqual([false, false]);
      const before = JSON.stringify(sim.state.player.pack);
      expect(craft(sim, recipe)).toBe(false);
      expect(JSON.stringify(sim.state.player.pack)).toBe(before);
    }
  });

  it('knows how many there are already, and that arrows go with a bow', () => {
    const sim = peaceful();
    pack(sim, { rope: 7 });
    expect([recipeState(sim, 'rope').owned, recipeState(sim, 'club').owned]).toEqual([7, 0]);
    expect(recipeList(sim).filter((r) => r.early).map((r) => r.id)).toEqual(['arrows']);
    pack(sim, { bow: 1 });
    expect(recipeList(sim).filter((r) => r.early)).toEqual([]);
  });

  it('lists every recipe without changing anything', () => {
    const sim = peaceful();
    pack(sim, { wood: 10, fibre: 10, hide: 9 });
    const before = hashState(sim.state);
    const list = recipeList(sim);
    expect(hashState(sim.state)).toBe(before);
    expect(list.map((r) => r.id)).toEqual(RECIPE_IDS);
    expect(list.filter((r) => r.ready).map((r) => r.id)).toEqual(['rope', 'club']);
    expect(list.find((r) => r.id === 'hideCoat')).toMatchObject({ station: 'workbench', near: false, missing: [{ item: 'rope', need: 2, have: 0 }] });
    // What it promises is what the command does.
    for (const r of list) {
      const copy = peaceful();
      pack(copy, { wood: 10, fibre: 10, hide: 9 });
      expect(craft(copy, r.id), r.id).toBe(r.ready);
    }
  });
});
