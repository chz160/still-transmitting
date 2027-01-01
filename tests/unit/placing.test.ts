import { describe, expect, it } from 'vitest';
import type { KeptType } from '../../src/data/enemies.ts';
import type { ItemId } from '../../src/data/items.ts';
import { PLACES } from '../../src/data/places.ts';
import { PLACING, STRUCTURE_IDS, STRUCTURES, type StructureKind } from '../../src/data/structures.ts';
import { LANDINGS, SITES } from '../../src/data/island.ts';
import { newGame } from '../../src/sim/newGame.ts';
import { dismantle } from '../../src/sim/systems/build.ts';
import { canStand } from '../../src/sim/move.ts';
import type { Sim } from '../../src/sim/sim.ts';
import { hurtAnimal, spawnAnimal } from '../../src/sim/systems/animals.ts';
import { pickTarget } from '../../src/sim/systems/context.ts';
import { keptNear } from '../../src/sim/systems/danger.ts';
import { spawnKept } from '../../src/sim/systems/kept.ts';
import { inSight } from '../../src/sim/systems/light.ts';
import type { MoveProblem } from '../../src/sim/systems/relocate.ts';
import { canPlace, footprint, gateLine } from '../../src/sim/systems/structures.ts';
import { idleInput, type Command, type Drop, type Input, type KeptMode, type Turn } from '../../src/sim/types.ts';
import { G, heightAt } from '../../src/sim/world/area.ts';
import { openNeeds } from '../../src/ui/blueprints.ts';
import { hardPressed, Placing, type Tool } from '../../src/ui/placing.ts';
import { cloneState, hashState } from '../../src/sim/save.ts';
import { Sim as Game } from '../../src/sim/sim.ts';
import { bind } from '../../src/sim/systems/keptGroup.ts';
import { clearLabel, moveLabel, shedLabel, tagFor } from '../../src/ui/tag.ts';
import { bare, clear, FIELD, fill, mark, raise, standAt } from '../helpers/build.ts';

const { x: X, y: Y } = FIELD;
const NIGHT = 400 * 30;

/** The game as main.ts runs it: one tick with the thumb on or off the place button. */
class Play {
  readonly placing = new Placing();
  sent: Command[] = [];
  private was = false;

  constructor(readonly sim: Sim) {}

  tick(held = false, input: Partial<Input> = {}): void {
    const c = this.placing.step(this.sim, { pressed: held && !this.was, held });
    this.was = held;
    if (c) this.sent.push(c);
    this.sim.step({ ...idleInput(), ...input, commands: c ? [c] : [] });
    this.placing.onEvents(this.sim.events);
    this.placing.aim(this.sim);
  }
  run(seconds: number, held = false, input: Partial<Input> = {}): void {
    for (let i = 0; i < Math.round(seconds * 30); i++) this.tick(held, input);
  }
  tap(): void {
    this.tick(true);
    this.tick();
  }
  /** Takes a tool, and waits until the buttons listen. */
  take(tool: Tool): this {
    this.placing.start(this.sim, tool);
    this.run(PLACING.settle + 0.1);
    return this;
  }
  get kinds(): StructureKind[] {
    return this.sim.state.structures.map((s) => s.kind);
  }
}

/** Level ground with nothing on it and nobody about. The player looks east, at tile X, Y. */
function field(): Play {
  const sim = bare(newGame({ seed: 1, peaceful: true }));
  sim.state.kept = [];
  standAt(sim, X - 0.5, Y + 0.5);
  return new Play(sim);
}

const carry = (sim: Sim, ...pack: [ItemId, number][]) => (sim.state.player.pack = pack.map(([item, n]) => ({ item, n })));

/** A Kept that far to the east, doing what it is told for as long as nobody hits it. */
function kept(sim: Sim, far: number, mode: KeptMode, type: KeptType = 'watcher') {
  const { x, y } = sim.state.player;
  const k = spawnKept(sim, type, x + far, y);
  Object.assign(k, { mode, until: 99, t: 0 });
  return k;
}

