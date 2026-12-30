import { describe, expect, it } from 'vitest';
import { partsOf, swingRate } from '../../src/audio/parts.ts';
import { Scape } from '../../src/audio/scape.ts';
import { Score } from '../../src/audio/score.ts';
import { dice } from '../../src/audio/voice.ts';
import type { Stage } from '../../src/data/attention.ts';
import { ITEMS, type ItemId } from '../../src/data/items.ts';
import { FIGURE_SECONDS, FIRST, RADIO, STAGE_SOUNDS, type Figure, type Instrument, type Mood } from '../../src/data/music.ts';
import type { NodeKind } from '../../src/data/nodes.ts';
import { BEDS, FOLLOW, GROUND_STEPS, NODE_PARTS, PIECE_PARTS, TOOL_PARTS, WEATHER, type Bed } from '../../src/data/sounds.ts';
import type { StructureKind } from '../../src/data/structures.ts';
import { TICK_RATE } from '../../src/data/tuning.ts';
import { newGame } from '../../src/sim/newGame.ts';
import type { Sim } from '../../src/sim/sim.ts';
import { goThrough } from '../../src/sim/systems/ways.ts';
import { G } from '../../src/sim/world/area.ts';
import { atStage } from '../helpers/attention.ts';
import { captive } from '../helpers/captive.ts';

const QUARTER = Math.PI / 2;
/** As the game starts. */
const YAW = Math.PI / 4;

function island(): Sim {
  return newGame({ seed: 3, area: 'island', peaceful: true });
}
/** What is heard at this place, after enough time to look around. */
function hear(sim: Sim, yaw = YAW, set: (s: Scape) => void = () => {}): Scape {
  const s = new Scape();
  set(s);
  s.step(sim, yaw, FOLLOW.every);
  return s;
}
const on = (s: Scape) => (Object.keys(s.levels) as Bed[]).filter((b) => s.levels[b].gain > 0).sort();
const stand = (sim: Sim, x: number, y: number) => Object.assign(sim.state.player, { x, y, prevX: x, prevY: y });

