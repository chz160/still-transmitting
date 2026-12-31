import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { SPORES } from '../../src/data/hazards.ts';
import { LANDINGS, SITES, TRAILS } from '../../src/data/island.ts';
import { ITEM_IDS } from '../../src/data/items.ts';
import { TIME } from '../../src/data/light.ts';
import { MAP_CELL, MAP_SIGHT, PLACE_IDS } from '../../src/data/places.ts';
import { LEFT_BEHIND, NIGHT_CROWD, QUIET_START, REGIONS } from '../../src/data/regions.ts';
import { KEPT_AI, PLAYER, TICK_RATE } from '../../src/data/tuning.ts';
import type { Stage } from '../../src/data/attention.ts';
import { newGame } from '../../src/sim/newGame.ts';
import type { Sim } from '../../src/sim/sim.ts';
import { pickTarget } from '../../src/sim/systems/context.ts';
import { goThrough } from '../../src/sim/systems/ways.ts';
import { spill } from '../../src/sim/systems/drops.ts';
import { spawnKept } from '../../src/sim/systems/kept.ts';
import { isSeen, mapWidth } from '../../src/sim/systems/places.ts';
import { dayTime } from '../../src/sim/systems/time.ts';
import { idleInput, type SimEvent } from '../../src/sim/types.ts';
import { regionAt, type Area } from '../../src/sim/world/area.ts';
import { atStage } from '../helpers/attention.ts';
import { settle } from '../helpers/build.ts';
import { busyMs } from '../helpers/busy.ts';
import { Forager } from '../helpers/forage.ts';
import { run } from '../helpers/inputs.ts';

const budgets = JSON.parse(readFileSync('docs/budgets.json', 'utf8')) as Record<'simTickMeanMs' | 'simTickP99Ms' | 'saveBytes', number>;

const island = (seed = 1, peaceful = true) => newGame({ seed, area: 'island', peaceful });
function put(sim: Sim, x: number, y: number): void {
  Object.assign(sim.state.player, { x, y, prevX: x, prevY: y });
}
/** Stands somewhere for a while, unharmed, and gives back what happened. */
function stay(sim: Sim, seconds: number, each?: () => void): SimEvent[] {
  const out: SimEvent[] = [];
  const p = sim.state.player;
  const { x, y } = p;
  for (let i = 0; i < seconds * TICK_RATE; i++) {
    put(sim, x, y);
    p.hp = PLAYER.maxHealth;
    for (const k of Object.keys(p.needs) as (keyof typeof p.needs)[]) p.needs[k] = 100;
    sim.step(idleInput());
    out.push(...sim.events);
    each?.();
  }
  return out;
}
const at = (r: keyof typeof LANDINGS) => ({ x: LANDINGS[r].x + 0.5, y: LANDINGS[r].y + 0.5 });

describe('a new game on the island', () => {
  it('starts on the Wreck Coast with nobody about', () => {
    const sim = island(1, false);
    expect(regionAt(sim.area, sim.state.player.x, sim.state.player.y)).toBe('coast');
    expect(sim.state.kept).toEqual([]);
    expect(sim.state.known).toEqual({ region: null, seen: '', found: [], clues: [] });
    // Heavy things that never change are not in the save.
    expect(JSON.stringify({ ...sim.state, animals: [] }).length).toBeLessThan(4000);
    // The animals do change. Each of them is small.
    for (const an of sim.state.animals) expect(JSON.stringify(an).length).toBeLessThan(400);
  });

  it('lets a newcomer make an axe and find water and berries before anybody comes', () => {
    const f = new Forager(island(5, false), 24);
    f.make('stoneAxe');
    f.gather('berries', 4);
    f.gather('dirtyWater', 1);
    expect(f.sim.seconds).toBeLessThan(QUIET_START);
    expect(f.sim.state.kept).toEqual([]);
    expect(regionAt(f.sim.area, f.sim.state.player.x, f.sim.state.player.y)).toBe('coast');
  });
});

