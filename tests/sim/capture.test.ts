import { describe, expect, it } from 'vitest';
import { AnimalSigns } from '../../src/audio/animalSigns.ts';
import { Signs } from '../../src/audio/signs.ts';
import { wrongWith } from '../../src/bot/check.ts';
import { CAPTURE, CAVE_GROUND, CAVES } from '../../src/data/caves.ts';
import { CAVE_SIGHT, LIGHTS, TIME } from '../../src/data/light.ts';
import { KEPT } from '../../src/data/enemies.ts';
import { WARMTH } from '../../src/data/needs.ts';
import { NODES } from '../../src/data/nodes.ts';
import { NOISE } from '../../src/data/noise.ts';
import { SNARE, STRUCTURES } from '../../src/data/structures.ts';
import { DODGE, HOLLOW, PLAYER, STAMINA } from '../../src/data/tuning.ts';
import { newGame } from '../../src/sim/newGame.ts';
import { canStand } from '../../src/sim/move.ts';
import { packSize } from '../../src/sim/pack.ts';
import { cloneState, hashState, openSave, seal } from '../../src/sim/save.ts';
import type { Sim } from '../../src/sim/sim.ts';
import { Sim as Game } from '../../src/sim/sim.ts';
import { isFinal } from '../../src/sim/systems/capture.ts';
import { pickTarget } from '../../src/sim/systems/context.ts';
import { spawnKept } from '../../src/sim/systems/kept.ts';
import { sightRadius } from '../../src/sim/systems/light.ts';
import { defeat, staminaCap } from '../../src/sim/systems/needs.ts';
import { canDodge, hurtPlayer } from '../../src/sim/systems/player.ts';
import { canPlace } from '../../src/sim/systems/structures.ts';
import { darkness } from '../../src/sim/systems/time.ts';
import { idleInput, type Cause, type Input, type Structure } from '../../src/sim/types.ts';
import { G, heightAt } from '../../src/sim/world/area.ts';
import { getArea } from '../../src/sim/world/world.ts';
import { camp, FIELD, bare, standAt } from '../helpers/build.ts';
import { armed, breakOut, captive, FULL_PACK, untilCell } from '../helpers/captive.ts';
import { run, scriptedInputs, until } from '../helpers/inputs.ts';
import { prisoner, type Ending, type Way } from '../helpers/prisoner.ts';

const cave = getArea('tidewell');
const cells = cave.cave!;
const door = cave.nodes.find((n) => n.kind === 'cellDoor')!;
const EARS = () => [new Signs(), new AnimalSigns()];
const press: Partial<Input> = { action: true };

/** The stick toward a place. */
const to = (sim: Sim, at: { x: number; y: number }, tilt: number): Partial<Input> => {
  const p = sim.state.player;
  const d = Math.hypot(at.x - p.x, at.y - p.y) || 1;
  return { move: { x: ((at.x - p.x) / d) * tilt, y: ((at.y - p.y) / d) * tilt } };
};
const put = (sim: Sim, at: { x: number; y: number }) => Object.assign(sim.state.player, { x: at.x, y: at.y, prevX: at.x, prevY: at.y });
const verb = (sim: Sim) => pickTarget(sim)?.verb;
const doorGone = (sim: Sim) => sim.nodeOn(cave, door.tile) === null;

