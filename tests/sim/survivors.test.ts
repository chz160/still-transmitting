import { describe, expect, it } from 'vitest';
import { wrongWith } from '../../src/bot/check.ts';
import { gearWrong } from '../../src/bot/keygear.ts';
import { ANIMALS } from '../../src/data/animals.ts';
import { ATTENTION, STAGES } from '../../src/data/attention.ts';
import { KEPT } from '../../src/data/enemies.ts';
import { DECOY } from '../../src/data/gear.ts';
import { ITEMS, type ItemId } from '../../src/data/items.ts';
import { TIME } from '../../src/data/light.ts';
import { NEEDS } from '../../src/data/needs.ts';
import { PLACES, type CaveId } from '../../src/data/places.ts';
import { QUIET_OUT } from '../../src/data/regions.ts';
import { SIGNAL } from '../../src/data/signal.ts';
import { ASHORE, REMEMBERED } from '../../src/data/survivors.ts';
import { PLAYER, TICK_RATE } from '../../src/data/tuning.ts';
import { newGame } from '../../src/sim/newGame.ts';
import { packSize } from '../../src/sim/pack.ts';
import { firstPlayer } from '../../src/sim/person.ts';
import { cloneState, hashState, openSave, seal } from '../../src/sim/save.ts';
import { Rng } from '../../src/sim/rng.ts';
import { Sim } from '../../src/sim/sim.ts';
import { spawnAnimal } from '../../src/sim/systems/animals.ts';
import { planRaid } from '../../src/sim/systems/raid.ts';
import { isFinal, throwDown } from '../../src/sim/systems/capture.ts';
import { applyNow } from '../../src/sim/systems/commands.ts';
import { pickTarget } from '../../src/sim/systems/context.ts';
import { spawnKept } from '../../src/sim/systems/kept.ts';
import { defeat } from '../../src/sim/systems/needs.ts';
import { hurtPlayer } from '../../src/sim/systems/player.ts';
import { whereabouts } from '../../src/sim/systems/required.ts';
import { endingOf, nextLanding } from '../../src/sim/systems/survivors.ts';
import { goThrough } from '../../src/sim/systems/ways.ts';
import type { AreaId, Cause, GameState, Player } from '../../src/sim/types.ts';
import { G, isWater, regionAt, solidGround } from '../../src/sim/world/area.ts';
import { getArea, mouthOf } from '../../src/sim/world/world.ts';
import { atStage } from '../helpers/attention.ts';
import { bare, raise, standAt } from '../helpers/build.ts';
import { armed, untilCell } from '../helpers/captive.ts';
import { run, scriptedInputs, until } from '../helpers/inputs.ts';
import { CAVE_IDS, finishes, flood, KEY_GEAR } from '../helpers/reach.ts';
import { richGame } from '../helpers/richGame.ts';
import { fieldsOf, readShape } from '../helpers/shape.ts';

const MAPS = ['island', 'test'] as const;
const CAUSES: readonly Cause[] = ['kept', 'boar', 'thirst', 'hunger', 'warmth', 'spores'];
const reload = (sim: Sim): Sim => {
  const open = openSave(JSON.parse(JSON.stringify(seal(sim.state, 1, 'a', 'b'))), 'b');
  if (!('state' in open)) throw new Error(open.problem);
  return new Sim(open.state);
};
/** The end of the one who is there, wherever they are, as if they had been to the cell before. */
function die(sim: Sim, cause: Cause = 'kept'): Sim {
  sim.state.player.captured = true;
  defeat(sim, cause);
  sim.step({ move: { x: 0, y: 0 }, action: false, dodge: false, quick: false, commands: [], view: 0 });
  expect(isFinal(sim)).toBe(true);
  return sim;
}
const clock = (sim: Sim, day: number, time: number) => (sim.state.tick = Math.round(((day - 1) * TIME.day + time - TIME.start) * 30));
const next = (sim: Sim) => applyNow(sim, [{ type: 'next' }]);
function put(sim: Sim, area: AreaId, at: { x: number; y: number }): void {
  if (sim.state.player.area !== area) {
    sim.state.player.area = area;
    sim.paths.prepare(sim.area);
  }
  standAt(sim, at.x, at.y);
}

/* What stays and what begins anew */

/**
 * Every part of the state belongs to the world, which goes on, or to the person, who has gone. Whoever adds a field decides which it is, and writes it down here.
 * `changed`: it is part of the world, and the landing changes it on purpose, in the way that a test below looks at.
 */
type Whose = 'world' | 'person' | 'changed';
const WHOSE: Record<keyof GameState, Whose> = {
  v: 'world', seed: 'world', difficulty: 'world', rng: 'world', tick: 'world', weather: 'world', nodes: 'world', caves: 'world', drops: 'world',
  // What the dead have built is a ruin now, and there are no fresh footprints in it (tests/sim/ruins.test.ts).
  structures: 'changed', traces: 'changed',
  // A tin goes on rattling where it lies until its cord has run down. It is on another shore than the next one, and calls nobody who could be after them.
  decoys: 'world',
  player: 'person', woken: 'person',
  // Ids go on, noises have died away, and arrows that fly under the ground are gone with the cave.
  nextId: 'changed', noises: 'changed', arrows: 'changed', blowAt: 'changed',
  // They get what the dead have left.
  packs: 'changed', fallen: 'changed',
  // Nobody waits for the next one. Those under the ground go back to their posts.
  kept: 'changed', groups: 'changed', animals: 'changed', gone: 'changed', attention: 'changed', visits: 'changed', quiet: 'changed',
  known: 'changed',
  // The signal comes again soon after a landing. What has been explained and read stays so.
  story: 'changed',
  // The Warden has the health of the phase that was reached, and Vale remembers what she has said.
  finale: 'world',
  // What has been done at a puzzle stays done. What was on the ring goes back to where it belongs (tests/sim/puzzles.test.ts).
  puzzles: 'world', parts: 'changed', thin: 'world', supper: 'world', sump: 'world',
};
const KNOWN: Record<keyof GameState['known'], Whose> = { seen: 'world', found: 'world', clues: 'world', region: 'person' };
const PERSON: Record<keyof Player, 'new' | 'given' | 'place'> = {
  id: 'new', vx: 'new', vy: 'new', hp: 'new', rest: 'new', warned: 'new', act: 'new', aim: 'new', striking: 'new', dodge: 'new', dodgeCd: 'new', grace: 'new', sinceHurt: 'new', soaked: 'new', noise: 'new',
  weapon: 'new', quick: 'new', wants: 'new', defeated: 'new', cause: 'new', captured: 'new', held: 'new', waking: 'new', lost: 'new',
  // As at the way out of a cave: a thumb that is still down does nothing.
  pressed: 'given', stamina: 'given', needs: 'given', pack: 'given', name: 'given', look: 'given', nth: 'given', deeds: 'given', ashore: 'given',
  area: 'place', x: 'place', y: 'place', prevX: 'place', prevY: 'place', facing: 'place',
};

