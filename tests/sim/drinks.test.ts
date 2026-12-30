import { describe, expect, it } from 'vitest';
import { GEAR } from '../../src/data/gear.ts';
import { WATER, type ItemId } from '../../src/data/items.ts';
import { RECIPE_IDS } from '../../src/data/recipes.ts';
import { COLLECTOR } from '../../src/data/structures.ts';
import { newGame } from '../../src/sim/newGame.ts';
import { count, drinksIn, mostDrinks } from '../../src/sim/pack.ts';
import { Rng } from '../../src/sim/rng.ts';
import { openSave, seal } from '../../src/sim/save.ts';
import { Sim } from '../../src/sim/sim.ts';
import { applyNow } from '../../src/sim/systems/commands.ts';
import { pickTarget } from '../../src/sim/systems/context.ts';
import { spill } from '../../src/sim/systems/drops.ts';
import { defeat } from '../../src/sim/systems/needs.ts';
import { quickItem } from '../../src/sim/systems/player.ts';
import { waterIn } from '../../src/sim/systems/structures.ts';
import { getArea } from '../../src/sim/world/world.ts';
import type { Command, SimEvent, Stack } from '../../src/sim/types.ts';
import { bare, FIELD, raise, standAt } from '../helpers/build.ts';
import { untilCell } from '../helpers/captive.ts';
import { drinksRise } from '../helpers/drinks.ts';
import { run, until } from '../helpers/inputs.ts';

/** Three drinks without a waterskin and ten with one, whichever way they come into the bag (#128). */

const SKIN: Stack = { item: 'waterskin', n: 1 };
const DRINKS = [...GEAR.drinks];
const { x: X, y: Y } = FIELD;

function field(...pack: Stack[]): Sim {
  const sim = bare(newGame({ seed: 1, peaceful: true }));
  sim.state.animals.length = 0;
  standAt(sim, X, Y);
  sim.state.player.pack = structuredClone(pack);
  return sim;
}
const bag = (sim: Sim) => sim.state.player.pack;
const carried = (sim: Sim) => drinksIn(bag(sim));
/** Every drink that there is, wherever it is. */
const everywhere = ({ state: s }: Sim) => drinksIn([...s.player.pack, ...s.drops, ...s.packs.flatMap((k) => k.pack), ...s.structures.flatMap((o) => o.box ?? [])]) + s.structures.reduce((n, o) => n + (o.kind === 'collector' ? waterIn(o) : 0), 0);
const send = (sim: Sim, ...commands: Command[]) => run(sim, 1 / 30, { commands });
/** What is said while something goes on. */
function said(sim: Sim, seconds: number, input = {}): SimEvent[] {
  const all: SimEvent[] = [];
  for (let i = 0; i < seconds * 30; i++) {
    run(sim, 1 / 30, input);
    all.push(...sim.events);
  }
  return all;
}

/** Next to fresh water that can be reached. */
function bank(sim: Sim): Sim {
  const { area } = sim;
  const tile = area.fresh.findIndex((f, i) => !!f && !area.fresh[i + 1] && sim.paths.open(area, (i % area.w) + 1, Math.floor(i / area.w)));
  standAt(sim, (tile % area.w) + 1.5, Math.floor(tile / area.w) + 0.5, Math.PI);
  return sim;
}
/** A fire that burns, right beside the player. */
function atFire(sim: Sim): Sim {
  Object.assign(raise(sim, 'campfire', X + 1, Y), { burns: 1e6 });
  sim.base.refresh();
  return sim;
}

