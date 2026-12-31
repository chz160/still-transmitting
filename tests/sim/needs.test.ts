import { setFlagsFromString } from 'node:v8';
import { runInNewContext } from 'node:vm';
import { describe, expect, it } from 'vitest';
import { LANDINGS } from '../../src/data/island.ts';
import { TIME } from '../../src/data/light.ts';
import { NEEDS, SHIVER, WARMTH, type Region } from '../../src/data/needs.ts';
import { REGION_IDS } from '../../src/data/regions.ts';
import { SPELL, type Weather } from '../../src/data/weather.ts';
import { newGame } from '../../src/sim/newGame.ts';
import { cloneState } from '../../src/sim/save.ts';
import { byFire, chilled, comfort, shivering, surroundings, warmthTarget, type Surroundings } from '../../src/sim/systems/needs.ts';
import { spawnKept } from '../../src/sim/systems/kept.ts';
import { hurtPlayer } from '../../src/sim/systems/player.ts';
import { dayNumber, dayTime, skipTime } from '../../src/sim/systems/time.ts';
import { rainedOn, setWeather } from '../../src/sim/systems/weather.ts';
import { Sim } from '../../src/sim/sim.ts';
import type { Player } from '../../src/sim/types.ts';
import { G, heightAt, type Area } from '../../src/sim/world/area.ts';
import { bare, FIELD, raise, standAt } from '../helpers/build.ts';
import { run, until } from '../helpers/inputs.ts';

const game = () => newGame({ seed: 1, peaceful: true });
const NOON = 150;
const NIGHT = 340;

/** Moves on to a second of the day. */
function at(sim: Sim, seconds: number): Sim {
  skipTime(sim, (seconds - dayTime(sim) + 480) % 480);
  return sim;
}

/** Puts the player in water where they can stay. */
function wade(sim: Sim): Sim {
  const a = sim.area;
  const tile = a.ground.findIndex((g, i) => g === G.shallow && a.nodeAt[i]! < 0);
  Object.assign(sim.state.player, { x: (tile % a.w) + 0.5, y: Math.floor(tile / a.w) + 0.5 });
  return sim;
}

const level = (a: Area, x: number, y: number) => heightAt(a, Math.floor(x), Math.floor(y));

/** Runs with some needs held where they are, so that one thing can be looked at. */
const hold = (sim: Sim, seconds: number, needs: Partial<Player['needs']>, input = {}) =>
  run(sim, seconds, (s) => {
    Object.assign(s.state.player.needs, needs);
    return input;
  });

