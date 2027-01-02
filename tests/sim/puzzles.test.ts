import { describe, expect, it } from 'vitest';
import { CAVES } from '../../src/data/caves.ts';
import { GATES, HINT_AFTER, PART_IDS, PARTS, PUZZLE_LINES, ROUND, STATION, STATION_IDS, STATIONS, STEP_IDS, STEPS, THIN, type PartId, type StepId } from '../../src/data/puzzles.ts';
import { LIGHTS } from '../../src/data/light.ts';
import type { CaveId } from '../../src/data/places.ts';
import { PLACE, PLAYER } from '../../src/data/tuning.ts';
import { packSize } from '../../src/sim/pack.ts';
import { cloneState } from '../../src/sim/save.ts';
import type { Sim } from '../../src/sim/sim.ts';
import { shownRooms } from '../../src/sim/systems/caves.ts';
import { leftLying, pickTarget } from '../../src/sim/systems/context.ts';
import { hurtPlayer } from '../../src/sim/systems/player.ts';
import { caveLamps, inSight } from '../../src/sim/systems/light.ts';
import { spawnKept } from '../../src/sim/systems/keptArrive.ts';
import { defeat } from '../../src/sim/systems/needs.ts';
import { whereabouts, withinReach } from '../../src/sim/systems/required.ts';
import { canDo, canDoIn, doIn, gateOpen, isDone, isDoneIn, isFinished, loseIn, openStations, partBack, progress, puzzleLine, rightCount, roundSeen, turnsGone, wholeLamps, type Progress, type Steps, inOpenSafe } from '../../src/sim/systems/puzzles.ts';
import { goThrough } from '../../src/sim/systems/ways.ts';
import { idleInput, type SimEvent } from '../../src/sim/types.ts';
import { G, solidGround } from '../../src/sim/world/area.ts';
import { getArea, mouthOf } from '../../src/sim/world/world.ts';
import { armed, breakOut, captive, untilCell } from '../helpers/captive.ts';
import { standAt } from '../helpers/build.ts';
import { atMouth, clean, DAY, goTo, hold, MIDNIGHT, NOON, setClock, solve, tell, wait, work, takeOut } from '../helpers/puzzler.ts';
import { die, next, reload } from '../helpers/ruins.ts';

const cave = getArea('tidewell');
const own = cave.cave!;
const machete = own.gear.find((g) => g.item === 'machete')!;
const PANELS = ['tidePanel1', 'tidePanel2', 'tidePanel3'] as const;
const types = (all: { type: string }[]) => all.map((e) => e.type);
const has = (sim: Sim, item: string) => sim.state.player.pack.some((s) => s.item === item);
/** Reaches for the machete, wherever the player is: with the button from every side. */
function reach(sim: Sim): boolean {
  if (sim.state.player.area !== 'tidewell') goThrough(sim, 'tidewell');
  for (const [dx, dy] of [[0, 1], [-1, 1], [1, 1], [0.5, 1.1]] as const) {
    if (solidGround(cave, Math.floor(machete.x + dx), Math.floor(machete.y + dy))) continue;
    standAt(sim, machete.x + dx, machete.y + dy);
    hold(sim, 0.3);
    wait(sim, 0.5);
  }
  return has(sim, 'machete');
}

