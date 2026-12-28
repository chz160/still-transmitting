import { describe, expect, it } from 'vitest';
import { ANIMAL_AI, ANIMAL_KINDS, ANIMALS, ARRIVAL, LIVES, type AnimalKind } from '../../src/data/animals.ts';
import { DAY_SIGHT, TIME } from '../../src/data/light.ts';
import { SNARE, STRUCTURES } from '../../src/data/structures.ts';
import { DODGE, KEPT_AI, PACK, PLAYER } from '../../src/data/tuning.ts';
import { angleDiff } from '../../src/sim/move.ts';
import { newGame } from '../../src/sim/newGame.ts';
import { count } from '../../src/sim/pack.ts';
import { cloneState, hashState } from '../../src/sim/save.ts';
import { Sim } from '../../src/sim/sim.ts';
import { findHome, hurtAnimal, notices, populate, spawnAnimal } from '../../src/sim/systems/animals.ts';
import { pickTarget } from '../../src/sim/systems/context.ts';
import { incoming } from '../../src/sim/systems/foes.ts';
import { spawnKept } from '../../src/sim/systems/kept.ts';
import { sleep, sleepProblem } from '../../src/sim/systems/sleep.ts';
import { gapTo } from '../../src/sim/systems/structures.ts';
import type { Animal, Input, SimEvent } from '../../src/sim/types.ts';
import { G, groundAt, regionAt } from '../../src/sim/world/area.ts';
import { bare, camp, FIELD, raise, standAt, settle, tryRaise } from '../helpers/build.ts';
import { Hunter, matador } from '../helpers/hunter.ts';
import { run, scriptedInputs, until } from '../helpers/inputs.ts';

/** The level field of the test island with nothing on it, and nobody. */
function field(seed = 1): Sim {
  const sim = bare(newGame({ seed, peaceful: true }));
  standAt(sim, FIELD.x + 0.5, FIELD.y + 0.5);
  return sim;
}
/** One that has just begun to feed, and will for as long as a test takes unless something happens. */
function put(sim: Sim, kind: AnimalKind, dx: number, dy = 0, facing = 0): Animal {
  const p = sim.state.player;
  return Object.assign(spawnAnimal(sim, kind, p.x + dx, p.y + dy), { facing, until: 999 });
}
const away = (sim: Sim, an: Animal) => Math.hypot(an.x - sim.state.player.x, an.y - sim.state.player.y);
const heard = <T extends SimEvent['type']>(sim: Sim, type: T) => sim.events.filter((e): e is Extract<SimEvent, { type: T }> => e.type === type);
/** Everything of one kind that happens in so many seconds. */
function during<T extends SimEvent['type']>(sim: Sim, seconds: number, type: T, input: Partial<Input> | ((s: Sim) => Partial<Input>) = {}): Extract<SimEvent, { type: T }>[] {
  const all: Extract<SimEvent, { type: T }>[] = [];
  run(sim, seconds, (s) => {
    all.push(...heard(s, type));
    return typeof input === 'function' ? input(s) : input;
  });
  return [...all, ...heard(sim, type)];
}

