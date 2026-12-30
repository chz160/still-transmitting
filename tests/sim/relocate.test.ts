import { describe, expect, it } from 'vitest';
import { wrongWith } from '../../src/bot/check.ts';
import { HOME } from '../../src/data/attention.ts';
import { PLACING, STRUCTURE_IDS, STRUCTURES, type StructureKind } from '../../src/data/structures.ts';
import type { KeptType } from '../../src/data/enemies.ts';
import { canStand } from '../../src/sim/move.ts';
import { newGame } from '../../src/sim/newGame.ts';
import { cloneState, hashState } from '../../src/sim/save.ts';
import { Sim } from '../../src/sim/sim.ts';
import { pickTarget } from '../../src/sim/systems/context.ts';
import { stationNear } from '../../src/sim/systems/crafting.ts';
import { spawnKept } from '../../src/sim/systems/kept.ts';
import { bind } from '../../src/sim/systems/keptGroup.ts';
import { isLit } from '../../src/sim/systems/light.ts';
import { canLift, canMove, type MoveProblem } from '../../src/sim/systems/relocate.ts';
import { canPlace, damageState, middleOf, pieceById } from '../../src/sim/systems/structures.ts';
import { rob } from '../../src/sim/systems/theft.ts';
import type { Command, KeptMode, Structure, Turn } from '../../src/sim/types.ts';
import { bare, FIELD, fill, mark, raise, standAt } from '../helpers/build.ts';
import { run, until } from '../helpers/inputs.ts';

const { x: X, y: Y } = FIELD;
const NIGHT = 400 * 30;
const MOVABLE: StructureKind[] = ['storage', 'snare', 'collector', 'dryingRack', 'workbench', 'standingTorch'];

/** Level ground, a campfire that makes a base of it, and the player looking east at tile X, Y. */
function camp(seed = 1): Sim {
  const sim = bare(newGame({ seed, peaceful: true }));
  sim.state.kept = [];
  raise(sim, 'campfire', X - 2, Y + 2);
  standAt(sim, X - 0.5, Y + 0.5);
  return sim;
}
const send = (sim: Sim, ...commands: Command[]) => run(sim, 1 / 30, { commands });
const move = (sim: Sim, s: Structure, x: number, y: number, rot: Turn = s.rot) => send(sim, { type: 'relocate', id: s.id, x, y, rot });

function kept(sim: Sim, x: number, y: number, mode: KeptMode, type: KeptType = 'watcher', more = {}) {
  return Object.assign(spawnKept(sim, type, x, y), { mode, until: 99, t: 0, ...more });
}

/** Everything about a piece but where it stands. */
const rest = (s: Structure) => ({ ...structuredClone(s), x: 0, y: 0, rot: 0 });

it('exactly what one person could carry can be moved, and it takes a line in the data', () => {
  expect(STRUCTURE_IDS.filter((k) => STRUCTURES[k].movable).sort()).toEqual([...MOVABLE].sort());
  for (const kind of STRUCTURE_IDS) {
    const sim = camp();
    const s = raise(sim, kind, X, Y);
    expect(canLift(sim, s), kind).toBe(MOVABLE.includes(kind) ? null : 'fixed');
    const before = hashState(sim.state);
    const copy = new Sim(cloneState(sim.state));
    run(copy, 1 / 30);
    move(sim, s, X, Y - 2);
    if (MOVABLE.includes(kind)) expect(s, kind).toMatchObject({ x: X, y: Y - 2 });
    // Asked for by hand all the same, it does nothing at all.
    else expect([hashState(sim.state), before === hashState(sim.state)], kind).toEqual([hashState(copy.state), false]);
  }
});

