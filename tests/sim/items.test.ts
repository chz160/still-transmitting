import { describe, expect, it } from 'vitest';
import { ITEM_IDS, ITEMS, WATER, type ItemId } from '../../src/data/items.ts';
import { LIGHTS } from '../../src/data/light.ts';
import { DODGE } from '../../src/data/tuning.ts';
import { newGame } from '../../src/sim/newGame.ts';
import { add, count, excessWithout, fits, stow } from '../../src/sim/pack.ts';
import type { Sim } from '../../src/sim/sim.ts';
import { bestTool, pickTarget } from '../../src/sim/systems/context.ts';
import { quickItem } from '../../src/sim/systems/player.ts';
import { spawnKept } from '../../src/sim/systems/kept.ts';
import type { Command, Stack } from '../../src/sim/types.ts';
import { G } from '../../src/sim/world/area.ts';
import { run, until } from '../helpers/inputs.ts';
import { beside } from '../helpers/place.ts';

const peaceful = (...pack: Stack[]) => {
  const sim = newGame({ seed: 1, peaceful: true });
  sim.state.player.pack.push(...pack);
  return sim;
};
const one = (item: ItemId): Stack => ({ item, n: 1 });
const send = (sim: Sim, ...commands: Command[]) => run(sim, 1 / 30, { commands });
const total = (sim: Sim, item: ItemId) => count(sim.state.player.pack, item) + sim.state.drops.filter((d) => d.item === item).reduce((n, d) => n + d.n, 0);

