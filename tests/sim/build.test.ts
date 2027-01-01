import { describe, expect, it } from 'vitest';
import { wrongWith } from '../../src/bot/check.ts';
import { ITEMS, type ItemId } from '../../src/data/items.ts';
import { BUILD, COLLECTOR, FIRE, RACK, SNARE, SPIKES, STRUCTURE_IDS, STRUCTURES, type StructureKind } from '../../src/data/structures.ts';
import { KEPT } from '../../src/data/enemies.ts';
import { TIME } from '../../src/data/light.ts';
import { NODES } from '../../src/data/nodes.ts';
import { PLAYER } from '../../src/data/tuning.ts';
import { canStand } from '../../src/sim/move.ts';
import { newGame } from '../../src/sim/newGame.ts';
import { add, count } from '../../src/sim/pack.ts';
import { lineClear } from '../../src/sim/path.ts';
import { cloneState, hashState } from '../../src/sim/save.ts';
import { Sim } from '../../src/sim/sim.ts';
import { hurtAnimal, spawnAnimal } from '../../src/sim/systems/animals.ts';
import { dismantle, materials, repairNeeds, salvage } from '../../src/sim/systems/build.ts';
import { pickTarget } from '../../src/sim/systems/context.ts';
import { recipeState } from '../../src/sim/systems/crafting.ts';
import { hurtKept, spawnKept } from '../../src/sim/systems/kept.ts';
import { canHit } from '../../src/sim/systems/keptMove.ts';
import { isLit } from '../../src/sim/systems/light.ts';
import { surroundings, warmthTarget } from '../../src/sim/systems/needs.ts';
import {
  breakable, buildStage, burning, canPlace, damageState, gapTo, hurtStructure, middleOf, pieceById, shelterNear, waterIn, type PlaceProblem,
} from '../../src/sim/systems/structures.ts';
import { dayTime, skipTime, untilDawn } from '../../src/sim/systems/time.ts';
import type { Command, Structure, Turn } from '../../src/sim/types.ts';
import { G, heightAt } from '../../src/sim/world/area.ts';
import { bare, FIELD, fill, mark, raise, standAt } from '../helpers/build.ts';
import { run, scriptedInputs, until } from '../helpers/inputs.ts';

const { x: X, y: Y } = FIELD;
/** Nothing grows, and the player stands on level ground, one tile west of X, Y, and looks at it. */
function field(seed = 1): Sim {
  const sim = bare(newGame({ seed, peaceful: true }));
  standAt(sim, X - 0.5, Y + 0.5);
  return sim;
}
const send = (sim: Sim, ...commands: Command[]) => run(sim, 1 / 30, { commands });
const carry = (sim: Sim, of: Partial<Record<ItemId, number>>) => {
  for (const [item, n] of Object.entries(of) as [ItemId, number][]) add(sim.state.player.pack, 20, item, n);
};
const have = (sim: Sim, item: ItemId) => count(sim.state.player.pack, item);
const lying = (sim: Sim, item: ItemId) => sim.state.drops.filter((d) => d.item === item).reduce((n, d) => n + d.n, 0);
const press = (sim: Sim, seconds = 0.5) => {
  run(sim, 1 / 30);
  run(sim, seconds, { action: true });
  run(sim, 1 / 30);
};
/** One press that does one thing. */
const tap = (sim: Sim) => {
  run(sim, 1 / 30, { action: true });
  run(sim, 0.5);
};
const sum = (of: Partial<Record<ItemId, number>>) => Object.values(of).reduce((a, b) => a + b, 0);

/** GAME_DESIGN section 8, word for word. Not read from the data, which is what is tested. */
const DESIGN: [StructureKind, string, number, Partial<Record<ItemId, number>>, number][] = [
  ['campfire', 'Campfire', 1, { wood: 4, stone: 3 }, 40],
  ['shelter', 'Shelter', 2, { wood: 10, leaves: 6, rope: 2 }, 120],
  ['wall', 'Wall', 1, { wood: 4 }, 160],
  ['stoneWall', 'Stone wall', 1, { wood: 3, stone: 6 }, 380],
  ['gate', 'Gate', 1, { wood: 5, rope: 1 }, 180],
  ['storage', 'Storage box', 1, { wood: 8 }, 100],
  ['spikeTrap', 'Spike trap', 1, { wood: 4, rope: 2 }, 60],
  ['snare', 'Snare', 1, { wood: 2, rope: 1 }, 30],
  ['collector', 'Water collector', 1, { wood: 5, leaves: 3 }, 60],
  ['dryingRack', 'Drying rack', 1, { wood: 5, rope: 1 }, 60],
  ['workbench', 'Workbench', 1, { wood: 8, stone: 4 }, 120],
  ['standingTorch', 'Standing torch', 1, { wood: 2, resin: 1 }, 40],
];

it('has exactly the twelve blueprints of the design', () => {
  expect(STRUCTURE_IDS).toEqual(DESIGN.map(([kind]) => kind));
  for (const [kind, name, size, cost, hp] of DESIGN) expect(STRUCTURES[kind], kind).toMatchObject({ name, size: [size, size], cost, hp });
  expect([FIRE.burns, FIRE.holds, SPIKES.damage, SPIKES.uses, SNARE.chance, SNARE.every, COLLECTOR.every, COLLECTOR.inRain, COLLECTOR.holds, RACK.holds, RACK.seconds, BUILD.back]).toEqual([
    90, 5, 30, 5, 0.4, 240, 60, 8, 5, 3, 120, 0.5,
  ]);
});