/** Each way in. `n` drinks lie, stand or wait there, and the player takes as many as there is room for. */
const WAYS: Record<string, (sim: Sim, n: number) => void> = {
  'a pond': (sim) => run(bank(sim), 12 * (WATER.time + 0.1), { action: true }),
  'a collector': (sim, n) => {
    // One holds five, so there are several.
    for (let i = 0; n > 0; i++, n -= COLLECTOR.holds) Object.assign(raise(sim, 'collector', X + 1, Y - 1 + i), { water: Math.min(n, COLLECTOR.holds), since: 1e9 });
    until(sim, 60, () => !pickTarget(sim) || !!pickTarget(sim)!.obstacle, () => ({ action: true }));
  },
  'a collector that is taken down': (sim, n) => {
    for (; n > 0; n -= COLLECTOR.holds) {
      const s = Object.assign(raise(sim, 'collector', X + 1, Y), { water: Math.min(n, COLLECTOR.holds), since: 1e9 });
      send(sim, { type: 'dismantle', id: s.id });
    }
  },
  'a box': (sim, n) => {
    const box = raise(sim, 'storage', X + 1, Y);
    box.box = [{ item: 'herbTea', n: Math.floor(n / 2) }, { item: 'cleanWater', n: Math.ceil(n / 2) }];
    for (let i = 0; i < 4; i++) for (const from of [0, 1]) send(sim, { type: 'fetch', id: box.id, from });
  },
  'one by one out of a box': (sim, n) => {
    const box = raise(sim, 'storage', X + 1, Y);
    box.box = [{ item: 'cleanWater', n }];
    for (let i = 0; i < n + 2; i++) send(sim, { type: 'fetch', id: box.id, from: 0, n: 1 });
  },
  'a box that is taken down': (sim, n) => {
    const box = raise(sim, 'storage', X + 1, Y);
    box.box = [{ item: 'cleanWater', n }];
    send(sim, { type: 'dismantle', id: box.id });
  },
  'the ground, walked over': (sim, n) => {
    for (const item of ['dirtyWater', 'herbTea'] as const) spill(sim, 'test', X, Y, item, n / 2, 0);
    for (const x of [0.8, -0.8, 0.8]) run(sim, 1, { move: { x, y: 0 } });
  },
  'the ground, with the button': (sim, n) => {
    for (const item of ['dirtyWater', 'herbTea'] as const) spill(sim, 'test', X + 0.9, Y, item, n / 2, 0);
    run(sim, 2, { action: true });
  },
  'something still in the air': (sim, n) => {
    spill(sim, 'test', X + 0.9, Y, 'cleanWater', n, 0.5);
    run(sim, 1, { action: true });
  },
  'what was thrown away': (sim, n) => {
    const own = bag(sim);
    own.push({ item: 'cleanWater', n });
    send(sim, { type: 'drop', item: 'cleanWater', count: n });
    run(sim, 1);
    run(sim, 2, { action: true });
  },
  'a pack that was lost': (sim, n) => {
    sim.state.packs.push({ id: 900, area: 'test', x: X + 0.8, y: Y, pack: [{ item: 'dirtyWater', n: n / 2 }, { item: 'cleanWater', n: n / 2 }], weapon: null, quick: null });
    run(sim, 0.1);
    run(sim, 0.2, { action: true });
  },
};

describe('the numbers', () => {
  it('are three and ten, and what a drink gives is the same with a waterskin and without', () => {
    expect(GEAR.carries).toEqual({ bare: 3, waterskin: 10 });
    expect(DRINKS).toEqual(['dirtyWater', 'cleanWater', 'herbTea']);
    for (const [item, thirst] of [['dirtyWater', 25], ['cleanWater', 40], ['herbTea', 35]] as const) {
      for (const skin of [[], [SKIN]]) {
        const sim = field({ item, n: 1 }, ...skin);
        const { needs } = sim.state.player;
        needs.thirst = 30;
        let before = 0;
        send(sim, { type: 'use', item });
        until(sim, 3, () => sim.events.some((e) => e.type === 'used'), () => ((before = needs.thirst), {}));
        expect(Math.round(needs.thirst - before), `${item}, ${skin.length} waterskins`).toBe(thirst);
      }
    }
  });

  it('the quick button weighs a drink the same with a waterskin as without', () => {
    // 45 of hunger against 40 of thirst: with the old factor of 1.4 the water would have won.
    for (const skin of [[], [SKIN]]) {
      const { player: p } = field({ item: 'ration', n: 1 }, { item: 'cleanWater', n: 1 }, ...skin).state;
      Object.assign(p.needs, { hunger: 40, thirst: 40 });
      expect(quickItem(p)).toBe('ration');
    }
  });
});

