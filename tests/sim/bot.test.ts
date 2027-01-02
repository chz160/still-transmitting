import { describe, expect, it } from 'vitest';
import { AnimalSigns } from '../../src/audio/animalSigns.ts';
import { Signs } from '../../src/audio/signs.ts';
import { Bot } from '../../src/bot/bot.ts';
import { badNumbers, Twin, wrongWith } from '../../src/bot/check.ts';
import { loot, tidy } from '../../src/bot/layers/bag.ts';
import { GOALS, goals } from '../../src/bot/layers/goals.ts';
import { exploring } from '../../src/bot/layers/explore.ts';
import { Escape } from '../../src/bot/layers/escape.ts';
import { Fight } from '../../src/bot/layers/fight.ts';
import { Hunt } from '../../src/bot/layers/hunt.ts';
import { needs, remedy } from '../../src/bot/layers/needs.ts';
import { sleeping } from '../../src/bot/layers/sleep.ts';
import { Mind, type Layer } from '../../src/bot/mind.ts';
import { wayOut } from '../../src/bot/places.ts';
import { blank, gearOf, play, Rut, type Result } from '../../src/bot/play.ts';
import { failures, missed, passed, snags, summary, table } from '../../src/bot/report.ts';
import { feed, gather, obtain, spare, wants } from '../../src/bot/work.ts';
import { ANIMALS } from '../../src/data/animals.ts';
import { BOT, CARRY, SEWS, STYLES, type StyleId } from '../../src/data/bot.ts';
import { TIME } from '../../src/data/light.ts';
import { PLAYER, TICK_RATE } from '../../src/data/tuning.ts';
import { newGame } from '../../src/sim/newGame.ts';
import { count, PACK_STACKS } from '../../src/sim/pack.ts';
import { heightAt } from '../../src/sim/world/area.ts';
import { getArea } from '../../src/sim/world/world.ts';
import { canStand } from '../../src/sim/move.ts';
import { lineClear } from '../../src/sim/path.ts';
import { hashState } from '../../src/sim/save.ts';
import type { Sim } from '../../src/sim/sim.ts';
import { removePiece } from '../../src/sim/systems/structures.ts';
import { spawnKept } from '../../src/sim/systems/kept.ts';
import { spawnAnimal } from '../../src/sim/systems/animals.ts';
import { setWeather } from '../../src/sim/systems/weather.ts';
import { sees } from '../../src/sim/systems/light.ts';
import { idleInput, type Input, type Stack } from '../../src/sim/types.ts';
import { bare, FIELD, fill, mark, raise, standAt } from '../helpers/build.ts';
import { captive } from '../helpers/captive.ts';
import { bout } from '../helpers/fighter.ts';
import { run } from '../helpers/inputs.ts';

/** All the small sounds that the game makes. */
const EARS = () => [new Signs(), new AnimalSigns()];
const FRAME = [...Object.keys(idleInput()), 'view'].sort();

/** Lets some of the layers play, in this order. */
function letPlay(sim: Sim, layers: readonly Layer[], seconds: number, { style = 'careful' as StyleId, done = (() => false) as () => boolean, mind = new Mind({ seed: 1, style }) } = {}): { m: Mind; inputs: Input[] } {
  const m = mind;
  const inputs: Input[] = [];
  for (let i = 0; i < seconds * TICK_RATE && !done(); i++) {
    m.perceive(sim);
    let act = null;
    for (const layer of layers) if ((act = layer.think(m))) break;
    inputs.push(m.toInput(act));
    sim.step(inputs.at(-1)!);
  }
  return { m, inputs };
}
const field = (time = TIME.start): Sim => {
  const sim = bare(newGame({ seed: 1, area: 'test', peaceful: true }));
  sim.state.tick = Math.round((time - TIME.start) * TICK_RATE);
  standAt(sim, FIELD.x + 0.5, FIELD.y + 0.5);
  return sim;
};

describe('the bot has the same means as a person', () => {
  it('gives back an Input for every tick and never touches the game itself', () => {
    let ticks = 0;
    for (const area of ['test', 'island'] as const) {
      const sim = newGame({ seed: 3, area });
      const bot = new Bot({ seed: 3, ears: EARS() });
      for (let i = 0; i < 100 * TICK_RATE; i++) {
        const before = hashState(sim.state);
        const input = bot.think(sim);
        if (hashState(sim.state) !== before) expect.fail(`${bot.doing.why} changed the state at tick ${sim.state.tick}`);
        // Nothing but what a stick, three buttons and the pages of the bag can send, and how the picture is turned.
        expect(Object.keys(input).sort()).toEqual(FRAME);
        expect(Math.hypot(input.move.x, input.move.y)).toBeLessThanOrEqual(1 + 1e-9);
        expect(JSON.parse(JSON.stringify(input))).toEqual(input);
        sim.step(input);
        ticks++;
      }
      expect(sim.state.player.pack.length, area).toBeGreaterThan(area === 'island' ? 3 : 0);
    }
    expect(ticks).toBe(6000);
  });

  it('does not know of a Kept that nobody could see', () => {
    // One in the dark, one in the picture by day.
    for (const [time, seen] of [[TIME.nightStarts + 30, false], [TIME.start + 60, true]] as const) {
      const first = (kept: boolean) => {
        const sim = field(time);
        if (kept) {
          const k = spawnKept(sim, 'watcher', FIELD.x + 7, FIELD.y + 0.5);
          expect(sees(sim, k)).toBe(seen);
        }
        const bot = new Bot({ seed: 1 });
        return { input: bot.think(sim), kept: bot.mind.view.kept.length };
      };
      const [without, with_] = [first(false), first(true)];
      expect(with_.kept).toBe(seen ? 1 : 0);
      if (seen) expect(with_.input).not.toEqual(without.input);
      else expect(with_.input).toEqual(without.input);
    }
  });

  it('remembers only the ground that was in the picture', () => {
    const sim = newGame({ seed: 1, area: 'island' });
    const bot = new Bot({ seed: 1 });
    bot.think(sim);
    const { known, nodes, area } = bot.mind.memory;
    const n = known.reduce((a, b) => a + b, 0);
    expect(n).toBeGreaterThan(100);
    expect(n).toBeLessThan(800);
    const p = sim.state.player;
    for (const o of nodes.values()) expect(Math.hypot(o.x - p.x, o.y - p.y)).toBeLessThan(16);
    expect(nodes.size).toBeLessThan(area.nodes.length / 10);
  });

  it('does not learn of what lies, grows or stands in the dark', () => {
    for (const [time, seen] of [[TIME.nightStarts + 30, false], [TIME.start + 60, true]] as const) {
      const sim = newGame({ seed: 1, area: 'test', peaceful: true });
      raise(bare(sim), 'storage', FIELD.x + 7, FIELD.y);
      sim.state.tick = Math.round((time - TIME.start) * TICK_RATE);
      standAt(sim, FIELD.x + 0.5, FIELD.y + 0.5);
      // One plant of its own is back, as far off as the box.
      const node = sim.area.nodes.find((n) => Math.abs(Math.hypot(n.x - sim.state.player.x, n.y - sim.state.player.y) - 7) < 1.5)!;
      delete sim.nodeChange(sim.area.id, node.tile).back;
      sim.state.drops.push({ id: 9001, area: 'test', x: FIELD.x + 6.5, y: FIELD.y + 2.5, item: 'wood', n: 1, delay: 0 });
      const m = new Mind({ seed: 1 });
      m.perceive(sim);
      const knows = { node: m.memory.nodes.has(node.tile), ground: m.memory.isKnown(node.x, node.y), drop: m.view.drops.length > 0, piece: m.memory.pieces().length > 0 };
      expect(knows).toEqual({ node: seen, ground: seen, drop: seen, piece: seen });
      // What is at its feet it can make out at any time.
      expect(m.memory.isKnown(FIELD.x + 1.5, FIELD.y + 0.5)).toBe(true);
    }
  });

  it('does not know what happens to its camp while it is away', () => {
    const sim = field();
    const box = raise(sim, 'storage', FIELD.x + 2, FIELD.y);
    box.box = [{ item: 'wood', n: 5 }];
    const m = new Mind({ seed: 1 });
    const from = (x: number) => {
      standAt(sim, x, FIELD.y + 0.5);
      m.perceive(sim);
      return m.memory.pieces().map((s) => s.box?.[0]?.n);
    };
    expect(from(FIELD.x + 0.5)).toEqual([5]);
    expect(from(FIELD.x - 14)).toEqual([5]);
    box.box[0]!.n = 3;
    expect(from(FIELD.x - 14)).toEqual([5]);
    expect(from(FIELD.x + 0.5)).toEqual([3]);
    // And the hand that reaches in finds what is there right now.
    box.box[0]!.n = 2;
    expect(m.memory.pieces()[0]!.box![0]!.n).toBe(2);
    from(FIELD.x - 14);
    removePiece(sim, box, true);
    expect(from(FIELD.x - 14)).toEqual([2]);
    expect(from(FIELD.x + 0.5)).toEqual([]);
  });

  it('plays the same game again from the same seed, and another from another', () => {
    const [a, b, c] = [play({ seed: 5, days: 1 }), play({ seed: 5, days: 1 }), play({ seed: 6, days: 1 })];
    expect(b).toEqual(a);
    expect({ ...c, seed: 5 }).not.toEqual(a);
  });
});

