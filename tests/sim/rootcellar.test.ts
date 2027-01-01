import { describe, expect, it } from 'vitest';
import { Signs } from '../../src/audio/signs.ts';
import { KEPT, type KeptType } from '../../src/data/enemies.ts';
import { NOISE } from '../../src/data/noise.ts';
import { KEEPER, NOTED, PUZZLE_LINES, RHYTHMS, SPOON, STATIONS, SUPPER, THIN, type StationId } from '../../src/data/puzzles.ts';
import { DECOY } from '../../src/data/gear.ts';
import { PACK, PLAYER } from '../../src/data/tuning.ts';
import { cloneState } from '../../src/sim/save.ts';
import type { Sim } from '../../src/sim/sim.ts';
import { pickTarget } from '../../src/sim/systems/context.ts';
import { hurtKept } from '../../src/sim/systems/kept.ts';
import { spawnKept } from '../../src/sim/systems/keptArrive.ts';
import { hardPressed, keptNear } from '../../src/sim/systems/danger.ts';
import { isQuiet } from '../../src/sim/systems/keptLeave.ts';
import { sees } from '../../src/sim/systems/light.ts';
import { defeat } from '../../src/sim/systems/needs.ts';
import { gateOpen, isDone, leftFor, openStations, poweredAt, progress, puzzleLine, stationJob, thinness, turnsGone, wholeLamps } from '../../src/sim/systems/puzzles.ts';
import { whereabouts, withinReach } from '../../src/sim/systems/required.ts';
import { keeperOf, rhythmOf, seatsOf, strokesSeen, supperOn } from '../../src/sim/systems/supper.ts';
import { sleepProblem } from '../../src/sim/systems/sleep.ts';
import { goThrough } from '../../src/sim/systems/ways.ts';
import { idleInput, type Input, type Kept, type KeptMode, type SimEvent } from '../../src/sim/types.ts';
import { getArea } from '../../src/sim/world/world.ts';
import { untilCell } from '../helpers/captive.ts';
import { standAt } from '../helpers/build.ts';
import { atMouth, goTo, hold, ring, setClock, toBell, wait, work } from '../helpers/puzzler.ts';
import { die, next, reload } from '../helpers/ruins.ts';

const area = getArea('rootcellar');
const cave = area.cave!;
const door = cave.keeper!;
const pick = cave.gear.find((g) => g.item === 'steelPick')!;
const types = (all: readonly { type: string }[]) => all.map((e) => e.type);
const has = (sim: Sim) => sim.state.player.pack.some((s) => s.item === 'steelPick');

/** Somebody in the cave, with nobody else there but the one in the doorway unless they are wanted. */
function inside({ seed = 1, peaceful = true } = {}): Sim {
  const sim = atMouth({ seed, peaceful, cave: 'rootcellar' });
  sim.state.kept = [];
  goThrough(sim, 'rootcellar');
  sim.step(idleInput());
  return sim;
}
/** Steps for a while with the same input, and never lets hunger or wounds end it. */
function go(sim: Sim, seconds: number, input: (t: number) => Partial<Input> = () => ({})): SimEvent[] {
  const all: SimEvent[] = [];
  for (let i = 0; i < seconds * 30; i++) {
    sim.state.player.hp = Math.max(50, sim.state.player.hp);
    sim.step({ ...idleInput(), ...input(i) });
    all.push(...sim.events);
  }
  return all;
}
/** Walks up through the doorway and takes what lies there. */
function fetchPick(sim: Sim): boolean {
  if (sim.state.player.area !== 'rootcellar') goThrough(sim, 'rootcellar');
  standAt(sim, door.x, door.y + 2);
  go(sim, 1.5, () => ({ move: { x: 0, y: -1 } }));
  if (sim.state.player.y > door.y) return false;
  standAt(sim, pick.x, pick.y + 0.6);
  hold(sim, 0.3);
  wait(sim, 0.5);
  return has(sim);
}

