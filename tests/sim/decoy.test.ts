import { describe, expect, it } from 'vitest';
import { KEPT, type KeptType } from '../../src/data/enemies.ts';
import { DECOY } from '../../src/data/gear.ts';
import { NOISE } from '../../src/data/noise.ts';
import { TIME } from '../../src/data/light.ts';
import { newGame } from '../../src/sim/newGame.ts';
import { blockedTile, obstacleDepth } from '../../src/sim/move.ts';
import { count } from '../../src/sim/pack.ts';
import { cloneState, hashState, openSave, seal } from '../../src/sim/save.ts';
import { Sim } from '../../src/sim/sim.ts';
import { fade } from '../../src/sim/systems/attention.ts';
import { throwDecoy } from '../../src/sim/systems/decoy.ts';
import { spawnKept } from '../../src/sim/systems/kept.ts';
import { bind } from '../../src/sim/systems/keptGroup.ts';
import { quickItem } from '../../src/sim/systems/player.ts';
import { sleep } from '../../src/sim/systems/sleep.ts';
import type { Kept, SimEvent } from '../../src/sim/types.ts';
import { bare, FIELD, raise, standAt } from '../helpers/build.ts';
import { captive } from '../helpers/captive.ts';
import { run, until } from '../helpers/inputs.ts';

const gap = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.hypot(a.x - b.x, a.y - b.y);

/** An open field at noon, the player in the middle of it with a bag of tins on the quick button, looking along `facing`. */
function field(facing = 0, n = 3): Sim {
  const sim = bare(newGame({ seed: 1, peaceful: true }));
  sim.state.animals.length = 0;
  standAt(sim, FIELD.x, FIELD.y, facing);
  Object.assign(sim.state.player, { pack: [{ item: 'decoy', n }], quick: 'decoy' });
  return sim;
}

/** One of them, that far off. */
const near = (sim: Sim, type: KeptType, d: number, ang: number, more: Partial<Kept> = {}): Kept =>
  Object.assign(spawnKept(sim, type, FIELD.x + Math.cos(ang) * d, FIELD.y + Math.sin(ang) * d), { until: 60, facing: ang + Math.PI }, more);

/** Lays one there that has begun to rattle. */
function lay(sim: Sim, x: number, y: number): void {
  sim.state.decoys.push({ id: sim.id(), area: sim.state.player.area, x, y, from: { x, y }, air: 0, left: DECOY.rattles, blows: DECOY.blows });
}

/** Plays on and keeps what happened. */
function log(sim: Sim, seconds: number, input: Parameters<typeof run>[2] = {}): SimEvent[] {
  const out: SimEvent[] = [];
  for (let i = 0; i < seconds * 30; i++) {
    run(sim, 1 / 30, input);
    out.push(...sim.events);
  }
  return out;
}
const of = (events: SimEvent[], type: SimEvent['type']) => events.filter((e) => e.type === type).length;