describe('needs, by the table of GAME_DESIGN section 3', () => {
  it('hunger empties in 14 minutes and thirst in 10', () => {
    const sim = game();
    const n = sim.state.player.needs;
    run(sim, 300);
    expect(n.hunger).toBeCloseTo(100 - (100 * 5) / 14, 3);
    expect(n.thirst).toBeCloseTo(50, 3);
    run(sim, 299.5);
    expect(n.thirst).toBeGreaterThan(0);
    run(sim, 1);
    expect(n.thirst).toBe(0);
  });

  it('a need weakens below 25 and not at 25', () => {
    /** Stamina reached, stamina gained in a second, metres run in a second, and seconds that a blow takes. */
    const measure = (needs: Partial<Player['needs']>) => {
      const sim = at(game(), NOON);
      const p = sim.state.player;
      hold(sim, 10, needs);
      const cap = p.stamina;
      p.stamina = 20;
      hold(sim, 1, needs);
      const regen = p.stamina - 20;
      hold(sim, 0.5, needs, { move: { x: 1, y: 0 } });
      const x = p.x;
      hold(sim, 0.5, needs, { move: { x: 1, y: 0 } });
      const pace = (p.x - x) / 0.5;
      hold(sim, 1, needs);
      const tree = sim.area.nodes.find((n) => n.kind === 'pine' && level(sim.area, n.x - 0.8, n.y) === level(sim.area, n.x, n.y))!;
      Object.assign(p, { x: tree.x - 0.8, y: tree.y, stamina: 50, vx: 0, vy: 0 });
      hold(sim, 1 / 30, needs, { action: true });
      const { dur } = p.act!;
      p.act = null;
      p.stamina = 0;
      hold(sim, 1 / 30, needs, { action: true });
      return { cap, regen, pace, dur, tired: p.act!.dur / dur };
    };
    const well = measure({ hunger: 25, thirst: 25, warmth: 26 });
    expect(well.cap).toBe(100);
    expect(well.regen).toBeCloseTo(16, 3);
    expect(well.pace).toBeCloseTo(5.6, 1);
    const weak = measure({ hunger: 24.9, thirst: 24.9, warmth: 20 });
    expect(weak.cap).toBe(60);
    expect(weak.regen).toBeCloseTo(8, 3);
    expect(weak.pace / well.pace).toBeCloseTo(0.88, 2);
    expect(weak.dur / well.dur).toBeCloseTo(1.15, 5);
    // Empty stamina adds its 40% in both cases.
    expect([well.tired, weak.tired]).toEqual([expect.closeTo(1.4, 5), expect.closeTo(1.4, 5)]);
    // A blow at a Kept slows down by the same part as one at a tree.
    const strike = (warmth: number) => {
      const sim = at(game(), NOON);
      const p = sim.state.player;
      spawnKept(sim, 'watcher', p.x + 1, p.y);
      hold(sim, 1 / 30, { warmth }, { action: true });
      expect(p.act).toMatchObject({ kind: 'attack' });
      return p.act!.dur;
    };
    expect(strike(20) / strike(26)).toBeCloseTo(1.15, 5);
    // Each does its own thing only.
    expect(measure({ hunger: 10, warmth: 60 })).toMatchObject({ cap: 60, regen: well.regen, dur: well.dur });
    expect(measure({ thirst: 10, warmth: 60 })).toMatchObject({ cap: 100, dur: well.dur });
    expect(measure({ warmth: 10 })).toMatchObject({ cap: 100, regen: well.regen });
  });

  it('at 0 each costs health, and they add up', () => {
    const loss = (needs: Partial<Player['needs']>) => {
      const sim = wade(at(game(), NIGHT));
      hold(sim, 10, { hunger: 60, thirst: 60, warmth: 60, ...needs });
      return (100 - sim.state.player.hp) / 10;
    };
    expect(loss({})).toBe(0);
    expect(loss({ hunger: 0 })).toBeCloseTo(0.35, 3);
    expect(loss({ thirst: 0 })).toBeCloseTo(0.45, 3);
    expect(loss({ warmth: 0 })).toBeCloseTo(0.4, 3);
    expect(loss({ hunger: 0, thirst: 0, warmth: 0 })).toBeCloseTo(1.2, 3);
    expect(loss({ hunger: 1, thirst: 1, warmth: 1 })).toBe(0);
  });

  it('health comes back at 0.35 a second when fed, watered and left alone for 8 s', () => {
    const gain = (needs: Partial<Player['needs']>) => {
      const sim = at(game(), NOON);
      const p = sim.state.player;
      hurtPlayer(sim, 50, 1, 0);
      hold(sim, 7.9, needs);
      expect(p.hp).toBe(50);
      hold(sim, 10.1, needs);
      return p.hp - 50;
    };
    expect(gain({ hunger: 51, thirst: 51 })).toBeCloseTo(3.5, 1);
    expect(gain({ hunger: 50, thirst: 90 })).toBe(0);
    expect(gain({ hunger: 90, thirst: 50 })).toBe(0);
    const sim = at(game(), NOON);
    sim.state.player.hp = 99.9;
    run(sim, 3);
    expect(sim.state.player.hp).toBe(100);
  });

  it('health lost to a need counts as damage: healing waits 8 s after the need is met', () => {
    for (const need of ['hunger', 'thirst', 'warmth'] as const) {
      // At night in water, or the cold would end by itself.
      const sim = wade(at(game(), NIGHT));
      const p = sim.state.player;
      const met = { hunger: 60, thirst: 60, warmth: 60 };
      // Longer than the wait, so that only the loss itself can hold healing back.
      hold(sim, 10, { ...met, [need]: 0 });
      const { hp } = p;
      expect(hp).toBeLessThan(98);
      hold(sim, 7.9, met);
      expect(p.hp, need).toBe(hp);
      hold(sim, 4.1, met);
      expect(p.hp - hp, need).toBeCloseTo(0.35 * 4, 1);
    }
  });
});

