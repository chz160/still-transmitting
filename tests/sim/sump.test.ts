import { describe, expect, it } from 'vitest';
import { wrongWith } from '../../src/bot/check.ts';
import { HINT_AFTER, LEVER_IDS, LEVERS, NOTED, PARTS, PUZZLE_LINES, SAID, SHIFT, STATIONS, SUMP, THIN, type LeverId, type StationId } from '../../src/data/puzzles.ts';
import { PLAYER, TICK_RATE } from '../../src/data/tuning.ts';
import { canStand } from '../../src/sim/move.ts';
import { seal, openSave } from '../../src/sim/save.ts';
import { Sim } from '../../src/sim/sim.ts';
import { openRooms } from '../../src/sim/systems/caves.ts';
import { pickTarget } from '../../src/sim/systems/context.ts';
import { spawnKept } from '../../src/sim/systems/keptArrive.ts';
import { dryCost } from '../../src/sim/systems/keptMove.ts';
import { caveLamps } from '../../src/sim/systems/light.ts';
import { byFire, defeat, surroundings, warmthTarget } from '../../src/sim/systems/needs.ts';
import { canDo, gateOpen, inOpenSafe, isDone, isFinished, partBack, progress, puzzleLine, stationJob, thinness } from '../../src/sim/systems/puzzles.ts';
import { remainsAt } from '../../src/sim/systems/remains.ts';
import { whereabouts } from '../../src/sim/systems/required.ts';
import { isOffDuty, isUp, loadOf, mastBack, shiftAt, type Shift } from '../../src/sim/systems/sump.ts';
import { groundNow, levelAt } from '../../src/sim/systems/water.ts';
import { goThrough } from '../../src/sim/systems/ways.ts';
import { idleInput, type SimEvent } from '../../src/sim/types.ts';
import { G, heightAt, type Area } from '../../src/sim/world/area.ts';
import { getArea } from '../../src/sim/world/world.ts';
import { deskSays, pumpsSay, SAID_BEFORE, springsSay, staysFor, stationSays } from '../../src/ui/stationSays.ts';
import { standAt } from '../helpers/build.ts';
import { armed, captive, untilCell } from '../helpers/captive.ts';
import { atMouth, goTo, hold, pull, pumpBoth, relieve, setClock, toPit, toShut, toWheel, wait, work } from '../helpers/puzzler.ts';
import { finishes } from '../helpers/reach.ts';
import { die, next, reload } from '../helpers/ruins.ts';

const cave = getArea('sump');
const pit = cave.cave!.pit!;
/** A point of the map by column and row of the plan, in the middle of its tile. */
const at = (x: number, y: number) => ({ x: x + 16.5, y: y + 16.5 });
const BED = at(25, 15);
const inside = (peaceful = true) => {
  const sim = atMouth({ cave: 'sump', peaceful });
  goThrough(sim, 'sump');
  sim.step(idleInput());
  return sim;
};
const types = (all: readonly SimEvent[]) => all.map((e) => e.type);
/** Lets the clock leap, as in a night or a day in the cell, with one step after it. */
const leap = (sim: Sim, seconds: number) => {
  sim.state.tick += Math.round(seconds * TICK_RATE) - 1;
  sim.step(idleInput());
};
const has = (sim: Sim, item: string) => sim.state.player.pack.some((o) => o.item === item);

describe('the plan of the Sump', () => {
  it('has a pit in the bed of its basin, with one way down and room at the bottom', () => {
    expect(pit.size).toBe(20);
    const h = (x: number, y: number) => heightAt(cave, x + 16, y + 16);
    expect([24, 25, 26, 27, 28].map((x) => h(x, 17))).toEqual([-1, -1, -2, -3, -3]);
    expect(h(26, 19)).toBe(-3);
    // Down to the floor and up again, for the player and for nobody else who is wider.
    const sim = inside();
    toPit(sim);
    const way = sim.paths.find(cave, cave.spawn, at(26, 19), { limit: 9999, who: 'player' });
    expect(way).not.toBeNull();
    expect(sim.paths.find(cave, at(26, 19), cave.spawn, { limit: 9999, who: 'player' })).not.toBeNull();
    for (const side of [at(23, 19), at(26, 21), at(29, 19)]) {
      const short = sim.paths.find(cave, side, at(26, 19), { limit: 9999, who: 'player' })!;
      // From every other side one goes round to the steps.
      expect(short.some((p) => p.y < at(0, 18).y && p.x < at(26, 0).x)).toBe(true);
    }
  });

  it('keeps the short way through the water free, and the shelves leave two ways round', () => {
    const sim = inside();
    expect(sim.paths.find(cave, at(21, 15), at(35, 15), { limit: 9999, who: 'player' })!.length).toBeLessThan(16);
    const from = at(6, 23);
    for (const end of [at(4, 10), at(4, 20)]) expect(sim.paths.find(cave, from, end, { limit: 9999, who: 'player' })).not.toBeNull();
  });

  it('lets nobody see whoever goes from the south door to the board', () => {
    const sim = inside(false);
    const watcher = sim.state.kept.find((k) => k.type === 'watcher' && k.post && k.post.x < 24 && k.post.y > 24)!;
    expect(watcher.post).toEqual(at(4, 12));
    for (const [x, y] of [[6, 22], [7, 20], [8, 19], [9, 16], [9, 13], [9, 11]] as const) {
      standAt(sim, at(x, y).x, at(x, y).y);
      wait(sim, 1.5);
      expect(watcher.mode, `${x},${y}`).toBe('guard');
    }
  });
});

