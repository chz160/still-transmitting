import { describe, expect, it } from 'vitest';
import { Signs } from '../../src/audio/signs.ts';
import { Bot } from '../../src/bot/bot.ts';
import { badNumbers, Twin, wrongWith } from '../../src/bot/check.ts';
import { goals } from '../../src/bot/layers/goals.ts';
import { exploring } from '../../src/bot/layers/explore.ts';
import { Fight } from '../../src/bot/layers/fight.ts';
import { needs, remedy } from '../../src/bot/layers/needs.ts';
import { sleeping } from '../../src/bot/layers/sleep.ts';
import { Mind, type Layer } from '../../src/bot/mind.ts';
import { play, type Result } from '../../src/bot/play.ts';
import { failures, missed, passed, snags, summary, table } from '../../src/bot/report.ts';
import { spare, wants } from '../../src/bot/work.ts';
import { STYLES, type StyleId } from '../../src/data/bot.ts';
import { TIME } from '../../src/data/light.ts';
import { TICK_RATE } from '../../src/data/tuning.ts';
import { newGame } from '../../src/sim/newGame.ts';
import { hashState } from '../../src/sim/save.ts';
import type { Sim } from '../../src/sim/sim.ts';
import { spawnKept } from '../../src/sim/systems/kept.ts';
import { sees } from '../../src/sim/systems/light.ts';
import { idleInput, type Input } from '../../src/sim/types.ts';
import { bare, FIELD, raise, standAt } from '../helpers/build.ts';
import { bout } from '../helpers/fighter.ts';
import { run } from '../helpers/inputs.ts';

const FRAME = Object.keys(idleInput()).sort();

/** Lets some of the layers play, in this order. */
function letPlay(sim: Sim, layers: readonly Layer[], seconds: number, { style = 'careful' as StyleId, done = (() => false) as () => boolean } = {}): { m: Mind; inputs: Input[] } {
  const m = new Mind({ seed: 1, style });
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
      const bot = new Bot({ seed: 3, ears: new Signs() });
      for (let i = 0; i < 100 * TICK_RATE; i++) {
        const before = hashState(sim.state);
        const input = bot.think(sim);
        if (hashState(sim.state) !== before) expect.fail(`${bot.doing.why} changed the state at tick ${sim.state.tick}`);
        // Nothing but what a stick, three buttons and the pages of the bag can send.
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

  it('goes where it has not been', () => {
    const sim = newGame({ seed: 1, area: 'island', peaceful: true });
    const seen = (m: Mind) => m.memory.known.reduce((a, b) => a + b, 0);
    const few = seen(letPlay(sim, [exploring], 1).m);
    expect(seen(letPlay(sim, [exploring], 60).m)).toBeGreaterThan(few * 3);
  });
});

describe('what counts as a broken game', () => {
  const tamper = (what: (sim: Sim) => void) => play({ seed: 1, days: 1, area: 'test', each: (sim) => { if (sim.state.tick === 20 * TICK_RATE) what(sim); } });

  it.each<[string, RegExp, (sim: Sim) => void]>([
    ['a number that is none', /needs\.warmth is NaN/, (sim) => (sim.state.player.needs.warmth = NaN)],
    ['a bag with too much in it', /stacks in a bag for/, (sim) => (sim.state.player.pack = Array.from({ length: 40 }, () => ({ item: 'spear' as const, n: 1 })))],
    ['too many of one thing', /90 wood in one stack/, (sim) => sim.state.player.pack.unshift({ item: 'wood', n: 90 })],
    ['health above the most', /health 400/, (sim) => (sim.state.player.hp = 400)],
    ['somebody in a wall', /a watcher is inside a wall or in deep water/, (sim) => void Object.assign(spawnKept(sim, 'watcher', 21, 33), { x: 1.5, y: 1.5, prevX: 1.5, prevY: 1.5 })],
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
    expect(tamper(() => (null as unknown as Sim).step(idleInput())).broken).toMatch(/cannot read/i);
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
    expect(r.survived).toBe(false);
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
    const results = [21, 22].map((seed) => play({ seed, ears: new Signs() }));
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
    const r = play({ seed: 21, area: 'test', ears: new Signs() });
    expect(r.broken).toBeNull();
    expect(r.survived).toBe(true);
    expect(r.fights).toBeGreaterThan(2);
  });
});

describe('the report', () => {
  const life = (seed: number, more: Partial<Result> = {}): Result => ({
    seed, survived: true, days: 2.9, cause: null, hurt: { kept: 10, other: 0 }, lowest: { thirst: 60, warmth: 50, hunger: 40 }, made: { stoneAxe: 1 }, built: { campfire: 1, shelter: 1 },
    eaten: 3, drunk: 2, nights: 3, asleep: 500, stuck: 2, snags: [{ x: 10, y: 10, seconds: 2 }], fights: 1, hitBy: 1, beaten: 1, busy: {}, broken: null, ...more,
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
