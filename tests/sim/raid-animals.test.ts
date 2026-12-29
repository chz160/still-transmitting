import { describe, expect, it } from 'vitest';
import { AnimalSigns } from '../../src/audio/animalSigns.ts';
import { ANIMALS, type AnimalKind } from '../../src/data/animals.ts';
import { ATTENTION, OMENS, type Stage } from '../../src/data/attention.ts';
import { KEPT } from '../../src/data/enemies.ts';
import { SITES } from '../../src/data/island.ts';
import { TIME } from '../../src/data/light.ts';
import { TICK_RATE } from '../../src/data/tuning.ts';
import { newGame } from '../../src/sim/newGame.ts';
import type { Sim } from '../../src/sim/sim.ts';
import { hurtAnimal, spawnAnimal } from '../../src/sim/systems/animals.ts';
import { hushed, turnOf } from '../../src/sim/systems/attention.ts';
import { spawnKept } from '../../src/sim/systems/kept.ts';
import { dayNumber, dayTime } from '../../src/sim/systems/time.ts';
import type { Animal, SimEvent } from '../../src/sim/types.ts';
import { FIELD, bare, standAt } from '../helpers/build.ts';
import { matador } from '../helpers/hunter.ts';
import { run, until } from '../helpers/inputs.ts';
import { evening, untilThen } from '../helpers/night.ts';

/** Where the animals of #26 and the attention of #18 meet. */

/** Puts so many of a kind on open ground all around the base. The others of the island go, so that only these are looked at. */
function around(sim: Sim, kind: AnimalKind, n: number, r: number): Animal[] {
  sim.state.animals = [];
  const home = sim.home!;
  const all: Animal[] = [];
  for (let i = 0; i < 400 && all.length < n; i++) {
    const ang = i * 2.39996;
    const at = { x: Math.floor(home.x + Math.cos(ang) * (r + (i % 5))) + 0.5, y: Math.floor(home.y + Math.sin(ang) * (r + (i % 5))) + 0.5 };
    if (!sim.paths.open(sim.area, Math.floor(at.x), Math.floor(at.y)) || !sim.paths.canLeave(sim.area, Math.floor(at.x), Math.floor(at.y)) || all.some((o) => Math.hypot(o.x - at.x, o.y - at.y) < 1.5)) continue;
    if (sim.area.nodeAt[Math.floor(at.y) * sim.area.w + Math.floor(at.x)]! >= 0) continue;
    all.push(spawnAnimal(sim, kind, at.x, at.y));
  }
  return all;
}

const VOICES: ReadonlySet<SimEvent['type']> = new Set(['animalAlert', 'animalBolt']);

/** From the last second of the day to the next dawn, and what can be heard of the animals in it. */
function nightWith(stage: Stage, kind: AnimalKind, { site = 1, n = 6, r = 11, each = (_: Sim) => {} } = {}) {
  const sim = evening(stage, { site, value: stage === 'raid' ? 92 : undefined });
  const all = around(sim, kind, n, r);
  const signs = new AnimalSigns();
  let peace = 0;
  let voices = 0;
  const events: SimEvent[] = [];
  untilThen(sim, (s) => {
    // The tick in which it gets dark still belongs to the day.
    if (dayTime(s) >= TIME.duskStarts + 0.1 && dayNumber(s) === 4) {
      if (signs.step(s)) peace++;
      voices += s.events.filter((e) => VOICES.has(e.type)).length;
      events.push(...s.events);
      each(s);
    }
    return dayNumber(s) === 5;
  });
  return { sim, all, peace, voices, events, signs };
}