describe('the water', () => {
  const height = (sim: Sim) => levelAt(sim);
  /** With these levers up, whatever it takes to get them there. */
  const levers = (sim: Sim, ...up: LeverId[]) => {
    sim.state.sump.water = { from: levelAt(sim), since: sim.state.tick };
    sim.state.sump.up = [...up];
  };
  const shut = (sim: Sim) => {
    sim.state.sump.water = { from: levelAt(sim), since: sim.state.tick };
    sim.state.puzzles.sump = { steps: { sumpPump: 1, sumpWire: 1, sumpMast: 1, sumpHalf: 1, sumpWheel: 1, sumpFit: 1, sumpShut: 1 }, seen: [], idle: 0, day: 0, noted: 0, open: false, by: null };
    sim.state.parts.wheel = 'fitted';
  };
  /** Seconds until it stands so high. */
  const until = (sim: Sim, to: number, most = 400) => {
    const since = sim.state.tick;
    const down = levelAt(sim) > to;
    while (down ? levelAt(sim) > to + 1e-9 : levelAt(sim) < to - 1e-9) {
      if (sim.state.tick - since > most * TICK_RATE) return Infinity;
      sim.step(idleInput());
    }
    return (sim.state.tick - since) / TICK_RATE;
  };

  it('stands still until somebody pumps, and goes where the table says', () => {
    const sim = inside();
    wait(sim, 20);
    expect(height(sim)).toBe(SUMP.full);
    levers(sim, 'pumpA', 'mast');
    expect(until(sim, SUMP.hand)).toBeCloseTo(7.5, 0);
    wait(sim, 20);
    expect(height(sim)).toBe(SUMP.hand);
    levers(sim, 'pumpA', 'pumpB');
    expect(until(sim, 0)).toBeCloseTo(28.7, 0);
    expect(until(sim, SUMP.half)).toBeCloseTo(13.2, 0);
    wait(sim, 30);
    expect(height(sim)).toBe(SUMP.half);
    levers(sim, 'pumpB');
    // One pump alone takes as much out as runs in, from this side too.
    expect(until(sim, SUMP.hand)).toBeGreaterThan(50);
    levers(sim);
    expect(until(sim, SUMP.full)).toBeLessThan(6);
  });

  it('is gone for good once the sluice is shut, with one pump or both', () => {
    for (const [up, from, seconds] of [[['pumpA'], SUMP.full, 178], [['pumpA'], SUMP.half, 87], [['pumpA', 'pumpB'], SUMP.full, 89], [['pumpA', 'pumpB'], SUMP.half, 43]] as const) {
      const sim = inside();
      shut(sim);
      sim.state.sump.up = [];
      sim.state.sump.water = { from, since: sim.state.tick };
      wait(sim, 30);
      expect(height(sim)).toBe(from);
      levers(sim, ...up);
      expect(Math.abs(until(sim, SUMP.dry) - seconds)).toBeLessThan(2);
      sim.step(idleInput());
      expect(isDone(sim, 'sumpDry')).toBe(true);
      sim.state.sump.up = ['mast'];
      wait(sim, 100);
      expect(height(sim)).toBe(SUMP.dry);
    }
  });

  it('is the same after a reload at any moment, and after a leap of the clock', () => {
    const sim = inside();
    pumpBoth(sim);
    for (let i = 0; i < 12; i++) {
      wait(sim, 4);
      const again = reload(sim);
      expect(levelAt(again)).toBeCloseTo(levelAt(sim), 10);
      // What goes on from there is no different either.
      const far = reload(sim);
      wait(again, 3);
      leap(far, 3);
      expect(levelAt(far)).toBeCloseTo(levelAt(again), 10);
    }
  });

  it('turns round in the middle of a movement without a jump', () => {
    const sim = inside();
    pumpBoth(sim);
    let was = levelAt(sim);
    for (const [i, id] of (['pumpA', 'pumpA', 'pumpB', 'pumpA', 'pumpB', 'pumpA'] as const).entries()) {
      for (let k = 0; k < (i + 2) * 40; k++) {
        sim.step(idleInput());
        expect(Math.abs(levelAt(sim) - was)).toBeLessThan(0.002);
        was = levelAt(sim);
      }
      goTo(sim, 'sumpBoard');
      pull(sim, id);
      was = levelAt(sim);
    }
  });

  it('makes cold ground of the bed, then wet, then dry, for everybody who asks', () => {
    const sim = inside();
    const ground = () => groundNow(sim, cave, BED.x, BED.y);
    const cost = () => dryCost(sim, cave, spawnKept(sim, 'watcher', at(16, 12).x, at(16, 12).y))(Math.floor(BED.x), Math.floor(BED.y));
    const feels = () => {
      standAt(sim, BED.x, BED.y);
      const s = surroundings(sim);
      return { wet: s.wet, chill: s.chill === true, at: warmthTarget(s) };
    };
    for (const [from, g, wet, chill] of [[SUMP.full, G.chill, true, true], [SUMP.hand, G.chill, true, true], [0.31, G.chill, true, true], [0.29, G.shallow, true, false], [0.01, G.shallow, true, false], [0, G.cave, false, false], [SUMP.half, G.cave, false, false]] as const) {
      sim.state.sump.water = { from, since: sim.state.tick };
      sim.state.sump.up = ['pumpA', 'pumpB'];
      expect(ground(), `${from}`).toBe(g);
      expect(feels()).toMatchObject({ wet, chill });
      expect(cost() > 0).toBe(wet);
    }
    // At the rim it is shallow for longer.
    sim.state.sump.water = { from: 0.55, since: sim.state.tick };
    expect(groundNow(sim, cave, at(22, 15).x, at(22, 15).y)).toBe(G.shallow);
    sim.state.sump.water = { from: 0.5, since: sim.state.tick };
    expect(groundNow(sim, cave, at(22, 15).x, at(22, 15).y)).toBe(G.cave);
    // Nowhere else does anything ever change.
    const island = getArea('island');
    for (let t = 0; t < island.ground.length; t += 97) expect(groundNow(sim, island, t % island.w, Math.floor(t / island.w))).toBe(island.ground[t]);
  });

  it('lets somebody walk over the dry bed as fast as anywhere, and is not told as ice-cold then', () => {
    const go = (from: number) => {
      const sim = inside();
      sim.state.caves.sump!.rooms = 0b11;
      sim.state.sump = { up: ['pumpA', 'pumpB'], mast: null, water: { from, since: sim.state.tick } };
      standAt(sim, at(23, 12).x, at(23, 12).y);
      const all: SimEvent[] = [];
      for (let i = 0; i < 45; i++) {
        sim.step({ ...idleInput(), move: { x: 1, y: 0 } });
        all.push(...sim.events);
      }
      return { far: sim.state.player.x - at(23, 12).x, told: types(all).includes('hazard'), ground: new Set(all.flatMap((e) => (e.type === 'step' ? [e.ground] : []))) };
    };
    const [cold, dry] = [go(SUMP.full), go(SUMP.half)];
    expect(cold.far).toBeLessThan(dry.far * 0.6);
    expect([cold.told, dry.told]).toEqual([true, false]);
    expect(cold.ground).toEqual(new Set([G.chill]));
    expect(dry.ground).toEqual(new Set([G.cave]));
  });

  it('sends the Kept another way when the bed begins or stops to be wet', () => {
    const sim = inside();
    const k = spawnKept(sim, 'watcher', at(35, 12).x, at(35, 12).y);
    sim.state.sump = { up: ['pumpA', 'pumpB'], mast: null, water: { from: 0.302, since: sim.state.tick } };
    k.mode = 'down';
    for (const edge of [0.302, 0.002]) {
      sim.state.sump.water = { from: edge, since: sim.state.tick };
      sim.step(idleInput());
      k.route = [at(30, 12)];
      for (let i = 0; i < 6; i++) sim.step(idleInput());
      expect(k.route, `${edge}`).toEqual([]);
    }
    // Not at every height in between: that would be a search in every tick.
    k.route = [at(30, 12)];
    wait(sim, 1);
    expect(k.route).toHaveLength(1);
  });
});