const calm: Surroundings = { dark: 0, region: 'coast', wet: false, rain: false, covered: false, coat: false, torch: false, heat: [] };
const fire = (dist: number) => ({ heat: [{ kind: 'campfire' as const, dist }] });

describe('warmth', () => {
  const night = { ...calm, dark: 1 };

  it('the target adds up time, region, water and heat', () => {
    expect(warmthTarget(calm)).toBe(80);
    expect(warmthTarget(night)).toBe(15);
    const cold = warmthTarget({ ...calm, dark: 0.5 });
    expect(cold).toBe(47.5);
    const by = (o: Partial<Surroundings>, from = cold) => warmthTarget({ ...calm, dark: 0.5, ...o }) - from;
    expect(by({ region: 'ridge' })).toBe(-25);
    for (const region of ['coast', 'pinewood', 'fen', 'orchard'] as Region[]) expect(by({ region })).toBe(0);
    expect(by({ wet: true })).toBe(-15);
    expect(by({ rain: true })).toBe(-42.5);
    expect(by({ rain: true, covered: true })).toBe(0);
    expect(by({ coat: true })).toBe(30);
    expect(by({ rain: true, coat: true })).toBe(30);
    expect(by({ torch: true })).toBe(15);
    expect(by({ torch: true, wet: true, region: 'ridge' })).toBe(-25);
    // From the coldest night, so that the top of the scale does not cut it short.
    const low = { ...night, wet: true };
    expect(warmthTarget({ ...low, ...fire(5) })).toBe(80);
    expect(warmthTarget({ ...low, ...fire(5.01) })).toBe(0);
    expect(warmthTarget({ ...low, heat: [...fire(1).heat, ...fire(2).heat] })).toBe(80);
    expect(warmthTarget({ ...low, heat: [{ kind: 'standingTorch', dist: 1 }] })).toBe(0);
    expect(warmthTarget({ ...calm, coat: true, ...fire(1) })).toBe(100);
    expect(warmthTarget({ ...night, region: 'ridge', rain: true, wet: true })).toBe(0);
  });

  it('a dry night weakens without harming, a torch prevents that, and a day never weakens in fair weather', () => {
    expect(warmthTarget(night)).toBeGreaterThan(0);
    expect(warmthTarget(night)).toBeLessThan(25);
    expect(warmthTarget({ ...night, torch: true })).toBeGreaterThan(25);
    expect(warmthTarget({ ...night, wet: true })).toBe(0);
    expect(warmthTarget({ ...calm, region: 'ridge', wet: true })).toBeGreaterThan(25);
  });

  it('reads what is around the player from the game', () => {
    const sim = at(game(), NOON);
    const p = sim.state.player;
    expect(surroundings(sim)).toEqual(calm);
    at(sim, NIGHT);
    expect(surroundings(sim)).toEqual(night);
    p.pack.push({ item: 'torch', n: 1 });
    expect(surroundings(sim).torch).toBe(false);
    p.weapon = 'torch';
    expect(surroundings(sim).torch).toBe(true);
    // A lantern gives the light then, but the torch is still what warms the hands.
    p.pack.push({ item: 'lantern', n: 1 }, { item: 'hideCoat', n: 1 });
    expect(surroundings(sim)).toMatchObject({ torch: true, coat: true, wet: false });
    expect(surroundings(wade(sim)).wet).toBe(true);
    sim.lamps = [{ kind: 'campfire', area: 'test', x: p.x + 3, y: p.y }, { kind: 'campfire', area: 'tidewell', x: p.x, y: p.y }];
    expect(surroundings(sim).heat).toEqual([{ kind: 'campfire', dist: 3 }]);
  });

  it('knows the region that the player stands in, and Cinder Ridge is colder than all the others', () => {
    const settled = (region: keyof typeof LANDINGS) => {
      const sim = at(newGame({ seed: 1, area: 'island', peaceful: true }), NOON);
      const { x, y } = LANDINGS[region];
      Object.assign(sim.state.player, { x: x + 0.5, y: y + 0.5 });
      expect(surroundings(sim).region).toBe(region);
      hold(sim, 60, { hunger: 100, thirst: 100 });
      return sim.state.player.needs.warmth;
    };
    for (const region of ['coast', 'pinewood', 'fen', 'orchard'] as const) expect(settled(region), region).toBe(80);
    expect(settled('ridge')).toBe(55);
  });

  it('cools at 1.2 a second and warms at 5, and stops at the target', () => {
    const sim = wade(at(game(), NIGHT));
    const p = sim.state.player;
    p.needs.warmth = 80;
    run(sim, 10);
    expect(p.needs.warmth).toBeCloseTo(68, 3);
    sim.lamps = [{ kind: 'campfire', area: 'test', x: p.x, y: p.y }];
    p.needs.warmth = 20;
    run(sim, 10);
    expect(p.needs.warmth).toBeCloseTo(70, 3);
    run(sim, 5);
    expect(p.needs.warmth).toBeCloseTo(80, 6);
  });
});