describe('placing', () => {
  it('says yes, or why not', () => {
    const sim = field();
    const a = sim.area;
    const tile = (is: (i: number) => boolean) => {
      for (let i = 0; i < a.w * a.h; i++) if (is(i)) return { x: i % a.w, y: Math.floor(i / a.w) };
      throw new Error('none');
    };
    const next = (x: number, y: number) => standAt(sim, x - 0.5, y + 0.5);
    const says = (why: PlaceProblem | null, kind: StructureKind, x: number, y: number) => {
      for (const rot of [0, 1, 2, 3] as const) {
        const before = hashState(sim.state);
        expect(canPlace(sim, kind, x, y, rot), `${kind} ${x} ${y} ${rot}`).toBe(why);
        expect(hashState(sim.state)).toBe(before);
        // The command answers the same.
        const copy = new Sim(cloneState(sim.state));
        send(copy, { type: 'place', kind, x, y, rot });
        expect(copy.state.structures.filter((s) => s.x === x && s.y === y && s.rot === rot && !sim.state.structures.some((o) => o.id === s.id))).toHaveLength(why ? 0 : 1);
      }
    };
    says(null, 'wall', X, Y);
    says(null, 'shelter', X, Y);
    says('player', 'wall', X - 1, Y);
    says('player', 'shelter', X - 2, Y - 1);
    says('far', 'wall', X + 5, Y);
    says(null, 'wall', X + 3, Y);
    mark(sim, 'wall', X + 1, Y + 1);
    says('taken', 'campfire', X + 1, Y + 1);
    says('taken', 'shelter', X, Y);
    says(null, 'shelter', X, Y - 1);
    const step = tile((i) => a.ground[i]! > 1 && a.ground[i + 1]! > 1 && a.height[i + 1] === a.height[i]! + 1 && a.height[i + a.w] === a.height[i] && a.height[i - 1] === a.height[i]);
    next(step.x, step.y);
    says('uneven', 'shelter', step.x, step.y);
    says(null, 'wall', step.x, step.y);
    for (const g of [G.shallow, G.deep]) {
      const wet = tile((i) => i % a.w > 3 && i > a.w * 3 && a.ground[i] === g && a.ground[i - 1] === g);
      next(wet.x, wet.y);
      says('water', 'wall', wet.x, wet.y);
    }
    standAt(sim, 1.5, 1.5);
    says('offMap', 'wall', 0, 1);
    says('offMap', 'wall', 0, 0);
    // What grows there has to go first.
    const wild = newGame({ seed: 1, peaceful: true });
    for (const kind of ['pine', 'fern', 'boulder'] as const) {
      const n = wild.area.nodes.find((o) => o.kind === kind)!;
      Object.assign(wild.state.player, { x: n.x - 1, y: n.y });
      expect(canPlace(wild, 'wall', Math.floor(n.x), Math.floor(n.y), 0)).toBe('overgrown');
      wild.nodeChange('test', n.tile).back = 1e9;
      expect(canPlace(wild, 'wall', Math.floor(n.x), Math.floor(n.y), 0)).toBeNull();
    }
  });

  it('ignores commands that make no sense', () => {
    const sim = field();
    const nonsense = [
      { type: 'place', kind: 'castle', x: X, y: Y, rot: 0 }, { type: 'place', kind: 'toString', x: X, y: Y, rot: 0 }, { type: 'place', kind: 'wall', x: X + 0.5, y: Y, rot: 0 },
      { type: 'place', kind: 'wall', x: NaN, y: Y, rot: 0 }, { type: 'place', kind: 'wall', x: X, y: Y, rot: 4 }, { type: 'place', kind: 'wall' }, { type: 'dismantle', id: 77 },
      { type: 'dismantle' }, { type: 'stash', id: 77, from: 0 }, { type: 'fetch' },
    ] as unknown as Command[];
    send(sim, ...nonsense);
    expect(sim.state.structures).toEqual([]);
    const box = raise(sim, 'storage', X, Y);
    carry(sim, { wood: 5 });
    send(sim, ...([-1, 0.5, 9, NaN, '0', undefined].map((from) => ({ type: 'stash', id: box.id, from })) as unknown as Command[]));
    send(sim, ...([-1, 0, NaN, 0.5].map((n) => ({ type: 'stash', id: box.id, from: 0, n })) as Command[]));
    expect([have(sim, 'wood'), box.box]).toEqual([5, []]);
  });
});

describe('building', () => {
  it.each(STRUCTURE_IDS)('%s goes up one material at a time under a held button, in three stages', (kind) => {
    const sim = field();
    const { cost, blocks } = STRUCTURES[kind];
    // One of everything too many, to see that no more is taken.
    carry(sim, Object.fromEntries(Object.entries(cost).map(([item, n]) => [item, n + 1])));
    send(sim, { type: 'place', kind, x: X, y: Y, rot: 1 });
    const s = sim.state.structures[0]!;
    expect([buildStage(s), s.done, s.solid]).toEqual([0, false, false]);
    expect(pickTarget(sim)).toMatchObject({ verb: 'build', piece: s });
    const seen: number[] = [0];
    let had = sum(cost) + Object.keys(cost).length;
    until(sim, 20, () => {
      const now = sim.state.player.pack.reduce((n, o) => n + o.n, 0);
      expect(had - now).toBeLessThanOrEqual(1);
      had = now;
      if (seen.at(-1) !== buildStage(s)) seen.push(buildStage(s));
      return s.done;
    }, () => ({ action: true }));
    expect(seen).toEqual([0, 1, 2, 3]);
    expect([s.hp, s.put]).toEqual([STRUCTURES[kind].hp, cost]);
    // A thumb that stays down does not go on to feed a fire or open a box.
    run(sim, 3, { action: true });
    for (const item of Object.keys(cost) as ItemId[]) expect(have(sim, item), item).toBe(1);
    expect(s.solid).toBe(blocks !== 'none');
  });

  it('can be walked over until it is finished, and not after', () => {
    for (const kind of STRUCTURE_IDS) {
      for (const [n, through] of [[0, true], [materials(kind).length - 1, true], [Infinity, STRUCTURES[kind].blocks !== 'all']] as const) {
        const sim = field();
        fill(sim, mark(sim, kind, X, Y), n);
        run(sim, 1.5, { move: { x: 0.8, y: 0 } });
        expect(sim.state.player.x > X + 2, `${kind} with ${n}`).toBe(through);
        if (!through) expect(sim.state.player.x).toBeLessThan(X - PLAYER.radius + 0.001);
      }
    }
  });

  it('takes what there is first, then says what is missing', () => {
    const sim = field();
    carry(sim, { stone: 1 });
    const s = mark(sim, 'campfire', X, Y);
    expect(pickTarget(sim)).toMatchObject({ verb: 'build', item: 'stone' });
    press(sim);
    expect(s.put).toEqual({ stone: 1 });
    expect(pickTarget(sim)).toMatchObject({ verb: 'build', item: 'wood', obstacle: 'noMaterial' });
    run(sim, 1 / 30, { action: true });
    expect(sim.events).toContainEqual({ type: 'refused', why: 'noMaterial', item: 'wood' });
    expect(s.put).toEqual({ stone: 1 });
  });

  it('keeps its place in the order of the button: after loose items, before harvesting', () => {
    const sim = newGame({ seed: 1, peaceful: true });
    const p = sim.state.player;
    const pine = sim.area.nodes.find((n) => n.kind === 'pine' && [1, 2].every((d) => sim.paths.open(sim.area, Math.floor(n.x) - d, Math.floor(n.y)) && !sim.nodeOn(sim.area, n.tile - d) && sim.area.height[n.tile - d] === sim.area.height[n.tile]))!;
    standAt(sim, Math.floor(pine.x) - 0.5, Math.floor(pine.y) + 0.5);
    expect(pickTarget(sim)?.verb).toBe('chop');
    carry(sim, { wood: 9 });
    mark(sim, 'wall', Math.floor(pine.x) - 2, Math.floor(pine.y));
    expect(pickTarget(sim)?.verb).toBe('build');
    sim.state.drops.push({ id: 90, area: 'test', x: p.x, y: p.y + 1, item: 'wood', n: 1, delay: 0 });
    expect(pickTarget(sim)?.verb).toBe('pickup');
  });

  it('finishes what the player faces before it puts wood into a new fire', () => {
    const sim = field();
    const fire = raise(sim, 'campfire', X - 1, Y + 1);
    const wall = mark(sim, 'wall', X, Y);
    carry(sim, { wood: 20 });
    // The fire has less than a whole piece of wood left, so it could do with more.
    run(sim, 1);
    expect(pickTarget(sim)).toMatchObject({ verb: 'build', piece: wall });
    press(sim, 1.6);
    expect([wall.done, have(sim, 'wood')]).toEqual([true, 16]);
    // Turned to the fire, it gets the wood. So does one next to a tree, or nobody could keep it going there.
    sim.state.player.facing = Math.PI / 2;
    run(sim, 1 / 30);
    expect(pickTarget(sim)).toMatchObject({ verb: 'feed', piece: fire });
    mark(sim, 'wall', X, Y - 1);
    expect(pickTarget(sim)).toMatchObject({ verb: 'feed', piece: fire });
  });

  it('does not throw wood into the fire under a thumb that was told that wood is missing', () => {
    for (const kind of ['wall', 'campfire'] as const) {
      const sim = field();
      const s = kind === 'wall' ? mark(sim, 'wall', X, Y) : raise(sim, 'campfire', X, Y);
      const fire = kind === 'wall' ? raise(sim, 'campfire', X - 1, Y + 1) : s;
      fire.burns = sim.state.tick;
      sim.base.refresh();
      run(sim, 0.5, { action: true });
      dismantle(sim, kind === 'wall' ? s.id : -1);
      carry(sim, { wood: 3 });
      run(sim, 2, { action: true });
      expect([have(sim, 'wood'), burning(sim, fire)], kind).toEqual([3, false]);
      // A new press does.
      run(sim, 1 / 30);
      tap(sim);
      expect([have(sim, 'wood'), burning(sim, fire)], kind).toEqual([2, true]);
    }
  });

  it('does not reach through a wall', () => {
    const sim = field();
    raise(sim, 'wall', X, Y);
    sim.state.drops.push({ id: 90, area: 'test', x: X + 1.2, y: Y + 0.5, item: 'wood', n: 1, delay: 0 });
    expect(pickTarget(sim)).toBeNull();
    dismantle(sim, sim.state.structures[0]!.id);
    expect(pickTarget(sim)?.verb).toBe('pickup');
  });
});