it('nothing of a ruin can be moved before it is whole, and a ruin is no base to move anything within', () => {
  for (const kind of MOVABLE) {
    const sim = camp();
    const s: Structure = raise(sim, kind, X, Y);
    Object.assign(s, { ruin: 1, hp: 10 });
    sim.base.refresh();
    expect([canLift(sim, s), canMove(sim, s, X, Y - 2, 0)], kind).toEqual(['ruin', 'ruin']);
    move(sim, s, X, Y - 2);
    expect(s, kind).toMatchObject({ x: X, y: Y, ruin: 1 });
    // The player's own, beside nothing but what somebody else has left.
    delete s.ruin;
    expect(canLift(sim, s), kind).toBeNull();
    for (const o of sim.state.structures) if (o !== s) o.ruin = 1;
    sim.base.refresh();
    expect(canLift(sim, s), kind).toBe('noBase');
  }
});

describe('a piece that is moved', () => {
  it('stays the very same: damage, what is in it, what is still to come, and no material changes hands', () => {
    const more: Partial<Record<StructureKind, Partial<Structure>>> = {
      storage: { hp: 41, box: Array.from({ length: 16 }, (_, i) => ({ item: i % 2 ? 'wood' : 'torch', n: i % 2 ? 30 : 1, ...(i % 2 ? {} : { wear: 12 + i }) })) as Structure['box'] },
      snare: { hp: 12, caught: true },
      collector: { hp: 33, water: 3.4 },
      dryingRack: { hp: 20, hung: [-5, 900, 3000] },
      workbench: { hp: 7 },
      standingTorch: { hp: 9, burns: 5000 },
    };
    for (const kind of MOVABLE) {
      const sim = camp();
      sim.state.player.pack = [{ item: 'wood', n: 7 }];
      const s = raise(sim, kind, X, Y);
      Object.assign(s, more[kind]);
      sim.base.refresh();
      // Beside one that was left alone, tick for tick.
      const alone = new Sim(cloneState(sim.state));
      const [pack, drops, n] = [structuredClone(sim.state.player.pack), sim.state.drops.length, sim.state.structures.length];
      move(sim, s, X + 1, Y - 1, 3);
      run(alone, 1 / 30);
      expect(sim.events.map((e) => e.type), kind).toContain('relocated');
      expect(s, kind).toMatchObject({ x: X + 1, y: Y - 1, rot: 3, solid: STRUCTURES[kind].blocks !== 'none' });
      expect(rest(s), kind).toEqual(rest(pieceById(alone, s.id)!));
      expect([sim.state.player.pack, sim.state.drops.length, sim.state.structures.length], kind).toEqual([pack, drops, n]);
      run(sim, 60);
      run(alone, 60);
      expect(rest(s), `${kind}, a minute later`).toEqual(rest(pieceById(alone, s.id)!));
      expect(wrongWith(sim), kind).toBeNull();
    }
  });

  it('that is only marked out or half built keeps the materials that are in it', () => {
    const sim = camp();
    const s = fill(sim, mark(sim, 'storage', X, Y), 3);
    move(sim, s, X, Y - 1);
    expect(s).toMatchObject({ x: X, y: Y - 1, done: false, solid: false, put: { wood: 3 } });
    // Also what stands in nobody's way is known in its new place, and no longer in the old one.
    expect([canPlace(sim, 'wall', X, Y, 0), canPlace(sim, 'wall', X, Y - 1, 0)]).toEqual([null, 'taken']);
  });

  it('leaves the ground free and takes the new one, for feet, for paths and for the next piece', () => {
    const sim = camp();
    const s = raise(sim, 'storage', X, Y);
    const [from, to] = [{ x: X + 0.5, y: Y + 0.5 }, { x: X + 0.5, y: Y - 1.5 }];
    const free = (at: typeof from) => [canStand(sim, sim.area, at.x, at.y, 0.3, undefined as never, 'player'), sim.paths.open(sim.area, Math.floor(at.x), Math.floor(at.y))];
    const was = [free(from), free(to)];
    expect(was[0]).toEqual([false, false]);
    move(sim, s, X, Y - 2);
    expect([free(from), free(to)]).toEqual([was[1], was[0]]);
    expect([canPlace(sim, 'wall', X, Y, 0), canPlace(sim, 'wall', X, Y - 2, 0)]).toEqual([null, 'taken']);
  });

  it('can be turned where it stands, and put down again only somewhere else', () => {
    const sim = camp();
    const s = raise(sim, 'workbench', X, Y);
    expect(canMove(sim, s, X, Y, 0)).toBe('same');
    expect(canMove(sim, s, X, Y, 1)).toBeNull();
    move(sim, s, X, Y, 1);
    expect(s).toMatchObject({ x: X, y: Y, rot: 1, solid: true });
  });

  it('takes its light along, and what can be made beside it', () => {
    const sim = camp();
    sim.state.tick = NIGHT;
    const torch = raise(sim, 'standingTorch', X, Y);
    const bench = raise(sim, 'workbench', X, Y - 1);
    // Away from the fire, whose own light reaches that far.
    pieceById(sim, sim.state.structures[0]!.id)!.burns = 0;
    sim.base.refresh();
    const far = { x: X - 7.5, y: Y + 0.5 };
    expect([stationNear(sim, 'workbench'), isLit(sim, X + 0.5, Y + 0.5)]).toEqual([true, true]);
    standAt(sim, far.x, far.y, Math.PI);
    expect(stationNear(sim, 'workbench')).toBe(false);
    const lamp = () => sim.lamps.map((l) => [l.x, l.y]);
    expect(lamp()).toEqual([[X + 0.5, Y + 0.5]]);
    expect(canMove(sim, bench, X - 9, Y, 0)).toBeNull();
    move(sim, bench, X - 9, Y);
    move(sim, torch, X - 9, Y - 1);
    expect([stationNear(sim, 'workbench'), lamp()]).toEqual([true, [[X - 8.5, Y - 0.5]]]);
  });

  it('pushes nobody, shuts nobody in, and what lies in its new place comes out beside it', () => {
    const sim = camp();
    const s = raise(sim, 'storage', X, Y);
    // On the edge of the tile that the box comes to.
    standAt(sim, X - 0.2, Y - 0.5);
    sim.state.drops.push({ id: sim.id(), area: sim.area.id, x: X + 0.5, y: Y - 0.5, item: 'stone', n: 2, delay: 0, shed: true });
    const { x, y } = sim.state.player;
    move(sim, s, X, Y - 1);
    expect(s).toMatchObject({ x: X, y: Y - 1, solid: false });
    expect(sim.state.player).toMatchObject({ x, y });
    run(sim, 1, { move: { x: -1, y: 0 } });
    expect([s.solid, sim.state.player.x < X - 1]).toEqual([true, true]);
    const stone = sim.state.drops.find((d) => d.item === 'stone');
    if (stone) expect(Math.floor(stone.x) === X && Math.floor(stone.y) === Y - 1).toBe(false);
    else expect(sim.state.player.pack).toContainEqual({ item: 'stone', n: 2 });
  });

  it('is not put on a tin that rattles or on a lost bag, which would lie shut in under it', () => {
    const sim = camp();
    const s = raise(sim, 'storage', X, Y);
    sim.state.decoys.push({ id: 90, area: sim.area.id, x: X + 0.5, y: Y - 0.5, from: { x: X, y: Y }, air: 0, left: 20, blows: 2, told: false });
    sim.state.packs.push({ id: 91, area: sim.area.id, x: X + 0.5, y: Y - 1.5, pack: [{ item: 'wood', n: 1 }] } as never);
    expect([canMove(sim, s, X, Y - 1, 0), canMove(sim, s, X, Y - 2, 0)]).toEqual(['taken', 'taken']);
    move(sim, s, X, Y - 1);
    expect(s).toMatchObject({ x: X, y: Y });
  });

  it('that somebody has been in still tells of the theft, and its lid lies beside it', () => {
    const sim = camp();
    const s = raise(sim, 'storage', X, Y);
    s.box = [{ item: 'cookedMeat', n: 20 }];
    const loot = rob(sim, s);
    const lids = () => sim.state.traces.filter((t) => t.kind === 'lid').map((t) => Math.hypot(t.x - middleOf(s).x, t.y - middleOf(s).y));
    expect(lids()).toHaveLength(1);
    move(sim, s, X, Y - 3);
    expect(s.taken).toEqual(loot);
    expect(lids()).toHaveLength(1);
    expect(lids()[0]).toBeLessThan(1.1);
  });

  it('ends what the hands were doing at it, and a thumb that is still down does nothing there by itself', () => {
    const sim = camp();
    const s = raise(sim, 'collector', X, Y);
    s.water = 4;
    run(sim, 1 / 30);
    run(sim, 5 / 30, { action: true });
    expect(sim.state.player).toMatchObject({ act: { kind: 'work', piece: s.id }, aim: { on: 'piece', id: s.id } });
    run(sim, 1 / 30, { action: true, commands: [{ type: 'relocate', id: s.id, x: X, y: Y - 1, rot: 0 }] });
    run(sim, 1, { action: true });
    expect([sim.state.player.pack.length, Math.floor(s.water)]).toEqual([0, 4]);
    // A press of its own, and the button is on it where it stands now.
    run(sim, 1 / 30);
    standAt(sim, X - 0.5, Y - 0.5);
    expect(pickTarget(sim)).toMatchObject({ verb: 'take', piece: { id: s.id }, x: X + 0.5, y: Y - 0.5 });
  });
});