describe('rain (#181)', () => {
  /** Somebody who stands in the open in this weather from a second of the day on, warm as by day, on the second day unless it is said otherwise. */
  function rained({ from = NOON, day = 2, ridge = false, sky = 'rain' as Weather, pack = [] as Player['pack'] } = {}): Sim {
    const sim = bare(newGame({ seed: 1, peaceful: true, ...(ridge && { area: 'island' as const }) }));
    skipTime(sim, (day - dayNumber(sim)) * TIME.day + from - dayTime(sim));
    const { x, y } = ridge ? LANDINGS.ridge : FIELD;
    standAt(sim, x + 0.5, y + 0.5);
    sim.state.player.pack = [...pack];
    setWeather(sim, sky);
    return sim;
  }
  /** Seconds until they are weakened, until it hurts, and what they shiver from. Never is null. */
  function feels(sim: Sim, seconds: number, input = {}) {
    const p = sim.state.player;
    const start = sim.seconds;
    const out = { shivers: null as number | null, weak: null as number | null, hurt: null as number | null };
    run(sim, seconds, () => {
      const now = sim.seconds - start;
      Object.assign(p.needs, { hunger: 100, thirst: 100 });
      if (shivering(p) > 0) out.shivers ??= now;
      if (p.needs.warmth < NEEDS.weakBelow) out.weak ??= now;
      if (p.needs.warmth <= 0) out.hurt ??= now;
      return input;
    });
    return out;
  }
  const fireBy = (sim: Sim, dist = 3) => {
    const p = sim.state.player;
    sim.lamps = [{ kind: 'campfire', area: p.area, x: p.x + dist, y: p.y }];
    return sim;
  };
  const coat = [{ item: 'hideCoat' as const, n: 1 }];

  it('weakens by day within the shortest spell, but only after three quarters of a minute, and they shiver well before', () => {
    const { shivers, weak, hurt } = feels(rained(), SPELL.lasts[0]);
    expect(weak).toBeGreaterThan(40);
    expect(weak).toBeLessThan(55);
    expect(weak! - shivers!).toBeGreaterThan(12);
    expect(hurt).toBeNull();
    // Dry, the same place at the same hour does nothing.
    expect(feels(rained({ sky: 'clear' }), 130)).toEqual({ shivers: null, weak: null, hurt: null });
    expect(feels(rained({ sky: 'fog' }), 130)).toEqual({ shivers: null, weak: null, hurt: null });
  });

  it.each([false, true])('never hurts by day, however long it goes on (on the ridge: %s)', (ridge) => {
    const sim = rained({ from: 40, ridge });
    // From the end of dawn to the beginning of dusk.
    expect(feels(sim, 240)).toMatchObject({ weak: expect.any(Number), hurt: null });
    expect(sim.state.player.hp).toBe(100);
  });

  it('a fire, a roof and a coat each keep whoever has it well by day, and make well whoever comes to it cold', () => {
    const wet = () => {
      const sim = rained({ from: 60 });
      feels(sim, 90);
      expect(sim.state.player.needs.warmth).toBeCloseTo(20, 0);
      return sim;
    };
    const fire = fireBy(wet());
    expect(feels(fire, 20).hurt).toBeNull();
    expect(fire.state.player.needs.warmth).toBe(100);
    const roof = wet();
    raise(roof, 'shelter', FIELD.x, FIELD.y - 2);
    standAt(roof, FIELD.x + 0.5, FIELD.y + 0.5);
    expect(rainedOn(roof)).toBe(false);
    feels(roof, 20);
    expect(roof.state.player.needs.warmth).toBeCloseTo(80, 0);
    const dressed = rained({ from: 40, pack: coat });
    expect(feels(dressed, 240)).toEqual({ shivers: null, weak: null, hurt: null });
    // On the ridge as well, where nothing else but a fire is near.
    expect(feels(rained({ ridge: true, pack: coat }), 100)).toEqual({ shivers: null, weak: null, hurt: null });
  });

  it('is as hard at night as it was, and no harder for whoever has been in it since the afternoon', () => {
    const night = { ...calm, dark: 1, rain: true };
    // Two points above nothing by a torch as long as it burns, and nothing without one.
    expect([warmthTarget(night), warmthTarget({ ...night, torch: true }), warmthTarget({ ...night, coat: true }), warmthTarget({ ...night, ...fire(2) })]).toEqual([0, 15, 45, 80]);
    const { weak, hurt } = feels(rained({ from: 330 }), 100);
    expect(weak).toBeCloseTo(55 / 1.2, 0);
    expect(hurt).toBeCloseTo(80 / 1.2, 0);
    // Not before the night has fallen.
    const since = 330 - 150;
    expect(feels(rained({ from: 150 }), since + 30).hurt).toBeGreaterThan(since - 2);
    // Not sooner than it did when rain took 25 by day as well.
    expect(feels(rained({ from: 150, ridge: true }), since + 30).hurt).toBeGreaterThan(164);
  });

  it('never warms anybody', () => {
    for (const region of ['coast', 'ridge'] as const) for (const first of [false, true]) for (let dark = 0; dark <= 1; dark += 0.05) for (const extra of [{}, { torch: true }, { wet: true }, { coat: true }]) {
      const at = { ...calm, region, dark, ...extra };
      expect(warmthTarget({ ...at, rain: true, first })).toBeLessThanOrEqual(warmthTarget(at));
    }
  });

  it('leaves whoever has only just come ashore what the first day was, until their first fire is built', () => {
    const p = (sim: Sim) => sim.state.player.needs.warmth;
    const first = rained({ day: 1 });
    expect(surroundings(first).first).toBe(true);
    expect(feels(first, 120)).toEqual({ shivers: null, weak: null, hurt: null });
    expect(p(first)).toBeCloseTo(55, 0);
    // Marked out is not built yet.
    const piece = raise(first, 'campfire', FIELD.x + 8, FIELD.y);
    piece.done = false;
    expect(surroundings(first).first).toBe(true);
    piece.done = true;
    expect(surroundings(first).first).toBeUndefined();
    expect(feels(first, 120).weak).not.toBeNull();
    // The night of the first day is a night like any other, and from the second day on nobody is spared.
    expect(feels(rained({ day: 1, from: 330 }), 100).hurt).not.toBeNull();
    expect(feels(rained({ day: 2 }), 100).weak).not.toBeNull();
  });

  it('is known for what it is: only in the open, without a coat, and not beside a fire', () => {
    expect(chilled(rained())).toBe(true);
    expect(chilled(rained({ sky: 'clear' }))).toBe(false);
    expect(chilled(rained({ pack: coat }))).toBe(false);
    const sim = fireBy(rained(), 5);
    expect([byFire(sim), chilled(sim)]).toEqual([true, false]);
    fireBy(sim, 5.1);
    expect([byFire(sim), chilled(sim)]).toEqual([false, true]);
    // A light that gives no heat is no fire, however near.
    const { area, x, y } = sim.state.player;
    sim.lamps = [{ kind: 'torch', area, x, y }];
    expect([byFire(sim), chilled(sim)]).toEqual([false, true]);
  });

  it('is told to every picture together with the fire, and that leaves nothing for the garbage collector', () => {
    const into = { byFire: false, chilled: false };
    const dry = rained({ sky: 'clear' });
    const sims = [rained(), dry, rained({ pack: coat }), fireBy(rained(), 5), fireBy(rained(), 5.1), fireBy(rained({ sky: 'clear' }))];
    for (const sim of sims) {
      expect(comfort(sim, into)).toBe(into);
      expect(into).toEqual({ byFire: byFire(sim), chilled: chilled(sim) });
    }
    // A long way to an answer: a yard with walls and fires that are all too far off, and a bag without a coat.
    const sim = rained({ pack: [{ item: 'wood', n: 5 }, { item: 'stone', n: 5 }] });
    for (let i = 0; i < 4; i++) raise(sim, 'wall', FIELD.x - 2 + i, FIELD.y - 5);
    sim.lamps = Array.from({ length: 6 }, (_, i) => ({ kind: 'campfire', area: sim.state.player.area, x: FIELD.x + 9, y: FIELD.y + i }));
    setFlagsFromString('--expose-gc');
    const collect = runInNewContext('gc') as () => void;
    const garbage = () => {
      collect();
      const before = process.memoryUsage().heapUsed;
      for (let i = 0; i < 100_000; i++) comfort(sim, into);
      return (process.memoryUsage().heapUsed - before) / 100_000;
    };
    // The first times pay for compiling it.
    const bytes = Math.min(...Array.from({ length: 5 }, garbage));
    expect(into).toEqual({ byFire: false, chilled: true });
    expect(bytes).toBeLessThan(4);
  });

  it('wading in it on the ridge is the one thing that hurts by day, and not before a good minute has passed', () => {
    const sim = rained({ from: 40, ridge: true });
    const a = sim.area;
    const tile = a.ground.findIndex((g, i) => g === G.shallow && a.fresh[i] === 1 && a.nodeAt[i]! < 0 && REGION_IDS[a.region[i]!] === 'ridge');
    Object.assign(sim.state.player, { x: (tile % a.w) + 0.5, y: Math.floor(tile / a.w) + 0.5 });
    expect(surroundings(sim)).toMatchObject({ region: 'ridge', wet: true, rain: true, dark: 0 });
    const { weak, hurt } = feels(sim, 100);
    expect(weak).toBeCloseTo(55 / 1.2, 0);
    expect(hurt).toBeCloseTo(80 / 1.2, 0);
    const at = { ...calm, region: 'ridge' as const, wet: true, rain: true };
    // Out of the water it is 10 at once, a coat keeps more than half, and dry it is no worse than cool.
    expect([warmthTarget(at), warmthTarget({ ...at, wet: false }), warmthTarget({ ...at, coat: true }), warmthTarget({ ...at, rain: false })]).toEqual([0, 10, 70, 40]);
    // Wading in the rain anywhere else only weakens.
    expect(warmthTarget({ ...at, region: 'coast' })).toBe(5);
    // Nor does it hurt on the first day, before there has been a fire.
    expect(warmthTarget({ ...at, first: true })).toBe(15);
  });

  it('they shiver from the cold alone, most from where it weakens them, and nobody does in a cave or by day', () => {
    const at = (warmth: number) => shivering({ needs: { warmth } } as Player);
    expect([at(100), at(WARMTH.cave), at(45), at(35), at(25), at(0)]).toEqual([0, 0, 0, 0.5, 1, 1]);
    expect(warmthTarget({ ...calm, region: 'ridge' })).toBeGreaterThan(SHIVER.from);
  });
});