describe('the hush before and during a raid', () => {
  it('silences animals from dusk to dawn, those at their food and those that run, and on other nights it does not', () => {
    for (const kind of ['hare', 'deer'] as const) {
      const other = nightWith('watch', kind);
      expect(other.peace, `${kind} on a quiet night`).toBeGreaterThan(3);
      const raid = nightWith('raid', kind);
      expect(raid.events.some((e) => e.type === 'raid')).toBe(true);
      expect(raid.peace, `${kind}, sounds of peace`).toBe(0);
      expect(raid.voices, `${kind}, alarms and small feet`).toBe(0);
      // Some of them have run from the raiders all the same.
      expect(raid.all.some((an) => an.fright === 'kept'), kind).toBe(true);
    }
  });

  it('leaves the warnings of a boar to somebody who walks up to it, because they may be hurt', () => {
    const sim = evening('raid', { value: 92 });
    untilThen(sim, (s) => s.state.attention.raid !== null);
    const p = sim.state.player;
    sim.state.animals = [];
    sim.state.structures = [];
    sim.base.refresh();
    const boar = spawnAnimal(sim, 'boar', p.x + 8, p.y);
    const all: SimEvent[] = [];
    // It is dark by now and it lies low, but it has noticed them.
    p.noise = 4;
    for (let i = 0; i < 20; i++) {
      sim.step({ move: { x: 0.6, y: 0 }, action: false, dodge: false, quick: false, commands: [] });
      all.push(...sim.events);
    }
    expect(all.filter((e) => e.type === 'animalAlert')).toMatchObject([{ kind: 'boar', why: 'player' }]);
    boar.mode = 'feed';
    Object.assign(boar, { x: p.x + 4, y: p.y });
    expect(until(sim, 6, (s) => s.events.some((e) => e.type === 'animalWindup'))).toBeGreaterThanOrEqual(0);
  });

  it('also leaves them the grunt of a boar that something else has made look up before, and only one', () => {
    const chop = 12;
    for (const stage of ['raid', 'watch'] as const) {
      for (const first of ['noise', 'kept'] as const) {
        const what = `${stage}, ${first} first`;
        const sim = evening(stage);
        untilThen(sim, (s) => dayTime(s) > TIME.duskStarts + 1);
        expect(sim.state.attention.raid !== null).toBe(stage === 'raid');
        const p = sim.state.player;
        const home = { x: p.x, y: p.y };
        Object.assign(sim.state, { structures: [], kept: [] });
        sim.base.refresh();
        // Farther off than it notices somebody who stands still, and nearer than it notices somebody who walks.
        const boar = Object.assign(spawnAnimal(sim, 'boar', p.x + 7.5, p.y), { until: 1e9 });
        sim.state.animals = [boar];
        const told: string[] = [];
        const go = (seconds: number, x: number, each = () => {}) => {
          for (let i = 0; i < seconds * TICK_RATE; i++) {
            each();
            // To and fro, so that they come no nearer.
            sim.step({ move: { x: 0, y: x * (i % 20 < 10 ? 1 : -1) }, action: false, dodge: false, quick: false, commands: [] });
            for (const e of sim.events) if (e.type === 'animalAlert') told.push(e.why);
          }
        };
        /** Somebody chops a tree that is just near enough for it to hear. */
        const noise = () => sim.state.noises.push({ kind: 'chop', x: boar.x, y: boar.y + chop - 1, radius: chop, of: 0 });
        if (first === 'kept') Object.assign(spawnKept(sim, 'watcher', boar.x, boar.y - ANIMALS.boar.fears - 0.4), { mode: 'recover', until: 1e9 });
        go(0.5, 0, first === 'noise' ? noise : undefined);
        expect(boar, what).toMatchObject({ mode: 'alert', fright: first });
        expect(told, what).toEqual(stage === 'raid' ? [] : [first]);
        told.length = 0;
        // Nearer to it than the other one.
        if (first === 'kept') Object.assign(p, { x: home.x + 0.8 });
        // It goes on hearing them and the tree while it looks at them, and says so once.
        go(2, 0.6, noise);
        expect(told, what).toEqual(['player']);
        expect(boar, what).toMatchObject({ mode: 'alert', fright: 'player' });
      }
    }
  });

  it('is there by day as well while one of the Kept is about, and ends a while after it has gone', () => {
    const sim = evening('watch', { from: 150 });
    const p = sim.state.player;
    const an = Object.assign(spawnAnimal(sim, 'deer', p.x + 6, p.y), { until: 1e9 });
    sim.state.animals = [an];
    const signs = new AnimalSigns();
    const listen = (seconds: number) => {
      const heard: number[] = [];
      for (let i = 0; i < seconds * TICK_RATE; i++) if (signs.step(sim)) heard.push(i / TICK_RATE);
      return heard;
    };
    expect(listen(30).length).toBeGreaterThan(1);
    const k = spawnKept(sim, 'watcher', p.x - OMENS.hush + 2, p.y);
    expect(hushed(sim)).toBe(true);
    expect(listen(30)).toEqual([]);
    k.x = p.x - OMENS.hush - 5;
    const [first] = listen(40);
    expect(first).toBeGreaterThanOrEqual(OMENS.calm - 0.1);
  });

  it('keeps them where they are until the raiders come near, and then they run away from those, not into their midst', () => {
    for (const site of [0, 1, 2, 3]) {
      let strolled = 0;
      let last = new Map<number, { x: number; y: number }>();
      let quiet = 0;
      let nearest = 0;
      let samples = 0;
      const { all, events } = nightWith('raid', 'deer', {
        site,
        each: (s) => {
          const raiders = s.state.kept.filter((k) => k.mode !== 'down');
          if (!raiders.length) {
            for (const an of s.state.animals) if (an.mode === 'feed' && last.has(an.id) && Math.hypot(an.x - last.get(an.id)!.x, an.y - last.get(an.id)!.y) > 0.001) strolled++;
            // One that was on its way may get there first.
            if (dayTime(s) > TIME.duskStarts + 6) quiet++;
            else strolled = 0;
          } else if (s.state.tick % TICK_RATE === 0) {
            for (const an of s.state.animals) {
              samples++;
              if (raiders.some((k) => Math.hypot(k.x - an.x, k.y - an.y) < 3)) nearest++;
            }
          }
          last = new Map(s.state.animals.map((an) => [an.id, { x: an.x, y: an.y }]));
        },
      });
      expect(quiet).toBeGreaterThan(TICK_RATE * 20);
      expect(strolled, SITES[site]!.region).toBe(0);
      expect(events.some((e) => e.type === 'raid')).toBe(true);
      expect(samples).toBeGreaterThan(100);
      expect(nearest / samples, `${SITES[site]!.region}: part of the time that one is among the raiders`).toBeLessThan(0.02);
      expect(all.every((an) => an.hp === ANIMALS.deer.hp)).toBe(true);
    }
  });
});