describe('eating and drinking', () => {
  // GAME_DESIGN and the bag's text promise these, so they are written out rather than read from the data.
  it.each([
    ['berries', { hunger: 10, thirst: 5 }], ['rawMeat', { hunger: 12, health: -12 }], ['cookedMeat', { hunger: 38 }], ['driedMeat', { hunger: 50, thirst: -5 }],
    ['dirtyWater', { thirst: 25, health: -8 }], ['cleanWater', { thirst: 40 }], ['herbTea', { thirst: 35, warmth: 30, health: 8 }],
    ['stew', { hunger: 60, thirst: 15, warmth: 20, health: 10 }], ['ration', { hunger: 45 }], ['bandage', { health: 30 }], ['poultice', { health: 65 }],
  ] as [ItemId, Record<string, number>][])('%s changes the needs as the data says, once it is finished', (item, change) => {
    const sim = peaceful({ item, n: 2 });
    const p = sim.state.player;
    const start = () => {
      Object.assign(p.needs, { hunger: 30, thirst: 30, warmth: 30 });
      p.hp = 30;
    };
    start();
    send(sim, { type: 'use', item });
    expect(count(p.pack, item)).toBe(2);
    let before = { ...p.needs, hp: p.hp };
    until(sim, 3, (s) => s.events.some((e) => e.type === 'used'), () => ((before = { ...p.needs, hp: p.hp }), {}));
    expect(count(p.pack, item)).toBe(1);
    const got = { hunger: p.needs.hunger - before.hunger, thirst: p.needs.thirst - before.thirst, warmth: p.needs.warmth - before.warmth, health: p.hp - before.hp };
    // A tick of getting hungry, thirsty and warmer goes by as well.
    for (const k of ['hunger', 'thirst', 'warmth', 'health'] as const) expect(Math.abs(got[k] - (change[k] ?? 0)), `${item} ${k}`).toBeLessThan(0.2);
  });

  it('stops at full and at nothing, and bad food never kills', () => {
    const sim = peaceful(one('stew'), one('driedMeat'), { item: 'rawMeat', n: 2 });
    const p = sim.state.player;
    Object.assign(p.needs, { hunger: 90, thirst: 95, warmth: 95 });
    send(sim, { type: 'use', item: 'stew' });
    run(sim, 1.3);
    expect(p.needs.hunger).toBeLessThanOrEqual(100);
    expect(p.hp).toBeLessThanOrEqual(100);
    p.needs.thirst = 2;
    send(sim, { type: 'use', item: 'driedMeat' });
    run(sim, 1);
    expect(p.needs.thirst).toBe(0);
    Object.assign(p.needs, { hunger: 40, thirst: 40 });
    p.hp = 5;
    send(sim, { type: 'use', item: 'rawMeat' });
    run(sim, 1.1);
    expect(p.hp).toBe(1);
    // Nor does it make anyone better.
    p.hp = 0.5;
    send(sim, { type: 'use', item: 'rawMeat' });
    run(sim, 1.1);
    expect(p.hp).toBe(0.5);
    expect(p.pack).toEqual([]);
  });

  it('a dodge or a blow breaks a meal off without using it up', () => {
    const sim = peaceful(one('cookedMeat'));
    const p = sim.state.player;
    send(sim, { type: 'use', item: 'cookedMeat' });
    run(sim, 0.5);
    expect(p.act?.kind).toBe('use');
    run(sim, 1 / 30, { dodge: true });
    expect(p.act).toBeNull();
    run(sim, 1.5);
    expect([p.act, count(p.pack, 'cookedMeat')]).toEqual([null, 1]);
  });

  it('a wish to eat during a dodge or a blow waits for its end, and is not lost while Attack is held', () => {
    const sim = peaceful(one('bandage'));
    const p = sim.state.player;
    run(sim, 1 / 30, { dodge: true });
    send(sim, { type: 'use', item: 'bandage' });
    expect(p.act).toBeNull();
    expect(until(sim, 1, () => p.act?.kind === 'use')).toBeLessThan(DODGE.time + 0.1);

    const fight = peaceful(one('bandage'));
    const f = fight.state.player;
    f.hp = 20;
    Object.assign(spawnKept(fight, 'watcher', f.x + 1.3, f.y), { mode: 'recover', until: 99, hp: 1e6 });
    run(fight, 0.1, { action: true });
    expect(f.act).toMatchObject({ kind: 'attack', done: false });
    run(fight, 1 / 30, { action: true, quick: true });
    expect(f.act).toMatchObject({ kind: 'attack' });
    let hit = false;
    expect(until(fight, 1, (s) => ((hit ||= s.events.some((e) => e.type === 'keptHit')), f.act?.kind === 'use'), () => ({ action: true }))).toBeGreaterThan(0);
    expect(hit).toBe(true);
    run(fight, 1.7, { action: true });
    expect(f.hp).toBeGreaterThan(45);
  });

  it('puts eating before a tree, and a second tap does not cost a second one', () => {
    const sim = peaceful({ item: 'bandage', n: 3 });
    const p = sim.state.player;
    p.hp = 20;
    p.act = { kind: 'chop', t: 0, dur: 0.55, done: false, node: 0 };
    run(sim, 1 / 30, { quick: true });
    expect(p.act?.kind).toBe('use');
    run(sim, 1, { quick: true });
    run(sim, 2.5);
    expect(count(p.pack, 'bandage')).toBe(2);
  });

  it('nor does a second tap in the bag, but something else that is chosen there comes next', () => {
    const sim = peaceful({ item: 'bandage', n: 3 }, { item: 'ration', n: 2 });
    const p = sim.state.player;
    p.hp = 20;
    send(sim, { type: 'use', item: 'bandage' });
    run(sim, 0.3);
    send(sim, { type: 'use', item: 'bandage' });
    run(sim, 5);
    expect([count(p.pack, 'bandage'), p.act, p.wants]).toEqual([2, null, null]);
    send(sim, { type: 'use', item: 'bandage' });
    run(sim, 0.3);
    send(sim, { type: 'use', item: 'ration' });
    expect(p.act).toMatchObject({ kind: 'use', item: 'bandage' });
    run(sim, 5);
    expect([count(p.pack, 'bandage'), count(p.pack, 'ration')]).toEqual([1, 1]);
  });
});

