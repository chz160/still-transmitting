import { describe, expect, it } from 'vitest';
import { AnimalSigns } from '../../src/audio/animalSigns.ts';
import { Signs } from '../../src/audio/signs.ts';
import { Bot } from '../../src/bot/bot.ts';
import { wrongWith } from '../../src/bot/check.ts';
import { CAPTURE, CAVE_DOORWAYS, CAVE_GROUND, CAVES, type CavePlan } from '../../src/data/caves.ts';
import { CLUE_IDS, CLUES } from '../../src/data/clues.ts';
import { ITEMS } from '../../src/data/items.ts';
import { LIGHTS, TIME } from '../../src/data/light.ts';
import { NODES } from '../../src/data/nodes.ts';
import { PLACES, type CaveId } from '../../src/data/places.ts';
import { PLACE } from '../../src/data/tuning.ts';
import { newGame } from '../../src/sim/newGame.ts';
import { count } from '../../src/sim/pack.ts';
import { cloneState, openSave, seal, sumOf } from '../../src/sim/save.ts';
import { Sim } from '../../src/sim/sim.ts';
import { isOpen } from '../../src/sim/systems/caves.ts';
import { pickTarget } from '../../src/sim/systems/context.ts';
import { spawnKept } from '../../src/sim/systems/kept.ts';
import { inSight, inTheOpen, lightsAround, sees, sightRadius } from '../../src/sim/systems/light.ts';
import { defeat } from '../../src/sim/systems/needs.ts';
import { hurtStructure } from '../../src/sim/systems/structures.ts';
import { rob } from '../../src/sim/systems/theft.ts';
import { goThrough } from '../../src/sim/systems/ways.ts';
import { idleInput, type Input, type SimEvent } from '../../src/sim/types.ts';
import { G, type Area } from '../../src/sim/world/area.ts';
import { raiseCave } from '../../src/sim/world/cave.ts';
import { getArea, mouthOf } from '../../src/sim/world/world.ts';
import { bare, FIELD, raise, standAt } from '../helpers/build.ts';
import { breakOut, captive, FULL_PACK, untilCell } from '../helpers/captive.ts';
import { run, until } from '../helpers/inputs.ts';
import { openSafe } from '../helpers/puzzler.ts';

const cave = getArea('tidewell');
const own = cave.cave!;
const plan = CAVES.tidewell;
const ALL = Object.keys(CAVES) as CaveId[];
const press: Partial<Input> = { action: true };

/** A game in which the player stands before the mouth of the Tidewell on the third day. */
function before({ seed = 1, peaceful = false } = {}): Sim {
  const sim = newGame({ seed, area: 'island', peaceful });
  sim.state.animals = [];
  sim.state.tick = 2 * TIME.day * 30;
  const { x, y } = mouthOf('tidewell');
  standAt(sim, x, y + 1);
  run(sim, 0.1);
  return sim;
}
/** The same inside, with nobody else there unless that is asked for. */
function inside(o: { seed?: number; peaceful?: boolean; alone?: boolean } = {}): Sim {
  const sim = before(o);
  goThrough(sim, 'tidewell');
  if (o.alone !== false) sim.state.kept = [];
  return sim;
}
const reload = (sim: Sim): Sim => {
  const open = openSave(JSON.parse(JSON.stringify(seal(sim.state, 1, 'a', 'b'))), 'b');
  if (!('state' in open)) throw new Error(open.problem);
  return new Sim(open.state);
};
/** Where a letter stands in the plan. */
const at = (letter: string, { rows } = plan) => {
  const y = rows.findIndex((r) => r.includes(letter));
  return { x: rows[y]!.indexOf(letter) + CAVE_GROUND.margin + 0.5, y: y + CAVE_GROUND.margin + 0.5 };
};
const bitsAt = (a: Area, x: number, y: number) => a.cave!.rooms[Math.floor(y) * a.w + Math.floor(x)]!;
const isRock = (tile: number) => cave.ground[tile] === G.wall;