describe('what is around the player', () => {
  it('the sea is on its side of the screen, also after the camera has turned, and is gone inland', () => {
    const sim = island();
    // The western shore: walk from the west edge to the first dry tile in the middle row.
    const a = sim.area;
    const y = Math.floor(a.h / 2);
    let x = 0;
    while (a.ground[y * a.w + x]! <= G.shallow) x++;
    stand(sim, x + 1.5, y + 0.5);
    const pans = [0, 1, 2, 3].map((q) => hear(sim, YAW + q * QUARTER).levels.sea.pan);
    const loud = hear(sim).levels.sea.gain;
    expect(loud).toBeGreaterThan(0.3);
    // West is at the left of the screen or the right by turns, and half a turn swaps the sides.
    expect(Math.max(...pans)).toBeGreaterThan(0.3);
    expect(pans[2]).toBeCloseTo(-pans[0]!);
    expect(pans[3]).toBeCloseTo(-pans[1]!);
    // Any place by the nearest salt water.
    const away = (px: number, py: number) => {
      let best = Infinity;
      for (let i = 0; i < a.ground.length; i++) if (a.ground[i]! <= G.shallow && !a.fresh[i]) best = Math.min(best, Math.hypot((i % a.w) + 0.5 - px, Math.floor(i / a.w) + 0.5 - py));
      return best;
    };
    const places = Array.from({ length: 12 }, (_, i) => x + 1.5 + i * 3).map((px) => {
      stand(sim, px, y + 0.5);
      return { d: away(px, y + 0.5), gain: hear(sim).levels.sea.gain };
    });
    const near = places.filter((p) => p.d < 4);
    const far = places.filter((p) => p.d > 9);
    expect(Math.min(...near.map((p) => p.gain))).toBeGreaterThan(Math.max(...far.map((p) => p.gain)) * 1.5);
    stand(sim, a.w / 2, a.h / 2);
    expect(away(a.w / 2, a.h / 2)).toBeGreaterThan(BEDS.sea.within!);
    expect(hear(sim).levels.sea.gain).toBe(0);
  });

  it('a fire is heard where it burns, louder from near, and not from where its light is out of the picture', () => {
    const sim = island();
    const p = stand(sim, sim.area.spawn.x, sim.area.spawn.y);
    const fire = (dx: number, dy: number, yaw = YAW) => {
      sim.lamps = [{ kind: 'campfire', area: 'island', x: p.x + dx, y: p.y + dy }] as Sim['lamps'];
      return hear(sim, yaw).levels.fire;
    };
    // The right of the screen, for a camera in the south east.
    const right = [Math.SQRT1_2 * 5, -Math.SQRT1_2 * 5] as const;
    expect(fire(...right).pan).toBeCloseTo(1);
    expect(fire(...right, YAW + 2 * QUARTER).pan).toBeCloseTo(-1);
    expect(fire(...right, YAW + QUARTER).pan).toBeCloseTo(0);
    expect(fire(0, 0).pan).toBe(0);
    expect(fire(1, 0).gain).toBeGreaterThan(fire(4, 0).gain);
    expect(fire(BEDS.fire.within!, 0).gain).toBe(0);
  });

  it('day and night, rain, fog and rock above each change what is heard', () => {
    const sim = island();
    // In the middle of the island, away from the sea.
    stand(sim, sim.area.w / 2, sim.area.h / 2);
    const day = hear(sim);
    expect([day.mood, day.under]).toEqual(['day', false]);
    expect(day.levels.breeze.gain).toBeGreaterThan(0);
    expect(day.levels.dark.gain).toBe(0);
    for (const w of ['rain', 'fog'] as const) {
      const s = hear(sim, YAW, (s) => (s.weather = w));
      expect(on(s)).toContain(WEATHER[w].bed);
      expect(s.levels.breeze.gain).toBeLessThan(day.levels.breeze.gain);
    }
    // It swells as it comes, and the wind gives way in the same measure.
    const some = (much: number) => hear(sim, YAW, (s) => Object.assign(s, { weather: 'rain', much })).levels;
    expect(some(0).rain.gain).toBe(0);
    expect(some(0).breeze.gain).toBe(day.levels.breeze.gain);
    expect(some(0.5).rain.gain).toBeCloseTo(BEDS.rain.gain / 2);
    expect(some(0.5).breeze.gain).toBeGreaterThan(some(1).breeze.gain);
    atStage(sim, 'probe');
    const cave = hear(sim, YAW, (s) => (s.pretend.under = true));
    expect([cave.mood, cave.stage, on(cave)]).toEqual(['cave', 'watch', ['cave']]);

    const moods = new Set<Mood>();
    for (let t = 0; t < 720; t += 10) {
      sim.state.tick = t * TICK_RATE;
      const s = hear(sim);
      moods.add(s.mood);
      if (s.mood === 'night') expect(s.levels.dark.gain).toBeGreaterThan(s.levels.breeze.gain);
    }
    expect([...moods].sort()).toEqual(['dawn', 'day', 'dusk', 'night']);
  });

  it('in the cell and in all of the cave there is only the rock, from the very first moment, and outside everything is back as soon', () => {
    const sim = captive();
    atStage(sim, 'raid');
    sim.state.attention.raid = { over: false, group: 0, from: 0, since: 0, at: 1e9 };
    const s = new Scape();
    for (const { x, y } of [sim.area.cave!.wake!, sim.area.cave!.heap!, { x: 32, y: 26 }, sim.area.spawn]) {
      stand(sim, x, y);
      s.step(sim, YAW, 1 / 30);
      expect([s.under, s.mood, s.stage, s.hums, on(s)]).toEqual([true, 'cave', 'watch', false, ['cave']]);
    }
    goThrough(sim, 'tidewell');
    s.step(sim, YAW, 1 / 30);
    expect([s.under, s.stage, s.hums]).toEqual([false, 'raid', true]);
    // The mouth is at the shore.
    expect(on(s)).toContain('sea');
    expect(on(s)).not.toContain('cave');
    goThrough(sim, 'tidewell');
    s.step(sim, YAW, 1 / 30);
    expect(on(s)).toEqual(['cave']);
  });

  it('knows the stage, until a raid is over', () => {
    const sim = island();
    for (const stage of ['watch', 'scout', 'probe', 'raid'] as Stage[]) {
      atStage(sim, stage);
      expect(hear(sim).stage).toBe(stage);
    }
    sim.state.attention.raid = { over: true } as typeof sim.state.attention.raid;
    expect(hear(sim).stage).toBe('watch');
  });

  it('knows that a raid is on its way and hums, until they are there', () => {
    const sim = island();
    atStage(sim, 'raid');
    expect(hear(sim).hums).toBe(false);
    const raid = { over: false, group: null, from: 0, since: 0, at: 1e6 } as unknown as NonNullable<typeof sim.state.attention.raid>;
    sim.state.attention.raid = raid;
    expect(hear(sim).hums).toBe(true);
    expect(hear(sim, YAW, (s) => (s.pretend.under = true)).hums).toBe(false);
    raid.group = 1 as unknown as typeof raid.group;
    expect(hear(sim).hums).toBe(false);
  });
});