describe('a decoy leaves the hand', () => {
  it('on a press of the quick button, once it was chosen for that, and never by itself', () => {
    const sim = field();
    const p = sim.state.player;
    p.quick = null;
    Object.assign(p.needs, { hunger: 5, thirst: 5 });
    expect(quickItem(p)).toBeNull();
    run(sim, 1 / 30, { commands: [{ type: 'setQuick', item: 'decoy' }] });
    expect(quickItem(p)).toBe('decoy');
    run(sim, 1 / 30, { quick: true });
    run(sim, 1);
    expect([sim.state.decoys.length, count(p.pack, 'decoy')]).toEqual([1, 2]);
    // From the bag as well.
    run(sim, 1 / 30, { commands: [{ type: 'use', item: 'decoy' }] });
    run(sim, 1);
    expect([sim.state.decoys.length, count(p.pack, 'decoy')]).toEqual([2, 1]);
  });

  it('flies the way that somebody who stands is facing, and falls at the feet of somebody on the move, who is not slowed by it', () => {
    for (const facing of [0, 2, -1.4]) {
      const sim = field(facing);
      run(sim, 1 / 30, { quick: true });
      expect(until(sim, 1, () => sim.state.decoys.length > 0)).toBeGreaterThanOrEqual(0);
      const [d] = sim.state.decoys;
      expect(d!.x).toBeCloseTo(FIELD.x + Math.cos(facing) * DECOY.throws, 1);
      expect(d!.y).toBeCloseTo(FIELD.y + Math.sin(facing) * DECOY.throws, 1);
      // It says nothing before it is down.
      expect(d!.air).toBeGreaterThan(0.4);
      expect(sim.state.noises.filter((n) => n.kind === 'rattle')).toEqual([]);
      run(sim, 0.7);
      expect(sim.state.noises).toContainEqual({ kind: 'rattle', x: d!.x, y: d!.y, radius: NOISE.rattle, of: 0 });
    }
    const walked = (quick: boolean) => {
      const sim = field();
      standAt(sim, FIELD.x - 4, FIELD.y);
      run(sim, 0.5, { move: { x: 1, y: 0 } });
      run(sim, 1 / 30, { move: { x: 1, y: 0 }, quick });
      const at: number[] = [];
      run(sim, 1, () => {
        if (sim.state.decoys[0]) at.push(gap(sim.state.decoys[0], sim.state.decoys[0].from));
        return { move: { x: 1, y: 0 } };
      });
      return { x: sim.state.player.x, dropped: sim.state.decoys.length, thrown: Math.max(0, ...at) };
    };
    expect(walked(true)).toEqual({ ...walked(false), dropped: 1 });
  });

  it('comes down in front of whatever stands in its way, never in a trunk, in a wall or in deep water', () => {
    const sim = field();
    raise(sim, 'wall', FIELD.x + 3, FIELD.y - 1, 1);
    raise(sim, 'wall', FIELD.x + 3, FIELD.y, 1);
    throwDecoy(sim);
    expect(sim.state.decoys[0]!.x).toBeGreaterThan(FIELD.x + 1.5);
    expect(sim.state.decoys[0]!.x).toBeLessThan(FIELD.x + 3);
    // From anywhere on the wild map, whichever way.
    const wild = newGame({ seed: 4, peaceful: true });
    let n = 0;
    for (let y = 3; y < wild.area.h - 3; y += 5) {
      for (let x = 3; x < wild.area.w - 3; x += 5) {
        if (!wild.paths.open(wild.area, x, y) || obstacleDepth(wild, wild.area, x + 0.5, y + 0.5, 0.3) > 0) continue;
        standAt(wild, x + 0.5, y + 0.5, (x * 7 + y) % 6);
        wild.state.decoys.length = 0;
        throwDecoy(wild);
        const [d] = wild.state.decoys;
        const [tx, ty] = [Math.floor(d!.x), Math.floor(d!.y)];
        expect([blockedTile(wild, wild.area, tx, ty, 'kept'), obstacleDepth(wild, wild.area, d!.x, d!.y, 0.1, 'kept') > 0], `${x}, ${y}`).toEqual([false, false]);
        expect(gap(d!, d!.from)).toBeLessThanOrEqual(DECOY.throws + 0.01);
        n++;
      }
    }
    expect(n).toBeGreaterThan(20);
  });

  it('rattles for its time, is heard once for every beat, and leaves a piece of scrap, not a tin', () => {
    const sim = field(0, 1);
    standAt(sim, FIELD.x, FIELD.y, 0);
    throwDecoy(sim);
    const events = log(sim, DECOY.rattles + 2);
    expect(of(events, 'rattle')).toBeGreaterThanOrEqual(DECOY.rattles / DECOY.beat);
    expect(of(events, 'rattle')).toBeLessThanOrEqual(DECOY.rattles / DECOY.beat + 1);
    expect(sim.state.decoys).toEqual([]);
    expect(sim.state.drops.map((d) => [d.item, d.n])).toEqual([['scrap', 1]]);
    expect(sim.state.noises.filter((n) => n.kind === 'rattle')).toEqual([]);
  });
});