describe('raiders and boars', () => {
  it('do each other no harm, and neither keeps the other from getting on', () => {
    for (const site of [0, 1, 2, 3]) {
      const blows = (boars: number) => {
        let stuck = 0;
        const { sim, all, events } = nightWith('raid', 'boar', {
          site, n: boars, r: 9,
          each: (s) => {
            // A raider that wants to walk and cannot, with a boar at its side.
            for (const k of s.state.kept) if (k.stuck > 1 && s.state.animals.some((an) => Math.hypot(an.x - k.x, an.y - k.y) < 1.2)) stuck++;
            for (const an of s.state.animals) if (an.stuck > 1 && s.state.kept.some((k) => Math.hypot(an.x - k.x, an.y - k.y) < 1.2)) stuck++;
          },
        });
        expect(all).toHaveLength(boars);
        for (const an of all) expect(an).toMatchObject({ hp: ANIMALS.boar.hp });
        for (const k of sim.state.kept) expect(k.hp).toBe(KEPT[k.type].hp);
        expect(events.filter((e) => e.type === 'keptHit' || e.type === 'animalHit')).toEqual([]);
        expect(stuck, SITES[site]!.region).toBe(0);
        return events.filter((e) => e.type === 'pieceHit').length;
      };
      const [without, among] = [blows(0), blows(8)];
      console.log(`${SITES[site]!.region}: ${without} blows against the base, ${among} with eight boars about`);
      expect(among, SITES[site]!.region).toBeGreaterThan(without / 2);
    }
  });

  it('a boar runs from raiders that come near it, and one that is after the player goes on without caring for them', () => {
    const sim = bare(newGame({ seed: 1, peaceful: true }));
    standAt(sim, FIELD.x + 0.5, FIELD.y + 0.5);
    const p = sim.state.player;
    const calm = Object.assign(spawnAnimal(sim, 'boar', p.x + 11, p.y), { until: 999 });
    const k = spawnKept(sim, 'breaker', p.x + 11, p.y + ANIMALS.boar.fears - 1);
    expect(until(sim, 2, () => calm.mode === 'flee')).toBeGreaterThan(0);
    expect(calm.fright).toBe('kept');
    sim.state.animals = [];
    const angry = spawnAnimal(sim, 'boar', p.x - 6, p.y);
    hurtAnimal(sim, angry, 1, 1, 0);
    Object.assign(k, { x: p.x - 3, y: p.y, mode: 'circle' });
    // Right through the place where the other one stands.
    expect(until(sim, 6, (s) => s.events.some((e) => e.type === 'playerHurt'))).toBeGreaterThan(0);
    expect(k.hp).toBe(KEPT.breaker.hp);
    expect(angry.hp).toBe(ANIMALS.boar.hp - 1);
  });
});