describe('the outline', () => {
  it('goes ahead of the player, whichever way they look, and never lies under their feet', () => {
    const { sim, placing } = field();
    for (const kind of STRUCTURE_IDS) {
      for (let i = 0; i < 64; i++) {
        const facing = (i / 64) * Math.PI * 2;
        standAt(sim, X - 0.5 + (i % 7) / 8 - 0.4, Y + 0.5 + (i % 5) / 6 - 0.4, facing);
        placing.start(sim, kind);
        const { x, y, rot } = placing.spot!;
        const { x0, y0, x1, y1 } = footprint(kind, x, y, rot);
        const p = sim.state.player;
        const says = `${kind} at ${facing.toFixed(2)}`;
        expect(p.x > x0 && p.x < x1 && p.y > y0 && p.y < y1, says).toBe(false);
        const [dx, dy] = [(x0 + x1) / 2 - p.x, (y0 + y1) / 2 - p.y];
        expect((dx * Math.cos(facing) + dy * Math.sin(facing)) / Math.hypot(dx, dy), says).toBeGreaterThan(0.6);
        // Level and empty ground all around, so nothing is out of reach either.
        expect(placing.spot!.problem, says).toBeNull();
      }
    }
  });

  it('follows as they walk', () => {
    const play = field().take('gate');
    const { placing } = play;
    expect(placing.spot).toMatchObject({ kind: 'gate', x: X, y: Y });
    play.run(0.8, false, { move: { x: -1, y: 0 } });
    expect(placing.spot!.x).toBe(Math.floor(play.sim.state.player.x) - 1);
    expect(placing.spot!.x).toBeLessThan(X - 3);
    play.run(0.8, false, { move: { x: 0, y: 1 } });
    expect(Math.abs(placing.spot!.x + 0.5 - play.sim.state.player.x)).toBeLessThanOrEqual(0.5 + PLACING.steady);
    expect(placing.spot!.y).toBeGreaterThan(Y + 2);
  });

  it('keeps still under a thumb that wavers', () => {
    const { sim, placing } = field();
    // Aims at the line between two tiles.
    standAt(sim, X - 0.5, Y + 1);
    placing.start(sim, 'wall');
    const seen = new Set<number>();
    for (let i = 0; i < 40; i++) {
      sim.state.player.facing = i % 2 ? 0.05 : -0.05;
      placing.aim(sim);
      seen.add(placing.spot!.y);
    }
    expect(seen.size).toBe(1);
  });

  it('starts with the front of the piece towards the player, and turns by quarters', () => {
    const { sim, placing } = field();
    // Rotation 0 looks south, and each turn goes on clockwise: west, north, east.
    for (const [facing, rot] of [[-Math.PI / 2, 0], [0, 1], [Math.PI / 2, 2], [Math.PI, 3], [-Math.PI, 3]] as const) {
      standAt(sim, X - 0.5, Y + 0.5, facing);
      placing.start(sim, 'gate');
      expect(placing.rot, `${facing}`).toBe(rot);
    }
    const seen: Turn[] = [];
    for (let i = 0; i < 4; i++) {
      placing.turn(sim);
      seen.push(placing.spot!.rot);
    }
    expect(seen).toEqual([0, 1, 2, 3]);
  });

  it('of a gate stands in line with the walls beside it before it is placed, whichever way the player looks, and a tap on Turn says why it stays like that', () => {
    for (const [dx, dy, axis] of [[1, 0, 0], [0, 1, 1]] as const) {
      const play = field();
      const { sim, placing } = play;
      for (const side of [-1, 1]) raise(sim, 'wall', X + dx * side, Y + dy * side);
      // From all around, looking at the gap. Along the wall they stand where one of its pieces would be.
      for (const facing of [0, Math.PI / 2, Math.PI, -Math.PI / 2]) {
        standAt(sim, X + 0.5 - Math.cos(facing), Y + 0.5 - Math.sin(facing), facing);
        placing.start(sim, 'gate');
        const says = `walls along ${axis}, looking ${facing.toFixed(1)}`;
        expect(placing.spot, says).toMatchObject({ x: X, y: Y, problem: null });
        expect(placing.spot!.rot % 2, says).toBe(axis);
        expect(placing.spot!.by, says).toBe('walls');
        const was = placing.spot!.rot;
        expect(tagFor(sim, placing, null)!.html, says).toContain('<b>Gate</b>');
        expect([placing.turn(sim), placing.refused, placing.spot!.rot], says).toEqual([false, true, was]);
        expect(tagFor(sim, placing, null)!.html, says).toBe('Walls decide how it stands');
        placing.refused = false;
      }
      play.run(PLACING.settle + 0.1);
      const { rot } = placing.spot!;
      play.tap();
      expect(sim.state.structures.at(-1)).toMatchObject({ kind: 'gate', x: X, y: Y, rot });
    }
  });

  it('of a gate turns by quarters at a corner, and again once it has left the walls', () => {
    const { sim, placing } = field();
    for (const [dx, dy] of [[1, 0], [0, 1]] as const) raise(sim, 'wall', X + dx, Y + dy);
    const four = () => [0, 1, 2, 3].map(() => (expect(placing.turn(sim)).toBe(true), placing.spot!.rot));
    placing.start(sim, 'gate');
    expect(placing.spot).toMatchObject({ x: X, y: Y, rot: 1, by: undefined });
    expect(four()).toEqual([2, 3, 0, 1]);
    // Beside the end of the row, and then in the open.
    standAt(sim, X + 1.5, Y - 1.5, Math.PI / 2);
    placing.aim(sim);
    expect(placing.spot).toMatchObject({ x: X + 1, y: Y - 1, rot: 1, by: 'walls' });
    expect(placing.turn(sim)).toBe(false);
    expect(placing.explains).toBe(true);
    standAt(sim, X - 2.5, Y + 0.5, Math.PI);
    placing.aim(sim);
    expect([placing.spot!.rot, placing.spot!.by, placing.explains]).toEqual([1, undefined, false]);
    expect(four()).toEqual([2, 3, 0, 1]);
  });

  it('says for a moment why a gate cannot be turned, until something else is to be said, and of land that it is the land', () => {
    const play = field();
    const { sim, placing } = play;
    raise(sim, 'wall', X + 1, Y);
    play.take('gate');
    const words = () => tagFor(sim, placing, null)!.html;
    placing.turn(sim);
    play.run(PLACING.says - 0.1);
    expect(words()).toBe('Walls decide how it stands');
    play.run(0.2);
    expect(words()).toContain('<b>Gate</b>');
    // A press for placing that does nothing says why itself.
    raise(sim, 'storage', X, Y);
    placing.turn(sim);
    expect(words()).toBe('Walls decide how it stands');
    play.tap();
    expect(words()).toContain('Something is here');
    // Anything but a gate can be turned there.
    play.take('wall');
    expect([placing.spot!.by, placing.turn(sim)]).toEqual([undefined, true]);

    const wide = new Play(bare(newGame({ seed: 1, area: 'island', peaceful: true })));
    const a = wide.sim.area;
    for (let y = 2; y < a.h - 2; y++) for (let x = 2; x < a.w - 2; x++) {
      if (gateLine(wide.sim, a, x, y)?.axis !== 0) continue;
      standAt(wide.sim, x + 0.5, y + 1.5, -Math.PI / 2);
      if (canPlace(wide.sim, 'gate', x, y, 0) || !canStand(wide.sim, a, x + 0.5, y + 1.5, 0.3, heightAt(a, x, y))) continue;
      wide.placing.start(wide.sim, 'gate');
      expect(wide.placing.spot).toMatchObject({ x, y, by: 'land' });
      expect(wide.placing.turn(wide.sim)).toBe(false);
      expect(tagFor(wide.sim, wide.placing, null)!.html).toBe('Land decides how it stands');
      return;
    }
    expect.unreachable('no such place on the island');
  });

  it('says why nothing can be placed there, and a press there places nothing', () => {
    const play = field();
    const { sim, placing } = play;
    raise(sim, 'storage', X, Y);
    play.take('campfire');
    expect(placing.spot!.problem).toBe('taken');
    expect(tagFor(sim, placing, null)).toMatchObject({ look: 'bad' });
    expect(tagFor(sim, placing, null)!.html).toContain('Something is here');
    play.tap();
    expect([play.sent, placing.refused, placing.tool]).toEqual([[], true, 'campfire']);
    // Every problem that the sim can name has words.
    for (const problem of ['offMap', 'far', 'water', 'rock', 'uneven', 'overgrown', 'taken', 'player', 'landmark', 'keepFree'] as const) {
      placing.spot!.problem = problem;
      expect(tagFor(sim, placing, null)!.html, problem).toMatch(/<\/svg>[A-Z][a-z ]+$/);
    }
  });
});

