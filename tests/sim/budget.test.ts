import { readFileSync } from 'node:fs';
import { Session, type HeapProfiler } from 'node:inspector/promises';
import { expect, it } from 'vitest';
import { AnimalSigns } from '../../src/audio/animalSigns.ts';
import { Signs } from '../../src/audio/signs.ts';
import { ANIMAL_KINDS, LIVES, type AnimalKind } from '../../src/data/animals.ts';
import { TRACES, type TraceKind } from '../../src/data/attention.ts';
import { ITEM_IDS } from '../../src/data/items.ts';
import { REGION_IDS } from '../../src/data/regions.ts';
import { SITES } from '../../src/data/island.ts';
import { TIME } from '../../src/data/light.ts';
import { BOX, STRUCTURE_IDS, STRUCTURES } from '../../src/data/structures.ts';
import type { KeptType } from '../../src/data/enemies.ts';
import { newGame } from '../../src/sim/newGame.ts';
import { cloneState, seal } from '../../src/sim/save.ts';
import { populate, spawnAnimal } from '../../src/sim/systems/animals.ts';
import { spill } from '../../src/sim/systems/drops.ts';
import { spawnKept } from '../../src/sim/systems/kept.ts';
import { bind } from '../../src/sim/systems/keptGroup.ts';
import { fearsLight, fireAt, fits } from '../../src/sim/systems/keptMove.ts';
import { sees } from '../../src/sim/systems/light.ts';
import { hurtStructure } from '../../src/sim/systems/structures.ts';
import { mapWidth } from '../../src/sim/systems/places.ts';
import { isNight } from '../../src/sim/systems/time.ts';
import { Sim } from '../../src/sim/sim.ts';
import { idleInput, type Input } from '../../src/sim/types.ts';
import { bare, camp, clear } from '../helpers/build.ts';
import { fighter } from '../helpers/fighter.ts';
import { scriptedInputs } from '../helpers/inputs.ts';
import { evening, untilThen } from '../helpers/night.ts';

const budgets = JSON.parse(readFileSync('docs/budgets.json', 'utf8')) as Record<'simTickMeanMs' | 'simTickP99Ms' | 'searchGarbageBytes' | 'saveBytes' | 'saveMs', number>;

/** GAME_DESIGN section 5: a raid is at most seven, with Breakers. */
const RAID: KeptType[] = ['breaker', 'breaker', 'caller', 'watcher', 'watcher', 'watcher', 'watcher'];

/** Everything that lives in the region with the most animals, all in one place. */
const HERD: AnimalKind[] = REGION_IDS.map((r) => ANIMAL_KINDS.flatMap((k) => (LIVES[k].region === r ? new Array<AnimalKind>(LIVES[k].n).fill(k) : []))).reduce((a, b) => (b.length > a.length ? b : a));

const TICKS = 4000;
const RUNS = 3;

/**
 * Plays the same game several times. The sim is deterministic, so each tick does the same work in every run, and its shortest time is the one
 * that other programs on the machine disturbed least.
 */
function measure(name: string, play: () => { sim: Sim; next: () => Input; each?: () => void }): void {
  const times = new Array<number>(TICKS).fill(Infinity);
  for (let run = 0; run < RUNS; run++) {
    const { sim, next, each } = play();
    for (let i = 0; i < TICKS; i++) {
      each?.();
      const input = next();
      const t = performance.now();
      sim.step(input);
      times[i] = Math.min(times[i]!, performance.now() - t);
    }
  }
  times.sort((a, b) => a - b);
  const mean = times.reduce((a, b) => a + b, 0) / TICKS;
  const p99 = times[Math.floor(TICKS * 0.99)]!;
  console.log(`${name}: tick mean ${mean.toFixed(3)} ms, p99 ${p99.toFixed(3)} ms, longest ${times.at(-1)!.toFixed(1)} ms`);
  expect(mean).toBeLessThan(budgets.simTickMeanMs);
  expect(p99).toBeLessThan(budgets.simTickP99Ms);
}