describe('someone in the way', () => {
  it('neither pushes nor shuts in a player who stands in it, and closes when they have left', () => {
    for (const kind of STRUCTURE_IDS.filter((k) => STRUCTURES[k].blocks === 'all')) {
      for (const [dx, dy] of [[0.5, 0.5], [-0.29, 0.5], [0.02, 0.02], [-0.2, -0.2]] as const) {
        const sim = field();
        const p = sim.state.player;
        standAt(sim, X + dx, Y + dy);
        const s = fill(sim, mark(sim, kind, X, Y));
        run(sim, 0.5);
        expect([p.x, p.y, s.done, s.solid]).toEqual([X + dx, Y + dy, true, false]);
        run(sim, 1.5, { move: { x: -0.8, y: 0 } });
        expect(p.x).toBeLessThan(X - 2);
        expect(s.solid).toBe(true);
        run(sim, 3, { move: { x: 0.8, y: 0 } });
        expect(p.x).toBeLessThan(X - PLAYER.radius + 0.001);
      }
    }
  });

  it('waits for a Kept as well, also with a gate', () => {
    for (const kind of ['wall', 'gate'] as const) {
      const sim = field();
      const k = spawnKept(sim, 'breaker', X + 1.3, Y + 0.5);
      Object.assign(k, { mode: 'recover', until: 99, t: 0 });
      const s = raise(sim, kind, X, Y);
      run(sim, 0.5);
      expect([k.x, s.solid]).toEqual([X + 1.3, false]);
      k.x = X + 1 + KEPT.breaker.radius + 0.05;
      run(sim, 1 / 30);
      expect(s.solid).toBe(true);
    }
  });

  // Seen by the automated player as "a deer is inside a wall".
  it('waits for somebody who has been beaten too, animal or Kept, and closes when they are gone', () => {
    for (const kind of ['wall', 'gate'] as const) for (const who of ['deer', 'watcher'] as const) {
      const sim = field();
      const at = { x: X + 0.5, y: Y + 0.5 };
      if (who === 'deer') hurtAnimal(sim, spawnAnimal(sim, 'deer', at.x, at.y), 999, 0, 0);
      else hurtKept(sim, spawnKept(sim, 'watcher', at.x, at.y), 999, 0, 0);
      const bodies = () => [...sim.state.animals, ...sim.state.kept].filter((o) => o.mode === 'down');
      expect(bodies()).toHaveLength(1);
      const s = raise(sim, kind, X, Y);
      let waited = 0;
      until(sim, 30, () => {
        if (bodies().length) waited++;
        expect([s.done, s.solid && bodies().length > 0], `${kind}, ${who}`).toEqual([true, false]);
        expect(wrongWith(sim)).toBeNull();
        return s.solid;
      });
      expect(waited).toBeGreaterThan(30);
      expect(s.solid).toBe(true);
      // What the deer gave does not lie under it.
      for (const d of sim.state.drops) expect(kind === 'gate' || gapTo(s, d) > 0).toBe(true);
    }
  });

  it('never leaves anyone inside anything, however wildly it is built', () => {
    let built = 0;
    for (let seed = 1; seed <= 6; seed++) {
      const sim = field(seed);
      const p = sim.state.player;
      const next = scriptedInputs(seed);
      for (let i = 0; i < 3; i++) spawnKept(sim, i ? 'watcher' : 'breaker', X + 3 + i, Y + 2);
      for (let i = 0; i < 1500; i++) {
        p.hp = 100;
        if (i % 12 === 0) {
          const [x, y] = [Math.floor(p.x + sim.rng.range(-2, 2)), Math.floor(p.y + sim.rng.range(-2, 2))];
          const kind = sim.rng.pick(STRUCTURE_IDS);
          if (!canPlace(sim, kind, x, y, 0)) built += Number(raise(sim, kind, x, y).done);
        }
        if (sim.state.structures.length > 25) sim.state.structures.shift();
        sim.base.refresh();
        sim.step(next());
        for (const b of [p, ...sim.state.kept]) {
          const k = sim.state.kept.find((o) => o === b);
          // A body that is dragged off takes less room than somebody who stands, as in `siege.test.ts`.
          const r = !k ? PLAYER.radius : k.mode === 'down' ? 0.05 : KEPT[k.type].radius;
          expect(canStand(sim, sim.area, b.x, b.y, r, heightAt(sim.area, Math.floor(b.x), Math.floor(b.y)), b === p ? 'player' : 'kept')).toBe(true);
        }
      }
    }
    expect(built).toBeGreaterThan(200);
  });

  it('moves what lies there to where the player can get it', () => {
    const sim = field();
    sim.state.drops.push({ id: 90, area: 'test', x: X + 1, y: Y + 1, item: 'steelPick', n: 1, delay: 0 });
    raise(sim, 'shelter', X, Y);
    const [d] = sim.state.drops;
    expect(gapTo(sim.state.structures[0]!, d!)).toBeGreaterThan(0);
    run(sim, 1, { action: true });
    expect(have(sim, 'steelPick')).toBe(1);
  });
});