describe('placing', () => {
  it('puts the piece where the outline was, also without any materials, and is over then', () => {
    const play = field().take('shelter');
    const { x, y, rot } = play.placing.spot!;
    play.tap();
    expect(play.sim.state.structures).toMatchObject([{ kind: 'shelter', x, y, rot, done: false, put: {} }]);
    expect([play.placing.on, play.placing.tool, play.placing.spot]).toEqual([false, null, null]);
  });

  it('goes on after a piece that is built in rows', () => {
    const rows = STRUCTURE_IDS.filter((k) => STRUCTURES[k].row);
    expect(rows).toEqual(['wall', 'stoneWall', 'spikeTrap']);
    for (const kind of rows) {
      const play = field().take(kind);
      play.tap();
      expect([play.placing.on, play.placing.tool], kind).toEqual([true, kind]);
      // What was just put there is no mistake.
      expect(play.placing.spot).toMatchObject({ problem: 'taken', fresh: true });
      expect(tagFor(play.sim, play.placing, null)!.look).toBe('');
      play.run(0.4, false, { move: { x: 0, y: 1 } });
      expect(play.placing.spot).toMatchObject({ problem: null, fresh: false });
      play.tap();
      expect(play.kinds).toEqual([kind, kind]);
    }
  });

  it('can be turned for the next one, which is no mistake either', () => {
    const play = field().take('wall');
    const { placing, sim } = play;
    play.tap();
    const { rot } = placing;
    placing.turn(sim);
    expect(placing.spot).toMatchObject({ problem: 'taken', fresh: true, rot: (rot + 1) % 4 });
    expect(tagFor(sim, placing, null)).toMatchObject({ look: '' });
    expect(tagFor(sim, placing, null)!.html).toContain('Walk on');
    // Coming back to it later is one.
    play.run(0.6, false, { move: { x: 0, y: 1 } });
    play.run(0.6, false, { move: { x: 0, y: -1 } });
    sim.state.player.facing = 0;
    placing.aim(sim);
    expect(placing.spot).toMatchObject({ x: X, y: Y, problem: 'taken', fresh: false });
    expect(tagFor(sim, placing, null)).toMatchObject({ look: 'bad' });
  });

  it('lays a whole row while the button is held and the player walks', () => {
    const play = field().take('wall');
    // Walks backwards along the row: the outline goes ahead, so it is laid before the player gets there.
    play.sim.state.player.facing = Math.PI;
    play.placing.aim(play.sim);
    play.run(1.2, true, { move: { x: -1, y: 0 } });
    const xs = play.sim.state.structures.map((s) => s.x);
    expect(xs.length).toBeGreaterThan(3);
    expect(xs).toEqual(xs.map((_, i) => xs[0]! - i));
    expect(new Set(play.sim.state.structures.map((s) => s.y)).size).toBe(1);
    const n = xs.length;
    play.run(0.6, false, { move: { x: -1, y: 0 } });
    expect(play.sim.state.structures).toHaveLength(n);
  });

  it('lays nothing with a thumb that came down on a place where nothing can be', () => {
    const play = field();
    raise(play.sim, 'storage', X, Y);
    play.take('wall');
    play.run(0.8, true, { move: { x: 0, y: 1 } });
    expect(play.kinds).toEqual(['storage']);
  });

  it('does not take a tap that was meant for the button that was there before', () => {
    const play = field();
    play.placing.start(play.sim, 'wall');
    play.tap();
    expect(play.sent).toEqual([]);
    play.run(PLACING.settle);
    play.tap();
    expect(play.sent).toHaveLength(1);
  });
});