describe('the Tidewell under the ground', () => {
  it('is one room after another: everything in it can be walked to, and only the door keeps the cell shut, and a boulder the nook', () => {
    const boulder = cave.nodes.find((n) => n.kind === 'boulder' && CAVES.tidewell!.rows[Math.floor(n.y) - CAVE_GROUND.margin]![Math.floor(n.x) - CAVE_GROUND.margin] === 'O')!;
    const flood = (shut: boolean) => {
      const seen = new Set<number>();
      const next = [Math.floor(cells.wake!.y) * cave.w + Math.floor(cells.wake!.x)];
      while (next.length) {
        const tile = next.pop()!;
        if (seen.has(tile) || cave.ground[tile] === G.wall || cave.solid[tile] || (shut && tile === door.tile)) continue;
        seen.add(tile);
        next.push(tile - 1, tile + 1, tile - cave.w, tile + cave.w);
      }
      return seen;
    };
    const [cell, all] = [flood(true), flood(false)];
    expect(cell.size).toBeLessThan(16);
    const floor = [...cave.ground].filter((g, i) => g !== G.wall && !cave.solid[i]).length;
    expect(all.size).toBe(floor);
    for (const at of [cells.heap!, cave.spawn, ...cells.guards]) {
      expect(all.has(Math.floor(at.y) * cave.w + Math.floor(at.x))).toBe(true);
      expect(cell.has(Math.floor(at.y) * cave.w + Math.floor(at.x))).toBe(false);
    }
    expect(all.has(boulder.tile)).toBe(true);
    expect(cells.guards).toHaveLength(CAPTURE.guards);
  });

  it('has more rock around it than any phone shows, and nothing in it reaches the edge', () => {
    const rows = CAVES.tidewell!.rows;
    expect(new Set(rows.map((r) => r.length)).size).toBe(1);
    for (let y = 0; y < cave.h; y++) for (let x = 0; x < cave.w; x++) {
      const m = Math.min(x, y, cave.w - 1 - x, cave.h - 1 - y);
      if (m < CAVE_GROUND.margin) expect(cave.ground[y * cave.w + x]).toBe(G.wall);
    }
  });

  it('is dark at noon, neither warm nor deadly, and nothing can be built in it', () => {
    const sim = captive();
    const p = sim.state.player;
    sim.state.kept = [];
    sim.state.tick += TIME.day * 30;
    expect(darkness(sim)).toBe(1);
    expect(sightRadius(sim)).toBeCloseTo(CAVE_SIGHT);
    run(sim, 90);
    expect(p.needs.warmth).toBeCloseTo(WARMTH.cave, 0);
    p.pack = [{ item: 'torch', n: 1 }];
    p.weapon = 'torch';
    run(sim, 1);
    expect(sightRadius(sim)).toBeCloseTo(LIGHTS.torch.radius);
    p.pack = [{ item: 'wood', n: 30 }, { item: 'stone', n: 30 }];
    for (const kind of ['campfire', 'wall'] as const) expect(canPlace(sim, kind, Math.floor(p.x), Math.floor(p.y) + 1, 0)).toBe('underground');
  });
});