describe('the steps of a puzzle', () => {
  it('are data that hangs together', () => {
    for (const id of STEP_IDS) {
      const { puzzle, needs, by } = STEPS[id];
      for (const n of needs) expect(STEPS[n].puzzle, id).toBe(puzzle);
      // Each is done by itself or at a station, or it is a question that is asked at one. Where several are done at the same one, the last of them stands there.
      if (STEPS[id].at) expect(STATIONS[STEPS[id].at!].puzzle, id).toBe(puzzle);
      else if (!by && !['tideAsk', 'rootBurnt', 'rootFit', 'sumpFit'].includes(id)) expect(STATION_IDS.filter((s) => STATIONS[s].step === id), id).toHaveLength(1);
    }
    for (const [puzzle, gate] of Object.entries(GATES)) {
      expect(STEPS[gate.step].puzzle).toBe(puzzle);
      const { gear, sits = {} } = CAVES[puzzle as CaveId];
      expect([...Object.values(gear), ...Object.values(sits).map((s) => s.holds)]).toContain(gate.gear);
    }
  });

  /** Goes through every order of these steps, and at every point lets somebody die once or not. */
  function walkAll<S extends string>(table: Steps<S>, last: S): { orders: number; deaths: number } {
    const all = Object.keys(table) as S[];
    const seen = new Set<string>();
    let [orders, deaths] = [0, 0];
    const canEnd = (at: Progress<S>) => {
      const next = structuredClone(at);
      for (let more = true; more; ) {
        more = false;
        for (const s of all) if (canDoIn(table, next, s)) {
          more = true;
          doIn(table, next, s, 1);
        }
      }
      return isDoneIn(table, next, last);
    };
    const go = (at: Progress<S>) => {
      const key = JSON.stringify([Object.keys(at.steps).sort(), Object.entries(at.parts).sort()]);
      if (seen.has(key)) return;
      seen.add(key);
      expect(canEnd(at), `stuck at ${key}`).toBe(true);
      for (const s of all) if (canDoIn(table, at, s)) {
        const then = structuredClone(at);
        doIn(table, then, s, 1);
        orders++;
        go(then);
        const dead = structuredClone(then);
        const lost = loseIn(dead);
        for (const p of lost) expect(dead.parts[p]).toBeUndefined();
        // What was fitted stays there.
        for (const p of PART_IDS) if (then.parts[p] === 'fitted') expect(dead.parts[p]).toBe('fitted');
        deaths++;
        go(dead);
      }
    };
    go({ steps: {}, parts: {} });
    return { orders, deaths };
  }

  it('lead to the end in every order, and after a death at any point', () => {
    for (const { step } of Object.values(GATES)) {
      const { puzzle } = STEPS[step];
      const table = Object.fromEntries(STEP_IDS.filter((s) => STEPS[s].puzzle === puzzle).map((s) => [s, STEPS[s]])) as unknown as Steps<StepId>;
      expect(walkAll(table, step).orders).toBeGreaterThan(8);
    }
  });

  it('do so as well with parts that go back when somebody dies with them', () => {
    const part = (gives: PartId, ...needs: string[]) => ({ needs, gives });
    // Longer than the one there is, with parts that are fetched for others, as the later caves have them.
    const table: Steps<string> = {
      a: part('handle'), b: { needs: [], fits: 'handle' }, c: part('breaker', 'b'), d: { needs: ['b'], fits: 'breaker' }, e: part('wheel', 'd'), f: { needs: ['d'], fits: 'wheel' }, g: part('coat'), h: { needs: ['f', 'g'] },
    };
    const { orders, deaths } = walkAll(table, 'h');
    expect(orders).toBeGreaterThan(15);
    expect(deaths).toBe(orders);
  });

  it('are found stuck by the test if they are', () => {
    // The wheel is spent on the first thing, and nobody gets another.
    expect(() => walkAll({ a: { needs: [], gives: 'wheel' }, b: { needs: [], fits: 'wheel' }, c: { needs: [], fits: 'wheel' } } as Steps<string>, 'c')).toThrow(/stuck/);
  });
});