describe('where animals live', () => {
  it('fills the four regions of the design with as many as the data says, each on ground that suits it', () => {
    expect(Object.fromEntries(ANIMAL_KINDS.map((k) => [k, LIVES[k].region]))).toEqual({ crab: 'coast', hare: 'pinewood', deer: 'pinewood', boar: 'fen' });
    for (const seed of [1, 2, 3, 4, 5]) {
      const sim = newGame({ seed, area: 'island' });
      const { animals, player: p } = sim.state;
      for (const kind of ANIMAL_KINDS) expect(animals.filter((an) => an.kind === kind), `${kind} in game ${seed}`).toHaveLength(LIVES[kind].n);
      for (const an of animals) {
        expect(regionAt(sim.area, an.x, an.y)).toBe(LIVES[an.kind].region);
        expect([G.shallow, G.deep, G.cave, G.wall]).not.toContain(groundAt(sim.area, an.x, an.y));
        expect(away(sim, an)).toBeGreaterThanOrEqual(ARRIVAL.player);
        expect(sim.paths.find(sim.area, an, p, { limit: 1e6 }), `${an.kind} at ${an.x}, ${an.y} cannot leave`).not.toBeNull();
      }
    }
  });

  it('gives everybody else the same dice as before, and puts nobody on the small map', () => {
    expect(newGame({ seed: 7, area: 'island' }).state.rng).toEqual(newGame({ seed: 7, area: 'island', peaceful: true }).state.rng);
    expect(newGame({ seed: 7 }).state.animals).toEqual([]);
    expect(newGame({ seed: 7, area: 'island', peaceful: true }).state.animals).toEqual([]);
    expect(newGame({ seed: 7, area: 'island' }).state.animals).toEqual(newGame({ seed: 7, area: 'island' }).state.animals);
  });

  it('brings a new one for each that was killed, after the time for its kind, and not one more', () => {
    const sim = newGame({ seed: 3, area: 'island' });
    sim.state.visits = null;
    const of = (kind: AnimalKind) => sim.state.animals.filter((an) => an.kind === kind && an.mode !== 'down').length;
    for (const kind of ANIMAL_KINDS) hurtAnimal(sim, sim.state.animals.find((an) => an.kind === kind)!, 999, 1, 0);
    run(sim, ANIMAL_AI.lies + 1);
    for (const kind of ANIMAL_KINDS) expect(of(kind)).toBe(LIVES[kind].n - 1);
    expect(sim.state.animals.every((an) => an.mode !== 'down')).toBe(true);
    const day = TIME.day * 30;
    for (const days of [...new Set(ANIMAL_KINDS.map((k) => LIVES[k].days))].sort((a, b) => a - b)) {
      const due = ANIMAL_KINDS.filter((k) => LIVES[k].days === days);
      sim.state.tick = Math.round(days * day) - 60;
      run(sim, 1);
      for (const kind of due) expect(of(kind), kind).toBe(LIVES[kind].n - 1);
      run(sim, 8);
      for (const kind of due) expect(of(kind), kind).toBe(LIVES[kind].n);
    }
    sim.state.tick += 5 * day;
    run(sim, 5);
    expect(sim.state.animals).toHaveLength(ANIMAL_KINDS.reduce((n, k) => n + LIVES[k].n, 0));
    expect(sim.state.gone).toEqual([]);
  });

  it('never lets one turn up in sight, in a base, in the water or where it cannot leave', () => {
    // A base in the middle of the Pinewood, and the player at home.
    const sim = newGame({ seed: 2, area: 'island', peaceful: true });
    const site = { x: 72, y: 110, r: 5, ways: [[72, 118]] } as const;
    Object.assign(sim.state.player, { x: site.x + 0.5, y: site.y + 0.5 });
    const { walls } = settle(sim, site);
    expect(walls.length).toBeGreaterThan(15);
    // Where they would go if nobody were there: so that the rule is seen to do something.
    const { structures } = sim.state;
    let near = 0;
    for (const kind of ANIMAL_KINDS) {
      for (let i = 0; i < 400; i++) {
        const at = findHome(sim, kind)!;
        expect(at, kind).not.toBeNull();
        expect(Math.hypot(at.x - site.x, at.y - site.y)).toBeGreaterThan(DAY_SIGHT);
        expect(structures.every((s) => gapTo(s, at) >= ARRIVAL.base)).toBe(true);
        expect(groundAt(sim.area, at.x, at.y)).not.toBe(G.shallow);
        expect(sim.paths.mayReach(sim.area, at, sim.area.spawn, {})).toBe(true);
      }
    }
    // With the player far away it is the base alone that keeps them off.
    Object.assign(sim.state.player, sim.area.spawn);
    for (let i = 0; i < 4000; i++) {
      const at = findHome(sim, 'hare')!;
      expect(structures.every((s) => gapTo(s, at) >= ARRIVAL.base)).toBe(true);
      if (Math.hypot(at.x - site.x, at.y - site.y) < DAY_SIGHT) near++;
    }
    expect(near).toBeGreaterThan(50);
  });

  it('lets those far from the player rest, and wakes them when somebody comes', () => {
    const sim = newGame({ seed: 4, area: 'island' });
    sim.state.visits = null;
    const deer = sim.state.animals.find((an) => an.kind === 'deer')!;
    const before = JSON.stringify(sim.state.animals.filter((an) => away(sim, an) > ANIMAL_AI.awake + 5));
    const dice = JSON.stringify(sim.state.animals.filter((an) => away(sim, an) <= ANIMAL_AI.awake + 5).length);
    run(sim, 60);
    expect(JSON.stringify(sim.state.animals.filter((an) => away(sim, an) > ANIMAL_AI.awake + 5)), `${dice} near`).toBe(before);
    const was = { x: deer.x, y: deer.y };
    Object.assign(sim.state.player, sim.paths.find(sim.area, deer, sim.area.spawn, { limit: 1e6 })![17]!);
    run(sim, 60);
    expect(Math.hypot(deer.x - was.x, deer.y - was.y)).toBeGreaterThan(0.5);
  });

  it('keeps those that stroll about their home, on their own ground', () => {
    const sim = newGame({ seed: 6, area: 'island' });
    sim.state.visits = null;
    const tried = new Set<string>();
    for (const kind of ANIMAL_KINDS) {
      const an = sim.state.animals.find((o) => o.kind === kind)!;
      const from = { x: an.x, y: an.y };
      // Near enough to be awake, too far to be noticed.
      const p = sim.state.player;
      Object.assign(p, { x: an.x + 20, y: an.y + 5, hp: 1e9 });
      let far = 0;
      for (let i = 0; i < 120 * 30; i++) {
        Object.assign(p, { x: from.x + 24, y: from.y + 8, needs: { thirst: 100, warmth: 100, hunger: 100 } });
        run(sim, 1 / 30);
        far = Math.max(far, Math.hypot(an.x - from.x, an.y - from.y));
        if (kind !== 'boar' && groundAt(sim.area, an.x, an.y) === G.shallow) tried.add(kind);
      }
      expect(far, kind).toBeGreaterThan(1);
      expect(far, kind).toBeLessThan(ANIMAL_AI.home + 7);
    }
    // Only crabs go into the water.
    expect([...tried].filter((k) => k !== 'crab')).toEqual([]);
  });
});

