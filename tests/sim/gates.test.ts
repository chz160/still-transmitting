import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { StructureKind } from '../../src/data/structures.ts';
import { newGame } from '../../src/sim/newGame.ts';
import { cloneState, hashState, openSave, seal } from '../../src/sim/save.ts';
import { Sim } from '../../src/sim/sim.ts';
import { dismantle } from '../../src/sim/systems/build.ts';
import { canPlace, gateLine, hurtStructure } from '../../src/sim/systems/structures.ts';
import type { GameState, Structure, Turn } from '../../src/sim/types.ts';
import { G, type Area } from '../../src/sim/world/area.ts';
import { bare, FIELD, mark, raise, standAt, tryRaise } from '../helpers/build.ts';
import { die, next, reload } from '../helpers/ruins.ts';

/** A gate stands in line with the walls beside it, however it was turned and whatever came first. */

const { x: X, y: Y } = FIELD;
const TURNS = [0, 1, 2, 3] as const;
const WEST = [-1, 0], EAST = [1, 0], NORTH = [0, -1], SOUTH = [0, 1];
type Side = number[];

function field(): Sim {
  const sim = bare(newGame({ seed: 1, peaceful: true }));
  standAt(sim, X - 3, Y + 3.5);
  return sim;
}
const beside = (sim: Sim, [dx, dy]: Side, kind: StructureKind = 'wall'): Structure => raise(sim, kind, X + dx!, Y + dy!);
/** Takes a finished piece down by hand. */
function takeDown(sim: Sim, s: Structure): void {
  standAt(sim, s.x + 0.5, s.y + 2.2);
  dismantle(sim, s.id);
  expect(sim.state.structures).not.toContain(s);
}

/** The sides with something on them, and the axis on which the gate has to stand: 0 from west to east, 1 from north to south. */
const LINES: [string, Side[], 0 | 1][] = [
  ['west and east', [WEST, EAST], 0],
  ['north and south', [NORTH, SOUTH], 1],
  ['only west', [WEST], 0],
  ['only east', [EAST], 0],
  ['only north', [NORTH], 1],
  ['only south', [SOUTH], 1],
  ['west and east, where a third wall meets them', [WEST, EAST, SOUTH], 0],
  ['north and south, where a third wall meets them', [NORTH, SOUTH, EAST], 1],
];

describe('a gate beside walls', () => {
  it.each(LINES)('%s: stands in line with them, whichever way it was turned', (_, sides, axis) => {
    for (const rot of TURNS) {
      const before = field();
      for (const s of sides) beside(before, s);
      expect(raise(before, 'gate', X, Y, rot).rot % 2, `walls first, turned ${rot}`).toBe(axis);
      const after = field();
      const gate = raise(after, 'gate', X, Y, rot);
      expect(gate.rot, 'nothing beside it yet').toBe(rot);
      for (const s of sides) beside(after, s);
      expect(gate.rot % 2, `gate first, turned ${rot}`).toBe(axis);
    }
  });

  it('goes by stone walls, other gates and what is only marked out as well, and by nothing else', () => {
    for (const kind of ['wall', 'stoneWall', 'gate'] as const) {
      const sim = field();
      mark(sim, kind, X, Y - 1);
      expect(raise(sim, 'gate', X, Y, 0).rot, kind).toBe(1);
    }
    for (const kind of ['storage', 'spikeTrap', 'campfire', 'standingTorch'] as const) {
      const sim = field();
      raise(sim, kind, X, Y - 1);
      expect(raise(sim, 'gate', X, Y, 0).rot, kind).toBe(0);
    }
  });

  it('keeps the side that it looks to', () => {
    const sim = field();
    beside(sim, WEST);
    const seen = TURNS.map((rot) => {
      const gate = raise(sim, 'gate', X, Y, rot);
      sim.state.structures.splice(sim.state.structures.indexOf(gate), 1);
      sim.base.refresh();
      return gate.rot;
    });
    expect(seen).toEqual([0, 0, 2, 2]);
  });

  it('goes by the player at a corner, where four walls meet and in the open', () => {
    for (const sides of [[], [WEST, NORTH], [EAST, SOUTH], [WEST, EAST, NORTH, SOUTH]]) {
      for (const rot of TURNS) {
        const sim = field();
        for (const s of sides) beside(sim, s);
        expect(raise(sim, 'gate', X, Y, rot).rot, `${sides.length} walls`).toBe(rot);
      }
    }
  });

  it('turns to what is left when a wall is taken down or broken, and stays as it is when none is left', () => {
    for (const goes of [takeDown, (sim: Sim, s: Structure) => void hurtStructure(sim, s, 1e6)]) {
      const sim = field();
      const [west, north] = [beside(sim, WEST), beside(sim, NORTH)];
      const gate = raise(sim, 'gate', X, Y, 2);
      expect(gate.rot).toBe(2);
      goes(sim, west);
      expect(gate.rot).toBe(3);
      goes(sim, north);
      expect(gate.rot).toBe(3);
    }
  });

  it('closes the gap between two cliffs or rocks, where walls do not decide it', () => {
    const sim = bare(newGame({ seed: 1, area: 'island', peaceful: true }));
    const a = sim.area;
    const found = new Set<number>();
    for (let y = 2; y < a.h - 2 && found.size < 2; y++) for (let x = 2; x < a.w - 2 && found.size < 2; x++) {
      const line = gateLine(sim, a, x, y);
      if (!line || found.has(line.axis)) continue;
      const { axis } = line;
      expect(line.by).toBe('land');
      standAt(sim, x + 0.5, y + 1.5);
      if (canPlace(sim, 'gate', x, y, 0)) continue;
      found.add(axis);
      const gate = raise(sim, 'gate', x, y, (1 - axis) as Turn);
      expect(gate.rot % 2, `${x}, ${y}`).toBe(axis);
      // A wall along the cliff decides before the cliffs do.
      const wall = tryRaise(sim, 'wall', x + axis, y + 1 - axis);
      if (wall) expect(gate.rot % 2).toBe(1 - axis);
      sim.state.structures.length = 0;
      sim.base.refresh();
    }
    expect(found.size).toBe(2);
  });
});