describe('the puzzle of the Tidewell', () => {
  it('goes from the wire to the machete, one thing after another', () => {
    const sim = atMouth();
    expect(progress(sim, 'tidewell')).toBeUndefined();
    expect(puzzleLine(sim)).toBeNull();
    // Nobody gets at the machete yet.
    expect(reach(sim)).toBe(false);
    expect(puzzleLine(sim)).toBe(PUZZLE_LINES.tideLock[0]);
    // The screen is dead.
    expect(work(sim, 'tideScreen')).toContainEqual(expect.objectContaining({ type: 'station', station: 'tideScreen' }));
    // The lever drops back.
    expect(work(sim, 'tideBox')).toContainEqual(expect.objectContaining({ type: 'lever', holds: false }));
    expect(puzzleLine(sim)).toBe(PUZZLE_LINES.tideDrops[0]);
    expect(sim.state.thin).toBeNull();
    // Outside there is something to wipe, and one press of the thumb is enough for all of it.
    goTo(sim, 'tidePanel2');
    const wiped = hold(sim, 3 * STATIONS.tidePanel1.seconds + 1);
    expect(types(wiped).filter((t) => t === 'solved')).toHaveLength(4);
    expect(wiped).toContainEqual({ type: 'hum', at: expect.anything() });
    expect(puzzleLine(sim)).toBe(PUZZLE_LINES.tideHum[0]);
    expect(PANELS.some((id) => openStations(sim).some((s) => s.id === id))).toBe(false);
    // Now it holds, the note gets thin and the lamps come on, one after another.
    const thrown = work(sim, 'tideBox');
    expect(thrown).toContainEqual(expect.objectContaining({ type: 'lever', holds: true }));
    expect(thrown).toContainEqual({ type: 'thin', seconds: THIN.tideLever });
    const lit = types(wait(sim, ROUND.first + ROUND.every * own.round.length + 1)).filter((t) => t === 'lampOn');
    expect(lit).toHaveLength(wholeLamps(1, 'tidewell').filter(Boolean).length);
    expect(puzzleLine(sim)).toBe(PUZZLE_LINES.tideLit[0]);
    expect(openStations(sim).some((s) => s.id === 'tideBox')).toBe(false);
    // The screen asks, and does not take any answer.
    work(sim, 'tideScreen');
    expect(puzzleLine(sim)).toBe(PUZZLE_LINES.tideAsks[0]);
    const right = rightCount(1, 'tidewell');
    expect(types(tell(sim, right.map((n) => (n + 1) % 5)))).toEqual(['wrong']);
    expect(gateOpen(sim, 'tidewell')).toBe(false);
    expect(reach(sim)).toBe(false);
    goTo(sim, 'tideScreen');
    expect(types(tell(sim))).toEqual(['solved', 'gate']);
    expect(progress(sim, 'tidewell')!.by).toBe(sim.state.player.name);
    expect(puzzleLine(sim)).toBeNull();
    expect(reach(sim)).toBe(true);
    for (const id of STEP_IDS.filter((id) => STEPS[id].puzzle === 'tidewell')) expect(progress(sim, 'tidewell')!.steps[id], id).toBeGreaterThan(0);
    for (const id of ['tideScreen', 'tideBox', 'tidePanel1'] as const) expect(isFinished(sim, id), id).toBe(true);
  });

  it('holds at the first throw for whoever has cleaned up before', () => {
    const sim = atMouth();
    clean(sim);
    expect(work(sim, 'tideBox')).toContainEqual(expect.objectContaining({ type: 'lever', holds: true }));
  });

  it('waits for the sun if somebody cleans at night, and says so once it has come, wherever they are then', () => {
    for (const far of [false, true]) {
      const sim = atMouth({ at: MIDNIGHT });
      const wiped = clean(sim);
      expect(types(wiped)).not.toContain('hum');
      expect(puzzleLine(sim)).toBe(PUZZLE_LINES.tideNight[0]);
      expect(work(sim, 'tideBox')).toContainEqual(expect.objectContaining({ holds: false }));
      if (far) {
        goThrough(sim, 'tidewell');
        const { x, y } = mouthOf('rootcellar');
        standAt(sim, x, y + 1);
      }
      setClock(sim, 2.97);
      const dawn = wait(sim, 90);
      const hums = dawn.filter((e) => e.type === 'hum');
      // It comes from the panels themselves, and for somebody in the cave from the way out.
      const middle = getArea('island').stations.find((s) => s.id === 'tidePanel2')!;
      expect(hums).toHaveLength(1);
      expect(hums[0]).toEqual({ type: 'hum', at: far ? { x: expect.closeTo(middle.x), y: expect.closeTo(middle.y) } : expect.objectContaining(cave.spawn) });
      expect(work(sim, 'tideBox')).toContainEqual(expect.objectContaining({ holds: true }));
    }
  });

  it('does not wait for a sun that has shone while nobody looked', () => {
    const sim = atMouth({ at: MIDNIGHT });
    clean(sim);
    // They have slept through more than a day, and it is night again.
    setClock(sim, 4 + MIDNIGHT);
    expect(types(wait(sim, 0.1))).toContain('hum');
  });

  it('works in the rain and in the fog as well', () => {
    for (const kind of ['rain', 'fog'] as const) {
      const sim = atMouth();
      sim.state.weather = { ...sim.state.weather, now: kind } as never;
      solve(sim);
      expect(gateOpen(sim, 'tidewell'), kind).toBe(true);
    }
  });

  it('can be done in any order, by one survivor after another', () => {
    const orders = [[0, 1, 2], [0, 2, 1], [1, 0, 2], [1, 2, 0], [2, 0, 1], [2, 1, 0]];
    for (const [i, order] of orders.entries()) {
      // The first one only looks at the lock, and all who come after know. Somebody tries the breaker before the panel with this number, and dies after everything they do.
      const sim = atMouth({ seed: i + 1 });
      const names = new Set<string>();
      const dieNow = () => {
        names.add(sim.state.player.name);
        const had = cloneState(sim.state).puzzles;
        die(sim);
        next(sim);
        // Whatever they had done is still done.
        expect(sim.state.puzzles.tidewell!.steps).toEqual(had.tidewell!.steps);
        expect(withinReach(sim)({ in: 'source', area: 'tidewell', x: machete.x, y: machete.y })).toBe(true);
        setClock(sim, Math.floor(sim.state.tick / DAY) + 1 + NOON);
      };
      work(sim, 'tideScreen');
      dieNow();
      for (const [k, n] of order.entries()) {
        if (k === i % 3) {
          expect(work(sim, 'tideBox')).toContainEqual(expect.objectContaining({ holds: false }));
          dieNow();
        }
        work(sim, PANELS[n]!);
        dieNow();
      }
      work(sim, 'tideBox');
      dieNow();
      expect(isDone(sim, 'tideLever')).toBe(true);
      work(sim, 'tideScreen');
      dieNow();
      goTo(sim, 'tideScreen');
      tell(sim);
      dieNow();
      expect(reach(sim), `order ${order}`).toBe(true);
      expect(names.size).toBeGreaterThan(5);
    }
  });

  it('asks each game for another number, and some of the lamps are broken in all of them', () => {
    const answers = new Set<string>();
    for (let seed = 1; seed <= 200; seed++) {
      const right = rightCount(seed, 'tidewell');
      expect(right).toHaveLength(3);
      for (const n of right) {
        expect(n, `seed ${seed}`).toBeGreaterThanOrEqual(1);
        expect(n).toBeLessThanOrEqual(ROUND.each);
      }
      expect(right.some((n) => n < ROUND.each), `seed ${seed}`).toBe(true);
      expect(wholeLamps(seed, 'tidewell')).toHaveLength(own.round.length);
      answers.add(right.join());
    }
    expect(answers.size).toBeGreaterThan(40);
  });

  it('counts only lamps that hang where they are asked for', () => {
    const room = (l: { x: number; y: number }) => own.rooms[Math.floor(l.y) * cave.w + Math.floor(l.x)]!;
    for (const digit of ROUND.rooms) {
      expect(own.round.filter((l) => room(l) === 1 << digit), `room ${digit}`).toHaveLength(ROUND.each);
      // Nothing else in there could be taken for one of them: what the Kept have there is a tin on the floor.
      expect(own.lamps.filter((l) => l.kind === 'cageLamp' && room(l) & (1 << digit)), `room ${digit}`).toEqual([]);
    }
    // Those anywhere else are whole, so that the light starts beside whoever has thrown the lever.
    for (const [k, l] of own.round.entries()) if (!ROUND.rooms.some((d) => room(l) === 1 << d)) for (const seed of [1, 2, 3, 4, 5]) expect(wholeLamps(seed, 'tidewell')[k]).toBe(true);
    const box = cave.stations.find((s) => s.id === 'tideBox')!;
    const first = own.round.find((l) => l.turn === 0)!;
    expect(Math.hypot(first.x - box.x, first.y - box.y)).toBeLessThan(4);
  });

  it('remembers what somebody has looked at, and no more', () => {
    const sim = atMouth();
    clean(sim);
    work(sim, 'tideBox');
    expect(roundSeen(sim, 'tidewell')).toBeNull();
    wait(sim, 10);
    work(sim, 'tideScreen');
    // The screen is in none of the rooms that it asks about.
    expect(roundSeen(sim, 'tidewell')!.flat().every((s) => s === null)).toBe(true);
    own.round.forEach((l) => {
      standAt(sim, l.x, l.y);
      wait(sim, 0.05);
    });
    const seen = roundSeen(sim, 'tidewell')!;
    expect(seen.map((r) => r.filter(Boolean).length)).toEqual(rightCount(1, 'tidewell'));
    expect(seen.flat()).not.toContain(null);
  });

  it('is as far for the next one, and the cave stays lit', () => {
    const sim = atMouth();
    solve(sim);
    wait(sim, 10);
    const lamps = caveLamps(sim).length;
    die(sim);
    next(sim);
    goThrough(sim, 'tidewell');
    wait(sim, 1);
    expect(turnsGone(sim, 'tidewell')).toBe(own.round.length);
    expect(caveLamps(sim)).toHaveLength(lamps);
    expect(reach(sim)).toBe(true);
    const again = reload(sim);
    expect(again.state.puzzles).toEqual(sim.state.puzzles);
    expect(turnsGone(again, 'tidewell')).toBe(own.round.length);
  });

  it('says more only to whoever has got nowhere for eight minutes', () => {
    const sim = atMouth();
    work(sim, 'tideBox');
    wait(sim, HINT_AFTER - 5);
    expect(puzzleLine(sim)).toBe(PUZZLE_LINES.tideDrops[0]);
    wait(sim, 6);
    expect(puzzleLine(sim)).toBe(PUZZLE_LINES.tideDrops[1]);
    // On any other day, and anywhere else, that time does not go on.
    PANELS.slice(0, 2).forEach((id) => work(sim, id));
    expect(puzzleLine(sim)).toBe(PUZZLE_LINES.tideDrops[0]);
    // The cloth goes on by itself, so that one is finished as well.
    wait(sim, STATIONS.tidePanel3.seconds + 1);
    setClock(sim, 4 + NOON);
    const { idle } = progress(sim, 'tidewell')!;
    wait(sim, 5);
    expect(progress(sim, 'tidewell')!.idle).toBe(idle);
  });
});