describe('every way into the bag', () => {
  describe.each(Object.entries(WAYS))('%s', (name, way) => {
    it.each([
      ['with nothing to put it in', [], 3],
      ['with a waterskin', [SKIN], 10],
      ['with two of them, which is no more', [SKIN, SKIN], 10],
      ['with something to drink already', [{ item: 'herbTea', n: 2 }], 3],
      ['with a waterskin and something to drink', [SKIN, { item: 'herbTea', n: 6 }], 10],
      ['with a waterskin that is full', [SKIN, { item: 'dirtyWater', n: 10 }], 10],
      ['with more than the limit, as somebody has who lost the waterskin', [{ item: 'herbTea', n: 8 }], 8],
    ] as [string, Stack[], number][])('%s', (_, pack, want) => {
      const sim = field(...pack);
      const had = carried(sim);
      const n = 12;
      way(sim, n);
      expect(carried(sim)).toBe(want);
      // The pond has no end. Everything else is still there.
      if (name !== 'a pond') expect(everywhere(sim)).toBe(had + n);
    });

    it('stops at a full bag as well, and has room again after a drink', () => {
      const stones = Array.from({ length: 14 }, (): Stack => ({ item: 'stone', n: 30 }));
      const full = field(...stones);
      way(full, 12);
      expect(carried(full)).toBe(0);
      const sim = field({ item: 'herbTea', n: 3 });
      sim.state.player.needs.thirst = 10;
      send(sim, { type: 'use', item: 'herbTea' });
      run(sim, 1.2);
      expect(carried(sim)).toBe(2);
      way(sim, 12);
      expect(carried(sim)).toBe(3);
    });
  });

  it('nobody starts with anything, and a stew is a meal, of which there may be more', () => {
    for (const area of ['test', 'island'] as const) expect(newGame({ seed: 1, area }).state.player.pack).toEqual([]);
    const sim = field({ item: 'cleanWater', n: 3 });
    const box = raise(sim, 'storage', X + 1, Y);
    box.box = [{ item: 'stew', n: 9 }];
    send(sim, { type: 'fetch', id: box.id, from: 0 });
    expect(count(bag(sim), 'stew')).toBe(9);
  });

  it('a box holds stacks of ten drinks, as ever', () => {
    const sim = field(SKIN, { item: 'cleanWater', n: 10 });
    const box = raise(sim, 'storage', X + 1, Y);
    send(sim, { type: 'stash', id: box.id, from: 1 });
    expect(box.box).toEqual([{ item: 'cleanWater', n: 10 }]);
  });

  it('a waterskin on the same heap comes first, and key gear before that', () => {
    const lost: Stack[] = [{ item: 'cleanWater', n: 7 }, { item: 'wood', n: 3 }, SKIN, { item: 'machete', n: 1 }];
    const sim = field({ item: 'stone', n: 5 });
    sim.state.packs.push({ id: 900, area: 'test', x: X + 0.8, y: Y, pack: structuredClone(lost), weapon: null, quick: null });
    run(sim, 0.1);
    run(sim, 0.2, { action: true });
    expect([carried(sim), sim.state.packs]).toEqual([7, []]);
    expect(bag(sim).map((s) => s.item)).toEqual(['stone', 'machete', 'waterskin', 'cleanWater', 'wood']);
    // One's own pack comes back in the order that it had.
    const own = field();
    own.state.packs.push({ id: 900, area: 'test', x: X + 0.8, y: Y, pack: structuredClone(lost), weapon: null, quick: null });
    run(own, 0.1);
    run(own, 0.2, { action: true });
    expect(bag(own)).toEqual(lost);
  });
});