describe('what they notice', () => {
  it('a deer lets somebody come nearer who walks quietly, and nearer still from behind', () => {
    const { wary, bolt } = ANIMALS.deer;
    const range = (noise: number, facing: number) => {
      const sim = field();
      const deer = put(sim, 'deer', 0, 0, facing);
      sim.state.player.noise = noise;
      let far = 0;
      for (let d = 0.5; d < 18; d += 0.1) {
        sim.state.player.x = deer.x + d;
        if (notices(sim, deer)) far = d;
      }
      return far;
    };
    const [still, quiet, walk, loud] = [0, PLAYER.noise.quiet, PLAYER.noise.walk, PLAYER.noise.run].map((n) => range(n, 0));
    expect([still, quiet, walk, loud].map((d) => Math.round(d!))).toEqual([wary.still, wary.quiet, wary.walk, wary.run]);
    expect(range(PLAYER.noise.walk, Math.PI)).toBeCloseTo(wary.walk * ANIMAL_AI.behind, 0);
    // A bow reaches 12 m: so a walk brings an archer near enough, and a run does not.
    expect(walk!).toBeLessThan(12);
    expect(loud!).toBeGreaterThan(12);
    expect(quiet!).toBeGreaterThan(bolt);
  });

  it('cannot see through a wall', () => {
    const sim = field();
    const deer = put(sim, 'deer', -4, 0, 0);
    sim.state.player.noise = PLAYER.noise.walk;
    expect(notices(sim, deer)).toBe(true);
    for (let y = -2; y <= 2; y++) raise(sim, 'wall', FIELD.x - 2, FIELD.y + y);
    sim.state.player.noise = PLAYER.noise.walk;
    expect(notices(sim, deer)).toBe(false);
  });

  it('a deer looks up first, goes on feeding if the player stops, and runs if they come on', () => {
    const at = (go: (s: Sim) => Partial<Input>) => {
      const sim = field();
      const deer = put(sim, 'deer', 12, 0, Math.PI);
      const t = until(sim, 5, () => deer.mode === 'alert', () => ({ move: { x: 0.8, y: 0 } }));
      expect(t).toBeGreaterThan(0);
      expect(heard(sim, 'animalAlert')).toEqual([expect.objectContaining({ id: deer.id, why: 'player' })]);
      // It stares at the player while it stands there.
      run(sim, 0.5, go);
      if (deer.mode === 'alert') expect(Math.abs(angleDiff(deer.facing, Math.PI))).toBeLessThan(0.2);
      run(sim, 4, go);
      return deer;
    };
    expect(at(() => ({})).mode).toBe('feed');
    expect(at(() => ({ move: { x: 0.8, y: 0 } })).mode).not.toBe('feed');
  });

  it('loses its nerve if somebody goes on moving about in its sight, though they come no nearer', () => {
    const lasts = (kind: 'crab' | 'hare' | 'deer', far: number) => {
      const sim = field();
      const an = put(sim, kind, far, 0, Math.PI);
      const { x, y } = sim.state.player;
      expect(far).toBeGreaterThan(ANIMALS[kind].bolt);
      expect(far).toBeLessThan(ANIMALS[kind].wary.walk);
      let t = 0;
      let alert = Infinity;
      for (; t < 10 && an.mode !== 'flee'; t += 1 / 30) {
        // On the spot, so that the distance has nothing to do with it.
        run(sim, 1 / 30, { move: { x: 0, y: Math.floor(t * 4) % 2 ? 0.8 : -0.8 } });
        Object.assign(sim.state.player, { x, y });
        if (an.mode === 'alert') alert = Math.min(alert, t);
      }
      expect(an.fright).toBe('player');
      return t - alert;
    };
    for (const [kind, far] of [['crab', 2.5], ['hare', 6], ['deer', 8]] as const) {
      const t = lasts(kind, far);
      expect(t, kind).toBeGreaterThan(ANIMALS[kind].nerve - 0.1);
      expect(t, kind).toBeLessThan(ANIMALS[kind].nerve + 3 * ANIMAL_AI.look);
    }
  });

  it('hares and deer outrun the player, a crab does not', () => {
    for (const [kind, gets] of [['hare', true], ['deer', true], ['crab', false]] as const) {
      const sim = field();
      const an = put(sim, kind, -2.2, 0, 0);
      sim.state.player.stamina = 100;
      let near = 99;
      run(sim, 1.6, () => {
        const d = away(sim, an);
        near = d;
        return { move: { x: (an.x - sim.state.player.x) / d, y: (an.y - sim.state.player.y) / d } };
      });
      if (gets) expect(near, kind).toBeGreaterThan(3);
      else expect(near, kind).toBeLessThan(1.2);
    }
  });

  it('they run from a noise that is close, look up at one farther off, and do not care about one they cannot hear', () => {
    const chop = (d: number) => {
      const sim = field();
      const deer = put(sim, 'deer', -d, 0, Math.PI);
      sim.state.noises = [{ kind: 'chop', x: sim.state.player.x, y: sim.state.player.y, radius: 12, of: 1 }];
      run(sim, 1 / 30);
      return { mode: deer.mode, bolts: heard(sim, 'animalBolt').map((e) => e.why) };
    };
    expect(chop(5)).toEqual({ mode: 'flee', bolts: ['noise'] });
    expect(chop(10).mode).toBe('alert');
    expect(chop(13).mode).toBe('feed');
  });

  it('they stare at one of the Kept, then run from it, and the first to go takes the others along', () => {
    const sim = field();
    const p = sim.state.player;
    const [deer, other] = [put(sim, 'deer', -9, 0, 0), put(sim, 'deer', -9, 3, 0)];
    const k = spawnKept(sim, 'watcher', p.x - 9, p.y - 12);
    // Nobody but the test moves it.
    const stand = (y: number) => Object.assign(k, { x: p.x - 9, y, vx: 0, vy: 0, mode: 'recover', until: 99 });
    stand(p.y - 12);
    let told = during(sim, 1, 'animalAlert');
    expect(told.map((e) => [e.id, e.why])).toContainEqual([deer.id, 'kept']);
    expect(deer.mode).toBe('alert');
    // Its head points at the danger, which is not where the player is.
    run(sim, 0.5);
    expect(Math.abs(angleDiff(deer.facing, -Math.PI / 2))).toBeLessThan(0.2);
    stand(p.y - 7);
    const bolts = during(sim, 0.5, 'animalBolt');
    // One warning for the whole herd.
    expect(bolts.map((e) => [e.id, e.why])).toEqual([[deer.id, 'kept']]);
    expect([deer.mode, other.mode]).toEqual(['flee', 'flee']);
    told = during(sim, 2, 'animalAlert');
    expect(Math.hypot(deer.x - k.x, deer.y - k.y)).toBeGreaterThan(ANIMALS.deer.fears);
  });

  it('one of the Kept that they only stare at does not make them blind to the player', () => {
    // From the review: with a Watcher about, one could walk up to any of them and touch it.
    const walkUp = (kind: AnimalKind, seed: number, keptAt: number | null, tilt: number) => {
      const sim = field(seed);
      const p = sim.state.player;
      const an = put(sim, kind, 8, 0, Math.PI);
      const k = keptAt === null ? null : spawnKept(sim, 'watcher', an.x, an.y + keptAt);
      const t = until(sim, 8, (s) => heard(s, 'animalBolt').length + heard(s, 'animalWindup').length > 0 || away(s, an) < 1.2, () => {
        if (k) Object.assign(k, { x: an.x, y: an.y + keptAt!, vx: 0, vy: 0, mode: 'recover', t: 0, until: 99 });
        return { move: { x: ((an.x - p.x) / away(sim, an)) * tilt, y: ((an.y - p.y) / away(sim, an)) * tilt } };
      });
      expect(t).toBeGreaterThan(0);
      return { d: away(sim, an), event: sim.events.find((e) => e.type === 'animalBolt' || e.type === 'animalWindup') };
    };
    for (const kind of ANIMAL_KINDS) {
      const { fears, stares, bolt } = ANIMALS[kind];
      for (const tilt of [0.45, 0.8, 1]) {
        const alone = walkUp(kind, 1, null, tilt);
        for (const keptAt of [fears + 0.3, (fears + stares) / 2, stares - 0.3]) {
          const { d, event } = walkUp(kind, 1, keptAt, tilt);
          const what = `${kind}, a Kept at ${keptAt} m, stick at ${tilt}`;
          expect(event, what).toMatchObject({ type: kind === 'boar' ? 'animalWindup' : 'animalBolt' });
          // Not from the Kept, but from the player or the sound of their feet.
          expect(event, what).not.toMatchObject({ why: 'kept' });
          // It may be sooner than without the Kept, and never later.
          expect(d, what).toBeGreaterThan(Math.min(alone.d, bolt || 5) - 0.3);
        }
      }
    }
  });

  it('nor does a Watcher that keeps near the player by itself', () => {
    for (const kind of ['hare', 'deer', 'boar'] as const) {
      for (let seed = 1; seed <= 15; seed++) {
        const sim = field(seed);
        const p = sim.state.player;
        sim.state.tick = 4500;
        const an = put(sim, kind, 10, (seed % 5) - 2, Math.PI);
        spawnKept(sim, 'watcher', p.x - 4 + (seed % 3) * 3, p.y + (seed % 2 ? 7 : -7));
        until(sim, 12, (s) => heard(s, 'animalBolt').length + heard(s, 'animalWindup').length > 0 || away(s, an) < 1.3, () => {
          p.hp = 100;
          return { move: { x: ((an.x - p.x) / away(sim, an)) * 0.8, y: ((an.y - p.y) / away(sim, an)) * 0.8 } };
        });
        expect(away(sim, an), `${kind} in game ${seed}`).toBeGreaterThan(kind === 'hare' ? 2 : 3);
      }
    }
  });

  it('they stare at whichever is nearer, a Kept or the player', () => {
    for (const [keptAt, playerAt, nearer] of [[12, 8, 'player'], [9.5, 9.9, 'kept']] as const) {
      const sim = field();
      const p = sim.state.player;
      const deer = put(sim, 'deer', -playerAt, 0, Math.PI / 4);
      const k = spawnKept(sim, 'watcher', deer.x, deer.y - keptAt);
      // The player walks to and fro, so that it notices them all the time.
      run(sim, 1, (s) => {
        Object.assign(k, { x: deer.x, y: deer.y - keptAt, vx: 0, vy: 0, mode: 'recover', t: 0, until: 99 });
        return { move: { x: 0, y: s.state.tick % 10 < 5 ? 0.8 : -0.8 } };
      });
      expect(deer).toMatchObject({ mode: 'alert', fright: nearer });
      const at = nearer === 'player' ? p : k;
      expect(Math.abs(angleDiff(deer.facing, Math.atan2(at.y - deer.y, at.x - deer.x)))).toBeLessThan(0.2);
    }
  });

  it('every kind runs from the Kept, also a boar', () => {
    for (const kind of ANIMAL_KINDS) {
      const sim = field();
      const an = put(sim, kind, -10, 0, 0);
      spawnKept(sim, 'watcher', an.x - 2, an.y);
      expect(during(sim, 0.5, 'animalBolt').map((e) => e.why), kind).toEqual(['kept']);
    }
  });
});