describe('those who can see', () => {
  it('stop watching the player, go there, look at it, tread on it, and take up where they were', () => {
    const sim = field(Math.PI / 2);
    const k = near(sim, 'watcher', 9, -0.4);
    throwDecoy(sim);
    const [d] = sim.state.decoys;
    const before = gap(k, d!);
    expect(until(sim, 2, () => k.mode === 'lured')).toBeGreaterThan(0);
    expect(sim.events).toContainEqual({ type: 'keptLured', id: k.id, x: k.x, y: k.y, first: true });
    // It turns its back on the player in the end, and nothing is lured to the player.
    expect(until(sim, 12, () => gap(k, d!) < DECOY.near + 0.1)).toBeGreaterThan(1);
    expect(before).toBeGreaterThan(5);
    const t = until(sim, 5, () => sim.events.some((e) => e.type === 'decoyHit' && e.broken));
    expect(t).toBeGreaterThan(DECOY.looks - 0.5);
    expect(sim.state.decoys).toEqual([]);
    expect(until(sim, 4, () => k.mode === 'watch')).toBeGreaterThan(0);
    expect(k.hp).toBe(KEPT.watcher.hp);
  });

  it('do not fall for it twice: they have seen what it is, which is said once', () => {
    const sim = field(Math.PI / 2);
    const k = near(sim, 'watcher', 9, -0.4, { until: 999 });
    throwDecoy(sim);
    const events = log(sim, 14);
    expect(of(events, 'keptLured')).toBe(1);
    expect(of(events, 'unmoved')).toBe(0);
    expect([sim.state.decoys.length, k.mode]).toEqual([0, 'watch']);
    // It has seen what that is.
    throwDecoy(sim);
    const later = log(sim, 6);
    expect(of(later, 'keptLured')).toBe(0);
    expect(of(later, 'unmoved')).toBe(1);
    expect(k.mode).toBe('watch');
  });

  it.each([
    ['one that watches', {}, true],
    ['one that goes round the base', { mode: 'scout' }, true],
    ['one in a fight that sees the player', { mode: 'circle', until: 60 }, false],
    ['one that is raising its arm', { mode: 'strike' }, false],
    ['one that runs away', { mode: 'flee' }, false],
  ] as [string, Partial<Kept>, boolean][])('%s', (_name, how, goes) => {
    const sim = field(Math.PI / 2);
    const k = near(sim, 'watcher', 7, 0, how);
    lay(sim, FIELD.x + 7, FIELD.y + 5);
    run(sim, 0.2);
    expect(k.mode === 'lured').toBe(goes);
  });

  it('one that has lost sight of the player in a fight goes to look, which is what lets somebody get away', () => {
    const sim = field(Math.PI / 2);
    for (const y of [-3, -2, -1, 0, 1, 2]) raise(sim, 'stoneWall', FIELD.x + 3, FIELD.y + y, 1);
    const k = near(sim, 'watcher', 6, 0, { mode: 'circle', until: 60 });
    lay(sim, FIELD.x + 8, FIELD.y + 4);
    run(sim, 0.2);
    expect(k.mode).toBe('lured');
  });

  it('raiders know whom they have come for, and one that has the player right before it does not turn away', () => {
    const raid = field();
    const k = near(raid, 'watcher', 9, 0);
    bind(raid, [k], true);
    lay(raid, FIELD.x + 6, FIELD.y + 4);
    const close = field();
    const c = near(close, 'watcher', DECOY.sees - 0.5, 0);
    lay(close, FIELD.x + 6, FIELD.y + 3);
    const far = field();
    const f = near(far, 'watcher', 9, 0);
    lay(far, FIELD.x + 9 - NOISE.rattle - 1, FIELD.y);
    for (const [sim, who] of [[raid, k], [close, c], [far, f]] as const) {
      const events = log(sim, 0.5);
      expect(of(events, 'keptLured')).toBe(0);
      expect(who.wise).toBeUndefined();
    }
  });

  it('one on its way notices a player who comes too near', () => {
    const sim = field(Math.PI / 2);
    const k = near(sim, 'watcher', 9, 0);
    lay(sim, FIELD.x + 3, FIELD.y);
    expect(until(sim, 8, () => k.mode === 'lured')).toBeGreaterThanOrEqual(0);
    let spotted = false;
    until(sim, 8, () => (spotted ||= sim.events.some((e) => e.type === 'keptSpot')));
    expect(spotted).toBe(true);
    expect(k.mode).toBe('circle');
  });

  it('one that finds no way there gives up', () => {
    const sim = field(Math.PI / 2);
    const k = near(sim, 'watcher', 10, 0);
    const at = { x: FIELD.x + 4, y: FIELD.y + 6 };
    for (const [x, y, rot] of [[-1, -1, 0], [0, -1, 0], [1, -1, 0], [-1, 1, 0], [0, 1, 0], [1, 1, 0], [-1, 0, 1], [1, 0, 1]] as const) raise(sim, 'stoneWall', at.x + x, at.y + y, rot);
    lay(sim, at.x + 0.5, at.y + 0.5);
    expect(until(sim, 1, () => k.mode === 'lured')).toBeGreaterThanOrEqual(0);
    expect(until(sim, DECOY.patience + 3, () => k.mode === 'watch')).toBeGreaterThan(1);
  });
});