describe('each layer on its own', () => {
  it('eats and drinks before it hurts, and boiled water before that of the pond', () => {
    const sim = field();
    const p = sim.state.player;
    p.pack = [{ item: 'dirtyWater', n: 3 }, { item: 'cleanWater', n: 3 }, { item: 'berries', n: 5 }, { item: 'rawMeat', n: 2 }];
    p.needs.thirst = 40;
    p.needs.hunger = 60;
    const { m } = letPlay(sim, [needs], 8);
    expect(p.needs.thirst).toBeGreaterThan(70);
    expect(p.needs.hunger).toBeGreaterThan(75);
    expect([m.have('dirtyWater'), m.have('rawMeat')]).toEqual([3, 2]);
    expect(m.have('cleanWater')).toBeLessThan(3);
    // Berries quench a little, but nobody drinks them.
    p.pack = [{ item: 'berries', n: 5 }];
    p.needs.thirst = 40;
    m.perceive(sim);
    expect(remedy(m, 'thirst')).toBeNull();
  });

  it('fetches as many drinks as it can carry, and does not stay at the water for more', () => {
    for (const [skin, most] of [[false, 3], [true, 10]] as const) {
      const sim = field();
      const p = sim.state.player;
      const { fresh, w } = sim.area;
      const pond = fresh.findIndex((f, i) => !!f && !fresh[i + 1] && sim.paths.open(sim.area, (i % w) + 1, Math.floor(i / w)));
      const [x, y] = [(pond % w) + 1.5, Math.floor(pond / w) + 0.5];
      standAt(sim, x, y, Math.PI);
      p.pack = [{ item: 'herbTea', n: 1 }, ...(skin ? [{ item: 'waterskin' as const, n: 1 }] : [])];
      let last: string | null = '';
      const { m } = letPlay(sim, [{ think: (m) => { const act = obtain(m, 'dirtyWater', 20, 'test'); last = act && act.why; return act; } } as Layer], 20);
      expect([last, m.have('dirtyWater')], `${skin}`).toEqual([null, most - 1]);
      // What is boiled takes the place of what it was, so that goes on.
      raise(sim, 'campfire', Math.floor(x) + 1, Math.floor(y));
      letPlay(sim, [{ think: (m) => obtain(m, 'cleanWater', 2, 'test') } as Layer], 20, { mind: m });
      expect([m.have('cleanWater'), m.have('dirtyWater')], `${skin}`).toEqual([2, most - 3]);
    }
  });

  it('does not go from bank to bank with a bag that is full of things that it needs', () => {
    const sim = field();
    const p = sim.state.player;
    const { fresh, w } = sim.area;
    const pond = fresh.findIndex((f, i) => !!f && !fresh[i + 1] && sim.paths.open(sim.area, (i % w) + 1, Math.floor(i / w)));
    standAt(sim, (pond % w) + 1.5, Math.floor(pond / w) + 0.5, Math.PI);
    const go = (seconds: number) => {
      const why: (string | null)[] = [];
      letPlay(sim, [{ think: (m) => { const act = obtain(m, 'dirtyWater', 2, 'test'); why.push(act && act.why); return act; } } as Layer], seconds);
      return why;
    };
    p.pack = Array.from({ length: 13 }, () => ({ item: 'arrow', n: 30 }));
    expect(go(1 / TICK_RATE)).toEqual(['test: water']);
    p.pack.push({ item: 'arrow', n: 30 });
    expect(new Set(go(10))).toEqual(new Set([null]));
    // What it can do without makes room for it.
    p.pack[0] = { item: 'feather', n: 1 };
    expect(go(1)).toEqual(expect.arrayContaining(['drops feather', 'test: water']));
  });

  it('leaves the water that it has no room for in its pack in the cave, and does not turn back for it', () => {
    const sim = captive({ pack: false });
    const p = sim.state.player;
    sim.state.kept.length = 0;
    const heap = getArea('tidewell').cave!.heap!;
    sim.state.packs = [{ id: 900, area: 'tidewell', ...heap, pack: [{ item: 'cleanWater', n: 8 }, { item: 'wood', n: 2 }], weapon: null, quick: null }];
    standAt(sim, heap.x - 2, heap.y);
    p.held = false;
    const escape = new Escape(new Fight());
    letPlay(sim, [escape], 90, { done: () => sim.area.id === 'island' });
    expect(count(p.pack, 'cleanWater')).toBe(3);
    expect(sim.state.packs[0]!.pack).toEqual([{ item: 'cleanWater', n: 5 }]);
    expect(sim.area.id).toBe('island');
  });

  it('takes all key gear out of the pack of somebody who has died, also with a full bag, for which it throws away what it can spare (#217)', () => {
    // A newcomer with the modulator at home took the lantern out of such a heap, had no place left, forgot the mask under it, and never came back into the Choir.
    const gear = ['lantern', 'machete', 'steelPick', 'filterMask'] as const;
    const full: Stack[] = [{ item: 'torch', n: 1 }, { item: 'bandage', n: 2 }, { item: 'berries', n: 9 }, { item: 'stoneAxe', n: 1 }, { item: 'cleanWater', n: 3 }, { item: 'spear', n: 1 }, { item: 'stonePick', n: 1 }, { item: 'wood', n: 5 }, { item: 'cookedMeat', n: 8 }, { item: 'poultice', n: 1 }, { item: 'decoy', n: 1 }, { item: 'ration', n: 1 }, { item: 'scrap', n: 2 }, { item: 'rope', n: 1 }];
    const heap = getArea('tidewell').cave!.heap!;
    const lost = { id: 900, pack: [{ item: 'stoneAxe', n: 1 }, { item: 'cookedMeat', n: 10 }, ...gear.map((item) => ({ item, n: 1 }))] as Stack[], weapon: null, quick: null };
    const has = (sim: Sim) => gear.filter((item) => count(sim.state.player.pack, item));
    // Under the ground.
    const cave = captive({ pack: false });
    Object.assign(cave.state.player, { held: false, pack: structuredClone(full) });
    cave.state.kept.length = 0;
    cave.state.packs = [{ ...structuredClone(lost), area: 'tidewell', ...heap }];
    standAt(cave, heap.x - 2, heap.y);
    const mind = new Mind({ seed: 1, end: 'transmit' });
    mind.bags = [{ map: 'tidewell', at: { ...heap } }];
    letPlay(cave, [new Escape(new Fight())], 30, { mind, done: () => has(cave).length === gear.length });
    expect(has(cave)).toEqual(gear);
    // What was needed and did not fit is not worth another way.
    mind.perceive(cave);
    expect(mind.bags).toEqual([]);
    // And on the island.
    const open = field();
    open.state.player.pack = structuredClone(full);
    open.state.packs = [{ ...structuredClone(lost), area: 'test', x: FIELD.x + 3, y: FIELD.y }];
    letPlay(open, [loot], 30, { done: () => has(open).length === gear.length });
    expect(has(open)).toEqual(gear);
    // Whoever has no use for it any more throws nothing away for it.
    const late = field();
    late.state.player.pack = structuredClone(full);
    late.state.packs = [{ ...structuredClone(lost), area: 'test', x: FIELD.x + 1, y: FIELD.y }];
    const done = new Mind({ seed: 1, end: 'transmit' });
    done.decided = true;
    letPlay(late, [loot], 10, { mind: done });
    expect(has(late)).toEqual([]);
  });

  it('goes to its fire sooner on a wet night than on a dry one', () => {
    const warmth = (what: 'clear' | 'rain', style: StyleId = 'careful') => {
      const sim = field(TIME.nightStarts + 20);
      setWeather(sim, what);
      raise(sim, 'campfire', FIELD.x + 6, FIELD.y);
      const p = sim.state.player;
      p.needs.warmth = 22;
      letPlay(sim, [needs], 12, { style });
      return p.needs.warmth;
    };
    expect(warmth('rain')).toBeGreaterThan(35);
    expect(warmth('clear')).toBeLessThan(22);
    expect(warmth('rain', 'careless')).toBeLessThan(warmth('clear'));
  });

  it('goes to a fire that is near when the rain weakens it by day, and stays until it is warm through (#181)', () => {
    const left = (style: StyleId, away: number, warm = 22) => {
      const sim = field(150);
      setWeather(sim, 'rain');
      raise(sim, 'campfire', FIELD.x + away, FIELD.y);
      const p = sim.state.player;
      p.needs.warmth = warm;
      letPlay(sim, [needs], 25, { style });
      return p.needs.warmth;
    };
    expect(left('careful', 8)).toBeGreaterThan(BOT.warmThrough);
    // One that is only wet goes on with its work, and so does one that takes no care.
    expect(left('careful', 8, 70)).toBeLessThan(60);
    expect(left('careless', 8)).toBeLessThan(25);
  });

  it('throws out what it can spare, and does not pick it up again', () => {
    const sim = field();
    const m = new Mind({ seed: 1 });
    const pack = sim.state.player.pack;
    const next = () => {
      m.perceive(sim);
      const from = spare(m)!;
      return from === null ? null : pack.splice(from, 1)[0]!.item;
    };
    pack.push({ item: 'leaves', n: 30 }, { item: 'leaves', n: 8 }, { item: 'fibre', n: 5 }, { item: 'resin', n: 2 }, { item: 'spear', n: 1 }, { item: 'berries', n: 4 });
    m.perceive(sim);
    for (const item of ['leaves', 'resin', 'fibre'] as const) m.need(item);
    // More leaves than it can use, even though it needs some.
    expect(next()).toBe('leaves');
    expect(wants(m, 'leaves')).toBe(false);
    // All the rest is needed right now.
    pack.splice(0, 1);
    expect(next()).toBeNull();
    // Two goals that take turns do not throw out each other's things: the one that nobody has asked for the longest goes.
    run(sim, 3);
    m.perceive(sim);
    m.need('resin');
    expect(next()).toBe('fibre');
    expect(pack.map((s) => s.item)).toEqual(['resin', 'spear', 'berries']);
  });

  it('fells no tree if it has no room for the wood and can spare nothing', () => {
    const sim = newGame({ seed: 1, area: 'test', peaceful: true });
    const p = sim.state.player;
    const m = new Mind({ seed: 1 });
    m.perceive(sim);
    const act = () => {
      m.perceive(sim);
      return gather(m, { wood: { worth: 1, most: 6 } }, 'wood');
    };
    p.pack = [{ item: 'stoneAxe', n: 1 }, ...Array.from({ length: 13 }, () => ({ item: 'arrow' as const, n: 30 }))];
    expect(act()).toBeNull();
    // Some more goes onto a stack that is there, or into the place of something that it can do without.
    p.pack[13] = { item: 'wood', n: 1 };
    expect(act()?.why).toMatch(/^wood: /);
    p.pack[13] = { item: 'feather', n: 1 };
    expect(act()?.why).toMatch(/^wood: /);
  });

  it('does not throw out the wood that it is bringing to its fire, however full the bag is', () => {
    const sim = field();
    standAt(sim, FIELD.x - 4.5, FIELD.y + 0.5);
    const fire = raise(sim, 'campfire', FIELD.x + 4, FIELD.y);
    fire.burns = 0;
    sim.base.refresh();
    const p = sim.state.player;
    p.pack = [{ item: 'wood', n: 1 }, ...Array.from({ length: 13 }, () => ({ item: 'arrow' as const, n: 30 }))];
    // It has just got that for the fire.
    const mind = new Mind({ seed: 1 });
    mind.perceive(sim);
    mind.need('wood');
    const { inputs } = letPlay(sim, [tidy, { name: 'feeds', think: (m) => feed(m, fire, 'test') }], 15, { mind, done: () => fire.burns! > 0 });
    expect(inputs.flatMap((i) => i.commands)).toEqual([]);
    expect(fire.burns).toBeGreaterThan(sim.state.tick);
  });

  it('takes back what it has thrown out when it has a use for it, also out of its sight, and fells no tree for that', () => {
    for (const away of [4, 15]) {
      const sim = newGame({ seed: 1, area: 'test', peaceful: true });
      const p = sim.state.player;
      p.pack = [{ item: 'stoneAxe', n: 1 }, { item: 'wood', n: 6 }];
      const mind = new Mind({ seed: 1, style: 'careful' });
      let blows = 0;
      sim.step({ ...idleInput(), commands: [{ type: 'drop', item: 'wood', count: 6 }] });
      letPlay(sim, [], 1, { mind });
      const pile = { ...sim.state.drops[0]! };
      letPlay(sim, [{ name: 'away', think: () => ({ why: 'goes', move: { x: Math.cos((11 * Math.PI) / 8), y: Math.sin((11 * Math.PI) / 8) } }) }], 25, { mind, done: () => Math.hypot(p.x - pile.x, p.y - pile.y) > away });
      expect(Math.hypot(p.x - pile.x, p.y - pile.y)).toBeGreaterThan(away);
      mind.perceive(sim);
      expect(mind.view.drops).toHaveLength(away > 10 ? 0 : 1);
      expect(count(p.pack, 'wood')).toBe(0);
      letPlay(sim, [{ name: 'fetch', think: (m) => gather(m, { wood: { worth: 1, most: 6 } }, 'wood') }], 30, {
        mind,
        done: () => {
          blows += sim.events.filter((e) => e.type === 'nodeHit').length;
          return count(p.pack, 'wood') > 0;
        },
      });
      expect(count(p.pack, 'wood')).toBe(6);
      expect(blows).toBe(0);
      // Once it sees that nothing lies there any more, it does not go there again.
      mind.perceive(sim);
      expect(mind.memory.thrown.size).toBe(0);
    }
  });

  describe('goes for a pile of its own that lies beside something else', () => {
    /** A bot some steps away from a pile, and what it does to get wood. It has seen the whole map, so it knows of that and of all that grows. */
    const fetch = (sim: Sim, pile: { x: number; y: number }, from: { x: number; y: number }, seconds = 25) => {
      const p = sim.state.player;
      sim.state.drops = [{ id: 900, area: 'test', ...pile, item: 'wood', n: 6, delay: 0, shed: true }];
      standAt(sim, from.x, from.y, Math.atan2(pile.y - from.y, pile.x - from.x));
      const said: string[] = [];
      const mind = new Mind({ seed: 1, style: 'careful', log: (line) => said.push(line) });
      mind.perceive(sim);
      mind.memory.known.fill(1);
      for (const n of sim.area.nodes) if (sim.nodeOn(sim.area, n.tile)) mind.memory.nodes.set(n.tile, { ...n });
      mind.memory.lookForThrown({ ...mind.view, drops: sim.state.drops });
      const done: string[] = [];
      const { inputs } = letPlay(sim, [{ name: 'fetch', think: (m) => gather(m, { wood: { worth: 1, most: 6 } }, 'wood') }], seconds, {
        mind,
        done: () => {
          done.push(...sim.events.map((e) => e.type).filter((type) => ['nodeHit', 'rummage', 'worked', 'fill'].includes(type)));
          return count(p.pack, 'wood') > 0;
        },
      });
      return { took: count(p.pack, 'wood'), left: sim.state.drops.length, stuck: mind.legs.stuck, done, said, seconds: inputs.length / TICK_RATE };
    };
    const open = (sim: Sim, x: number, y: number) => canStand(sim, sim.area, x, y, PLAYER.radius, heightAt(sim.area, Math.floor(x), Math.floor(y)));

    it('from the side where a bush, a tree or a rock is out of reach', () => {
      const kinds = new Set<string>();
      for (const kind of ['bush', 'fern', 'pine', 'birch', 'stones', 'rock'] as const) {
        for (const n of newGame({ seed: 1, area: 'test' }).area.nodes.filter((o) => o.kind === kind).slice(0, 6)) {
          for (let i = 0; i < 4; i++) {
            const sim = bare(newGame({ seed: 1, area: 'test', peaceful: true }));
            // Only this one grows, and it has the button wherever it is in reach: it can be worked on.
            delete sim.nodeChange('test', n.tile).back;
            // It has enough of all that could be had there by the way.
            sim.state.player.pack = [{ item: 'stoneAxe', n: 1 }, { item: 'stonePick', n: 1 }, ...(['fibre', 'leaves', 'berries', 'stone', 'herbs', 'resin'] as const).map((item) => ({ item, n: CARRY[item]! }))];
            const [c, s] = [Math.cos((i * Math.PI) / 2), Math.sin((i * Math.PI) / 2)];
            const pile = { x: n.x + c * 0.9, y: n.y + s * 0.9 };
            // It comes past the plant, so that this has the button first.
            const from = { x: n.x - c * 3, y: n.y - s * 3 };
            if (!open(sim, pile.x, pile.y) || !open(sim, from.x, from.y) || !open(sim, n.x + c * 2.4, n.y + s * 2.4) || !sim.paths.find(sim.area, from, pile, { near: 0, who: 'player' })) continue;
            kinds.add(kind);
            const r = fetch(sim, pile, from);
            expect(r, `${kind} at ${n.x}, ${n.y}, side ${i}: ${r.said.join('; ')}`).toMatchObject({ took: 6, left: 0, stuck: 0, done: [] });
          }
        }
      }
      expect(kinds.size).toBeGreaterThan(3);
    });

    it('and beside water', () => {
      const { area } = newGame({ seed: 1, area: 'test' });
      let shores = 0;
      area.fresh.forEach((f, i) => {
        const [x, y] = [(i % area.w) + 0.5, Math.floor(i / area.w) + 0.5];
        const sim = bare(newGame({ seed: 1, area: 'test', peaceful: true }));
        if (!f || area.fresh[i + 1] || ![1, 2, 3, 4].every((d) => open(sim, x + d, y))) return;
        shores++;
        const r = fetch(sim, { x: x + 1, y }, { x: x + 1.6, y });
        expect(r, `at ${x}, ${y}: ${r.said.join('; ')}`).toMatchObject({ took: 6, left: 0, stuck: 0, done: [] });
      });
      expect(shores).toBeGreaterThan(0);
    });

    it('and leaves it there if something else has the button on every side of it, but not for what it could not work on', () => {
      const around = [[1, 0], [-2, 0], [0, 2], [0, -2]] as const;
      const pile = { x: FIELD.x + 0.5, y: FIELD.y + 0.5 };
      const from = { x: pile.x + 3, y: pile.y + 3 };
      const site = (pack: { item: 'stoneAxe' | 'rope'; n: number }[]) => {
        const sim = bare(newGame({ seed: 1, area: 'test', peaceful: true }));
        // Gates that are only marked out. They take rope and wood.
        for (const [dx, dy] of around) mark(sim, 'gate', FIELD.x + dx, FIELD.y + dy);
        const tree = sim.area.nodes.filter((n) => n.kind === 'pine' && Math.hypot(n.x - pile.x, n.y - pile.y) > 6).sort((a, b) => Math.hypot(a.x - pile.x, a.y - pile.y) - Math.hypot(b.x - pile.x, b.y - pile.y))[0]!;
        delete sim.nodeChange('test', tree.tile).back;
        sim.state.player.pack = pack;
        return { sim, r: fetch(sim, pile, from, 60) };
      };
      const { sim, r } = site([{ item: 'stoneAxe', n: 1 }, { item: 'rope', n: 1 }]);
      expect(sim.state.drops.map((d) => d.id), r.said.join('; ')).toContain(900);
      expect(r, r.said.join('; ')).toMatchObject({ stuck: 0 });
      // It has felled the tree instead.
      expect(new Set(r.done)).toEqual(new Set(['nodeHit']));
      expect(site([{ item: 'stoneAxe', n: 1 }]).r).toMatchObject({ took: 6, left: 0, stuck: 0, done: [] });
    });
  });

  it('dodges a raised arm if it notices it, and hits back', () => {
    const lost = (slips: number) => {
      let sum = 0;
      for (let seed = 1; seed <= 6; seed++) {
        const m = new Mind({ seed, style: { ...STYLES.careful, slips, leaveBelow: 0 } });
        const layer = new Fight();
        const r = bout(seed, ['watcher', 'watcher'], (sim) => {
          m.perceive(sim);
          return m.toInput(layer.think(m));
        }, { weapon: 'stoneAxe' });
        if (!slips) expect(r.won, `seed ${seed}`).toBe(true);
        sum += r.lost;
      }
      return sum / 6;
    };
    expect(lost(0)).toBeLessThan(15);
    expect(lost(1)).toBeGreaterThan(40);
  });

  it('lets a tin fall for one of the blind that comes for it in a cave, once, and gets away', () => {
    const ran = (n: number) => {
      const sum = { lost: 0, thrown: 0 };
      for (let seed = 1; seed <= 6; seed++) {
        // Somebody who walked in with nothing to fight with, and one guard that has heard them.
        const sim = captive({ seed });
        const p = sim.state.player;
        const k = sim.state.kept.find((o) => o.area === 'tidewell' && o.post)!;
        sim.state.kept = [k];
        const { w } = sim.area;
        const spots = [...sim.area.solid.keys()].map((t) => ({ x: (t % w) + 0.5, y: Math.floor(t / w) + 0.5 })).filter((o) => canStand(sim, sim.area, o.x, o.y, 0.3, 0) && Math.hypot(o.x - k.x, o.y - k.y) > 2 && lineClear(sim, sim.area, o, k, 'walk'));
        const at = spots.sort((a, b) => Math.hypot(a.x - k.x, a.y - k.y) - Math.hypot(b.x - k.x, b.y - k.y))[0]!;
        Object.assign(p, { held: null, pack: n ? [{ item: 'decoy', n }] : [], weapon: null, ...at, prevX: at.x, prevY: at.y });
        Object.assign(k, { mode: 'hunt', heard: { ...at }, quiet: 0, t: 0 });
        const m = new Mind({ seed, style: { ...STYLES.careful, slips: 1 } });
        const escape = new Escape(new Fight());
        for (let i = 0; i < 12 * TICK_RATE && !p.defeated; i++) {
          m.perceive(sim);
          sim.step(m.toInput(escape.think(m)));
          sum.thrown += sim.events.filter((e) => e.type === 'thrown').length;
          for (const e of sim.events) if (e.type === 'playerHurt') sum.lost += e.damage;
        }
      }
      return sum;
    };
    const [without, one] = [ran(0), ran(3)];
    expect(one.thrown).toBe(6);
    expect(without.lost).toBeGreaterThan(20);
    expect(one.lost).toBeLessThan(without.lost / 3);
  });

  it('sews what the hides in its bag are enough for, the waterskin first, and does not go looking for more', () => {
    const sim = field();
    const p = sim.state.player;
    raise(sim, 'workbench', FIELD.x + 1, FIELD.y);
    p.pack = [{ item: 'hide', n: 1 }, { item: 'rope', n: 3 }, { item: 'scrap', n: 4 }];
    const sewing = GOALS.filter((g) => (SEWS as readonly string[]).includes(g.name));
    const layer: Layer = { name: 'goals', think: (m) => sewing.map((g) => g.step(m)).find(Boolean) ?? null };
    const { m } = letPlay(sim, [layer], 4);
    expect(p.pack.map((s) => s.item)).toEqual(['hide', 'rope', 'scrap']);
    // Hide is hard to come by, so it is not what goes when the bag is full.
    expect(wants(m, 'hide')).toBe(true);
    expect(spare(m)).not.toBe(0);
    p.pack[0]!.n = 5;
    letPlay(sim, [layer], 8);
    expect(p.pack.map((s) => s.item).sort()).toEqual(['paddedVest', 'waterskin']);
  });

  it('makes an axe out of what grows around it', () => {
    const sim = newGame({ seed: 2, area: 'island', peaceful: true });
    letPlay(sim, [goals], 90, { done: () => sim.state.player.pack.some((s) => s.item === 'stoneAxe') });
    expect(sim.state.player.pack.some((s) => s.item === 'stoneAxe')).toBe(true);
    expect(sim.seconds - TIME.start).toBeLessThan(80);
  });

  it('chooses a place and puts up a fire and a shelter there', () => {
    const sim = newGame({ seed: 2, area: 'island', peaceful: true });
    const up = (kind: string) => sim.state.structures.some((s) => s.kind === kind && s.done);
    const { m } = letPlay(sim, [goals], 200, { done: () => up('campfire') && up('shelter') });
    expect([up('campfire'), up('shelter')]).toEqual([true, true]);
    for (const s of sim.state.structures) expect(Math.hypot(s.x - m.camp!.x, s.y - m.camp!.y)).toBeLessThan(10);
  });

  it('puts back a corner of its walls that it stands on, although both walls beside it stand', () => {
    const sim = field();
    const r = BOT.ring;
    // The camp is to the north-west of the corner, on whatever ground there is. Only the corner itself is missing.
    const [x, y] = [FIELD.x + 1, FIELD.y + 1];
    raise(sim, 'wall', x - 1, y);
    raise(sim, 'wall', x, y - 1);
    standAt(sim, x + 0.5, y + 0.5);
    sim.state.player.pack = [{ item: 'wood', n: 20 }, { item: 'wood', n: 20 }];
    const m = new Mind({ seed: 1 });
    m.perceive(sim);
    m.camp = { x: x - r + 0.5, y: y - r + 0.5 };
    const { w } = sim.area;
    for (let i = -r; i <= r; i++) for (const [a, b] of [[i, -r], [i, r], [-r, i], [r, i]] as const) if (a !== r || b !== r) m.memory.avoid(`wall ${(y - r + b) * w + x - r + a}`, 1e6);
    const walls = GOALS.find((g) => g.name === 'walls')!;
    m.piece = () => sim.state.structures[0]!;
    const up = () => sim.state.structures.some((s) => s.x === x && s.y === y && s.done);
    letPlay(sim, [{ name: 'goals', think: (o) => walls.step(o) }], 15, { mind: m, done: up });
    expect(up()).toBe(true);
  });

  it('goes round what stands between it and its bed, although that leads away from home for a few steps', () => {
    const sim = field(TIME.nightStarts + 5);
    raise(sim, 'shelter', FIELD.x, FIELD.y - 3);
    for (let x = -2; x <= 3; x++) raise(sim, 'wall', FIELD.x + x, FIELD.y - 1);
    standAt(sim, FIELD.x + 0.5, FIELD.y + 0.6);
    let slept = false;
    letPlay(sim, [sleeping], 30, { done: () => (slept ||= sim.events.some((e) => e.type === 'woke')) });
    expect(slept).toBe(true);
  });

  it('does not give up its bed because somebody kept it awake for a while', () => {
    const sim = field(TIME.nightStarts + 5);
    raise(sim, 'shelter', FIELD.x + 1, FIELD.y - 3);
    const k = spawnKept(sim, 'watcher', FIELD.x + 9, FIELD.y);
    const { x, y } = k;
    const NEAR = 3 * BOT.fumbles * TICK_RATE;
    let [near, slept] = [0, false];
    letPlay(sim, [sleeping], 30, { done: () => {
      // It stands there for longer than anything may take that goes wrong. Then it is gone, and the bot has walked a few steps after it.
      if (++near < NEAR) Object.assign(k, { x, y, prevX: x, prevY: y, mode: 'watch', bold: 0 });
      else sim.state.kept = [];
      if (near === NEAR) standAt(sim, FIELD.x + 4.5, FIELD.y + 0.5);
      return (slept ||= sim.events.some((e) => e.type === 'woke'));
    } });
    expect(near).toBeGreaterThan(NEAR);
    expect(slept).toBe(true);
  });

  it('goes home before dark, feeds the fire and sleeps until dawn', () => {
    const sim = field(TIME.duskStarts - 25);
    raise(sim, 'shelter', FIELD.x, FIELD.y - 3);
    raise(sim, 'campfire', FIELD.x + 3, FIELD.y - 2);
    sim.state.player.pack = [{ item: 'wood', n: 6 }];
    standAt(sim, FIELD.x + 5.5, FIELD.y + 2.5);
    let woke = '';
    letPlay(sim, [sleeping], 60, { done: () => sim.events.some((e) => e.type === 'woke' && (woke = e.by)) });
    expect(woke).toBe('dawn');
    expect(sim.state.player.pack[0]!.n).toBeLessThan(5);
  });

  it('puts wood on a good fire for the night although it carries something to cook, and takes the button for it only when the fire is low', () => {
    for (const burns of [120, 10]) {
      const sim = field(TIME.duskStarts - 25);
      raise(sim, 'shelter', FIELD.x, FIELD.y - 3);
      const fire = raise(sim, 'campfire', FIELD.x + 3, FIELD.y - 2);
      fire.burns = sim.state.tick + burns * TICK_RATE;
      sim.base.refresh();
      sim.state.player.pack = [{ item: 'wood', n: 6 }, { item: 'rawMeat', n: 2 }, { item: 'dirtyWater', n: 2 }];
      let opened = 0;
      const { inputs } = letPlay(sim, [sleeping], 60, { done: () => ((opened += sim.events.filter((e) => e.type === 'openCook').length), sim.state.tick >= (TIME.duskStarts - TIME.start) * TICK_RATE) });
      const fed = inputs.flatMap((i) => i.commands).filter((c) => c.type === 'feed').length;
      expect(count(sim.state.player.pack, 'wood'), `${burns} s left`).toBeLessThan(5);
      expect(fed, `${burns} s left`).toBeGreaterThan(0);
      expect([opened, count(sim.state.player.pack, 'rawMeat')]).toEqual([0, 2]);
      // As much as it means to have for the night, and it does not stand there and try.
      expect((fire.burns! - sim.state.tick) / TICK_RATE).toBeGreaterThan(200);
    }
  });

  it('does not go to the workbench for something that its bag has no place for, or it would turn round there for ever', () => {
    const step = (room: boolean) => {
      const sim = field();
      const bench = raise(sim, 'workbench', FIELD.x + 6, FIELD.y);
      const { player: p } = sim.state;
      // More herbs than the poultice takes, so that it frees no place.
      const spears: Stack[] = Array.from({ length: PACK_STACKS }, () => ({ item: 'spear', n: 1 }));
      p.pack = [{ item: 'herbs', n: 7 } as Stack, { item: 'resin', n: 3 } as Stack, { item: 'leaves', n: 5 } as Stack, ...spears].slice(0, PACK_STACKS - (room ? 1 : 0));
      const m = new Mind({ seed: 1 });
      m.perceive(sim);
      expect(m.piece('workbench')?.id).toBe(bench.id);
      return obtain(m, 'poultice', 1, 'test');
    };
    expect(step(true)?.why).toContain('goes to the workbench');
    expect(step(false)).toBeNull();
  });

  it('hunts what gives hide if that is its style, as long as it has a use for hides, and only by day', () => {
    const hunt = (seed: number, kind: 'deer' | 'boar' | 'hare', { style = 'newcomer' as StyleId, hides = 0, time = TIME.start + 60 } = {}) => {
      const sim = field(time);
      for (let i = 0; i < seed; i++) sim.rng.next();
      raise(sim, 'shelter', FIELD.x, FIELD.y - 3);
      sim.state.player.pack = [{ item: 'spear', n: 1 }, ...(hides ? [{ item: 'hide', n: hides } as const] : [])];
      const prey = spawnAnimal(sim, kind, FIELD.x + 6.5, FIELD.y + 0.5);
      const before = { x: sim.state.player.x, y: sim.state.player.y };
      const { inputs } = letPlay(sim, [new Fight(), new Hunt()], 30, { style, mind: new Mind({ seed, style, ears: EARS() }), done: () => prey.mode === 'down' });
      const went = Math.hypot(sim.state.player.x - before.x, sim.state.player.y - before.y);
      return { hit: prey.hp < ANIMALS[kind].hp, down: prey.mode === 'down', still: went < 0.1 && inputs.every((i) => !i.action) };
    };
    const seeds = [1, 2, 3, 4, 5, 6];
    // A deer mostly gets away from a spear, but not without a scratch every time.
    expect(seeds.filter((s) => hunt(s, 'deer').hit).length).toBeGreaterThanOrEqual(3);
    expect(seeds.filter((s) => hunt(s, 'boar').down).length).toBeGreaterThanOrEqual(5);
    for (const [kind, how] of [['deer', { style: 'careful' }], ['deer', { hides: 5 }], ['deer', { time: TIME.duskStarts + 5 }]] as const) expect(hunt(1, kind, how).still, `${kind} ${JSON.stringify(how)}`).toBe(true);
    // A hare gives nothing to wear. It looks on for something that does.
    expect(seeds.filter((s) => hunt(s, 'hare').hit)).toEqual([]);
  });

  it('puts up the ring before it goes into a cave if it wants to settle, of what it wants it to be', () => {
    for (const [style, first] of [['careful', null], ['newcomer', 'gate'], ['settler', 'gate']] as const) {
      const sim = field(TIME.start + 60);
      raise(sim, 'shelter', FIELD.x, FIELD.y - 3);
      const m = new Mind({ seed: 1, style });
      m.camp = { x: FIELD.x, y: FIELD.y };
      sim.state.player.pack = [{ item: 'wood', n: 20 }, { item: 'wood', n: 20 }, { item: 'stone', n: 20 }, { item: 'stone', n: 20 }, { item: 'fibre', n: 20 }];
      const tidewell = GOALS.find((g) => g.name === 'tidewell')!;
      const built = () => new Set(sim.state.structures.map((s) => s.kind).filter((kind) => kind !== 'shelter'));
      letPlay(sim, [{ name: 'goals', think: (mind) => tidewell.step(mind) }], 120, { mind: m, done: () => built().size > 1 });
      expect([...built()][0] ?? null, style).toBe(first);
      if (first) expect([...built()], style).toContain(STYLES[style].settles);
    }
  });

  it('sits by the fire for a while after dark before it goes to bed, if that is its style', () => {
    const bed = (style: StyleId) => {
      const sim = field(TIME.duskStarts);
      raise(sim, 'shelter', FIELD.x, FIELD.y - 3);
      raise(sim, 'campfire', FIELD.x + 3, FIELD.y - 2);
      sim.state.player.pack = [{ item: 'wood', n: 6 }];
      const { inputs } = letPlay(sim, [sleeping], 200, { style, done: () => sim.events.some((e) => e.type === 'woke') });
      return inputs.length / TICK_RATE + TIME.duskStarts - TIME.nightStarts;
    };
    expect(bed('careful')).toBeLessThan(5);
    expect(bed('newcomer')).toBeGreaterThan(STYLES.newcomer.sitsUp!);
    expect(bed('newcomer')).toBeLessThan(STYLES.newcomer.sitsUp! + 5);
  });

  it('goes where it has not been', () => {
    const sim = newGame({ seed: 1, area: 'island', peaceful: true });
    const seen = (m: Mind) => m.memory.known.reduce((a, b) => a + b, 0);
    const few = seen(letPlay(sim, [exploring], 1).m);
    expect(seen(letPlay(sim, [exploring], 60).m)).toBeGreaterThan(few * 3);
  });
});