describe('boiling and brewing', () => {
  const brew = (sim: Sim, recipe: 'cleanWater' | 'herbTea', times: number) => {
    for (let i = 0; i < times; i++) send(sim, { type: 'craft', recipe });
  };
  it.each([
    ['three without a waterskin', 3, []], ['ten with one', 10, [SKIN]], ['eight without one, from before it was lost', 8, []],
  ] as [string, number, Stack[]][])('works with the bag full of drinks: %s', (_, n, skin) => {
    const sim = atFire(field(...skin, { item: 'dirtyWater', n }, { item: 'herbs', n: 10 }, { item: 'herbs', n: 10 }));
    for (let i = 1; i <= n; i++) {
      brew(sim, 'cleanWater', 1);
      expect([count(bag(sim), 'dirtyWater'), count(bag(sim), 'cleanWater')]).toEqual([n - i, i]);
    }
    brew(sim, 'herbTea', n);
    expect([count(bag(sim), 'cleanWater'), count(bag(sim), 'herbTea'), count(bag(sim), 'herbs')]).toEqual([0, n, 20 - 2 * n]);
  });

  it('a full bag of other things is still full, and then nothing is used up', () => {
    const stones = Array.from({ length: 13 }, (): Stack => ({ item: 'stone', n: 30 }));
    const sim = atFire(field(...stones, { item: 'dirtyWater', n: 2 }));
    const events = said(sim, 1 / 30, { commands: [{ type: 'craft', recipe: 'cleanWater' }] });
    expect(events).toContainEqual({ type: 'refused', why: 'bagFull' });
    expect(bag(sim).at(-1)).toEqual({ item: 'dirtyWater', n: 2 });
    // The last one of its kind leaves its place to what it becomes.
    bag(sim).at(-1)!.n = 1;
    brew(sim, 'cleanWater', 1);
    expect(bag(sim).at(-1)).toEqual({ item: 'cleanWater', n: 1 });
  });

  it('no recipe makes more drinks than go into it, so none can go around the limit', () => {
    for (const id of RECIPE_IDS) {
      const sim = atFire(field(...DRINKS.map((item) => ({ item, n: 1 })), { item: 'rawMeat', n: 3 }, { item: 'herbs', n: 5 }));
      send(sim, { type: 'craft', recipe: id });
      expect(carried(sim), id).toBeLessThanOrEqual(3);
    }
  });
});

describe('what is said', () => {
  const words = (events: SimEvent[]) => events.flatMap((e) => (e.type === 'refused' ? [e.why] : e.type === 'spilled' ? ['spilled'] : []));
  it.each([['noWaterskin', []], ['enoughWater', [SKIN]]] as const)('at the pond, by the button and on the ground: %s', (why, skin) => {
    const n = skin.length ? 10 : 3;
    const sim = bank(field(...skin));
    const events = said(sim, 13 * (WATER.time + 0.1), { action: true });
    expect(events.filter((e) => e.type === 'pickup')).toHaveLength(n);
    expect(new Set(words(events))).toEqual(new Set([why]));
    expect(pickTarget(sim)).toMatchObject({ verb: 'fill', obstacle: why });

    // A collector, something that lies there, and what is left of a pack.
    const near = (put: (sim: Sim) => void) => {
      const other = field(...skin, { item: 'herbTea', n });
      put(other);
      run(other, 0.1);
      return pickTarget(other);
    };
    expect(near((s) => Object.assign(raise(s, 'collector', X + 1, Y), { water: 2 }))).toMatchObject({ verb: 'take', obstacle: why });
    expect(near((s) => spill(s, 'test', X + 0.9, Y, 'cleanWater', 1, 0))).toMatchObject({ verb: 'pickup', obstacle: why });
    const lost = (...pack: Stack[]) => near((s) => s.state.packs.push({ id: 900, area: 'test', x: X + 0.8, y: Y, pack, weapon: null, quick: null }));
    expect(lost({ item: 'cleanWater', n: 1 })).toMatchObject({ verb: 'recover', obstacle: why });
    expect(lost({ item: 'cleanWater', n: 1 }, { item: 'wood', n: 1 })).not.toHaveProperty('obstacle');
  });

  it('about what is left in a pack, and only about that', () => {
    const sim = field();
    sim.state.packs.push({ id: 900, area: 'test', x: X + 0.8, y: Y, pack: [{ item: 'wood', n: 4 }, { item: 'cleanWater', n: 5 }], weapon: null, quick: null });
    run(sim, 0.1);
    const back = said(sim, 0.2, { action: true }).filter((e) => e.type === 'packBack');
    expect(back).toEqual([expect.objectContaining({ left: 1, why: 'noWaterskin' })]);
    expect(sim.state.packs[0]!.pack).toEqual([{ item: 'cleanWater', n: 2 }]);
  });

  it('about a heap that one stands beside, once', () => {
    const sim = field({ item: 'cleanWater', n: 3 });
    spill(sim, 'test', X + 0.9, Y, 'cleanWater', 2, 0);
    expect(words(said(sim, 2, { action: true }))).toContain('noWaterskin');
    expect(words(said(sim, 2, { action: true }))).not.toContain('bagFull');
  });
});