describe('the state', () => {
  it('says of every field whether it belongs to the world or to the person', () => {
    const all = fieldsOf(readShape().state);
    const in_ = (path: string) => all.filter((f) => f.startsWith(path) && !/[.[]/.test(f.slice(path.length))).map((f) => f.slice(path.length)).sort();
    expect(in_('state.')).toEqual(Object.keys(WHOSE).sort());
    expect(in_('state.known.')).toEqual(Object.keys(KNOWN).sort());
    expect(in_('state.player.')).toEqual(Object.keys(PERSON).sort());
  });

  it('keeps the world and lets the person begin anew', () => {
    const sim = richGame('attack', 'island');
    const s = sim.state;
    // This game says that these were found, so they have to be somewhere.
    s.packs[0]!.pack.push(...(['machete', 'lantern', 'steelPick'] as const).map((item) => ({ item, n: 1 })));
    die(sim, 'thirst');
    const was = cloneState(s);
    // What the last one was looking for is no matter of the world. They have not been told yet either.
    expect(was.finale.seeks).toBe(true);
    was.finale.seeks = false;
    next(sim);
    for (const [k, whose] of Object.entries(WHOSE)) if (whose === 'world') expect(s[k as keyof GameState], k).toEqual(was[k as keyof GameState]);
    for (const [k, whose] of Object.entries(KNOWN)) if (whose === 'world') expect(s.known[k as 'seen'], k).toEqual(was.known[k as 'seen']);
    expect(s.known.region).toBeNull();
    expect(was.story).toMatchObject({ heard: true, noted: 1 });
    expect(s.story).toEqual({ heard: true, noted: 1, next: s.tick + SIGNAL.ashore * TICK_RATE });
    expect(s.woken).toBe(0);
    expect(was.structures.length).toBeGreaterThan(40);
    expect(Object.keys(was.caves)).toHaveLength(2);
    expect(was.known).toMatchObject({ clues: ['logbook'], found: expect.arrayContaining(['tower']) });
    expect(was.nodes.island).toBeDefined();
    expect(was.nodes.rootcellar).toBeDefined();

    // Everything about the person is as in somebody who has never been here.
    const p = s.player;
    const blank = firstPlayer(s.seed, 'island', p);
    for (const [k, how] of Object.entries(PERSON) as [keyof Player, string][]) if (how === 'new') expect(p[k], k).toEqual(blank[k]);
    // The test would show nothing if all of these had been like that before.
    for (const k of ['hp', 'act', 'dodge', 'weapon', 'quick', 'captured', 'defeated', 'cause', 'warned', 'soaked', 'held', 'wants', 'aim', 'lost'] as const) expect(was.player[k], k).not.toEqual(blank[k]);
    expect(p).toMatchObject({ nth: 3, needs: { thirst: 80, warmth: 80, hunger: 80 }, pack: [{ item: 'torch', n: 1 }, { item: 'ration', n: 2 }, { item: 'bandage', n: 1 }], ashore: { tick: s.tick, x: p.x, y: p.y }, deeds: { since: s.tick, beaten: 0, built: 0, caves: [], taken: null } });
    expect(ASHORE.needs).toBeLessThan(NEEDS.full);
    expect(wrongWith(sim, true)).toBeNull();
  });

  it('has a record of the one who died, with what an account of them needs', () => {
    const sim = richGame('attack', 'island');
    const { player: p } = sim.state;
    const pack = structuredClone(p.pack);
    const inCell = structuredClone(p.lost!);
    die(sim, 'thirst');
    next(sim);
    const { fallen, packs, tick } = sim.state;
    expect(fallen).toHaveLength(2);
    expect(fallen[1]).toMatchObject({ nth: 2, name: 'Maren Quist', look: { cut: 'braid', clothes: 'wine' }, ashore: { tick: 1200 }, until: tick, cause: 'thirst', area: 'island', bags: [{ carried: pack }, inCell], home: { area: 'island' }, deeds: { built: 9, read: ['logbook'], taken: 2000 } });
    const heap = packs.find((k) => k.id === fallen[1]!.bags[0]!.pack)!;
    expect(heap).toMatchObject({ x: fallen[1]!.x, y: fallen[1]!.y, pack });
    // What the thief had in hand and the pack are two different things: a change of one does not reach the other.
    heap.pack[0]!.n = 99;
    expect(fallen[1]!.bags[0]!.carried).toEqual(pack);
  });
});

describe('what somebody has done', () => {
  it('is written down as it happens', () => {
    const sim = newGame({ seed: 5, area: 'island', peaceful: true });
    const { player: p } = sim.state;
    run(sim, 1);
    expect(p.deeds).toMatchObject({ since: 0, regions: ['coast'], beaten: 0, taken: null });
    const k = spawnKept(sim, 'watcher', p.x + 1, p.y);
    k.hp = 1;
    p.weapon = 'spear';
    p.pack = [{ item: 'spear', n: 1 }];
    p.facing = 0;
    until(sim, 6, () => p.deeds.beaten > 0, () => ({ action: true }));
    expect(p.deeds.beaten).toBe(1);
    const hare = spawnAnimal(sim, 'crab', p.x + 1, p.y);
    hare.hp = 1;
    until(sim, 6, () => p.deeds.hunted > 0, () => ({ action: true }));
    expect(p.deeds.hunted).toBe(1);
    put(sim, 'island', { x: mouthOf('tidewell').x, y: mouthOf('tidewell').y + 1 });
    goThrough(sim, 'tidewell');
    run(sim, 0.1);
    expect(p.deeds.caves).toEqual([]);
    until(sim, 10, () => p.area === 'island', () => ({ action: sim.state.tick % 30 < 25 }));
    until(sim, 10, () => p.area === 'tidewell', () => ({ action: sim.state.tick % 30 < 25 }));
    expect(p.deeds.caves).toEqual(['tidewell']);
    defeat(sim, 'boar');
    untilCell(sim);
    expect(p.deeds.taken).toBe(sim.state.tick);
  });
});

/* Where they land */

describe('a landing place', () => {
  const lands = MAPS.map((id) => getArea(id));
  it('is there for every region that has a shore, and at least two on every map', () => {
    for (const a of lands) {
      const shores = new Set<string>();
      for (let t = a.w; t < a.ground.length - a.w; t++) {
        if (solidGround(a, t % a.w, Math.floor(t / a.w)) || isWater(a.ground[t]!)) continue;
        // The open sea, and not a pond.
        if ([1, -1, a.w, -a.w].some((d) => isWater(a.ground[t + d]!) && !a.fresh[t + d])) shores.add(regionAt(a, (t % a.w) + 0.5, Math.floor(t / a.w) + 0.5));
      }
      expect(a.landings.length).toBeGreaterThanOrEqual(2);
      for (const l of a.landings) expect(regionAt(a, l.x, l.y)).toBe(l.region);
      expect([...shores].filter((r) => !a.landings.some((l) => l.region === r)), a.id).toEqual([]);
    }
  });

  it('is dry, open, near fresh water and food, and lets one walk to every other with bare hands', () => {
    for (const a of lands) {
      const sim = newGame({ seed: 1, area: a.id, peaceful: true });
      const all = flood(sim, a, a.landings[0]!, new Set());
      for (const { x, y } of a.landings) {
        const tile = Math.floor(y) * a.w + Math.floor(x);
        const where = `${a.id} ${x},${y}`;
        expect(all.has(tile), where).toBe(true);
        expect(isWater(a.ground[tile]!), where).toBe(false);
        // Room to stand up and to walk off in all directions but the sea.
        for (const n of a.nodes) if (Math.hypot(n.x - x, n.y - y) < 1.2) expect.fail(`${n.kind} on the landing at ${where}`);
        const within = (r: number, ok: (t: number) => boolean) => [...all].some((t) => Math.hypot((t % a.w) + 0.5 - x, Math.floor(t / a.w) + 0.5 - y) < r && [0, 1, -1, a.w, -a.w].some((d) => ok(t + d)));
        expect(within(45, (t) => a.fresh[t] === 1), `fresh water near ${where}`).toBe(true);
      }
    }
  });

  it.each(MAPS.flatMap((area) => [10, 150, 300, 400].map((time) => [area, time] as const)))('on the map "%s" is empty of whatever attacks people, %i seconds into the day, for most of a minute at least', (area, time) => {
    const map = getArea(area);
    const all = map.landings;
    try {
      for (const l of all) {
        const sim = newGame({ seed: 3, area });
        const s = sim.state;
        clock(sim, 5, time);
        atStage(sim, 'probe', 60);
        put(sim, area, l);
        for (const [i, kind] of (['boar', 'boar', 'deer'] as const).entries()) spawnAnimal(sim, kind, l.x + 2 + i, l.y);
        for (let i = 0; i < 3; i++) Object.assign(spawnKept(sim, 'watcher', l.x, l.y - 3 - i), { mode: 'charge' });
        run(sim, 0.1);
        // Falls right there, among all of them, and there is no other place to land.
        die(sim);
        map.landings = [l];
        next(sim);
        const p = s.player;
        expect({ x: p.x, y: p.y }).toEqual({ x: l.x, y: l.y });
        expect(s.kept.filter((k) => k.area === area)).toEqual([]);
        expect(Object.keys(s.groups)).toEqual([]);
        expect(s.animals.filter((an) => ANIMALS[an.kind].fights && Math.hypot(an.x - p.x, an.y - p.y) < ASHORE.clear)).toEqual([]);
        expect(s.animals.some((an) => an.kind === 'deer' && an.angry <= 0)).toBe(true);
        run(sim, 40);
        expect(p.hp, l.region).toBe(PLAYER.maxHealth);
        // The test map is so small that somebody who only watches is never far.
        if (area === 'island') expect(s.kept.filter((k) => Math.hypot(k.x - p.x, k.y - p.y) < 20)).toEqual([]);
      }
    } finally {
      map.landings = all;
    }
  });

  it('is in another region than the one they fell in, wherever that was, also under the ground', () => {
    const island = getArea('island');
    const sim = newGame({ seed: 9, area: 'island', peaceful: true });
    const seen = new Set<string>();
    const rng = Rng.seeded(5);
    const all = [...flood(sim, island, island.spawn, new Set())];
    for (let i = 0; i < 60; i++) {
      const came = sim.state.player.ashore;
      const t = rng.pick(all);
      const cave = i % 4 === 3 ? CAVE_IDS[i % 16 >> 2] : null;
      if (cave) put(sim, cave, getArea(cave).spawn);
      else put(sim, 'island', { x: (t % island.w) + 0.5, y: Math.floor(t / island.w) + 0.5 });
      const at = cave ? mouthOf(cave) : sim.state.player;
      const here = regionAt(island, at.x, at.y);
      const before = regionAt(island, came.x, came.y);
      die(sim, rng.pick(CAUSES));
      const events = next(sim);
      const p = sim.state.player;
      const now = regionAt(island, p.x, p.y);
      expect(p.area).toBe('island');
      expect(now).not.toBe(here);
      expect(now).not.toBe(before);
      expect(events.at(-1)).toEqual({ type: 'landed', x: p.x, y: p.y });
      expect(island.landings).toContainEqual({ region: now, x: p.x, y: p.y });
      seen.add(now);
    }
    expect([...seen].sort()).toEqual([...new Set(island.landings.map((l) => l.region))].sort());
  });

  it('is far from the last one on a map that is all one region', () => {
    const sim = newGame({ seed: 9, area: 'test', peaceful: true });
    const { x, y } = sim.state.player;
    die(sim);
    next(sim);
    expect(Math.hypot(sim.state.player.x - x, sim.state.player.y - y)).toBeGreaterThan(20);
  });
});

/* The bag, and what is needed to finish */

/** Every tile that somebody with nothing in their hands can get to, on the map and in every cave that lets them in. Worked out apart from the game (`flood`), and with what is built. */
function reachable(sim: Sim): Map<AreaId, Set<number>> {
  const { player: p, packs, nodes } = sim.state;
  const land = getArea(p.area);
  const wall = (id: AreaId) => {
    const a = getArea(id);
    const all = flood(sim, a, id === p.area ? p : a.spawn, new Set());
    // Only pieces that nobody walks through are left out here, so a ring of them has to be looked at by the test that builds one.
    for (const t of all) if (sim.base.blocks(a, t, 'player')) all.delete(t);
    return all;
  };
  const out = new Map<AreaId, Set<number>>([[p.area, wall(p.area)]]);
  for (const { id, mouth, shut } of land.places) {
    if (!mouth || !PLACES[id].cave) continue;
    const cave = id as CaveId;
    const open = PLACES[id].cave === 'open' || (shut !== undefined && nodes[land.id]?.[shut]?.cleared) || packs.some((k) => k.area === cave);
    if (open) out.set(cave, wall(cave));
  }
  return out;
}

/** Walks up to every heap that holds something needed and takes it, with the buttons that a player has. */
function fetchAll(sim: Sim): Set<ItemId> {
  const p = () => sim.state.player;
  const got = new Set<ItemId>();
  const land = p().area;
  for (const { id, area } of sim.state.packs.filter((k) => k.pack.some((o) => ITEMS[o.item].required))) {
    const heap = sim.state.packs.find((k) => k.id === id)!;
    if (area !== land) {
      const m = mouthOf(area);
      standAt(sim, m.x, m.y + 1.2, -Math.PI / 2);
      until(sim, 8, () => p().area === area, () => ({ action: sim.state.tick % 30 < 25 }));
      expect(p().area, `into the ${area}`).toBe(area);
    }
    const tiles = [...(area === land ? reachable(sim).get(area)! : flood(sim, sim.area, sim.area.spawn, new Set()))];
    const { w } = sim.area;
    expect(tiles, `${area} ${heap.x},${heap.y}`).toContain(Math.floor(heap.y) * w + Math.floor(heap.x));
    p().pack = [];
    standAt(sim, heap.x, heap.y);
    run(sim, 0.2);
    until(sim, 4, () => !sim.state.packs.some((k) => k.id === id), () => ({ action: pickTarget(sim)?.verb === 'recover' && sim.state.tick % 10 < 5 }));
    expect(sim.state.packs.some((k) => k.id === id), `${area} still has the pack`).toBe(false);
    for (const o of p().pack) if (ITEMS[o.item].required) got.add(o.item);
    // Out again at once: the way was looked at already.
    if (area !== land) {
      goThrough(sim, area as CaveId);
      run(sim, 0.1);
      expect(p().area).toBe(land);
    }
  }
  return got;
}

const floors = (id: CaveId, ok: (t: number) => boolean) => {
  const a = getArea(id);
  return [...a.cave!.rooms.keys()].filter((t) => a.cave!.rooms[t] && !a.solid[t] && a.nodeAt[t]! < 0 && ok(t)).map((t) => ({ x: (t % a.w) + 0.5, y: Math.floor(t / a.w) + 0.5 }));
};
const roomTile = (id: CaveId, room: number) => floors(id, (t) => getArea(id).cave!.rooms[t] === 1 << room)[0]!;
const lastRoom = (id: CaveId) => Math.floor(Math.log2(Math.max(...getArea(id).cave!.rooms)));
/** Where no light falls. */
const darkest = (id: CaveId) => {
  const from = (o: { x: number; y: number }) => Math.min(...[...getArea(id).cave!.lamps, getArea(id).spawn].map((l) => Math.hypot(l.x - o.x, l.y - o.y)));
  return floors(id, () => true).sort((p, q) => from(q) - from(p))[0]!;
};
const clearAll = (sim: Sim) => {
  for (const id of ['island', 'rootcellar', 'sump'] as const) {
    for (const n of getArea(id).nodes) if (n.name && n.kind !== 'spores') sim.nodeChange(id, n.tile).cleared = n.name;
  }
};
const deepest = (sim: Sim) => {
  const a = getArea('island');
  const t = [...a.ground.keys()].find((o) => a.ground[o] === G.shallow && !a.fresh[o] && [1, -1, a.w, -a.w].every((d) => isWater(a.ground[o + d]!)) && [2, 3].some((d) => a.ground[o + d] === G.deep));
  return put(sim, 'island', { x: (t! % a.w) + 0.5, y: Math.floor(t! / a.w) + 0.5 });
};

const PLACES_TO_DIE: Record<string, (sim: Sim) => void> = {
  'at a landing': () => {},
  'in deep water': (sim) => {
    deepest(sim);
    sim.state.player.x += 3;
  },
  'at the edge of deep water': deepest,
  'at the mouth of the Rootcellar, on the way in': (sim) => put(sim, 'island', { x: mouthOf('rootcellar').x, y: mouthOf('rootcellar').y + 0.6 }),
  'in the Rootcellar, behind what closes it': (sim) => put(sim, 'rootcellar', getArea('rootcellar').spawn),
  'in the last room of the Rootcellar': (sim) => put(sim, 'rootcellar', roomTile('rootcellar', lastRoom('rootcellar'))),
  'in the Sump, before the spores': (sim) => put(sim, 'sump', getArea('sump').spawn),
  'in the Sump, behind the spores': (sim) => put(sim, 'sump', roomTile('sump', 4)),
  'in black water': (sim) => put(sim, 'sump', floors('sump', (t) => getArea('sump').ground[t] === G.chill)[0]!),
  'in the Choir': (sim) => put(sim, 'choir', getArea('choir').spawn),
  'in the last room of the Choir': (sim) => put(sim, 'choir', roomTile('choir', 5)),
  'in the cell': (sim) => put(sim, 'tidewell', getArea('tidewell').cave!.wake!),
  'in the black room of the Tidewell': (sim) => put(sim, 'tidewell', darkest('tidewell')),
  'in the way out of the Tidewell': (sim) => put(sim, 'tidewell', getArea('tidewell').spawn),
  'in a base that is walled in on all sides': (sim) => {
    put(sim, 'island', { x: 72.5, y: 110.5 });
    for (const n of sim.area.nodes) if (Math.hypot(n.x - 72, n.y - 110) < 6) sim.nodeChange('island', n.tile).back = 1e9;
    for (let i = -2; i <= 2; i++) for (const [x, y] of [[i, -2], [i, 2], [-2, i], [2, i]] as const) if (!sim.base.at(sim.area, (110 + y) * sim.area.w + 72 + x)) raise(sim, 'wall', 72 + x, 110 + y);
  },
};

describe('what the dead have left', () => {
  it.each(Object.keys(PLACES_TO_DIE))('%s, everything that is needed can be had again with bare hands', (where) => {
    let sim = newGame({ seed: 2, area: 'island', peaceful: true });
    const s = sim.state;
    clearAll(sim);
    for (const id of CAVE_IDS) s.caves[id] = { rooms: 0, laid: getArea(id).cave!.gear.map((g) => g.item) };
    PLACES_TO_DIE[where]!(sim);
    const p = s.player;
    p.pack = [...KEY_GEAR.map((item) => ({ item, n: 1 })), { item: 'wood', n: 9 }];
    p.weapon = 'machete';
    // The body stays where it has been put, also where nobody could have walked to.
    p.captured = true;
    Object.assign(p, { defeated: true, hp: 0, cause: 'warmth' });
    const at = { x: p.x, y: p.y, area: p.area };
    expect(isFinal(sim)).toBe(true);
    sim = reload(sim);
    const said = endingOf(sim);
    const land = nextLanding(sim);
    next(sim);
    const { packs, fallen, player } = sim.state;
    expect(player).toMatchObject({ x: land.x, y: land.y, area: 'island' });
    expect(packs).toHaveLength(1);
    expect(packs[0]!.area).toBe(at.area);
    const all = reachable(sim).get(at.area)!;
    const a = getArea(at.area);
    expect(all.has(Math.floor(packs[0]!.y) * a.w + Math.floor(packs[0]!.x)), `${packs[0]!.x}, ${packs[0]!.y}`).toBe(true);
    // Nearer than any other that would do, and not moved at all where it is good as it is.
    const moved = Math.hypot(packs[0]!.x - at.x, packs[0]!.y - at.y);
    if (/landing|cell$|way out|before the spores|closes it/.test(where)) expect(moved, where).toBeLessThan(0.01);
    else console.log(`${where}: moved ${moved.toFixed(1)} m`);
    expect(fallen[0]).toMatchObject({ x: packs[0]!.x, y: packs[0]!.y, area: at.area, bags: [{ pack: packs[0]!.id, carried: packs[0]!.pack }] });
    expect(said.bags).toEqual([at.area === 'island' ? regionAt(a, packs[0]!.x, packs[0]!.y) : at.area]);
    expect([...fetchAll(sim)].sort()).toEqual([...KEY_GEAR].sort());
    expect(finishes(sim)).toBe(true);
  });

  it('is brought to where it can be had if it was lying out of reach already: a bag to the nearest place, and a loose thing back to its cave', () => {
    const sim = newGame({ seed: 2, area: 'island', peaceful: true });
    const s = sim.state;
    clearAll(sim);
    s.caves = { tidewell: { rooms: 0, laid: ['machete', 'lantern'] }, rootcellar: { rooms: 0, laid: ['steelPick'] }, sump: { rooms: 0, laid: ['filterMask', 'modulator'] } };
    const behind = roomTile('sump', 4);
    const choir = getArea('choir').spawn;
    s.drops = [
      { id: sim.id(), area: 'sump', ...behind, item: 'filterMask', n: 1, delay: 0 }, { id: sim.id(), area: 'sump', x: behind.x + 0.2, y: behind.y, item: 'wood', n: 1, delay: 0 },
      { id: sim.id(), area: 'choir', x: choir.x, y: choir.y, item: 'modulator', n: 1, delay: 0 },
    ];
    s.packs = [{ id: sim.id(), area: 'sump', x: behind.x, y: behind.y, pack: [{ item: 'machete', n: 1 }, { item: 'steelPick', n: 1 }, { item: 'lantern', n: 1 }], weapon: null, quick: null }];
    die(sim);
    next(sim);
    expect(gearWrong(sim, { landed: true })).toBeNull();
    expect(finishes(sim)).toBe(true);
    for (const item of ['filterMask', 'modulator'] as const) expect(whereabouts(sim, item), item).toMatchObject([{ in: 'source', area: 'sump' }]);
    // Nobody needs the wood.
    expect(s.drops.map((d) => d.item).sort()).toEqual(['filterMask', 'modulator', 'wood']);
    expect([...fetchAll(sim)].sort()).toEqual(['lantern', 'machete', 'steelPick']);
  });

  it('leaves alone what still lies where the cave has had it from the beginning', () => {
    const sim = newGame({ seed: 2, area: 'island', peaceful: true });
    clearAll(sim);
    goThrough(sim, 'sump');
    run(sim, 0.1);
    const lying = structuredClone(sim.state.drops.filter((d) => ITEMS[d.item].required));
    expect(lying.length).toBeGreaterThan(0);
    die(sim);
    next(sim);
    expect(sim.state.drops.filter((d) => ITEMS[d.item].required)).toEqual(lying);
  });

  it('stays for as many of them as are remembered, and after that only what is needed', () => {
    let sim = newGame({ seed: 2, area: 'island', peaceful: true });
    clearAll(sim);
    for (const id of CAVE_IDS) sim.state.caves[id] = { rooms: 0, laid: getArea(id).cave!.gear.map((g) => g.item) };
    const rng = Rng.seeded(3);
    const island = getArea('island');
    const all = [...flood(sim, island, island.spawn, new Set())];
    for (let i = 0; i < REMEMBERED + 6; i++) {
      const t = rng.pick(all);
      put(sim, 'island', { x: (t % island.w) + 0.5, y: Math.floor(t / island.w) + 0.5 });
      sim.state.player.pack = [{ item: 'wood', n: 5 }, ...(i === 0 ? KEY_GEAR.map((item) => ({ item, n: 1 })) : [])];
      die(sim);
      next(sim);
      sim = reload(sim);
      expect(wrongWith(sim, true)).toBeNull();
    }
    const { fallen, packs } = sim.state;
    expect(fallen).toHaveLength(REMEMBERED);
    expect(fallen.map((o) => o.nth)).toEqual(Array.from({ length: REMEMBERED }, (_, i) => i + 7));
    const names = fallen.map((o) => o.name);
    expect(new Set([...names, sim.state.player.name].flatMap((n) => n.split(' '))).size).toBe(2 * (REMEMBERED + 1));
    // One for each that is remembered, and the one that holds what is needed.
    expect(packs).toHaveLength(REMEMBERED + 1);
    expect(packs[0]!.pack.map((o) => o.item).sort()).toEqual([...KEY_GEAR].sort());
    expect([...fetchAll(sim)].sort()).toEqual([...KEY_GEAR].sort());
  });
});

describe('what was never fetched from the cell', () => {
  const OWN = [{ item: 'machete', n: 1 }, { item: 'steelPick', n: 1 }, { item: 'torch', n: 1, wear: 30.5 }, { item: 'wood', n: 9 }] as const;
  const stacks = () => OWN.map((o) => ({ ...o }));
  /** Somebody who wakes in the cell, and has all of this in the heap in the next room. */
  function taken(sim = newGame({ seed: 2, area: 'island', peaceful: true }), pack: Player['pack'] = stacks()): Sim {
    sim.state.player.pack = pack;
    defeat(sim, 'kept');
    untilCell(sim);
    run(sim, 0.1);
    return sim;
  }
  const heapIn = (sim: Sim) => sim.state.packs.find((k) => k.area === 'tidewell')!;
  /** Next to the heap, with the button that takes it up. */
  function fetch(sim: Sim): void {
    const { id, x, y } = heapIn(sim);
    const { player: p, packs } = sim.state;
    const n = p.pack.length;
    standAt(sim, x, y);
    run(sim, 0.2);
    until(sim, 4, () => p.pack.length > n || !packs.some((k) => k.id === id), () => ({ action: pickTarget(sim)?.verb === 'recover' && sim.state.tick % 10 < 5 }));
  }

  it('is in the record of whoever dies in the cell, and the page says where it is', () => {
    const sim = reload(die(reload(taken())));
    const { id } = heapIn(sim);
    expect(endingOf(sim).bags).toEqual(['tidewell']);
    next(sim);
    expect(sim.state.fallen).toMatchObject([{ area: 'tidewell', bags: [{ pack: id, carried: stacks() }] }]);
    expect(sim.state.fallen[0]!.bags).toHaveLength(1);
    expect(heapIn(sim)).toMatchObject({ id, pack: stacks() });
  });

  it('is in it as well if they got out without it, beside what they had with them by then', () => {
    for (const later of [[], [{ item: 'berries' as const, n: 4 }]]) {
      let sim = taken();
      const { id } = heapIn(sim);
      goThrough(sim, 'tidewell');
      run(sim, 0.2);
      put(sim, 'island', { x: 72.5, y: 110.5 });
      sim.state.player.pack = structuredClone(later);
      sim = reload(die(reload(sim)));
      expect(endingOf(sim).bags).toEqual(later.length ? ['pinewood', 'tidewell'] : ['tidewell']);
      next(sim);
      const { bags, x, y } = sim.state.fallen[0]!;
      expect(bags.at(-1)).toEqual({ pack: id, carried: stacks() });
      expect(bags).toHaveLength(1 + later.length);
      if (!later.length) continue;
      expect(bags[0]!.carried).toEqual(later);
      expect(sim.state.packs.find((k) => k.id === bags[0]!.pack)).toMatchObject({ area: 'island', x, y, pack: later });
    }
  });

  it('is one with what they had gathered since if that comes onto the same heap', () => {
    const sim = taken();
    const { id, x, y } = heapIn(sim);
    sim.state.player.pack = [{ item: 'stone', n: 3 }];
    standAt(sim, x, y);
    die(sim);
    expect(endingOf(sim).bags).toEqual(['tidewell']);
    next(sim);
    expect(sim.state.fallen[0]!.bags).toEqual([{ pack: id, carried: [{ item: 'stone', n: 3 }, ...stacks()] }]);
    expect(sim.state.packs).toHaveLength(1);
  });

  it('is nothing any more once they have it back, also if things of others are left there', () => {
    const sim = taken();
    die(sim);
    next(sim);
    // The next one is brought to the same cell, and their things come onto the same heap.
    const torches = (from: number, n: number) => Array.from({ length: n }, (_, i) => ({ item: 'torch' as const, n: 1, wear: from + i }));
    const room = packSize({ pack: [] });
    const mine = torches(1, room);
    taken(sim, structuredClone(mine));
    const p = sim.state.player;
    const { id } = heapIn(sim);
    expect(sim.state.packs).toMatchObject([{ id, pack: [...mine, ...stacks()] }]);
    expect(p.lost).toEqual({ pack: id, carried: mine });
    // The bag has no room for all of it. What is needed comes first, whoever it belonged to, and of the rest their own.
    fetch(sim);
    expect(p.pack.slice(0, 2).map((o) => o.item)).toEqual(['machete', 'steelPick']);
    expect(p.lost).toEqual({ pack: id, carried: mine.slice(room - 2) });
    p.pack = torches(50, room - 2);
    fetch(sim);
    expect(p.lost).toBeNull();
    expect(heapIn(sim).pack).toEqual(stacks().slice(2));
    die(sim);
    expect(endingOf(sim).bags).toEqual(['tidewell']);
    put(sim, 'island', { x: 72.5, y: 110.5 });
    expect(endingOf(sim).bags).toEqual(['pinewood']);
  });

  it('is nothing once they have fetched all of it in one go', () => {
    const sim = taken();
    fetch(sim);
    expect(sim.state.player).toMatchObject({ lost: null, pack: stacks() });
    expect(sim.state.packs).toEqual([]);
    put(sim, 'island', { x: 72.5, y: 110.5 });
    die(sim);
    expect(endingOf(sim).bags).toEqual(['pinewood']);
  });

  it('does not pile up in one heap for ever: it goes with those who are forgotten, but for what is needed', () => {
    let sim = newGame({ seed: 2, area: 'island', peaceful: true });
    for (const id of CAVE_IDS) sim.state.caves[id] = { rooms: 0, laid: getArea(id).cave!.gear.map((g) => g.item) };
    const gear = KEY_GEAR.map((item) => ({ item, n: 1 }));
    for (let i = 1; i <= REMEMBERED + 5; i++) {
      // Every bag can be told from every other by how worn the torch is.
      taken(sim, [{ item: 'torch', n: 1, wear: i }, { item: 'wood', n: 30 }, ...(i === 1 ? gear : [])]);
      die(sim);
      next(sim);
      sim = reload(sim);
    }
    const { packs, fallen } = sim.state;
    expect(packs).toHaveLength(1);
    expect(packs[0]!.pack.filter((o) => o.item === 'torch').map((o) => o.wear)).toEqual(fallen.map((o) => o.nth).reverse());
    expect(packs[0]!.pack.filter((o) => ITEMS[o.item].required).map((o) => o.item).sort()).toEqual([...KEY_GEAR].sort());
    expect(packs[0]!.pack).toHaveLength(2 * REMEMBERED + KEY_GEAR.length);
    for (const { nth, bags } of fallen) expect(bags).toEqual([{ pack: packs[0]!.id, carried: [{ item: 'torch', n: 1, wear: nth }, { item: 'wood', n: 30 }] }]);
    put(sim, 'tidewell', heapIn(sim));
    fetch(sim);
    expect(sim.state.player.pack.map((o) => o.item)).toEqual(expect.arrayContaining([...KEY_GEAR]));
  });
});

describe('what is said about a bag', () => {
  /** Presses until something is taken out of the heap with this number, and gives back what was said about it. */
  function take(sim: Sim, id: number) {
    const heap = sim.state.packs.find((k) => k.id === id)!;
    put(sim, heap.area, heap);
    let said;
    for (let i = 0; i < 120 && !said; i++) {
      sim.step({ move: { x: 0, y: 0 }, action: pickTarget(sim)?.verb === 'recover' && i % 10 < 5, dodge: false, quick: false, commands: [], view: 0 });
      said = sim.events.find((e) => e.type === 'packBack');
    }
    return said;
  }
  const leave = (sim: Sim) => {
    goThrough(sim, 'tidewell');
    return sim.events.findLast((e) => e.type === 'entered');
  };
  const GEAR: Player['pack'] = [{ item: 'hideCoat', n: 1 }, { item: 'machete', n: 1 }];
  /** Somebody died on the island with gear in the bag. */
  function withGear(quick: ItemId | null = null, more: Player['pack'] = []): Sim {
    const sim = newGame({ seed: 2, area: 'island', peaceful: true });
    Object.assign(sim.state.player, { pack: [...structuredClone(GEAR), ...more], quick });
    die(sim);
    next(sim);
    sim.state.player.pack = [];
    return sim;
  }

  it('is whose it was, and never that it is theirs if they have never had it', () => {
    const sim = withGear();
    const { name, bags } = sim.state.fallen[0]!;
    expect(take(sim, bags[0]!.pack)).toMatchObject({ left: 0, of: name });
    expect(sim.state.player.pack).toEqual(GEAR);
  });

  it('is that it was left there if nobody is remembered who did', () => {
    const sim = withGear();
    const { pack } = sim.state.fallen.pop()!.bags[0]!;
    expect(take(sim, pack)).toMatchObject({ left: 0, of: null });
  });

  it('in the cell is that it is their own, until they have it back, and then whose the rest is', () => {
    const sim = newGame({ seed: 2, area: 'island', peaceful: true });
    const taken = (pack: Player['pack']) => {
      sim.state.player.pack = pack;
      defeat(sim, 'kept');
      untilCell(sim);
      run(sim, 0.1);
    };
    taken(structuredClone(GEAR));
    const own = leave(reload(sim));
    expect(own).toMatchObject({ left: true });
    expect(own).not.toHaveProperty('of');
    die(sim);
    next(sim);
    const { name } = sim.state.fallen[0]!;
    // Before they have been there themselves, and then with things of both of them on one heap.
    goThrough(sim, 'tidewell');
    expect(leave(sim)).toMatchObject({ left: true, of: name });
    taken([{ item: 'spear', n: 1 }]);
    const { id } = sim.state.packs.find((k) => k.area === 'tidewell')!;
    const mine = reload(sim);
    expect(leave(mine)).not.toHaveProperty('of');
    sim.state.player.lost = null;
    expect(take(sim, id)).toMatchObject({ of: name });
  });

  it('puts a decoy on the quick button of the one who chose it, and of nobody else', () => {
    const tins: Player['pack'] = [{ item: 'decoy', n: 2 }];
    const other = withGear('decoy', tins);
    take(other, other.state.fallen[0]!.bags[0]!.pack);
    expect(other.state.player).toMatchObject({ quick: null, pack: [...GEAR, ...tins] });
    // What is eaten or bound around a wound does no harm there.
    const fed = withGear('bandage', [{ item: 'bandage', n: 2 }]);
    take(fed, fed.state.fallen[0]!.bags[0]!.pack);
    expect(fed.state.player.quick).toBe('bandage');

    const own = newGame({ seed: 2, area: 'island', peaceful: true });
    Object.assign(own.state.player, { pack: structuredClone(tins), quick: 'decoy' });
    defeat(own, 'kept');
    untilCell(own);
    run(own, 0.1);
    take(own, own.state.packs[0]!.id);
    expect(own.state.player.quick).toBe('decoy');
  });
});

describe('a decoy that rattles when somebody dies', () => {
  const tin = (sim: Sim, x: number, y: number, more = {}) => {
    const d = { id: sim.id(), area: sim.state.player.area, x, y, from: { x, y }, air: 0, left: DECOY.rattles, blows: DECOY.blows, told: false, ...more };
    sim.state.decoys.push(d);
    return d;
  };

  it('goes on where it lies, or comes down first, says nothing to the next one, and leaves its scrap', () => {
    for (const air of [0, 0.4]) {
      const sim = newGame({ seed: 5, area: 'island' });
      sim.state.kept = [];
      const p = sim.state.player;
      const d = tin(sim, p.x + 2, p.y, { air });
      const at = { x: d.x, y: d.y };
      // Nothing moves until somebody else is there, and the landing takes no time.
      die(sim);
      const before = structuredClone(sim.state.decoys);
      run(sim, 3);
      expect(sim.state.decoys).toEqual(before);
      next(sim);
      expect(sim.state.decoys).toEqual(before);
      const on = reload(sim);
      expect(on.state.decoys).toEqual(before);
      const told: string[] = [];
      const seconds = until(on, DECOY.rattles + 2, (s) => (told.push(...s.events.map((e) => e.type)), !s.state.decoys.length));
      expect(seconds).toBeCloseTo(before[0]!.left + before[0]!.air, 0);
      expect(told).not.toContain('fooled');
      expect(told).not.toContain('unmoved');
      expect(on.state.drops).toContainEqual(expect.objectContaining({ item: DECOY.leaves, area: 'island', ...at }));
      expect(wrongWith(on, true)).toBeNull();
    }
  });

  it('leaves nobody behind who was on the way to it, and nobody comes to the shore for it', () => {
    const sim = newGame({ seed: 5, area: 'island' });
    const p = sim.state.player;
    const d = tin(sim, p.x + 3, p.y);
    sim.state.kept = [];
    Object.assign(spawnKept(sim, 'watcher', p.x + 9, p.y), { mode: 'lured', wise: true, heard: { x: d.x, y: d.y } });
    die(sim);
    next(sim);
    expect(sim.state.kept.filter((k) => k.area === 'island' && k.mode !== 'down')).toEqual([]);
    run(sim, DECOY.rattles + 1);
    expect(sim.state.kept.filter((k) => k.mode === 'lured' || Math.hypot(k.x - sim.state.player.x, k.y - sim.state.player.y) < 12)).toEqual([]);
    expect(wrongWith(sim, true)).toBeNull();
  });

  it('under the ground lies there with the guards at their posts again, who still know what it is', () => {
    const sim = newGame({ seed: 5, area: 'island' });
    // The first cave with a guard who can see.
    const sighted = (id: CaveId) => (goThrough(sim, id), sim.state.kept.find((k) => k.area === id && k.post && !KEPT[k.type].blind));
    const guard = CAVE_IDS.reduce<ReturnType<typeof sighted>>((found, id) => found ?? sighted(id) ?? (goThrough(sim, id), undefined), undefined)!;
    expect(sim.state.player.area).toBe(guard.area);
    const d = tin(sim, guard.x + 1, guard.y);
    Object.assign(guard, { mode: 'lured', wise: true, heard: { x: d.x, y: d.y } });
    die(sim);
    next(sim);
    expect(sim.state.player.area).toBe('island');
    expect(sim.state.decoys).toEqual([d]);
    expect(sim.state.kept.find((k) => k.id === guard.id)).toMatchObject({ mode: 'guard', wise: true });
    run(sim, DECOY.rattles + 1);
    expect(sim.state.decoys).toEqual([]);
    expect(sim.state.drops).toContainEqual(expect.objectContaining({ item: DECOY.leaves, area: guard.area }));
    expect(wrongWith(sim, true)).toBeNull();
  });

  it('is in the bag like anything else, counted in the account of the dead, and gone with those who are forgotten', () => {
    const sim = newGame({ seed: 5, area: 'island', peaceful: true });
    sim.state.player.pack = [{ item: 'decoy', n: 3 }, { item: 'paddedVest', n: 1 }, { item: 'lantern', n: 1 }];
    const { ashore } = sim.state.player;
    die(sim);
    next(sim);
    const { carried, pack: id } = sim.state.fallen[0]!.bags[0]!;
    expect(carried).toEqual([{ item: 'decoy', n: 3 }, { item: 'paddedVest', n: 1 }, { item: 'lantern', n: 1 }]);
    expect(ashore).toEqual(sim.state.fallen[0]!.ashore);
    for (let i = 0; i < REMEMBERED; i++) {
      sim.state.player.pack = [];
      die(sim);
      next(sim);
    }
    // Only what is needed to finish.
    expect(sim.state.packs.find((k) => k.id === id)!.pack).toEqual([{ item: 'lantern', n: 1 }]);
  });
});

describe('the place of somebody who died before', () => {
  it('can still be reached after the next one has built walls around it, and the heap is there too', () => {
    for (const pack of [[{ item: 'machete' as const, n: 1 }], []]) {
      const sim = newGame({ seed: 2, area: 'island', peaceful: true });
      const s = sim.state;
      put(sim, 'island', { x: 72.5, y: 110.5 });
      s.player.pack = structuredClone(pack);
      die(sim);
      next(sim);
      const was = { ...s.fallen[0]! };
      // Nothing can be built on a journal, so this one lies outside.
      Object.assign(s.fallen[0]!.journal, { x: 72.5, y: 118.5 });
      put(sim, 'island', { x: 72.5, y: 120.5 });
      PLACES_TO_DIE['in a base that is walled in on all sides']!(sim);
      // Of a base of their own some walls would be gone. These belong to a ruin already, and stay.
      for (const o of s.structures) o.ruin = 1;
      put(sim, 'island', { x: 72.5, y: 120.5 });
      die(sim);
      next(sim);
      const now = s.fallen[0]!;
      expect(Math.hypot(now.x - was.x, now.y - was.y)).toBeGreaterThan(1);
      expect(reachable(sim).get('island')!.has(Math.floor(now.y) * sim.area.w + Math.floor(now.x))).toBe(true);
      for (const { pack: id } of now.bags) expect(s.packs.find((k) => k.id === id)).toMatchObject({ x: now.x, y: now.y });
      expect(now.bags).toHaveLength(pack.length);
    }
  });
});

/* Dying */

describe('the second defeat', () => {
  it.each(MAPS.flatMap((area) => CAUSES.map((cause) => [cause, area] as const)))('of %s on the map "%s" ends that survivor, and the first does not', (cause, area) => {
    const sim = armed(newGame({ seed: 6, area, peaceful: true }));
    const { player: first } = sim.state;
    // Hunger and thirst do it in the ordinary way, through the needs.
    const fall = () => {
      const p = sim.state.player;
      p.grace = 0;
      if (cause === 'thirst' || cause === 'hunger' || cause === 'warmth') {
        Object.assign(p.needs, { thirst: 100, hunger: 100, warmth: 100, [cause]: 0 });
        p.hp = 0.01;
        // The first one at night in the rain, the second one in black water, or it would get warmer again.
        if (cause === 'warmth' && !p.captured) {
          clock(sim, 5, 400);
          sim.state.weather = { ...sim.state.weather, now: 'rain', since: 0, until: 1e9 };
        } else if (cause === 'warmth') put(sim, 'sump', floors('sump', (t) => getArea('sump').ground[t] === G.chill)[0]!);
      } else {
        p.hp = 1;
        if (cause === 'spores') defeat(sim, 'spores');
        else hurtPlayer(sim, 14, 1, 0, cause === 'boar' ? 'boar' : undefined);
      }
      until(sim, 40, () => p.defeated);
      expect(p.cause).toBe(cause);
    };
    fall();
    expect(isFinal(sim)).toBe(false);
    untilCell(sim);
    expect(next(sim)).toEqual([]);
    expect(sim.state.player).toBe(first);
    fall();
    expect(isFinal(sim)).toBe(true);
    expect(endingOf(sim)).toMatchObject({ name: first.name, cause });
    // Whoever is taken off the test map is on the island from then on, because the cave is there.
    next(sim);
    expect(sim.state.player).toMatchObject({ nth: 2, captured: false, defeated: false, area: 'island' });
    expect(sim.state.fallen).toMatchObject([{ name: first.name, cause }]);
  });

  it('waits for the player, however long, and nothing but the next survivor leads on', () => {
    const sim = die(armed(newGame({ seed: 6, area: 'island' })));
    // Only the clock runs on for as long as the fall is shown.
    const now = (o: Sim) => hashState({ ...cloneState(o.state), tick: 0 });
    const was = now(sim);
    const inputs = scriptedInputs(3);
    for (let i = 0; i < 900; i++) sim.step({ ...inputs(), commands: [{ type: 'drop', item: 'berries', count: 1 }] });
    expect(now(sim)).toBe(was);
    expect(now(reload(sim))).toBe(was);
    expect(isFinal(reload(sim))).toBe(true);
    // Not even something that is no command at all.
    for (const o of [null, { type: 'nex' }, 7]) applyNow(sim, [o as never]);
    expect(now(sim)).toBe(was);
  });

  it('counts the days of each from their own landing', () => {
    const sim = newGame({ seed: 6, area: 'island', peaceful: true });
    const day = TIME.day * 30;
    sim.state.tick = Math.round(2.5 * day);
    die(sim);
    expect(endingOf(sim).days).toBeCloseTo(2.5, 2);
    next(sim);
    sim.state.tick += Math.round(1.25 * day);
    die(sim);
    expect(endingOf(sim).days).toBeCloseTo(1.25, 2);
  });

  it('gives the same survivor in the same place, whenever the game is closed in between', () => {
    const one = die(armed(newGame({ seed: 6, area: 'island' })));
    const other = reload(one);
    next(one);
    next(other);
    expect(hashState(one.state)).toBe(hashState(other.state));
    const again = reload(other);
    const inputs = scriptedInputs(3);
    for (let i = 0; i < 1500; i++) {
      const input = inputs();
      one.step(input);
      again.step(input);
    }
    expect(hashState(one.state)).toBe(hashState(again.state));
  });

  it.each([2, 5])('comes once to each of %i survivors in a row, each of whom has been to the cell, with the game closed between any two steps', (n) => {
    for (const area of MAPS) {
      let sim = armed(newGame({ seed: 11, area }));
      const names = [sim.state.player.name];
      const looks = [JSON.stringify(sim.state.player.look)];
      for (let i = 1; i <= n; i++) {
        const p = () => sim.state.player;
        expect(p()).toMatchObject({ nth: i, captured: false, defeated: false });
        run(sim, 3);
        sim = reload(sim);
        defeat(sim, CAUSES[i % CAUSES.length]!);
        run(sim, 0.5);
        sim = reload(sim);
        expect(isFinal(sim)).toBe(false);
        const taken = untilCell(sim).find((e) => e.type === 'captured');
        expect(taken).toMatchObject({ cause: CAUSES[i % CAUSES.length] });
        sim = reload(sim);
        expect(p()).toMatchObject({ nth: i, captured: true, held: true, area: 'tidewell' });
        run(sim, 2);
        sim = reload(sim);
        p().hp = 1;
        p().grace = 0;
        hurtPlayer(sim, 14, 1, 0);
        expect(isFinal(sim)).toBe(true);
        sim = reload(sim);
        next(sim);
        sim = reload(sim);
        names.push(p().name);
        looks.push(JSON.stringify(p().look));
        expect(wrongWith(sim, true)).toBeNull();
      }
      expect(new Set(names).size).toBe(n + 1);
      expect(new Set(looks).size).toBe(n + 1);
      expect(sim.state.fallen.map((o) => o.name)).toEqual(names.slice(0, -1));
    }
  });
});

describe('those who were after the one who died', () => {
  it('do not come for the next one: no raid in the same night, and attention is not above that of a quiet island', () => {
    for (const value of [10, 60, 95]) {
      const sim = newGame({ seed: 4, area: 'island' });
      const s = sim.state;
      put(sim, 'island', { x: 72.5, y: 110.5 });
      bare(sim);
      for (let x = 69; x < 76; x++) raise(sim, x === 72 ? 'gate' : 'wall', x, 107);
      clock(sim, 4, 345);
      atStage(sim, value > 80 ? 'raid' : value > 50 ? 'probe' : 'watch', value);
      s.attention.loud = { area: 'island', x: 72, y: 110 };
      if (value > 80) {
        s.attention.raid = { ...planRaid(sim), at: s.tick + 10 };
        run(sim, 2);
        expect(s.kept.length).toBeGreaterThan(2);
      }
      const pieces = s.structures.map((o) => o.id);
      die(sim);
      next(sim);
      expect(s.attention).toMatchObject({ value: Math.min(value, ASHORE.attention), stage: 'watch', loud: null, raid: null });
      expect(s.quiet).toBe(s.tick + QUIET_OUT * 30);
      expect(s.kept).toEqual([]);
      expect(s.structures.every((o) => pieces.includes(o.id) && o.ruin === 1)).toBe(true);
      run(sim, 40);
      expect(s.kept.filter((k) => k.group && s.groups[k.group]?.errand)).toEqual([]);
      expect(s.attention.raid).toBeNull();
    }
    expect(ASHORE.attention).toBeLessThan(STAGES.scout);
    expect(ATTENTION.afterRaid).toBeGreaterThan(ASHORE.attention);
  });

  it('go back to their posts under the ground, and a thief is gone with what is not needed', () => {
    const sim = newGame({ seed: 4, area: 'island' });
    goThrough(sim, 'tidewell');
    run(sim, 0.5);
    const { kept } = sim.state;
    const guards = kept.filter((k) => k.post);
    expect(guards.length).toBeGreaterThan(0);
    for (const k of guards) Object.assign(k, { mode: 'hunt', x: sim.state.player.x + 1, y: sim.state.player.y - 1 });
    die(sim);
    next(sim);
    for (const k of sim.state.kept.filter((o) => o.area === 'tidewell')) expect([k.x, k.y, ['hunt', 'charge'].includes(k.mode)]).toEqual([k.post!.x, k.post!.y, false]);
    // And back in there nobody is at the entrance.
    expect(sim.state.kept.filter((k) => k.area === 'island')).toEqual([]);
  });
});

it('fits into the budget of a save with as many records as there can be', () => {
  const sim = richGame('attack', 'island');
  const s = sim.state;
  for (let i = 0; i < REMEMBERED + 2; i++) {
    armed(sim);
    s.player.deeds = { since: 9_999_999, beaten: 999, hunted: 999, built: 999, nights: 99, regions: ['coast', 'pinewood', 'fen', 'orchard', 'ridge'], caves: [...CAVE_IDS], read: Object.values(CLUES_OF).flat(), opened: ['island rootcellar', 'island sump', 'rootcellar 0-6', 'rootcellar 4-5', 'sump 0-6'], taken: 9_999_999, out: true, first: { built: { kind: 'standingTorch', tick: 9_999_999 }, beaten: 9_999_999 }, raids: 99, raided: false, mended: 999, ruins: s.fallen.map((o) => o.name) };
    // Nobody has more to leave than one full bag in the cell and another where they fell.
    const lost = { id: sim.id(), area: 'tidewell' as const, x: 33.5, y: 20.5, pack: structuredClone(s.player.pack), weapon: null, quick: null };
    s.player.lost = { pack: throwDown(sim, lost).id, carried: structuredClone(s.player.pack) };
    die(sim);
    next(sim);
  }
  const size = JSON.stringify(s.fallen).length;
  console.log(`${s.fallen.length} records: ${(size / 1024).toFixed(1)} KB, all of it ${(JSON.stringify(s).length / 1024).toFixed(1)} KB`);
  expect(size / REMEMBERED).toBeLessThan(2048);
});
const CLUES_OF = { all: ['marks', 'chart', 'logbook', 'seedJars', 'storeBook', 'sixCoats', 'rootSketch', 'pumpLog', 'waterMarks', 'wiringPlan', 'openRadio', 'nameRows', 'noteSheets', 'cutCoat', 'lastDiary'] as Player['deeds']['read'] };