describe('the first defeat', () => {
  it.each(['kept', 'boar', 'thirst', 'hunger', 'warmth'] as Cause[])('by %s ends in the cell, half a day later', (cause) => {
    const sim = armed(newGame({ seed: 4, area: 'island', peaceful: true }));
    const { state: s } = sim;
    Object.assign(s.player.needs, { thirst: 3, hunger: 0, warmth: 71 });
    const from = s.tick;
    defeat(sim, cause);
    const events = untilCell(sim);
    const fell = Math.round(CAPTURE.fall * 30);
    expect(events.filter((e) => e.type === 'captured')).toEqual([{ type: 'captured', cause }]);
    expect(s.tick - from).toBe(fell + (TIME.day / 2) * 30);
    expect(s.player).toMatchObject({ area: 'tidewell', ...cells.wake, hp: CAPTURE.health, defeated: false, cause: null, captured: true, pack: [], weapon: null, quick: null });
    expect(CAPTURE.health).toBe(40);
    for (const need of Object.values(s.player.needs)) expect(need).toBeGreaterThanOrEqual(50);
    expect(s.player.needs.warmth).toBe(71);
    // The pack is one heap, with every stack as it was.
    expect(s.packs).toEqual([{ id: s.packs[0]!.id, area: 'tidewell', ...cells.heap, pack: FULL_PACK, weapon: 'spear', quick: 'berries' }]);
    expect(s.kept.filter((k) => k.area === 'tidewell').map((k) => [k.type, k.mode, k.post])).toEqual([...cells.guards, ...cells.posts].map(({ x, y }) => ['hollow', 'listen', { x, y }]));
    expect(wrongWith(sim, true)).toBeNull();
    // Wounds close there. Nobody is stuck at 40.
    run(sim, 10);
    expect(s.player.hp).toBeGreaterThan(CAPTURE.health);
  });

  it('comes from blows and needs as well, not only when a test says so', () => {
    const hit = newGame({ seed: 4, area: 'test', peaceful: true });
    hit.state.player.hp = 5;
    hurtPlayer(hit, 9, 1, 0);
    untilCell(hit);
    const dry = newGame({ seed: 4, area: 'island', peaceful: true });
    dry.state.player.hp = 0.01;
    dry.state.player.needs.thirst = 0;
    const events = untilCell(dry);
    expect(events.find((e) => e.type === 'captured')).toMatchObject({ cause: 'thirst' });
    // With nothing on them there is nothing to look for either.
    expect(dry.state.packs).toEqual([]);
  });

  it('is the same whatever the player was doing and wherever they were', () => {
    const island = getArea('island');
    const water = island.ground.findIndex((g, i) => g === G.shallow && island.nodeAt[i]! < 0);
    // One that nobody can get to on foot, from below or from above.
    const lone = newGame({ seed: 4, area: 'island', peaceful: true });
    const ledge = island.ground.findIndex((g, i) => g > G.shallow && !island.solid[i] && lone.paths.open(island, i % island.w, Math.floor(i / island.w)) && !lone.paths.mayReach(island, island.spawn, { x: i % island.w, y: Math.floor(i / island.w) }, {}));
    expect(ledge).toBeGreaterThan(0);
    const busy: ((sim: Sim) => void)[] = [
      ({ state: { player: p } }) => (p.act = { kind: 'work', t: 1, dur: 3, done: false, verb: 'sleep', piece: 1 }),
      ({ state: { player: p } }) => (p.act = { kind: 'attack', t: 0.1, dur: 0.6, done: false, weapon: 'spear' }),
      ({ state: { player: p } }) => (p.dodge = { t: 0.1, dx: 1, dy: 0 }),
      ({ state: { player: p } }) => (p.wants = 'berries'),
      ({ state: { player: p } }) => (p.pressed = { verb: 'chop', id: 12 }),
      (sim) => put(sim, { x: (water % island.w) + 0.5, y: Math.floor(water / island.w) + 0.5 }),
      (sim) => put(sim, { x: (ledge % island.w) + 0.5, y: Math.floor(ledge / island.w) + 0.5 }),
      ({ state: s }) => (s.noises = [{ kind: 'treeFall', x: s.player.x, y: s.player.y, radius: 20, of: 1 }]),
    ];
    for (const [i, start] of busy.entries()) {
      const sim = armed(newGame({ seed: 4, area: 'island', peaceful: true }));
      start(sim);
      defeat(sim, 'kept');
      // With both thumbs where they were.
      untilCell(sim, { ...idleInput(), move: { x: 1, y: 0 }, action: true, dodge: true, quick: true });
      expect(sim.state.player, String(i)).toMatchObject({ act: null, dodge: null, wants: null, aim: null, x: cells.wake!.x, y: cells.wake!.y });
      expect(sim.state.packs[0]!.pack, String(i)).toEqual(FULL_PACK);
      expect(sim.state.noises).toEqual([]);
      expect(sim.state.kept.every((k) => k.mode === 'listen' && !k.heard)).toBe(true);
    }
  });

  it('waits for the thumb to come up before the button does anything', () => {
    const sim = captive();
    put(sim, { x: door.x - 0.9, y: door.y });
    run(sim, 3, press);
    expect(sim.state.player.act).toBeNull();
    run(sim, 0.1);
    run(sim, 0.2, press);
    expect(sim.state.player.act).toMatchObject({ kind: 'force' });
  });

  it('lets the camp go on for half a day like any other half day, and nobody waits there', () => {
    const start = () => {
      const sim = bare(newGame({ seed: 4, area: 'test', peaceful: true }));
      const pieces = camp(sim, FIELD.x, FIELD.y);
      const rack = pieces.find((s) => s.kind === 'dryingRack')!;
      const fire = pieces.find((s) => s.kind === 'campfire')!;
      rack.hung = [sim.state.tick + 30 * 60, sim.state.tick + 30 * 400];
      fire.burns = sim.state.tick + 30 * 100;
      pieces.find((s) => s.kind === 'collector')!.water = 0;
      standAt(sim, FIELD.x, FIELD.y + 14);
      return { sim, pieces };
    };
    const [taken, stayed] = [start(), start()];
    spawnKept(taken.sim, 'watcher', FIELD.x + 9, FIELD.y + 9);
    defeat(taken.sim, 'kept');
    untilCell(taken.sim);
    // Somebody who only stood there for as long.
    const steps = TIME.day / 2;
    for (let i = 0; i < steps; i++) {
      Object.assign(stayed.sim.state.player.needs, { thirst: 90, hunger: 90, warmth: 90 });
      run(stayed.sim, 1);
    }
    // Whether a hare comes is a matter of luck, and the two games have not the same. One that was caught has worn the snare once.
    const catches = (s: Structure) => (s.caught ? STRUCTURES.snare.hp / SNARE.uses : 0);
    const look = ({ pieces }: ReturnType<typeof start>) => pieces.map((s) => ({ kind: s.kind, hp: s.hp + catches(s), water: s.water === undefined ? null : Math.round(s.water * 10) / 10, hung: s.hung?.length ?? null, lit: (s.burns ?? 0) > taken.sim.state.tick }));
    expect(look(taken)).toEqual(look(stayed));
    expect(look(taken).find((s) => s.kind === 'collector')!.water).toBeGreaterThan(0);
    expect(look(taken).find((s) => s.kind === 'campfire')!.lit).toBe(false);
    expect(taken.sim.state.kept.filter((k) => k.area === 'test')).toEqual([]);
  });

  it('adds what the next one carries to what was left there, and the door is whole again', () => {
    const sim = captive();
    const { state: s } = sim;
    Object.assign(sim.nodeChange('tidewell', door.tile), { back: s.tick + 999_999 });
    expect(doorGone(sim)).toBe(true);
    // As it will be for another survivor (#29).
    Object.assign(s.player, { captured: false, pack: [{ item: 'rope', n: 1 }], weapon: null });
    defeat(sim, 'kept');
    untilCell(sim);
    expect(doorGone(sim)).toBe(false);
    expect(s.packs).toHaveLength(1);
    expect(s.packs[0]!.pack).toEqual([{ item: 'rope', n: 1 }, ...FULL_PACK]);
    expect(s.kept).toHaveLength(CAPTURE.guards + cells.posts.length);
  });
});