/** Plays so many seconds, and writes down what comes when. */
function play(mood: Mood, stage: Stage, seconds: number, score = new Score(() => 0.4), dt = 1 / 30) {
  const notes: { t: number; plays: Instrument; note: number }[] = [];
  const figures: { t: number; name: Figure }[] = [];
  for (let t = 0; t < seconds; t += dt) score.step(mood, stage, dt, { note: (plays, note) => notes.push({ t, plays, note }), figure: (name) => figures.push({ t, name }) });
  return { notes, figures, score };
}

describe('the music', () => {
  it('plays the figure of each stage at once, once more soon, and none while they only watch', () => {
    for (const stage of ['scout', 'probe', 'raid'] as const) {
      const { figures } = play('night', stage, RADIO.soon + 10);
      expect(new Set(figures.map((f) => f.name))).toEqual(new Set([STAGE_SOUNDS[stage].figure]));
      expect(figures[0]!.t).toBeLessThan(FIRST.figure + 0.1);
      expect(figures.length).toBe(2);
    }
    expect(play('night', 'watch', 300).figures).toEqual([]);
    expect(new Set(Object.values(STAGE_SOUNDS).map((s) => s.figure)).size).toBe(4);
  });

  /** A game, hour by hour, as the score hears of it. `held` is the hum before a raid, `still` the bag. */
  type Hours = { mood: Mood; stage: Stage; seconds: number; held?: boolean; still?: boolean }[];
  const through = (hours: Hours, seed = 1) => {
    const score = new Score(dice(seed));
    const figures: { t: number; name: Figure }[] = [];
    const starts: number[] = [];
    let t = 0;
    for (const { mood, stage, seconds, held, still } of hours) {
      starts.push(t);
      for (const end = t + seconds; t < end - 1e-6; t += 0.05) score.step(mood, stage, 0.05, { note: () => {}, figure: (name) => figures.push({ t, name }) }, held, still);
    }
    return { figures, starts, end: t };
  };
  const day = (stage: Stage): Hours => [{ mood: 'dawn', stage, seconds: 30 }, { mood: 'day', stage, seconds: 255 }];
  const night = (stage: Stage): Hours => [{ mood: 'dusk', stage, seconds: 45 }, { mood: 'night', stage, seconds: 150 }];
  /** The largest part of any five minutes that is taken up by figures. */
  const share = ({ figures, end }: ReturnType<typeof through>) => {
    let most = 0;
    for (let from = 0; from <= Math.max(0, end - 300); from++) most = Math.max(most, figures.filter((f) => f.t >= from && f.t < from + 300).reduce((n, f) => n + FIGURE_SECONDS[f.name], 0) / 300);
    return most;
  };

  it('never plays the radio for more than a small part of any five minutes, by day and at night, but goes on with it now and then', () => {
    for (const seed of [1, 2, 3]) {
      for (const stage of ['scout', 'probe', 'raid'] as const) {
        for (const [name, half] of [['day', day(stage)], ['night', night(stage)]] as const) {
          const got = through([...half, ...half], seed);
          const label = `${stage} by ${name}: ${(share(got) * 100).toFixed(1)}%`;
          expect(share(got), label).toBeLessThan(0.05);
          expect(share(got), label).toBeGreaterThan(0.01);
          const gaps = got.figures.slice(1).map((f, i) => f.t - got.figures[i]!.t);
          expect(Math.min(...gaps), label).toBeGreaterThan(20);
          expect(Math.max(...gaps), label).toBeLessThan(130);
        }
      }
      // Every half day another stage: the most that can change.
      const turns = through([...day('scout'), ...night('probe'), ...day('raid'), ...night('scout'), ...day('watch'), ...night('probe')], seed);
      expect(share(turns)).toBeLessThan(0.05);
    }
  });

  it('says what is new at each dusk and dawn, and falls silent with the last of it', () => {
    const { figures, starts } = through([...day('scout'), ...night('probe'), ...day('raid'), ...night('watch')]);
    const first = (from: number) => figures.find((f) => f.t >= from);
    for (const [i, name] of [[0, 'ticks'], [2, 'answer'], [4, 'crowd']] as const) {
      expect(first(starts[i]!)!.name).toBe(name);
      expect(first(starts[i]!)!.t - starts[i]!).toBeLessThan(FIRST.figure + 0.1);
    }
    expect(first(starts[6]!)).toBeUndefined();
  });

  it('is heard once more soon also when the same stage comes back after they had lost interest', () => {
    const { figures, starts } = through([...day('scout'), ...night('watch'), ...day('scout')]);
    const [a, b] = figures.filter((f) => f.t >= starts[4]!);
    expect(a!.t - starts[4]!).toBeLessThan(FIRST.figure + 0.1);
    expect(b!.t - a!.t).toBeCloseTo(RADIO.soon, 0);
  });

  it('does not begin anew with every look into the bag or step into a cave, and has not forgotten it either', () => {
    // Whoever crafts opens the bag every ten seconds.
    const bag = through(Array.from({ length: 60 }, (_, i) => ({ mood: 'day' as const, stage: 'scout' as const, seconds: 5, still: i % 2 === 1 })));
    // Only the time outside of it counts, which is half of it.
    expect(bag.figures.length).toBe(3);
    expect(bag.figures[1]!.t - bag.figures[0]!.t).toBeCloseTo(2 * RADIO.soon, -1);
    expect(bag.figures.every((f) => f.t % 10 < 5.01)).toBe(true);
    // Under the ground there is nothing to receive.
    const cave = (seconds: number): Hours => [...day('probe').slice(1), { mood: 'cave', stage: 'watch', seconds }, { mood: 'day', stage: 'probe', seconds: 200 }];
    for (const [seconds, wait] of [[4, null], [RADIO.again[1], FIRST.figure]] as const) {
      const { figures, starts, end } = through(cave(seconds));
      const back = starts[2]!;
      expect(figures.some((f) => f.t >= starts[1]! && f.t < back)).toBe(false);
      const [before, after] = [figures.filter((f) => f.t < back).at(-1)!.t, figures.find((f) => f.t >= back)!.t];
      expect(after).toBeLessThan(end);
      if (wait === null) expect(after - before).toBeGreaterThanOrEqual(RADIO.again[0] - 0.1);
      else expect(after - back).toBeLessThan(wait + 0.1);
    }
    const inAndOut = through(Array.from({ length: 60 }, (_, i) => (i % 2 ? { mood: 'cave' as const, stage: 'watch' as const, seconds: 5 } : { mood: 'day' as const, stage: 'raid' as const, seconds: 5 })));
    expect(share(inAndOut)).toBeLessThan(0.05);
  });

  it('leaves the stage to the hum of a raid that is on its way, and begins with the figure once they are there', () => {
    const score = new Score(() => 0.4);
    const got: Figure[] = [];
    let notes = 0;
    const go = (seconds: number, held: boolean) => {
      for (let t = 0; t < seconds; t += 1 / 30) score.step('night', 'raid', 1 / 30, { note: () => notes++, figure: (f) => got.push(f) }, held);
    };
    go(30, true);
    expect(got).toEqual([]);
    expect(notes).toBeGreaterThan(5);
    go(FIRST.figure + 0.1, false);
    expect(got).toEqual(['crowd']);
    // They have slipped away into a cave and come out: it gathers again, and they are there again.
    go(20, true);
    go(30, false);
    expect(got).toEqual(['crowd']);
  });

  it('is another one at each hour, and starts softly after a change', () => {
    const { score } = play('day', 'watch', 20);
    const { notes } = play('night', 'watch', 20, score);
    expect(new Set(notes.map((n) => n.plays))).toEqual(new Set(['dark', 'breath']));
    // Not all voices in one moment.
    expect(new Set(notes.slice(0, 2).map((n) => n.t)).size).toBe(2);
  });

  it('plays the same number of notes on a slow phone', () => {
    expect(play('day', 'raid', 60, undefined, 1 / 4).figures.length).toBe(play('day', 'raid', 60, undefined, 1 / 60).figures.length);
  });
});