describe('land on both sides of a gate', () => {
  /** The same map with something else on these two sides of the gate. */
  const shaped = (sim: Sim, sides: Side[], change: (a: Area, tile: number) => void): Area => {
    const a = { ...sim.area, ground: sim.area.ground.slice(), solid: sim.area.solid.slice(), height: sim.area.height.slice() };
    for (const [dx, dy] of sides) change(a, (Y + dy!) * a.w + X + dx!);
    return a;
  };
  const at = (sim: Sim, a: Area = sim.area) => gateLine(sim, a, X, Y);
  const LAND: [string, (a: Area, tile: number) => void][] = [
    ['deep water', (a, t) => (a.ground[t] = G.deep)],
    ['rock', (a, t) => (a.ground[t] = G.wall)],
    ['a landmark to see over', (a, t) => (a.solid[t] = 1)],
    ['a landmark that hides what is behind it', (a, t) => (a.solid[t] = 2)],
    ['a cliff going up', (a, t) => (a.height[t]! += 2)],
    ['a cliff going down', (a, t) => (a.height[t]! -= 2)],
  ];
  it.each(LAND)('%s: decides where it closes the gap, alone or together with a wall, and not on one side only', (_, change) => {
    for (const [pair, across, axis] of [[[WEST, EAST], NORTH, 0], [[NORTH, SOUTH], EAST, 1]] as const) {
      const sim = field();
      expect(at(sim)).toBeNull();
      expect(at(sim, shaped(sim, [...pair], change))).toEqual({ axis, by: 'land' });
      for (const side of pair) expect(at(sim, shaped(sim, [side], change))).toBeNull();
      // A corner of two walls, and the land goes on with one of them.
      beside(sim, pair[0]);
      beside(sim, across);
      expect(at(sim)).toBeNull();
      expect(at(sim, shaped(sim, [pair[1]], change))).toEqual({ axis, by: 'land' });
    }
  });

  it('does not decide where somebody can walk on, nor against a wall', () => {
    const sim = field();
    for (const change of [(a: Area, t: number) => void (a.height[t]! += 1), (a: Area, t: number) => void (a.height[t]! -= 1), (a: Area, t: number) => void (a.ground[t] = G.shallow)]) {
      expect(at(sim, shaped(sim, [WEST, EAST], change))).toBeNull();
    }
    beside(sim, NORTH);
    expect(at(sim, shaped(sim, [WEST, EAST], (a, t) => (a.ground[t] = G.deep)))).toEqual({ axis: 1, by: 'walls' });
  });
});

describe('games from before', () => {
  it.each(['v1', 'v20', 'v20.island'])('%s: gates that were saved standing across their walls are in line as soon as it is opened, and nothing else has changed', (name) => {
    const old = JSON.parse(readFileSync(`tests/fixtures/saves/${name}.json`, 'utf8')) as GameState;
    const line = (all: Structure[]) => all.map((o) => ({ ...o, rot: o.kind === 'gate' ? o.rot % 2 : o.rot }));
    // All of the gates in them are in line.
    const right = line(old.structures);
    const gates = old.structures.filter((s) => s.kind === 'gate');
    expect(gates.length).toBeGreaterThan(2);
    for (const g of gates) g.rot = ((g.rot + 1) % 4) as Turn;
    expect(line(old.structures)).not.toEqual(right);
    const open = openSave(seal(old, 1, 'a', 'b'), 'b');
    if (!('state' in open)) throw new Error(open.problem);
    expect(line(new Sim(open.state).state.structures)).toEqual(right);
  });

  it('a game that is closed and opened again is the same', () => {
    const sim = field();
    beside(sim, NORTH);
    raise(sim, 'gate', X, Y, 2);
    const was = hashState(cloneState(sim.state));
    expect(hashState(reload(sim).state)).toBe(was);
  });
});

it('a gate that is left in a ruin is in line with what still stands beside it, and otherwise hangs as it did', () => {
  let [left, alone] = [0, 0];
  for (let seed = 1; seed <= 24; seed++) {
    const sim = bare(newGame({ seed, peaceful: true }));
    standAt(sim, X - 3, Y + 3.5);
    beside(sim, NORTH);
    beside(sim, SOUTH);
    const { id } = raise(sim, 'gate', X, Y, 0);
    die(sim);
    next(sim);
    const gate = sim.state.structures.find((s) => s.id === id);
    if (!gate) continue;
    left++;
    if (sim.state.structures.length === 1) alone++;
    expect([gate.ruin, gate.rot], `seed ${seed}`).toEqual([1, 1]);
    expect(reload(sim).state.structures.find((s) => s.id === id)!.rot).toBe(1);
  }
  expect(left).toBeGreaterThan(5);
  expect(alone).toBeGreaterThan(0);
});