describe('the way out', () => {
  const free = (sim: Sim) => until(sim, 20, doorGone, () => press);
  const atDoor = (seed = 1) => {
    const sim = captive({ seed });
    put(sim, { x: door.x - 0.9, y: door.y });
    run(sim, 0.1);
    return sim;
  };

  it('starts with a door that bare hands break in a few seconds, and that no tool opens faster', () => {
    const sim = atDoor();
    expect(verb(sim)).toBe('force');
    const bareHands = free(sim);
    expect(bareHands).toBeGreaterThan(2);
    expect(bareHands).toBeLessThan(6);
    const tool = atDoor();
    Object.assign(tool.state.player, { pack: [{ item: 'stoneAxe', n: 1 }], weapon: 'stoneAxe' });
    expect(free(tool)).toBe(bareHands);
  });

  it('does not wake the guards by that, wherever they have wandered to', () => {
    for (let seed = 1; seed <= 20; seed++) {
      const sim = captive({ seed });
      run(sim, seed);
      put(sim, { x: door.x - 0.9, y: door.y });
      const heard = until(sim, 20, () => sim.state.kept.some((k) => k.mode !== 'listen' || k.heard) || doorGone(sim), () => press);
      expect(heard).toBeGreaterThan(0);
      expect(doorGone(sim), `seed ${seed}`).toBe(true);
      expect(sim.state.kept.every((k) => !k.heard), `seed ${seed}`).toBe(true);
    }
    // And they never come so near by themselves that they would.
    for (const g of cells.guards) expect(Math.hypot(g.x - door.x, g.y - door.y) - HOLLOW.guards).toBeGreaterThan(NOISE.force);
  });

  it('leads past guards who hear a run and not a creep', () => {
    const [guard] = cells.guards as [{ x: number; y: number }];
    const pass = (tilt: number) => {
      const sim = captive();
      const k = sim.state.kept[0]!;
      sim.state.kept = [k];
      put(sim, { x: guard.x + 2.5, y: guard.y - 3 });
      Object.assign(k, { x: guard.x, y: guard.y, prevX: guard.x, prevY: guard.y, until: 99 });
      return until(sim, 2.5, () => k.mode === 'hunt', (s) => to(s, { x: guard.x + 2.5, y: guard.y + 9 }, tilt)) >= 0;
    };
    expect(pass(PLAYER.quietTilt - 0.05)).toBe(false);
    expect(pass(1)).toBe(true);
  });

  it('is clear again after a guard was lured away, because it goes back to its post', () => {
    const sim = captive();
    const k = sim.state.kept[0]!;
    // Far from it, and nobody makes a sound.
    Object.assign(k, { x: cave.spawn.x, y: cave.spawn.y - 5 });
    expect(until(sim, 90, () => Math.hypot(k.x - k.post!.x, k.y - k.post!.y) <= HOLLOW.guards + 0.3)).toBeGreaterThan(0);
    for (let i = 0; i < 90; i++) {
      run(sim, 1);
      expect(Math.hypot(k.x - k.post!.x, k.y - k.post!.y)).toBeLessThan(HOLLOW.guards + 0.5);
    }
  });

  it('gives the pack back with one press, as it was, with the same thing in the hand', () => {
    const sim = captive();
    put(sim, { x: cells.heap!.x - 0.8, y: cells.heap!.y });
    run(sim, 0.1);
    expect(verb(sim)).toBe('recover');
    sim.step({ ...idleInput(), ...press });
    expect(sim.events).toContainEqual({ type: 'packBack', ...cells.heap, left: 0 });
    expect(sim.state.player).toMatchObject({ pack: FULL_PACK, weapon: 'spear', quick: 'berries' });
    expect(sim.state.packs).toEqual([]);
  });

  it('leaves what does not fit where it is, and takes a satchel first', () => {
    const sim = captive();
    const { player: p, packs } = sim.state;
    packs[0]!.pack.push({ item: 'satchel', n: 1 });
    p.pack = [{ item: 'wood', n: 30 }];
    const total = () => [...p.pack, ...(sim.state.packs[0]?.pack ?? [])].reduce((n, s) => n + s.n, 0);
    const before = total();
    put(sim, { x: cells.heap!.x - 0.8, y: cells.heap!.y });
    run(sim, 0.1);
    run(sim, 0.1, press);
    expect(p.pack.some((s) => s.item === 'satchel')).toBe(true);
    expect(total()).toBe(before);
    expect(wrongWith(sim, true)).toBeNull();
    // With a full bag it says so, and nothing is lost.
    p.pack = Array.from({ length: packSize({ pack: [] }) }, () => ({ item: 'wood' as const, n: 30 }));
    sim.state.packs = [{ id: 999, area: 'tidewell', ...cells.heap!, pack: [{ item: 'spear', n: 1 }], weapon: 'spear', quick: null }];
    run(sim, 0.1);
    expect(pickTarget(sim)).toMatchObject({ verb: 'recover', obstacle: 'bagFull' });
    run(sim, 0.2, press);
    expect(sim.state.packs).toHaveLength(1);
  });

  it('never puts more into the bag than it holds, also if two heaps have become one', () => {
    for (const satchel of [false, true]) {
      const sim = captive();
      const { state: s } = sim;
      const p = s.player;
      if (satchel) s.packs[0]!.pack.push({ item: 'satchel', n: 1 });
      Object.assign(p, { captured: false, pack: [{ item: 'machete', n: 1 }, ...structuredClone(FULL_PACK)], weapon: 'spear' });
      defeat(sim, 'kept');
      untilCell(sim);
      const heap = s.packs[0]!;
      const all = (stacks: typeof heap.pack) => stacks.reduce<Record<string, number>>((n, o) => ({ ...n, [o.item]: (n[o.item] ?? 0) + o.n }), {});
      const before = all(heap.pack);
      const were = heap.pack.map((o) => ({ o, n: o.n }));
      expect(heap.pack.length).toBeGreaterThan(packSize({ pack: [] }));
      put(sim, { x: cells.heap!.x - 0.8, y: cells.heap!.y });
      run(sim, 0.1);
      sim.step({ ...idleInput(), ...press });
      expect(p.pack.length).toBe(packSize({ pack: p.pack }));
      expect(p.weapon).toBe('spear');
      // What the story needs is not what stays behind.
      expect(p.pack.map((o) => o.item)).toContain('machete');
      expect(all([...p.pack, ...(s.packs[0]?.pack ?? [])])).toEqual(before);
      expect(s.packs[0]!.pack.length).toBeGreaterThan(0);
      expect(sim.events).toContainEqual({ type: 'packBack', ...cells.heap, left: s.packs[0]!.pack.length, took: were.filter(({ o, n }) => o.n < n).length, why: 'bagFull' });
      expect(wrongWith(sim, true)).toBeNull();
    }
  });

  it('ends at the mouth of the cave on the island, where nobody follows, and from where one can go in again', () => {
    const sim = captive({ pack: false });
    sim.state.kept.forEach((k) => Object.assign(k, { mode: 'hunt', heard: { x: cave.spawn.x, y: cave.spawn.y }, x: cave.spawn.x, y: cave.spawn.y - 3 }));
    put(sim, cave.spawn);
    sim.step(idleInput());
    expect(verb(sim)).toBe('enter');
    const events = [];
    for (let i = 0; i < 90; i++) {
      sim.step({ ...idleInput(), ...press });
      events.push(...sim.events.filter((e) => e.type === 'entered' || e.type === 'refused'));
    }
    // Once, also with the button held for long.
    expect(events).toEqual([{ type: 'entered', area: 'island' }]);
    const p = sim.state.player;
    const mouth = sim.area.places.find((o) => o.id === 'tidewell')!.mouth!;
    expect(p.area).toBe('island');
    expect(Math.hypot(p.x - mouth.x, p.y - mouth.y)).toBeLessThan(1.5);
    expect(canStand(sim, sim.area, p.x, p.y, PLAYER.radius, heightAt(sim.area, Math.floor(p.x), Math.floor(p.y)), 'player')).toBe(true);
    run(sim, 0.1);
    expect(pickTarget(sim)).toMatchObject({ verb: 'enter', place: 'tidewell' });
    expect(pickTarget(sim)!.obstacle).toBeUndefined();
    // It holds nobody any more, so from now on they come and go as they like.
    expect(p.held).toBe(false);
    expect(sim.state.kept.filter((k) => k.area === 'island')).toEqual([]);
    expect(wrongWith(sim, true)).toBeNull();
  });

  it('lets one who forgot the pack go back for it', () => {
    const sim = captive();
    const out = () => {
      put(sim, sim.area.cave ? cave.spawn : sim.state.player);
      run(sim, 0.1);
      sim.step({ ...idleInput(), ...press });
      return sim.events.find((e) => e.type === 'entered');
    };
    expect(out()).toEqual({ type: 'entered', area: 'island', left: true });
    run(sim, 0.1);
    expect(pickTarget(sim)).toMatchObject({ verb: 'enter' });
    expect(pickTarget(sim)!.obstacle).toBeUndefined();
    expect(out()).toEqual({ type: 'entered', area: 'tidewell' });
    expect(sim.state.packs[0]!.pack).toEqual(FULL_PACK);
  });
});