describe('the quick button', () => {
  const offers = (needs: { hunger?: number; thirst?: number; hp?: number }, ...items: ItemId[]) => {
    const sim = peaceful(...items.map(one));
    const { hp = 100, ...rest } = needs;
    sim.state.player.hp = hp;
    Object.assign(sim.state.player.needs, rest);
    return quickItem(sim.state.player);
  };

  it.each([
    ['nothing while all is well', {}, ['berries', 'cleanWater', 'bandage'], null],
    ['what helps with the worse need', { hunger: 60, thirst: 50 }, ['ration', 'cleanWater'], 'cleanWater'],
    ['and the other way round', { hunger: 50, thirst: 60 }, ['ration', 'cleanWater'], 'ration'],
    ['what gives most', { hunger: 40 }, ['berries', 'cookedMeat', 'ration'], 'ration'],
    ['the other need if nothing helps with the worse one', { hunger: 60, thirst: 20 }, ['ration'], 'ration'],
    ['clean water before dirty', { thirst: 40 }, ['dirtyWater', 'cleanWater'], 'cleanWater'],
    ['harmless food for a need that is not much better, before dirty water', { hunger: 70, thirst: 40 }, ['dirtyWater', 'ration'], 'ration'],
    ['dirty water once thirst is much worse', { hunger: 80, thirst: 20 }, ['dirtyWater', 'ration'], 'dirtyWater'],
    ['dirty water if there is nothing else', { thirst: 70 }, ['dirtyWater'], 'dirtyWater'],
    ['dirty water to the thirsty, although berries are a little wet too', { hunger: 80, thirst: 30 }, ['berries', 'dirtyWater'], 'dirtyWater'],
    ['berries all the same when hunger is worse', { hunger: 30, thirst: 40 }, ['berries', 'dirtyWater'], 'berries'],
    ['berries before raw meat, which hardly gives more', { hunger: 30 }, ['rawMeat', 'berries'], 'berries'],
    ['clean water before dirty, even for the last few points', { thirst: 88 }, ['dirtyWater', 'cleanWater'], 'cleanWater'],
    ['no dirty water to someone badly hurt who can still wait', { thirst: 70, hp: 20 }, ['dirtyWater'], null],
    ['but it does when thirst weakens', { thirst: 20, hp: 20 }, ['dirtyWater'], 'dirtyWater'],
    ['a bandage first when badly hurt', { thirst: 10, hunger: 10, hp: 40 }, ['ration', 'cleanWater', 'bandage'], 'bandage'],
    ['no bandage for a scratch', { hp: 80 }, ['bandage'], null],
    ['no herbs, which are for cooking', { hunger: 20 }, ['herbs'], null],
    ['nothing that cannot be eaten', { hunger: 5, thirst: 5, hp: 10 }, ['wood', 'decoy', 'club', 'hideCoat'], null],
  ] as [string, object, ItemId[], ItemId | null][])('offers %s', (_name, needs, items, want) => {
    expect(offers(needs, ...items)).toBe(want);
  });

  it('keeps to what the player chose for as long as there is any', () => {
    const sim = peaceful(one('berries'), one('ration'));
    const p = sim.state.player;
    p.needs.hunger = 30;
    send(sim, { type: 'setQuick', item: 'cleanWater' });
    expect(p.quick).toBeNull();
    send(sim, { type: 'setQuick', item: 'berries' });
    expect(quickItem(p)).toBe('berries');
    run(sim, 1 / 30, { quick: true });
    run(sim, 0.8);
    expect([count(p.pack, 'berries'), quickItem(p)]).toEqual([0, 'ration']);
    send(sim, { type: 'setQuick', item: null });
    expect(p.quick).toBeNull();
  });
});