describe('the boar', () => {
  const f = ANIMALS.boar.fights!;

  it('has the numbers of the design and gives time to react', () => {
    expect([ANIMALS.boar.hp, f.damage, f.within]).toEqual([60, 16, 5]);
    expect(f.windup).toBeGreaterThanOrEqual(0.45);
    // After it has chosen its line there is still time for a slow thumb.
    expect(f.windup - f.aims + 1 / f.speed).toBeGreaterThan(0.45);
    // It is over before it can be anywhere else than in front of the player, and open for at least one blow.
    expect(f.recover).toBeGreaterThan(0.9);
  });

  it('stares at somebody at eight metres, and charges whoever comes within five or hurts it', () => {
    const sim = field();
    const boar = put(sim, 'boar', -8, 0, 0);
    sim.state.player.noise = 4;
    expect(during(sim, 3, 'animalWindup', { move: { x: 0, y: 0 } })).toEqual([]);
    sim.state.player.x = boar.x + f.within - 0.1;
    expect(during(sim, 0.5, 'animalWindup')).toHaveLength(1);

    const shot = field();
    const far = put(shot, 'boar', -11, 0, 0);
    expect(during(shot, 1, 'animalWindup')).toEqual([]);
    hurtAnimal(shot, far, 10, -1, 0);
    expect(during(shot, 3, 'animalCharge')).not.toEqual([]);
  });

  it('charges somebody who comes running as well, without running off first', () => {
    for (let seed = 1; seed <= 10; seed++) {
      const sim = field(seed);
      const boar = put(sim, 'boar', -9, (seed % 5) - 2, 0);
      const p = sim.state.player;
      const bolts: SimEvent[] = [];
      const t = until(sim, 4, (s) => heard(s, 'animalWindup').length > 0, (s) => {
        bolts.push(...heard(s, 'animalBolt'));
        return { move: { x: (boar.x - p.x) / away(s, boar), y: (boar.y - p.y) / away(s, boar) } };
      });
      expect(t, `game ${seed}`).toBeGreaterThan(0);
      expect(bolts).toEqual([]);
    }
  });

  it('pants for as long as the design says after a hit, and after a miss', () => {
    for (const dodge of [false, true]) {
      const sim = field();
      const boar = put(sim, 'boar', -4.5, 0, 0);
      until(sim, 3, () => boar.mode === 'charge');
      if (dodge) sim.state.player.y += 3;
      const stops = during(sim, 1.2, 'animalStop');
      expect(stops.map((e) => e.at)).toEqual([dodge ? null : 'player']);
      expect(boar).toMatchObject({ mode: 'recover', until: f.recover });
      expect(until(sim, 3, () => boar.mode !== 'recover') + boar.t).toBeLessThanOrEqual(f.recover + 0.05);
    }
    expect(f.recover).toBe(1.05);
  });

  it('winds up, runs in a straight line, hits once, and then stands there open', () => {
    const sim = field();
    const boar = put(sim, 'boar', -4.5, 0, 0);
    const p = sim.state.player;
    expect(until(sim, 1, () => boar.mode === 'strike')).toBeGreaterThanOrEqual(0);
    expect(until(sim, 2, () => boar.mode === 'charge')).toBeCloseTo(f.windup, 1);
    const line = boar.facing;
    const lines = new Set<number>();
    until(sim, 2, () => {
      if (boar.mode === 'charge') lines.add(boar.facing);
      return boar.mode !== 'charge';
    });
    expect([...lines]).toEqual([line]);
    expect(100 - p.hp).toBeCloseTo(16, 5);
    expect(boar.mode).toBe('recover');
    // Half as much again, as for one of the Kept that has struck.
    hurtAnimal(sim, boar, 10, 0, 0);
    expect(boar.hp).toBe(45);
    // With its head down hardly anything gets through.
    boar.mode = 'strike';
    hurtAnimal(sim, boar, 10, 0, 0);
    expect(boar.hp).toBeCloseTo(41.5, 5);
  });

  it('misses whoever presses Dodge while the button is lit, without a direction, however late', () => {
    for (const wait of [0, 0.1, 0.2, 0.3, 0.4, 0.5]) {
      for (const [dx, dy] of [[-4.5, 0], [-2, 0], [-3, 2], [0, 4], [-1.4, -1]] as const) {
        const sim = field();
        const boar = put(sim, 'boar', dx, dy, Math.atan2(-dy, -dx));
        let lit = -1;
        let pressed = false;
        let hit = false;
        for (let i = 0; i < 90 && boar.mode !== 'recover'; i++) {
          if (incoming(sim, true) !== null && lit < 0) lit = i;
          const press: boolean = lit >= 0 && !pressed && i - lit >= wait * 30;
          pressed ||= press;
          run(sim, 1 / 30, { dodge: press });
          hit ||= heard(sim, 'playerHurt').length > 0;
        }
        expect(lit, 'the button lights up').toBeGreaterThan(0);
        // Right in front of its snout there is less time than from farther off.
        const time = f.windup - f.aims + Math.max(0, Math.hypot(dx, dy) - ANIMALS.boar.radius - PLAYER.radius - f.touch) / f.speed;
        if (wait < time - 1 / 15) expect(hit, `from ${dx}, ${dy} after ${wait} s of ${time.toFixed(2)}`).toBe(false);
      }
    }
  });

  it('calls for no dodge before it has chosen its line, nor when it runs past', () => {
    const sim = field();
    const boar = put(sim, 'boar', -4, 0, 0);
    until(sim, 1, () => boar.mode === 'strike');
    expect(incoming(sim)).toBeNull();
    until(sim, 1, () => boar.t > f.aims + 0.05);
    expect(incoming(sim)).not.toBeNull();
    sim.state.player.y += 3;
    expect(incoming(sim)).toBeNull();
  });

  it('dodges to the free side if a trunk is in the way of the other', () => {
    const sim = field();
    const p = sim.state.player;
    const boar = put(sim, 'boar', -4, -0.1, 0);
    Object.assign(boar, { mode: 'strike', t: f.aims + 0.1, facing: 0, angry: 9 });
    const free = incoming(sim)!;
    // Away from `free` is where the dodge goes: to the south, on its own side.
    expect(-Math.sin(free)).toBeCloseTo(1, 5);
    for (let x = -2; x <= 2; x++) raise(sim, 'wall', FIELD.x + x, FIELD.y + 1);
    expect(-Math.sin(incoming(sim)!)).toBeCloseTo(-1, 5);
    expect(p.y).toBe(FIELD.y + 0.5);
  });

  /** One that has chosen its line, along the x axis, and a player who presses Dodge at once and does nothing else. Returns the health that this costs. */
  function rolls(sim: Sim, dx: number, dy: number): number {
    Object.assign(put(sim, 'boar', dx, dy), { mode: 'strike', t: f.aims + 0.1, facing: 0, angry: 9 });
    expect(incoming(sim)).not.toBeNull();
    run(sim, 1 / 30, { dodge: true });
    expect(sim.state.player.dodge).not.toBeNull();
    run(sim, 1.2);
    return 100 - sim.state.player.hp;
  }

  // Straight aside there is less than 2 m of room, and more only along the line that it comes on. An arm that is up at the other end of the field must not change that.
  it.each([['nobody else about', []], ['an arm up far away', [12]], ['two arms up, just out of reach', [6, 6.5]]] as const)('is dodged to the open side of a lane and not along it, with %s', (_, arms) => {
    for (const side of [1, -1]) for (const dx of [-2.5, -3.5, -4.5]) for (const dy of [0, -0.2]) {
      const sim = field();
      // Two tiles wide, with the player beside one of the walls.
      for (let x = -4; x <= 4; x++) for (const y of [side, -2 * side]) raise(sim, 'wall', FIELD.x + x, FIELD.y + y);
      const p = sim.state.player;
      for (const d of arms) Object.assign(spawnKept(sim, 'watcher', p.x + d, p.y), { mode: 'strike', t: 0, facing: Math.PI });
      expect(rolls(sim, dx, dy * side), `from ${dx}, ${dy * side}`).toBe(0);
      expect((p.y - FIELD.y - 0.5) * side).toBeLessThan(-1);
    }
  });

  it('is dodged together with the arm of a Kept that is up on the other side', () => {
    for (const [dx, dy] of [[-3, 0], [-4, 0.2], [-4, -0.2]] as const) {
      const sim = field();
      const p = sim.state.player;
      // Straight away from the arm would be straight into the boar.
      const k = Object.assign(spawnKept(sim, 'watcher', p.x + 1.4, p.y), { mode: 'strike', t: 0.2, facing: Math.PI });
      expect(rolls(sim, dx, dy), `from ${dx}, ${dy}`).toBe(0);
      expect(k.mode).not.toBe('strike');
    }
  });

  it('is stunned by a wall, never hurts it, and leaves a player behind walls alone before long', () => {
    const sim = field(2);
    const p = sim.state.player;
    const base = camp(sim, FIELD.x + 2, FIELD.y - 6);
    expect(base.length).toBeGreaterThan(40);
    standAt(sim, FIELD.x + 1.5, FIELD.y - 3.5);
    const hp = base.map((s) => s.hp);
    const boar = put(sim, 'boar', 0.5, 6.4, -Math.PI / 2);
    hurtAnimal(sim, boar, 1, 0, 0);
    let longest = 0;
    let angry = 0;
    const stops: string[] = [];
    run(sim, 40, () => {
      angry = boar.angry > 0 ? angry + 1 / 30 : 0;
      longest = Math.max(longest, angry);
      stops.push(...heard(sim, 'animalStop').map((e) => String(e.at)));
      return {};
    });
    expect(p.hp).toBe(100);
    expect(base.map((s) => s.hp)).toEqual(hp);
    expect(sim.state.structures).toHaveLength(base.length);
    expect(longest).toBeLessThan(f.angry + 0.1);
    expect(away(sim, boar)).toBeGreaterThan(6);
    expect(Math.abs(boar.x - FIELD.x - 2.5) < 6 && Math.abs(boar.y - FIELD.y + 5.5) < 6, 'it got in').toBe(false);
  });

  it('gives up at once on somebody whom it cannot get to at all', () => {
    const sim = field();
    for (let i = -2; i <= 2; i++) for (const [x, y] of [[i, -2], [i, 2], [-2, i], [2, i]] as const) tryRaise(sim, 'wall', FIELD.x - 5 + x, FIELD.y + y);
    const boar = put(sim, 'boar', -5);
    hurtAnimal(sim, boar, 1, 0, 0);
    run(sim, f.angry / 2);
    expect(boar.angry).toBe(0);
    expect(heard(sim, 'animalWindup')).toEqual([]);
  });

  describe('gives up on somebody whom it sees and cannot get to', () => {
    /** What it does in a minute while the player just stands there. */
    const minute = (sim: Sim, boar: Animal) => {
      let changes = 0;
      let angry = 0;
      let near = 0;
      let was = boar.mode;
      const p = sim.state.player;
      run(sim, 60, () => {
        Object.assign(p, { hp: 100, needs: { thirst: 100, warmth: 100, hunger: 100 } });
        if (boar.mode !== was) changes++;
        was = boar.mode;
        if (boar.angry > 0) angry += 1 / 30;
        if (away(sim, boar) < f.within) near += 1 / 30;
        expect(heard(sim, 'animalWindup')).toEqual([]);
        return {};
      });
      return { changes, angry, near };
    };

    it('up on a ledge', () => {
      // From the review: it went back and forth between hunting and fleeing 198 times in a minute, on one spot.
      const sim = newGame({ seed: 1, area: 'island', peaceful: true });
      sim.state.tick = 4500;
      standAt(sim, 179.5, 79.5);
      const boar = Object.assign(spawnAnimal(sim, 'boar', 179.5, 82.5), { until: 999 });
      expect(notices(sim, boar), 'it has a clear view').toBe(true);
      expect(until(sim, 1, () => boar.angry > 0), 'it is provoked').toBeGreaterThanOrEqual(0);
      const { changes, angry, near } = minute(sim, boar);
      expect(changes).toBeLessThan(15);
      expect(angry).toBeLessThan(3 * (f.seeks + 0.5));
      expect(near).toBeLessThan(15);
    });

    it('behind things that one can see over', () => {
      const sim = field();
      for (let i = -2; i <= 2; i++) for (const [x, y] of [[i, -2], [i, 2], [-2, i], [2, i]] as const) tryRaise(sim, 'workbench', FIELD.x + x, FIELD.y + y);
      expect(sim.paths.mayReach(sim.area, { x: FIELD.x - 4, y: FIELD.y + 0.5 }, sim.state.player, {}), 'the ring is closed').toBe(false);
      const boar = put(sim, 'boar', -4.5);
      expect(notices(sim, boar), 'it has a clear view').toBe(true);
      expect(until(sim, 1, () => boar.angry > 0), 'it is provoked').toBeGreaterThanOrEqual(0);
      const { changes, angry, near } = minute(sim, boar);
      expect(changes).toBeLessThan(15);
      expect(angry).toBeLessThan(3 * (f.seeks + 0.5));
      expect(near).toBeLessThan(15);
    });

    it('but only until they come to where it can charge, or hurt it', () => {
      const given = () => {
        const sim = field();
        for (let y = -2; y <= 2; y++) raise(sim, 'workbench', FIELD.x - 2, FIELD.y + y);
        const boar = put(sim, 'boar', -4.5);
        Object.assign(boar, { spares: f.spares });
        run(sim, 2);
        expect(boar.angry, 'it leaves them alone').toBe(0);
        return { sim, boar };
      };
      const { sim, boar } = given();
      Object.assign(sim.state.player, { x: boar.x, y: boar.y + 4 });
      expect(during(sim, 1.5, 'animalWindup')).toHaveLength(1);
      const hurt = given();
      hurtAnimal(hurt.sim, hurt.boar, 1, 0, 0);
      expect(hurt.boar.angry).toBe(f.angry);
      // In the open it begins at once when somebody comes near, as if nothing had been.
      expect(hurt.boar.mode).toBe('hunt');
    });

    it('and still finds its way round a few trunks', () => {
      const sim = newGame({ seed: 1, area: 'island', peaceful: true });
      const { area } = sim;
      const p = sim.state.player;
      const all = area.nodes.filter((n) => n.kind === 'pine' && regionAt(area, n.x, n.y) === 'pinewood').filter((n, i) => {
        const free = (x: number) => sim.paths.open(area, Math.floor(x), Math.floor(n.y)) && !sim.nodeOn(area, Math.floor(n.y) * area.w + Math.floor(x));
        return i % 7 === 0 && [-3, -2, -1, 1, 2, 3].every((d) => free(n.x + d));
      }).slice(0, 30);
      expect(all.length).toBeGreaterThan(20);
      let got = 0;
      for (const n of all) {
        sim.state.animals = [];
        sim.state.blowAt = 0;
        standAt(sim, n.x - 2.5, n.y);
        const boar = spawnAnimal(sim, 'boar', n.x + 2.5, n.y);
        hurtAnimal(sim, boar, 1, 0, 0);
        if (until(sim, 6, (s) => heard(s, 'animalWindup').length > 0) >= 0) got++;
        p.hp = 100;
      }
      expect(got / all.length).toBeGreaterThan(0.8);
    });
  });

  it('runs into a wall between it and the player, and pants for longer there', () => {
    const sim = field();
    const boar = put(sim, 'boar', -4.5, 0, 0);
    until(sim, 1, () => boar.mode === 'strike');
    // The player closes a gate, so to speak.
    until(sim, 2, () => boar.t > f.aims);
    for (let y = -2; y <= 2; y++) raise(sim, 'wall', FIELD.x - 2, FIELD.y + y);
    const stops = during(sim, 2, 'animalStop');
    expect(stops.map((e) => e.at)).toEqual(['wall']);
    expect(boar.until).toBe(f.stunned);
    expect(sim.state.player.hp).toBe(100);
    expect(sim.state.structures.every((s) => s.hp === STRUCTURES.wall.hp)).toBe(true);
  });

  it('leaves room for a dodge after a blow of the Kept, and they after its charge', () => {
    const sim = field();
    const boar = put(sim, 'boar', -4, 0, 0);
    sim.state.blowAt = sim.state.tick + 45;
    expect(until(sim, 6, () => boar.mode === 'charge')).toBeGreaterThan(0);
    const lands = until(sim, 2, (s) => heard(s, 'playerHurt').length > 0);
    expect(lands).toBeGreaterThan(0);
    // The blow of the Kept would have landed after a second and a half.
    expect(sim.state.tick / 30).toBeGreaterThanOrEqual(1.5 + PACK.blowGap - 0.1);
    // What it has announced is what the Kept go by.
    expect(Math.abs(sim.state.blowAt - sim.state.tick)).toBeLessThan(6);
  });

  it('can be beaten by somebody who knows what it does, and is a danger to somebody who does not', () => {
    let lost = 0;
    let killed = 0;
    let bitten = 0;
    for (let seed = 1; seed <= 12; seed++) {
      const fight = (play: (s: Sim) => Partial<Input>, max: number) => {
        const sim = field(seed);
        const p = sim.state.player;
        p.pack.push({ item: 'club', n: 1 });
        p.weapon = 'club';
        const boar = put(sim, 'boar', -4.5, 0, 0);
        until(sim, max, () => boar.mode === 'down' || p.defeated, play);
        return { hp: p.hp, dead: boar.mode === 'down' };
      };
      const good = fight(matador(seed), 60);
      lost += 100 - Math.max(0, good.hp);
      if (good.dead) killed++;
      // Hits out as soon as it can and never dodges.
      const bad = fight((s) => ({ action: pickTarget(s)?.verb === 'attack' && s.state.tick % 20 < 10 }), 60);
      bitten += 100 - Math.max(0, bad.hp);
    }
    console.log(`boar with a club: ${killed} of 12 won, ${(lost / 12).toFixed(0)} health lost with dodging, ${(bitten / 12).toFixed(0)} without`);
    expect(killed).toBe(12);
    expect(lost / 12).toBeLessThan(12);
    expect(bitten / 12).toBeGreaterThan(20);
  });

  it('lets go of somebody who runs after having been hit', () => {
    const sim = field();
    const boar = put(sim, 'boar', -4, 0, 0);
    until(sim, 3, (s) => heard(s, 'playerHurt').length > 0);
    expect(during(sim, 12, 'animalWindup', (s) => ({ move: { x: s.state.player.x > boar.x ? 1 : -1, y: 0 } }))).toEqual([]);
    // Some of it has healed since.
    expect(sim.state.player.hp).toBeGreaterThanOrEqual(84);
  });

  it('keeps the player from lying down while it is after them, and has forgotten it by the morning', () => {
    const sim = field();
    const shelter = raise(sim, 'shelter', FIELD.x + 2, FIELD.y - 1);
    sim.state.tick = Math.round((TIME.nightStarts - TIME.start) * 30);
    const boar = put(sim, 'boar', -9);
    const hare = put(sim, 'hare', -9, 4);
    expect(sleepProblem(sim)).toBeNull();
    hurtAnimal(sim, boar, 5, 1, 0);
    expect(sleepProblem(sim)).toBe('enemyNear');
    sleep(sim, shelter);
    expect(heard(sim, 'refused')).toHaveLength(1);
    // One that has lost interest is no reason to stay awake.
    Object.assign(boar, { angry: 0, mode: 'alert', nerve: 1 });
    hurtAnimal(sim, hare, 99, 1, 0);
    sleep(sim, shelter);
    expect(heard(sim, 'woke')).toHaveLength(1);
    expect(sim.state.animals).toEqual([boar]);
    expect(boar).toMatchObject({ mode: 'feed', angry: 0, nerve: 0 });
  });

  it('a player who dies of it is told so', () => {
    const sim = field();
    put(sim, 'boar', -4, 0, 0);
    sim.state.player.hp = 10;
    until(sim, 4, (s) => s.state.player.defeated);
    expect(sim.state.player.cause).toBe('boar');
  });
});

