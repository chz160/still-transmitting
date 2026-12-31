import { describe, expect, it } from 'vitest';
import { GEAR } from '../../src/data/gear.ts';
import { FISTS, ITEM_IDS, ITEMS, WEAPON_IDS, type ItemId } from '../../src/data/items.ts';
import { TIME } from '../../src/data/light.ts';
import { NEEDS, WARMTH } from '../../src/data/needs.ts';
import { NOISE } from '../../src/data/noise.ts';
import type { Barrier } from '../../src/data/places.ts';
import { RECIPE_IDS, RECIPES } from '../../src/data/recipes.ts';
import { FIRE, POLE, STRUCTURES } from '../../src/data/structures.ts';
import { newGame } from '../../src/sim/newGame.ts';
import { count, keyTo, mostDrinks, PACK_STACKS, packSize } from '../../src/sim/pack.ts';
import type { Sim } from '../../src/sim/sim.ts';
import { bestTool, readyWeapon, weaponStats } from '../../src/sim/systems/context.ts';
import { canChoose } from '../../src/sim/systems/ending.ts';
import { softened } from '../../src/sim/systems/gear.ts';
import { spawnKept } from '../../src/sim/systems/kept.ts';
import { ownLight, sightRadius } from '../../src/sim/systems/light.ts';
import { surroundings, warmthTarget } from '../../src/sim/systems/needs.ts';
import { hurtPlayer, quickItem } from '../../src/sim/systems/player.ts';
import { rainedOn, setWeather } from '../../src/sim/systems/weather.ts';
import type { Cause, Command } from '../../src/sim/types.ts';
import { bare, FIELD, standAt } from '../helpers/build.ts';
import { inTheRoom } from '../helpers/chamber.ts';
import { run, until } from '../helpers/inputs.ts';

/** On an open field, with this in the bag. */
function field(...items: ItemId[]): Sim {
  const sim = bare(newGame({ seed: 1, peaceful: true }));
  sim.state.animals.length = 0;
  standAt(sim, FIELD.x, FIELD.y);
  sim.state.player.pack = items.map((item) => ({ item, n: 1 }));
  return sim;
}
const send = (sim: Sim, ...commands: Command[]) => run(sim, 1 / 30, { commands });

/** Health lost to a blow of 20 by somebody who carries these. */
function blow(by: Cause, ...items: ItemId[]): number {
  const sim = field(...items);
  hurtPlayer(sim, 20, 1, 0, by);
  return 100 - sim.state.player.hp;
}

/** What changes for somebody hungry, cold, hurt and out of breath who uses one of it. */
function used(item: ItemId, ...worn: ItemId[]): Record<'hunger' | 'thirst' | 'warmth' | 'hp' | 'stamina' | 'decoys', number> {
  const measure = (use: boolean) => {
    const sim = field(item, ...worn);
    const p = sim.state.player;
    Object.assign(p.needs, { hunger: 30, thirst: 30, warmth: 30 });
    Object.assign(p, { hp: 30, stamina: 5 });
    if (use) send(sim, { type: 'use', item });
    run(sim, 2);
    return { ...p.needs, hp: p.hp, stamina: p.stamina, decoys: sim.state.decoys.length };
  };
  const [a, b] = [measure(true), measure(false)];
  return Object.fromEntries(Object.keys(a).map((k) => [k, Math.round(a[k as 'hp'] - b[k as 'hp'])])) as ReturnType<typeof used>;
}

/**
 * Everything in the game that a thing in the bag can make a difference to. Each gives a value for somebody with an empty bag and for somebody who has it, and an item has an effect if one of
 * these differs. Whoever adds an item with a new kind of effect adds that here; whoever adds one that does nothing is told so.
 */
const EFFECTS: Record<string, (item: ItemId | null) => unknown> = {
  'softens a blow': (item) => blow('kept', ...(item ? [item] : [])),
  'keeps warm': (item) => warmthTarget(surroundings(night(item))),
  'keeps dry': (item) => {
    const sim = field(...(item ? [item] : []));
    setWeather(sim, 'rain');
    return rainedOn(sim);
  },
  'makes room': (item) => packSize({ pack: item ? [{ item, n: 1 }] : [] }),
  'gives light': (item) => Math.round(sightRadius(night(item, true))),
  'makes room for drinks': (item) => mostDrinks({ pack: item ? [{ item, n: 1 }] : [] }),
  'is a weapon': (item) => weaponStats(item && WEAPON_IDS.includes(item) ? item : null),
  'fells trees': (item) => bestTool(field(...(item ? [item] : [])).state.player, 'chop').power,
  'breaks rock': (item) => bestTool(field(...(item ? [item] : [])).state.player, 'mine').power,
  'opens a way': (item) => (['growth', 'rubble', 'spores'] as Barrier[]).filter((b) => keyTo(item ? [{ item, n: 1 }] : [], b)),
  'is shot': (item) => {
    const sim = field('bow', ...(item ? [item] : []));
    sim.state.player.weapon = 'bow';
    return readyWeapon(sim.state.player);
  },
};
function night(item: ItemId | null, held = false): Sim {
  const sim = field(...(item ? [item] : []));
  sim.state.tick = Math.round(((TIME.duskStarts + TIME.day) / 2 - TIME.start) * 30);
  if (held && item && WEAPON_IDS.includes(item)) sim.state.player.weapon = item;
  return sim;
}