describe('without the waterskin any more', () => {
  const lose: [string, (sim: Sim) => void][] = [
    ['thrown away', (sim) => send(sim, { type: 'drop', item: 'waterskin', count: 1 })],
    ['stored', (sim) => send(sim, { type: 'stash', id: raise(sim, 'storage', X + 1, Y).id, from: 0 })],
  ];
  it.each(lose)('%s: every drink stays in the bag and can be drunk, and no more go in until there is room', (_, away) => {
    const sim = field(SKIN, { item: 'dirtyWater', n: 4 }, { item: 'cleanWater', n: 4 });
    const p = sim.state.player;
    away(sim);
    run(sim, 1);
    expect(count(bag(sim), 'waterskin')).toBe(0);
    expect([carried(sim), everywhere(sim), mostDrinks(p)]).toEqual([8, 8, 3]);
    const heap = () => sim.state.drops.reduce((n, d) => n + (d.item === 'herbTea' ? d.n : 0), 0);
    spill(sim, 'test', p.x, p.y, 'herbTea', 2, 0);
    for (let left = 7; left >= 3; left--) {
      p.needs.thirst = 10;
      send(sim, { type: 'use', item: 'cleanWater' }, ...(count(bag(sim), 'cleanWater') ? [] : [{ type: 'use', item: 'dirtyWater' } as const]));
      run(sim, 1);
      expect([carried(sim), heap()]).toEqual([left, 2]);
    }
    p.needs.thirst = 10;
    send(sim, { type: 'use', item: 'dirtyWater' });
    until(sim, 2, () => heap() < 2);
    run(sim, 1);
    expect([carried(sim), heap()]).toEqual([3, 1]);
  });

  it.each(lose)('%s, and taken back: there is room for ten again', (_, away) => {
    const sim = field(SKIN, { item: 'cleanWater', n: 8 });
    away(sim);
    const box = sim.state.structures.find((s) => s.box);
    if (box) send(sim, { type: 'fetch', id: box.id, from: 0 });
    else {
      run(sim, 1);
      run(sim, 1, { action: true });
    }
    expect([count(bag(sim), 'waterskin'), carried(sim), mostDrinks(sim.state.player)]).toEqual([1, 8, 10]);
  });

  it('lost with the pack in a defeat: all of it comes back together, with nothing gone', () => {
    const pack: Stack[] = [{ item: 'cleanWater', n: 9 }, { item: 'wood', n: 2 }, SKIN];
    const sim = field(...pack);
    defeat(sim, 'kept');
    untilCell(sim);
    expect([carried(sim), everywhere(sim)]).toEqual([0, 9]);
    const { heap } = getArea('tidewell').cave!;
    standAt(sim, heap!.x - 0.8, heap!.y);
    sim.state.kept.length = 0;
    run(sim, 0.1);
    run(sim, 0.2, { action: true });
    expect([bag(sim), sim.state.packs]).toEqual([pack, []]);
  });
});

describe('the bag of somebody who died', () => {
  it.each([[[], 3], [[SKIN], 8]] as [Stack[], number][])('gives the next survivor as many drinks as they have room for, and keeps the rest, with %j in it', (skin, most) => {
    const sim = field({ item: 'cleanWater', n: 5 }, { item: 'herbTea', n: 3 }, ...skin);
    const p = sim.state.player;
    Object.assign(p, { captured: true, defeated: true, cause: 'thirst' });
    applyNow(sim, [{ type: 'next' }]);
    // Nobody comes ashore with a drink.
    expect([sim.state.player.nth, carried(sim), everywhere(sim)]).toEqual([2, 0, 8]);
    const lost = sim.state.packs[0]!;
    standAt(sim, lost.x, lost.y);
    run(sim, 0.1);
    run(sim, 0.2, { action: true });
    expect([carried(sim), everywhere(sim)]).toEqual([most, 8]);
    expect(drinksIn(sim.state.packs[0]?.pack ?? [])).toBe(8 - most);
  });
});