describe('the bag', () => {
  it('stacks up to the limits, holds 14 stacks and 20 with a satchel', () => {
    for (const item of ITEM_IDS) {
      const pack: Stack[] = [];
      expect(add(pack, 2, item, ITEMS[item].stack * 2 + 1), item).toBe(1);
      expect(pack.map((s) => s.n), item).toEqual([ITEMS[item].stack, ITEMS[item].stack]);
    }
    const { player: p } = peaceful().state;
    expect(stow(p, 'wood', 1000)).toBe(1000 - 14 * 30);
    expect(fits(p, 'wood')).toBe(false);
    p.pack.pop();
    expect(stow(p, 'satchel', 1)).toBe(0);
    expect(stow(p, 'wood', 1000)).toBe(1000 - 6 * 30);
    expect(p.pack).toHaveLength(20);
  });

  it('knows what would fall out without the satchel, unless there is another one', () => {
    const full = Array.from({ length: 16 }, (): Stack => ({ item: 'stone', n: 30 }));
    const satchel = one('satchel');
    const p = peaceful(satchel, ...full).state.player;
    expect([excessWithout(p, satchel), excessWithout(p, p.pack[1]!)]).toEqual([2, 0]);
    expect(p.pack).toHaveLength(17);
    p.pack.push(one('satchel'));
    expect(excessWithout(p, satchel)).toBe(0);
  });

  it('nothing is swung that fell out of a bag that got smaller in the same moment', () => {
    const sim = peaceful(one('satchel'), ...Array.from({ length: 14 }, (): Stack => ({ item: 'stone', n: 30 })), one('club'));
    const p = sim.state.player;
    p.weapon = 'club';
    spawnKept(sim, 'watcher', p.x + 1.3, p.y);
    run(sim, 1 / 30, { action: true, commands: [{ type: 'drop', item: 'satchel', count: 1 }] });
    expect(count(p.pack, 'club')).toBe(0);
    expect(p.weapon).toBe(null);
    expect(p.act?.kind === 'attack' ? p.act.weapon : null).toBe(null);
  });

  it('drops up to what there is, loses nothing, and does not pick it up again by itself', () => {
    const sim = peaceful({ item: 'wood', n: 30 }, { item: 'wood', n: 10 });
    const p = sim.state.player;
    send(sim, { type: 'drop', item: 'wood', count: 12 });
    expect(p.pack).toEqual([{ item: 'wood', n: 28 }]);
    expect(total(sim, 'wood')).toBe(40);
    send(sim, { type: 'drop', item: 'wood', count: 1e9 });
    expect(p.pack).toEqual([]);
    expect(total(sim, 'wood')).toBe(40);
    // Even right underfoot.
    for (const d of sim.state.drops) Object.assign(d, { x: p.x, y: p.y });
    run(sim, 4);
    expect(p.pack).toEqual([]);
    // Coming back over it does not either (#172). A press does, one for each.
    run(sim, 0.6, { move: { x: -0.9, y: 0 } });
    run(sim, 1, { move: { x: 0.9, y: 0 } });
    expect(p.pack).toEqual([]);
    for (const d of sim.state.drops) Object.assign(d, { x: p.x, y: p.y });
    for (let left = sim.state.drops.length - 1; left >= 0; left--) {
      run(sim, 1, { action: true });
      expect(sim.state.drops).toHaveLength(left);
      run(sim, 1 / 30);
    }
    expect(count(p.pack, 'wood')).toBe(40);
    send(sim, { type: 'drop', item: 'wood', count: 5 });
    run(sim, 1);
    run(sim, 0.5, { action: true });
    expect(count(p.pack, 'wood')).toBe(40);
  });

  it('moves stacks: merges them up to the limit, or else swaps, and torches keep their wear', () => {
    const worn: Stack = { item: 'torch', n: 1, wear: 50 };
    const sim = peaceful({ item: 'wood', n: 20 }, { item: 'wood', n: 15 }, { item: 'stone', n: 3 }, { ...worn }, one('torch'));
    const p = sim.state.player;
    send(sim, { type: 'move', from: 1, to: 0 });
    expect(p.pack.slice(0, 3)).toEqual([{ item: 'wood', n: 30 }, { item: 'wood', n: 5 }, { item: 'stone', n: 3 }]);
    send(sim, { type: 'move', from: 2, to: 1 });
    expect(p.pack.slice(1, 3)).toEqual([{ item: 'stone', n: 3 }, { item: 'wood', n: 5 }]);
    send(sim, { type: 'move', from: 3, to: 4 });
    expect(p.pack.slice(3)).toEqual([one('torch'), worn]);
    send(sim, { type: 'move', from: 0, to: 40 });
    expect(p.pack.map((s) => s.item)).toEqual(['stone', 'wood', 'torch', 'torch', 'wood']);
    // Onto a full one: they change places.
    send(sim, { type: 'move', from: 1, to: 4 });
    expect([p.pack[1], p.pack[4]]).toEqual([{ item: 'wood', n: 30 }, { item: 'wood', n: 5 }]);
    expect(total(sim, 'wood')).toBe(35);
  });

  it('ignores nonsense from the screen', () => {
    const sim = peaceful({ item: 'wood', n: 5 }, one('club'), one('lantern'));
    const p = sim.state.player;
    const before = structuredClone(p.pack);
    const bad: unknown[] = [
      { type: 'equip', item: 'spear' }, { type: 'equip', item: 'lantern' }, { type: 'equip', item: 'wood' }, { type: 'equip', item: 'toString' }, { type: 'equip' },
      { type: 'use', item: 'wood' }, { type: 'use', item: 'berries' }, { type: 'use', item: null }, { type: 'setQuick', item: 'wood' }, { type: 'setQuick', item: 'nope' },
      ...[NaN, -3, 0, 0.9, undefined, '2x'].map((n) => ({ type: 'drop', item: 'wood', count: n })), { type: 'drop', item: 'stone', count: 1 },
      ...[NaN, -1, 1.5, undefined].flatMap((n) => [{ type: 'move', from: n, to: 0 }, { type: 'move', from: 0, to: n }]), { type: 'move', from: 9, to: 0 },
      { type: 'craft', recipe: 'nope' }, { type: 'craft', recipe: 'constructor' }, { type: 'craft' }, { type: 'nothing' }, null, undefined, 7, 'use',
    ];
    for (const c of bad) expect(() => send(sim, c as Command), JSON.stringify(c)).not.toThrow();
    expect(p.pack).toEqual(before);
    expect([p.weapon, p.quick, p.wants, p.act, sim.state.drops.length]).toEqual([null, null, null, null, 0]);
  });
});