describe('warnings', () => {
  const told = (sim: Sim, seconds: number, each: (i: number) => void = () => {}) => {
    const out: string[] = [];
    for (let i = 0; i < seconds * 30; i++) {
      each(i);
      run(sim, 1 / 30);
      for (const e of sim.events) if (e.type === 'need') out.push(`${e.need} ${e.level}`);
    }
    return out;
  };

  it('come once when a need gets low and once when it is empty, also after a reload', () => {
    let sim = at(game(), NOON);
    sim.state.player.needs.thirst = 25.5;
    expect(told(sim, 5)).toEqual(['thirst 1']);
    sim = new Sim(cloneState(sim.state));
    expect(told(sim, 5)).toEqual([]);
    sim.state.player.needs.thirst = 0.5;
    expect(told(sim, 5)).toEqual(['thirst 2']);
    // After a drink it starts over.
    sim.state.player.needs.thirst = 40;
    expect(told(sim, 1)).toEqual([]);
    sim.state.player.needs.thirst = 24;
    expect(told(sim, 1)).toEqual(['thirst 1']);
  });

  it('do not repeat while warmth hovers around the point', () => {
    const sim = at(game(), NOON);
    const n = sim.state.player.needs;
    expect(told(sim, 20, (i) => (n.warmth = 25 + Math.sin(i / 20) * 8))).toEqual(['warmth 1']);
  });
});