it('keeps simulation time per tick inside the budget while wandering', () => {
  measure('wandering', () => ({ sim: newGame({ seed: 2 }), next: scriptedInputs(2) }));
});

it('keeps simulation time per tick inside the budget in a full raid', () => {
  let fighting = 0;
  let searches = 0;
  measure('raid', () => {
    const sim = newGame({ seed: 3, peaceful: true });
    const s = sim.state;
    const p = s.player;
    // Opposite ends of the test island. Kept that have reached the player only circle, so the player has to keep getting away.
    const ends = [{ x: p.x, y: p.y }, { x: 20.5, y: 20.5 }];
    const find = sim.paths.find.bind(sim.paths);
    sim.paths.find = (...a) => (searches++, find(...a));
    let n = 0;
    const each = () => {
      // Nobody may win, or the fight ends and the rest of the ticks cost nothing.
      p.hp = 100;
      if (s.kept.some((k) => k.mode === 'charge' || k.mode === 'strike')) fighting++;
      // Planning an escape is the dearest search of all, so the beaten ones stay for a moment.
      s.kept = s.kept.filter((k) => k.mode !== 'down' && !(k.mode === 'flee' && k.t > 2));
      // Newcomers start across the island, behind trees and cliffs, so that they need paths.
      for (; s.kept.length < RAID.length; n++) spawnKept(sim, RAID[n % RAID.length]!, 20 + (n % 5) * 4, 24 + (n % 3) * 3).mode = 'circle';
      if (s.tick % 120 === 0) Object.assign(p, ends[(s.tick / 120) % 2]);
      if (s.tick % 90 === 0) s.arrows.push({ id: sim.id(), area: 'test', x: p.x, y: p.y, prevX: p.x, prevY: p.y, vx: 18, vy: 0, left: 11, damage: 1 });
      if (s.drops.length < 60) spill(sim, 'test', p.x + 4, p.y, 'wood', 1);
    };
    return { sim, next: scriptedInputs(3), each };
  });
  console.log(`raid: attacks under way in ${((100 * fighting) / (RUNS * TICKS)).toFixed(0)}% of ticks, ${searches / RUNS} path searches`);
  // Otherwise this measured seven bystanders.
  expect(fighting).toBeGreaterThan(RUNS * TICKS * 0.25);
  expect(searches).toBeGreaterThan(RUNS * 1000);
});

/** Drawing asks at up to 60 frames a second and the signs once a tick. All of that together may take this part of the time for a tick. */
const SIGHT_SHARE = 0.1;