describe('whoever stands in the doorway', () => {
  it('lets nobody through, harms nobody, and has nothing done to him', () => {
    for (const how of ['walk', 'run', 'roll', 'strike', 'shoot'] as const) {
      const sim = inside({ seed: 2 });
      const p = sim.state.player;
      if (how === 'shoot') Object.assign(p, { pack: [{ item: 'bow', n: 1 }, { item: 'arrow', n: 9 }], weapon: 'bow' });
      standAt(sim, door.x, door.y + 2.5, -Math.PI / 2);
      const { hp } = p;
      const all: SimEvent[] = [];
      let nearest = Infinity;
      for (let i = 0; i < 20 * 30; i++) {
        const aside = Math.sin(i / 17) * 0.4;
        sim.step({ ...idleInput(), move: how === 'shoot' ? { x: 0, y: 0 } : { x: aside, y: how === 'walk' ? -0.8 : -1 }, dodge: how === 'roll' && i % 40 === 0, action: (how === 'strike' || how === 'shoot') && i % 30 < 5 });
        all.push(...sim.events);
        nearest = Math.min(nearest, p.y - door.y);
        expect(p.y, how).toBeGreaterThan(door.y + 0.5);
      }
      const k = keeperOf(sim)!;
      expect([k.x, k.y, k.mode, k.hp], how).toEqual([door.x, door.y, 'bars', KEPT.steward.hp]);
      expect(p.hp, how).toBeGreaterThan(hp - 1);
      expect(types(all), how).not.toContain('playerHurt');
      expect(types(all), how).not.toContain('keptHit');
      if (how === 'shoot') {
        // An arrow is there again behind him.
        expect(types(all)).toContain('through');
        expect(sim.state.drops.some((d) => d.item === 'arrow' && d.y < door.y)).toBe(true);
        continue;
      }
      // Whoever walks into him is put back a step, each time.
      expect(all.filter((e) => e.type === 'handed').length, how).toBeGreaterThan(5);
      expect(nearest, how).toBeGreaterThan(0.6);
      if (how === 'strike') expect(types(all)).toContain('through');
    }
  });

  it('puts them back by a step that can be seen, and only that', () => {
    const sim = inside();
    standAt(sim, door.x, door.y + 1.1);
    const from = sim.state.player.y;
    const all = go(sim, KEEPER.takes + 0.2);
    expect(types(all)).toContain('handed');
    expect(sim.state.player.y - from).toBeGreaterThan(KEEPER.back * 0.7);
    expect(sim.state.player.y - from).toBeLessThan(KEEPER.back * 1.3);
    expect(types(go(sim, 3))).not.toContain('handed');
  });

  it('is the last thing that the button is for, and only for a press of its own', () => {
    const sim = inside();
    standAt(sim, door.x, door.y + 1.25, -Math.PI / 2);
    sim.step(idleInput());
    expect(pickTarget(sim)).toMatchObject({ verb: 'attack', foe: { type: 'steward' } });
    sim.state.drops.push({ id: sim.id(), area: 'rootcellar', x: door.x, y: door.y + 2.2, item: 'stone', n: 1, delay: 0 });
    expect(pickTarget(sim)?.verb).toBe('pickup');
    // A thumb that stays down takes the stone, and does not go on to him.
    expect(types(hold(sim, 1.5))).not.toContain('swing');
  });

  it('goes after nothing that rattles, and is no reason for any of the Kept to come or to stay away', () => {
    const sim = inside({ peaceful: false });
    sim.state.kept = sim.state.kept.filter((k) => k.type === 'steward');
    const at = { x: door.x + 1, y: door.y + 3 };
    sim.state.decoys.push({ id: sim.id(), area: 'rootcellar', ...at, from: at, air: 0, left: DECOY.rattles, blows: DECOY.blows, told: false });
    go(sim, 15);
    expect(keeperOf(sim)).toMatchObject({ x: door.x, y: door.y, mode: 'bars' });
  });

  it('is there in a game without the Kept, once, and again after the cave has been left and the game closed', () => {
    let sim = inside();
    for (let i = 0; i < 3; i++) {
      expect(sim.state.kept.filter((k) => k.type === 'steward')).toHaveLength(1);
      goThrough(sim, 'rootcellar');
      wait(sim, 1);
      sim = reload(sim);
      goThrough(sim, 'rootcellar');
      wait(sim, 0.1);
      expect(keeperOf(sim)).toMatchObject({ x: door.x, y: door.y, mode: 'bars' });
    }
  });

  it('shuts the only way: nobody gets to what is behind him, also none of the Kept', () => {
    const sim = inside();
    const outside = { x: door.x, y: door.y + 2 };
    expect(sim.paths.find(area, outside, pick, { near: 1, limit: 9999, who: 'player' })).toBeNull();
    expect(sim.paths.mayReach(area, outside, pick, { near: 1 })).toBe(false);
    toBell(sim);
    ring(sim);
    expect(sim.paths.find(area, outside, pick, { near: 1, limit: 9999, who: 'player' })).not.toBeNull();
    expect(sim.paths.mayReach(area, outside, pick, { near: 1 })).toBe(true);
  });
});