describe('the pit', () => {
  /** Walks straight into it from a side for a while. */
  const push = (sim: Sim, from: { x: number; y: number }, x: number, y: number, seconds = 2) => {
    standAt(sim, from.x, from.y);
    const all: SimEvent[] = [];
    for (let i = 0; i < seconds * 30; i++) {
      sim.step({ ...idleInput(), move: { x, y } });
      all.push(...sim.events);
      sim.state.player.hp = 100;
      const p = sim.state.player;
      expect(pit.has(Math.floor(p.y) * cave.w + Math.floor(p.x))).toBe(false);
    }
    return all;
  };
  const sides = [[at(25, 15), 0, 1], [at(22, 17), 1, 0], [at(30, 19), -1, 0], [at(26, 22), 0, -1]] as const;

  it('is shut from every side as long as there is water in it, and says so once in a while', () => {
    const sim = inside();
    const told = sides.flatMap(([from, x, y]) => push(sim, from, x, y)).filter((e) => e.type === 'water');
    expect(told).toEqual([{ type: 'water', now: 'brink' }]);
    standAt(sim, at(16, 12).x, at(16, 12).y);
    wait(sim, SUMP.brink.again + 1);
    expect(types(push(sim, ...sides[0]))).toContain('water');
    // The Kept do not get in either, nor does anything roll in there.
    for (const t of pit) expect(sim.paths.open(cave, t % cave.w, Math.floor(t / cave.w)), `${t}`).toBe(false);
    pumpBoth(sim);
    wait(sim, 50);
    expect(levelAt(sim)).toBe(SUMP.half);
    push(sim, ...sides[0]);
  });

  it('opens once, for everybody, and can then be walked by both', () => {
    const sim = inside();
    toPit(sim);
    for (const who of ['player', 'kept'] as const) expect(sim.paths.find(cave, at(20, 15), at(26, 19), { limit: 9999, who }), who).not.toBeNull();
    // It drops only from edges that are too high to step down.
    standAt(sim, at(26, 19).x, at(26, 19).y);
    expect(canStand(sim, cave, sim.state.player.x, sim.state.player.y, PLAYER.radius, -3, 'player')).toBe(true);
  });

  it('never has anybody in it while it is shut, and is never shut again', () => {
    const sim = inside();
    toPit(sim);
    standAt(sim, at(26, 19).x, at(26, 19).y);
    for (const change of [() => leap(sim, 5000), () => (sim.state.sump.up = ['mast']), () => leap(sim, 20000)]) {
      change();
      wait(sim, 2);
      expect(levelAt(sim)).toBe(SUMP.dry);
      expect(surroundings(sim)).toMatchObject({ wet: false });
    }
    const again = reload(sim);
    expect([again.state.player.x, again.state.player.y]).toEqual([sim.state.player.x, sim.state.player.y]);
  });

  it('gets no remains, and neither does the bed, before it is dry for good', () => {
    const sim = inside();
    pumpBoth(sim);
    wait(sim, 50);
    // Dry for a minute, and under water again when somebody comes for it.
    standAt(sim, BED.x, BED.y);
    const o = remainsAt(sim, { x: 0, y: 0 });
    expect(cave.ground[Math.floor(o.y) * cave.w + Math.floor(o.x)]).not.toBe(G.chill);
    expect(cave.ground[Math.floor(o.y) * cave.w + Math.floor(o.x)]).not.toBe(G.shallow);
    const dry = inside();
    toPit(dry);
    standAt(dry, BED.x, BED.y);
    expect(remainsAt(dry, { x: 0, y: 0 })).toEqual({ x: BED.x, y: BED.y });
  });
});