describe('the Kept and what is built', () => {
  it('finds the way round a wall that goes up across it, and gives up the old one', () => {
    const sim = field();
    const a = sim.area;
    const from = { x: X - 2.5, y: Y + 0.5 };
    const to = { x: X + 3.5, y: Y + 0.5 };
    expect(sim.paths.find(a, from, to)).toHaveLength(6);
    const k = spawnKept(sim, 'watcher', from.x, from.y);
    k.route = sim.paths.find(a, from, to)!;
    const other = spawnKept(sim, 'watcher', from.x, from.y - 1);
    other.route = [{ x: from.x, y: from.y - 2 }];
    for (let i = -2; i <= 2; i++) raise(sim, 'wall', X, Y + i);
    expect([k.route, k.plan, other.route.length]).toEqual([[], 0, 1]);
    const round = sim.paths.find(a, from, to)!;
    expect(round.length).toBeGreaterThan(6);
    for (const at of round) expect(sim.base.at(a, Math.floor(at.y) * a.w + Math.floor(at.x))).toBeNull();
  });

  it('knows at once that there is no way in, goes as near as it can, and finds a gap as soon as there is one', () => {
    const sim = field();
    const a = sim.area;
    const from = { x: X - 4.5, y: Y + 1.5 };
    const to = { x: X + 1.5, y: Y + 1.5 };
    const walls: Structure[] = [];
    for (let i = 0; i < 4; i++) for (const [x, y] of [[i, 0], [3, i], [3 - i, 3], [0, 3 - i]] as const) if (!sim.base.at(a, (Y + y) * a.w + X + x)) walls.push(raise(sim, 'wall', X + x, Y + y));
    expect(walls).toHaveLength(12);
    let looked = 0;
    const cost = () => (looked++, 0);
    expect(sim.paths.find(a, from, to, { cost })).toBeNull();
    expect(looked).toBe(0);
    expect(sim.paths.nearest(a).at(-1)).toEqual({ x: X - 0.5, y: Y + 1.5 });
    // An arm may still reach where no foot can.
    expect(sim.paths.find(a, from, to, { accept: (x, y) => (x === X - 1 && y === Y + 1 ? { x: 1, y: 2 } : null) })!.at(-1)).toEqual({ x: 1, y: 2 });
    hurtStructure(sim, walls.find((w) => w.x === X && w.y === Y + 1)!, 999);
    expect(sim.paths.find(a, from, to)).toHaveLength(6);
    raise(sim, 'gate', X, Y + 1);
    expect(sim.paths.find(a, from, to)).toBeNull();
    expect(sim.paths.find(a, from, to, { who: 'player' })).toHaveLength(6);
  });

  it('is never wrong about where there is no way, while walls go up and trees come down', () => {
    const sim = newGame({ seed: 1, peaceful: true });
    const a = sim.area;
    const { rng } = sim;
    const spot = () => ({ x: rng.int(8, 45) + 0.5, y: rng.int(8, 45) + 0.5 });
    const trees = a.nodes.filter((n) => NODES[n.kind].radius > 0);
    let none = 0;
    for (let i = 0; i < 1500; i++) {
      if (i % 10 === 0) {
        const at = spot();
        standAt(sim, at.x, at.y);
        if (!canPlace(sim, 'wall', Math.floor(at.x) + 1, Math.floor(at.y), 0)) raise(sim, 'wall', Math.floor(at.x) + 1, Math.floor(at.y));
        if (i % 30 === 0) sim.nodeChange('test', rng.pick(trees).tile).back = 1e9;
      }
      const [from, to] = [spot(), spot()];
      // The player's searches do not take the short cut. There are no gates here, so both must agree.
      const slow = sim.paths.find(a, from, to, { who: 'player' });
      expect(sim.paths.find(a, from, to)).toEqual(slow);
      none += Number(!slow);
    }
    expect(none).toBeGreaterThan(200);
    expect(none).toBeLessThan(1300);
  });

  it('walks where a tree was felled, and not any more when it has grown back', () => {
    const sim = newGame({ seed: 1, peaceful: true });
    const a = sim.area;
    const pine = a.nodes.find((n) => n.kind === 'pine' && [1, 2, 3].every((d) => sim.paths.open(a, Math.floor(n.x) - d, Math.floor(n.y)) && !sim.nodeOn(a, n.tile - d) && a.height[n.tile - d] === a.height[n.tile]))!;
    const from = { x: Math.floor(pine.x) - 2.5, y: Math.floor(pine.y) + 0.5 };
    standAt(sim, from.x + 2, from.y);
    // One that has been hit already, so that the last blow makes no new entry.
    sim.nodeChange('test', pine.tile).hp = 0.01;
    expect(sim.paths.find(a, from, pine)).toBeNull();
    expect(until(sim, 3, () => !sim.nodeOn(a, pine.tile), () => ({ action: true }))).toBeGreaterThan(0);
    expect(sim.paths.find(a, from, pine)).toHaveLength(3);
    standAt(sim, a.spawn.x, a.spawn.y);
    sim.state.nodes.test![pine.tile]!.back = 1;
    run(sim, 1.1);
    expect(sim.paths.find(a, from, pine)).toBeNull();
  });

  it('comes at the player round a wall, on foot', () => {
    const sim = field();
    standAt(sim, X + 3.5, Y + 0.5);
    for (let i = -2; i <= 2; i++) raise(sim, 'wall', X, Y + i);
    const k = spawnKept(sim, 'watcher', X - 2.5, Y + 0.5);
    k.mode = 'circle';
    expect(until(sim, 25, (s) => s.events.some((e) => e.type === 'keptWindup'))).toBeGreaterThan(0);
  });

  it('opens a gate to the player and to nobody else', () => {
    const sim = field();
    const a = sim.area;
    const s = raise(sim, 'gate', X, Y);
    const tile = Y * a.w + X;
    expect([sim.paths.open(a, X, Y), sim.paths.open(a, X, Y, 'player')]).toEqual([false, true]);
    const ends = [{ x: X - 0.5, y: Y + 0.5 }, { x: X + 1.5, y: Y + 0.5 }] as const;
    expect(sim.paths.find(a, ...ends)!.length).toBeGreaterThan(2);
    expect(sim.paths.find(a, ...ends, { who: 'player' })).toHaveLength(2);
    // Shut, it hides what is behind it. With the player in it, blows land both ways.
    standAt(sim, X - 1.5, Y + 0.5);
    expect(sim.base.tall(a, tile)).toBe(true);
    expect(canHit(sim, a, { x: X - 0.5, y: Y + 0.5 }, { x: X + 1.4, y: Y + 0.5 })).toBe(false);
    run(sim, 0.45, { move: { x: 0.8, y: 0 } });
    expect(gapTo(s, sim.state.player)).toBeLessThan(PLAYER.radius);
    expect(sim.base.tall(a, tile)).toBe(false);
    expect(canHit(sim, a, sim.state.player, { x: X + 1.4, y: Y + 0.5 })).toBe(true);
    const k = spawnKept(sim, 'watcher', X + 1.4, Y + 0.5);
    for (let i = 0; i < 300; i++) {
      Object.assign(k, { mode: 'charge', t: 0, until: 9, feint: false });
      standAt(sim, X - 2.5, Y + 0.5);
      k.route = [{ x: X - 0.5, y: Y + 0.5 }];
      k.plan = 9;
      run(sim, 1 / 30);
      expect(k.x).toBeGreaterThan(X + 1);
      Object.assign(k, { x: X + 1.4, y: Y + 0.5 });
    }
  });

  it('stops sight, blows and arrows with what is tall, and not with what is low', () => {
    for (const kind of STRUCTURE_IDS) {
      const sim = field();
      const p = sim.state.player;
      raise(sim, kind, X, Y);
      const k = spawnKept(sim, 'breaker', X + (kind === 'shelter' ? 2.7 : 1.7), Y + 0.5);
      Object.assign(k, { mode: 'recover', until: 99, t: 0 });
      standAt(sim, X - 0.7, Y + 0.5);
      const clear = !['shelter', 'wall', 'stoneWall', 'gate'].includes(kind);
      expect(lineClear(sim, sim.area, k, p, 'sight'), kind).toBe(clear);
      p.weapon = 'bow';
      p.pack = [{ item: 'bow', n: 1 }, { item: 'arrow', n: 5 }];
      expect(pickTarget(sim)?.verb === 'attack', kind).toBe(clear);
      sim.state.arrows.push({ id: 99, area: 'test', x: p.x, y: p.y, prevX: p.x, prevY: p.y, vx: 18, vy: 0, left: 1, damage: 5 });
      const { hp } = k;
      run(sim, 0.5);
      expect(k.hp < hp, kind).toBe(clear);
    }
  });

  it('does not let a tree grow back near it, or anything at all inside it', () => {
    const sim = newGame({ seed: 1, peaceful: true });
    const a = sim.area;
    const grown = (tile: number) => sim.nodeOn(a, tile) !== null;
    const fern = a.nodes.find((n) => n.kind === 'fern' && Math.hypot(n.x - X, n.y - Y) < 12)!;
    const other = a.nodes.find((n) => n.kind === 'fern' && n !== fern)!;
    for (const n of a.nodes) sim.nodeChange('test', n.tile).back = 1;
    standAt(sim, a.spawn.x, a.spawn.y);
    const s = raise(sim, 'wall', fern.tile % a.w, Math.floor(fern.tile / a.w));
    run(sim, 1.1);
    expect([grown(fern.tile), grown(other.tile)]).toEqual([false, true]);
    const trees = a.nodes.filter((n) => n.kind === 'pine');
    for (const n of trees) expect(grown(n.tile), `${n.x} ${n.y}`).toBe(gapTo(s, n) >= 6);
    expect(trees.some((n) => gapTo(s, n) < 6)).toBe(true);
    // They come back once it is gone.
    standAt(sim, s.x - 0.5, s.y + 0.5);
    dismantle(sim, s.id);
    standAt(sim, a.spawn.x, a.spawn.y);
    run(sim, 1.1);
    expect(grown(fern.tile)).toBe(true);
    expect(trees.every((n) => grown(n.tile))).toBe(true);
  });
});