/** Every tile that can be walked to from a place. `shut` are the kinds of things that stay where they are. */
function walk(a: Area, from: { x: number; y: number }, shut: readonly string[]): Set<number> {
  const seen = new Set([Math.floor(from.y) * a.w + Math.floor(from.x)]);
  for (const t of seen) {
    for (const o of [t - 1, t + 1, t - a.w, t + a.w]) {
      const n = a.nodeAt[o]! >= 0 ? a.nodes[a.nodeAt[o]!]! : null;
      if (a.ground[o] !== G.wall && !a.solid[o] && !(n && shut.includes(n.kind))) seen.add(o);
    }
  }
  return seen;
}
const beside = (a: Area, all: Set<number>, { x, y }: { x: number; y: number }) => [-1, 0, 1].some((dy) => [-1, 0, 1].some((dx) => all.has((Math.floor(y) + dy) * a.w + Math.floor(x) + dx)));

describe('the plan of a cave', () => {
  it.each(ALL)('of %s has a room for every step, and only a doorway is in two of them', (id) => {
    const a = getArea(id);
    const digits = new Set<number>();
    for (let tile = 0; tile < a.ground.length; tile++) {
      const [x, y] = [(tile % a.w) - CAVE_GROUND.margin, Math.floor(tile / a.w) - CAVE_GROUND.margin];
      const bits = a.cave!.rooms[tile]!;
      expect(bits === 0, `${x},${y}`).toBe(a.ground[tile] === G.wall);
      if (!bits) continue;
      const rooms = [...Array(10).keys()].filter((d) => bits & (1 << d));
      rooms.forEach((d) => digits.add(d));
      expect(rooms.length, `${x},${y}`).toBe(CAVE_DOORWAYS.includes(CAVES[id].rows[y]![x]!) ? 2 : 1);
    }
    // These are in saved games. A room may be added, but none goes and none gets another name.
    expect([...digits].sort((p, q) => p - q)).toEqual({ tidewell: [1, 2, 3, 4, 5, 6, 7, 8], rootcellar: [0, 1, 2, 3, 4, 5, 6], sump: [0, 1, 2, 3, 4, 5, 6], choir: [0, 1, 2, 3, 4, 5] }[id]);
  });

  it('holds what the design says', () => {
    const holds = Object.fromEntries(ALL.map((id) => [id, getArea(id).cave!.gear.map((g) => g.item).sort()]));
    expect(holds).toEqual({ tidewell: ['lantern', 'machete'], rootcellar: ['steelPick'], sump: ['filterMask', 'modulator'], choir: [] });
    expect(ALL.map((id) => getArea(id).cave!.clues.length)).toEqual([3, 4, 4, 4]);
    for (const id of ALL) expect(getArea(id).cave!.clues.map((c) => c.id).sort()).toEqual([...CLUE_IDS].filter((c) => CLUES[c].cave === id).sort());
    expect(own.guards).toHaveLength(CAPTURE.guards);
    // The holding cells are in the Tidewell alone.
    expect(ALL.filter((id) => getArea(id).cave!.wake || getArea(id).cave!.heap || getArea(id).cave!.guards.length)).toEqual(['tidewell']);
    // Every one of these is a plain sentence, not one of the notes that come with #32.
    for (const id of CLUE_IDS) expect(CLUES[id].about.length).toBeLessThan(70);
  });

  it('lets bare hands get everywhere that matters: from the cell out, and from the mouth to all that is worth having. Only the nook behind the boulder takes a tool', () => {
    // From the cell only the door has to be broken, which needs no tool.
    for (const [from, shut] of [[own.wake!, ['boulder']], [cave.spawn, ['boulder', 'cellDoor']]] as const) {
      const all = walk(cave, from, shut);
      for (const to of [cave.spawn, ...own.gear, ...own.clues, own.heap!]) expect(beside(cave, all, to)).toBe(true);
      const closed = [...cave.ground.keys()].filter((t) => !isRock(t) && !cave.solid[t] && cave.nodeAt[t]! < 0 && !all.has(t));
      expect(new Set(closed.map((t) => own.rooms[t]! & ~bitsAt(cave, own.wake!.x, own.wake!.y))).has(bitsAt(cave, at('3').x, at('3').y))).toBe(true);
    }
    expect(NODES.cellDoor.harvest).toBe('force');
  });

  it('has no dead end where one could be lost for long: two ways lead from the mouth to the middle, whatever is shut', () => {
    // Without any one of the rooms between, the lantern can still be got to and brought out.
    const between = ['2', '5', '8'].map((d) => bitsAt(cave, at(d).x, at(d).y));
    for (const bit of between) {
      const without = { ...cave, solid: cave.solid.map((s, t) => (own.rooms[t] === bit ? 1 : s)) } as Area;
      expect(beside(cave, walk(without, cave.spawn, ['boulder', 'cellDoor']), own.gear.find((g) => g.item === 'lantern')!), String(bit)).toBe(true);
    }
  });

  it('hides nothing that lies on the floor or can be looked at behind rock, from whichever side the camera looks: there is floor all around it', () => {
    for (const [id, { rows, gear, clues, stations }] of Object.entries(CAVES)) {
      const heap = rows.some((r) => r.includes('P')) ? ['P'] : [];
      // What is locked in a safe does not lie on the floor. That has the rock at its back, and cave-views.spec.ts looks at it from all four sides.
      const loose = Object.keys(gear).filter((letter) => !stations?.[letter]);
      expect(Object.keys(gear).filter((letter) => !loose.includes(letter)), id).toEqual(id === 'tidewell' ? ['M'] : []);
      for (const letter of [...loose, ...Object.keys(clues), ...heap]) {
        const y = rows.findIndex((r) => r.includes(letter));
        const x = rows[y]!.indexOf(letter);
        const around = [-1, 0, 1].map((dy) => rows[y + dy]!.slice(x - 1, x + 2));
        expect(around.join(''), `${letter} in ${id}`).not.toMatch(/[# ]/);
        // Nor behind something that is as high as rock.
        expect(around.join(''), `${letter} in ${id}`).not.toMatch(/[tQDGRO]/);
      }
    }
  });

  it('gives the button to what there is to look at, and to nothing else that is in reach there', () => {
    for (const id of ALL) {
      const a = getArea(id);
      for (const c of a.cave!.clues) for (const n of [...a.nodes, a.spawn]) expect(Math.hypot(n.x - c.x, n.y - c.y), `${c.id}, ${JSON.stringify(n)}`).toBeGreaterThan(PLACE.lookReach + 0.8);
    }
  });

  const small: CavePlan = { ...plan, rows: ['######', '#1:2M#', '#X##A#', '######'], stations: {}, cable: [], gear: { M: 'filterMask' }, clues: { A: 'chart' } };

  it('is all that another cave takes, of any size, and nothing else has to know about it', () => {
    const a = raiseCave('sump', small);
    expect([a.w, a.h]).toEqual([6 + CAVE_GROUND.margin * 2, 4 + CAVE_GROUND.margin * 2]);
    expect(a.cave).toMatchObject({ id: 'sump', wake: null, heap: null, guards: [], doors: [], gear: [{ item: 'filterMask' }], clues: [{ id: 'chart' }] });
    expect([...new Set(a.cave!.rooms)].sort()).toEqual([0, 2, 4, 6]);
  });

  it('is refused with a word about what is wrong with it', () => {
    const bad = (rows: string[], o: Partial<CavePlan> = {}) => () => raiseCave('sump', { ...small, gear: {}, clues: {}, ...o, rows });
    expect(bad(['####', '#X.#', '####'])).toThrow(/has no digits/);
    expect(bad(['#####', '#X12#', '#####'])).toThrow(/has 2 digits/);
    expect(bad(['######', '#X1:1#', '######'])).toThrow(/digit of another one/);
    expect(bad(['#####', '#X1?#', '#####'])).toThrow(/nobody knows what \?/);
    expect(bad(['#####', '#X1.#', '#####'], { gear: { M: 'filterMask' } })).toThrow(/some gear .* is not in the plan/);
  });
});

describe('the Tidewell stands open', () => {
  it('to everybody, as often as they like, in with one press and out with the next, and on the same spot', () => {
    expect(PLACES.tidewell.cave).toBe('open');
    const sim = before();
    const p = sim.state.player;
    for (let i = 0; i < 5; i++) {
      for (const area of ['tidewell', 'island'] as const) {
        run(sim, 0.1);
        expect(pickTarget(sim)).toMatchObject({ verb: 'enter' });
        expect(pickTarget(sim)!.obstacle).toBeUndefined();
        const events: SimEvent[] = [];
        // A thumb that stays down goes through once.
        for (let k = 0; k < 30; k++) {
          sim.step({ ...idleInput(), ...press });
          events.push(...sim.events.filter((e) => e.type === 'entered'));
        }
        expect(events).toEqual([{ type: 'entered', area }]);
        expect(p.area).toBe(area);
      }
      const mouth = mouthOf('tidewell');
      expect(Math.hypot(p.x - mouth.x, p.y - mouth.y)).toBeLessThan(1.5);
      expect(wrongWith(sim, true)).toBeNull();
    }
  });

  it('and is the same place for a visitor as for a captive: the same guards at the same posts, who hunt neither before they hear them', () => {
    const [guest, taken] = [inside({ alone: false }), captive()];
    const posts = (sim: Sim) => sim.state.kept.filter((k) => k.area === 'tidewell').map((k) => [k.type, k.mode, k.post]);
    expect(posts(guest)).toEqual(posts(taken));
    expect(posts(guest)).toHaveLength(own.guards.length + own.posts.length);
    // They are far enough from where somebody comes in that nobody is hit before the first step.
    for (const k of guest.state.kept) expect(Math.hypot(k.x - cave.spawn.x, k.y - cave.spawn.y)).toBeGreaterThan(8);
    // In a peaceful game nobody is there.
    expect(inside({ peaceful: true, alone: false }).state.kept).toEqual([]);
  });

  it('keeps its dead dead for whoever comes back, until somebody is taken there again', () => {
    const sim = inside({ alone: false });
    sim.state.kept = sim.state.kept.slice(0, 1);
    goThrough(sim, 'tidewell');
    goThrough(sim, 'tidewell');
    expect(sim.state.kept).toHaveLength(1);
    defeat(sim, 'kept');
    untilCell(sim);
    expect(sim.state.kept.filter((k) => k.area === 'tidewell')).toHaveLength(own.guards.length + own.posts.length);
  });
});

describe('a room that nobody has been in', () => {
  const doorway = { x: at('4').x + 3, y: at('4').y + 1 };

  it('is black with any light, also one that burns in it, and stays open for good once somebody stands in its door', () => {
    const sim = inside();
    const p = sim.state.player;
    const lantern = own.gear.find((g) => g.item === 'lantern')!;
    p.pack = [{ item: 'torch', n: 1 }];
    p.weapon = 'torch';
    const next = at('8');
    // Beside the open doorway, with the torch reaching far into the room behind it.
    standAt(sim, doorway.x - 1, doorway.y);
    run(sim, 0.1);
    expect(sightRadius(sim)).toBeGreaterThan(5);
    const there = { x: doorway.x + 1.5, y: doorway.y + 0.5 };
    expect(bitsAt(cave, there.x, there.y)).toBe(bitsAt(cave, next.x, next.y));
    expect([isOpen(sim, there.x, there.y), inSight(sim, there.x, there.y)]).toEqual([false, false]);
    // A lamp on its wall says nothing about it either.
    expect(own.lamps.some((l) => Math.hypot(l.x - lantern.x, l.y - lantern.y) < LIGHTS.cageLamp.radius)).toBe(true);
    expect(inSight(sim, lantern.x, lantern.y)).toBe(false);
    standAt(sim, doorway.x, doorway.y);
    run(sim, 0.1);
    expect([isOpen(sim, there.x, there.y), inSight(sim, there.x, there.y)]).toEqual([true, true]);
    // The one after that is as black as before.
    expect(isOpen(sim, lantern.x, lantern.y)).toBe(false);
    standAt(sim, cave.spawn.x, cave.spawn.y);
    run(sim, 1);
    expect(isOpen(sim, there.x, there.y)).toBe(true);
  });

  it('is known to the world and not to the survivor: after a reload, on another day, for a captive, and for whoever comes after them', () => {
    let sim = inside();
    for (const d of ['4', '8', '7'] as const) {
      standAt(sim, at(d).x, at(d).y);
      run(sim, 0.1);
    }
    const { rooms } = sim.state.caves.tidewell!;
    expect(rooms).toBe((1 << 4) | (1 << 8) | (1 << 7));
    sim = reload(sim);
    expect(sim.state.caves.tidewell!.rooms).toBe(rooms);
    goThrough(sim, 'tidewell');
    sim.state.tick += 3 * TIME.day * 30;
    defeat(sim, 'kept');
    untilCell(sim);
    // Now with the cell, from which the door hides the rest.
    expect(sim.state.caves.tidewell!.rooms).toBe(rooms | (1 << 1));
    // As it will be for another survivor (#29): nothing of it is in what belongs to the player.
    expect(JSON.stringify(sim.state.player)).not.toMatch(/rooms|clues|laid/);
    expect(inSight(sim, at('8').x, at('8').y)).toBe(false);
    expect(isOpen(sim, at('8').x, at('8').y)).toBe(true);
  });

  it('gives away whoever is in it by ear, with a mark for it, and not by eye, however near they are', () => {
    const sim = inside();
    const p = sim.state.player;
    Object.assign(p, { pack: [{ item: 'lantern', n: 1 }] });
    standAt(sim, doorway.x - 1, doorway.y);
    run(sim, 0.1);
    const k = spawnKept(sim, 'hollow', doorway.x + 2, doorway.y);
    Object.assign(k, { post: { x: k.x, y: k.y }, until: 9e9 });
    // Nothing is between them and the light reaches them. It is the room that is black.
    expect(inTheOpen(sim, k)).toBe(true);
    expect(sees(sim, k)).toBe(false);
    const target = () => pickTarget(sim)?.verb;
    expect(target()).not.toBe('attack');
    const listen = () => {
      const ears = new Signs();
      const heard: { x: number; y: number }[] = [];
      for (let i = 0; i < 20 * 30; i++) {
        Object.assign(k, { x: doorway.x + 2, y: doorway.y, mode: 'listen', heard: null });
        const sign = ears.step(sim, () => {});
        if (sign) heard.push(sign);
      }
      return heard;
    };
    // `main.ts` gives every sign that is heard its mark. Those who are seen have none.
    const heard = listen();
    expect(heard.length).toBeGreaterThan(1);
    for (const s of heard) expect(Math.hypot(s.x - k.x, s.y - k.y)).toBeLessThan(0.1);
    standAt(sim, doorway.x, doorway.y);
    run(sim, 1 / 30);
    Object.assign(k, { x: doorway.x + 2, y: doorway.y });
    expect(sees(sim, k)).toBe(true);
    expect(listen()).toEqual([]);
  });
});

describe('what there is to find out', () => {
  const spots = ALL.flatMap((area) => getArea(area).cave!.clues.map((c, index) => ({ ...c, area, index })));
  it.each(spots)('$id in $area is found by looking at it with the button, once, and is remembered in the saved game', ({ id, x, y, area, index }) => {
    let sim = inside();
    Object.assign(sim.state.player, { area, x, y: y + 1 });
    sim.paths.prepare(sim.area);
    run(sim, 0.1);
    sim.state.kept = [];
    const from = { x, y: y + 1 };
    standAt(sim, from.x, from.y, Math.atan2(y - from.y, x - from.x));
    run(sim, 0.1);
    expect(pickTarget(sim)).toMatchObject({ verb: 'look', clue: id, index });
    const look = () => {
      const events: SimEvent[] = [];
      for (let i = 0; i < 40; i++) {
        sim.step({ ...idleInput(), ...press });
        events.push(...sim.events.filter((e) => e.type === 'looked'));
      }
      run(sim, 0.1);
      return events;
    };
    expect(look()).toEqual([{ type: 'looked', clue: id, first: true, x, y }]);
    expect(sim.state.known.clues).toEqual([id]);
    sim = reload(sim);
    expect(sim.state.known.clues).toEqual([id]);
    // What there is to do right beside it comes before what is known already.
    if (pickTarget(sim)?.verb === 'station') {
      expect(look()).toEqual([]);
      expect(pickTarget(sim)?.verb).toBe('look');
    }
    // It can be looked at again, and says so.
    expect(look()).toEqual([{ type: 'looked', clue: id, first: false, x, y }]);
    expect(sim.state.known.clues).toEqual([id]);
  });

  it('is not offered from the other side of a wall or from a room away', () => {
    const sim = inside();
    for (const id of ALL) for (const c of getArea(id).cave!.clues) for (let y = Math.floor(c.y) - 3; y <= c.y + 3; y++) for (let x = Math.floor(c.x) - 3; x <= c.x + 3; x++) {
      const a = getArea(id);
      const tile = y * a.w + x;
      sim.state.player.area = id;
      if (a.ground[tile] === G.wall || a.solid[tile] || a.nodeAt[tile]! >= 0) continue;
      standAt(sim, x + 0.5, y + 0.5, Math.atan2(c.y - y - 0.5, c.x - x - 0.5));
      if (pickTarget(sim)?.verb === 'look') expect(a.cave!.rooms[tile]! & bitsAt(a, c.x, c.y), `${c.id} from ${x},${y}`).not.toBe(0);
    }
  });
});

describe('the machete and the lantern', () => {
  const have = (sim: Sim) => ['machete', 'lantern'].filter((id) => count(sim.state.player.pack, id as 'machete')).length;
  /** Everything of one kind that there is anywhere. */
  const everywhere = ({ state: s }: Sim, item: string) => [...s.player.pack, ...s.drops, ...s.structures.flatMap((o) => o.box ?? []), ...s.packs.flatMap((k) => k.pack)].filter((o) => o.item === item).length;
  function equipped(): Sim {
    const sim = inside();
    openSafe(sim);
    for (const { x, y } of own.gear) {
      // In front of it, and not before its room can be seen: one of them is in a safe, and is taken on its page, which a press opens.
      standAt(sim, x - 0.2, y + 1);
      run(sim, 0.1);
      run(sim, 1, press);
      run(sim, 1 / 30, { commands: [{ type: 'takeOut' }] });
    }
    expect(have(sim)).toBe(2);
    return sim;
  }

  it('lie where the plan says until somebody takes them, once in a world', () => {
    const sim = inside();
    expect(sim.state.drops.map(({ item, x, y, area }) => ({ item, x, y, area }))).toEqual(own.gear.map((g) => ({ ...g, area: 'tidewell' })));
    // Somebody who only looks in does not lose them, however long they stay away.
    goThrough(sim, 'tidewell');
    sim.state.tick += 20 * TIME.day * 30;
    run(sim, 1);
    goThrough(sim, 'tidewell');
    expect(sim.state.drops).toHaveLength(2);
    openSafe(sim);
    for (const { x, y } of own.gear) {
      // In front of it, and not before its room can be seen: one of them is in a safe, and is taken on its page, which a press opens.
      standAt(sim, x - 0.2, y + 1);
      run(sim, 0.1);
      run(sim, 1, press);
      run(sim, 1 / 30, { commands: [{ type: 'takeOut' }] });
    }
    expect(have(sim)).toBe(2);
    for (let i = 0; i < 4; i++) goThrough(sim, 'tidewell');
    expect([everywhere(sim, 'machete'), everywhere(sim, 'lantern')]).toEqual([1, 1]);
    // Not even for the next one who is carried in.
    defeat(sim, 'kept');
    untilCell(sim);
    expect([everywhere(sim, 'machete'), everywhere(sim, 'lantern')]).toEqual([1, 1]);
  });

  it('work as the design says: 30 a blow, and 8.5 m of light that needs neither a hand nor fuel, with any weapon', () => {
    expect(ITEMS.machete.tool).toMatchObject({ damage: 30, clears: 'growth' });
    const sim = equipped();
    const p = sim.state.player;
    run(sim, 1 / 30, { commands: [{ type: 'equip', item: 'machete' }] });
    expect(p.weapon).toBe('machete');
    expect(sightRadius(sim)).toBeCloseTo(8.5);
    expect(lightsAround(sim)[0]).toMatchObject({ kind: 'lantern', carried: true });
    // In the dark of the island too, and for as long as anybody likes.
    goThrough(sim, 'tidewell');
    sim.state.tick = Math.round((3 * TIME.day + TIME.nightStarts + 10 - TIME.start) * 30);
    run(sim, 60);
    expect(sightRadius(sim)).toBeCloseTo(8.5);
    expect(p.pack.find((s) => s.item === 'lantern')).toEqual({ item: 'lantern', n: 1 });
    // The blow lands on what is in front.
    goThrough(sim, 'tidewell');
    sim.state.kept = [];
    standAt(sim, at('2').x, at('2').y);
    const k = spawnKept(sim, 'hollow', p.x + 1.2, p.y);
    const { hp } = k;
    run(sim, 1 / 30);
    expect(until(sim, 3, () => k.hp < hp, () => press)).toBeGreaterThan(0);
    expect(hp - k.hp).toBe(30);
    expect(sees(sim, k)).toBe(true);
    // A torch does not make it darker again.
    p.pack.push({ item: 'torch', n: 1 });
    p.weapon = 'torch';
    expect(sightRadius(sim)).toBeCloseTo(8.5);
  });

  it('are never lost: not by dropping them, a box that is broken, a thief, a bag that shrinks, or a defeat', () => {
    const sim = equipped();
    const p = sim.state.player;
    const both = (what: string) => {
      expect([everywhere(sim, 'machete'), everywhere(sim, 'lantern')], what).toEqual([1, 1]);
      expect(wrongWith(sim, true), what).toBeNull();
    };
    // The bag has no button for it. If something sends the command all the same, it lies there and waits.
    run(sim, 0.1, { commands: [{ type: 'drop', item: 'machete', count: 1 }] });
    run(sim, 5);
    both('dropped');
    goThrough(sim, 'tidewell');
    sim.state.tick += 10 * TIME.day * 30;
    run(sim, 1);
    goThrough(sim, 'tidewell');
    both('dropped, and gone for ten days');
    const there = sim.state.drops.find((d) => d.item === 'machete');
    if (there) {
      standAt(sim, there.x + 0.5, there.y);
      run(sim, 0.2);
      run(sim, 1, press);
      run(sim, 1 / 30, { commands: [{ type: 'takeOut' }] });
    }
    expect(have(sim)).toBe(2);
    // Taken with both in the bag: they are in the heap before the cell.
    defeat(sim, 'boar');
    untilCell(sim);
    both('taken');
    expect(sim.state.packs[0]!.pack.map((s) => s.item).sort()).toEqual(['lantern', 'machete']);
    // A full bag takes them back before anything else.
    p.pack = [...structuredClone(FULL_PACK), { item: 'hide', n: 1 }];
    standAt(sim, own.heap!.x - 0.8, own.heap!.y);
    run(sim, 0.2);
    run(sim, 0.2, press);
    both('with a full bag');
    expect(have(sim)).toBeGreaterThan(0);

    // A box at home.
    const home = bare(newGame({ seed: 1, peaceful: true }));
    const { state: s } = home;
    s.caves = { tidewell: { rooms: 0, laid: ['machete', 'lantern'] } };
    const box = raise(home, 'storage', FIELD.x + 1, FIELD.y);
    standAt(home, FIELD.x, FIELD.y);
    box.box = [{ item: 'machete', n: 1 }, { item: 'lantern', n: 1 }, { item: 'cookedMeat', n: 9 }];
    for (let i = 0; i < 5; i++) rob(home, box);
    expect(box.box.map((o) => o.item)).toEqual(expect.arrayContaining(['machete', 'lantern']));
    hurtStructure(home, box, 9999, 1, 0);
    run(home, 1);
    expect([everywhere(home, 'machete'), everywhere(home, 'lantern')]).toEqual([1, 1]);
    // Without the satchel the bag holds less. They stay in it.
    s.drops = [];
    s.player.pack = [{ item: 'machete', n: 1 }, ...Array.from({ length: 13 }, () => ({ item: 'stone' as const, n: 30 })), { item: 'satchel', n: 1 }, { item: 'wood', n: 30 }, { item: 'lantern', n: 1 }];
    run(home, 0.1, { commands: [{ type: 'drop', item: 'satchel', count: 1 }] });
    expect(s.player.pack.length).toBe(14);
    expect(have(home)).toBe(2);
  });

  it('would be missed by the rule that every game of the bot is watched with', () => {
    const sim = inside();
    sim.state.drops = sim.state.drops.filter((d) => d.item !== 'lantern');
    expect(wrongWith(sim)).toBe('the lantern is nowhere any more');
  });

  it('are laid out for a game from before them, also if its player is in there, and nothing that a later cave gets is held back', () => {
    const sim = inside();
    sim.state.caves.tidewell!.laid = ['machete'];
    sim.state.drops = [];
    goThrough(sim, 'tidewell');
    goThrough(sim, 'tidewell');
    expect(sim.state.drops.map((d) => d.item)).toEqual(['lantern']);
    delete sim.state.caves.tidewell;
    sim.state.drops = [];
    run(sim, 0.1);
    expect(sim.state.drops.map((d) => d.item).sort()).toEqual(['lantern', 'machete']);
  });
});

describe('a save of a cave whose map has changed since', () => {
  it('puts what lies in the rock now where the player can get to it, also if they are on the island, and leaves those who keep a post', () => {
    for (const away of [false, true]) {
      const sim = inside({ alone: false });
      const machete = sim.state.drops.find((d) => d.item === 'machete')!;
      Object.assign(machete, { x: 2.5, y: 2.5 });
      const guards = sim.state.kept.length;
      const [first] = sim.state.kept;
      Object.assign(first!, { post: { x: 3.5, y: 3.5 } });
      if (away) goThrough(sim, 'tidewell');
      const saved = seal(cloneState(sim.state), 1, 'a', 'b');
      const changed = { ...saved, land: { ...saved.land, tidewell: 'another' } };
      const open = openSave({ ...changed, sum: sumOf(changed) }, 'b');
      if (!('state' in open)) throw new Error(open.problem);
      const now = open.state.drops.find((d) => d.item === 'machete')!;
      expect(walk(cave, cave.spawn, ['boulder', 'cellDoor']).has(Math.floor(now.y) * cave.w + Math.floor(now.x))).toBe(true);
      expect(open.state.kept).toHaveLength(guards - 1);
    }
  });
});

describe('from one end to the other', () => {
  const EARS = () => [new Signs(), new AnimalSigns()];

  it('the bot walks in 20 times, finds the machete and the lantern, and comes out with them', () => {
    const seconds: number[] = [];
    let hits = 0;
    for (let seed = 1; seed <= 20; seed++) {
      const sim = inside({ seed, alone: false });
      // The way through the puzzle is in bot-puzzles.test.ts.
      openSafe(sim);
      const p = sim.state.player;
      Object.assign(p, { pack: structuredClone(FULL_PACK), weapon: 'spear' });
      const bot = new Bot({ seed, ears: EARS() });
      const took = until(sim, 200, () => !sim.area.cave, () => {
        hits += sim.events.filter((e) => e.type === 'playerHurt').length;
        return bot.think(sim);
      });
      expect(took, `seed ${seed}: ${bot.doing.why}`).toBeGreaterThan(0);
      expect(p, `seed ${seed}`).toMatchObject({ area: 'island', defeated: false, captured: false });
      expect(have(sim), `seed ${seed}`).toBe(2);
      expect(wrongWith(sim, true), `seed ${seed}`).toBeNull();
      seconds.push(took);
    }
    seconds.sort((a, b) => a - b);
    console.log(`in and out in ${seconds[0]!.toFixed(0)} to ${seconds.at(-1)!.toFixed(0)} s, ${seconds[10]!.toFixed(0)} in the middle, ${hits} blows in 20 visits`);
  });
  const have = (sim: Sim) => ['machete', 'lantern'].filter((id) => count(sim.state.player.pack, id as 'machete')).length;

  it('a captive with empty hands gets out in 20 games of a cave that was explored: with everything taken, the way opened or not, and the guards back', () => {
    const seconds: number[] = [];
    for (let seed = 1; seed <= 20; seed++) {
      const sim = inside({ seed, alone: false });
      const { state: s } = sim;
      s.caves.tidewell!.rooms = 0b111110110;
      s.drops = [];
      s.structures.length = 0;
      // Every second time the last one left the cell by its door, broke the boulder, and killed all but one.
      for (const n of cave.nodes) if (seed % 2) Object.assign(sim.nodeChange('tidewell', n.tile), { back: s.tick + 9e6 });
      if (seed % 2) s.kept.length = 1;
      sim.paths.changed('tidewell');
      // Both are at home in a box, so there is nothing on the ground for them.
      s.caves.tidewell!.laid = [];
      goThrough(sim, 'tidewell');
      s.player.pack = [];
      s.drops = [];
      s.caves.tidewell!.laid = ['machete', 'lantern'];
      defeat(sim, 'kept');
      untilCell(sim);
      expect(sim.nodeOn(cave, own.doors[0]!), `seed ${seed}`).not.toBeNull();
      expect(s.kept.filter((k) => k.area === 'tidewell')).toHaveLength(own.guards.length + own.posts.length);
      const out = breakOut(sim, seed, { ears: EARS(), max: 120 });
      expect(out.seconds, `seed ${seed}: ${out.bot.doing.why}`).toBeGreaterThan(0);
      expect(s.player, `seed ${seed}`).toMatchObject({ area: 'island', defeated: false, held: false });
      seconds.push(out.seconds);
    }
    seconds.sort((a, b) => a - b);
    console.log(`out of an explored cave with empty hands in ${seconds[0]!.toFixed(0)} to ${seconds.at(-1)!.toFixed(0)} s, ${seconds[10]!.toFixed(0)} in the middle`);
  });
});