describe('the board', () => {
  it('carries nine, and lets only the lever drop back that would be too much', () => {
    const sim = inside();
    work(sim, 'sumpBoard');
    expect(loadOf(sim)).toBe(LEVERS.mast.takes);
    expect(pull(sim, 'lamps', 'heater').filter((e) => e.type === 'board')).toEqual([{ type: 'board', lever: 'lamps', did: 'up' }, { type: 'board', lever: 'heater', did: 'up' }]);
    expect(pull(sim, 'pumpA')).toContainEqual({ type: 'board', lever: 'pumpA', did: 'drops' });
    expect(sim.state.sump.up).toEqual(['lamps', 'heater', 'mast']);
    pull(sim, 'heater', 'pumpA');
    expect(loadOf(sim)).toBe(SUMP.carries);
    expect(pull(sim, 'pumpB')).toContainEqual({ type: 'board', lever: 'pumpB', did: 'drops' });
  });

  it('never carries more, whatever anybody taps, and every sum that fits can be had', () => {
    const sim = inside();
    work(sim, 'sumpBoard');
    pull(sim, 'wire');
    const seen = new Set<string>();
    const dice = (i: number) => LEVER_IDS[(i * 7 + (i >> 3) * 3) % LEVER_IDS.length]!;
    for (let i = 0; i < 600; i++) {
      pull(sim, dice(i));
      expect(loadOf(sim)).toBeLessThanOrEqual(SUMP.carries);
      seen.add(sim.state.sump.up.join(' '));
    }
    expect(seen).toContain('lamps heater pumpA pumpB');
  });

  it('holds the lever of the mast with wire, which has to come off first', () => {
    const sim = inside();
    work(sim, 'sumpBoard');
    expect(puzzleLine(sim)).toBe(PUZZLE_LINES.sumpBoard[0]);
    expect(pull(sim, 'mast')).toContainEqual({ type: 'board', lever: 'mast', did: 'wired' });
    expect(isUp(sim, 'mast')).toBe(true);
    expect(puzzleLine(sim)).toBe(PUZZLE_LINES.sumpWire[0]);
    expect(pull(sim, 'wire')).toContainEqual({ type: 'board', lever: 'wire', did: 'unwound' });
    // The same tap does not also pull it.
    expect(isUp(sim, 'mast')).toBe(true);
    expect(puzzleLine(sim)).toBe(PUZZLE_LINES.sumpLever[0]);
    expect(pull(sim, 'wire')).toEqual([]);
    expect(types(pull(sim, 'mast'))).toEqual(expect.arrayContaining(['thin', 'board']));
    expect(thinness(sim)).not.toBeNull();
    expect(mastBack(sim)).toBeCloseTo(SUMP.back, 0);
  });

  it('does nothing for somebody who does not stand at it', () => {
    const sim = inside();
    expect(pull(sim, 'lamps', 'wire')).toEqual([]);
    expect(sim.state.sump.up).toEqual(['mast']);
  });

  it('lights the lamps and the heater, which warms whoever stands on the planks', () => {
    const sim = inside();
    const planks = at(17, 15);
    standAt(sim, planks.x, planks.y);
    expect(byFire(sim)).toBe(false);
    const before = { lamps: caveLamps(sim).length, at: warmthTarget(surroundings(sim)) };
    work(sim, 'sumpBoard');
    pull(sim, 'lamps', 'heater');
    expect(caveLamps(sim)).toHaveLength(before.lamps + cave.cave!.round.length + 1);
    standAt(sim, planks.x, planks.y);
    expect(byFire(sim)).toBe(true);
    expect(warmthTarget(surroundings(sim))).toBeGreaterThan(before.at + 20);
    work(sim, 'sumpBoard');
    pull(sim, 'heater');
    expect(caveLamps(sim)).toHaveLength(before.lamps + cave.cave!.round.length);
  });

  it('puts the lever of the mast up by itself, with a tick before that, and the pumps drop out', () => {
    const sim = inside();
    pumpBoth(sim);
    pull(sim, 'lamps', 'heater');
    expect(loadOf(sim)).toBe(9);
    const all = wait(sim, SUMP.back + 1);
    const ticks = all.filter((e) => e.type === 'ticks').length;
    // From once a second to four times.
    expect(ticks).toBeGreaterThan(SUMP.ticks * 2);
    expect(ticks).toBeLessThan(SUMP.ticks * 3);
    expect(all.find((e) => e.type === 'springs')).toMatchObject({ drops: true });
    expect(sim.state.sump.up).toEqual(['lamps', 'heater', 'mast']);
    expect(sim.state.sump.mast).toBeNull();
    expect(thinness(sim)).toBeNull();
    expect(THIN.sumpMast).toBe(SUMP.back);
    wait(sim, 70);
    expect(levelAt(sim)).toBe(SUMP.full);
  });

  it('leaves one pump on if there is room for it', () => {
    const sim = inside();
    work(sim, 'sumpBoard');
    pull(sim, 'wire', 'mast', 'pumpB');
    expect(wait(sim, SUMP.back + 1).find((e) => e.type === 'springs')).toMatchObject({ drops: false });
    expect(sim.state.sump.up).toEqual(['pumpB', 'mast']);
  });

  it('puts it up at its own tick, however far the clock leaps', () => {
    const [walks, leaps] = [inside(), inside()];
    for (const sim of [walks, leaps]) pumpBoth(sim);
    wait(walks, SUMP.back + 20);
    leap(leaps, SUMP.back + 20);
    expect(leaps.state.sump).toEqual(walks.state.sump);
    expect(levelAt(leaps)).toBeCloseTo(levelAt(walks), 10);
    // The bed was dry in between, and that counts also for somebody who has slept through it.
    expect(isDone(leaps, 'sumpHalf')).toBe(true);
    leap(leaps, 9999);
    expect(levelAt(leaps)).toBe(SUMP.full);
  });

  it('gives the mast its power back by hand, and the note is as it was', () => {
    const sim = inside();
    work(sim, 'sumpBoard');
    pull(sim, 'wire', 'mast');
    wait(sim, 5);
    expect(thinness(sim)).not.toBeNull();
    pull(sim, 'mast');
    expect(thinness(sim)).toBeNull();
    expect(sim.state.sump.mast).toBeNull();
    // With both pumps on there is no room for it, and it is that one which drops back.
    pumpBoth(sim);
    expect(pull(sim, 'mast')).toContainEqual({ type: 'board', lever: 'mast', did: 'drops' });
    expect(sim.state.sump.mast).not.toBeNull();
  });

  it('leaves a note alone that is thin for longer from elsewhere', () => {
    const sim = inside();
    work(sim, 'sumpBoard');
    sim.state.thin = { from: sim.state.tick, until: sim.state.tick + 9000, gone: false };
    const thin = { ...sim.state.thin };
    pull(sim, 'wire', 'mast', 'mast');
    expect(sim.state.thin).toEqual(thin);
  });

  it('lets the mast alone once the basin is dry', () => {
    const sim = inside();
    toPit(sim);
    wait(sim, SUMP.back);
    work(sim, 'sumpBoard');
    expect(isUp(sim, 'mast')).toBe(true);
    expect(pull(sim, 'mast')).toContainEqual({ type: 'board', lever: 'mast', did: 'keeps' });
    expect(thinness(sim)).toBeNull();
  });
});