describe('the note of the beacon, when somebody takes power from it', () => {
  it('makes the Kept lift their heads, and then go a little faster, but never as fast as a run', () => {
    const sim = atMouth({ peaceful: false });
    clean(sim);
    goTo(sim, 'tideBox');
    sim.state.kept = [];
    const some = ['watcher', 'caller', 'breaker', 'hollow'] as const;
    const at = (d: string) => own.rooms.findIndex((b, t) => b === 1 << Number(d) && !solidGround(cave, t % cave.w, Math.floor(t / cave.w))) ;
    const spot = at('5');
    const all = some.map((type, i) => spawnKept(sim, type, (spot % cave.w) + 1.5 + i * 0.8, Math.floor(spot / cave.w) + 1.5));
    hold(sim, STATIONS.tideBox.seconds + 0.2);
    expect(sim.state.thin).not.toBeNull();
    const before = all.map(({ x, y }) => ({ x, y }));
    wait(sim, THIN.lift - 0.4);
    for (const [i, k] of all.entries()) expect(Math.hypot(k.x - before[i]!.x, k.y - before[i]!.y), k.type).toBeLessThan(0.05);
    let most = 0;
    for (let i = 0; i < THIN.tideLever * 30 && sim.state.thin; i++) {
      const was = all.map(({ x, y }) => ({ x, y }));
      wait(sim, 1 / 30);
      all.forEach((k, n) => (most = Math.max(most, Math.hypot(k.x - was[n]!.x, k.y - was[n]!.y) * 30)));
    }
    expect(most).toBeLessThanOrEqual(THIN.most + 0.01);
    expect(THIN.most).toBeLessThan(PLAYER.runSpeed);
    wait(sim, 1);
    expect(sim.state.thin).toBeNull();
  });

  it('calls nobody', () => {
    const sim = atMouth();
    clean(sim);
    const { attention, groups } = cloneState(sim.state);
    work(sim, 'tideBox');
    wait(sim, THIN.tideLever + 1);
    expect(sim.state.groups).toEqual(groups);
    expect(sim.state.attention).toEqual(attention);
  });
});