describe('what he taps', () => {
  it('can always be told from the others, and is another one in other games', () => {
    expect(new Set(RHYTHMS.map(String)).size).toBe(10);
    for (const r of RHYTHMS) expect(r.includes(true) && r.includes(false), String(r)).toBe(true);
    const seen = new Set(Array.from({ length: 200 }, (_, seed) => String(rhythmOf(inGame(seed)))));
    expect(seen.size).toBe(RHYTHMS.length);
  });
  const inGame = (seed: number) => ({ state: { seed } }) as Sim;

  it('comes every five seconds, as it is, and is noted only by somebody who sees it', () => {
    for (const seed of [1, 2, 3, 4]) {
      const sim = inside({ seed });
      // By the way in nobody sees him.
      expect(strokesSeen(sim)).toEqual([null, null, null, null]);
      standAt(sim, door.x, door.y + 3);
      go(sim, 1 / 30);
      // From the start of a turn on.
      while (sim.state.tick % (SPOON.every * 30)) sim.step(idleInput());
      const all = go(sim, SPOON.every * 3);
      const taps = all.filter((e) => e.type === 'tap');
      expect(taps.map((e) => e.long)).toEqual([...rhythmOf(sim), ...rhythmOf(sim), ...rhythmOf(sim)]);
      expect(strokesSeen(sim)).toEqual([...rhythmOf(sim)]);
      expect(progress(sim, 'rootcellar')!.noted & NOTED.keeper).toBeTruthy();
      expect(puzzleLine(sim)).toBe(PUZZLE_LINES.rootDoor[0]);
    }
  });

  it('tells nothing to somebody who stands near enough but has him out of sight', () => {
    const sim = inside();
    // In the dark of the next room, round a corner of the rock.
    const spots = [...Array(area.w * area.h).keys()].filter((t) => !area.solid[t]).map((t) => ({ x: (t % area.w) + 0.5, y: Math.floor(t / area.w) + 0.5 }));
    const near = spots.filter((s) => Math.hypot(s.x - door.x, s.y - door.y) < SPOON.noted - 0.5);
    const k = keeperOf(sim)!;
    const spot = near.find((s) => {
      standAt(sim, s.x, s.y);
      sim.step(idleInput());
      return Math.hypot(sim.state.player.x - s.x, sim.state.player.y - s.y) < 0.1 && !sees(sim, k);
    })!;
    expect(spot, 'a place from which he is hidden').toBeDefined();
    delete sim.state.puzzles.rootcellar;
    const all = go(sim, SPOON.every * 2);
    expect(types(all)).toContain('tap');
    expect(strokesSeen(sim)).toEqual([null, null, null, null]);
  });

  it('stops while somebody is after the player close by, and goes on afterwards', () => {
    const sim = inside({ peaceful: false });
    standAt(sim, door.x, door.y + 3);
    sim.state.kept = sim.state.kept.filter((k) => k.type === 'steward');
    const foe = spawnKept(sim, 'watcher', door.x + 3, door.y + 3.5);
    Object.assign(foe, { mode: 'circle', until: 999 });
    const hunted = go(sim, 1 / 30);
    expect(types(hunted)).not.toContain('tap');
    for (let i = 0; i < 6 * 30; i++) {
      Object.assign(foe, { mode: 'recover', until: 999, x: door.x + 3, y: door.y + 3.5, t: 0 });
      sim.step(idleInput());
      expect(types(sim.events)).not.toContain('tap');
    }
    sim.state.kept = sim.state.kept.filter((k) => k !== foe);
    expect(types(go(sim, 6))).toContain('tap');
  });
});

