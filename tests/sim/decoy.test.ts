import { describe, expect, it } from 'vitest';
import { KEPT, type KeptType } from '../../src/data/enemies.ts';
import { DECOY } from '../../src/data/gear.ts';
import { NOISE } from '../../src/data/noise.ts';
import { TIME } from '../../src/data/light.ts';
import { Rng } from '../../src/sim/rng.ts';
import { newGame } from '../../src/sim/newGame.ts';
import { blockedTile, obstacleDepth } from '../../src/sim/move.ts';
import { count } from '../../src/sim/pack.ts';
import { cloneState, hashState, openSave, seal } from '../../src/sim/save.ts';
import { Sim } from '../../src/sim/sim.ts';
import { fade } from '../../src/sim/systems/attention.ts';
import { throwDecoy } from '../../src/sim/systems/decoy.ts';
import { spawnKept } from '../../src/sim/systems/kept.ts';
import { bind } from '../../src/sim/systems/keptGroup.ts';
import { sees } from '../../src/sim/systems/light.ts';
import { quickItem } from '../../src/sim/systems/player.ts';
import { sleep } from '../../src/sim/systems/sleep.ts';
import type { Input, Kept, KeptMode, SimEvent } from '../../src/sim/types.ts';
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
  sim.state.decoys.push({ id: sim.id(), area: sim.state.player.area, x, y, from: { x, y }, air: 0, left: DECOY.rattles, blows: DECOY.blows, told: false });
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
    expect(sim.events).toContainEqual({ type: 'keptLured', id: k.id, x: k.x, y: k.y });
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

  it('a guard that has seen what it is stays at its post, and still goes after any other noise', () => {
    const sim = field(Math.PI / 2);
    const post = { x: FIELD.x + 10, y: FIELD.y };
    const k = near(sim, 'watcher', 10, 0, { mode: 'guard', post, wise: true });
    lay(sim, FIELD.x + 6, FIELD.y + 5);
    const events = log(sim, 4);
    expect(gap(k, post)).toBeLessThan(0.1);
    expect(of(events, 'keptHear')).toBe(0);
    expect(of(events, 'unmoved')).toBe(1);
    const at = { x: post.x - 1, y: post.y - 5 };
    let nearest = Infinity;
    for (let i = 0; i < 90; i++) {
      sim.state.noises.push({ kind: 'chop', ...at, radius: 12, of: 1 });
      run(sim, 1 / 30);
      nearest = Math.min(nearest, gap(k, at));
    }
    expect(nearest).toBeLessThan(3);
  });

  it('do not go to one in the light of a fire that they fear, but by day they do', () => {
    for (const [tick, goes] of [[(TIME.nightStarts + 40) * 30, false], [100 * 30, true]] as const) {
      const sim = field(Math.PI / 2);
      sim.state.tick = tick;
      const fire = raise(sim, 'campfire', FIELD.x + 8, FIELD.y + 6);
      fire.burns = sim.state.tick + 1e6;
      const k = near(sim, 'watcher', 10, 0, { until: 999 });
      lay(sim, FIELD.x + 8, FIELD.y + 4.5);
      const events = log(sim, 2);
      expect(sim.lamps.length).toBeGreaterThan(0);
      expect([of(events, 'keptLured'), k.wise ?? false]).toEqual([goes ? 1 : 0, goes]);
      // It is afraid, which is not the same as seeing through it.
      expect([of(events, 'fooled'), of(events, 'unmoved')]).toEqual([goes ? 1 : 0, 0]);
    }
  });

  it.each(['scout', 'probe'] as const)('who came to %s go on with that afterwards, unless the time for it is over', (what) => {
    for (const over of [false, true]) {
      const sim = field(Math.PI / 2);
      const k = near(sim, 'watcher', 11, 0);
      bind(sim, [k], false);
      sim.state.groups[k.group]!.errand = { do: what, x: FIELD.x, y: FIELD.y, r: 5, until: sim.state.tick + 1e5, left: 2 };
      k.mode = what;
      lay(sim, FIELD.x + 9, FIELD.y + 3);
      expect(until(sim, 1, () => k.mode === 'lured')).toBeGreaterThanOrEqual(0);
      if (over) sim.state.groups[k.group]!.errand!.until = sim.state.tick;
      until(sim, 14, () => k.mode !== 'lured');
      expect(k.mode).toBe(over ? 'watch' : what);
    }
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

  it('are said to go and look, once for each tin, and never not to be fooled', () => {
    for (const mode of ['listen', 'hunt'] as const) {
      const sim = field();
      near(sim, 'hollow', 7, 0, { mode, until: 999 });
      for (let i = 0; i < 2; i++) {
        throwDecoy(sim);
        const events = log(sim, 15);
        expect(of(events, 'decoyHit')).toBe(DECOY.blows);
        expect([of(events, 'fooled'), of(events, 'unmoved')], mode).toEqual([1, 0]);
      }
      expect(sim.state.player.hp).toBe(100);
    }
  });

  it('are not said to be unmoved either where one of them has to wait for others', () => {
    const sim = field();
    const k = near(sim, 'hollow', 9, 0, { until: 999, heard: null });
    // Enough of them are at it already, somewhere out of sight, that this one stays where it is.
    for (let i = 0; i < 4; i++) near(sim, 'watcher', 60, 0, { wise: true });
    lay(sim, FIELD.x + 5, FIELD.y);
    const said: string[] = [];
    for (let i = 0; i < 60; i++) {
      for (const o of sim.state.kept) if (o !== k) Object.assign(o, { mode: 'charge', t: 0, until: 999, x: 2.5, y: 2.5 });
      run(sim, 1 / 30);
      said.push(...sim.events.map((e) => e.type).filter((t) => t === 'fooled' || t === 'unmoved'));
      expect(k.mode).toBe('listen');
    }
    expect(said).toEqual([]);
  });
});