/** Whether it opens the choice at the root that nobody has without it. */
function fits(item: ItemId): boolean {
  const sim = inTheRoom({ kit: 'fists', stage: 4 });
  const { x, y } = sim.area.cave!.decor.find((d) => d.kind === 'heart')!;
  standAt(sim, x + 2.3, y);
  const before = canChoose(sim, 'transmit');
  sim.state.player.pack = [{ item, n: 1 }];
  return !before && canChoose(sim, 'transmit');
}

/** What an item is good for: what it is put into, what comes of using it, and what it changes for whoever carries it. */
function goodFor(item: ItemId): string[] {
  const out: string[] = [];
  if (RECIPE_IDS.some((r) => RECIPES[r].needs[item])) out.push('goes into other things');
  if (Object.values(STRUCTURES).some((s) => s.cost[item])) out.push('is built with');
  if (([FIRE.fuel, POLE.fuel] as ItemId[]).includes(item)) out.push('burns');
  if (ITEMS[item].use && Object.values(used(item)).some((v) => v !== 0)) out.push('is used');
  if (fits(item)) out.push('gives the beacon its voice');
  for (const [name, of] of Object.entries(EFFECTS)) if (JSON.stringify(of(item)) !== JSON.stringify(of(null))) out.push(name);
  return out;
}

/** What has no use until another issue brings it. An entry goes when that is done: the test fails if it is good for something by then. */
const WAITS: Partial<Record<ItemId, { for: string; issue: number }>> = {};

describe('no item is there for nothing', () => {
  it.each(ITEM_IDS.map((id) => [id]))('%s is good for something, or is a named exception with the issue that brings its use', (id) => {
    const good = goodFor(id);
    expect(good.length > 0, `${id}: ${good.length ? `${good.join(', ')}, so it must not be listed in WAITS` : 'does nothing'}`).toBe(!WAITS[id]);
  });

  it('and a new one that did nothing would be found', () => {
    const bauble = 'bauble' as ItemId;
    ITEMS[bauble] = { name: 'Bauble', kind: 'worn', stack: 1, about: 'It shines.' };
    try {
      expect(goodFor(bauble)).toEqual([]);
    } finally {
      delete (ITEMS as Partial<typeof ITEMS>)[bauble];
    }
  });
});

const goesInto = (item: ItemId) => [...RECIPE_IDS.filter((r) => RECIPES[r].needs[item]), ...Object.entries(STRUCTURES).filter(([, s]) => s.cost[item]).map(([k]) => k)];
const tool = (id: ItemId) => ITEMS[id].tool!;