it.each(['wood', 'base', 'Pinewood'])('finds out who of a full raid can be seen in a small part of the time for a tick, in a %s', (where) => {
  const sim = newGame({ seed: 5, peaceful: true, area: where === 'Pinewood' ? 'island' : 'test' });
  const s = sim.state;
  let far = 13;
  if (where !== 'base') {
    // The thickest part of it, because a blocked view takes the longest.
    const pines = sim.area.nodes.filter((n) => n.kind === 'pine');
    const thick = (n: (typeof pines)[number]) => pines.filter((o) => Math.hypot(o.x - n.x, o.y - n.y) < 10).length;
    const middle = pines.reduce((a, b) => (thick(b) > thick(a) ? b : a));
    Object.assign(s.player, { x: middle.x + 0.7, y: middle.y + 0.7 });
  } else {
    // Its ring of walls lies between the player and everyone.
    expect(camp(bare(sim), 23, 14).length).toBeGreaterThanOrEqual(60);
    Object.assign(s.player, { x: 22.5, y: 13.5 });
    far = 9;
  }
  // Noon, because at night the distance alone answers for most of them.
  s.tick = 150 * 30;
  for (const type of RAID) spawnKept(sim, type, 0, 0);
  // And the animals of the region, which are asked about in the same way.
  if (where === 'Pinewood') for (const kind of HERD) spawnAnimal(sim, kind, 0, 0);
  const times = new Array<number>(TICKS).fill(Infinity);
  let hidden = 0;
  for (let run = 0; run < RUNS; run++) {
    const signs = new Signs();
    const small = new AnimalSigns();
    for (let i = 0; i < TICKS; i++) {
      s.kept.forEach((k, n) => {
        const a = n * 0.9 + i * 0.01;
        Object.assign(k, { prevX: k.x, prevY: k.y, x: s.player.x + Math.cos(a) * far, y: s.player.y + Math.sin(a) * far });
      });
      s.animals.forEach((an, n) => Object.assign(an, { x: s.player.x + Math.cos(n * 0.45 - i * 0.007) * 11, y: s.player.y + Math.sin(n * 0.45 - i * 0.007) * 11 }));
      const t = performance.now();
      signs.step(sim, () => {});
      small.step(sim);
      for (let frame = 0; frame < 2; frame++) {
        for (const k of s.kept) if (!sees(sim, k)) hidden++;
        for (const an of s.animals) sees(sim, an);
      }
      times[i] = Math.min(times[i]!, performance.now() - t);
    }
  }
  times.sort((a, b) => a - b);
  const mean = times.reduce((a, b) => a + b, 0) / TICKS;
  const p99 = times[Math.floor(TICKS * 0.99)]!;
  const share = hidden / (RUNS * TICKS * 2 * RAID.length);
  console.log(`sight in a ${where}: mean ${mean.toFixed(3)} ms, p99 ${p99.toFixed(3)} ms a tick for ${RAID.length} and ${s.animals.length} animals, ${(share * 100).toFixed(0)}% of them hidden`);
  expect(share).toBeGreaterThan(0.3);
  expect(mean).toBeLessThan(budgets.simTickMeanMs * SIGHT_SHARE);
  expect(p99).toBeLessThan(budgets.simTickP99Ms * SIGHT_SHARE);
});

/** The middle of each base, and how far west of that the raid begins: on the island a fallen tree lies farther west. */
const GROUNDS = { test: { x: 23, y: 14, west: 8.5 }, island: { x: 72, y: 110, west: 5.5 } } as const;

