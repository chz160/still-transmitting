import { describe, expect, it } from 'vitest';
import { KEPT } from '../../src/data/enemies.ts';
import { TIME } from '../../src/data/light.ts';
import { NEEDS } from '../../src/data/needs.ts';
import { NIGHT_ATTACK, SLEEP, type Stage } from '../../src/data/sleep.ts';
import { KEPT_AI, TICK_RATE } from '../../src/data/tuning.ts';
import { newGame } from '../../src/sim/newGame.ts';
import { cloneState, hashState } from '../../src/sim/save.ts';
import { Sim } from '../../src/sim/sim.ts';
import { pickTarget } from '../../src/sim/systems/context.ts';
import { spawnKept } from '../../src/sim/systems/kept.ts';
import { attackChance, besiegers, enclosed, sleep, sleepProblem, stageNow } from '../../src/sim/systems/sleep.ts';
import { removePiece, waterIn } from '../../src/sim/systems/structures.ts';
import { dayNumber, dayTime, phase, untilDawn } from '../../src/sim/systems/time.ts';
import type { SimEvent, Structure } from '../../src/sim/types.ts';
import { atStage } from '../helpers/attention.ts';
import { bare, camp, FIELD, raise, standAt } from '../helpers/build.ts';
import { run, until } from '../helpers/inputs.ts';

const STAGES: Stage[] = ['watch', 'scout', 'probe', 'raid'];
const setTime = (sim: Sim, seconds: number, day = 1) => (sim.state.tick = Math.round(((day - 1) * TIME.day + seconds - TIME.start) * TICK_RATE));

/** A shelter on level ground, the player in front of it, at this time of the day. */
function home(at: number = TIME.nightStarts + 5, seed = 1): { sim: Sim; shelter: Structure } {
  const sim = bare(newGame({ seed, peaceful: true }));
  setTime(sim, at, 2);
  const shelter = raise(sim, 'shelter', FIELD.x, FIELD.y);
  standAt(sim, FIELD.x - 0.6, FIELD.y + 1, 0);
  return { sim, shelter };
}
const wokeIn = (events: readonly SimEvent[]) => events.find((e) => e.type === 'woke');
const refusedIn = (events: readonly SimEvent[]) => events.find((e) => e.type === 'refused')?.why;
/** Presses the button once, waits, and returns the news of the night if there was one. */
function lieDown(sim: Sim) {
  sim.step({ move: { x: 0, y: 0 }, action: true, dodge: false, quick: false, commands: [] });
  let woke: ReturnType<typeof wokeIn>;
  until(sim, 3, (s) => (woke = wokeIn(s.events)) !== undefined);
  return woke;
}

