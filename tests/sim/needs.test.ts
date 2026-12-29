import { describe, expect, it } from 'vitest';
import { LANDINGS } from '../../src/data/island.ts';
import type { Region } from '../../src/data/needs.ts';
import { newGame } from '../../src/sim/newGame.ts';
import { cloneState } from '../../src/sim/save.ts';
import { surroundings, warmthTarget, type Surroundings } from '../../src/sim/systems/needs.ts';
import { spawnKept } from '../../src/sim/systems/kept.ts';
import { hurtPlayer } from '../../src/sim/systems/player.ts';
import { dayTime, skipTime } from '../../src/sim/systems/time.ts';
import { Sim } from '../../src/sim/sim.ts';
import type { Player } from '../../src/sim/types.ts';
import { G, heightAt, type Area } from '../../src/sim/world/area.ts';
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

describe('warmth', () => {
  const calm: Surroundings = { dark: 0, region: 'coast', wet: false, rain: false, covered: false, coat: false, torch: false, heat: [] };
  const night = { ...calm, dark: 1 };
  const fire = (dist: number) => ({ heat: [{ kind: 'campfire' as const, dist }] });

  it('the target adds up time, region, water and heat', () => {
    expect(warmthTarget(calm)).toBe(80);
    expect(warmthTarget(night)).toBe(15);
    const cold = warmthTarget({ ...calm, dark: 0.5 });
    expect(cold).toBe(47.5);
    const by = (o: Partial<Surroundings>, from = cold) => warmthTarget({ ...calm, dark: 0.5, ...o }) - from;
    expect(by({ region: 'ridge' })).toBe(-25);
    for (const region of ['coast', 'pinewood', 'fen', 'orchard'] as Region[]) expect(by({ region })).toBe(0);
    expect(by({ wet: true })).toBe(-15);
    expect(by({ rain: true })).toBe(-25);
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