describe('regions and landmarks', () => {
  it('says so on coming into a region, once, and not on the line between two', () => {
    const sim = island();
    const told = (x: number, y: number) => {
      put(sim, x, y);
      return stay(sim, 0.5).filter((e) => e.type === 'region').map((e) => e.region);
    };
    expect(told(106.5, 176.5)).toEqual(['coast']);
    expect(told(107.5, 176.5)).toEqual([]);
    // A line between coast and Pinewood, crossed back and forth by a metre
    const a = sim.area;
    let line = 0;
    for (let y = 170; y > 120 && !line; y--) if (regionAt(a, 106, y) === 'pinewood') line = y;
    expect(line).toBeGreaterThan(130);
    for (let i = 0; i < 4; i++) expect([...told(106.5, line + 1.5), ...told(106.5, line + 0.5)]).toEqual([]);
    expect(told(106.5, line - 8)).toEqual(['pinewood']);
    expect(told(at('ridge').x, at('ridge').y)).toEqual(['ridge']);
    expect(sim.state.known.region).toBe('ridge');
  });

  it('finds each landmark by going there, and only once', () => {
    const sim = island();
    for (const p of sim.area.places) {
      put(sim, p.x + p.half.x + 2, p.y);
      expect(stay(sim, 0.5).filter((e) => e.type === 'found').map((e) => e.place)).toContain(p.id);
      expect(stay(sim, 0.5).filter((e) => e.type === 'found')).toEqual([]);
    }
    expect([...sim.state.known.found].sort()).toEqual([...PLACE_IDS].sort());
  });

  it('remembers the squares that were near, and no others', () => {
    const sim = island();
    const p = at('fen');
    put(sim, p.x, p.y);
    run(sim, 0.5);
    const wide = mapWidth(sim.area);
    const seen = [...Array(wide * wide).keys()].filter((c) => isSeen(sim.state.known.seen, c));
    expect(seen.length).toBeGreaterThan(15);
    for (const c of seen) expect(Math.hypot(((c % wide) + 0.5) * MAP_CELL - p.x, (Math.floor(c / wide) + 0.5) * MAP_CELL - p.y)).toBeLessThanOrEqual(MAP_SIGHT + 0.01);
    // It adds up, and survives being written down.
    put(sim, at('coast').x, at('coast').y);
    run(sim, 0.5);
    const after = JSON.parse(JSON.stringify(sim.state.known.seen)) as string;
    for (const c of seen) expect(isSeen(after, c)).toBe(true);
    expect([...Array(wide * wide).keys()].filter((c) => isSeen(after, c)).length).toBeGreaterThan(seen.length + 15);
  });

  it('sees less of the map in the dark', () => {
    const count = (night: boolean) => {
      const sim = island();
      if (night) sim.state.tick = (TIME.nightStarts + 30 - TIME.start) * TICK_RATE;
      run(sim, 0.5);
      return [...sim.state.known.seen].reduce((n, d) => n + parseInt(d, 16).toString(2).replaceAll('0', '').length, 0);
    };
    expect(count(true)).toBeLessThan(count(false) / 2);
    expect(count(true)).toBeGreaterThan(0);
  });

  it('says what bars each cave but the first when the player tries to go in, or shows it with a cough, and they stay outside', () => {
    let barred = 0;
    const sim = island();
    for (const p of sim.area.places) {
      if (!p.mouth) continue;
      put(sim, p.mouth.x, p.mouth.y + 1);
      run(sim, 0.4);
      const t = pickTarget(sim);
      // What fills a mouth has to be got out of the way first. Everything else is a way in.
      if (p.id === 'rootcellar' || p.id === 'sump') expect(t, p.id).toMatchObject({ verb: p.id === 'sump' ? 'break' : 'cut', node: p.shut });
      else expect(t, p.id).toMatchObject({ verb: 'enter', place: p.id });
      const says: SimEvent[] = [];
      for (let i = 0; i < 20; i++) {
        sim.step({ ...idleInput(), action: i === 0 });
        says.push(...sim.events);
      }
      if (p.id === 'tidewell') {
        expect(t!.obstacle).toBeUndefined();
        expect(sim.state.player.area).toBe('tidewell');
        goThrough(sim, 'tidewell');
        continue;
      }
      barred++;
      expect(t!.obstacle, p.id).toBeDefined();
      // Spores say nothing. They hurt once instead (GAME_DESIGN section 10).
      expect(says.filter((e) => e.type === 'refused').map((e) => e.why), p.id).toEqual(p.id === 'choir' ? [] : [t!.obstacle]);
      expect(says.filter((e) => e.type === 'cough').map((e) => e.damage), p.id).toEqual(p.id === 'choir' ? [SPORES.damage] : []);
      expect(sim.state.player.area).toBe('island');
    }
    expect(barred).toBe(3);
  });
});