describe('when a Kept comes', () => {
  it('gives the other buttons back at once, places nothing, and comes back with the same piece when it is quiet', () => {
    const play = field().take('gate');
    const { sim, placing } = play;
    placing.turn(sim);
    const { rot } = placing;
    const k = kept(sim, 6, 'charge');
    play.tick(true);
    expect([placing.on, placing.waiting, placing.spot, placing.tool]).toEqual([false, true, null, 'gate']);
    play.tick();
    play.tap();
    expect(play.sent).toEqual([]);
    sim.state.kept = sim.state.kept.filter((o) => o !== k);
    play.run(PLACING.calm - 0.2);
    expect(placing.on).toBe(false);
    play.run(0.4);
    expect([placing.on, placing.tool, placing.rot]).toEqual([true, 'gate', rot]);
    // The bag was under the thumb a moment ago.
    play.tap();
    expect(play.sent).toEqual([]);
    play.run(PLACING.settle);
    play.tap();
    expect(play.kinds).toEqual(['gate']);
  });

  it('lets go of a row and of taking down', () => {
    const play = field().take('wall');
    play.tick(true);
    expect(play.kinds).toEqual(['wall']);
    const k = kept(play.sim, 6, 'charge');
    play.tick(true, { move: { x: 0, y: 1 } });
    play.sim.state.kept = play.sim.state.kept.filter((o) => o !== k);
    // The thumb has been down all along.
    play.run(PLACING.calm + PLACING.settle + 1, true, { move: { x: 0, y: 1 } });
    expect(play.kinds).toEqual(['wall']);
  });

  it('makes room for one that hits out of the dark', () => {
    const play = field().take('gate');
    play.placing.onEvents([{ type: 'playerHurt', dx: 1, dy: 0, damage: 5 } as never]);
    expect(play.placing.on).toBe(false);
  });

  it('gives away nobody who is hidden, and is not held up by one that is far away, down or leaving', () => {
    const { sim } = field();
    const k = kept(sim, 4, 'watch');
    expect(hardPressed(sim)).toBe(true);
    sim.state.tick = NIGHT;
    sim.base.refresh();
    expect(hardPressed(sim)).toBe(false);
    k.mode = 'charge';
    expect(hardPressed(sim)).toBe(true);
    k.mode = 'down';
    expect(hardPressed(sim)).toBe(false);
    k.mode = 'charge';
    k.x = k.prevX = sim.state.player.x + PLACING.fight + 0.5;
    expect(hardPressed(sim)).toBe(false);
  });

  it('is not held up by one that means no harm, however near', () => {
    const { sim } = field();
    const k = kept(sim, 1.5, 'guard');
    expect([hardPressed(sim), keptNear(sim, [k])]).toEqual([true, true]);
    for (const mode of ['bars', 'comes', 'sits', 'goes'] as const) {
      k.mode = mode;
      expect([hardPressed(sim), keptNear(sim, [k])], mode).toEqual([false, false]);
    }
  });

  it('makes room for a boar that charges, so that Dodge is there, and not for one that only stares or for a deer', () => {
    const play = field().take('gate');
    const { sim, placing } = play;
    const boar = Object.assign(spawnAnimal(sim, 'boar', sim.state.player.x + 7, sim.state.player.y), { until: 99 });
    Object.assign(spawnAnimal(sim, 'deer', sim.state.player.x, sim.state.player.y + 3), { until: 99 });
    play.run(1);
    expect(placing.on).toBe(true);
    hurtAnimal(sim, boar, 1, 0, 0);
    for (let i = 0; i < 90 && boar.mode !== 'strike'; i++) play.tick();
    expect(boar.mode).toBe('strike');
    expect([placing.on, placing.waiting, placing.tool]).toEqual([false, true, 'gate']);
  });

  /** One that watches, from where it could be seen but for what stands in between, does not make room, and one that comes does. */
  const hides = (sim: Sim, k: { x: number; y: number; mode: KeptMode }, what: string) => {
    k.mode = 'watch';
    expect(inSight(sim, k.x, k.y), `${what}: by day`).toBe(true);
    expect(hardPressed(sim), `${what}: watching`).toBe(false);
    k.mode = 'charge';
    expect(hardPressed(sim), `${what}: coming`).toBe(true);
    k.mode = 'watch';
  };

  it('does not give away one behind a wall, but one behind pieces that are only marked out is in plain view', () => {
    const { sim } = field();
    const k = kept(sim, 4, 'watch');
    const walls = [-1, 0, 1].map((i) => mark(sim, 'wall', X + 1, Y + i));
    expect(hardPressed(sim), 'marked out').toBe(true);
    for (const w of walls) fill(sim, w, 3);
    expect(hardPressed(sim), 'nearly done').toBe(true);
    for (const w of walls) fill(sim, w);
    hides(sim, k, 'wall');
    for (const w of walls) dismantle(sim, w.id);
    expect(sim.state.structures).toEqual([]);
    expect(hardPressed(sim), 'taken down').toBe(true);
  });

  it('goes on placing beside a wall with one behind it, without a word', () => {
    const play = field();
    for (const i of [-1, 0, 1]) raise(play.sim, 'wall', X + 1, Y + i);
    play.take('campfire');
    // Held where it is, whatever it would like to do.
    const k = kept(play.sim, 4, 'watch');
    const { x, y } = k;
    for (let i = 0; i < 60; i++) {
      Object.assign(k, { x, y, mode: 'watch' });
      play.tick();
    }
    expect([play.placing.on, play.placing.spot?.problem]).toEqual([true, null]);
    play.tap();
    expect(play.kinds).toEqual(['wall', 'wall', 'wall', 'campfire']);
  });

  it('does not give away one behind a trunk or a landmark', () => {
    for (const area of ['test', 'island'] as const) {
      const sim = newGame({ seed: 1, area, peaceful: true });
      sim.state.kept = [];
      const k = kept(sim, 2, 'watch');
      const a = sim.area;
      const what = area === 'test' ? a.nodes.filter((n) => n.kind === 'pine') : a.places.flatMap((p) => PLACES[p.id].plan.flatMap((row, j) => [...row].flatMap((c, i) => (c === '#' ? [{ x: p.x - p.half.x + i + 0.5, y: p.y - p.half.y + j + 0.5 }] : []))));
      let n = 0;
      for (const { x, y } of what) {
        const level = heightAt(a, Math.floor(x), Math.floor(y));
        /** The first place beside it, on that side, where somebody can stand. */
        const beside = (way: number) => [1.1, 2.1, 3.1].map((d) => ({ x: x + way * d, y })).find((p) => canStand(sim, a, p.x, p.y, 0.3, level) && heightAt(a, Math.floor(p.x), Math.floor(y)) === level);
        const [from, to] = [beside(-1), beside(1)];
        if (!from || !to || to.x - from.x >= PLACING.near) continue;
        n++;
        standAt(sim, from.x, from.y);
        Object.assign(k, { x: to.x, y: to.y });
        hides(sim, k, `${area} ${x}, ${y}`);
      }
      expect(n, area).toBeGreaterThan(5);
    }
  });

  it('does not give away a Hollow in the dark that has heard nothing', () => {
    const { sim } = field();
    sim.state.tick = NIGHT;
    sim.base.refresh();
    for (const far of [7, 4]) {
      sim.state.kept = [];
      const k = kept(sim, far, 'listen', 'hollow');
      expect(hardPressed(sim), `${far} m`).toBe(false);
      k.mode = 'hunt';
      expect(hardPressed(sim), `${far} m, coming`).toBe(true);
    }
    // By day it can be seen.
    sim.state.tick = 0;
    kept(sim, 4, 'listen', 'hollow');
    sim.state.kept.shift();
    expect(hardPressed(sim)).toBe(true);
  });

  it('says what the button would take of what the player has put down, and nothing over anything else that lies there', () => {
    const { sim, placing } = field();
    const p = sim.state.player;
    const drop: Drop = { id: 900, area: 'test', x: p.x + 0.6, y: p.y, item: 'stone', n: 9, delay: 0, shed: true };
    sim.state.drops = [drop];
    const says = () => tagFor(sim, placing, pickTarget(sim))?.html.replace(/<[^>]*>/g, '');
    expect([says(), shedLabel(drop)]).toEqual(['Pick up 9', 'Pick up 9 stone']);
    drop.n = 1;
    expect([says(), shedLabel(drop)]).toEqual(['Pick up ', 'Pick up stone']);
    p.pack = Array.from({ length: 14 }, () => ({ item: 'leaves', n: 30 }));
    expect(pickTarget(sim)).toMatchObject({ verb: 'pickup', obstacle: 'bagFull' });
    expect(says()).toBeUndefined();
    p.pack = [];
    delete drop.shed;
    expect(pickTarget(sim)).toMatchObject({ verb: 'pickup' });
    expect(says()).toBeUndefined();
  });

  it('is in the way of no fight with its words', () => {
    const { sim, placing } = field();
    carry(sim, ['wood', 4]);
    mark(sim, 'wall', X, Y);
    const target = pickTarget(sim);
    expect(target).toMatchObject({ verb: 'build' });
    expect(tagFor(sim, placing, target)!.html).toContain('Wall');
    kept(sim, 4, 'watch');
    expect(tagFor(sim, placing, target)).toBeNull();
  });
});