describe('animals', () => {
  const [X, Y] = [FIELD.x + 0.5, FIELD.y + 0.5];
  const DARK = TIME.nightStarts + 30;

  it('knows of a boar only if it can be seen or heard, and minds no other animal', () => {
    for (const [time, kind, minds] of [[TIME.start + 60, 'boar', true], [DARK, 'boar', false], [TIME.start + 60, 'deer', false], [TIME.start + 60, 'hare', false]] as const) {
      const first = (there: boolean) => {
        const sim = field(time);
        if (there) spawnAnimal(sim, kind, X + 5.5, Y);
        const bot = new Bot({ seed: 1 });
        return { input: bot.think(sim), seen: bot.mind.view.animals.length, boars: bot.mind.memory.boars.length };
      };
      const [without, with_] = [first(false), first(true)];
      expect(with_.seen, kind).toBe(time === DARK ? 0 : 1);
      expect(with_.boars, kind).toBe(minds ? 1 : 0);
      if (minds) expect(with_.input).not.toEqual(without.input);
      else expect(with_.input).toEqual(without.input);
    }
  });

  it('remembers where one grunts in the dark, until that is long ago or the place turns out to be empty', () => {
    const grunts = (then: (sim: Sim) => void) => {
      const sim = field(DARK);
      sim.state.difficulty = 'easy';
      const boar = spawnAnimal(sim, 'boar', X + 8, Y);
      const m = new Mind({ seed: 1, ears: [new AnimalSigns()] });
      for (let i = 0; i < 6 * TICK_RATE && !m.memory?.boars.length; i++) {
        m.perceive(sim);
        sim.step(idleInput());
      }
      expect(m.view.animals).toEqual([]);
      expect(Math.hypot(m.memory.boars[0]!.x - boar.x, m.memory.boars[0]!.y - boar.y)).toBeLessThan(2);
      sim.state.animals.length = 0;
      then(sim);
      m.perceive(sim);
      return m.memory.boars.length;
    };
    expect(grunts(() => {})).toBe(1);
    expect(grunts((sim) => (sim.state.tick += BOT.minds * TICK_RATE))).toBe(0);
    expect(grunts((sim) => standAt(sim, X + 6, Y))).toBe(0);
  });

  it.each(['normal', 'hard'] as const)('knows on %s only roughly where one grunts in the dark, and no longer once that is long ago', (difficulty) => {
    const sim = field(DARK);
    sim.state.difficulty = difficulty;
    const boar = spawnAnimal(sim, 'boar', X + 8, Y);
    const m = new Mind({ seed: 1, ears: [new AnimalSigns()] });
    for (let i = 0; i < 6 * TICK_RATE && !m.memory?.boars.length; i++) {
      m.perceive(sim);
      sim.step(idleInput());
    }
    const [at] = m.memory.boars;
    const off = Math.hypot(at!.x - boar.x, at!.y - boar.y);
    expect(off).toBeGreaterThan(0.5);
    // Half of a distance and of a direction at most: still on that side of the player.
    expect(off).toBeLessThan(6);
    expect(at!.x).toBeGreaterThan(X + 2);
    sim.state.animals.length = 0;
    sim.state.tick += BOT.minds * TICK_RATE;
    m.perceive(sim);
    expect(m.memory.boars).toEqual([]);
  });

  /** A boar that has just been provoked, and the bot with these things in its bag. */
  const attacked = (seed: number, pack: Sim['state']['player']['pack'], style: Partial<(typeof STYLES)['careful']>, { time = TIME.start + 60, seconds = 30 } = {}) => {
    const sim = field(time);
    for (let i = 0; i < seed; i++) sim.rng.next();
    const boar = spawnAnimal(sim, 'boar', X + 4.5, Y);
    sim.state.player.pack = pack;
    const m = new Mind({ seed, style: { ...STYLES.careful, leaveBelow: 0, ...style }, ears: [new AnimalSigns()] });
    let charges = 0;
    /** Dodges away from one that it did not see. */
    let blind = 0;
    letPlay(sim, [new Fight()], seconds, { mind: m, done: () => {
      charges += sim.events.filter((e) => e.type === 'animalCharge').length;
      if (m.view?.animals.length === 0 && sim.events.some((e) => e.type === 'dodge')) blind++;
      return boar.mode === 'down' || sim.state.player.defeated;
    } });
    return { sim, boar, charges, blind, lost: 100 - sim.state.player.hp };
  };

  it('jumps out of the way of a charge if it notices it, and hits back while the boar pants', () => {
    const lost = (slips: number) => {
      let sum = 0;
      for (let seed = 1; seed <= 6; seed++) {
        const r = attacked(seed, [{ item: 'spear', n: 1 }], { slips });
        expect(r.charges).toBeGreaterThan(0);
        if (!slips) expect(r.boar.mode, `seed ${seed}`).toBe('down');
        sum += r.lost;
      }
      return sum / 6;
    };
    expect(lost(0)).toBeLessThan(5);
    expect(lost(1)).toBeGreaterThan(10);
  });

  it('jumps to the side of one that it only hears', () => {
    for (let seed = 1; seed <= 6; seed++) {
      const { sim, blind, charges, lost } = attacked(seed, [], { slips: 0 }, { time: DARK, seconds: 1.6 });
      expect([charges, blind, lost], `seed ${seed}`).toEqual([1, 1, 0]);
      // Out of the line, not along it.
      expect(Math.abs(sim.state.player.y - Y)).toBeGreaterThan(2);
    }
  });

  it('runs from one if it has nothing to hit it with', () => {
    for (let seed = 1; seed <= 4; seed++) {
      const { sim, boar, lost } = attacked(seed, [], { slips: 0 });
      const p = sim.state.player;
      expect(boar.hp).toBe(ANIMALS.boar.hp);
      expect(boar.angry).toBe(0);
      expect(Math.hypot(boar.x - p.x, boar.y - p.y)).toBeGreaterThan(BOT.tooNear);
      expect(lost).toBeLessThan(40);
    }
  });

  it('gives room to one that comes near while it is busy, unless it is careless', () => {
    for (const style of ['careful', 'careless'] as const) {
      const sim = field();
      const boar = Object.assign(spawnAnimal(sim, 'boar', X + BOT.tooNear - 0.2, Y), { until: 999 });
      const m = new Mind({ seed: 1, style });
      m.perceive(sim);
      m.memory.known.fill(1);
      letPlay(sim, [new Fight()], 6, { mind: m });
      expect(boar.angry).toBe(0);
      const d = Math.hypot(boar.x - sim.state.player.x, boar.y - sim.state.player.y);
      if (style === 'careful') expect(d).toBeGreaterThan(BOT.berth - 0.5);
      else expect(d).toBeLessThan(BOT.tooNear);
    }
  });

  it('walks around a boar that means no harm, unless it is careless', () => {
    const walk = (style: StyleId, wary = true) => {
      const sim = field();
      standAt(sim, X - 9, Y);
      const boar = spawnAnimal(sim, 'boar', X, Y);
      const m = new Mind({ seed: 1, style });
      m.perceive(sim);
      m.memory.known.fill(1);
      let near = Infinity;
      const to = { x: X + 9, y: Y };
      const there = () => Math.hypot(sim.state.player.x - to.x, sim.state.player.y - to.y) < 1.5;
      letPlay(sim, [...(wary ? [new Fight()] : []), { name: 'way', think: () => ({ why: 'goes there', move: m.legs.toward('there', to, 1) ?? { x: 0, y: 0 } }) }], 40, { mind: m, done: () => {
        near = Math.min(near, Math.hypot(boar.x - sim.state.player.x, boar.y - sim.state.player.y));
        return there() || boar.angry > 0;
      } });
      return { there: there(), near, angry: boar.angry > 0 };
    };
    const careful = walk('careful');
    expect(careful).toMatchObject({ there: true, angry: false });
    expect(careful.near).toBeGreaterThan(ANIMALS.boar.fights!.within);
    // Its way alone leads around the boar, without the layer that backs off from one.
    const planned = walk('careful', false);
    expect(planned).toMatchObject({ there: true, angry: false });
    expect(planned.near).toBeGreaterThan(BOT.berth - 1);
    expect(walk('careless').angry).toBe(true);
  });

  it('gets on with its work among harmless ones, and hits one that is in the way', () => {
    const sim = newGame({ seed: 2, area: 'island', peaceful: true });
    const p = sim.state.player;
    for (const [i, kind] of (['deer', 'hare', 'crab', 'crab', 'hare', 'deer'] as const).entries()) spawnAnimal(sim, kind, p.x - 5 + i, p.y - 3);
    letPlay(sim, [new Fight(), goals], 90, { done: () => count(p.pack, 'stoneAxe') > 0 });
    // As fast as without them.
    expect(count(p.pack, 'stoneAxe')).toBe(1);
    expect(sim.seconds - TIME.start).toBeLessThan(80);

    // A crab in front of the plant that it wants, and it does not go away.
    const yard = field();
    const reeds = yard.area.nodes.find((n) => n.kind === 'reeds')!;
    delete yard.nodeChange('test', reeds.tile).back;
    yard.state.player.weapon = 'spear';
    yard.state.player.pack = [{ item: 'spear', n: 1 }];
    const m = new Mind({ seed: 1 });
    standAt(yard, reeds.x + 1.3, reeds.y, Math.PI);
    const crab = spawnAnimal(yard, 'crab', reeds.x + 0.1, reeds.y);
    letPlay(yard, [{ name: 'reeds', think: (o) => gather(o, { fibre: { worth: 1, most: 5 } }, 'reeds') }], 8, { mind: m, done: () => {
      if (crab.mode !== 'down') Object.assign(crab, { x: reeds.x + 0.1, y: reeds.y, mode: 'feed', way: null });
      return yard.state.player.pack.some((s) => s.item === 'fibre');
    } });
    expect(crab.mode).toBe('down');
    expect(count(yard.state.player.pack, 'fibre')).toBeGreaterThan(0);
  });

  it('lives where the boars are without being charged, unless it is careless', () => {
    const day = (seed: number, style: StyleId) => play({ seed, days: 1, style, ears: EARS(), each: (sim) => {
      if (sim.state.tick > 0) return;
      // This is about boars. In one night of eight a Watcher keeps the careful bot from its bed, and has done so for as long as there were both.
      sim.state.visits = null;
      // It lands near one of the four, and not on the coast.
      const boar = sim.state.animals.filter((an) => an.kind === 'boar')[seed % 4]!;
      const at = sim.paths.find(sim.area, boar, sim.area.spawn, { limit: 60000 })![14]!;
      standAt(sim, at.x, at.y);
    } });
    for (const seed of [6, 8]) {
      const [careful, careless] = [day(seed, 'careful'), day(seed, 'careless')];
      expect([careful.broken, careless.broken]).toEqual([null, null]);
      expect([careful.charged, passed(careful)]).toEqual([0, true]);
      expect(careless.charged).toBeGreaterThan(0);
    }
  });
});