describe('hunting', () => {
  it('every kind gives what the recipes need, and a snare as much as the hare that it catches', () => {
    const gives = Object.fromEntries(ANIMAL_KINDS.map((k) => [k, Object.fromEntries(ANIMALS[k].drops.map((d) => [d.item, d.n]))]));
    expect(gives).toEqual({ crab: { rawMeat: 1 }, hare: { rawMeat: 2 }, deer: { hide: 2, rawMeat: 2 }, boar: { hide: 2, rawMeat: 3 } });
    expect([{ item: SNARE.item, n: SNARE.n }]).toEqual(ANIMALS.hare.drops);
    for (const kind of ANIMAL_KINDS) {
      const sim = field();
      const an = put(sim, kind, -3);
      hurtAnimal(sim, an, 999, 1, 0);
      expect(sim.events.at(-1)).toMatchObject({ type: 'animalHit', kind, dead: true });
      expect(Object.fromEntries(sim.state.drops.map((d) => [d.item, d.n]))).toEqual(gives[kind]);
      // It takes a moment to fall, and does not give the same twice.
      hurtAnimal(sim, an, 999, 1, 0);
      run(sim, 1);
      sim.state.player.x -= 3;
      run(sim, 1);
      for (const d of ANIMALS[kind].drops) expect(count(sim.state.player.pack, d.item), kind).toBe(d.n);
    }
  });

  it('an arrow kills a hare. A deer that did not notice takes one and then limps, slower than the player runs', () => {
    const shoot = (kind: AnimalKind) => {
      const sim = field();
      const p = sim.state.player;
      p.pack.push({ item: 'bow', n: 1 }, { item: 'arrow', n: 5 });
      p.weapon = 'bow';
      p.facing = Math.PI;
      const an = put(sim, kind, -9, 0, Math.PI);
      until(sim, 3, () => heard(sim, 'animalHit').length > 0, () => ({ action: true }));
      return { sim, an };
    };
    expect(shoot('hare').an.mode).toBe('down');
    const { sim, an } = shoot('deer');
    expect(an.hp).toBeGreaterThan(0);
    expect(an.hp).toBeLessThan(ANIMALS.deer.hp / 2);
    run(sim, 0.8);
    expect(an.mode).toBe('flee');
    const v = Math.hypot(an.vx, an.vy);
    expect(v).toBeGreaterThan(PLAYER.walkSpeed);
    expect(v).toBeLessThan(PLAYER.runSpeed);
  });

  /** A hunt on the island as a player would find it: somewhere in the region, some way from the next one. */
  function hunt(kind: AnimalKind, weapon: 'bow' | 'spear' | 'club', seed: number, creep = true) {
    const sim = newGame({ seed, area: 'island', peaceful: true });
    populate(sim);
    const p = sim.state.player;
    const an = sim.state.animals.find((o) => o.kind === kind)!;
    const way = sim.paths.find(sim.area, an, sim.area.spawn, { limit: 1e6 })!;
    standAt(sim, way[22]!.x, way[22]!.y);
    p.weapon = weapon;
    p.pack.push({ item: weapon, n: 1 }, { item: 'arrow', n: 10 });
    const h = new Hunter(sim, kind, seed, creep);
    return { sim, h, got: h.hunt(240) };
  }

  it('a sensible hunter with a bow gets a deer nearly every time, with a few arrows, and its hide', () => {
    const all = [1, 2, 3, 4, 5, 6, 7, 8].map((seed) => hunt('deer', 'bow', seed));
    console.log(`deer with a bow: ${all.map(({ h, got }) => `${got ? h.seconds.toFixed(0) + ' s' : 'no'} ${h.hits}/${h.shots}`).join(', ')}`);
    expect(all.filter((a) => a.got).length).toBeGreaterThanOrEqual(7);
    for (const { sim, h } of all.filter((a) => a.got)) {
      expect(h.shots).toBeLessThanOrEqual(8);
      expect(sim.state.drops.filter((d) => d.item === 'hide').reduce((n, d) => n + d.n, 0)).toBeGreaterThanOrEqual(2);
    }
  });

  it('and hares with a bow, and crabs with a club', () => {
    for (const [kind, weapon] of [['hare', 'bow'], ['crab', 'club']] as const) {
      const all = [1, 2, 3, 4, 5].map((seed) => hunt(kind, weapon, seed));
      console.log(`${kind} with a ${weapon}: ${all.map(({ h, got }) => (got ? h.seconds.toFixed(0) + ' s' : 'no')).join(', ')}`);
      expect(all.filter((a) => a.got).length, kind).toBeGreaterThanOrEqual(4);
    }
  });

  it('the others hear one being hit, and not an arrow that misses', () => {
    const sim = field();
    const p = sim.state.player;
    const other = put(sim, 'deer', -6, 5, Math.PI);
    const shoot = () => sim.state.arrows.push({ id: sim.id(), area: 'test', x: p.x - 2, y: p.y, prevX: p.x, prevY: p.y, vx: -18, vy: 0, left: 0.4, damage: 26 });
    shoot();
    run(sim, 1);
    expect(sim.state.arrows).toEqual([]);
    expect(other.mode).toBe('feed');
    const hare = put(sim, 'hare', -6, 0, Math.PI);
    shoot();
    run(sim, 0.5);
    expect([hare.mode, other.mode]).toEqual(['down', 'flee']);
  });
});