describe('taking down', () => {
  /** Seconds until the piece is gone, with the thumb down. */
  const takes = (play: Play): number => {
    for (let i = 1; i < 90; i++) {
      play.tick(true);
      if (!play.sim.state.structures.length) return i / 30;
    }
    return Infinity;
  };

  it('takes a tap for lines on the ground, and longer the more there is to lose', () => {
    const empty = field();
    mark(empty.sim, 'wall', X, Y);
    expect(takes(empty.take('clear'))).toBeCloseTo(1 / 30);
    const begun = field();
    fill(begun.sim, mark(begun.sim, 'wall', X, Y), 1);
    expect(takes(begun.take('clear'))).toBeCloseTo(PLACING.hold, 1);
    const done = field();
    raise(done.sim, 'wall', X, Y);
    expect(takes(done.take('clear'))).toBeCloseTo(PLACING.holdDone, 1);
    // Rain in a collector that is still marked out does not exist, but what lies in a box is not lost to a tap.
    expect(PLACING.holdDone).toBeGreaterThan(PLACING.hold);
    expect(PLACING.hold).toBeGreaterThanOrEqual(0.4);
  });

  it('says what comes back, and to hold the button if it was only tapped', () => {
    const play = field();
    raise(play.sim, 'wall', X, Y);
    play.take('clear');
    expect(tagFor(play.sim, play.placing, null)).toMatchObject({ look: 'away' });
    expect(tagFor(play.sim, play.placing, null)!.html).toMatch(/Wall.*gives back.*2/s);
    play.run(0.2, true);
    expect(play.placing.progress).toBeGreaterThan(0.1);
    play.tick();
    expect([play.placing.progress, play.placing.refused, play.kinds]).toEqual([0, true, ['wall']]);
    expect(tagFor(play.sim, play.placing, null)!.html).toBe('Hold the button');
  });

  it('says what is in a piece as well, because that comes out too', () => {
    const play = field();
    const box = raise(play.sim, 'storage', X, Y);
    play.take('clear');
    const says = () => tagFor(play.sim, play.placing, null)!.html.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
    expect([says(), clearLabel(play.sim, box)]).toEqual(['Storage box gives back 4', 'Hold to take down the storage box. 4 wood back']);
    box.box = [{ item: 'stone', n: 3 }];
    expect([says(), clearLabel(play.sim, box)]).toEqual(['Gives back 4 and 1 stack', 'Hold to take down the storage box. 4 wood and 1 stack back']);
    box.box.push({ item: 'wood', n: 30 });
    expect(says()).toBe('Gives back 4 and 2 stacks');
    play.sim.state.structures = [];
    play.sim.base.refresh();
    // Its one piece of wood has not burned, and counts with the rest.
    const fire = raise(play.sim, 'campfire', X, Y);
    play.placing.aim(play.sim);
    const put = STRUCTURES.campfire.cost;
    expect(clearLabel(play.sim, fire)).toBe(`Hold to take down the campfire. ${Math.floor(put.wood! / 2) + 1} wood, ${Math.floor(put.stone! / 2)} stone back`);
  });

  it('never goes on to the next piece under a thumb that stays down', () => {
    const play = field();
    raise(play.sim, 'wall', X, Y);
    raise(play.sim, 'wall', X, Y + 1);
    play.take('clear');
    play.run(4, true);
    expect(play.kinds).toHaveLength(1);
    // Nor does it, if the player turns to another one meanwhile.
    play.tick();
    const other = field();
    raise(other.sim, 'wall', X, Y);
    raise(other.sim, 'wall', X - 1, Y - 1);
    other.take('clear');
    other.run(0.7, true);
    standAt(other.sim, X - 0.5, Y + 0.5, -Math.PI / 2);
    other.run(3, true);
    expect(other.kinds).toHaveLength(2);
  });

  it('starts again after a call or a turned phone', () => {
    const play = field();
    raise(play.sim, 'wall', X, Y);
    play.take('clear');
    play.run(0.8, true);
    play.placing.release();
    play.run(0.8, true);
    expect([play.kinds, play.placing.tool]).toEqual([['wall'], 'clear']);
  });

  it('always leads out for somebody who has walled themselves in, on any side and with nothing in the bag', () => {
    // As in #221: a wall finished under their own feet, two of their own beside it, and two that somebody else has left. None of it is a way out by itself.
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
      const play = field();
      const { sim } = play;
      standAt(sim, X + 0.5, Y - 2.5);
      const ground = mark(sim, 'wall', X, Y);
      for (const [x, y] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
        const s = raise(sim, y ? 'wall' : 'stoneWall', X + x, Y + y);
        if (x) s.ruin = 1;
        else s.hp = 1;
      }
      standAt(sim, X + 0.5, Y + 0.5, Math.atan2(dy, dx));
      fill(sim, ground);
      sim.base.refresh();
      carry(sim);
      const out = () => Math.hypot(sim.state.player.x - X - 0.5, sim.state.player.y - Y - 0.5);
      for (const move of [{ x: 1, y: 0 }, { x: -1, y: 0 }, { x: 0, y: 1 }, { x: 0, y: -1 }]) play.run(0.5, false, { move });
      expect([ground.solid, out() < 0.5], 'shut in').toEqual([false, true]);
      play.run(0.3, false, { move: { x: dx, y: dy } });
      play.take('clear');
      play.run(PLACING.holdDone + 0.1, true);
      play.run(1, false, { move: { x: dx, y: dy } });
      expect(out(), `to ${dx}, ${dy}`).toBeGreaterThan(1.5);
    }
  });

  it('picks what the player looks at, and nothing that is out of reach', () => {
    const play = field();
    const east = raise(play.sim, 'wall', X, Y);
    const west = raise(play.sim, 'wall', X - 2, Y);
    play.take('clear');
    expect(play.placing.piece!.id).toBe(east.id);
    standAt(play.sim, X - 0.5, Y + 0.5, Math.PI);
    play.placing.aim(play.sim);
    expect(play.placing.piece!.id).toBe(west.id);
    standAt(play.sim, X - 0.5, Y + 4.5);
    play.placing.aim(play.sim);
    expect(play.placing.piece).toBeNull();
    play.tap();
    expect([play.sent, play.placing.refused]).toEqual([[], true]);
  });
});