describe('where it may go', () => {
  it('goes by the same rules as a new piece', () => {
    const sim = camp();
    const s = raise(sim, 'storage', X, Y);
    raise(sim, 'wall', X, Y - 1);
    let [yes, no] = [0, 0];
    for (let y = Y - 6; y <= Y + 6; y++) {
      for (let x = X - 6; x <= X + 6; x++) {
        if (x === X && y === Y) continue;
        const why = canPlace(sim, 'storage', x, y, 0);
        expect(canMove(sim, s, x, y, 0), `${x}, ${y}`).toBe(why);
        const copy = new Sim(cloneState(sim.state));
        const own = pieceById(copy, s.id)!;
        move(copy, own, x, y);
        expect([own.x, own.y], `${x}, ${y}: ${why}`).toEqual(why ? [X, Y] : [x, y]);
        if (why) no++;
        else yes++;
      }
    }
    expect([yes > 10, no > 30]).toEqual([true, true]);
  });

  it('turns away nonsense', () => {
    const sim = camp();
    const s = raise(sim, 'storage', X, Y);
    const all = [
      { id: 999, x: X, y: Y - 1, rot: 0 }, { id: s.id, x: X + 0.5, y: Y - 1, rot: 0 }, { id: s.id, x: NaN, y: Y - 1, rot: 0 }, { id: s.id, x: X, y: Y - 1, rot: 4 }, { id: s.id }, { x: X, y: Y - 1, rot: 0 }, {},
    ];
    for (const c of all) send(sim, { type: 'relocate', ...c } as never);
    expect(s).toMatchObject({ x: X, y: Y, rot: 0 });
  });

  it('is only near what holds the base in its place, so nothing can be carried across the island', () => {
    const sim = bare(newGame({ seed: 1, area: 'island', peaceful: true }));
    sim.state.kept = [];
    const { x, y } = sim.state.player;
    const at = { x: Math.floor(x), y: Math.floor(y) };
    // Level or not, as far as there is any room.
    const boxes: Structure[] = [];
    for (let r = 5; r < 9 && boxes.length < 2; r++) for (let i = -r; i <= r && boxes.length < 2; i++) {
      standAt(sim, at.x + i + 0.5, at.y - r + 0.5);
      if (!canPlace(sim, 'storage', at.x + i + 1, at.y - r, 0)) boxes.push(raise(sim, 'storage', at.x + i + 1, at.y - r));
    }
    const [one, two] = boxes as [Structure, Structure];
    expect(two).toBeDefined();
    // Two boxes hold nothing: each could go a little past the other.
    standAt(sim, one.x - 0.5, one.y + 0.5);
    expect([canLift(sim, one), canLift(sim, two)]).toEqual(['noBase', 'noBase']);
    const wall = [[0, 1], [1, 1], [-1, 1], [1, 0], [2, 0], [0, -1], [1, -1]].map(([i, j]) => [one.x + i!, one.y + j!] as const).find(([i, j]) => !canPlace(sim, 'wall', i, j, 0))!;
    const post = mark(sim, 'wall', ...wall);
    // Nor do lines on the ground, which are free.
    expect(canLift(sim, one)).toBe('noBase');
    fill(sim, post);
    expect(canLift(sim, one)).toBeNull();
    // However often it is moved, and as far as the player likes to walk.
    let [n, farthest] = [0, 0];
    const spots = [];
    for (let j = 2; j < sim.area.h - 2; j += 2) for (let i = 2; i < sim.area.w - 2; i += 2) if (sim.paths.open(sim.area, i, j)) spots.push([i, j] as const);
    spots.sort((p, q) => Math.hypot(p[0] - post.x, p[1] - post.y) - Math.hypot(q[0] - post.x, q[1] - post.y));
    for (const [i, j] of spots.slice(0, 900)) {
      standAt(sim, i + 0.5, j + 0.5);
      if (canPlace(sim, 'storage', i + 1, j, 0)) continue;
      const why = canMove(sim, one, i + 1, j, 0);
      const d = Math.hypot(i + 1 - post.x, j - post.y);
      expect(why, `${d.toFixed(1)} m`).toBe(d <= HOME.reach ? null : 'noBase');
      if (!why) move(sim, one, i + 1, j);
      farthest = Math.max(farthest, Math.hypot(one.x - post.x, one.y - post.y));
      n++;
    }
    expect(n).toBeGreaterThan(50);
    expect(farthest).toBeGreaterThan(HOME.reach / 2);
    expect(farthest).toBeLessThanOrEqual(HOME.reach);
  });

  it('is nowhere for one that is on another map', () => {
    const sim = camp();
    const s = raise(sim, 'storage', X, Y);
    s.area = 'island';
    sim.base.refresh();
    move(sim, s, X, Y - 1);
    expect(s).toMatchObject({ x: X, y: Y });
  });
});