describe('the second defeat', () => {
  it.each(['the cell', 'the way out', 'the island'])('in %s is the end', (where) => {
    const sim = captive();
    if (where === 'the way out') put(sim, { x: cave.spawn.x, y: cave.spawn.y - 4 });
    if (where === 'the island') {
      put(sim, cave.spawn);
      run(sim, 0.1);
      run(sim, 0.1, press);
      expect(sim.area.id).toBe('island');
    }
    expect(isFinal(sim)).toBe(false);
    sim.state.player.hp = 3;
    hurtPlayer(sim, 14, 1, 0);
    expect(isFinal(sim)).toBe(true);
    // Only the clock runs on.
    const still = () => ({ ...cloneState(sim.state), tick: 0 });
    run(sim, 0.1);
    const before = still();
    run(sim, 10, press);
    expect(still()).toEqual(before);
    expect(sim.state.player).toMatchObject({ defeated: true, hp: 0, cause: 'kept' });
  });
});

describe('closing the game', () => {
  it('before they have got up keeps what brought them down, for the page that explains it. After that it is gone', () => {
    const sim = captive({ cause: 'thirst' });
    const { player: p } = sim.state;
    expect(p.waking).toBe('thirst');
    const open = openSave(seal(sim.state, 1, 'a', 'b'), 'b');
    expect(open).toMatchObject({ state: { player: { waking: 'thirst', area: 'tidewell' } } });
    sim.step(idleInput());
    expect(p.waking).toBeNull();
  });

  it('at any moment between the fall and the island changes nothing', () => {
    const sim = armed(newGame({ seed: 4, area: 'island', peaceful: true }));
    let other = new Game(structuredClone(sim.state));
    const next = scriptedInputs(4);
    const step = (n: number, input: () => Input, every: number) => {
      for (let i = 0; i < n; i++) {
        if (i % every === 0) {
          const open = openSave(JSON.parse(JSON.stringify(seal(other.state, i + 1, 'a', 'b'))), 'b');
          if (!('state' in open)) throw new Error(open.problem);
          other = new Game(open.state);
        }
        const now = input();
        sim.step(now);
        other.step(structuredClone(now));
        if (hashState(sim.state) !== hashState(other.state)) throw new Error(`differs after ${i}`);
      }
    };
    for (const s of [sim, other]) defeat(s, 'boar');
    // Every tick of the fall, and the first of the cell.
    step(60, idleInput, 1);
    expect(sim.area.id).toBe('tidewell');
    for (const s of [sim, other]) put(s, { x: door.x - 0.9, y: door.y });
    step(150, () => ({ ...idleInput(), ...press }), 3);
    expect(doorGone(sim) && doorGone(other)).toBe(true);
    step(600, next, 7);
    for (const s of [sim, other]) {
      Object.assign(s.state.player, { hp: 80, defeated: false, act: null, dodge: null });
      put(s, cave.spawn);
    }
    step(2, idleInput, 1);
    step(60, () => ({ ...idleInput(), ...press }), 1);
    expect(sim.area.id).toBe('island');
  });
});