describe('when there is nothing left to do', () => {
  it('walks about and does not count as stuck, also for a long time', () => {
    const sim = field();
    const m = new Mind({ seed: 1 });
    m.perceive(sim);
    m.memory.known.fill(1);
    const been: { x: number; y: number }[] = [];
    let since = 0;
    for (let i = 0; i < 120 * TICK_RATE; i++) {
      m.perceive(sim);
      const act = exploring.think(m)!;
      expect(act.why).toBe('has nothing to do and walks about');
      sim.step(m.toInput(act));
      const { x, y } = sim.state.player;
      if (been.length && Math.hypot(been.at(-1)!.x - x, been.at(-1)!.y - y) < 1.5) expect(++since).toBeLessThan(5 * TICK_RATE);
      else {
        been.push({ x, y });
        since = 0;
      }
    }
    expect(Math.max(...been.map((p) => Math.hypot(p.x - been[0]!.x, p.y - been[0]!.y)))).toBeGreaterThan(BOT.stroll);
  });

  it('is still found if it has nothing to do because it is shut in', () => {
    // Walls that it did not build itself, and nothing in the bag.
    const r = play({ seed: 1, days: 1, area: 'test', each: (sim, input) => {
      if (sim.state.tick === 0) {
        bare(sim);
        standAt(sim, FIELD.x + 0.5, FIELD.y + 0.5);
        for (let i = -2; i <= 2; i++) for (const [x, y] of [[i, -2], [i, 2], [-2, i], [2, i]] as const) if (!sim.state.structures.some((s) => s.x === FIELD.x + x && s.y === FIELD.y + y)) raise(sim, 'stoneWall', FIELD.x + x, FIELD.y + y);
      }
      sim.state.kept.length = 0;
      sim.state.player.pack = [];
      Object.assign(sim.state.player.needs, { thirst: 100, hunger: 100, warmth: 100 });
      input.action = false;
    } });
    expect(r.broken).toMatch(/stuck for 60 s .*explore, finds no way to anywhere/);
    expect([r.stood, r.survived]).toEqual([true, false]);
  });

  /** As in #221: one wall under its feet, its own to the south and the north, and those of somebody else beside it. Behind the one to the south, which it has built first, there is only a hole, if a larger one than its own. */
  function shutIn(): { sim: Sim; m: Mind; south: number; north: number } {
    const sim = field();
    const m = new Mind({ seed: 1 });
    for (const [x, y] of [[-1, 0], [1, 0], [-1, 1], [1, 1], [-1, 2], [1, 2], [-1, 3], [1, 3], [0, 4]] as const) raise(sim, 'wall', FIELD.x + x, FIELD.y + y);
    m.perceive(sim);
    m.memory.known.fill(1);
    sim.state.player.pack = [{ item: 'wood', n: 12 }];
    sim.step(m.toInput({ why: 'builds', commands: ([[0, 1], [0, -1]] as const).map(([x, y]) => ({ type: 'place', kind: 'wall', x: FIELD.x + x, y: FIELD.y + y, rot: 0 })) }));
    const [south, north] = sim.state.structures.slice(-2).map((s) => fill(sim, s));
    const ground = raise(sim, 'wall', FIELD.x, FIELD.y);
    expect([south!.solid, north!.solid, ground.solid]).toEqual([true, true, false]);
    return { sim, m, south: south!.id, north: north!.id };
  }

  it('takes down a wall of its own if it has shut itself in, and the one that leads out', () => {
    const { sim, m, north } = shutIn();
    const far = () => Math.hypot(sim.state.player.x - FIELD.x, sim.state.player.y - FIELD.y);
    const { inputs } = letPlay(sim, [exploring], 20, { mind: m, done: () => far() > 5 });
    expect(inputs.flatMap((i) => i.commands)).toEqual([{ type: 'dismantle', id: north }]);
    expect(far()).toBeGreaterThan(5);
  });

  it('takes nothing down that somebody has built who came before', () => {
    const { sim, m, north } = shutIn();
    m.perceive(sim);
    expect(wayOut(m)?.id).toBe(north);
    m.forget();
    expect(wayOut(m)).toBeNull();
    expect(letPlay(sim, [exploring], 5, { mind: m }).inputs.flatMap((i) => i.commands)).toEqual([]);
  });

  it('takes a wall down only when a person could: not while an arm is up, but with somebody who goes round outside', () => {
    const { sim, m, north } = shutIn();
    const k = spawnKept(sim, 'watcher', FIELD.x + 3.5, FIELD.y + 0.5);
    const hold = (mode: 'strike' | 'circle') => () => (Object.assign(k, { mode, t: 0, until: 9, x: FIELD.x + 3.5, y: FIELD.y + 0.5 }), false);
    hold('strike')();
    expect(letPlay(sim, [exploring], 6, { mind: m, done: hold('strike') }).inputs.flatMap((i) => i.commands)).toEqual([]);
    hold('circle')();
    const { inputs } = letPlay(sim, [exploring], 4, { mind: m, done: hold('circle') });
    expect(inputs.flatMap((i) => i.commands)).toEqual([{ type: 'dismantle', id: north }]);
  });

  it('does not put into the box what it takes out of it', () => {
    const sim = field();
    raise(sim, 'campfire', FIELD.x + 2, FIELD.y - 2);
    const box = raise(sim, 'storage', FIELD.x + 2, FIELD.y + 1);
    const p = sim.state.player;
    // As on the tenth day of seed 6: no place is free, and there is more cooked meat than it means to carry, and some raw.
    p.pack = [{ item: 'rawMeat', n: 3 }, { item: 'cookedMeat', n: 10 }, { item: 'cookedMeat', n: 1 }, { item: 'stoneAxe', n: 1 }, { item: 'spear', n: 1 }, ...Array.from({ length: 9 }, () => ({ item: 'torch' as const, n: 1 }))];
    const { inputs } = letPlay(sim, [tidy, goals], 30);
    const moved = inputs.flatMap((i) => i.commands).map((c) => c.type).filter((type) => type === 'stash' || type === 'fetch');
    expect(moved).toContain('stash');
    expect(moved).not.toContain('fetch');
    // It got on with its work: the raw meat is cooked, and what is too much of it lies in the box.
    expect(count(p.pack, 'rawMeat')).toBe(0);
    expect(count(p.pack, 'cookedMeat') + count(box.box!, 'cookedMeat')).toBe(14);
  });

  it('mends what it has begun to, even if the wood for it is far away', () => {
    const sim = field();
    const hut = raise(sim, 'shelter', FIELD.x, FIELD.y);
    hut.hp = 10;
    sim.state.player.pack = [{ item: 'leaves', n: 6 }, { item: 'rope', n: 2 }];
    // The only wood grows farther off than it looks after its camp from.
    const far = sim.area.nodes.filter((n) => n.kind === 'driftwood' && Math.hypot(n.x - hut.x, n.y - hut.y) > BOT.onTheWay + 3);
    for (const n of far) delete sim.nodeChange('test', n.tile).back;
    const upkeep = GOALS.find((g) => g.name === 'upkeep')!;
    const layers: Layer[] = [{ name: 'upkeep', think: (m) => upkeep.step(m) }, { name: 'home', think: (m) => ({ why: 'goes home', move: m.legs.toward('home', FIELD, 1) ?? { x: 0, y: 0 } }) }];
    const m = new Mind({ seed: 1 });
    m.perceive(sim);
    m.memory.known.fill(1);
    for (const n of far) m.memory.nodes.set(n.tile, { ...n });
    letPlay(sim, layers, 120, { mind: m, done: () => hut.hp === 120 });
    // Whole again, although that takes more than wood.
    expect(hut.hp).toBe(120);
  });

  it('takes from the box what it needs, up to what it means to carry', () => {
    const sim = field();
    raise(sim, 'storage', FIELD.x + 1, FIELD.y + 1).box = [{ item: 'cookedMeat', n: 10 }];
    const m = new Mind({ seed: 1 });
    for (let i = 0; i < 5; i++) {
      m.perceive(sim);
      sim.step(m.toInput(obtain(m, 'cookedMeat', 9, 'a feast')));
    }
    expect(sim.state.player.pack).toEqual([{ item: 'cookedMeat', n: CARRY.cookedMeat }]);
  });
});