describe('moving', () => {
  const STAYS: StructureKind[] = ['campfire', 'shelter', 'wall', 'stoneWall', 'gate', 'spikeTrap'];
  const says = (play: Play) => tagFor(play.sim, play.placing, null)!.html.replace(/<svg.*?<\/svg>/gs, '').replace(/<[^>]*>/g, '');
  /** A box right before the player, with a fire near by that makes a base of the place. */
  const base = (kind: StructureKind = 'storage') => {
    const play = field();
    raise(play.sim, 'campfire', X - 3, Y + 3);
    const s = raise(play.sim, kind, X, Y, 1);
    if (s.box) s.box = [{ item: 'wood', n: 30 }];
    return { play, s, sim: play.sim, placing: play.placing };
  };
  /** Picks it up, walks north and looks at the free ground there. */
  const carryNorth = (play: Play) => {
    play.tap();
    play.run(PLACING.settle);
    standAt(play.sim, X - 0.5, Y - 1.5);
    play.tick();
  };

  it('takes two taps: one at the piece, one at its new place, and the hands are free for the next', () => {
    const { play, s, sim, placing } = base();
    play.take('move');
    expect([placing.piece?.id, placing.fixed, placing.spot, placing.turns]).toEqual([s.id, null, null, false]);
    expect([says(play), moveLabel(placing.piece, placing.fixed)]).toEqual(['Storage box Tap to move', 'Pick up the storage box to move it']);
    play.tap();
    expect([placing.lifted, placing.piece, placing.turns, play.sent]).toEqual([s.id, null, true, []]);
    // As it stood, and where it stood: there it would not move at all.
    expect(placing.spot).toEqual({ kind: 'storage', x: X, y: Y, rot: 1, problem: 'same', fresh: false });
    expect(says(play)).toBe('Walk to its new place');
    play.run(PLACING.settle);
    standAt(sim, X - 0.5, Y - 1.5);
    play.tick();
    expect(says(play)).toBe('Storage box goes here');
    placing.turn(sim);
    play.tap();
    expect(play.sent).toEqual([{ type: 'relocate', id: s.id, x: X, y: Y - 2, rot: 2 }]);
    expect(s).toMatchObject({ x: X, y: Y - 2, rot: 2, box: [{ item: 'wood', n: 30 }] });
    expect([placing.tool, placing.lifted, placing.on, says(play)]).toEqual(['move', null, true, 'It stands here now']);
    const next = raise(sim, 'workbench', X, Y + 1);
    standAt(sim, X - 0.5, Y + 1.5);
    play.run(PLACING.settle);
    expect([placing.piece?.id, says(play)]).toEqual([next.id, 'Workbench Tap to move']);
  });

  it('is not finished by the second half of a double tap, nor picked up again by one', () => {
    const { play, s, sim, placing } = base();
    play.take('move');
    play.tap();
    standAt(sim, X - 0.5, Y - 1.5);
    play.tick();
    expect(placing.spot!.problem).toBeNull();
    play.tap();
    expect([play.sent, placing.lifted]).toEqual([[], s.id]);
    play.run(PLACING.settle);
    play.tap();
    play.tap();
    expect([play.sent.length, placing.lifted]).toEqual([1, null]);
  });

  it('changes nothing in the game until it is put down, and cancel leaves the piece where it is', () => {
    const { play, s, sim, placing } = base();
    const idle = new Game(cloneState(sim.state));
    const pass = (seconds: number) => {
      for (let i = 0; i < Math.round(seconds * 30); i++) idle.step(idleInput());
    };
    play.take('move');
    pass(PLACING.settle + 0.1);
    play.tap();
    play.run(1);
    pass(1 + 2 / 30);
    expect(placing.lifted).toBe(s.id);
    expect(hashState(sim.state)).toBe(hashState(idle.state));
    placing.back(sim);
    expect([placing.tool, placing.lifted, placing.spot, placing.piece?.id]).toEqual(['move', null, null, s.id]);
    placing.back(sim);
    expect([placing.tool, placing.on, play.sent]).toEqual([null, false, []]);
    expect(hashState(sim.state)).toBe(hashState(idle.state));
  });

  it('says of a piece of a ruin that it has to be repaired first, and goes for one of the player’s own beside it', () => {
    const { play, s, placing, sim } = base();
    s.ruin = 1;
    sim.base.refresh();
    play.take('move');
    expect([placing.piece?.id, placing.fixed, says(play)]).toEqual([s.id, 'ruin', 'Repair it first']);
    expect(moveLabel(s, placing.fixed)).toBe('The ruined storage box cannot be moved now. Repair it first');
    play.tap();
    expect([placing.lifted, placing.refused]).toEqual([null, true]);
    const own = raise(sim, 'storage', X, Y - 1);
    play.tick();
    expect([placing.piece?.id, placing.fixed]).toEqual([own.id, null]);
  });

  it('says of the rest that it cannot be moved, but offers a box that stands beside a wall', () => {
    for (const kind of STAYS) {
      const { play, s, placing } = base(kind);
      play.take('move');
      expect([placing.piece?.id, placing.fixed]).toEqual([s.id, 'fixed']);
      expect([tagFor(play.sim, placing, null)!.look, says(play)]).toEqual(['bad', `${STRUCTURES[kind].name} cannot be moved`]);
      play.tap();
      expect([placing.lifted, placing.refused], kind).toEqual([null, true]);
    }
    const { play, s, placing, sim } = base();
    raise(sim, 'wall', X, Y - 1);
    standAt(sim, X - 0.5, Y + 0.2, -0.4);
    play.take('clear');
    expect(placing.piece!.kind).toBe('wall');
    play.take('move');
    expect(placing.piece!.id).toBe(s.id);
    standAt(sim, X - 0.5, Y + 6.5);
    play.tick();
    expect([placing.piece, says(play), moveLabel(null, null)]).toEqual([null, 'Walk up to a piece', 'Move: nothing near']);
  });

  it('says why it cannot be put down: something in the way, or too far from the base', () => {
    const { play, sim, placing, s } = base();
    raise(sim, 'wall', X, Y - 2);
    play.take('move');
    carryNorth(play);
    expect([placing.spot!.problem, says(play)]).toEqual(['taken', 'Something is here']);
    play.tap();
    expect([play.sent, placing.refused, placing.lifted]).toEqual([[], true, s.id]);
    sim.state.structures = [s];
    sim.base.refresh();
    play.tick();
    expect([placing.spot!.problem, says(play)]).toEqual(['noBase', 'Only within the base']);
  });

  it('waits while a Kept comes, and after a blow, with the piece still in mind and still in its place', () => {
    const { play, s, sim, placing } = base();
    play.take('move');
    carryNorth(play);
    const k = kept(sim, 6, 'charge');
    play.tick(true);
    expect([placing.on, placing.waiting, placing.spot, play.sent]).toEqual([false, true, null, []]);
    sim.state.kept = sim.state.kept.filter((o) => o !== k);
    play.run(PLACING.calm + PLACING.settle + 0.2);
    expect([placing.on, placing.lifted, placing.spot!.problem]).toEqual([true, s.id, null]);
    placing.onEvents([{ type: 'playerHurt', dx: 1, dy: 0, damage: 5 } as never]);
    expect([placing.on, placing.lifted]).toEqual([false, s.id]);
    expect(s).toMatchObject({ x: X, y: Y, rot: 1 });
  });

  it('says that there is a raid, or somebody at work on the base, who is no reason to stop building', () => {
    const { play, sim, placing, s } = base();
    play.take('move');
    const k = kept(sim, 7, 'wreck', 'breaker');
    k.prey = s.id;
    placing.aim(sim);
    expect([placing.fixed, says(play), hardPressed(sim)]).toEqual(['danger', 'Not while they are near', false]);
    k.x = k.prevX = X + 30;
    placing.aim(sim);
    expect(placing.fixed).toBeNull();
    bind(sim, [k], true);
    placing.aim(sim);
    expect([says(play), moveLabel(s, placing.fixed)]).toEqual(['Not during a raid', 'The storage box cannot be moved now. Not during a raid']);
  });

  it('is over if the piece is broken meanwhile or the player leaves for another map', () => {
    for (const how of ['broken', 'gone'] as const) {
      const { play, s, sim, placing } = base();
      play.take('move');
      carryNorth(play);
      if (how === 'broken') dismantle(sim, s.id);
      else s.area = 'island';
      sim.base.refresh();
      placing.aim(sim);
      expect([placing.lifted, placing.spot, placing.turns], how).toEqual([null, null, false]);
      play.tap();
      expect(play.sent, how).toEqual([]);
    }
  });

  it('is for one press at a time, however long the thumb stays down', () => {
    const { play, placing, s } = base();
    play.take('move');
    play.run(3, true);
    expect([placing.lifted, play.sent]).toEqual([s.id, []]);
  });
});