describe('lying down', () => {
  it('is offered at a finished shelter from dusk until dawn, and says why not before', () => {
    for (const [at, ok] of [[TIME.duskStarts - 1, false], [TIME.duskStarts + 1, true], [TIME.nightStarts + 1, true], [TIME.day - 2, true], [2, false], [100, false]] as const) {
      const { sim } = home(at);
      const t = pickTarget(sim);
      expect(t).toMatchObject({ verb: 'sleep' });
      expect(t!.obstacle, `${at} s into the day`).toBe(ok ? undefined : 'tooEarly');
      sim.step({ move: { x: 0, y: 0 }, action: true, dodge: false, quick: false, commands: [] });
      expect(refusedIn(sim.events)).toBe(ok ? undefined : 'tooEarly');
      expect(sim.state.player.act?.kind).toBe(ok ? 'work' : undefined);
    }
  });

  it('is not possible in a ghost, or somewhere without a shelter', () => {
    const { sim, shelter } = home();
    Object.assign(shelter, { done: false, put: {} });
    expect(pickTarget(sim)?.verb).toBe('build');
    Object.assign(shelter, { done: true });
    standAt(sim, FIELD.x - 4, FIELD.y);
    expect(pickTarget(sim)).toBeNull();
  });

  it('comes before repairs when it is possible, and after them when it is not', () => {
    for (const [at, verb] of [[TIME.nightStarts + 1, 'sleep'], [100, 'repair']] as const) {
      const { sim, shelter } = home(at);
      shelter.hp -= 50;
      sim.state.player.pack = [{ item: 'wood', n: 9 }, { item: 'leaves', n: 9 }, { item: 'rope', n: 9 }];
      expect(pickTarget(sim)).toMatchObject({ verb });
    }
  });

  it('is refused while one of them is within 14 metres, unless it is down', () => {
    for (const [d, mode, why] of [[13.8, 'watch', 'enemyNear'], [14.2, 'watch', null], [13.8, 'flee', 'enemyNear'], [5, 'down', null]] as const) {
      const { sim } = home();
      const p = sim.state.player;
      Object.assign(spawnKept(sim, 'watcher', p.x, p.y - d), { mode });
      expect(sleepProblem(sim), `${mode} at ${d} m`).toBe(why);
    }
    // One in another place does not count.
    const { sim } = home();
    spawnKept(sim, 'watcher', sim.state.player.x, sim.state.player.y - 5).area = 'sump';
    expect(sleepProblem(sim)).toBeNull();
  });

  it('does not work out if somebody comes near in the meantime', () => {
    const { sim } = home();
    sim.step({ move: { x: 0, y: 0 }, action: true, dodge: false, quick: false, commands: [] });
    run(sim, 0.5);
    const { tick } = sim.state;
    spawnKept(sim, 'watcher', sim.state.player.x, sim.state.player.y - 12);
    let why: string | undefined;
    until(sim, 2, (s) => (why = refusedIn(s.events)) !== undefined);
    expect(why).toBe('enemyNear');
    expect(sim.state.tick - tick).toBeLessThan(60);
  });

  it('takes a moment, in which walking, a dodge or a blow breaks it off, but a thumb still on the stick does not', () => {
    const start = () => {
      const { sim } = home();
      sim.step({ move: { x: 0, y: 0 }, action: true, dodge: false, quick: false, commands: [] });
      expect(sim.state.player.act).toMatchObject({ kind: 'work', verb: 'sleep', dur: SLEEP.lieDown });
      return sim;
    };
    const slept = (sim: Sim) => until(sim, 3, (s) => !!wokeIn(s.events)) >= 0;
    expect(slept(start())).toBe(true);

    const late = start();
    run(late, SLEEP.settle - 0.1, { move: { x: 0, y: 0.6 } });
    expect(slept(late), 'the stick let go of in time').toBe(true);

    const walks = start();
    run(walks, SLEEP.settle + 0.2, { move: { x: 0, y: 0.6 } });
    expect(walks.state.player.act).toBeNull();
    expect(slept(walks), 'walked off').toBe(false);

    const dodges = start();
    dodges.step({ move: { x: 0, y: 1 }, action: false, dodge: true, quick: false, commands: [] });
    expect(slept(dodges), 'dodged').toBe(false);
  });

  it('needs a press of its own: not with a thumb that is still down from other work, and not again after waking', () => {
    const { sim, shelter } = home();
    // Holding on after the last piece of wood has gone into the shelter.
    Object.assign(shelter, { done: false, put: { ...shelter.put, wood: shelter.put.wood! - 1 } });
    sim.state.player.pack = [{ item: 'wood', n: 1 }];
    const slept = until(sim, 6, (s) => !!wokeIn(s.events), () => ({ action: true }));
    expect(shelter.done).toBe(true);
    expect(slept).toBe(-1);

    const again = home().sim;
    let nights = 0;
    for (let i = 0; i < 300; i++) {
      again.step({ move: { x: 0, y: 0 }, action: true, dodge: false, quick: false, commands: [] });
      if (!wokeIn(again.events)) continue;
      nights++;
      setTime(again, TIME.nightStarts + 5, 4);
    }
    expect(nights).toBe(1);
  });
});