it.each([
  ['test', 'shut'], ['test', 'broken open'], ['island', 'shut'], ['island', 'broken open'], ['island', 'changing all the time'],
] as const)('keeps simulation time per tick inside the budget in a raid on a base of sixty pieces on the %s map that is %s, among animals', (map, how) => {
  let fighting = 0;
  let pieces = 0;
  let inside = 0;
  let blows = 0;
  let changes = 0;
  let running = 0;
  let animals = 0;
  const { x: X, y: Y, west } = GROUNDS[map];
  measure(`raid on a base on the ${map} map, ${how}`, () => {
    const sim = newGame({ seed: 3, peaceful: true, area: map });
    if (map === 'test') bare(sim);
    else clear(sim, X, Y, 16);
    const s = sim.state;
    const p = s.player;
    const base = camp(sim, X, Y);
    pieces = base.length;
    // Shut, no search for the player ever arrives, which is the dearest kind. Open, everyone comes in through one gap, at the foot of a ramp, and
    // the Breakers make more of them. Every piece that breaks changes the ground for all.
    const gap = base.filter((b) => b.y === Y + 6 && (b.x === X + 4 || b.x === X + 5));
    if (how === 'broken open') for (const b of gap) hurtStructure(sim, b, 999);
    const next = scriptedInputs(3);
    // Those of the whole island where they live, and those of the busiest region all around the base.
    if (map === 'island') populate(sim);
    const herd = HERD.map((kind) => spawnAnimal(sim, kind, X, Y));
    animals = s.animals.length;
    let n = 0;
    const each = () => {
      p.hp = 100;
      // They would be gone at the first blow, so they are put back again and again, one at a time.
      const an = herd[s.tick % herd.length]!;
      if (s.tick < herd.length || an.mode === 'feed' || Math.hypot(an.x - X, an.y - Y) > 18) {
        // Close to somebody who frightens them, so that they have a way to look for.
        const [a, by] = [s.tick * 2.4, s.kept[s.tick % 7] ?? p];
        Object.assign(an, { x: by.x + Math.cos(a) * 4, y: by.y + Math.sin(a) * 4, hp: 1e6, mode: 'feed', way: null });
      }
      running += herd.filter((o) => o.mode === 'flee').length;
      if (s.kept.some((k) => k.mode === 'charge' || k.mode === 'strike')) fighting++;
      blows += sim.events.filter((e) => e.type === 'pieceHit').length;
      // The Breakers would be inside before long.
      if (how !== 'broken open') for (const b of base) b.hp = STRUCTURES[b.kind].hp;
      // Three times a second a wall goes down or stands again, and the patches of ground have to be found anew.
      if (how === 'changing all the time' && s.tick % 10 === 0) {
        const [wall] = gap;
        const at = s.structures.indexOf(wall!);
        if (at < 0) s.structures.push(wall!);
        else s.structures.splice(at, 1);
        sim.base.refresh();
        changes++;
      }
      s.kept = s.kept.filter((k) => k.mode !== 'down' && !(k.mode === 'flee' && k.t > 2));
      for (; s.kept.length < RAID.length; n++) spawnKept(sim, RAID[n % RAID.length]!, X - west + (n % 5) * 4, Y + 10.5 + (n % 3)).mode = 'circle';
      inside += s.kept.filter((k) => Math.abs(k.x - X - 0.5) < 6 && Math.abs(k.y - Y - 0.5) < 6).length;
      // In the middle of the base, then outside, so that everyone has to find the way anew.
      if (s.tick % 150 === 0) Object.assign(p, s.tick % 600 ? { x: X - 0.5, y: Y - 1.5 } : { x: X + 0.5, y: Y + 12.5 });
    };
    return { sim, next, each };
  });
  console.log(`base of ${pieces}: attacks under way in ${((100 * fighting) / (RUNS * TICKS)).toFixed(0)}% of ticks`);
  console.log(`${(inside / RUNS / TICKS).toFixed(2)} of them inside on average`);
  console.log(`${blows / RUNS} blows against the base`);
  console.log(`${(running / RUNS / TICKS).toFixed(1)} of ${HERD.length} animals nearby running at a time, of ${animals} in all`);
  expect(HERD.length).toBeGreaterThanOrEqual(14);
  expect(running).toBeGreaterThan(RUNS * TICKS * 3);
  expect(pieces).toBeGreaterThanOrEqual(60);
  expect(blows).toBeGreaterThan(RUNS * 20);
  if (how === 'shut') expect(inside).toBe(0);
  if (how === 'broken open') expect(inside).toBeGreaterThan(RUNS * TICKS);
  if (how === 'changing all the time') expect(changes).toBe((RUNS * TICKS) / 10);
});

/** Everything that lives in the busiest region, on open ground all around the base. */
function herdAround(sim: Sim): void {
  const { x, y } = sim.home!;
  let n = 0;
  for (let i = 0; n < HERD.length && i < 600; i++) {
    const at = { x: Math.floor(x + Math.cos(i * 2.4) * (10 + (i % 7))), y: Math.floor(y + Math.sin(i * 2.4) * (10 + (i % 7))) };
    if (sim.paths.open(sim.area, at.x, at.y) && sim.paths.canLeave(sim.area, at.x, at.y)) spawnAnimal(sim, HERD[n++]!, at.x + 0.5, at.y + 0.5);
  }
  expect(n).toBe(HERD.length);
}