it('adds up what is still needed for all that is marked out', () => {
  const { sim } = field();
  fill(sim, mark(sim, 'wall', X, Y), 1);
  mark(sim, 'gate', X, Y + 1);
  raise(sim, 'storage', X, Y - 1);
  expect(openNeeds(sim)).toEqual({ pieces: 2, needs: [{ item: 'wood', n: 8 }, { item: 'rope', n: 1 }] });
});

it('the outline and the command agree on where there is room, all over the map', () => {
  const sim = newGame({ seed: 3, peaceful: true });
  sim.state.kept = [];
  const placing = new Placing();
  let no = 0;
  let yes = 0;
  for (let y = 3; y < sim.area.h - 3; y += 3) {
    for (let x = 3; x < sim.area.w - 3; x += 3) {
      if (!sim.paths.open(sim.area, x, y)) continue;
      standAt(sim, x + 0.5, y + 0.5, x + y);
      placing.start(sim, 'shelter');
      const s = placing.spot!;
      expect(s.problem).toBe(canPlace(sim, 'shelter', s.x, s.y, s.rot));
      sim.step({ ...idleInput(), commands: [{ type: 'place', kind: 'shelter', x: s.x, y: s.y, rot: s.rot }] });
      const there = sim.state.structures.length > 0;
      expect(there).toBe(s.problem === null);
      if (there) yes++;
      else no++;
      sim.state.structures = [];
      sim.base.refresh();
    }
  }
  expect(yes).toBeGreaterThan(20);
  expect(no).toBeGreaterThan(20);
});