describe('the night', () => {
  it('lasts until dawn', () => {
    for (const at of [TIME.duskStarts + 1, TIME.nightStarts + 60, TIME.day - 3]) {
      const { sim } = home(at);
      expect(dayNumber(sim)).toBe(2);
      expect(lieDown(sim)).toMatchObject({ by: 'dawn' });
      expect(dayNumber(sim)).toBe(3);
      expect(phase(sim)).toBe('dawn');
      expect(dayTime(sim)).toBeLessThan(2.5);
      expect(sim.state.player.stamina).toBeGreaterThan(95);
    }
  });

  it('costs 60% of the food and water of a night awake', () => {
    const { sim, shelter } = home();
    const p = sim.state.player;
    const awake = new Sim(cloneState(sim.state));
    const seconds = untilDawn(sim);
    sleep(sim, shelter);
    run(awake, seconds);
    for (const need of ['hunger', 'thirst'] as const) expect((NEEDS.full - p.needs[need]) / (NEEDS.full - awake.state.player.needs[need])).toBeCloseTo(0.6, 2);
  });

  it('is warmer by the fire, for as long as that burns', () => {
    const warmth = [0, 40, 1000].map((burns) => {
      const { sim, shelter } = home();
      shelter.done = burns > 0;
      const fire = raise(sim, 'campfire', FIELD.x - 2, FIELD.y);
      fire.burns = sim.state.tick + burns * TICK_RATE;
      shelter.done = true;
      sleep(sim, shelter);
      return sim.state.player.needs.warmth;
    });
    expect(warmth[2]).toBeGreaterThan(warmth[0]! + 5);
    expect(warmth[1]).toBeLessThan(warmth[2]!);
  });

  it('goes on for everything around: fires, meat, water, snares and what grows, and tells about it', () => {
    const { sim, shelter } = home(TIME.duskStarts + 1);
    const s = sim.state;
    const fire = raise(sim, 'campfire', FIELD.x - 3, FIELD.y - 2);
    fire.burns = s.tick + 60 * TICK_RATE;
    const rack = raise(sim, 'dryingRack', FIELD.x - 3, FIELD.y + 3);
    rack.hung = [s.tick + 100 * TICK_RATE, s.tick + 9000 * TICK_RATE];
    const collector = raise(sim, 'collector', FIELD.x, FIELD.y - 3);
    const snare = raise(sim, 'snare', FIELD.x + 3, FIELD.y + 3);
    snare.next = s.tick + 30 * TICK_RATE;
    const water = waterIn(collector);
    const node = sim.area.nodes[0]!;
    s.nodes.test![node.tile] = { back: s.tick + 100 * TICK_RATE };
    sleep(sim, shelter);
    const night = wokeIn(sim.events)!.night;
    expect(night).toMatchObject({ fires: 1, meat: 1 });
    expect(night.water).toBe(waterIn(collector) - water);
    expect(waterIn(collector)).toBeGreaterThan(water);
    expect(night.hares).toBe(snare.caught ? 1 : 0);
    // Before the player looks around, and not under their eyes a moment later.
    expect(sim.nodeOn(sim.area, node.tile)).toBe(node);
  });

  it('catches a hare in some nights, and leaves a torch in the hand as it was', () => {
    let hares = 0;
    for (let seed = 1; seed <= 40; seed++) {
      const { sim, shelter } = home(TIME.nightStarts + 1, seed);
      raise(sim, 'snare', FIELD.x + 3, FIELD.y + 3).next = sim.state.tick + 60 * TICK_RATE;
      Object.assign(sim.state.player, { pack: [{ item: 'torch', n: 1, wear: 50 }], weapon: 'torch' });
      sleep(sim, shelter);
      hares += wokeIn(sim.events)!.night.hares;
      expect(sim.state.player.pack).toEqual([{ item: 'torch', n: 1, wear: 50 }]);
    }
    expect(hares).toBeGreaterThan(0);
  });

  it('never kills: a need that hurts too much wakes the player, with health left', () => {
    for (const hp of [100, 30, 6, 0.8]) {
      // Cold alone never gets that far here: a night under a roof is 15 at the worst. On Cinder Ridge it does (island-sleep.test.ts).
      for (const need of ['hunger', 'thirst'] as const) {
        const { sim, shelter } = home(TIME.duskStarts + 1);
        const p = sim.state.player;
        Object.assign(p, { hp });
        Object.assign(p.needs, { [need]: 0 });
        sleep(sim, shelter);
        expect(wokeIn(sim.events)).toMatchObject({ by: 'need', need });
        expect(p.defeated).toBe(false);
        expect(p.hp).toBeGreaterThan(0);
        expect(p.hp).toBeGreaterThanOrEqual(Math.min(hp - SLEEP.pain - 2, hp / 2 - 2));
        expect(phase(sim)).not.toBe('dawn');
      }
    }
  });

  it('is over in one tick that is short enough not to be seen', () => {
    const times: number[] = [];
    let pieces = 0;
    for (let i = 0; i < 6; i++) {
      const sim = bare(newGame({ seed: i + 1, peaceful: true }));
      const base = camp(sim, 23, 14);
      pieces = base.length;
      setTime(sim, TIME.duskStarts + 1, 2);
      standAt(sim, 22.5, 12.5);
      const shelter = base.find((s) => s.kind === 'shelter')!;
      const t = performance.now();
      sleep(sim, shelter, 'raid');
      times.push(performance.now() - t);
      expect(wokeIn(sim.events)).toBeDefined();
    }
    console.log(`a night in a base of ${pieces}: ${times.map((t) => t.toFixed(1)).join(', ')} ms`);
    // On a computer. A phone is some four times slower, and the picture is black by then. The first one also pays for the compiler.
    expect(Math.min(...times)).toBeLessThan(25);
  });
});