describe('what counts as a broken game', () => {
  const tamper = (what: (sim: Sim) => void, at = 20 * TICK_RATE) => play({ seed: 1, days: 1, area: 'test', each: (sim) => { if (sim.state.tick === at) what(sim); } });

  it.each<[string, RegExp, (sim: Sim) => void]>([
    ['a number that is none', /needs\.warmth is NaN/, (sim) => (sim.state.player.needs.warmth = NaN)],
    ['a bag with too much in it', /stacks in a bag for/, (sim) => (sim.state.player.pack = Array.from({ length: 40 }, () => ({ item: 'spear' as const, n: 1 })))],
    ['too many of one thing', /90 wood in one stack/, (sim) => sim.state.player.pack.unshift({ item: 'wood', n: 90 })],
    ['health above the most', /health 400/, (sim) => (sim.state.player.hp = 400)],
    ['somebody in a wall', /a watcher is inside a wall or in deep water/, (sim) => void Object.assign(spawnKept(sim, 'watcher', 21, 33), { x: 1.5, y: 1.5, prevX: 1.5, prevY: 1.5 })],
    ['an animal in a wall', /a deer is inside a wall or in deep water/, (sim) => void spawnAnimal(sim, 'deer', 1.5, 1.5)],
    ['somebody in a tree', /the player is inside a tree or rock/, (sim) => {
      const { tile } = sim.area.nodes.find((n) => n.kind === 'pine' && sim.nodeOn(sim.area, n.tile))!;
      const { x, y } = sim.area.nodes[sim.area.nodeAt[tile]!]!;
      standAt(sim, x, y);
    }],
  ])('finds %s', (_, says, what) => {
    const sim = newGame({ seed: 1, area: 'test' });
    expect(wrongWith(sim, true)).toBeNull();
    what(sim);
    expect(wrongWith(sim)).toMatch(says);
  });

  it('ends a game in which something is wrong, or that throws', () => {
    expect(tamper(() => {}).broken).toBeNull();
    const nan = tamper((sim) => (sim.state.player.needs.warmth = NaN));
    expect(nan.broken).toMatch(/needs\.warmth is NaN \(tick 6\d\d\)/);
    expect(nan.survived).toBe(false);
    // Not the fault of the bot.
    expect(nan.stood).toBe(false);
    expect(tamper(() => (null as unknown as Sim).step(idleInput())).broken).toMatch(/cannot read/i);
  });

  it('compares a saved and loaded copy with the game while it plays', () => {
    // It is saved at 150 seconds and compared for ten. Something that the copy does not have comes in between.
    const r = tamper((sim) => (sim.state.player.needs.thirst -= 1), 155 * TICK_RATE);
    expect(r.broken).toMatch(/^a game that was saved and loaded at tick 4500 differs by tick 4800: player/);
    expect(r.survived).toBe(false);
  });

  it('goes on in a loaded game half way through, also if it sleeps at that moment', () => {
    // Seed 100 has its turn 340 seconds into the second day, at night. Sleep is one long tick.
    for (const seed of [1, 100]) {
      const sims = new Set<Sim>();
      let slept = false;
      let last = 0;
      const r = play({ seed, each: (sim) => {
        // The first tick in the loaded game is the one after the long one.
        if (sims.size === 1 && !sims.has(sim)) {
          slept = sim.state.tick - last > 1;
          // Whoever keeps books of the game hears of that night all the same.
          expect(sim.events.some((e) => e.type === 'woke'), `seed ${seed}`).toBe(slept);
        }
        sims.add(sim);
        last = sim.state.tick;
      } });
      expect(r.broken, `seed ${seed}`).toBeNull();
      expect(sims.size, `seed ${seed}`).toBe(2);
      expect(slept, `seed ${seed}`).toBe(seed === 100);
    }
  });

  it.each([['walks', 1], ['works', 0]])('finds somebody who %s for a minute and gets nowhere', (_, x) => {
    let at: { x: number; y: number } | null = null;
    const r = play({ seed: 1, days: 1, each: (sim, input) => {
      const p = sim.state.player;
      at ??= { x: p.x, y: p.y };
      Object.assign(p, at);
      Object.assign(input, idleInput(), { move: { x, y: 0 } });
    } });
    expect(r.broken).toMatch(/^stuck for 60 s at/);
    expect(r.stood).toBe(true);
    expect(r.survived).toBe(false);
  });

  it.each<[string, RegExp, (sim: Sim, input: Input) => void]>([
    ['walks to and fro', /^stuck, with nothing new for 300 s, at /, (sim, input) => Object.assign(input, idleInput(), { move: { x: sim.state.tick % 240 < 120 ? 0.8 : -0.8, y: 0 } })],
    ['never gets a meal down', /^stuck, with nothing new for 300 s, at .*: needs, .*: berries/, (sim, input) => {
      if (sim.state.tick === 0) {
        sim.state.player.pack = [{ item: 'berries', n: 5 }];
        sim.state.player.needs.hunger = 60;
        // Nobody comes: whoever fights at the last moment has another reason than hunger to give.
        sim.state.visits = null;
        sim.state.kept = [];
      }
      Object.assign(input, idleInput());
    }],
  ])('finds somebody who %s and gets nothing done', (_, says, what) => {
    let [least, most] = [Infinity, -Infinity];
    const r = play({ seed: 1, days: 1, each: (sim, input) => {
      if (sim.state.tick === 0) bare(sim);
      what(sim, input);
      least = Math.min(least, sim.state.player.x);
      most = Math.max(most, sim.state.player.x);
    } });
    expect(r.broken).toMatch(says);
    expect([r.stood, r.survived]).toEqual([true, false]);
    if (_ === 'walks to and fro') expect(most - least).toBeGreaterThan(8);
  });

  it('is not taken in by somebody who carries one thing to and fro, or by meals', () => {
    const sim = field();
    const box = raise(sim, 'storage', FIELD.x + 1, FIELD.y + 1);
    const p = sim.state.player;
    const rut = new Rut();
    const stone = { item: 'stone' as const, n: 3 };
    let lost = 0;
    for (let i = 0; i < 200; i++) {
      [p.pack, box.box] = i % 2 ? [[{ item: 'berries', n: 1 + (i % 9) }], [stone]] : [[stone], []];
      lost = rut.step(sim, 500, false);
    }
    expect(lost).toBeGreaterThan(190);
    // More ground, another thing, or a rest.
    expect(rut.step(sim, 501, false)).toBe(0);
    expect(rut.step(sim, 501, false)).toBe(1);
    p.pack = [{ item: 'wood', n: 1 }];
    expect(rut.step(sim, 501, false)).toBe(0);
    rut.step(sim, 501, false);
    expect(rut.step(sim, 501, true)).toBe(0);
  });

  it('finds a save that does not hold everything', () => {
    const sim = newGame({ seed: 1, area: 'test' });
    const same = new Twin(sim, 30);
    const other = new Twin(sim, 30);
    const says: unknown[] = [];
    for (let i = 0; i < 30; i++) {
      const input = { ...idleInput(), move: { x: 1, y: 0 } };
      sim.step(input);
      // As if the loaded game had missed something that the player carried.
      says.push([same.follow(sim, input), other.follow(sim, i ? input : idleInput())]);
    }
    expect(says.slice(0, -1).flat().every((s) => s === false)).toBe(true);
    expect(says.at(-1)).toEqual([true, expect.stringMatching(/saved and loaded at tick 0 differs by tick 30: .*player/)]);
  });

  it('looks at every number in the state', () => {
    const sim = newGame({ seed: 1, area: 'test' });
    expect(badNumbers(sim.state)).toEqual([]);
    expect(wrongWith(sim, true)).toBeNull();
    expect(badNumbers({ a: [1, { b: Infinity }] })).toEqual(['state.a.1.b is Infinity']);
  });
});