describe('the puzzle of the Sump', () => {
  const lines = (sim: Sim, name: keyof typeof PUZZLE_LINES) => {
    const at = progress(sim, 'sump')!;
    const was = at.idle;
    expect(puzzleLine(sim)).toBe(PUZZLE_LINES[name][0]);
    at.idle = HINT_AFTER;
    expect(puzzleLine(sim)).toBe(PUZZLE_LINES[name][1]);
    at.idle = was;
  };

  it('goes from the glow to the mask, one thing after another, with a line for each', () => {
    const sim = inside();
    expect(puzzleLine(sim)).toBeNull();
    work(sim, 'sumpGlow');
    lines(sim, 'sumpGlow');
    work(sim, 'sumpDesk');
    expect(progress(sim, 'sump')!.noted & NOTED.desk).toBe(0);
    lines(sim, 'sumpGlow');
    work(sim, 'sumpBoard');
    lines(sim, 'sumpBoard');
    pull(sim, 'pumpA', 'mast');
    lines(sim, 'sumpWire');
    pull(sim, 'wire');
    lines(sim, 'sumpLever');
    pull(sim, 'mast', 'pumpB');
    lines(sim, 'sumpSinks');
    // The wheel is under water, and the pit is shut.
    expect(stationJob(sim, 'sumpWheel')).toBeNull();
    for (const id of ['sumpScreen', 'sumpCase'] as const) expect(stationJob(sim, id), id).toBeNull();
    wait(sim, 30);
    expect(stationJob(sim, 'sumpGlow')).toBeNull();
    wait(sim, 5);
    lines(sim, 'sumpHalf');
    const all = wait(sim, 14);
    expect(all.filter((e) => e.type === 'water')).toEqual([{ type: 'water', now: 'stops' }]);
    work(sim, 'sumpDesk');
    expect(progress(sim, 'sump')!.noted & NOTED.desk).toBe(NOTED.desk);
    work(sim, 'sumpWheel');
    expect(sim.state.parts.wheel).toBe('held');
    lines(sim, 'sumpHeld');
    expect(goTo(sim, 'sumpSluice')).toBeUndefined();
    expect(stationJob(sim, 'sumpSluice')).toMatchObject({ label: 'Fit' });
    work(sim, 'sumpSluice');
    lines(sim, 'sumpLeans');
    expect(stationJob(sim, 'sumpSluice')).toMatchObject({ label: 'Turn', seconds: STATIONS.sumpSluice.seconds });
    work(sim, 'sumpSluice');
    lines(sim, 'sumpShut');
    expect(stationJob(sim, 'sumpSluice')).toMatchObject({ label: 'Look', idle: true });
    expect(isFinished(sim, 'sumpSluice')).toBe(true);
    goThrough(sim, 'sump');
    work(sim, 'sumpBoard');
    if (!isUp(sim, 'pumpA')) pull(sim, 'pumpA');
    expect(types(wait(sim, 180))).toContain('water');
    lines(sim, 'sumpDry');
    expect(isFinished(sim, 'sumpBoard')).toBe(true);
    // The case is a case, and nobody is told what is in it.
    expect(work(sim, 'sumpCase')).toContainEqual(expect.objectContaining({ type: 'station', station: 'sumpCase', job: 'Look' }));
    work(sim, 'sumpScreen');
    lines(sim, 'sumpAsks');
    expect(relieve(sim, 'hugh')).toContainEqual({ type: 'wrong' });
    expect(gateOpen(sim, 'sump')).toBe(false);
    expect(types(relieve(sim))).toEqual(expect.arrayContaining(['solved', 'gate']));
    expect(progress(sim, 'sump')!.by).toBe(sim.state.player.name);
    expect(puzzleLine(sim)).toBeNull();
    // Nothing is offered until the lid is up, however somebody taps.
    for (let i = 0; i < 5.5 * 30; i++) {
      expect(['sumpScreen', 'sumpCase'].map((id) => stationJob(sim, id as StationId))).toEqual([null, null]);
      sim.step({ ...idleInput(), action: i % 4 < 2 });
    }
    expect(has(sim, 'filterMask')).toBe(false);
    wait(sim, 1);
    expect(stationJob(sim, 'sumpCase')).toMatchObject({ label: 'Take' });
    work(sim, 'sumpCase');
    expect(has(sim, 'filterMask')).toBe(true);
    // The line about what was in there is read first.
    expect(stationJob(sim, 'sumpScreen')).toBeNull();
    wait(sim, 7);
    expect(stationJob(sim, 'sumpScreen')).toMatchObject({ label: 'Look', idle: true });
    expect(whereabouts(sim, 'filterMask')).toHaveLength(1);
  });

  it('can be finished with one pump and the mast up as well, once the sluice is shut', () => {
    const sim = inside();
    toShut(sim);
    sim.state.sump = { up: ['mast'], mast: null, water: { from: SUMP.full, since: sim.state.tick } };
    sim.state.thin = null;
    work(sim, 'sumpBoard');
    pull(sim, 'pumpA');
    wait(sim, 180);
    expect(isDone(sim, 'sumpDry')).toBe(true);
    expect(sim.state.thin).toBeNull();
  });

  it('tells nobody of the shaft outside before there is a reason', () => {
    const sim = atMouth({ cave: 'sump' });
    goTo(sim, 'sumpSluice');
    expect(stationJob(sim, 'sumpSluice')).toMatchObject({ label: 'Look', idle: true });
    hold(sim, 0.3);
    // It is a thing of the island like any other: nothing begins with it.
    expect(progress(sim, 'sump')).toBeUndefined();
    goThrough(sim, 'sump');
    pumpBoth(sim);
    // Any one of these is the reason.
    for (const met of [() => void work(sim, 'sumpDesk'), () => void wait(sim, 35)]) {
      const s = reload(sim);
      met.call(null);
      goTo(sim, 'sumpSluice');
      hold(sim, 0.3);
      expect(progress(sim, 'sump')!.seen).toContain('sumpSluice');
      void s;
    }
  });

  it('can only have the wheel while the bed is dry, and gets it the second time as well', () => {
    const sim = inside();
    pumpBoth(sim);
    wait(sim, 40);
    expect(stationJob(sim, 'sumpWheel')).toMatchObject({ label: 'Take' });
    // They have gone away, and the water has come back.
    wait(sim, 200);
    expect(levelAt(sim)).toBe(SUMP.full);
    expect(stationJob(sim, 'sumpWheel')).toBeNull();
    toWheel(sim);
    expect(sim.state.parts.wheel).toBe('held');
  });

  it('leans the wheel at its shaft when somebody dies with it, and the next one only has to fit it', () => {
    const sim = inside();
    toWheel(sim);
    die(sim);
    next(sim);
    expect(sim.state.parts.wheel).toBeUndefined();
    expect(partBack(sim)).toBe(PARTS.wheel.back);
    expect(stationJob(sim, 'sumpWheel')).toBeNull();
    expect(canDo(sim, 'sumpFit')).toBe(true);
    work(sim, 'sumpSluice');
    work(sim, 'sumpSluice');
    expect(isDone(sim, 'sumpShut')).toBe(true);
    expect(partBack(sim)).toBeNull();
  });

  it('keeps the wheel on the ring of a captive', () => {
    const sim = captive();
    sim.state.puzzles.sump = { steps: { sumpPump: 1, sumpWire: 1, sumpMast: 1, sumpHalf: 1, sumpWheel: 1 }, seen: [], idle: 0, day: 0, noted: 0, open: false, by: null };
    sim.state.parts.wheel = 'held';
    expect(canDo(sim, 'sumpFit')).toBe(true);
  });

  it('offers nothing to somebody whose bag is full but says so, and the mask stays there', () => {
    const sim = inside();
    toPit(sim);
    work(sim, 'sumpScreen');
    relieve(sim);
    wait(sim, 6.5);
    const p = sim.state.player;
    while (p.pack.length < 20) p.pack.push({ item: 'stoneAxe', n: 1 });
    goTo(sim, 'sumpCase');
    expect(pickTarget(sim)).toMatchObject({ obstacle: 'bagFull' });
    hold(sim, 0.3);
    expect(progress(sim, 'sump')!.noted & NOTED.case).toBe(NOTED.case);
    expect(inOpenSafe(sim, 'sump')).toBeDefined();
  });
});