describe('weapons and tools', () => {
  it('uses the best tool carried for a job, whatever is in the hand', () => {
    const sim = peaceful(one('stoneAxe'), one('club'));
    const p = sim.state.player;
    expect(bestTool(p, 'chop')).toEqual({ item: 'stoneAxe', power: 20 });
    expect(bestTool(p, 'mine').power).toBe(0);
    p.pack.push(one('stonePick'));
    expect(bestTool(p, 'mine').item).toBe('stonePick');
    p.pack.push(one('machete'), one('steelPick'));
    expect(bestTool(p, 'mine')).toEqual({ item: 'steelPick', power: 40 });
    // Better at fighting, not at felling.
    expect(bestTool(p, 'chop').item).toBe('stoneAxe');
    expect(p.weapon).toBeNull();
    send(sim, { type: 'equip', item: 'club' });
    expect([p.weapon, bestTool(p, 'chop').item]).toEqual(['club', 'stoneAxe']);
    send(sim, { type: 'equip', item: null });
    expect(p.weapon).toBeNull();
  });

  it.each([['pine', 'stoneAxe'], ['boulder', 'stonePick']] as const)('fells a %s with the %s from the bag, and what the player chose stays in the hand', (kind, tool) => {
    // Bare hands would need far more strokes at the pine and never break the boulder. At night, because a torch that leaves the hand goes out.
    for (const weapon of ['club', 'torch', 'bow', null] as const) {
      const sim = peaceful(one(tool), { item: 'arrow', n: 3 }, ...(weapon ? [one(weapon)] : []));
      const p = sim.state.player;
      sim.state.tick = 400 * 30;
      const tile = beside(sim, kind);
      send(sim, { type: 'equip', item: weapon });
      const held = new Set<ItemId | null>();
      let strokes = 0;
      const felled = until(sim, 10, (s) => {
        held.add(p.weapon);
        strokes += s.events.filter((e) => e.type === 'nodeHit' && e.node === tile).length;
        return !s.nodeOn(s.area, tile);
      }, () => ({ action: true }));
      expect(felled, `${weapon}`).toBeGreaterThan(0);
      // And not once the work is over either.
      run(sim, 1);
      held.add(p.weapon);
      expect([strokes, ...held], `${weapon}`).toEqual([5, weapon]);
    }
  });

  /** In the middle of a swing at a Kept that stands still and does not fall. */
  const swinging = (weapon: ItemId, ...more: Stack[]) => {
    const sim = peaceful(one(weapon), ...more);
    const p = sim.state.player;
    p.weapon = weapon;
    const k = Object.assign(spawnKept(sim, 'watcher', p.x + 1.5, p.y), { mode: 'recover', until: 99, hp: 1e6 });
    run(sim, 0.1, { action: true });
    expect(p.act).toMatchObject({ kind: 'attack', done: false, weapon });
    return { sim, p, k };
  };

  it('a change of weapon in the middle of a swing counts from the next one', () => {
    const { sim, p, k } = swinging('club', one('spear'));
    send(sim, { type: 'equip', item: 'spear' });
    expect([p.weapon, p.act]).toEqual(['spear', expect.objectContaining({ weapon: 'club' })]);
    const blows: number[] = [];
    until(sim, 3, (s) => (s.events.forEach((e) => e.type === 'keptHit' && blows.push(Math.round(e.damage / 1.5))), blows.length === 2), () => (Object.assign(k, { mode: 'recover', t: 0, until: 99, x: p.x + 1.5, y: p.y }), { action: true }));
    expect(blows).toEqual([14, 22]);
  });

  it('dropping the weapon in the middle of a swing ends the swing, and the hand is empty', () => {
    for (const weapon of ['club', 'bow'] as const) {
      const { sim, p, k } = swinging(weapon, { item: 'arrow', n: 3 });
      send(sim, { type: 'drop', item: weapon, count: 1 });
      expect([p.weapon, p.act]).toEqual([null, null]);
      run(sim, 1);
      expect([k.hp, count(p.pack, 'arrow'), sim.state.arrows.length]).toEqual([1e6, 3, 0]);
    }
  });

  it('losing everything at any moment is safe', () => {
    for (const start of [{ quick: true }, { action: true }, { dodge: true }]) {
      for (let wait = 1; wait < 25; wait += 3) {
        const { sim, p, k } = swinging('spear', one('bandage'));
        p.hp = 30;
        run(sim, 1 / 30, start);
        run(sim, wait / 30);
        const hp = k.hp;
        p.pack.length = 0;
        run(sim, 2);
        expect([p.weapon, p.wants, p.act, k.hp]).toEqual([null, null, null, hp]);
        expect(p.hp).toBeLessThan(35);
      }
    }
  });

  it('keeps a second one of the same weapon in the hand', () => {
    const sim = peaceful(one('club'), one('club'));
    sim.state.player.weapon = 'club';
    send(sim, { type: 'drop', item: 'club', count: 1 });
    expect(sim.state.player.weapon).toBe('club');
  });
});