/** The line that the bag shows for each of them, and that it is true. The type check asks for one here for every new item. */
const PROMISES: Record<ItemId, [string, () => void]> = {
  wood: ['Builds and burns.', () => expect([goesInto('wood').length > 15, FIRE.fuel, POLE.fuel]).toEqual([true, 'wood', 'wood'])],
  stone: ['For tools, walls and fire rings.', () => expect(goesInto('stone')).toEqual(expect.arrayContaining(['stoneAxe', 'stonePick', 'spear', 'stoneWall', 'campfire']))],
  fibre: ['Twist it into rope.', () => expect(goesInto('fibre')).toContain('rope')],
  leaves: ['Roofing, and it catches rain.', () => expect(goesInto('leaves')).toEqual(expect.arrayContaining(['shelter', 'collector']))],
  resin: ['Sticky pine sap. Burns bright.', () => expect(goesInto('resin')).toEqual(expect.arrayContaining(['torch', 'standingTorch']))],
  hide: ['For warm clothes and bags.', () => expect(goesInto('hide')).toEqual(expect.arrayContaining(['hideCoat', 'satchel']))],
  feather: ['Keeps an arrow straight.', () => expect(goesInto('feather')).toEqual(['arrows'])],
  scrap: ['Wire, tin and cable from the wrecks.', () => expect(goesInto('scrap')).toEqual(['decoy', 'paddedVest'])],
  rope: ['Holds everything together.', () => expect(goesInto('rope').length).toBeGreaterThan(8)],

  berries: ['A mouthful of sour.', () => expect(used('berries')).toMatchObject({ hunger: 10, thirst: 5, hp: 0 })],
  rawMeat: ['Cook it first. It hurts raw.', () => expect(used('rawMeat')).toMatchObject({ hunger: 12, hp: -12 })],
  cookedMeat: ['A proper meal.', () => expect(used('cookedMeat')).toMatchObject({ hunger: 38, hp: 0 })],
  driedMeat: ['Filling, but salty. Makes you a little thirsty.', () => {
    expect(used('driedMeat')).toMatchObject({ hunger: 50, thirst: -5 });
    expect(ITEMS.driedMeat.use!.hunger!).toBeGreaterThan(ITEMS.cookedMeat.use!.hunger!);
  }],
  dirtyWater: ['Boil it if you can.', () => expect(used('dirtyWater')).toMatchObject({ thirst: 25, hp: -8 })],
  cleanWater: ['Safe to drink.', () => expect(used('cleanWater')).toMatchObject({ thirst: 40, hp: 0 })],
  herbTea: ['Warms you and gives you your breath back.', () => {
    const { warmth, stamina } = used('herbTea');
    expect(warmth).toBeGreaterThan(25);
    expect(stamina).toBeGreaterThan(40);
  }],
  stew: ['The best meal on this island.', () => {
    const worth = (id: ItemId) => (['hunger', 'thirst', 'warmth', 'health'] as const).reduce((n, k) => n + (ITEMS[id].use?.[k] ?? 0), 0);
    for (const id of ITEM_IDS) if (id !== 'stew' && ITEMS[id].kind === 'food') expect([worth('stew') > worth(id), ITEMS.stew.use!.hunger! > (ITEMS[id].use!.hunger ?? 0)], id).toEqual([true, true]);
    expect(used('stew').hunger).toBe(60);
  }],
  herbs: ['For tea, stew and poultices.', () => expect(goesInto('herbs').sort()).toEqual(['herbTea', 'poultice', 'stew'])],
  ration: ['Flotilla issue. Tastes of tin.', () => expect(used('ration')).toMatchObject({ hunger: 45, hp: 0 })],

  bandage: ['For cuts and bruises.', () => expect(used('bandage').hp).toBe(30)],
  poultice: ['Herbs and resin, for deep wounds.', () => {
    expect(used('poultice').hp).toBe(65);
    expect(RECIPES.poultice.needs).toMatchObject({ herbs: expect.any(Number) as number, resin: expect.any(Number) as number });
  }],
  arrow: ['For the bow. Can often be picked up again.', () => {
    const { shot, back } = volley(40);
    expect(shot).toBe(40);
    expect(back / shot).toBeGreaterThan(0.5);
    expect(back / shot).toBeLessThan(0.85);
  }],
  decoy: ['A rattling tin. Stand still to throw it, or drop it as you walk. They go and look.', () => expect(used('decoy').decoys).toBe(1)],
  hideCoat: ['Warm, and keeps off the rain.', () => {
    expect(warmthTarget(surroundings(night('hideCoat')))).toBe(WARMTH.night + WARMTH.coat);
    expect([EFFECTS['keeps dry']!(null), EFFECTS['keeps dry']!('hideCoat')]).toEqual([true, false]);
  }],
  paddedVest: ['Takes a quarter off every blow.', () => expect([blow('kept'), blow('kept', 'paddedVest'), blow('boar', 'paddedVest')]).toEqual([20, 15, 15])],
  waterskin: ['Room for ten drinks instead of three.', () => expect([mostDrinks({ pack: [{ item: 'waterskin', n: 1 }] }), mostDrinks({ pack: [] })]).toEqual([10, 3])],
  satchel: ['Room for six more things.', () => expect(packSize({ pack: [{ item: 'satchel', n: 1 }] })).toBe(PACK_STACKS + 6)],
  modulator: ['It gives a signal a voice.', () => expect([fits('modulator'), fits('steelPick')]).toEqual([true, false])],

  club: ['Better than fists.', () => expect(tool('club').damage / tool('club').swing).toBeGreaterThan(FISTS.damage / FISTS.swing)],
  stoneAxe: ['Fells trees.', () => expect(bestTool(field('stoneAxe').state.player, 'chop')).toEqual({ item: 'stoneAxe', power: 20 })],
  stonePick: ['Breaks rock.', () => expect(bestTool(field('stonePick').state.player, 'mine')).toEqual({ item: 'stonePick', power: 20 })],
  spear: ['Keeps them at a distance.', () => {
    for (const id of WEAPON_IDS) if (id !== 'spear' && !tool(id).ranged) expect(tool('spear').reach).toBeGreaterThan(tool(id).reach + 0.5);
  }],
  bow: ['Quiet. Needs arrows.', () => {
    for (const other of ['chop', 'mine', 'fight', 'build'] as const) expect(NOISE.shoot).toBeLessThan(NOISE[other]);
    expect(startles()).toBe(false);
    const p = field('bow').state.player;
    p.weapon = 'bow';
    expect(readyWeapon(p)).toBeNull();
  }],
  torch: ['Light for three minutes.', () => {
    const sim = night('torch', true);
    expect(ownLight(sim.state.player)).toBe('torch');
    const t = until(sim, 200, () => ownLight(sim.state.player) !== 'torch');
    expect(t).toBeGreaterThan(178);
    expect(t).toBeLessThan(182);
  }],
  machete: ['Cuts through choir growth.', () => expect(keyTo([{ item: 'machete', n: 1 }], 'growth')).toBe('machete')],
  steelPick: ['Breaks rubble, and rock twice as fast.', () => {
    expect(keyTo([{ item: 'steelPick', n: 1 }], 'rubble')).toBe('steelPick');
    expect([tool('steelPick').mine! / tool('stonePick').mine!, tool('steelPick').swing]).toEqual([2, tool('stonePick').swing]);
  }],
  lantern: ['Steady light, with both hands free. Never runs out.', () => {
    const sim = night('lantern');
    sim.state.player.weapon = null;
    const before = sightRadius(sim);
    expect(before).toBeGreaterThan(sightRadius(night('torch', true)));
    run(sim, 200);
    expect([ownLight(sim.state.player), count(sim.state.player.pack, 'lantern'), sim.state.player.weapon]).toEqual(['lantern', 1, null]);
  }],
  filterMask: ['Goes on by itself wherever there are spores.', () => expect(keyTo([{ item: 'filterMask', n: 1 }], 'spores')).toBe('filterMask')],
};