describe('getting out with nothing', () => {
  /** Far longer than it takes, and still short enough for a person not to give up. */
  const LONG = 120;

  it('works for the bot in 20 games, from the fall to the open air, with the whole pack', () => {
    const seconds: number[] = [];
    for (let seed = 1; seed <= 20; seed++) {
      const sim = captive({ seed });
      expect(sim.state.player).toMatchObject({ pack: [], weapon: null });
      const out = breakOut(sim, seed, { ears: EARS(), max: LONG });
      expect(out.seconds, `seed ${seed}: ${out.bot.doing.why}`).toBeGreaterThan(0);
      expect(sim.state.player.area).toBe('island');
      expect(sim.state.player.defeated).toBe(false);
      // Whoever comes past the machete or the lantern takes them along.
      expect(sim.state.player.pack.filter((s) => s.item !== 'machete' && s.item !== 'lantern'), `seed ${seed}`).toEqual(FULL_PACK);
      seconds.push(out.seconds);
    }
    seconds.sort((a, b) => a - b);
    console.log(`out of the cell in ${seconds[0]!.toFixed(0)} to ${seconds.at(-1)!.toFixed(0)} s, ${seconds[10]!.toFixed(0)} in the middle`);
  });

  it('works in 20 games for one with empty hands to the end, who looks for a pack that is not there', () => {
    const seconds: number[] = [];
    for (let seed = 1; seed <= 20; seed++) {
      const sim = captive({ seed, pack: false });
      const out = breakOut(sim, seed, { ears: EARS(), max: LONG });
      expect(out.seconds, `seed ${seed}: ${out.bot.doing.why}`).toBeGreaterThan(0);
      expect(sim.state.player).toMatchObject({ area: 'island', defeated: false, weapon: null });
      seconds.push(out.seconds);
    }
    seconds.sort((a, b) => a - b);
    console.log(`with empty hands out in ${seconds[0]!.toFixed(0)} to ${seconds.at(-1)!.toFixed(0)} s, ${seconds[10]!.toFixed(0)} in the middle`);
  });

  it('is easy for one who creeps, and one mistake is not the end: whoever runs until the first guard comes, then creeps aside and stands still, gets out in 18 of 20 games', { timeout: 120_000 }, () => {
    const games = (way: Way, slow?: number) => Array.from({ length: 20 }, (_, i) => prisoner(way, i + 1, { ...(slow && { slow }) }));
    const out = (all: Ending[]) => all.filter((e) => e.out).length;
    expect(games('creeps').filter((e) => e.out && !e.hits)).toHaveLength(20);
    // As it is about people: some look twice before they do something.
    for (const slow of [0.3, 0.6]) {
      const learns = games('learns', slow);
      console.log(`one mistake, ${slow} s to do something about it: ${out(learns)} of 20 get out, ${learns.filter((e) => e.hits).length} of them hit`);
      expect(out(learns)).toBeGreaterThanOrEqual(18);
    }
    // Whoever learns nothing from it is still caught: nothing of this has made the guards any more harmless.
    const [runs, walks] = [games('runs'), games('walks')];
    console.log(`runs all the way: ${out(runs)} of 20 get out; walks all the way: ${out(walks)}, and ${walks.filter((e) => e.hits).length} are hit`);
    expect(out(runs)).toBeLessThanOrEqual(5);
    expect(walks.filter((e) => e.hits).length).toBeGreaterThan(10);
    expect(out(runs) + out(walks)).toBeLessThan(20);
  });

  it('works for one who has been caught in the middle of the room, by running', () => {
    let out = 0;
    for (let seed = 1; seed <= 10; seed++) {
      const sim = captive({ seed });
      const { player: p } = sim.state;
      Object.assign(sim.nodeChange('tidewell', door.tile), { back: sim.state.tick + 99_999 });
      put(sim, { x: (cells.guards[0]!.x + cells.guards[1]!.x) / 2 + 0.5, y: cells.guards[0]!.y - 4 });
      for (const k of sim.state.kept) Object.assign(k, { mode: 'hunt', heard: { x: p.x, y: p.y }, quiet: 0 });
      if (breakOut(sim, seed, { ears: EARS(), max: LONG }).seconds > 0) out++;
    }
    expect(out).toBeGreaterThanOrEqual(8);
  });
});