describe('fire', () => {
  it('warms the player, lights the ground and cooks, until it has burned down', () => {
    const sim = field();
    const p = sim.state.player;
    skipTime(sim, 400 - dayTime(sim));
    p.needs.warmth = 20;
    expect([warmthTarget(surroundings(sim)), isLit(sim, X, Y), recipeState(sim, 'cookedMeat').near]).toEqual([15, false, false]);
    const s = raise(sim, 'campfire', X, Y);
    expect([warmthTarget(surroundings(sim)), isLit(sim, X, Y), recipeState(sim, 'cookedMeat').near]).toEqual([95, true, true]);
    run(sim, 10);
    expect(p.needs.warmth).toBeGreaterThan(65);
    run(sim, 79.9);
    expect(burning(sim, s)).toBe(true);
    run(sim, 0.2);
    expect([burning(sim, s), sim.lamps, isLit(sim, X, Y), recipeState(sim, 'cookedMeat').near]).toEqual([false, [], false, false]);
    const { warmth } = p.needs;
    run(sim, 10);
    expect(p.needs.warmth).toBeLessThan(warmth - 5);
  });

  it('takes a piece of wood for each 90 seconds and holds five', () => {
    const sim = field();
    carry(sim, { wood: 20 });
    const s = raise(sim, 'campfire', X, Y);
    skipTime(sim, 200);
    run(sim, 1 / 30);
    expect(burning(sim, s)).toBe(false);
    tap(sim);
    expect([have(sim, 'wood'), burning(sim, s)]).toEqual([19, true]);
    expect((s.burns! - sim.state.tick) / 30).toBeCloseTo(89.8, 0);
    press(sim, 5);
    expect(have(sim, 'wood')).toBe(15);
    expect((s.burns! - sim.state.tick) / 30).toBeLessThanOrEqual(450);
    expect(pickTarget(sim)).toBeNull();
    // Time that is skipped burns it as well.
    skipTime(sim, 430);
    run(sim, 1 / 30);
    expect(burning(sim, s)).toBe(true);
    skipTime(sim, 20);
    run(sim, 1 / 30);
    expect(burning(sim, s)).toBe(false);
  });

  it('is not fed by a thumb that was put down for something else', () => {
    const sim = field();
    const p = sim.state.player;
    const s = raise(sim, 'campfire', X, Y);
    skipTime(sim, 200);
    sim.state.drops.push({ id: 90, area: 'test', x: p.x, y: p.y + 1.2, item: 'wood', n: 9, delay: 0 });
    run(sim, 1 / 30);
    run(sim, 4, { action: true });
    expect([have(sim, 'wood'), burning(sim, s)]).toEqual([9, false]);
    press(sim);
    expect(burning(sim, s)).toBe(true);
  });

  it('a standing torch burns until first light, and takes one wood from dusk on', () => {
    const sim = field();
    carry(sim, { wood: 5 });
    skipTime(sim, 200 - dayTime(sim));
    const s = raise(sim, 'standingTorch', X, Y);
    skipTime(sim, untilDawn(sim) - 1);
    run(sim, 0.5);
    expect(sim.lamps).toEqual([{ kind: 'standingTorch', area: 'test', x: X + 0.5, y: Y + 0.5 }]);
    // Light, but no warmth to speak of.
    expect(surroundings(sim).heat).toHaveLength(1);
    expect(warmthTarget(surroundings(sim))).toBeLessThan(20);
    run(sim, 1);
    expect([sim.lamps, burning(sim, s), pickTarget(sim)]).toEqual([[], false, null]);
    skipTime(sim, 290 - dayTime(sim));
    press(sim, 2);
    expect([have(sim, 'wood'), burning(sim, s)]).toEqual([4, true]);
    skipTime(sim, untilDawn(sim) - 0.5);
    expect(burning(sim, s)).toBe(true);
    run(sim, 0.6);
    expect(burning(sim, s)).toBe(false);
  });
});