/** What the night really brings, and not a script: the hum, then as large a raid as there can be, on a base with fires and somebody who fights back, and animals about. */
it.each([[0, 'fights'], [1, 'fights'], [1, 'runs'], [3, 'runs']] as const)('keeps simulation time per tick inside the budget in a real raid at night on site %i, with fires and a player who %s', (site, how) => {
  // Everything up to the moment in which they come is not measured.
  const night = untilThen(evening('raid', { site, value: 100, fires: 4, day: 20 }), (s) => s.events.some((e) => e.type === 'raid'));
  herdAround(night);
  const start = cloneState(night.state);
  let running = 0;
  let most = 0;
  let blows = 0;
  let searches = 0;
  const lit = start.structures.filter((s) => (s.burns ?? 0) > 0).length;
  measure(`real raid on site ${site}, player ${how}`, () => {
    const sim = new Sim(cloneState(start));
    const find = sim.paths.find.bind(sim.paths);
    sim.paths.find = (...a) => (searches++, find(...a));
    const play = how === 'fights' ? fighter(3) : scriptedInputs(3);
    const p = sim.state.player;
    return {
      sim,
      next: () => ({ ...idleInput(), ...play(sim) }),
      each: () => {
        p.hp = 100;
        Object.assign(p, { needs: { hunger: 100, thirst: 100, warmth: 100 } });
        // A Caller calls another one for each that has gone down.
        most = Math.max(most, sim.state.kept.filter((k) => k.mode !== 'down').length);
        running += sim.state.animals.filter((an) => an.mode === 'flee').length;
        blows += sim.events.filter((e) => e.type === 'pieceHit').length;
      },
    };
  });
  console.log(`at most ${most} Kept, ${lit} fires, ${blows / RUNS} blows against the base, ${searches / RUNS} path searches, ${start.animals.length} animals, ${(running / RUNS / TICKS).toFixed(1)} of them running at a time`);
  expect(running).toBeGreaterThan(0);
  expect(most).toBe(7);
  expect(lit).toBeGreaterThanOrEqual(5);
  expect(blows).toBeGreaterThan(RUNS * 3);
});

/** The bytes that all searches together leave behind while something runs, also those that were cleaned up at once. Counted from samples, so give it much to count. */
async function garbageOfSearches(run: () => void): Promise<number> {
  const session = new Session();
  session.connect();
  await session.post('HeapProfiler.startSampling', { samplingInterval: 2048, includeObjectsCollectedByMajorGC: true, includeObjectsCollectedByMinorGC: true });
  run();
  const { profile } = await session.post('HeapProfiler.stopSampling');
  session.disconnect();
  const sum = (n: HeapProfiler.SamplingHeapProfileNode, inside: boolean): number => {
    const here = inside || (n.callFrame.functionName === 'find' && n.callFrame.url.includes('sim/path.ts'));
    return n.children.reduce((all, c) => all + sum(c, here), here ? n.selfSize : 0);
  };
  return sum(profile.head, false);
}