describe('whoever is on shift', () => {
  const into: Shift = { x: 0, y: 0, facing: 0, speed: 0 };
  it('stands at the screen since the water came, blocks nobody, and goes when she is relieved', () => {
    const sim = inside();
    expect(shiftAt(sim, into)).toMatchObject({ ...at(25, 18), speed: 0 });
    toPit(sim);
    // Somebody can stand right where she does.
    standAt(sim, at(25, 18).x, at(25, 18).y);
    expect(sim.state.kept).toEqual([]);
    setClock(sim, 6.2);
    work(sim, 'sumpScreen');
    relieve(sim);
    expect(shiftAt(sim, into)!.facing).toBe(SHIFT.faces);
    wait(sim, SUMP.shift.turns + 0.2);
    expect(shiftAt(sim, into)).toMatchObject({ facing: null, speed: 0 });
    expect(types(wait(sim, 4))).toContain('looksAt');
    wait(sim, 4);
    const was = { ...shiftAt(sim, into)! };
    expect(was.speed).toBeGreaterThan(0);
    // She never leaps, never walks through rock, and never takes a step that nobody could take.
    for (let i = 0; i < 30 * 60; i++) {
      sim.step(idleInput());
      const now = shiftAt(sim, into);
      if (!now) break;
      expect(Math.hypot(now.x - was.x, now.y - was.y)).toBeLessThan(0.06);
      const height = (a: Area, o: { x: number; y: number }) => heightAt(a, Math.floor(o.x), Math.floor(o.y));
      expect(Math.abs(height(cave, now) - height(cave, was))).toBeLessThanOrEqual(1);
      expect(sim.paths.open(cave, Math.floor(now.x), Math.floor(now.y), 'player'), `${now.x},${now.y}`).toBe(true);
      Object.assign(was, now);
    }
    expect(Math.hypot(was.x - cave.spawn.x, was.y - cave.spawn.y)).toBeLessThan(1.2);
    expect(shiftAt(sim, into)).toBeNull();
    expect(isOffDuty(sim)).toBe(false);
    leap(sim, 480);
    expect(isOffDuty(sim)).toBe(true);
    expect(reload(sim).state).toEqual(sim.state);
  });
});