describe('things that work by themselves', () => {
  it('a collector gives one water a minute and holds five, whether time passes or is skipped', () => {
    for (const pass of [run, skipTime] as ((sim: Sim, s: number) => void)[]) {
      const sim = field();
      const s = raise(sim, 'collector', X, Y);
      pass(sim, 59);
      run(sim, 1 / 30);
      expect([waterIn(s), pickTarget(sim)]).toEqual([0, null]);
      pass(sim, 2);
      run(sim, 1 / 30);
      expect(waterIn(s)).toBe(1);
      pass(sim, 400);
      run(sim, 1 / 30);
      expect(waterIn(s)).toBe(5);
      press(sim, 4);
      // Three is all that somebody without a waterskin carries.
      expect([have(sim, 'cleanWater'), waterIn(s)]).toEqual([3, 2]);
      sim.state.player.pack.push({ item: 'waterskin', n: 1 });
      press(sim, 4);
      expect([have(sim, 'cleanWater'), waterIn(s)]).toEqual([5, 0]);
    }
  });

  it('a snare catches a hare in 40% of half days, also in those that are slept through', () => {
    const sim = field(5);
    const snares = Array.from({ length: 5 }, (_, i) => raise(sim, 'snare', X, Y - 2 + i));
    let tries = 0;
    let hits = 0;
    for (let i = 0; i < 200; i++) {
      skipTime(sim, 120);
      run(sim, 1 / 30);
      expect(snares.some((s) => s.caught)).toBe(false);
      skipTime(sim, 120);
      run(sim, 1 / 30);
      for (const s of snares) {
        tries++;
        if (!s.caught) continue;
        hits++;
        delete s.caught;
        s.hp = STRUCTURES.snare.hp;
        s.next = sim.state.tick + SNARE.every * 30 - 2;
      }
    }
    expect(hits / tries).toBeGreaterThan(0.36);
    expect(hits / tries).toBeLessThan(0.44);
    // Three days at once are six tries: hardly ever all in vain.
    const long = field(3);
    const many = Array.from({ length: 5 }, (_, i) => raise(long, 'snare', X, Y - 2 + i));
    skipTime(long, 3 * 480 + 1);
    run(long, 1 / 30);
    expect(many.filter((s) => s.caught).length).toBeGreaterThanOrEqual(4);
    const s = many[2]!;
    s.caught = true;
    tap(long);
    expect([have(long, 'rawMeat'), s.caught]).toEqual([SNARE.n, undefined]);
  });

  it('a snare wears with every hare, catches none once it is worn out, and can be repaired', () => {
    const sim = field(4);
    const s = raise(sim, 'snare', X, Y);
    const states: number[] = [];
    for (let day = 0; day < 60; day++) {
      skipTime(sim, TIME.day);
      run(sim, 1 / 30);
      if (!s.caught) continue;
      states.push(damageState(s));
      tap(sim);
      expect(s.caught).toBeUndefined();
    }
    // Every state can be told from the last, and the last means that it is of no use now.
    expect(states).toEqual([1, 2, 2, 2, 3]);
    expect([s.hp, have(sim, 'rawMeat')]).toEqual([1, 5 * SNARE.n]);
    expect(pickTarget(sim)).toMatchObject({ verb: 'repair', obstacle: 'noMaterial' });
    carry(sim, { wood: 5, rope: 5 });
    press(sim, 5);
    expect([s.hp, damageState(s)]).toEqual([STRUCTURES.snare.hp, 0]);
    expect(have(sim, 'wood') + have(sim, 'rope')).toBeLessThan(10);
    skipTime(sim, 5 * TIME.day);
    run(sim, 1 / 30);
    expect(s.caught).toBe(true);
  });

  it('a piece says once that it is about to fall: when the blow lands that leaves it in its last state', () => {
    const sim = field();
    const s = raise(sim, 'wall', X, Y);
    const said: number[] = [];
    while (s.hp > 0) {
      sim.events.length = 0;
      hurtStructure(sim, s, 22);
      if (sim.events.some((e) => e.type === 'pieceGives')) said.push(damageState(s));
    }
    expect(said).toEqual([3]);
    expect(sim.events.map((e) => e.type)).toEqual(['pieceHit', 'pieceGone']);
  });

  it('a rack dries three pieces of meat in 120 seconds each, by the button or the recipe', () => {
    const sim = field();
    const s = raise(sim, 'dryingRack', X, Y);
    carry(sim, { rawMeat: 5 });
    tap(sim);
    expect([have(sim, 'rawMeat'), s.hung!.length]).toEqual([4, 1]);
    run(sim, 60);
    send(sim, { type: 'craft', recipe: 'driedMeat' }, { type: 'craft', recipe: 'driedMeat' });
    expect([have(sim, 'rawMeat'), have(sim, 'driedMeat'), s.hung!.length]).toEqual([2, 0, 3]);
    expect(recipeState(sim, 'driedMeat')).toMatchObject({ near: true, full: true, ready: false });
    send(sim, { type: 'craft', recipe: 'driedMeat' });
    expect(sim.events).toContainEqual({ type: 'refused', why: 'rackFull' });
    expect([have(sim, 'rawMeat'), pickTarget(sim)]).toEqual([2, null]);
    run(sim, 60);
    expect(pickTarget(sim)).toMatchObject({ verb: 'take', item: 'driedMeat' });
    press(sim, 3);
    expect([have(sim, 'driedMeat'), s.hung!.length]).toEqual([1, 2]);
    skipTime(sim, 120);
    press(sim, 3);
    expect([have(sim, 'driedMeat'), s.hung!.length]).toEqual([3, 0]);
  });

  it('spikes hurt a Kept five times, wear out, and can be repaired', () => {
    const sim = field();
    const s = raise(sim, 'spikeTrap', X + 4, Y);
    const at = middleOf(s);
    // Not the player.
    standAt(sim, at.x, at.y);
    run(sim, 2);
    expect([sim.state.player.hp, s.hp]).toEqual([100, 60]);
    standAt(sim, X - 0.5, Y + 0.5);
    let hits = 0;
    for (let i = 0; i < 8; i++) {
      sim.state.kept = [];
      const k = spawnKept(sim, 'breaker', at.x, at.y);
      run(sim, 1 / 30);
      if (sim.events.some((e) => e.type === 'sprung')) {
        hits++;
        expect(k.hp).toBe(KEPT.breaker.hp - 30);
      }
      // Once each, not on every tick.
      Object.assign(k, { ...at });
      run(sim, 1 / 30);
      expect(k.hp).toBeGreaterThanOrEqual(KEPT.breaker.hp - 30);
      run(sim, 1.5);
    }
    sim.state.kept = [];
    expect([hits, damageState(s)]).toEqual([5, 3]);
    carry(sim, { wood: 9, rope: 9 });
    standAt(sim, X + 3.5, Y + 0.5);
    press(sim, 5);
    expect([s.hp, have(sim, 'wood'), have(sim, 'rope'), pickTarget(sim)]).toEqual([60, 5, 7, null]);
  });

  it('a finished workbench is a station, and a finished shelter a roof and a place to sleep', () => {
    const sim = field();
    const bench = mark(sim, 'workbench', X, Y);
    expect(recipeState(sim, 'satchel').near).toBe(false);
    fill(sim, bench);
    expect(recipeState(sim, 'satchel').near).toBe(true);
    const roof = mark(sim, 'shelter', X - 3, Y);
    expect([shelterNear(sim), surroundings(sim).covered]).toEqual([null, false]);
    fill(sim, roof);
    expect([shelterNear(sim), surroundings(sim).covered]).toEqual([roof, true]);
    standAt(sim, X - 0.5, Y + 3.5);
    expect([shelterNear(sim), surroundings(sim).covered]).toEqual([null, false]);
  });
});