describe('a closed safe', () => {
  it('has nothing in it that a full bag would be marked for, and nor has an open one, which says so to whoever reaches into it', () => {
    const sim = atMouth();
    const [dx, dy] = ([[0, 1], [-1, 1], [1, 1], [0.5, 1.1]] as const).find(([x, y]) => !solidGround(cave, Math.floor(machete.x + x), Math.floor(machete.y + y)))!;
    goThrough(sim, 'tidewell');
    sim.state.player.pack = Array.from({ length: packSize(sim.state.player) }, () => ({ item: 'stoneAxe' as const, n: 1 }));
    standAt(sim, machete.x + dx, machete.y + dy);
    wait(sim, 0.1);
    expect(leftLying(sim)).toEqual([]);
    solve(sim);
    standAt(sim, machete.x + dx, machete.y + dy);
    expect(leftLying(sim)).toEqual([]);
    expect(takeOut(sim)).toContainEqual({ type: 'refused', why: 'bagFull' });
    expect(has(sim, 'machete')).toBe(false);
    expect(inOpenSafe(sim, 'tidewell')?.item).toBe('machete');
    sim.state.player.pack.pop();
    takeOut(sim);
    expect(has(sim, 'machete')).toBe(true);
  });
});

describe('a station', () => {
  it('lets go of a thumb that goes on tapping after the breaker, and not out of the cave with it', () => {
    const sim = atMouth();
    clean(sim);
    goTo(sim, 'tideBox');
    // The way out was within reach of whoever stood there, until the box was moved into the cave. Now there is no place from which a thumb gets at both.
    const box = sim.area.stations.find((s) => s.id === 'tideBox')!;
    const { spawn } = sim.area;
    expect(Math.hypot(box.x - spawn.x, box.y - spawn.y)).toBeGreaterThan(PLACE.leaveReach + STATION.reach);
    const all: SimEvent[] = [];
    for (let i = 0; i < 45; i++) {
      sim.step({ ...idleInput(), action: i % 6 < 3 });
      all.push(...sim.events);
    }
    expect(all).toContainEqual(expect.objectContaining({ type: 'lever', holds: true }));
    expect(sim.state.player.area).toBe('tidewell');
    // Whoever walks on can do so at once.
    sim.step({ ...idleInput(), move: { x: 0.5, y: 0 } });
    expect(sim.state.player.act).toBeNull();
  });

  it('stands where somebody gets to it, and nothing can be built there', () => {
    for (const id of STATION_IDS) {
      const sim = atMouth();
      // The door of the cell has a button only once there is power, and nobody sits at a table that nobody has been called to (rootcellar.test.ts).
      if (id === 'cellButton' || id === 'rootSeat') continue;
      // And what is at the bottom of the Sump, when there is no water in it (sump.test.ts).
      if (['sumpWheel', 'sumpScreen', 'sumpCase'].includes(id)) continue;
      goTo(sim, id);
      expect(pickTarget(sim)).toMatchObject({ verb: 'station', station: id });
    }
    const island = getArea('island');
    for (const { id, x, y } of island.stations) expect(island.solid[Math.floor(y) * island.w + Math.floor(x)] || island.ground[Math.floor(y) * island.w + Math.floor(x)] === G.wall, id).toBeTruthy();
  });

  it('is not offered while one of the Kept is after the player close by', () => {
    const sim = atMouth({ peaceful: false });
    goTo(sim, 'tidePanel2');
    const p = sim.state.player;
    const k = spawnKept(sim, 'watcher', p.x, p.y + 5);
    expect(openStations(sim).map((s) => s.id)).toEqual([...PANELS, 'towerWinch', 'sumpSluice']);
    k.mode = 'circle';
    expect(openStations(sim)).toEqual([]);
    k.y = p.y + STATION.foes + 1;
    expect(openStations(sim)).toHaveLength(5);
    // One on another map is not close by, whatever the numbers of its place say.
    k.y = p.y + 5;
    expect(openStations(sim)).toEqual([]);
    k.area = 'tidewell';
    expect(openStations(sim)).toHaveLength(5);
  });

  it('is let go of by walking away, and by a blow', () => {
    const sim = atMouth();
    work(sim, 'tideBox');
    goTo(sim, 'tidePanel2');
    hold(sim, 1);
    expect(sim.state.player.act?.kind).toBe('station');
    for (let i = 0; i < 55; i++) sim.step({ move: { x: 0, y: 1 }, action: false, dodge: false, commands: [] } as never);
    expect(sim.state.player.act).toBeNull();
    expect(progress(sim, 'tidewell')?.steps ?? {}).toEqual({});
    goTo(sim, 'tidePanel2');
    hold(sim, 1);
    expect(sim.state.player.act?.kind).toBe('station');
    expect(hurtPlayer(sim, 5, 0, 1)).toBe(true);
    expect(sim.state.player.act).toBeNull();
    wait(sim, STATIONS.tidePanel2.seconds);
    expect(progress(sim, 'tidewell')?.steps ?? {}).toEqual({});
  });

  it('leaves the thumb free for a blow right after the lever, and for nothing else', () => {
    for (const near of [true, false]) {
      const sim = armed(atMouth());
      clean(sim);
      goTo(sim, 'tideBox');
      hold(sim, STATIONS.tideBox.seconds + 0.1);
      expect(isDone(sim, 'tideLever')).toBe(true);
      const p = sim.state.player;
      if (near) Object.assign(spawnKept(sim, 'watcher', p.x + 1, p.y), { mode: 'circle' });
      sim.step(idleInput());
      sim.step({ ...idleInput(), action: true });
      expect(p.act?.kind, near ? 'somebody is there' : 'nobody is there').toBe(near ? 'attack' : 'station');
    }
  });

  it('takes an answer only from somebody who stands at it', () => {
    const sim = atMouth();
    clean(sim);
    for (const id of ['tideBox', 'tideScreen'] as const) work(sim, id);
    const screen = cave.stations.find((s) => s.id === 'tideScreen')!;
    const far = STATION.reach + PLACE.enterReach + 0.5;
    for (const at of [own.round[0]!, { x: screen.x - far, y: screen.y + 1 }]) {
      standAt(sim, at.x, at.y);
      expect(tell(sim).filter((e) => e.type === 'solved' || e.type === 'wrong')).toEqual([]);
      expect(gateOpen(sim, 'tidewell')).toBe(false);
    }
    goTo(sim, 'tideScreen');
    expect(types(tell(sim))).toContain('solved');
  });
});