describe('what the button makes of them', () => {
  const archer = (seed = 1) => {
    const sim = newGame({ seed, peaceful: true });
    sim.state.player.pack.push({ item: 'bow', n: 1 }, { item: 'arrow', n: 5 });
    sim.state.player.weapon = 'bow';
    return sim;
  };

  it('is on an animal that the player faces, and on the tree beside them if they face that', () => {
    const sim = archer();
    const { area } = sim;
    const p = sim.state.player;
    // A tree with open ground on the other side.
    const lane = area.nodes.filter((n) => n.kind === 'pine').find((n) => {
      const x = Math.floor(n.x) + 1.5;
      const y = Math.floor(n.y) + 0.5;
      if (![0, 1, 2, 3, 4, 5].every((d) => sim.paths.open(area, Math.floor(x) + d, Math.floor(y)))) return false;
      standAt(sim, x, y, 0);
      const deer = put(sim, 'deer', 5);
      const t = pickTarget(sim);
      sim.state.animals = sim.state.animals.filter((o) => o !== deer);
      return t?.verb === 'attack';
    })!;
    expect(lane).toBeDefined();
    const deer = put(sim, 'deer', 5);
    p.facing = 0;
    expect(pickTarget(sim)).toMatchObject({ verb: 'attack', foe: { id: deer.id } });
    p.facing = Math.PI;
    p.aim = null;
    expect(pickTarget(sim)).toMatchObject({ verb: 'chop' });
    // An angry boar comes before everything.
    Object.assign(deer, { kind: 'boar', mode: 'hunt', angry: 5 });
    expect(pickTarget(sim)).toMatchObject({ verb: 'attack', foe: { id: deer.id } });
  });

  it('does not offer one that is hidden or dark, nor a dead one', () => {
    const sim = bare(archer());
    standAt(sim, FIELD.x + 0.5, FIELD.y + 0.5, 0);
    const deer = put(sim, 'deer', 8);
    expect(pickTarget(sim)?.verb).toBe('attack');
    sim.state.tick = TIME.day * 30 - 30 * 60;
    expect(pickTarget(sim)).toBeNull();
    sim.state.tick = 150 * 30;
    expect(pickTarget(sim)?.verb).toBe('attack');
    hurtAnimal(sim, deer, 999, 1, 0);
    expect(pickTarget(sim)?.verb).not.toBe('attack');
  });

  it('names an animal in a form that can be saved', () => {
    const sim = bare(archer());
    standAt(sim, FIELD.x + 0.5, FIELD.y + 0.5, 0);
    const deer = put(sim, 'deer', 8);
    run(sim, 1 / 30);
    expect(sim.state.player.aim).toEqual({ on: 'animal', id: deer.id });
  });
});