describe('what is said about it', () => {
  const said = (events: SimEvent[]) => events.map((e) => e.type).filter((t) => t === 'fooled' || t === 'unmoved');

  it('is that they go and look if one falls for it, whoever else does not', () => {
    const sim = field();
    near(sim, 'watcher', 9, 0.5, { until: 999, wise: true });
    near(sim, 'watcher', 9, -0.5, { until: 999 });
    throwDecoy(sim);
    expect(said(log(sim, 8))).toEqual(['fooled']);
  });

  it('is nothing about those whom the player cannot see, until they come into sight', () => {
    const sim = field();
    sim.state.tick = (TIME.nightStarts + 40) * 30;
    const k = near(sim, 'watcher', 12, 0, { until: 999 });
    lay(sim, FIELD.x + 7, FIELD.y);
    const events = log(sim, 3);
    expect(k.mode).toBe('lured');
    expect(of(events, 'keptLured')).toBe(1);
    expect(said(events)).toEqual([]);
    sim.state.player.pack.push({ item: 'lantern', n: 1 });
    expect(said(log(sim, 3))).toEqual(['fooled']);
  });

  it('is nothing about one that does not care while another is on its way unseen', () => {
    const sim = field();
    sim.state.tick = (TIME.nightStarts + 40) * 30;
    sim.state.player.pack.push({ item: 'lantern', n: 1 });
    near(sim, 'watcher', 7, 0, { until: 999, wise: true });
    near(sim, 'watcher', 14, 0, { until: 999 });
    lay(sim, FIELD.x + 10, FIELD.y + 3);
    expect(said(log(sim, 1.5))).toEqual([]);
  });

  it('is remembered in a saved game', () => {
    const sim = field();
    near(sim, 'watcher', 9, -0.4);
    throwDecoy(sim);
    expect(said(log(sim, 2))).toEqual(['fooled']);
    const opened = openSave(JSON.parse(JSON.stringify(seal(cloneState(sim.state), 1, 'a', 'b'))), 'b');
    if (!('state' in opened)) throw new Error(opened.problem);
    expect(said(log(new Sim(opened.state), 2))).toEqual([]);
  });
});

/** One that can no longer be drawn away by a tin: it knows what that is, or whom it has come for. */
const settled = (sim: Sim, k: Kept) => !KEPT[k.type].blind && (!!k.wise || !!sim.state.groups[k.group]?.raid);
/** On its way to that tin, or at it. */
const after = (k: Kept, d: { x: number; y: number }) => (KEPT[k.type].blind ? k.mode === 'hunt' || k.mode === 'strike' : k.mode === 'lured') && k.heard?.x === d.x && k.heard.y === d.y;

/**
 * Plays for as long as the only tin rattles, and compares every word with what is seen to happen: before it, in that moment and until the end. Gives back what was said, and when.
 */