describe('the light of the lamps', () => {
  /** Somebody who has come in, cleaned up, and been nowhere but at the box. */
  function fresh(): Sim {
    const sim = atMouth();
    clean(sim);
    goTo(sim, 'tideBox');
    return sim;
  }
  const bits = (at: { x: number; y: number }) => own.rooms[Math.floor(at.y) * cave.w + Math.floor(at.x)]!;

  it('shows each room from the moment its first lamp comes on, and the map knows nothing of it', () => {
    const sim = fresh();
    const been = sim.state.caves.tidewell!.rooms;
    hold(sim, STATIONS.tideBox.seconds + 0.1);
    const whole = wholeLamps(1, 'tidewell');
    let on = been;
    for (let i = 0; i < (ROUND.first + ROUND.every * own.round.length + 1) * 30; i++) {
      for (const e of sim.events) if (e.type === 'lampOn') on |= bits(e);
      expect(shownRooms(sim, 'tidewell')).toBe(on);
      sim.step(idleInput());
    }
    expect(on).toBe(own.round.reduce((all, l, k) => (whole[k] ? all | bits(l) : all), been));
    expect(on).not.toBe(been);
    for (const l of own.round.filter((_, k) => whole[k])) expect(inSight(sim, l.x, l.y)).toBe(true);
    expect(sim.state.caves.tidewell!.rooms).toBe(been);
    // Also after the game was closed, and for whoever comes next.
    expect(shownRooms(reload(sim), 'tidewell')).toBe(on);
    die(sim);
    next(sim);
    expect(shownRooms(sim, 'tidewell')).toBe(on);
  });

  it('shows whoever stands in it, and nobody in a black room or in the dark part of a lit one', () => {
    const sim = fresh();
    const whole = wholeLamps(1, 'tidewell');
    const lamp = own.round.find((l, k) => whole[k] && !(bits(l) & sim.state.caves.tidewell!.rooms) && Math.hypot(l.x - sim.state.player.x, l.y - sim.state.player.y) > 8)!;
    expect(inSight(sim, lamp.x, lamp.y)).toBe(false);
    hold(sim, STATIONS.tideBox.seconds + 0.1);
    wait(sim, ROUND.first + ROUND.every * own.round.length + 1);
    expect(inSight(sim, lamp.x, lamp.y)).toBe(true);
    const tiles = Array.from(own.rooms, (b, t) => ({ b, x: (t % cave.w) + 0.5, y: Math.floor(t / cave.w) + 0.5 })).filter((o) => o.b && Math.hypot(o.x - sim.state.player.x, o.y - sim.state.player.y) > 8);
    const isLitBy = (o: { x: number; y: number }) => caveLamps(sim).some((l) => Math.hypot(l.x - o.x, l.y - o.y) < LIGHTS[l.kind].radius);
    for (const o of tiles) expect(inSight(sim, o.x, o.y), `${o.x}, ${o.y}`).toBe((o.b & shownRooms(sim, 'tidewell')) !== 0 && isLitBy(o));
    expect(tiles.some((o) => o.b & shownRooms(sim, 'tidewell') && !isLitBy(o))).toBe(true);
  });

  it('is noted in the journal only by somebody who is in the same room', () => {
    const sim = fresh();
    hold(sim, STATIONS.tideBox.seconds + 0.1);
    wait(sim, ROUND.first + ROUND.every * own.round.length + 1);
    let tried = 0;
    own.round.forEach((l, k) => {
      const beside = Array.from(own.rooms, (b, t) => ({ b, x: (t % cave.w) + 0.5, y: Math.floor(t / cave.w) + 0.5 }))
        .find((o) => o.b && !(o.b & bits(l)) && !solidGround(cave, Math.floor(o.x), Math.floor(o.y)) && Math.hypot(o.x - l.x, o.y - l.y) < ROUND.noted - 0.5);
      if (!beside) return;
      tried++;
      sim.state.puzzles.tidewell!.noted = 0;
      standAt(sim, beside.x, beside.y);
      wait(sim, 0.1);
      expect(sim.state.puzzles.tidewell!.noted & (1 << k), `lamp ${k}`).toBe(0);
    });
    expect(tried).toBeGreaterThan(5);
  });
});