it('a game with animals goes on after loading exactly as it would have', () => {
  const sim = newGame({ seed: 11, area: 'island' });
  const next = scriptedInputs(11);
  const p = sim.state.player;
  const near = sim.state.animals.find((an) => an.kind === 'boar')!;
  Object.assign(p, { x: near.x + 3, y: near.y });
  for (let i = 0; i < 300; i++) sim.step(next());
  expect(sim.state.animals.some((an) => an.mode !== 'feed')).toBe(true);
  const copy = new Sim(cloneState(sim.state));
  const both = scriptedInputs(12);
  for (let i = 0; i < 600; i++) {
    const input = both();
    sim.step(input);
    copy.step(input);
    if (i % 50 === 0) expect(hashState(copy.state)).toBe(hashState(sim.state));
  }
});

it('nothing closes around an animal, and nothing grows back on one', () => {
  const sim = field();
  const hare = put(sim, 'hare', 4, 0, 0);
  hare.fright = 'noise';
  const wall = raise(sim, 'wall', Math.floor(hare.x), Math.floor(hare.y));
  expect(wall.solid).toBe(false);
  Object.assign(hare, { x: hare.x + 3 });
  run(sim, 1 / 30);
  expect(wall.solid).toBe(true);
  // A pine is due again where a deer stands.
  const n = sim.area.nodes.find((o) => o.kind === 'pine')!;
  const deer = Object.assign(spawnAnimal(sim, 'deer', n.x + 0.6, n.y), { until: 999 });
  sim.nodeChange('test', n.tile).back = sim.state.tick + 1;
  Object.assign(sim.state.player, { x: n.x + 25, y: n.y });
  run(sim, 2.2);
  expect(sim.nodeOn(sim.area, n.tile)).toBeNull();
  deer.x += 6;
  run(sim, 2.2);
  expect(sim.nodeOn(sim.area, n.tile)).not.toBeNull();
});

it('uses the reach of the dodge that the button is made for', () => {
  // Three metres to the side is more than the two bodies are wide, so one dodge is always enough.
  expect(DODGE.distance).toBeGreaterThan(ANIMALS.boar.radius + PLAYER.radius + ANIMALS.boar.fights!.touch + 1);
  expect(KEPT_AI.goneAt).toBeLessThan(ANIMAL_AI.awake);
});