function judge(sim: Sim, input: (sim: Sim) => Partial<Input> = () => ({}), name = ''): { said: string[]; at: number } {
  const said: string[] = [];
  let at = -1;
  /** Those of whom it was said that they are not fooled, so none of them may go any more. */
  let vouched: Kept[] = [];
  /** For how many ticks on end somebody in sight was on their way, and for how many nobody in reach was left who could go while somebody who hears it does not care. */
  let [going, cold] = [0, 0];
  let [d] = sim.state.decoys;
  for (let i = 0; i < (DECOY.rattles + 1) * 30 && !sim.state.player.defeated; i++) {
    run(sim, 1 / 30, input(sim));
    d ??= sim.state.decoys[0];
    const word = said.length;
    for (const e of sim.events) if (e.type === 'fooled' || e.type === 'unmoved') said.push(e.type);
    if (!d || !sim.state.decoys.length) continue;
    const tin = d;
    const all = sim.state.kept.filter((k) => k.mode !== 'down');
    const seen = all.filter((k) => sees(sim, k));
    const near = (k: Kept) => d!.air <= 0 && gap(k, tin) < NOISE.rattle;
    // The words go by where they stood before their own step in this tick. At the edge of sight that makes a difference.
    const wasSeen = (k: Kept) => sees(sim, { x: k.prevX, y: k.prevY });
    const goes = seen.some((k) => after(k, tin) && wasSeen(k));
    const open = all.filter((k) => !settled(sim, k) || k.mode === 'lured');
    if (said.length > word) {
      at = i / 30;
      if (said.at(-1) === 'fooled') strict(goes || going > 0, `${name}: nobody in sight goes, at ${at}`);
      else {
        strict(!all.some((k) => after(k, tin)), `${name}: somebody is on their way, at ${at}`);
        strict(!open.some((k) => sees(sim, k) && wasSeen(k)), `${name}: one in sight can still fall for it, at ${at}`);
        strict(seen.some((k) => settled(sim, k)), `${name}: it is about nobody, at ${at}`);
        vouched = seen;
      }
    }
    for (const k of vouched) strict(!after(k, tin), `${name}: one that is not fooled goes there after all, at ${i / 30}`);
    going = goes ? going + 1 : 0;
    cold = d.left < DECOY.rattles - DECOY.verdict && !open.some((k) => near(k) || sees(sim, k)) && seen.some((k) => near(k) && k.mode !== 'flee' && wasSeen(k) && !after({ ...k, mode: 'lured' }, tin)) ? cold + 1 : 0;
    strict(said.length > 0 || (going < 3 && cold < 3), `${name}: nothing is said, at ${i / 30}`);
  }
  strict(said.length < 2, `${name}: ${said.join()}`);
  return { said, at };
}
function strict(holds: boolean, why: string): void {
  if (!holds) throw new Error(why);
}