describe('on the island', () => {
  /** Puts the player on each of these places in turn, looks four ways with every piece in hand, and presses. Counts what was said. */
  const round = (sim: Sim, places: readonly { x: number; y: number }[]) => {
    const placing = new Placing();
    const said = new Map<MoveProblem | 'fine', number>();
    const done = new Set<StructureKind>();
    for (const { x, y } of places) {
      if (!sim.paths.open(sim.area, x, y)) continue;
      for (const kind of STRUCTURE_IDS) for (let i = 0; i < 4; i++) {
        standAt(sim, x + 0.5, y + 0.5, (i * Math.PI) / 2);
        placing.start(sim, kind);
        const s = placing.spot!;
        const where = `${kind} at ${s.x}, ${s.y}`;
        const { look, html } = tagFor(sim, placing, null)!;
        expect([look, html.includes(STRUCTURES[kind].name)], where).toEqual(s.problem ? ['bad', false] : ['', true]);
        said.set(s.problem ?? 'fine', (said.get(s.problem ?? 'fine') ?? 0) + 1);
        sim.step({ ...idleInput(), commands: [{ type: 'place', kind, x: s.x, y: s.y, rot: s.rot }] });
        expect(sim.state.structures.length, where).toBe(s.problem ? 0 : 1);
        if (!s.problem) done.add(kind);
        sim.state.structures = [];
        sim.base.refresh();
      }
    }
    return { said, done };
  };
  const start = () => {
    const sim = newGame({ seed: 1, area: 'island', peaceful: true });
    sim.state.kept = [];
    return sim;
  };
  const all = [...STRUCTURE_IDS].sort();

  it('the outline tells the truth beside every landmark and at every way in', () => {
    const sim = start();
    const around = sim.area.places.flatMap((p) => [-1, 0, 1].flatMap((i) => [-1, 0, 1].map((j) => ({ x: Math.round(p.x + i * (p.half.x + 1)), y: Math.round(p.y + j * (p.half.y + 1)) }))));
    const { said, done } = round(sim, [...around, ...Object.values(LANDINGS)]);
    expect([...done].sort()).toEqual(all);
    for (const why of ['landmark', 'keepFree', 'uneven', 'overgrown', 'fine'] as const) expect(said.get(why) ?? 0, why).toBeGreaterThan(20);
  });

  it('and at the shore and on ledges', () => {
    const sim = start();
    const a = sim.area;
    const edges: Record<'water' | 'uneven', { x: number; y: number }[]> = { water: [], uneven: [] };
    for (let y = 3; y < a.h - 3; y += 2) for (let x = 3; x < a.w - 3; x += 2) {
      const [here, there] = [y * a.w + x, y * a.w + x + 1];
      if (!sim.paths.open(a, x, y)) continue;
      if (a.ground[here] !== G.shallow && a.ground[there] === G.shallow) edges.water.push({ x, y });
      else if (a.height[there]! - a.height[here]! >= 2) edges.uneven.push({ x, y });
    }
    for (const why of ['water', 'uneven'] as const) {
      expect(edges[why].length, why).toBeGreaterThan(60);
      const { said, done } = round(sim, edges[why].filter((_, i) => i % Math.floor(edges[why].length / 60) === 0));
      expect([...done].sort(), why).toEqual(all);
      // One look in four goes straight at the edge. Along a ledge only the pieces that are two tiles wide lie on both sides of it.
      expect(said.get(why)!, why).toBeGreaterThan(why === 'water' ? 60 * STRUCTURE_IDS.length * 0.2 : 60);
    }
  });

  it.each(SITES.map((s) => [s.region, s] as const))('every piece finds room on the site in the %s', (_, site) => {
    const sim = start();
    clear(sim, site.x + 0.5, site.y + 0.5, site.r + 1);
    const { said, done } = round(sim, [-2, 0, 2].flatMap((i) => [-2, 0, 2].map((j) => ({ x: site.x + i, y: site.y + j }))));
    expect([...done].sort()).toEqual(all);
    // The cabin stands on the site in the Pinewood.
    expect([...said.keys()].filter((why) => why !== 'fine' && why !== 'landmark')).toEqual([]);
    expect(said.get('fine')).toBeGreaterThan(9 * STRUCTURE_IDS.length * 4 * 0.5);
  });
});