describe('what is said', () => {
  it('of a pump tells what it does to the water, and what of it lasts', () => {
    const sim = inside();
    goTo(sim, 'sumpBoard');
    expect(pumpsSay(sim, 0)).toBeNull();
    pull(sim, 'pumpA');
    expect([pumpsSay(sim, 0), deskSays(sim)]).toEqual(['runsOneOpen', 'oneOpen']);
    // Whoever had it running before hears nothing of it again.
    expect(pumpsSay(sim, 1)).toBeNull();
    wait(sim, 20);
    expect(pumpsSay(sim, 0)).toBe('oneOpen');
    pull(sim, 'wire', 'mast', 'pumpB');
    expect([pumpsSay(sim, 1), deskSays(sim), springsSay(sim, true)]).toEqual(['runsBothOpen', 'bothOpen', 'backOpen']);
    expect(springsSay(sim, false)).toBe('back');
    pull(sim, 'pumpA', 'pumpB');
    expect([pumpsSay(sim, 2), deskSays(sim)]).toEqual([null, 'noneOpen']);
    toShut(sim);
    sim.state.sump.up = ['lamps'];
    expect([deskSays(sim), springsSay(sim, true)]).toEqual(['noneShut', 'backShut']);
    sim.state.sump.up = ['lamps', 'pumpA'];
    expect([pumpsSay(sim, 0), deskSays(sim)]).toEqual(['runsOneShut', 'someShut']);
  });

  it('of the shaft does not sound as if there were something to do, until somebody knows what for', () => {
    const sim = atMouth({ cave: 'sump' });
    expect(stationSays(sim, 'sumpSluice', 'Look')).toBe('shaft');
    expect(SAID.shaft).not.toMatch(/wheel|sluice|gone/i);
    goThrough(sim, 'sump');
    toWheel(sim);
    expect(stationSays(sim, 'sumpSluice', 'Fit')).toBe('fitted');
    sim.state.parts = {};
    expect(stationSays(sim, 'sumpSluice', 'Look')).toBe('sluice');
    sim.state.parts.handle = 'held';
    expect(stationSays(sim, 'sumpSluice', 'Look')).toBe('sluiceHandle');
  });

  it('of the case stays long enough to be read, and a thumb that taps on is not told less over it', () => {
    const sim = inside();
    expect(stationSays(sim, 'sumpCase', 'Look')).toBe('case');
    toPit(sim);
    work(sim, 'sumpScreen');
    relieve(sim);
    wait(sim, SUMP.shift.lid + SUMP.shift.opens + 1);
    expect(stationSays(sim, 'sumpCase', 'Take')).toBe('caseFull');
    expect(stationSays(sim, 'sumpCase', 'Look')).toBe('caseLeft');
    expect(SAID_BEFORE.caseLeft).toBe('caseFull');
    expect(staysFor('caseFull')).toBeGreaterThan(staysFor('case'));
  });
});