describe('three days', () => {
  it('does everything that a life on the island takes, and lives', () => {
    const results = [21, 22].map((seed) => play({ seed, ears: EARS() }));
    for (const r of results) {
      expect(r.broken).toBeNull();
      expect(missed(r)).toEqual([]);
      expect(passed(r)).toBe(true);
      expect(r.nights).toBe(3);
      expect(r.made.stoneAxe).toBe(1);
      expect(r.built.campfire && r.built.shelter).toBeTruthy();
      expect(r.stuck).toBeLessThan(30);
    }
  });

  it('lives on the test map too, where they come by day', () => {
    const r = play({ seed: 21, area: 'test', ears: EARS() });
    expect(r.broken).toBeNull();
    expect(r.survived).toBe(true);
    expect(r.fights).toBeGreaterThan(2);
  });
});

describe('the report', () => {
  it('counts the key gear in the bag and in the box at home, each once, and nothing else', () => {
    const sim = bare(newGame({ seed: 1, peaceful: true }));
    const box = raise(sim, 'storage', FIELD.x + 2, FIELD.y);
    sim.state.player.pack = [{ item: 'machete', n: 1 }, { item: 'wood', n: 5 }];
    expect(gearOf(sim.state)).toEqual(['machete']);
    box.box = [{ item: 'rope', n: 2 }, { item: 'filterMask', n: 1 }, { item: 'machete', n: 1 }];
    expect(gearOf(sim.state).sort()).toEqual(['filterMask', 'machete']);
    // What lies in a cave is lost for now.
    sim.state.packs = [{ id: 9, area: 'tidewell', x: 1, y: 1, pack: [{ item: 'lantern', n: 1 }], weapon: null, quick: null }];
    expect(gearOf(sim.state)).not.toContain('lantern');
  });

  const life = (seed: number, more: Partial<Result> = {}): Result => ({
    ...blank(seed, 'careful'), survived: true, days: 2.9, hurt: { kept: 10, other: 0 }, made: { stoneAxe: 1 }, built: { campfire: 1, shelter: 1 }, eaten: 3, drunk: 2, nights: 3, asleep: 500,
    stuck: 2, snags: [{ x: 10, y: 10, seconds: 2 }], fights: 1, hitBy: 1, beaten: 1, ...more,
  });
  const dead = { survived: false, cause: 'thirst' as const };

  it('fails with fewer than 18 of 20, or with one broken game', () => {
    const of = (n: number, more: Partial<Result>) => Array.from({ length: 20 }, (_, i) => life(i, i < n ? more : {}));
    expect(failures(of(2, dead), 0.9)).toEqual([]);
    expect(failures(of(3, dead), 0.9)).toEqual(['only 17 of 20 did everything and lived; 18 are needed']);
    // Living is not enough: it has to have slept, too.
    expect(failures(of(3, { nights: 0 }), 0.9)).toHaveLength(1);
    expect(failures(of(20, dead), 0)).toEqual([]);
    expect(failures(of(1, { broken: 'x is NaN', survived: false }), 0)).toEqual(['seed 0: x is NaN']);
  });

  it('fails if the only game failed, and rounds up what is needed', () => {
    expect(failures([life(1, dead)], 0.9)).toHaveLength(1);
    expect(failures([life(1)], 0.9)).toEqual([]);
    expect(failures([life(1), life(2), life(3, dead)], 0.9)).toEqual(['only 2 of 3 did everything and lived; 3 are needed']);
    expect(failures([life(1, dead)], 0)).toEqual([]);
  });

  it('does not ask for sleep from somebody who is made to stay awake', () => {
    expect(passed(life(1, { nights: 0 }))).toBe(false);
    expect(passed(life(1, { nights: 0, style: 'wakeful' }))).toBe(true);
  });

  it('tells a bot that got nowhere from a broken game', () => {
    const all = [life(1, { survived: false, broken: 'stuck for 60 s', stood: true }), life(2, { survived: false, broken: 'x is NaN' })];
    expect(table(all)).toMatch(/STUCK[^]*BROKEN/);
    expect(summary(all, 'Two')).toContain('1 to getting nowhere, 1 to a broken game');
    expect(failures(all, 0)).toEqual(['seed 1: stuck for 60 s', 'seed 2: x is NaN']);
  });

  it('has a row for each seed and says what they died of', () => {
    const all = [life(1), life(2, dead)];
    expect(table(all).split('\n')).toHaveLength(4);
    expect(table(all)).toMatch(/\| +2 \|.*thirst/);
    expect(summary(all, 'Two')).toContain('1 of 2 did everything and lived');
    expect(summary(all, 'Two')).toContain('1 to thirst');
    expect(snags(all)).toEqual([{ x: 10, y: 10, seconds: 4, seeds: 2 }]);
  });

  it('has a style for each kind of player', () => {
    expect(STYLES.careless.slips).toBeGreaterThan(STYLES.careful.slips);
    expect(STYLES.wakeful).toEqual({ ...STYLES.careful, sleeps: false });
  });
});