/** Those who come at night without a raid go round the light of a fire, so every search has to ask where it falls. Four come by themselves, and a Caller can make them seven. */
it.each([4, 7])('keeps simulation time per tick and the garbage of a search inside the budget at night, with %i Kept who shun the fires', async (size) => {
  const site = SITES[1]!;
  const night = evening('probe', { site: 1, fires: 1, from: TIME.nightStarts + 5 });
  // Only those who are put there.
  night.state.visits = null;
  expect(night.lamps.length).toBeGreaterThanOrEqual(2);
  // In the dark, all around the walls.
  const spots = Array.from({ length: 400 }, (_, i) => ({ x: Math.floor(site.x + Math.cos(i * 2.4) * (site.r + 4 + (i % 5))) + 0.5, y: Math.floor(site.y + Math.sin(i * 2.4) * (site.r + 4 + (i % 5))) + 0.5 }))
    .filter((s) => fits(night, night.area, s, 0.5) && night.paths.canLeave(night.area, Math.floor(s.x), Math.floor(s.y)) && !fireAt(night, s));
  const [here] = spots;
  const away = (s: { x: number; y: number }) => Math.hypot(s.x - here!.x, s.y - here!.y);
  // The player is now on one side of the base and now on the other, so the fires are always in the way of somebody.
  const ends = [here!, spots.reduce((a, b) => (away(b) > away(a) ? b : a))];
  let searches = 0;
  const play = () => {
    const sim = new Sim(cloneState(night.state));
    const s = sim.state;
    const find = sim.paths.find.bind(sim.paths);
    sim.paths.find = (...a) => (searches++, find(...a));
    let n = 0;
    const each = () => {
      s.player.hp = 100;
      Object.assign(s.player, { needs: { hunger: 100, thirst: 100, warmth: 100 } });
      s.kept = s.kept.filter((k) => k.mode !== 'down' && !(k.mode === 'flee' && k.t > 2));
      if (s.kept.length < size) {
        for (; s.kept.length < size; n++) {
          const at = spots[(n * 7) % spots.length]!;
          spawnKept(sim, n % 7 === 2 ? 'caller' : 'watcher', at.x, at.y).mode = 'circle';
        }
        bind(sim, s.kept);
      }
      if (s.tick % 120 === 0) Object.assign(s.player, ends[(s.tick / 120) % 2]);
    };
    return { sim, next: scriptedInputs(3), each };
  };
  measure(`night with ${size} Kept and ${night.lamps.length} fires`, play);
  expect(searches).toBeGreaterThan(RUNS * size * 100);

  searches = 0;
  const { sim, next, each } = play();
  const bytes = (await garbageOfSearches(() => {
    for (let i = 0; i < TICKS; i++) {
      each();
      sim.step(next());
    }
  })) / searches;
  console.log(`night with ${size} Kept: ${searches} path searches, ${(bytes / 1024).toFixed(0)} KB of garbage each`);
  // To the end this was the night that it is about.
  expect(isNight(sim) && sim.lamps.length === night.lamps.length && sim.state.kept.every((k) => fearsLight(sim, k))).toBe(true);
  expect(bytes).toBeGreaterThan(0);
  expect(bytes).toBeLessThan(budgets.searchGarbageBytes);
});

/** Everything on the map has been changed, and on the island everything seen and found. */
function changeAll(sim: Sim): void {
  const { area, state: s } = sim;
  for (const n of area.nodes) Object.assign(sim.nodeChange(area.id, n.tile), { hp: 12.345678, back: 1e6 });
  if (area.id !== 'island') return;
  Object.assign(s.known, { region: 'pinewood', seen: 'f'.repeat(Math.ceil(mapWidth(area) ** 2 / 4)), found: area.places.map((p) => p.id) });
}