describe('the puzzle of the Rootcellar', () => {
  it('goes back through all its layers, one thing after another', () => {
    const sim = inside();
    expect(progress(sim, 'rootcellar')).toBeUndefined();
    expect(puzzleLine(sim)).toBeNull();
    const line = (id: keyof typeof PUZZLE_LINES) => expect(puzzleLine(sim), id).toBe(PUZZLE_LINES[id][0]);
    expect(fetchPick(sim)).toBe(false);
    line('rootDoor');
    expect(work(sim, 'rootTable')).toContainEqual(expect.objectContaining({ type: 'station', station: 'rootTable', job: 'Look' }));
    line('rootDead');
    // It had power, until now.
    expect(work(sim, 'rootBox')).toContainEqual(expect.objectContaining({ type: 'lever', holds: false, burns: true }));
    line('rootLid');
    expect(poweredAt(sim, 'rootcellar')).toBeUndefined();
    expect(work(sim, 'rootBox')).toContainEqual(expect.objectContaining({ type: 'station', station: 'rootBox', job: 'Look' }));
    expect(stationJob(sim, 'rootBox')).toMatchObject({ idle: true });
    expect(work(sim, 'towerWinch')).toContainEqual(expect.objectContaining({ type: 'station', station: 'towerWinch', job: 'Look' }));
    line('rootTower');
    expect(work(sim, 'rootHook')).toContainEqual(expect.objectContaining({ type: 'part', part: 'handle', to: 'held' }));
    line('rootPin');
    goTo(sim, 'towerWinch');
    // Not before it is all the way down.
    expect(types(hold(sim, STATIONS.towerWinch.seconds - 1))).not.toContain('solved');
    work(sim, 'towerWinch');
    expect(sim.state.parts).toEqual({ handle: 'held', breaker: 'held' });
    line('rootSpare');
    expect(work(sim, 'rootBox')).toContainEqual(expect.objectContaining({ type: 'part', part: 'breaker', to: 'fitted' }));
    line('rootNew');
    expect(work(sim, 'rootBox')).toContainEqual(expect.objectContaining({ type: 'lever', holds: true }));
    line('rootRings');
    expect(sim.state.thin!.until - sim.state.thin!.from).toBe(THIN.rootLever * 30);
    expect(thinness(sim)).not.toBeNull();
    wait(sim, 8);
    expect(turnsGone(sim, 'rootcellar')).toBe(cave.round.length);
    expect(stationJob(sim, 'rootBox')).toBeNull();
    expect(openStations(sim).map((s) => s.id)).not.toContain('rootSeat');
    work(sim, 'rootTable');
    const all = ring(sim);
    expect(all).toContainEqual(expect.objectContaining({ type: 'gate', puzzle: 'rootcellar' }));
    expect(all).toContainEqual(expect.objectContaining({ type: 'bell', right: true }));
    // Whoever it calls comes by themselves, and the right answer is no noise that somebody has to pay for.
    expect(sim.state.noises.filter((n) => n.kind === 'bell')).toEqual([]);
    expect(puzzleLine(sim)).toBeNull();
    wait(sim, 30);
    expect(fetchPick(sim)).toBe(true);
  });

  it('can be had only while there is a way to every part of it that nobody has yet', () => {
    const sim = inside();
    const at = () => withinReach(sim)(whereabouts(sim, 'steelPick')[0]!);
    /** The same with one of its stations where nobody gets to. */
    const without = (id: StationId): boolean => {
      const s = getArea(STATIONS[id].outside ? 'island' : 'rootcellar').stations.find((o) => o.id === id)!;
      const { x, y } = s;
      Object.assign(s, { x: 0.5, y: 0.5 });
      try {
        return at();
      } finally {
        Object.assign(s, { x, y });
      }
    };
    expect(leftFor(sim, 'rootBell').sort()).toEqual(['rootBell', 'rootBurnt', 'rootFit', 'rootHandle', 'rootLever', 'rootWind']);
    expect([at(), without('rootHook'), without('towerWinch'), without('rootDesk')]).toEqual([true, false, false, true]);
    work(sim, 'rootHook');
    expect([without('rootHook'), without('towerWinch')]).toEqual([true, false]);
    work(sim, 'towerWinch');
    expect([without('rootHook'), without('towerWinch'), without('rootBox')]).toEqual([true, true, false]);
    // Whoever dies with them leaves them to be fetched again.
    sim.state.parts = {};
    expect([without('rootHook'), without('towerWinch')]).toEqual([false, false]);
    sim.state.parts = { breaker: 'held' };
    for (let i = 0; i < 2; i++) work(sim, 'rootBox');
    sim.state.parts = { breaker: 'fitted' };
    expect([without('rootHook'), without('towerWinch')]).toEqual([true, true]);
  });

  it('burns the old breaker all the same for somebody who has found the new one before', () => {
    const sim = inside();
    work(sim, 'rootHook');
    work(sim, 'towerWinch');
    expect(sim.state.parts.breaker).toBe('held');
    expect(work(sim, 'rootBox')).toContainEqual(expect.objectContaining({ type: 'lever', burns: true }));
    expect(sim.state.parts.breaker).toBe('held');
    expect(stationJob(sim, 'rootBox')).toMatchObject({ label: 'Fit' });
    work(sim, 'rootBox');
    expect(stationJob(sim, 'rootBox')).toMatchObject({ label: 'Throw' });
    work(sim, 'rootBox');
    expect(isDone(sim, 'rootLever')).toBe(true);
  });

  it('has lamps that all burn, and asks nobody about them', () => {
    expect(wholeLamps(5, 'rootcellar').every(Boolean)).toBe(true);
    const sim = inside();
    toBell(sim);
    const { noted } = progress(sim, 'rootcellar')!;
    wait(sim, 10);
    for (const l of cave.round) {
      standAt(sim, l.x, l.y + (l.dx || l.dy ? 0 : 1.2));
      wait(sim, 0.1);
    }
    expect(progress(sim, 'rootcellar')!.noted & ~(NOTED.strokes | NOTED.keeper | NOTED.lid)).toBe(0);
    expect(progress(sim, 'rootcellar')!.noted & NOTED.lid).toBe(noted & NOTED.lid);
  });

  it('costs whoever rings something else no more than a noise', () => {
    const sim = inside({ peaceful: false });
    toBell(sim);
    sim.state.kept = sim.state.kept.filter((k) => k.type === 'steward');
    go(sim, 8);
    sim.state.thin = null;
    const before = cloneState(sim.state);
    const wrong = RHYTHMS.filter((r) => String(r) !== String(rhythmOf(sim)));
    for (const r of wrong) {
      const all = ring(sim, r);
      expect(all.filter((e) => e.type !== 'tap')).toEqual([expect.objectContaining({ type: 'bell', right: false })]);
      expect(sim.state.noises.filter((n) => n.kind === 'bell')).toEqual([expect.objectContaining({ radius: NOISE.bell })]);
    }
    const now = cloneState(sim.state);
    expect(now.puzzles).toEqual({ ...before.puzzles, rootcellar: { ...before.puzzles.rootcellar!, idle: now.puzzles.rootcellar!.idle } });
    expect([now.supper, now.player.hp, now.player.pack, now.attention.value]).toEqual([before.supper, before.player.hp, before.player.pack, before.attention.value]);
    // What makes no sense is not even heard.
    for (const odd of [[], [true], [true, true, true, true, true]]) expect(types(ring(sim, odd))).not.toContain('bell');
    // Nor anything from somebody who stands elsewhere, or before there is power.
    standAt(sim, door.x, door.y + 3);
    expect(types(ring(sim))).not.toContain('bell');
    const dead = inside();
    goTo(dead, 'rootTable');
    expect(types(ring(dead))).not.toContain('bell');
  });

  it('brings the blind to the bell with a wrong ring, and nobody who sees', () => {
    const sim = inside({ peaceful: false });
    toBell(sim);
    sim.state.thin = null;
    const bell = area.stations.find((s) => s.id === 'rootTable')!;
    sim.state.kept = sim.state.kept.filter((k) => k.type === 'steward');
    const blind = spawnKept(sim, 'hollow', bell.x - 9, bell.y + 2);
    blind.post = { x: blind.x, y: blind.y };
    ring(sim, [...rhythmOf(sim)].map((o) => !o));
    // The player has stepped aside without a sound.
    standAt(sim, bell.x + 6, bell.y + 3);
    go(sim, 4);
    expect(Math.hypot(blind.x - bell.x, blind.y - bell.y)).toBeLessThan(5);
  });
});