describe('with the Kept about', () => {
  const says = (sim: Sim, s: Structure): (MoveProblem | null)[] => [canLift(sim, s), canMove(sim, s, X, Y - 1, 0)];

  it('stays where it is while one fights near the player, near the piece or near its new place', () => {
    for (const [x, y, mode, prey] of [[X + 5, Y, 'charge', 0], [X + 7, Y, 'wreck', 1], [X + 1.4, Y, 'strike', 1], [X + 7, Y, 'circle', 0]] as const) {
      const sim = camp();
      const s = raise(sim, 'storage', X, Y);
      const k = kept(sim, x, y + 0.5, mode, 'breaker', { prey: prey && s.id });
      expect(says(sim, s), mode).toEqual(['danger', 'danger']);
      move(sim, s, X, Y - 1);
      expect(s).toMatchObject({ x: X, y: Y });
      k.mode = 'down';
      expect(says(sim, s), `${mode}, down`).toEqual([null, null]);
    }
    // The player and the piece are far from it, and the new place is not.
    const sim = camp();
    const s = raise(sim, 'storage', X, Y);
    standAt(sim, X - 0.5, Y - 5.5);
    kept(sim, X - 1, Y - 15, 'wreck', 'breaker', { prey: 1 });
    expect(canLift(sim, s)).toBeNull();
    expect(canPlace(sim, 'storage', X, Y - 8, 0)).toBeNull();
    expect(canMove(sim, s, X, Y - 8, 0)).toBe('danger');
  });

  it('and while one is near and seen, but it gives away nobody who is hidden', () => {
    const sim = camp();
    const s = raise(sim, 'storage', X, Y);
    const k = kept(sim, X + PLACING.near - 1, Y + 0.5, 'watch');
    expect(says(sim, s)).toEqual(['danger', 'danger']);
    // The same one at night, away from any light.
    sim.state.tick = NIGHT;
    sim.state.structures[0]!.burns = 0;
    sim.base.refresh();
    for (const mode of ['watch', 'probe'] as const) {
      Object.assign(k, { mode, prey: mode === 'probe' ? s.id : 0 });
      expect(says(sim, s), mode).toEqual([null, null]);
    }
  });

  it('stays where it is in a raid, wherever they are, until those who came have had enough', () => {
    const sim = camp();
    const s = raise(sim, 'storage', X, Y);
    const k = kept(sim, X - 1, Y - 24, 'watch');
    bind(sim, [k], true);
    expect(says(sim, s)).toEqual(['raid', 'raid']);
    move(sim, s, X, Y - 1);
    expect(s).toMatchObject({ x: X, y: Y });
    sim.state.groups[k.group]!.broken = true;
    expect(says(sim, s)).toEqual([null, null]);
  });

  it('is still what a Breaker is after, which goes to where it stands now and breaks it there', () => {
    const sim = camp();
    const s = raise(sim, 'storage', X, Y);
    s.box = [{ item: 'stone', n: 9 }];
    const k = kept(sim, X + 0.5, Y - 9, 'wreck', 'breaker', { prey: s.id });
    // A moment on its way, so that it has a route to the old place.
    until(sim, 5, () => k.route.length > 0);
    standAt(sim, X - 7.5, Y + 2.5, Math.PI);
    expect(canMove(sim, s, X - 10, Y + 2, 0)).toBeNull();
    move(sim, s, X - 10, Y + 2);
    expect(s).toMatchObject({ x: X - 10, y: Y + 2 });
    // Not first to the old place and only then on.
    const goal = k.route.at(-1);
    if (goal) expect(Math.hypot(goal.x - s.x - 0.5, goal.y - s.y - 0.5)).toBeLessThan(3);
    // Nobody is in its way, and no other piece is as near.
    standAt(sim, X - 1, Y + 9);
    expect(k.prey).toBe(s.id);
    const seconds = until(sim, 40, () => {
      const hit = sim.events.find((e) => e.type === 'pieceHit');
      if (hit) expect(Math.hypot(k.x - s.x - 0.5, k.y - s.y - 0.5)).toBeLessThan(2.5);
      return hit !== undefined;
    }, () => {
      sim.state.player.hp = 100;
      return {};
    });
    expect(seconds).toBeLessThan(40);
    expect(damageState(s)).toBeGreaterThan(0);
  });
});

it('nothing in the state knows of a move before it is done, so whatever ends it leaves the piece whole', () => {
  // The whole of it is one command: a save from the tick before has the piece in its old place, one from the tick after in the new one.
  const sim = camp();
  const s = raise(sim, 'storage', X, Y);
  s.box = [{ item: 'wood', n: 30 }];
  const before = cloneState(sim.state);
  move(sim, s, X, Y - 1);
  const after = new Sim(cloneState(sim.state));
  const old = new Sim(before);
  for (const [game, y] of [[old, Y], [after, Y - 1]] as const) {
    expect(game.state.structures.filter((o) => o.kind === 'storage')).toMatchObject([{ x: X, y, box: [{ item: 'wood', n: 30 }] }]);
    expect(Object.keys(game.state.structures[1]!).sort()).toEqual(Object.keys(s).sort());
  }
  // Nor does one who has been brought down move anything.
  after.state.player.defeated = true;
  after.state.player.captured = true;
  move(after, pieceById(after, s.id)!, X, Y);
  expect(pieceById(after, s.id)).toMatchObject({ x: X, y: Y - 1 });
});