it.each(['test', 'island'] as const)('keeps the save inside the budget when everything on the %s map has changed', (map) => {
  const sim = newGame({ seed: 4, area: map });
  changeAll(sim);
  for (const type of RAID) spawnKept(sim, type, 28.123456789, 30.123456789).loot = { item: 'machete', n: 1 };
  // As many signs as can lie about, and a raid that has come to the base and still has something to do there.
  const s = sim.state;
  for (const [kind, { most }] of Object.entries(TRACES) as [TraceKind, { most: number }][]) {
    for (let i = 0; i < most; i++) s.traces.push({ kind, area: map, x: 28.123456789, y: 30.123456789, facing: 1.123456789, until: 1e9 });
  }
  s.attention = { value: 98.123456789, stage: 'raid', turned: 1, loud: { area: map, x: 28.123456789, y: 30.123456789 }, raid: { since: 123456, at: 123456, from: 1.123456789, group: s.kept[0]!.group, over: false }, came: true };
  for (const g of Object.values(s.groups)) g.errand = { do: 'probe', x: 28.123456789, y: 30.123456789, r: 9.123456789, until: 1e9, left: 3 };
  for (let i = 0; i < 200; i++) spill(sim, map, 28, 40, ITEM_IDS[i % ITEM_IDS.length]!, 1);
  for (const item of ITEM_IDS) sim.state.player.pack.push({ item, n: 1, wear: 123.456789 });
  // Sixty pieces, and every box full of things that wear.
  for (let i = 0; i < 60; i++) {
    const kind = STRUCTURE_IDS[i % STRUCTURE_IDS.length]!;
    sim.state.structures.push({
      id: sim.id(), kind, area: map, x: 12 + (i % 12) * 2, y: 14 + Math.floor(i / 12) * 3, rot: 1, put: { ...STRUCTURES[kind].cost }, done: true, hp: 33.333333333, solid: true,
      burns: 123456, box: Array.from({ length: BOX }, () => ({ item: 'machete' as const, n: 1, wear: 123.456789 })), hung: [123456, 123456, 123456], water: 3.123456789, since: 123456, next: 123456, ready: 123456, taken: { item: 'machete', n: 1 },
    });
  }
  // Every animal there is, each running for its life, and as many that are to come back.
  for (const kind of ANIMAL_KINDS) {
    for (let i = 0; i < LIVES[kind].n; i++) {
      Object.assign(spawnAnimal(sim, kind, 28.123456789, 30.123456789), { from: { x: 28.123456789, y: 30.123456789 }, way: 0.123456789 });
      sim.state.gone.push({ kind, back: 123456 });
    }
  }
  sim.base.refresh();
  for (let i = 0; i < 30; i++) sim.step(idleInput());
  // As it is stored, wrapper and all.
  const bytes = new TextEncoder().encode(JSON.stringify(seal(sim.state, 123456, 'abcdefg', '2026-12-01 10:00'))).length;
  console.log(`save on the ${map} map: ${(bytes / 1024).toFixed(0)} KB with ${sim.area.nodes.length} nodes changed`);
  expect(Object.keys(sim.state.nodes[map]!)).toHaveLength(sim.area.nodes.length);
  expect(bytes).toBeLessThan(budgets.saveBytes);
});

it.each(['test', 'island'] as const)('keeps the time that a save takes out of a frame inside the budget on the %s map, with a base of sixty pieces and a raid of seven', (map) => {
  const sim = newGame({ seed: 5, area: map });
  changeAll(sim);
  const base = camp(sim, GROUNDS[map].x, GROUNDS[map].y);
  expect(base.length).toBeGreaterThanOrEqual(60);
  for (const b of base) if (b.box) b.box = Array.from({ length: BOX }, () => ({ item: 'machete' as const, n: 1, wear: 123.456789 }));
  for (const type of RAID) spawnKept(sim, type, 28.123456789, 30.123456789).route = Array.from({ length: 40 }, (_, i) => ({ x: i + 0.5, y: i + 0.5 }));
  for (let i = 0; i < 60; i++) spill(sim, map, 28, 40, ITEM_IDS[i % ITEM_IDS.length]!, 1);
  sim.step(idleInput());
  const times: number[] = [];
  let size = 0;
  // The first one also takes the fingerprint of the map, which is kept from then on.
  const began = performance.now();
  seal(sim.state, 0, 'abcdefg', '2026-12-01 10:00');
  const first = performance.now() - began;
  for (let i = 0; i < 30; i++) {
    // Never the same text twice, or the second time would be cheaper than in a game.
    sim.state.tick++;
    const t = performance.now();
    size = seal(sim.state, i, 'abcdefg', '2026-12-01 10:00').text.length;
    times.push(performance.now() - t);
  }
  times.sort((a, b) => a - b);
  console.log(`saving on the ${map} map, ${(size / 1024).toFixed(0)} KB: median ${times[15]!.toFixed(2)} ms, longest ${times.at(-1)!.toFixed(2)} ms, the first ${first.toFixed(2)} ms`);
  expect(times[15]!).toBeLessThan(budgets.saveMs);
});