describe('storage', () => {
  it('moves stacks both ways, with their wear, up to sixteen, and opens by the button', () => {
    const sim = field();
    const p = sim.state.player;
    const s = raise(sim, 'storage', X, Y);
    p.pack = [{ item: 'torch', n: 1, wear: 33 }, { item: 'wood', n: 30 }];
    send(sim, { type: 'stash', id: s.id, from: 0 }, { type: 'stash', id: s.id, from: 0, n: 12 });
    expect(s.box).toEqual([{ item: 'torch', n: 1, wear: 33 }, { item: 'wood', n: 12 }]);
    expect(p.pack).toEqual([{ item: 'wood', n: 18 }]);
    send(sim, { type: 'fetch', id: s.id, from: 0 }, { type: 'fetch', id: s.id, from: 0, n: 2 });
    expect(p.pack).toEqual([{ item: 'wood', n: 20 }, { item: 'torch', n: 1, wear: 33 }]);
    expect(s.box).toEqual([{ item: 'wood', n: 10 }]);
    // Full: what has no room stays in the bag.
    s.box!.push(...Array.from({ length: 15 }, () => ({ item: 'stone' as const, n: 30 })));
    send(sim, { type: 'stash', id: s.id, from: 1 });
    expect([s.box!.length, have(sim, 'torch')]).toEqual([16, 1]);
    p.pack = Array.from({ length: 14 }, () => ({ item: 'fibre' as const, n: 30 }));
    send(sim, { type: 'fetch', id: s.id, from: 0 });
    expect(s.box!.length).toBe(16);
    run(sim, 1 / 30);
    let opened = 0;
    for (let i = 0; i < 60; i++) {
      run(sim, 1 / 30, { action: true });
      opened += sim.events.filter((e) => e.type === 'openBox' && e.id === s.id).length;
    }
    expect(opened).toBe(1);
    standAt(sim, X - 6, Y + 0.5);
    p.pack = [];
    send(sim, { type: 'fetch', id: s.id, from: 0 });
    expect(p.pack).toEqual([]);
  });

  it.each(['taken down', 'broken'])('loses nothing when it is %s', (how) => {
    const sim = field();
    const p = sim.state.player;
    const box = raise(sim, 'storage', X, Y);
    box.box = [{ item: 'modulator', n: 1 }, { item: 'torch', n: 1, wear: 12 }, ...Array.from({ length: 14 }, () => ({ item: 'stone' as const, n: 30 }))];
    p.pack = Array.from({ length: 10 }, () => ({ item: 'fibre' as const, n: 30 }));
    if (how === 'broken') expect(hurtStructure(sim, box, 999)).toBe(true);
    else send(sim, { type: 'dismantle', id: box.id });
    expect(sim.state.structures).toEqual([]);
    const all = (item: ItemId) => have(sim, item) + lying(sim, item);
    expect([all('modulator'), all('torch'), all('stone'), all('fibre'), all('wood')]).toEqual([1, 1, 420, 300, how === 'broken' ? 0 : 4]);
    expect([...p.pack, ...sim.state.drops].find((o) => o.item === 'torch')!.wear).toBe(12);
    // Everything lies where it can be reached.
    for (const d of sim.state.drops) expect(canStand(sim, sim.area, d.x, d.y, 0.1, heightAt(sim.area, X, Y))).toBe(true);
  });

  // The message has no sound of its own, so what the player did has to make one in the same moment (`SILENT` in sight.spec.ts).
  it('says once that something had to stay on the ground, and only then, together with the sound of taking it down', () => {
    // Four things come out: three from the box, and its wood.
    for (const [free, stays] of [[0, 4], [2, 2], [3, 1], [4, 0], [14, 0]] as const) {
      const sim = field();
      const p = sim.state.player;
      p.pack = Array.from({ length: 14 - free }, () => ({ item: 'club', n: 1 }));
      const s = raise(sim, 'storage', X, Y);
      s.box = [{ item: 'stone', n: 20 }, { item: 'fibre', n: 20 }, { item: 'berries', n: 3 }];
      send(sim, { type: 'dismantle', id: s.id });
      expect(sim.state.drops, `${free} free`).toHaveLength(stays);
      expect(sim.events.filter((e) => e.type === 'spilled'), `${free} free`).toHaveLength(stays ? 1 : 0);
      expect(sim.events.some((e) => e.type === 'pickup')).toBe(free > 0);
      expect(sim.events).toContainEqual(expect.objectContaining({ type: 'pieceGone', broken: false }));
    }
  });

  it('says so as well when only a part of a stack stays there', () => {
    const sim = field();
    const s = raise(sim, 'wall', X, Y);
    sim.state.player.pack = [...Array.from({ length: 13 }, () => ({ item: 'club' as const, n: 1 })), { item: 'wood', n: ITEMS.wood.stack - 1 }];
    send(sim, { type: 'dismantle', id: s.id });
    expect([have(sim, 'wood'), lying(sim, 'wood')]).toEqual([ITEMS.wood.stack, 1]);
    expect(sim.events.filter((e) => e.type === 'spilled')).toHaveLength(1);
  });

  it('says so when a snare holds more than the bag, and not when all of it fits', () => {
    for (const room of [1, 2]) {
      const sim = field();
      const s = Object.assign(raise(sim, 'snare', X, Y), { caught: true });
      sim.state.player.pack = [...Array.from({ length: 13 }, () => ({ item: 'club' as const, n: 1 })), { item: 'rawMeat', n: ITEMS.rawMeat.stack - room }];
      until(sim, 1, () => s.caught === undefined, () => ({ action: true }));
      const all = sim.events.map((e) => e.type);
      expect(s.caught).toBeUndefined();
      expect([have(sim, 'rawMeat'), lying(sim, 'rawMeat')]).toEqual([ITEMS.rawMeat.stack, SNARE.n - room]);
      expect(all.filter((t) => t === 'spilled'), `room for ${room}`).toHaveLength(room < SNARE.n ? 1 : 0);
      expect(all).toEqual(expect.arrayContaining(['pickup', 'worked']));
    }
  });

  it('gives back the wood, water and meat that is in other pieces', () => {
    const sim = field();
    const put = (kind: StructureKind, more: Partial<Structure>) => Object.assign(raise(sim, kind, X, Y), more);
    const { tick } = sim.state;
    for (const [kind, more, item, n] of [
      ['campfire', { burns: tick + 300 * 30 }, 'wood', 2 + 3], ['collector', { water: 3.7 }, 'cleanWater', 3], ['snare', { caught: true }, 'rawMeat', 2],
      ['dryingRack', { hung: [tick - 1, tick + 999, tick + 9999] }, 'rawMeat', 2], ['dryingRack', { hung: [tick - 1, tick + 999] }, 'driedMeat', 1],
    ] as const) {
      sim.state.player.pack = [];
      const s = put(kind, more as Partial<Structure>);
      expect(dismantle(sim, s.id)).toBe(true);
      expect(have(sim, item), kind).toBe(n);
    }
  });
});