/** Everything that somebody can do there, as one goes about it, and how to tell where things are. Used to go through every state that can be got to. */
describe('no way through the Sump ends anywhere', () => {
  type Act = [name: string, can: (sim: Sim) => boolean, does: (sim: Sim) => void];
  const board = (...levers: (LeverId | 'wire')[]) => (sim: Sim) => {
    work(sim, 'sumpBoard');
    pull(sim, ...levers);
  };
  const ACTS: Act[] = [
    ['lamps', () => true, board('lamps')],
    ['pumpA', () => true, board('pumpA')],
    ['pumpB', () => true, board('pumpB')],
    ['wire', (sim) => canDo(sim, 'sumpWire'), board('wire')],
    ['mast', () => true, board('mast')],
    ['waits a little', () => true, (sim) => leap(sim, 20)],
    ['waits for the water', () => true, (sim) => leap(sim, 60)],
    ['sleeps', () => true, (sim) => leap(sim, 400)],
    ['wheel', (sim) => stationJob(sim, 'sumpWheel') !== null, (sim) => void work(sim, 'sumpWheel')],
    ['sluice', (sim) => canDo(sim, 'sumpFit') || canDo(sim, 'sumpShut'), (sim) => void work(sim, 'sumpSluice')],
    ['screen', (sim) => canDo(sim, 'sumpShift'), (sim) => (work(sim, 'sumpScreen'), void relieve(sim))],
    ['dies', () => true, (sim) => (die(sim), next(sim))],
  ];
  /** What makes two games the same as far as this puzzle goes. */
  const key = (sim: Sim) => {
    const { sump, parts, puzzles } = sim.state;
    const level = levelAt(sim);
    return JSON.stringify([Object.keys(puzzles.sump?.steps ?? {}).sort(), parts.wheel ?? '', sump.up, sump.mast !== null, level <= SUMP.dry ? 0 : level <= 0 ? 1 : level < SUMP.hand - 0.01 ? 2 : 3]);
  };
  const copy = (sim: Sim): Sim => {
    const open = openSave(seal(sim.state, 1, 'a', 'b'), 'b');
    if (!('state' in open)) throw new Error(open.problem);
    return new Sim(open.state);
  };
  /** How somebody who understands it gets to the end from there. */
  const finish = (sim: Sim): boolean => {
    if (!isDone(sim, 'sumpDry')) {
      if (!isDone(sim, 'sumpShut')) {
        if (!isDone(sim, 'sumpWheel')) {
          work(sim, 'sumpBoard');
          pull(sim, 'wire');
          for (const id of ['lamps', 'heater'] as const) if (isUp(sim, id)) pull(sim, id);
          if (isUp(sim, 'mast')) pull(sim, 'mast');
          for (const id of ['pumpA', 'pumpB'] as const) if (!isUp(sim, id)) pull(sim, id);
          for (let i = 0; i < 60 && !stationJob(sim, 'sumpWheel'); i++) leap(sim, 1);
          work(sim, 'sumpWheel');
        }
        while (!isDone(sim, 'sumpShut')) work(sim, 'sumpSluice');
      }
      // Should the lever of the mast go up in the middle of it, the pumps are switched on once more. The water has not come back meanwhile.
      for (let tries = 0; tries < 2 && !isDone(sim, 'sumpDry'); tries++) {
        work(sim, 'sumpBoard');
        for (const id of ['lamps', 'heater'] as const) if (isUp(sim, id)) pull(sim, id);
        if (!isUp(sim, 'pumpA')) pull(sim, 'pumpA');
        leap(sim, 400);
      }
    }
    if (!isDone(sim, 'sumpShift')) {
      work(sim, 'sumpScreen');
      relieve(sim);
    }
    wait(sim, 7);
    work(sim, 'sumpCase');
    return has(sim, 'filterMask');
  };

  it('in any order, with deaths, nights and the timer in between', () => {
    const first = inside();
    const seen = new Map([[key(first), copy(first)]]);
    for (const [name, sim] of seen) {
      for (const [act, can, does] of ACTS) {
        if (!can(sim)) continue;
        const then = copy(sim);
        does(then);
        openRooms(then);
        const k = key(then);
        if (seen.has(k)) continue;
        expect(whereabouts(then, 'filterMask'), `${name} ${act}`).toHaveLength(1);
        seen.set(k, then);
      }
    }
    console.log(`${seen.size} states of the Sump`);
    expect(seen.size).toBeGreaterThan(150);
    for (const [name, sim] of seen) expect(finish(copy(sim)), name).toBe(true);
    for (const [name, sim] of seen) expect(finishes(sim), name).toBe(true);
  }, 600_000);

  it('also for somebody who is taken on the way, at every step', () => {
    const steps: ((sim: Sim) => void)[] = [(sim) => pumpBoth(sim), (sim) => void (wait(sim, 35), work(sim, 'sumpWheel')), (sim) => void work(sim, 'sumpSluice'), (sim) => void work(sim, 'sumpSluice'), (sim) => toPitFrom(sim), (sim) => void (work(sim, 'sumpScreen'), relieve(sim))];
    const toPitFrom = (sim: Sim) => {
      work(sim, 'sumpBoard');
      if (!isUp(sim, 'pumpA')) pull(sim, 'pumpA');
      leap(sim, 400);
    };
    for (let n = 1; n <= steps.length; n++) {
      const sim = atMouth({ cave: 'sump', peaceful: false });
      armed(sim);
      goThrough(sim, 'sump');
      sim.state.kept = [];
      for (const does of steps.slice(0, n)) {
        does(sim);
        sim.state.kept = [];
      }
      const was = { parts: { ...sim.state.parts }, steps: { ...progress(sim, 'sump')!.steps } };
      defeat(sim, 'kept');
      untilCell(sim);
      expect(sim.state.player.area).toBe('tidewell');
      expect(sim.state.parts).toEqual(was.parts);
      expect(Object.keys(progress(sim, 'sump')!.steps)).toEqual(expect.arrayContaining(Object.keys(was.steps)));
      sim.state.kept = [];
      // How one gets out of the cell is for other tests.
      goThrough(sim, 'tidewell');
      expect(finish(sim), `taken after ${n}`).toBe(true);
      expect(wrongWith(sim, true)).toBeNull();
    }
  }, 120_000);
});