describe('the dodge and the last breath (#94) around a capture', () => {
  it('looks for room under the ground as well: beside a wall it turns aside, and never into rock', () => {
    let short = 0;
    let tried = 0;
    for (let y = 1; y < cave.h - 1; y++) for (let x = 1; x < cave.w - 1; x++) {
      const tile = y * cave.w + x;
      const beside = [tile - 1, tile + 1, tile - cave.w, tile + cave.w].filter((o) => cave.ground[o] === G.wall);
      if (cave.ground[tile] === G.wall || cave.solid[tile] || cave.nodeAt[tile]! >= 0 || beside.length !== 1) continue;
      const sim = captive({ pack: false });
      const p = sim.state.player;
      put(sim, { x: x + 0.5, y: y + 0.5 });
      // A Hollow in front, and the wall behind.
      const [dx, dy] = [(tile % cave.w) - (beside[0]! % cave.w), y - Math.floor(beside[0]! / cave.w)];
      const at = { x: p.x + dx * 1.2, y: p.y + dy * 1.2 };
      if (!canStand(sim, cave, at.x, at.y, KEPT.hollow.radius, heightAt(cave, x, y))) continue;
      sim.state.kept = [];
      Object.assign(spawnKept(sim, 'hollow', at.x, at.y), { mode: 'strike', t: 0.1, facing: Math.atan2(-dy, -dx) });
      const from = { x: p.x, y: p.y };
      run(sim, 1 / 30);
      run(sim, 1 / 30, { dodge: true });
      expect(p.dodge, `${x},${y}`).not.toBeNull();
      // Straight back is the wall.
      expect(p.dodge!.dx * -dx + p.dodge!.dy * -dy, `${x},${y}`).toBeLessThan(0.99);
      run(sim, DODGE.time);
      expect(canStand(sim, cave, p.x, p.y, PLAYER.radius, heightAt(cave, Math.floor(p.x), Math.floor(p.y)), 'player')).toBe(true);
      tried++;
      if (Math.hypot(p.x - from.x, p.y - from.y) < DODGE.room) short++;
    }
    expect(tried).toBeGreaterThan(20);
    expect(short / tried).toBeLessThan(0.1);
  });

  it('ends with a fall in the middle of a sweep: nothing of the blow, the dodge or the breath that was kept comes along', () => {
    for (const dodging of [false, true]) {
      const sim = bare(newGame({ seed: 1, peaceful: true }));
      standAt(sim, FIELD.x, FIELD.y);
      const p = sim.state.player;
      const k = Object.assign(spawnKept(sim, 'breaker', FIELD.x + 1.5, FIELD.y), { mode: 'sweep', until: 0, bold: 20, facing: Math.PI });
      Object.assign(p, { stamina: STAMINA.breath });
      run(sim, 1 / 30, { action: true, dodge: dodging, move: { x: 0, y: dodging ? 0 : 1 } });
      expect([Boolean(p.dodge), p.stamina]).toEqual([dodging, dodging ? 0 : STAMINA.breath]);
      // Thirst does not wait for the blow.
      Object.assign(p, { hp: 0.001 });
      p.needs.thirst = 0;
      run(sim, 1 / 30, { action: true });
      expect([p.defeated, k.mode]).toEqual([true, 'sweep']);
      expect(canDodge(p)).toBe(false);
      const events = untilCell(sim, { ...idleInput(), action: true, dodge: true });
      expect(events.filter((e) => e.type === 'keptStrike' || e.type === 'playerHurt' || e.type === 'dodge')).toEqual([]);
      expect(p).toMatchObject({ area: 'tidewell', dodge: null, act: null, dodgeCd: 0, hp: CAPTURE.health, stamina: staminaCap(p) });
      expect(sim.state.kept.map((o) => [o.type, o.area])).toEqual([...cells.guards, ...cells.posts].map(() => ['hollow', 'tidewell']));
      expect(canDodge(p)).toBe(true);
      expect(wrongWith(sim, true)).toBeNull();
      // Nor does a sweep on another map keep anything back in here.
      sim.state.kept = [Object.assign(spawnKept(sim, 'breaker', p.x + 1, p.y), { area: 'island', mode: 'sweep' })];
      Object.assign(p, { stamina: 0.05, rest: 0 });
      sim.step({ ...idleInput(), move: { x: 1, y: 0 } });
      expect([p.stamina, p.noise > 0]).toEqual([0, true]);
    }
  });
});

it('the door gives way to nothing else and grows back by itself long after', () => {
  expect(NODES.cellDoor).toMatchObject({ harvest: 'force', blocksSight: true, drops: [] });
});