describe('what hunting and a boar fight do to attention', () => {
  it('is the noise of the blows, 0.3 each, and nothing for the kill', () => {
    const { gains, fades } = ATTENTION;
    let hits = 0;
    let taken = 0;
    for (const seed of [1, 2, 3, 4]) {
      const sim = bare(newGame({ seed, peaceful: true }));
      standAt(sim, FIELD.x + 0.5, FIELD.y + 0.5);
      sim.state.tick = Math.round((3 * TIME.day + 100) * TICK_RATE);
      const p = sim.state.player;
      Object.assign(sim.state.attention, { value: 40, turned: turnOf(sim), loud: { area: 'test', x: p.x, y: p.y } });
      p.pack.push({ item: 'club', n: 1 });
      p.weapon = 'club';
      const boar = spawnAnimal(sim, 'boar', p.x - 4.5, p.y);
      const from = sim.state.tick;
      const blows: SimEvent[] = [];
      const play = seed % 2 ? matador(seed) : () => ({ action: sim.state.tick % 20 < 10 });
      until(sim, 60, (s) => {
        blows.push(...s.events.filter((e) => e.type === 'animalHit' || e.type === 'playerHurt'));
        return boar.mode === 'down' || p.defeated;
      }, play);
      expect(boar.mode === 'down' || p.defeated).toBe(true);
      hits += blows.filter((e) => e.type === 'animalHit').length;
      taken += blows.filter((e) => e.type === 'playerHurt').length;
      expect(sim.state.attention.value).toBeCloseTo(40 + blows.length * gains.fight - (fades * (sim.state.tick - from)) / TICK_RATE / 60, 4);
    }
    expect(hits).toBeGreaterThan(8);
    expect(taken).toBeGreaterThan(0);
  });
});

it('nothing moves in by day because of the hush: after a raid night the animals go about their food again', () => {
  const { sim, signs } = nightWith('raid', 'hare', { n: 8 });
  sim.state.kept = [];
  sim.state.visits = null;
  let heard = 0;
  let walked = 0;
  // What the raid has left standing is not to be in its way.
  sim.state.structures = [];
  sim.base.refresh();
  // Close enough to be heard, and nobody frightens them.
  const p = sim.state.player;
  const an = Object.assign(spawnAnimal(sim, 'deer', p.x + 7, p.y), { until: 0.5 });
  sim.state.animals = [an];
  const at = { x: an.x, y: an.y };
  run(sim, 40, (s) => {
    if (signs.step(s)) heard++;
    walked = Math.max(walked, Math.hypot(an.x - at.x, an.y - at.y));
    return {};
  });
  expect(sim.state.attention.raid).toBeNull();
  expect(heard).toBeGreaterThan(0);
  expect(walked).toBeGreaterThan(0.5);
});