describe('the words are true the first time, and stay true', () => {
  it.each([
    ['a calm Breaker 2 m away', 'breaker', 2, {}],
    ['a calm Breaker 3 m away', 'breaker', 3, {}],
    ['a calm Caller 2 m away', 'caller', 2, {}],
    ['a calm Watcher 3 m away', 'watcher', 3, {}],
    ['a Caller that circles', 'caller', 6, { mode: 'circle' }],
    ['a Caller that charges', 'caller', 5, { mode: 'charge' }],
    ['a Watcher that charges', 'watcher', 5, { mode: 'charge', until: 1.5 }],
    ['a Breaker that circles', 'breaker', 5, { mode: 'circle' }],
  ] as [string, KeptType, number, Partial<Kept>][])('%s is never said not to be fooled, whoever goes later', (_name, type, d, how) => {
    // The player stands there, or runs away from it, which is what gives it the chance to go and look.
    for (const move of [{ x: 0, y: 0 }, { x: -1, y: 0 }]) {
      const sim = field(Math.PI / 2);
      sim.state.player.hp = 1e4;
      near(sim, type, d, 0, { until: 999, ...how });
      throwDecoy(sim);
      expect(judge(sim, () => ({ move })).said).not.toContain('unmoved');
    }
  });

  it('a guard that notices the player as the tin lands has not seen through it', () => {
    const sim = field(Math.PI / 2);
    const k = near(sim, 'watcher', 8, 0, { mode: 'guard', post: { x: FIELD.x + 8, y: FIELD.y } });
    throwDecoy(sim);
    let spotted = false;
    const { said } = judge(sim, () => ((spotted ||= sim.events.some((e) => e.type === 'keptSpot')), {}));
    expect(spotted).toBe(true);
    expect([k.wise, said]).toEqual([undefined, []]);
  });

  it('waits for a calm one that stands too near, and is said as soon as that one is gone', () => {
    const sim = field(Math.PI / 2);
    near(sim, 'watcher', 9, -0.5, { until: 999, wise: true });
    const k = near(sim, 'caller', 3, 0, { mode: 'stagger', until: 999 });
    throwDecoy(sim);
    const events = log(sim, 4);
    expect([of(events, 'fooled'), of(events, 'unmoved')]).toEqual([0, 0]);
    sim.state.kept.splice(sim.state.kept.indexOf(k), 1);
    expect(of(log(sim, 1), 'unmoved')).toBe(1);
  });

  it('of one that sees through it a word comes a second after the tin is down, of raiders too, whatever they are doing', () => {
    for (const mode of ['watch', 'circle', 'charge'] as const) {
      for (const raid of [false, true]) {
        const sim = field(Math.PI / 2);
        const k = near(sim, 'watcher', 8, 0, { mode, until: 999, ...(!raid && { wise: true }) });
        bind(sim, [k], raid);
        throwDecoy(sim);
        const { said, at } = judge(sim);
        expect(said, mode).toEqual(['unmoved']);
        expect(at).toBeGreaterThan(DECOY.verdict);
        expect(at).toBeLessThan(DECOY.verdict + DECOY.flight + 0.2);
      }
    }
  });

  it('one that went there unseen, and turned on the player, has not seen through that tin', () => {
    const sim = field(Math.PI / 2);
    sim.state.tick = (TIME.nightStarts + 40) * 30;
    const k = near(sim, 'watcher', 12, 0, { until: 999 });
    lay(sim, FIELD.x + 7, FIELD.y);
    const said: SimEvent[] = log(sim, 2);
    expect(k.mode).toBe('lured');
    // Something in the dark makes it join a fight.
    Object.assign(k, { mode: 'circle', t: 0, until: 999 });
    sim.state.player.pack.push({ item: 'lantern', n: 1 });
    Object.assign(k, { x: FIELD.x + 6 });
    said.push(...log(sim, 3));
    expect([of(said, 'fooled'), of(said, 'unmoved')]).toEqual([0, 0]);
  });

  it('nothing is said about one that runs away, whether it knows what a tin is or not', () => {
    for (const more of [{}, { wise: true as const }]) {
      const sim = field(Math.PI / 2);
      const k = near(sim, 'watcher', 4, 0, { mode: 'flee', ...more });
      // On its way, so that it hears it for long enough.
      lay(sim, FIELD.x + 11, FIELD.y + 3);
      const events = log(sim, DECOY.verdict + 0.1);
      expect([k.mode, sees(sim, k)]).toEqual(['flee', true]);
      expect([of(events, 'fooled'), of(events, 'unmoved')]).toEqual([0, 0]);
      expect(judge(sim).said).toEqual([]);
    }
  });

  it('while it is on its way to one tin it is not said to see through the next, but afterwards it is', () => {
    const sim = field(Math.PI / 2);
    near(sim, 'watcher', 9, 0, { until: 999 });
    throwDecoy(sim);
    run(sim, 1.5);
    lay(sim, FIELD.x + 5, FIELD.y - 4);
    const [first, second] = sim.state.decoys;
    const said: [string, number][] = [];
    until(sim, 25, () => {
      for (const e of sim.events) if (e.type === 'unmoved' || e.type === 'fooled') said.push([e.type, sim.state.decoys.length]);
      return !sim.state.decoys.length;
    });
    // By then the first is trodden on.
    expect(said).toEqual([['unmoved', 1]]);
    expect([first!.told, second!.told]).toEqual([true, true]);
  });

  it('comes once, when somebody who does not care walks up to several tins', () => {
    const sim = field();
    for (let i = 0; i < 4; i++) lay(sim, FIELD.x + 4 + i, FIELD.y + 3);
    run(sim, 3);
    bind(sim, [near(sim, 'watcher', 9, 0, { until: 999 })], true);
    expect(of(log(sim, 5), 'unmoved')).toBe(1);
  });

  /** All that they can be busy with. The Warden is not in the game yet, and the one in the doorway hears nothing but his own spoon (`rootcellar.test.ts`). */
  const BUSY: Record<Exclude<KeptType, 'warden' | 'steward'>, KeptMode[]> = {
    watcher: ['watch', 'guard', 'scout', 'probe', 'retreat', 'circle', 'charge', 'strike', 'recover', 'evade', 'stagger', 'flee', 'down', 'fetch'],
    caller: ['watch', 'scout', 'probe', 'retreat', 'circle', 'charge', 'lead', 'call', 'recover', 'stagger', 'flee', 'down', 'fetch'],
    breaker: ['watch', 'guard', 'scout', 'probe', 'retreat', 'circle', 'charge', 'strike', 'sweep', 'recover', 'flee', 'down', 'wreck'],
    hollow: ['listen', 'hunt', 'strike', 'recover', 'stagger', 'flee', 'down'],
  };
  const TYPES = Object.keys(BUSY) as (keyof typeof BUSY)[];

  /** One of them in the field, in the middle of something. */
  function busy(sim: Sim, r: Rng, type: KeptType, mode: KeptMode, d: number, ang: number): Kept {
    const k = near(sim, type, d, ang, { mode, until: r.pick([0.4, 2, 60]) });
    if (mode === 'guard') k.post = { x: k.x, y: k.y };
    if (mode === 'down' || r.chance(0.15)) k.hp = KEPT[type].hp * 0.2;
    if (type !== 'hollow' && r.chance(0.3)) k.wise = true;
    return k;
  }

  it('whoever is there, whatever they are doing and wherever they stand: one word at the most for each tin, and never an untrue one', () => {
    const r = Rng.seeded(122);
    const tally: Record<string, number> = {};
    const moves = [{ x: 0, y: 0 }, { x: 0, y: 0 }, { x: -1, y: 0 }, { x: 0.3, y: 0.3 }, { x: 0.6, y: -0.8 }];
    const play = (first: [keyof typeof BUSY, KeptMode, number], others: number) => {
      const sim = field(r.range(-3, 3));
      const night = r.chance(0.35);
      if (night) sim.state.tick = (TIME.nightStarts + 40) * 30;
      if (r.chance(0.5)) sim.state.player.pack.push({ item: 'lantern', n: 1 });
      sim.state.player.hp = 1e4;
      const all = [busy(sim, r, first[0], first[1], first[2], r.range(-3, 3))];
      for (let i = 0; i < others; i++) {
        const type = r.pick(TYPES);
        all.push(busy(sim, r, type, r.pick(BUSY[type]), r.range(2, 18), r.range(-3, 3)));
      }
      const raid = r.chance(0.2);
      if (raid || r.chance(0.5)) {
        bind(sim, all, raid);
        const { mode } = all[0]!;
        if (mode === 'scout' || mode === 'probe') sim.state.groups[all[0]!.group]!.errand = { do: mode, x: FIELD.x, y: FIELD.y, r: 5, until: sim.state.tick + 300, left: 2 };
      }
      const move = r.pick(moves);
      const fights = r.chance(0.25);
      const name = JSON.stringify([night, raid, fights, move, all.map((k) => [k.type, k.mode, +gap(k, FIELD).toFixed(1), k.wise])]);
      if (r.chance(0.5)) throwDecoy(sim);
      else lay(sim, FIELD.x + r.range(-9, 9), FIELD.y + r.range(-9, 9));
      const word = judge(sim, () => ({ move, action: fights }), name).said[0] ?? 'nothing';
      for (const about of [word, `${first[0]} ${word}`]) tally[about] = (tally[about] ?? 0) + 1;
    };
    // Each kind in each mode, near and far, alone and in company.
    for (const type of TYPES) for (const mode of BUSY[type]) for (const d of [2, 3.5, 6, 9, 13]) for (const others of [0, 2]) play([type, mode, d], others);
    console.log(JSON.stringify(tally));
    // It has something to say in all of these ways, or the test would show nothing.
    for (const word of ['fooled', 'unmoved', 'nothing']) expect(tally[word], word).toBeGreaterThan(40);
    for (const type of TYPES) expect(tally[`${type} fooled`], type).toBeGreaterThan(10);
    // Of a Hollow it is never said, so there is only the company that it is in.
    for (const type of TYPES) if (type !== 'hollow') expect(tally[`${type} unmoved`], type).toBeGreaterThan(10);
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