describe('full neglect', () => {
  /**
   * Plays without any input. Seconds until the first need is low, until the start of the last stretch with a need low all the time,
   * until health is lost, and until the end. A cold night that a warm day follows is a warning, but not of the death that comes later.
   */
  function neglect(sim: Sim) {
    const p = sim.state.player;
    const start = sim.seconds;
    let weak = -1;
    let last = -1;
    let harm = -1;
    const end = until(sim, 3600, () => {
      const now = sim.seconds - start;
      if (Object.values(p.needs).every((v) => v >= 25)) last = -1;
      else if (last < 0) last = now;
      if (weak < 0) weak = last;
      if (harm < 0 && p.hp < 100) harm = now;
      return p.defeated;
    });
    return { weak, last, harm, end, cause: p.cause };
  }
  const minutes = (s: number) => `${(s / 60).toFixed(1)} min`;
  const report = (name: string, r: ReturnType<typeof neglect>) =>
    console.log(`${name}: weak after ${minutes(r.weak)}, for good after ${minutes(r.last)}, losing health after ${minutes(r.harm)}, dead after ${minutes(r.end)} (${r.cause})`);

  it('on dry land from a new game', () => {
    const r = neglect(game());
    report('new game, on the beach', r);
    expect(r.weak).toBeGreaterThan(0);
    expect(r.end - r.last).toBeGreaterThan(120);
    expect(r.cause).toBe('thirst');
  });

  it('weakens at least two minutes before it kills in the worst case there is: standing in water, whenever that begins', () => {
    let worst: (ReturnType<typeof neglect> & { gap: number; begins: number }) | null = null;
    for (let begins = 0; begins < 480; begins += 20) {
      const sim = wade(at(game(), begins));
      const r = neglect(sim);
      const gap = r.end - r.last;
      if (begins === 40) report('new game, standing in water', r);
      if (!worst || gap < worst.gap) worst = { ...r, gap, begins };
    }
    report(`shortest warning, in water from second ${worst!.begins} of the day`, worst!);
    expect(worst!.gap).toBeGreaterThan(120);
    // Section 3: neglect takes over four minutes to kill.
    expect(worst!.end).toBeGreaterThan(240);
  });

  it('would still do so if the night never ended', () => {
    const sim = wade(at(game(), NIGHT));
    let ticks = 0;
    let weak = -1;
    until(sim, 3600, () => {
      ticks++;
      // Back by the tick that just passed, so that the clock stands still.
      sim.state.tick--;
      if (weak < 0 && sim.state.player.needs.warmth < 25) weak = ticks / 30;
      return sim.state.player.defeated;
    });
    const end = ticks / 30;
    console.log(`endless night in water: weak after ${minutes(weak)}, dead after ${minutes(end)}`);
    expect(end - weak).toBeGreaterThan(120);
    expect(end).toBeGreaterThan(240);
    expect(sim.state.player.cause).toBe('warmth');
  });

  it('says what the player died of', () => {
    const cause = (needs: Partial<Player['needs']>, hit = false) => {
      const sim = wade(at(game(), NIGHT));
      Object.assign(sim.state.player.needs, needs);
      // The last time that they fall, or half a second later they would be in a cell.
      Object.assign(sim.state.player, { hp: 0.2, captured: true });
      if (hit) hurtPlayer(sim, 9, 1, 0);
      else run(sim, 2);
      expect(sim.events.filter((e) => e.type === 'defeat')).toHaveLength(hit ? 1 : 0);
      expect(sim.state.player).toMatchObject({ defeated: true, hp: 0 });
      return sim.state.player.cause;
    };
    expect(cause({ hunger: 0 })).toBe('hunger');
    expect(cause({ thirst: 0 })).toBe('thirst');
    expect(cause({ warmth: 0 })).toBe('warmth');
    expect(cause({ hunger: 0, thirst: 0, warmth: 0 })).toBe('thirst');
    expect(cause({ thirst: 0 }, true)).toBe('kept');
  });
});