describe('the blind', () => {
  it('hunt a decoy as they would hunt a player, beat it to pieces, and leave the player alone meanwhile', () => {
    const sim = field(Math.PI / 2);
    standAt(sim, FIELD.x - 6, FIELD.y);
    const k = near(sim, 'hollow', 6, 0, { until: 999 });
    lay(sim, FIELD.x + 2, FIELD.y + 3);
    const { hp } = sim.state.player;
    let hits = 0;
    const t = until(sim, DECOY.rattles, () => {
      hits += of(sim.events, 'decoyHit');
      return !sim.state.decoys.length;
    });
    expect(t).toBeGreaterThan(3);
    expect(t).toBeLessThan(DECOY.rattles - 1);
    expect(hits).toBe(DECOY.blows);
    expect(sim.state.player.hp).toBe(hp);
    expect(k.wise).toBeUndefined();
  });
});

describe('attention', () => {
  it('falls by 6 a minute more while one rattles, however many there are, but not from inside a cave', () => {
    const lost = (n: number) => {
      const sim = field();
      sim.state.attention.value = 25;
      for (let i = 0; i < n; i++) lay(sim, FIELD.x + 3 + i, FIELD.y);
      fade(sim, 60);
      return 25 - sim.state.attention.value;
    };
    expect(lost(1) - lost(0)).toBeCloseTo(6, 5);
    expect(lost(3)).toBeCloseTo(lost(1), 5);
    const cave = captive();
    const inside = (n: number) => {
      cave.state.attention.value = 25;
      cave.state.decoys.length = 0;
      if (n) lay(cave, cave.state.player.x, cave.state.player.y);
      fade(cave, 60);
      return cave.state.attention.value;
    };
    expect(cave.area.cave).toBeTruthy();
    expect(inside(1)).toBe(inside(0));
  });

  it('is not raised by the rattling, nor does that tell where the player is', () => {
    const sim = field();
    sim.state.attention.value = 20;
    lay(sim, FIELD.x + 5, FIELD.y);
    run(sim, 5);
    expect(sim.state.attention.value).toBeLessThan(20);
    expect(sim.state.attention.loud).toBeNull();
  });
});

describe('time', () => {
  it('a game that is saved while one flies, rattles and draws somebody goes on the same', () => {
    const sim = field(Math.PI / 2);
    near(sim, 'watcher', 9, -0.4);
    throwDecoy(sim);
    for (const wait of [0.2, 1, 4]) {
      run(sim, wait);
      const opened = openSave(JSON.parse(JSON.stringify(seal(cloneState(sim.state), 1, 'a', 'b'))), 'b');
      if (!('state' in opened)) throw new Error(opened.problem);
      const twin = new Sim(opened.state);
      const from = cloneState(sim.state);
      run(twin, 8);
      const here = new Sim(from);
      run(here, 8);
      expect(hashState(twin.state)).toBe(hashState(here.state));
    }
  });

  it('a night runs it down, whoever sleeps through it', () => {
    const sim = field();
    sim.state.tick = (TIME.duskStarts + 60) * 30;
    const s = raise(sim, 'shelter', FIELD.x + 1, FIELD.y + 1);
    lay(sim, FIELD.x + 5, FIELD.y);
    sleep(sim, s);
    expect(sim.state.decoys).toEqual([]);
    expect(sim.state.drops.filter((d) => d.item === 'scrap')).toHaveLength(1);
  });

  it('and so does being carried off', () => {
    const sim = captive();
    expect(sim.state.decoys).toEqual([]);
  });
});