describe('water', () => {
  /** Next to a water tile, on ground that can be stood on. */
  const bank = (sim: Sim, fresh: boolean) => {
    const { area, state: { player: p } } = sim;
    for (let i = 0; i < area.ground.length; i++) {
      const x = i % area.w;
      const y = Math.floor(i / area.w);
      if (area.ground[i] !== G.shallow || !!area.fresh[i] !== fresh || !sim.paths.open(area, x + 1, y) || area.ground[i + 1] === G.shallow) continue;
      Object.assign(p, { x: x + 1.5, y: y + 0.5, prevX: x + 1.5, prevY: y + 0.5, facing: Math.PI });
      for (const n of area.nodes) sim.nodeChange('test', n.tile).back = 1e9;
      return;
    }
    throw new Error('no bank');
  };

  it('is drawn from the pond one at a time while the button is held, up to three, or ten with a waterskin', () => {
    const sim = peaceful();
    const p = sim.state.player;
    bank(sim, true);
    expect(pickTarget(sim)).toMatchObject({ verb: 'fill' });
    run(sim, WATER.time + 0.1, { action: true });
    expect(p.pack).toEqual([{ item: 'dirtyWater', n: 1 }]);
    run(sim, 20, { action: true });
    expect(p.pack).toEqual([{ item: 'dirtyWater', n: 3 }]);
    expect(pickTarget(sim)).toMatchObject({ verb: 'fill', obstacle: 'noWaterskin' });
    p.pack.push(one('waterskin'));
    run(sim, 20, { action: true });
    expect(p.pack).toEqual([{ item: 'dirtyWater', n: 10 }, one('waterskin')]);
    expect(pickTarget(sim)).toMatchObject({ verb: 'fill', obstacle: 'enoughWater' });
    p.pack.splice(0, 2, ...Array.from({ length: 14 }, () => ({ item: 'stone' as const, n: 30 })));
    expect(pickTarget(sim)).toMatchObject({ verb: 'fill', obstacle: 'bagFull' });
  });

  it('comes after everything that can be used up, so that a held thumb gets to the reeds', () => {
    const sim = peaceful();
    bank(sim, true);
    const reeds = sim.area.nodes.find((n) => n.kind === 'reeds' && sim.area.fresh[n.tile + 1])!;
    delete sim.state.nodes.test![reeds.tile];
    Object.assign(sim.state.player, { x: reeds.x, y: reeds.y, facing: 0 });
    expect(pickTarget(sim)).toMatchObject({ verb: 'gather', kind: 'reeds' });
  });

  it('is not offered at the sea, which is salt', () => {
    const sim = peaceful();
    bank(sim, false);
    expect(pickTarget(sim)).toBeNull();
  });

  it('keeps a player alive who has nothing else, at the price of some health', () => {
    const sim = peaceful();
    const p = sim.state.player;
    bank(sim, true);
    let drunk = 0;
    // Three days without food would starve them, so only the water counts here.
    until(sim, 1440, (s) => ((drunk += s.events.filter((e) => e.type === 'used').length), p.defeated), () => {
      p.needs.hunger = 80;
      p.needs.warmth = 80;
      return { quick: p.needs.thirst < 45 && !p.act, action: count(p.pack, 'dirtyWater') < 2 };
    });
    expect(p.defeated).toBe(false);
    expect(drunk).toBeGreaterThan(5);
    expect(p.hp).toBeGreaterThan(50);
  });
});