describe('who comes', () => {
  const later = (sim: Sim, day = 1, time = 120) => (sim.state.tick = ((day - 1) * TIME.day + time - TIME.start) * TICK_RATE);

  it('nobody before the first minutes are over, and then whoever belongs to the region', () => {
    const first = (region: keyof typeof LANDINGS) => {
      const sim = island(3, false);
      put(sim, at(region).x, at(region).y);
      const began = sim.state.tick;
      let came = 0;
      for (let s = 0; s < 400 && !came; s++) stay(sim, 1, () => (came ||= sim.state.kept.length ? sim.state.tick : 0));
      expect((came - began) / TICK_RATE, region).toBeGreaterThanOrEqual(QUIET_START);
      return sim.state.kept.map((k) => k.type);
    };
    expect(first('coast')).toEqual(['watcher']);
    expect(first('orchard')).toEqual(['watcher', 'watcher']);
  });

  it('more often in the Pale Orchard than anywhere else', () => {
    for (const r of ['coast', 'pinewood', 'fen', 'ridge'] as const) {
      expect(REGIONS.orchard.kept.lull).toBeLessThan(REGIONS[r].kept.lull);
      expect(REGIONS.orchard.kept.group.length).toBeGreaterThan(REGIONS[r].kept.group.length);
    }
  });

  it('they come out of sight, on ground that leads to the player, in every region', () => {
    for (const region of Object.keys(LANDINGS) as (keyof typeof LANDINGS)[]) {
      const sim = island(7, false);
      later(sim, 1, 285);
      put(sim, at(region).x, at(region).y);
      sim.state.visits!.lull = 1000;
      stay(sim, 1 / TICK_RATE);
      expect(sim.state.kept.length, region).toBe(REGIONS[region].kept.group.length);
      for (const k of sim.state.kept) {
        expect(Math.hypot(k.x - at(region).x, k.y - at(region).y), region).toBeGreaterThan(KEPT_AI.arriveAt[0] - 2);
        expect(sim.paths.find(sim.area, k, at(region), { near: 1 }), region).not.toBeNull();
      }
    }
  });

  it('forgets those who were left far behind, so that they do not keep others away', () => {
    const sim = island(1, false);
    later(sim);
    const k = spawnKept(sim, 'watcher', at('coast').x + 8, at('coast').y - 8);
    stay(sim, 1.5);
    expect(sim.state.kept).toContain(k);
    put(sim, at('coast').x, at('coast').y - LEFT_BEHIND - 15);
    stay(sim, 1.5);
    expect(sim.state.kept).toEqual([]);
  });

  it('nights bring more of them the more they are interested, but never a crowd', () => {
    const night = (stage: Stage, beaten = false) => {
      const sim = island(2, false);
      later(sim, 4, TIME.nightStarts);
      atStage(sim, stage);
      put(sim, at('pinewood').x, at('pinewood').y);
      const types = new Set<string>();
      let most = 0;
      stay(sim, TIME.day - TIME.nightStarts - 5, () => {
        for (const k of sim.state.kept) types.add(k.type);
        most = Math.max(most, sim.state.kept.length);
        // As if the earlier ones had been beaten. While three are about, the last do not come.
        if (beaten && dayTime(sim) > 418 && dayTime(sim) < 419) sim.state.kept = [];
      });
      return { types: [...types].sort(), most };
    };
    expect(night('watch')).toEqual({ types: ['watcher'], most: 1 });
    const scouted = night('scout', true);
    expect(scouted.types).toEqual(['caller', 'watcher']);
    expect(scouted.most).toBeGreaterThan(1);
    const probed = night('probe');
    expect(probed.types).toEqual(['caller', 'watcher']);
    for (const n of [scouted, probed]) expect(n.most).toBeLessThanOrEqual(NIGHT_CROWD + 2);
  });

  it('they are gone in the morning', () => {
    const sim = island(2, false);
    later(sim, 3, 440);
    put(sim, at('pinewood').x, at('pinewood').y);
    sim.state.visits!.lull = 1000;
    stay(sim, 3);
    const night = [...sim.state.kept];
    expect(night.length).toBeGreaterThan(0);
    for (let i = 0; i < 140 && night.some((k) => sim.state.kept.includes(k)); i++) stay(sim, 1);
    expect(dayTime(sim)).toBeLessThan(100);
    expect(night.filter((k) => sim.state.kept.includes(k))).toEqual([]);
  });
});