describe('the supper', () => {
  /** The player at the bell, which has its power, and these in the cave with them. */
  function table(who: (sim: Sim) => void, seed = 1): Sim {
    const sim = inside({ seed, peaceful: false });
    sim.state.kept = [];
    toBell(sim);
    sim.state.thin = null;
    sim.state.kept = sim.state.kept.filter((k) => k.type === 'steward');
    who(sim);
    return sim;
  }
  const MODES: Record<Exclude<KeptType, 'warden' | 'steward'>, KeptMode[]> = {
    watcher: ['watch', 'guard', 'retreat', 'circle', 'charge', 'strike', 'recover', 'evade', 'stagger', 'flee', 'down', 'fetch', 'lured'],
    caller: ['watch', 'retreat', 'circle', 'lead', 'call', 'recover', 'stagger', 'flee', 'down', 'fetch', 'lured'],
    breaker: ['watch', 'guard', 'circle', 'charge', 'strike', 'sweep', 'recover', 'flee', 'down', 'wreck'],
    hollow: ['listen', 'hunt', 'strike', 'recover', 'stagger', 'flee', 'down', 'lured'],
  };
  const fine = (sim: Sim) => Object.assign(sim.state.player, { hp: 100 });

  it('calls every one of them, whatever they were at, and nobody harms anybody', { timeout: 60_000 }, () => {
    for (const [type, modes] of Object.entries(MODES) as [keyof typeof MODES, KeptMode[]][]) {
      for (const [i, mode] of modes.entries()) {
        const sim = table((s) => {
          const p = s.state.player;
          // Right behind them, with an arm up, and hurt.
          const k = spawnKept(s, type, p.x - 1.4, p.y + 0.4 * (i % 3));
          Object.assign(k, { mode, until: 0.5, t: 0.3, hp: KEPT[type].hp * (i % 2 ? 1 : 0.15), facing: 0, ...(i % 2 && { post: { x: 40.5, y: 32.5 } }) });
          const far = spawnKept(s, type, 24.5, 26.5);
          Object.assign(far, { mode: type === 'hollow' ? 'listen' : 'guard', post: { x: 24.5, y: 26.5 } });
        }, i + 1);
        const [near, far] = sim.state.kept.filter((k) => k.type === type) as [Kept, Kept];
        fine(sim);
        ring(sim);
        const all: SimEvent[] = [];
        let sat = 0;
        for (let t = 0; t < SUPPER.lasts * 30 - 2; t++) {
          sim.step(idleInput());
          all.push(...sim.events);
          if (near.mode === 'sits' && far.mode === 'sits' && !sat) sat = t / 30;
        }
        const name = `${type} ${mode}`;
        expect(types(all), name).not.toContain('playerHurt');
        expect(types(all).filter((e) => e === 'keptStrike'), name).toEqual([]);
        expect(far.mode, name).toBe('sits');
        expect(near.mode, name).toBe(mode === 'down' ? 'down' : 'sits');
        if (mode !== 'down') expect(sat, name).toBeLessThan(30);
        // He is the last of them.
        expect(all.filter((e) => e.type === 'seat').at(-1), name).toMatchObject({ id: keeperOf(sim)!.id, up: false });
      }
    }
  });

  it('has him come last, also if all the others sit far from it and he is next to it', () => {
    const sim = table((s) => cave.posts.forEach((at) => (spawnKept(s, at.type, at.x, at.y).post = { x: at.x, y: at.y })));
    fine(sim);
    ring(sim);
    const went = new Map<number, number>();
    const sat: number[] = [];
    for (let t = 0; t < 45 * 30; t++) {
      for (const e of go(sim, 1 / 30)) if (e.type === 'seat' && !e.up) sat.push(e.id);
      for (const k of sim.state.kept) if (k.mode === 'comes' && Math.hypot(k.vx, k.vy) > 0.1 && !went.has(k.id)) went.set(k.id, t / 30);
    }
    const his = keeperOf(sim)!.id;
    expect(sat).toHaveLength(cave.posts.length + 1);
    expect(sat.at(-1)).toBe(his);
    // He lets them all go first.
    expect(Math.max(...[...went].filter(([id]) => id !== his).map(([, t]) => t))).toBeLessThan(went.get(his)!);
  });

  it('is no danger to anybody, by day or by night: for building, for the marks at the edge, for sleep, and for those who give up', () => {
    const sim = table((s) => {
      for (const at of cave.posts) spawnKept(s, at.type, at.x, at.y).post = { x: at.x, y: at.y };
      // And some who have come in from outside.
      for (const [i, type] of (['watcher', 'caller'] as const).entries()) spawnKept(s, type, 40.5 + i, 32.5);
    });
    sim.state.visits = { ...sim.state.visits!, gaveUp: null };
    // Early in the night, so that it is still night when they get up.
    setClock(sim, 2.74);
    fine(sim);
    ring(sim);
    const signs = new Signs();
    const all: SimEvent[] = [];
    // To the end of it, and until they are all on their way.
    for (let t = 0; t < SUPPER.lasts * 30; t++) {
      all.push(...go(sim, 1 / 30));
      if (t < 30) continue;
      const p = sim.state.player;
      const name = `after ${(t / 30).toFixed(1)} s`;
      expect(sim.state.kept.every((k) => k.area !== p.area || ['comes', 'sits', 'goes'].includes(k.mode) || k === keeperOf(sim)), name).toBe(true);
      expect(hardPressed(sim), name).toBe(false);
      expect(keptNear(sim, [p, ...sim.state.kept]), name).toBe(false);
      expect(sleepProblem(sim), name).toBeNull();
      expect(signs.step(sim, () => undefined), name).toBeNull();
    }
    expect(types(all).filter((e) => ['keptLeave', 'keptSpot', 'keptStrike', 'playerHurt'].includes(e))).toEqual([]);
    // Nobody has given up, so the night is as it was.
    expect([isQuiet(sim), sim.state.visits!.gaveUp]).toEqual([false, null]);
    // Afterwards they are who they were: those of the cave at their posts, the others gone, and none of them has had enough of anything.
    standAt(sim, area.spawn.x + 0.5, area.spawn.y + 1);
    const after = go(sim, 40);
    expect(types(after)).not.toContain('keptLeave');
    expect([isQuiet(sim), sim.state.visits!.gaveUp]).toEqual([false, null]);
    expect(sim.state.kept.filter((k) => !k.post && k.area === 'rootcellar' && k.type !== 'steward')).toEqual([]);
  });

  it('gives each a place of its own, and keeps one free', () => {
    const { sides, head, free } = seatsOf(area);
    const all = [...sides, head, free];
    all.forEach((a, i) => all.slice(i + 1).forEach((b) => expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeGreaterThan(0.9)));
    // As many as may ever be about, and then some.
    expect(sides.length).toBeGreaterThan(Math.max(PACK.most, cave.posts.length));
    const sim = table((s) => cave.posts.forEach((at) => (spawnKept(s, at.type, at.x, at.y).post = { x: at.x, y: at.y })));
    fine(sim);
    ring(sim);
    go(sim, 35);
    const sitting = sim.state.kept.filter((k) => k.mode === 'sits');
    expect(sitting).toHaveLength(cave.posts.length + 1);
    sitting.forEach((a, i) => sitting.slice(i + 1).forEach((b) => expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeGreaterThan(0.9)));
    for (const k of sitting) expect(Math.hypot(k.x - free.x, k.y - free.y)).toBeGreaterThan(0.9);
    // They go back to where they came from, and are who they were.
    const home = new Map<number, number>();
    for (let t = 0; t < (SUPPER.lasts + 5) * 30; t++) {
      const was = new Map(sim.state.kept.map((k) => [k.id, k.mode]));
      go(sim, 1 / 30);
      for (const k of sim.state.kept) if (was.get(k.id) === 'goes' && k.mode !== 'goes') home.set(k.id, Math.hypot(k.x - k.post!.x, k.y - k.post!.y));
    }
    expect(home.size).toBe(cave.posts.length);
    for (const d of home.values()) expect(d).toBeLessThan(1.5);
    // He stays.
    expect(keeperOf(sim)).toMatchObject({ x: head.x, y: head.y, mode: 'sits' });
  });

  it('shuts nobody in between the table and the rock', () => {
    const { sides } = seatsOf(area);
    const sim = table((s) => {
      for (let i = 0; i < sides.length; i++) spawnKept(s, 'watcher', 46.5 + (i % 6), 37.5 + (i % 2));
    });
    fine(sim);
    ring(sim);
    // Two steps behind the table, with somebody on either side of them by then.
    const { y } = sides.find((s) => s.y < cave.table[0]!.y)!;
    standAt(sim, cave.table[2]!.x + 0.5, y - 0.2);
    go(sim, 40);
    const p = sim.state.player;
    expect(sim.state.kept.filter((k) => k.mode === 'sits' && k.y < cave.table[0]!.y).length).toBeGreaterThan(3);
    const all: SimEvent[] = [];
    for (let t = 0; t < 6 * 30 && p.x > cave.table[0]!.x - 1; t++) all.push(...go(sim, 1 / 30, () => ({ move: { x: -1, y: 0 } })));
    expect(p.x).toBeLessThan(cave.table[0]!.x - 0.9);
    expect(types(all)).not.toContain('playerHurt');
    expect(supperOn(sim)).toBe(true);
  });

  it('has a chair for the player, and somebody who passes the salt', () => {
    const sim = table(() => undefined);
    ring(sim);
    go(sim, 30);
    expect(openStations(sim).map((s) => s.id)).toContain('rootSeat');
    goTo(sim, 'rootSeat');
    const before = structuredClone(sim.state.player);
    hold(sim, 0.7);
    const all = go(sim, 5);
    expect(all.filter((e) => e.type === 'salt')).toHaveLength(1);
    const p = sim.state.player;
    const { free } = seatsOf(area);
    expect(Math.hypot(p.x - free.x, p.y - free.y)).toBeLessThan(0.15);
    expect([p.hp, p.pack]).toEqual([before.hp, before.pack]);
    expect(p.act).toMatchObject({ kind: 'station', station: 'rootSeat' });
    // They get up by walking on.
    go(sim, 0.5, () => ({ move: { x: 0, y: 1 } }));
    expect(p.act).toBeNull();
    // Or when it is over.
    work(sim, 'rootSeat');
    go(sim, SUPPER.lasts);
    expect(p.act).toBeNull();
    expect(supperOn(sim)).toBe(false);
  });

  it('is over for all but him when one of them is struck', () => {
    const sim = table((s) => {
      for (const at of cave.posts) spawnKept(s, at.type, at.x, at.y).post = { x: at.x, y: at.y };
    });
    fine(sim);
    ring(sim);
    go(sim, 30);
    const [one] = sim.state.kept.filter((k) => k.type === 'watcher');
    standAt(sim, one!.x, one!.y + 1.1, -Math.PI / 2);
    // The button is for it after all else, and a blow is one.
    expect(pickTarget(sim)?.verb).toBe('attack');
    hurtKept(sim, one!, 5, 0, -1);
    expect(supperOn(sim)).toBe(false);
    expect(sim.state.kept.filter((k) => k.type !== 'steward').some((k) => ['sits', 'comes'].includes(k.mode))).toBe(false);
    expect(keeperOf(sim)!.mode).toBe('sits');
    fine(sim);
    // Who sees them is after them now.
    const all = go(sim, 8);
    expect(types(all)).toContain('keptSpot');
    expect(keeperOf(sim)!.mode).toBe('sits');
  });

  it('can be had once a day from then on, by one press', () => {
    const sim = table(() => undefined);
    ring(sim);
    go(sim, 5);
    expect(openStations(sim).map((s) => s.id)).not.toContain('rootTable');
    go(sim, SUPPER.lasts);
    goTo(sim, 'rootTable');
    expect(stationJob(sim, 'rootTable')).toMatchObject({ label: 'Look', idle: true });
    expect(types(hold(sim, 0.3))).not.toContain('bell');
    setClock(sim, 4.42);
    expect(stationJob(sim, 'rootTable')).toMatchObject({ label: 'Ring' });
    const k = spawnKept(sim, 'hollow', 40.5, 32.5);
    k.post = { x: 40.5, y: 32.5 };
    expect(work(sim, 'rootTable')).toContainEqual(expect.objectContaining({ type: 'bell', right: true }));
    go(sim, 20);
    expect(k.mode).toBe('sits');
  });

  it('ends when the cave is left, and everybody is back where they belong', () => {
    const sim = table((s) => (spawnKept(s, 'hollow', 24.5, 26.5).post = { x: 24.5, y: 26.5 }));
    ring(sim);
    go(sim, 2);
    goThrough(sim, 'rootcellar');
    go(sim, 1);
    goThrough(sim, 'rootcellar');
    go(sim, 1);
    expect(supperOn(sim)).toBe(false);
    expect(keeperOf(sim)).toMatchObject({ mode: 'sits', x: seatsOf(area).head.x });
    const other = sim.state.kept.find((k) => k.type === 'hollow')!;
    expect(other.mode).toBe('listen');
    expect(Math.hypot(other.x - 24.5, other.y - 26.5)).toBeLessThan(1.5);
    expect(fetchPick(sim)).toBe(true);
  });

  it('goes on in a game that was closed in the middle of it', () => {
    const sim = table((s) => (spawnKept(s, 'hollow', 24.5, 26.5).post = { x: 24.5, y: 26.5 }));
    ring(sim);
    go(sim, 9);
    const copy = reload(sim);
    go(sim, 90);
    go(copy, 90);
    expect(copy.state).toEqual(sim.state);
  });
});