describe('a bow in the dark', () => {
  const NIGHT = 400 * 30;
  /** With a bow, on the open beach, with one Kept standing still at a distance. */
  const archer = (tick: number, away: number) => {
    const sim = peaceful(one('bow'), { item: 'arrow', n: 5 });
    sim.state.tick = tick;
    const p = sim.state.player;
    p.weapon = 'bow';
    const k = Object.assign(spawnKept(sim, 'watcher', p.x + away, p.y), { mode: 'recover', until: 99 });
    return { sim, p, k };
  };

  it('does not point out a Kept that the player cannot see', () => {
    for (const away of [4.5, 6, 9]) {
      const { sim, k } = archer(NIGHT, away);
      expect(pickTarget(sim), `${away} m`).toBeNull();
      // Held anyway: no shot, and nothing that would betray it.
      run(sim, 1, { action: true });
      expect([sim.state.player.aim, sim.state.arrows.length, count(sim.state.player.pack, 'arrow')]).toEqual([null, 0, 5]);
      // By day it is there.
      sim.state.tick = 100 * 30;
      expect(pickTarget(sim)).toMatchObject({ verb: 'attack', foe: k });
    }
  });

  it('offers the shot at one near enough to be seen, or in the light of a fire', () => {
    expect(pickTarget(archer(NIGHT, LIGHTS.bare.radius - 0.5).sim)).toMatchObject({ verb: 'attack' });
    const { sim, k } = archer(NIGHT, 9);
    sim.lamps.push({ kind: 'campfire', area: 'test', x: k.x + 3, y: k.y });
    expect(pickTarget(sim)).toMatchObject({ verb: 'attack', foe: k });
    sim.state.player.pack.push(one('lantern'));
    sim.lamps.length = 0;
    k.x = sim.state.player.x + 8;
    expect(pickTarget(sim)).toMatchObject({ verb: 'attack', foe: k });
  });

  it('lets go of one that steps back into the dark while the bow is drawn', () => {
    const { sim, p, k } = archer(NIGHT, 3.5);
    run(sim, 0.1, { action: true });
    expect(p.act?.kind).toBe('attack');
    const { facing } = p;
    k.x += 2;
    k.y += 2;
    run(sim, 0.1, { action: true });
    expect([p.aim, p.facing]).toEqual([null, facing]);
  });
});