it('whoever dies leaves the parts where they belong, and those that are fitted stay where they are', () => {
  const sim = atMouth();
  sim.state.parts = { handle: 'held', coat: 'held', breaker: 'fitted' };
  die(sim);
  next(sim);
  expect(sim.state.parts).toEqual({ breaker: 'fitted' });
  expect(sim.state.fallen.at(-1)!.ring).toEqual(['handle', 'coat']);
  wait(sim, 1);
  expect(sim.state.parts).toEqual({ breaker: 'fitted' });
  expect(partBack(sim)).toBe(`${PARTS.handle.back} ${PARTS.coat.back}`);
  // Nobody is taken for dead who is only caught.
  sim.state.parts.wheel = 'held';
  defeat(sim, 'kept');
  untilCell(sim);
  expect(sim.state.parts).toEqual({ breaker: 'fitted', wheel: 'held' });
});

describe('the cell', () => {
  it('lets somebody out as before, whatever has been done', () => {
    for (const solved of [false, true]) {
      const sim = atMouth({ peaceful: false, seed: 3 });
      if (solved) solve(sim);
      sim.state.kept = [];
      goThrough(sim, 'tidewell');
      defeat(sim, 'kept');
      untilCell(sim);
      expect(sim.state.player.pack).toEqual([]);
      const { seconds } = breakOut(sim, 3);
      expect(seconds, `solved: ${solved}`).toBeGreaterThan(0);
    }
  });

  it('has a door that a button opens once there is power, and none before', () => {
    const dark = captive({ seed: 2 });
    expect(openStations(dark).map((s) => s.id)).not.toContain('cellButton');
    const sim = armed(atMouth({ seed: 2 }));
    solve(sim);
    goThrough(sim, 'tidewell');
    defeat(sim, 'kept');
    untilCell(sim);
    const door = own.doors.find((t) => sim.nodeOn(sim.area, t) && Math.hypot((t % cave.w) - sim.state.player.x, Math.floor(t / cave.w) - sim.state.player.y) < 4)!;
    expect(door).toBeDefined();
    const { noises } = cloneState(sim.state);
    const all = work(sim, 'cellButton');
    expect(all).toContainEqual(expect.objectContaining({ type: 'slides' }));
    expect(sim.nodeOn(sim.area, door)).toBeFalsy();
    expect(sim.state.noises.length).toBeLessThanOrEqual(noises.length);
    expect(openStations(sim).map((s) => s.id)).not.toContain('cellButton');
    // Their bag is where it always was.
    expect(sim.state.packs.some((k) => k.area === 'tidewell')).toBe(true);
  });
});

it('nothing that is needed is ever lost: the machete is within reach as long as its safe can be opened', () => {
  const sim = atMouth();
  expect(withinReach(sim)(whereabouts(sim, 'machete')[0]!)).toBe(true);
  expect(canDo(sim, 'tideSun')).toBe(false);
  solve(sim);
  expect(withinReach(sim)(whereabouts(sim, 'machete')[0]!)).toBe(true);
});