/** Every order in which somebody may come to these things, each of them once for what there is to do and once more where it takes two. */
function* ordersOf(ids: readonly StationId[], n = ids.length): Generator<StationId[]> {
  if (!n) return void (yield []);
  for (const id of ids) for (const rest of ordersOf(ids.filter((o) => o !== id), n - 1)) yield [id, ...rest];
}

describe('whoever dies or is caught on the way', () => {
  const places = ['rootTable', 'rootBox', 'rootHook', 'towerWinch'] as const;
  const orders = [...ordersOf(places)];

  it.each(['dies', 'is caught'] as const)('leaves it so that it can be finished, in any order and after any step: %s', { timeout: 120_000 }, (how) => {
    expect(orders).toHaveLength(24);
    for (const [i, order] of orders.entries()) {
      const sim = atMouth({ cave: 'rootcellar', seed: i + 1 });
      const falls = () => {
        const had = cloneState(sim.state);
        if (how === 'dies') {
          die(sim);
          next(sim);
          expect(sim.state.parts.handle).toBeUndefined();
          // What was in the box stays there.
          expect(sim.state.parts.breaker).toBe(had.parts.breaker === 'fitted' ? 'fitted' : undefined);
        } else {
          defeat(sim, 'kept');
          untilCell(sim);
          expect(sim.state.parts).toEqual(had.parts);
          goThrough(sim, 'tidewell');
          Object.assign(sim.state.player, { captured: false, held: false });
        }
        expect(sim.state.puzzles.rootcellar?.steps).toEqual(had.puzzles.rootcellar?.steps);
        // Beyond the growth before the cave, for which they have to find the machete first.
        expect(withinReach(sim)(whereabouts(sim, 'steelPick')[0]!)).toBe(true);
      };
      for (const id of order) {
        if (stationJob(sim, id)) work(sim, id);
        falls();
      }
      // Whoever comes after them does what is left, and falls again after each of these.
      for (let n = 0; n < 12 && !isDone(sim, 'rootLever'); n++) {
        if (how === 'dies' && !sim.state.parts.breaker && !isDone(sim, 'rootFit')) {
          // Both have to be fetched by the same pair of hands, and brought there.
          work(sim, 'rootHook');
          work(sim, 'towerWinch');
        } else if (!sim.state.parts.handle && !isDone(sim, 'rootFit')) work(sim, 'rootHook');
        else if (!sim.state.parts.breaker) work(sim, 'towerWinch');
        if (sim.state.parts.breaker || isDone(sim, 'rootFit')) work(sim, 'rootBox');
        if (stationJob(sim, 'rootBox')?.label === 'Fit') work(sim, 'rootBox');
        falls();
      }
      expect(isDone(sim, 'rootLever'), String(order)).toBe(true);
      goTo(sim, 'rootTable');
      ring(sim);
      falls();
      expect(gateOpen(sim, 'rootcellar')).toBe(true);
      expect(fetchPick(sim), String(order)).toBe(true);
    }
  });
});

it('the hand is where a body is stopped as well, so that nobody stands inside of him', () => {
  expect(KEEPER.hand).toBeGreaterThan(KEPT.steward.radius + PLAYER.radius);
});