/** Shoots that many arrows over an empty field. How many of them lie there afterwards. */
function volley(n: number): { shot: number; back: number } {
  const sim = field('bow');
  const p = sim.state.player;
  p.weapon = 'bow';
  let shot = 0;
  let back = 0;
  for (let i = 0; i < n; i++) {
    sim.state.arrows.push({ id: sim.id(), area: p.area, x: p.x, y: p.y, prevX: p.x, prevY: p.y, vx: 18, vy: 0, left: 0.1, damage: 1 });
    shot++;
    run(sim, 0.3);
    back += sim.state.drops.filter((d) => d.item === 'arrow').length;
    sim.state.drops.length = 0;
  }
  return { shot, back };
}

/** Whether a Hollow five metres off turns to somebody who lets an arrow fly, before that has got to it. */
function startles(): boolean {
  const sim = field('bow', 'arrow');
  sim.state.player.weapon = 'bow';
  const k = spawnKept(sim, 'hollow', FIELD.x + 5, FIELD.y);
  k.until = 999;
  expect(until(sim, 2, () => sim.events.some((e) => e.type === 'shoot'), () => ({ action: true }))).toBeGreaterThanOrEqual(0);
  run(sim, 0.1);
  expect(k.hp).toBe(55);
  return k.heard !== null;
}

describe('what the bag says about a thing', () => {
  it.each(ITEM_IDS.map((id) => [id, ITEMS[id].about]))('%s: "%s"', (id) => {
    const [says, holds] = PROMISES[id as ItemId];
    expect(ITEMS[id as ItemId].about).toBe(says);
    holds();
  });
});

describe('gear', () => {
  it('a padded vest helps against fists and tusks, not against spores, and works from the bag like everything that is worn', () => {
    const p = field('paddedVest').state.player;
    expect((['kept', 'boar', 'spores', 'thirst', 'cold'] as Cause[]).map((by) => softened(p, by))).toEqual([GEAR.vest, GEAR.vest, 1, 1, 1]);
    // One is as good as two.
    p.pack.push({ item: 'paddedVest', n: 1 });
    expect(softened(p, 'kept')).toBe(GEAR.vest);
  });

  it('a waterskin changes nothing about what is eaten or drunk, nor about what the quick button offers', () => {
    for (const id of ITEM_IDS) if (ITEMS[id].use) expect(used(id, 'waterskin'), id).toEqual(used(id));
    const p = field('waterskin').state.player;
    p.pack.push({ item: 'berries', n: 1 }, { item: 'cleanWater', n: 1 });
    Object.assign(p.needs, { hunger: 60, thirst: 60 });
    expect(quickItem(p)).toBe('cleanWater');
  });

  it('tea gives back breath, but not more than hunger leaves', () => {
    const left = (hunger: number) => {
      const sim = field('herbTea');
      const p = sim.state.player;
      p.needs.hunger = hunger;
      p.stamina = 0;
      send(sim, { type: 'use', item: 'herbTea' });
      until(sim, 2, () => !p.pack.length);
      return p.stamina;
    };
    expect(left(NEEDS.full)).toBe(100);
    expect(left(NEEDS.weakBelow - 5)).toBe(60);
  });
});