describe('a game from before there was a limit', () => {
  it('opens with everything that is in it, and goes on as somebody who lost the waterskin', () => {
    const old = field({ item: 'cleanWater', n: 10 }, { item: 'cleanWater', n: 10 }, { item: 'dirtyWater', n: 7 });
    const box = raise(old, 'storage', X + 1, Y);
    box.box = [{ item: 'herbTea', n: 10 }];
    old.state.packs.push({ id: 900, area: 'tidewell', x: 30, y: 30, pack: [{ item: 'cleanWater', n: 9 }], weapon: null, quick: null });
    const opened = openSave(JSON.parse(JSON.stringify(seal(old.state, 1, 'a', 'b'))), 'b');
    if (!('state' in opened)) throw new Error(opened.problem);
    const sim = new Sim(opened.state);
    run(sim, 5);
    expect(sim.state.player.pack).toEqual([{ item: 'cleanWater', n: 10 }, { item: 'cleanWater', n: 10 }, { item: 'dirtyWater', n: 7 }]);
    expect(everywhere(sim)).toBe(27 + 10 + 9);
    send(sim, { type: 'fetch', id: box.id, from: 0 });
    expect(carried(sim)).toBe(27);
    sim.state.player.needs.thirst = 10;
    send(sim, { type: 'use', item: 'cleanWater' });
    run(sim, 1);
    expect(carried(sim)).toBe(26);
    // With a waterskin that is still too many, and it says so in the right words.
    bag(sim).push({ ...SKIN });
    expect(pickTarget(bank(sim))).toMatchObject({ verb: 'fill', obstacle: 'enoughWater' });
  });
});

it('whatever anybody does in whatever order, there are never more drinks than there is room for unless they were there, and none are gone but those that were drunk', () => {
  for (let seed = 1; seed <= 12; seed++) {
    const r = Rng.seeded(seed);
    const sim = atFire(field(SKIN, { item: 'dirtyWater', n: 6 }, { item: 'herbs', n: 10 }));
    const box = raise(sim, 'storage', X, Y + 1);
    box.box = [{ item: 'cleanWater', n: 10 }, { item: 'herbTea', n: 10 }, { item: 'cleanWater', n: 10 }, { item: 'herbs', n: 10 }];
    const watch = drinksRise(sim);
    let all = everywhere(sim);
    for (let i = 0; i < 900; i++) {
      const p = sim.state.player;
      p.needs.thirst = 50;
      const item = r.pick<ItemId>([...DRINKS, 'waterskin']);
      const command = r.pick<Command>([
        { type: 'drop', item, count: r.int(1, 4) }, { type: 'use', item }, { type: 'craft', recipe: r.pick(['cleanWater', 'herbTea']) }, { type: 'move', from: r.int(0, 5), to: r.int(0, 8) },
        { type: 'stash', id: box.id, from: r.int(0, 5), n: r.int(1, 10) }, { type: 'fetch', id: box.id, from: r.int(0, 6), n: r.int(1, 10) },
      ]);
      run(sim, 1 / 30, { commands: r.chance(0.3) ? [command] : [], action: r.chance(0.5), move: r.chance(0.2) ? { x: r.range(-1, 1), y: r.range(-1, 1) } : { x: 0, y: 0 } });
      if (Math.hypot(p.x - X, p.y - Y) > 1.5) standAt(sim, X, Y);
      all -= sim.events.filter((e) => e.type === 'used' && GEAR.drinks.has(e.item)).length;
      expect(watch(), `seed ${seed}, step ${i}`).toBeNull();
      expect(everywhere(sim), `seed ${seed}, step ${i}`).toBe(all);
    }
  }
});