describe('damage, repair and taking down', () => {
  /** Stands in for the Breakers of #17 and #21: goes for the nearest piece of the list and hits it. */
  function attacker(sim: Sim, from: { x: number; y: number }, damage: number): Structure | undefined {
    const [s] = breakable(sim).sort((a, b) => gapTo(a, from) - gapTo(b, from));
    if (s) hurtStructure(sim, s, damage, 1, 0);
    return s;
  }

  it('lists what can be attacked, and it breaks under blows', () => {
    const sim = field();
    mark(sim, 'wall', X, Y + 2);
    const wall = raise(sim, 'wall', X, Y);
    const trap = raise(sim, 'spikeTrap', X + 1, Y);
    expect(breakable(sim)).toEqual([wall, trap]);
    expect(breakable(sim, 'tidewell')).toEqual([]);
    const from = { x: X - 0.5, y: Y + 0.5 };
    const states: number[] = [];
    let blows = 0;
    while (pieceById(sim, wall.id)) {
      expect(attacker(sim, from, KEPT.breaker.damage)).toBe(wall);
      blows++;
      if (wall.hp > 0) states.push(damageState(wall));
    }
    // 160 health, 22 a blow.
    expect([blows, [...new Set(states)]]).toEqual([8, [1, 2, 3]]);
    expect(sim.events.at(-1)).toMatchObject({ type: 'pieceGone', id: wall.id, broken: true });
    expect(sim.paths.open(sim.area, X, Y)).toBe(true);
    expect(attacker(sim, from, 1)).toBe(trap);
  });

  it('a ghost cannot be hurt', () => {
    const sim = field();
    const s = mark(sim, 'wall', X, Y);
    expect(hurtStructure(sim, s, 50)).toBe(false);
    expect([s.hp, sim.state.structures.length]).toEqual([0, 1]);
  });

  it.each(STRUCTURE_IDS)('%s is repaired for materials in proportion', (kind) => {
    for (const part of [0.5, 0.9]) {
      const sim = field();
      const { cost, hp } = STRUCTURES[kind];
      const s = raise(sim, kind, X, Y);
      // Nothing else to do at it.
      if (s.burns) s.burns = 1e9;
      carry(sim, { wood: 30, stone: 30, rope: 30, leaves: 30, resin: 30 });
      s.hp = hp * (1 - part);
      press(sim, 9);
      expect(s.hp).toBe(hp);
      for (const [item, n] of Object.entries(cost) as [ItemId, number][]) expect(Math.abs(30 - have(sim, item) - n * part), `${item} for ${part}`).toBeLessThanOrEqual(1);
      const used = 150 - (['wood', 'stone', 'rope', 'leaves', 'resin'] as const).reduce((n, i) => n + have(sim, i), 0);
      expect(used).toBe(Math.ceil(sum(cost) * part - 1e-6));
    }
  });

  it('says what a repair needs, but lets a damaged box be opened meanwhile', () => {
    const sim = field();
    const wall = raise(sim, 'wall', X, Y);
    wall.hp = 50;
    expect(pickTarget(sim)).toMatchObject({ verb: 'repair', item: 'wood', obstacle: 'noMaterial' });
    dismantle(sim, wall.id);
    sim.state.player.pack = [];
    raise(sim, 'storage', X, Y).hp = 10;
    expect(pickTarget(sim)).toMatchObject({ verb: 'store' });
  });

  it('opens a damaged box also for a player who carries wood, and is repaired from its screen instead', () => {
    const sim = field();
    const box = raise(sim, 'storage', X, Y);
    box.hp = 30;
    carry(sim, { wood: 9 });
    expect(pickTarget(sim)).toMatchObject({ verb: 'store' });
    expect(until(sim, 2, () => sim.events.some((e) => e.type === 'openBox' && e.id === box.id), () => ({ action: true }))).toBeGreaterThanOrEqual(0);
    expect([box.hp, have(sim, 'wood')]).toEqual([30, 9]);
    const needs = repairNeeds(box);
    expect(needs).toEqual([{ item: 'wood', n: 6 }]);
    send(sim, { type: 'mend', id: box.id });
    expect([box.hp, have(sim, 'wood')]).toEqual([42.5, 8]);
    for (let i = 0; i < 9; i++) send(sim, { type: 'mend', id: box.id });
    // No more than it takes.
    expect([box.hp, have(sim, 'wood')]).toEqual([100, 3]);
    box.hp = 50;
    sim.state.player.pack = [];
    send(sim, { type: 'mend', id: box.id }, { type: 'mend', id: 999 });
    expect(box.hp).toBe(50);
    carry(sim, { wood: 9 });
    standAt(sim, X - 6, Y + 0.5);
    send(sim, { type: 'mend', id: box.id });
    expect([box.hp, have(sim, 'wood')]).toEqual([50, 9]);
  });

  it.each(DESIGN)('%s: what a repair is said to need is what it takes', (kind) => {
    for (const part of [0.05, 0.4, 0.8, 0.99]) {
      const sim = field();
      const s = raise(sim, kind, X, Y);
      s.hp = STRUCTURES[kind].hp * part;
      const needs = repairNeeds(s);
      expect(needs.length).toBeGreaterThan(0);
      sim.state.player.pack = needs.map((o) => ({ ...o }));
      for (let i = 0; i < 30; i++) send(sim, { type: 'mend', id: s.id });
      expect([s.hp, sim.state.player.pack, repairNeeds(s)], `${part}`).toEqual([STRUCTURES[kind].hp, [], []]);
    }
  });

  it('taking down gives half of the materials back, a ghost all that is in it', () => {
    for (const [kind, , , cost] of DESIGN) {
      const sim = field();
      send(sim, { type: 'dismantle', id: raise(sim, kind, X, Y).id });
      for (const [item, n] of Object.entries(cost) as [ItemId, number][]) expect(have(sim, item), `${kind}: ${item}`).toBe(Math.floor(n / 2));
      expect([sim.state.structures, sim.lamps, sim.stations, sim.paths.open(sim.area, X, Y)]).toEqual([[], [], [], true]);
    }
    const sim = field();
    const s = fill(sim, mark(sim, 'stoneWall', X, Y), 4);
    expect(salvage(s).reduce((n, o) => n + o.n, 0)).toBe(4);
    dismantle(sim, s.id);
    expect(have(sim, 'wood') + have(sim, 'stone')).toBe(4);
    const far = raise(sim, 'wall', X + 6, Y);
    expect(dismantle(sim, far.id)).toBe(false);
  });
});

it('goes on after a reload exactly as it would have', () => {
  const sim = field(4);
  const kinds: [StructureKind, number, number, Turn][] = [['campfire', 1, 0, 0], ['collector', 1, 2, 1], ['snare', 3, 0, 2], ['gate', 3, 2, 3], ['spikeTrap', 5, 0, 0], ['dryingRack', -3, 2, 0]];
  for (const [kind, dx, dy, rot] of kinds) raise(sim, kind, X + dx, Y + dy, rot);
  mark(sim, 'wall', X, Y + 4);
  carry(sim, { wood: 30, rawMeat: 3 });
  spawnKept(sim, 'watcher', X + 5.5, Y + 0.5);
  const a = scriptedInputs(4);
  const b = scriptedInputs(4);
  for (let i = 0; i < 600; i++) sim.step(a());
  const loaded = new Sim(cloneState(sim.state));
  for (let i = 0; i < 600; i++) b();
  expect(loaded.lamps).toEqual(sim.lamps);
  expect(loaded.stations).toEqual(sim.stations);
  for (let i = 0; i < 3000; i++) {
    sim.step(a());
    loaded.step(b());
  }
  expect(hashState(loaded.state)).toBe(hashState(sim.state));
});