describe('being attacked at night', () => {
  it('has the chances of the design for every stage, halved behind walls', () => {
    expect(STAGES.map((s) => attackChance(s, false))).toEqual([0, 0.1, 0.35, 0.7]);
    expect(STAGES.map((s) => attackChance(s, true))).toEqual([0, 0.05, 0.175, 0.35]);
    // Where nobody comes by themselves, nobody comes to a sleeper. What it is in a real game is tested in attention.test.ts.
    const { sim } = home();
    atStage(sim, 'raid');
    expect(stageNow(sim)).toBe('watch');
  });

  it('happens that often', () => {
    const N = 400;
    for (const stage of STAGES) {
      let came = 0;
      for (let seed = 1; seed <= N; seed++) {
        const { sim, shelter } = home(TIME.nightStarts + 1, seed);
        sleep(sim, shelter, stage);
        if (wokeIn(sim.events)!.by === 'kept') came++;
      }
      const p = attackChance(stage, false);
      expect(Math.abs(came / N - p), `${stage}: ${came} of ${N}`).toBeLessThanOrEqual(3.5 * Math.sqrt((p * (1 - p)) / N));
    }
  });

  it('is no likelier for somebody whom hunger wakes and who lies down again', () => {
    const N = 200;
    let came = 0;
    let woken = 0;
    for (let seed = 1; seed <= N; seed++) {
      const { sim, shelter } = home(TIME.nightStarts + 1, seed);
      const p = sim.state.player;
      for (let i = 0; i < 3; i++) {
        Object.assign(p, { hp: 100 });
        p.needs.hunger = 0;
        sleep(sim, shelter, 'probe');
        const { by } = wokeIn(sim.events)!;
        sim.events.length = 0;
        if (by === 'kept') came++;
        if (by !== 'need') break;
        woken++;
      }
    }
    expect(woken).toBeGreaterThan(N);
    const p = attackChance('probe', false);
    expect(Math.abs(came / N - p), `${came} of ${N}`).toBeLessThanOrEqual(3.5 * Math.sqrt((p * (1 - p)) / N));
  });

  it('counts a shelter as walled in only if there is no gap', () => {
    const { sim, shelter } = home();
    expect(enclosed(sim, shelter)).toBe(false);
    const ring: Structure[] = [];
    for (let i = -2; i <= 3; i++) {
      for (const [x, y, rot] of [[i, -2, 0], [i, 3, 0], [-2, i, 1], [3, i, 1]] as const) if (!rot || (i > -2 && i < 3)) ring.push(raise(sim, 'wall', FIELD.x + x, FIELD.y + y, rot));
    }
    sim.base.refresh();
    expect(enclosed(sim, shelter)).toBe(true);
    removePiece(sim, ring.find((s) => s.x === FIELD.x - 2 && s.y === FIELD.y)!, true);
    expect(enclosed(sim, shelter)).toBe(false);
  });

  /** A night in which they come. */
  function attacked(stage: Stage, from = 1) {
    for (let seed = from; ; seed++) {
      const h = home(TIME.nightStarts + 1, seed);
      sleep(h.sim, h.shelter, stage);
      const woke = wokeIn(h.sim.events)!;
      if (woke.by === 'kept') return { ...h, woke, seed };
    }
  }

  it('wakes the player in the night, with whoever the stage sends, out of reach', () => {
    for (const stage of ['scout', 'probe', 'raid'] as const) {
      const { sim, woke } = attacked(stage);
      const { kept, player: p, woken } = sim.state;
      expect(phase(sim)).toBe('night');
      expect(untilDawn(sim)).toBeGreaterThan(20);
      expect(kept.map((k) => k.type)).toEqual(NIGHT_ATTACK[stage].who.slice(0, kept.length));
      expect(kept.length).toBeGreaterThan(0);
      expect(woke).toMatchObject({ x: kept[0]!.x, y: kept[0]!.y });
      expect(woken).toBe(dayNumber(sim));
      for (const k of kept) expect(Math.hypot(k.x - p.x, k.y - p.y)).toBeGreaterThan(14);
      expect(p).toMatchObject({ act: null, dodge: null, defeated: false });
      // The marks at the edge point at them for as long as they are only on their way.
      expect(besiegers(sim)).toEqual(kept);
      run(sim, 10);
      expect(besiegers(sim)).toEqual([]);
    }
  });

  it('leaves time to stand up: nobody raises an arm before the first wait is over, and then they do come', () => {
    let from = 1;
    let least = Infinity;
    let came = 0;
    for (let i = 0; i < 12; i++) {
      const { sim, seed } = attacked('raid', from);
      from = seed + 1;
      const first = until(sim, 40, (s) => s.events.some((e) => e.type === 'keptWindup'));
      if (first < 0) continue;
      came++;
      least = Math.min(least, first);
    }
    console.log(`first arm raised ${least.toFixed(1)} s after waking, at the earliest; they came in ${came} of 12 nights`);
    expect(least).toBeGreaterThan(KEPT_AI.waitFirst[0]);
    expect(came).toBeGreaterThan(8);
  });

  it('comes once in a night: whoever has seen them off can lie down again', () => {
    const { sim, shelter } = attacked('raid');
    for (let i = 0; i < 30; i++) {
      const again = new Sim(cloneState(sim.state));
      again.rng.next();
      for (let k = 0; k < i; k++) again.rng.next();
      again.state.kept = [];
      sleep(again, again.state.structures.find((s) => s.id === shelter.id)!, 'raid');
      expect(wokeIn(again.events)!.by).toBe('dawn');
    }
    // The next night is a new one.
    let came = 0;
    for (let i = 0; i < 30; i++) {
      const next = new Sim(cloneState(sim.state));
      for (let k = 0; k < i; k++) next.rng.next();
      next.state.kept = [];
      next.state.tick += TIME.day * TICK_RATE;
      sleep(next, next.state.structures.find((s) => s.id === shelter.id)!, 'raid');
      if (wokeIn(next.events)!.by === 'kept') came++;
    }
    expect(came).toBeGreaterThan(10);
  });

  it('is the only thing that brings anyone: those who were farther off have gone', () => {
    const { sim, shelter } = home();
    const p = sim.state.player;
    spawnKept(sim, 'watcher', p.x, p.y - 20);
    spawnKept(sim, 'breaker', p.x, p.y - 21).area = 'sump';
    sleep(sim, shelter);
    expect(sim.state.kept.map((k) => k.area)).toEqual(['sump']);
    expect(KEPT.breaker.hp).toBe(sim.state.kept[0]!.hp);
  });
});

it('sleeping gives the same night every time, also from a save made while lying down', () => {
  const { sim } = home();
  sim.step({ move: { x: 0, y: 0 }, action: true, dodge: false, quick: false, commands: [] });
  run(sim, 0.6);
  const other = new Sim(cloneState(sim.state));
  run(sim, 5);
  run(other, 5);
  expect(dayNumber(sim)).toBe(3);
  expect(hashState(other.state)).toBe(hashState(sim.state));
});