describe('what exactly is heard', () => {
  const sim = newGame({ seed: 1 });
  const at = { x: 1, y: 1, dx: 1, dy: 0 };

  it('each kind of ground has a step, and soft and hard ones are not the same', () => {
    for (const [name, ground] of Object.entries(G)) expect(partsOf(sim, { type: 'step', ...at, ground, loud: 4 }), name).toEqual([GROUND_STEPS[name as keyof typeof G]]);
    expect(new Set(['sand', 'grass', 'rock', 'plank', 'shallow', 'mud', 'forest'].map((g) => GROUND_STEPS[g as keyof typeof G])).size).toBe(7);
  });

  it('a stroke is the tool and the material', () => {
    const p = sim.state.player;
    const hit = (kind: NodeKind) => partsOf(sim, { type: 'nodeHit', node: 0, kind, ...at, weak: false });
    p.pack = [];
    expect(hit('pine')).toEqual(['with/hands', 'on/wood']);
    p.pack = [{ item: 'stoneAxe', n: 1 }, { item: 'steelPick', n: 1 }] as typeof p.pack;
    expect(hit('pine')).toEqual(['with/stone', 'on/wood']);
    expect(hit('boulder')).toEqual(['with/steel', 'on/rock']);
    for (const kind of Object.keys(NODE_PARTS) as NodeKind[]) expect(hit(kind), kind).toHaveLength(2);
  });

  it('a blow is the weapon and what it meets, and an arrow is one after the bow is down', () => {
    const p = sim.state.player;
    const kept = () => partsOf(sim, { type: 'keptHit', id: 1, ...at, damage: 1, dead: false });
    p.act = { kind: 'attack', weapon: 'machete' } as typeof p.act;
    expect(kept()).toEqual(['with/steel', 'on/gear']);
    expect(swingRate(sim)).toBeGreaterThan(1.2);
    p.act = null;
    p.weapon = 'bow';
    expect(kept()).toEqual(['with/arrow', 'on/gear']);
    expect(partsOf(sim, { type: 'animalHit', id: 1, kind: 'crab', ...at, damage: 1, dead: false })).toEqual(['with/arrow', 'on/shell']);
    p.weapon = null;
    expect(kept()).toEqual(['with/hands', 'on/gear']);
  });

  it('building, breaking, fire, water, bag and food each have their own', () => {
    for (const kind of Object.keys(PIECE_PARTS) as StructureKind[]) {
      expect(partsOf(sim, { type: 'worked', verb: 'build', id: 1, kind, ...at, done: false }), kind).toEqual(['with/hammer', PIECE_PARTS[kind]]);
      expect(partsOf(sim, { type: 'pieceHit', id: 1, kind, ...at, damage: 1, knock: true })).toBeUndefined();
    }
    expect(partsOf(sim, { type: 'worked', verb: 'build', id: 1, kind: 'campfire', ...at, done: true })).toEqual(['fire/light']);
    expect(partsOf(sim, { type: 'worked', verb: 'feed', id: 1, kind: 'campfire', ...at, done: true })).toEqual(['fire/feed']);
    expect(partsOf(sim, { type: 'pieceGone', id: 1, kind: 'stoneWall', ...at, broken: true })).toEqual(['break/rock']);
    expect(partsOf(sim, { type: 'pieceGone', id: 1, kind: 'gate', ...at, broken: true })).toEqual(['break/planks']);
    expect(partsOf(sim, { type: 'pieceGone', id: 1, kind: 'gate', ...at, broken: false })).toEqual(['break/apart']);
    expect(partsOf(sim, { type: 'fill', ...at })).toEqual(['water/fill']);
    expect(partsOf(sim, { type: 'used', item: 'cleanWater' })).toEqual(['use/drink']);
    expect(partsOf(sim, { type: 'used', item: 'berries' })).toBeUndefined();
    // Every item makes some sound in the hand, and whatever strikes is no bare hand.
    for (const item of Object.keys(ITEMS) as ItemId[]) expect(partsOf(sim, { type: 'pickup', item, n: 1, ...at }), item).toHaveLength(1);
    for (const item of (Object.keys(ITEMS) as ItemId[]).filter((i) => ITEMS[i].tool?.damage)) expect(TOOL_PARTS[item], item).toBeDefined();
  });
});