describe('what it costs', () => {
  /** Along the trails, once around the island. */
  const tour = TRAILS.filter((t) => t.points.length > 5).flatMap((t) => t.points);

  it('a step of the simulation stays inside the budget on a run across the island with a raid behind', () => {
    const TICKS = 3000;
    const times = new Array<number>(TICKS).fill(Infinity);
    let searches = 0;
    for (let go = 0; go < 3; go++) {
      const sim = island(4, false);
      sim.state.tick = 300 * TICK_RATE;
      const find = sim.paths.find.bind(sim.paths);
      sim.paths.find = (...o) => (searches++, find(...o));
      for (let i = 0; i < TICKS; i++) {
        // Ten seconds to each stretch, so that the Kept have to find their way around whatever is there.
        const [x, y] = tour[Math.floor(i / 60) % tour.length]!;
        if (i % 60 === 0) put(sim, x + 0.5, y + 0.5);
        sim.state.player.hp = 100;
        if (i % 60 === 0) sim.state.kept = [];
        for (let k = sim.state.kept.length; k < 7; k++) spawnKept(sim, (['watcher', 'caller', 'breaker'] as const)[k % 3]!, x + 0.5 + Math.cos(k) * 11, y + 0.5 + Math.sin(k) * 11).mode = 'charge';
        times[i] = Math.min(times[i]!, busyMs(() => sim.step(idleInput())));
      }
    }
    times.sort((p, q) => p - q);
    const mean = times.reduce((p, q) => p + q, 0) / TICKS;
    const p99 = times[Math.floor(TICKS * 0.99)]!;
    console.log(`island: tick mean ${mean.toFixed(3)} ms, p99 ${p99.toFixed(3)} ms, longest ${times.at(-1)!.toFixed(1)} ms, ${searches / 3} path searches`);
    expect(searches).toBeGreaterThan(1000);
    expect(mean).toBeLessThan(budgets.simTickMeanMs);
    expect(p99).toBeLessThan(budgets.simTickP99Ms);
  });

  it('a search for a way across the whole island gives up after a fixed number of tiles', () => {
    const sim = island();
    let looked = 0;
    const cost = () => (looked++, 0);
    // The trails lead there, so this one is even found.
    expect(sim.paths.find(sim.area, at('coast'), at('ridge'), { cost })!.length).toBeGreaterThan(120);
    // At most eight neighbours each
    expect(looked).toBeLessThan(4001 * 8);
    looked = 0;
    // Into the sea, where no way leads: also no more than it is given.
    expect(sim.paths.find(sim.area, at('coast'), { x: 5, y: 5 }, { cost })).toBeNull();
    expect(looked).toBeLessThan(4001 * 8);
    // Known from the patches of ground, without looking at all
    expect(looked).toBe(0);
    // Those are for the Kept only, because of the gates. The player's searches stop at the limit.
    expect(sim.paths.find(sim.area, at('coast'), { x: 5, y: 5 }, { who: 'player', cost })).toBeNull();
    expect(looked).toBeGreaterThan(4000);
    expect(looked).toBeLessThan(4001 * 8);
    looked = 0;
    // So does one that would arrive, if it had more time.
    expect(sim.paths.find(sim.area, at('coast'), at('orchard'), { limit: KEPT_AI.arriveSearch, cost })).toBeNull();
    expect(looked).toBeGreaterThan(KEPT_AI.arriveSearch);
    expect(looked).toBeLessThan((KEPT_AI.arriveSearch + 1) * 8);
    const times = Array.from({ length: 5 }, () => busyMs(() => void sim.paths.find(sim.area, at('coast'), { x: 5, y: 5 }, { who: 'player' })));
    console.log(`longest search: ${Math.min(...times).toFixed(1)} ms`);
    expect(Math.min(...times)).toBeLessThan(budgets.simTickP99Ms);
  });

  it('numbering the patches of ground anew is cheap, and agrees with what may be walked on', () => {
    const sim = island();
    for (const s of SITES) settle(sim, s);
    const { of } = (sim.paths as unknown as { patchesOf(a: Area): { of: Int32Array } }).patchesOf(sim.area);
    const wrong = [...of.keys()].filter((i) => of[i]! > 0 !== sim.paths.open(sim.area, i % 208, Math.floor(i / 208)));
    expect(wrong).toEqual([]);
    const [from, to] = [at('coast'), { x: SITES[0]!.x + 0.5, y: SITES[0]!.y + 0.5 }];
    const times = Array.from({ length: 40 }, () => busyMs(() => {
      sim.base.refresh();
      sim.paths.shutOff(sim.area, from, to);
    }));
    console.log(`all 208 by 208 tiles after a wall broke: ${Math.min(...times).toFixed(2)} ms at best, ${times.sort((p, q) => p - q)[20]!.toFixed(2)} ms in the middle`);
    expect(times[20]).toBeLessThan(budgets.simTickP99Ms);
  });

  it('nobody can come where the player is shut off, and trying is cheap', () => {
    const sim = island(1, false);
    // A reef out at sea
    put(sim, 130.5, 193.5);
    sim.state.tick = 300 * TICK_RATE;
    let searches = 0;
    const find = sim.paths.find.bind(sim.paths);
    sim.paths.find = (...o) => (searches++, find(...o));
    sim.state.visits!.lull = 1000;
    sim.step(idleInput());
    expect(sim.state.kept).toEqual([]);
    expect(searches).toBeLessThanOrEqual(KEPT_AI.arriveTries * REGIONS.coast.kept.group.length);
  });

  it('the save stays inside the budget with every node changed, the whole map seen and everything found', () => {
    const sim = island(4);
    for (const n of sim.area.nodes) Object.assign(sim.nodeChange('island', n.tile), { hp: 12.345678, back: 1e6 });
    for (let i = 0; i < 7; i++) spawnKept(sim, 'watcher', 106.123456789 + i, 176.123456789);
    for (let i = 0; i < 200; i++) spill(sim, 'island', 106, 170, ITEM_IDS[i % ITEM_IDS.length]!, 1);
    for (const p of sim.area.places) {
      put(sim, p.x + p.half.x + 1, p.y);
      run(sim, 0.4);
    }
    sim.state.known.seen = 'f'.repeat(sim.state.known.seen.length);
    const bytes = new TextEncoder().encode(JSON.stringify(sim.state)).length;
    const map = JSON.stringify(sim.state.known).length;
    console.log(`island save: ${(bytes / 1024).toFixed(0)} KB with ${sim.area.nodes.length} nodes changed, of which the map ${map} bytes`);
    expect(Object.keys(sim.state.nodes.island!)).toHaveLength(sim.area.nodes.length);
    expect(map).toBeLessThan(1500);
    expect(bytes).toBeLessThan(budgets.saveBytes);
  });

  it('remembers only the nodes that differ from the map', () => {
    const f = new Forager(island(5), 24);
    f.gather('wood', 3);
    const changed = Object.keys(f.sim.state.nodes.island ?? {}).length;
    expect(changed).toBeGreaterThan(0);
    expect(changed).toBeLessThan(8);
  });
});
