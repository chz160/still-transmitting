import { describe, expect, it } from 'vitest';
import type { ItemId } from '../../src/data/items.ts';
import { NODES } from '../../src/data/nodes.ts';
import { PICKUP, PLAYER, TARGET } from '../../src/data/tuning.ts';
import { canStand, obstacleDepth } from '../../src/sim/move.ts';
import { newGame } from '../../src/sim/newGame.ts';
import { count } from '../../src/sim/pack.ts';
import { openSave, seal } from '../../src/sim/save.ts';
import { Sim } from '../../src/sim/sim.ts';
import { spawnAnimal } from '../../src/sim/systems/animals.ts';
import { pickTarget } from '../../src/sim/systems/context.ts';
import { spill } from '../../src/sim/systems/drops.ts';
import { rootAt } from '../../src/sim/systems/ending.ts';
import { spawnKept } from '../../src/sim/systems/kept.ts';
import { hurtStructure } from '../../src/sim/systems/structures.ts';
import { dropLoot, rob } from '../../src/sim/systems/theft.ts';
import type { Drop, Input, Stack } from '../../src/sim/types.ts';
import { heightAt } from '../../src/sim/world/area.ts';
import { getArea } from '../../src/sim/world/world.ts';
import { bare, FIELD, mark, raise, standAt } from '../helpers/build.ts';
import { found } from '../helpers/heir.ts';
import { run, until } from '../helpers/inputs.ts';
import { CAVE_IDS, flood } from '../helpers/reach.ts';
import { die, next } from '../helpers/ruins.ts';

/** What the player has put down stays down until they press for it (#172). */

const { x: X, y: Y } = FIELD;
const TICK = 1 / 30;
const verb = (sim: Sim) => pickTarget(sim)?.verb ?? null;
const have = (sim: Sim, item: ItemId = 'stone') => count(sim.state.player.pack, item);
const lying = (sim: Sim, item: ItemId = 'stone'): Drop | undefined => sim.state.drops.find((d) => d.item === item);
const putDown = (sim: Sim, item: ItemId = 'stone', n = 9) => run(sim, TICK, { commands: [{ type: 'drop', item, count: n }] });

/** An empty field, with this in the bag. */
function field(...pack: Stack[]): Sim {
  const sim = bare(newGame({ seed: 1, peaceful: true }));
  standAt(sim, X - 0.5, Y + 0.5);
  sim.state.player.pack = pack;
  return sim;
}
/** The same, with nine stones that were put down and lie this far to the east. */
function beside(d = 0.8, ...pack: Stack[]): { sim: Sim; stones: Drop } {
  const sim = field({ item: 'stone', n: 9 }, ...pack);
  putDown(sim);
  run(sim, 0.5);
  const stones = lying(sim)!;
  Object.assign(stones, { x: sim.state.player.x + d, y: sim.state.player.y });
  return { sim, stones };
}

/** Goes with the stick relative to where the player faced in the beginning. Returns how many of so many games had the stones back in the bag, and how many came near enough to take them. */
function measure(plan: (t: number) => number, { action = false, tree = false } = {}): { back: number; over: number } {
  let [back, over] = [0, 0];
  for (let seed = 1; seed <= 40; seed++) {
    const sim = newGame({ seed, area: 'island', peaceful: true });
    const p = sim.state.player;
    p.pack = [{ item: 'stone', n: 9 }];
    if (tree) {
      p.pack.push({ item: 'stoneAxe', n: 1 });
      atTree(sim, seed);
    }
    const { facing } = p;
    putDown(sim);
    const { x, y } = lying(sim)!;
    let near = false;
    for (let i = 1; i <= 300; i++) {
      const v = plan(i * TICK);
      run(sim, TICK, { move: { x: Math.cos(facing) * v, y: Math.sin(facing) * v }, action });
      near ||= i > 12 && Math.hypot(x - p.x, y - p.y) < PICKUP.autoRadius;
    }
    if (have(sim)) back++;
    if (near) over++;
    if (tree && action) expect(have(sim, 'wood'), `${seed}`).toBeGreaterThan(0);
  }
  return { back, over };
}
/** Right in front of a tree, another one for each seed. */
function atTree(sim: Sim, seed: number): void {
  const a = sim.area;
  const trees = a.nodes.filter((n) => n.kind === 'pine');
  for (let i = seed * 7; ; i++) {
    const n = trees[i % trees.length]!;
    const [x, y] = [n.x - NODES[n.kind].radius - 0.6, n.y];
    const h = heightAt(a, Math.floor(x), Math.floor(y));
    if (h !== heightAt(a, Math.floor(n.x), Math.floor(n.y)) || !canStand(sim, a, x, y, PLAYER.radius, h) || obstacleDepth(sim, a, x, y, PLAYER.radius) > 0) continue;
    standAt(sim, x, y);
    const t = pickTarget(sim);
    if (t && 'node' in t && t.node === n.tile) return;
  }
}

describe('nine stones that were put down, in 40 games on the island', () => {
  // The first four rows are those of the issue.
  const plans: [string, (t: number) => number, boolean, number][] = [
    ['waits a second, then walks on ahead', (t) => (t < 1 ? 0 : 0.9), false, 25],
    ['a step on, a stop, and back over them', (t) => (t < 0.7 ? 0.9 : t < 1.7 ? 0 : -0.9), false, 35],
    ['stands still and holds the button', () => 0, true, 0],
    ['walks on at once', () => 0.9, false, 0],
    ['walks away for two seconds and comes back', (t) => (t < 2 ? -0.9 : 0.9), false, 35],
  ];
  it.each(plans)('%s: they stay there', (_name, plan, action, passes) => {
    const { back, over } = measure(plan, { action });
    expect(back).toBe(0);
    // Or it would prove nothing.
    expect(over).toBeGreaterThanOrEqual(passes);
  });
  it.each(plans)('%s, with a tree in reach: they stay there', (_name, plan, action) => {
    expect(measure(plan, { action, tree: true }).back).toBe(0);
  });
});

describe('what was put down', () => {
  it('is not taken up by walking over it, after a long way and after a reload', () => {
    const { sim } = beside(0);
    run(sim, 6, { move: { x: -0.9, y: 0 } });
    expect(Math.hypot(lying(sim)!.x - sim.state.player.x, lying(sim)!.y - sim.state.player.y)).toBeGreaterThan(4);
    const opened = openSave(JSON.parse(JSON.stringify(seal(sim.state, 1, 'x', 'y'))), 'y');
    if (!('state' in opened)) throw new Error('does not open');
    const again = new Sim(opened.state);
    expect(lying(again)).toMatchObject({ n: 9, shed: true });
    for (const s of [sim, again]) {
      const { x, y } = lying(s)!;
      standAt(s, x - 2, y);
      run(s, 2, { move: { x: 0.9, y: 0 } });
      expect(s.state.player.x).toBeGreaterThan(x + 1);
      expect(have(s)).toBe(0);
    }
  });

  it('stays where it is beside something else, which is taken', () => {
    const { sim, stones } = beside(0.5);
    spill(sim, 'test', stones.x, stones.y, 'stone', 2, 0);
    Object.assign(sim.state.drops.at(-1)!, { x: stones.x, y: stones.y });
    run(sim, 0.2);
    expect(have(sim)).toBe(2);
    expect(sim.state.drops).toEqual([stones]);
    expect(stones.n).toBe(9);
  });

  it('is offered with nothing else in reach, and one press takes it', () => {
    const { sim, stones } = beside();
    expect(pickTarget(sim)).toEqual({ verb: 'pickup', x: stones.x, y: stones.y, drop: stones });
    run(sim, TICK, { action: true });
    expect(have(sim)).toBe(9);
    expect(sim.state.drops).toEqual([]);
  });

  it('needs a press for each of two', () => {
    const { sim } = beside(0.8, { item: 'leaves', n: 4 });
    putDown(sim, 'leaves', 4);
    run(sim, 0.5);
    run(sim, 1, { action: true });
    expect(sim.state.drops).toHaveLength(1);
    run(sim, TICK);
    run(sim, TICK, { action: true });
    expect(sim.state.drops).toHaveLength(0);
  });

  it('is not taken by a thumb that came down while it fell, or on nothing', () => {
    const sim = field({ item: 'stone', n: 9 });
    putDown(sim);
    expect(lying(sim)!.delay).toBeGreaterThan(0);
    expect(verb(sim)).toBe(null);
    run(sim, 2, { action: true });
    expect(have(sim)).toBe(0);
    // Walking there with the thumb still down changes nothing.
    const { x, y } = lying(sim)!;
    standAt(sim, x - 2, y);
    run(sim, 2, { move: { x: 0.9, y: 0 }, action: true });
    expect(have(sim)).toBe(0);
  });

  it('stays there under a thumb that fells the tree behind it and is still down', () => {
    const sim = newGame({ seed: 1, peaceful: true });
    const p = sim.state.player;
    const pine = sim.area.nodes.find((n) => n.kind === 'pine' && [1, 2].every((d) => sim.paths.open(sim.area, Math.floor(n.x) - d, Math.floor(n.y)) && !sim.nodeOn(sim.area, n.tile - d) && sim.area.height[n.tile - d] === sim.area.height[n.tile]))!;
    for (const n of sim.area.nodes) if (n !== pine) sim.nodeChange('test', n.tile).back = 1e9;
    standAt(sim, pine.x - NODES.pine.radius - 0.7, pine.y);
    p.pack = [{ item: 'stone', n: 9 }];
    putDown(sim);
    run(sim, 0.5);
    Object.assign(lying(sim)!, { x: p.x + 0.4, y: p.y });
    expect(verb(sim)).toBe('chop');
    expect(until(sim, 30, (s) => s.events.some((e) => e.type === 'nodeGone'), () => ({ action: true }))).toBeGreaterThan(0);
    run(sim, 3, { action: true });
    // The wood is a loose item as ever.
    expect([have(sim, 'wood') > 0, have(sim)]).toEqual([true, 0]);
    run(sim, TICK);
    expect(verb(sim)).toBe('pickup');
    run(sim, TICK, { action: true });
    expect(have(sim)).toBe(9);
  });

  it('comes after everything that there is to do, and before what cannot be done', () => {
    const cases: [string, (sim: Sim) => void, string | null][] = [
      ['a loose item', (s) => void s.state.drops.push({ id: 900, area: 'test', x: X - 0.5, y: Y + 1.7, item: 'wood', n: 1, delay: 0 }), 'pickup'],
      ['a piece that is to be built', (s) => (mark(s, 'wall', X, Y - 1), s.state.player.pack.push({ item: 'wood', n: 5 })), 'build'],
      ['one without material', (s) => void mark(s, 'wall', X, Y - 1), 'mine'],
      ['a damaged wall', (s) => ((raise(s, 'wall', X, Y - 1).hp -= 20), s.state.player.pack.push({ item: 'wood', n: 5 })), 'repair'],
      ['a box', (s) => void raise(s, 'storage', X, Y - 1), 'store'],
      ['a good fire, with meat', (s) => (Object.assign(raise(s, 'campfire', X, Y - 1), { burns: s.state.tick + 9000 }), s.base.refresh(), s.state.player.pack.push({ item: 'rawMeat', n: 1 })), 'cook'],
      ['a good fire, with wood', (s) => (Object.assign(raise(s, 'campfire', X, Y - 1), { burns: s.state.tick + 30 * 100 }), s.base.refresh(), s.state.player.pack.push({ item: 'wood', n: 1 })), 'feed'],
    ];
    for (const [name, put, wants] of cases) {
      const { sim, stones } = beside();
      put(sim);
      const t = pickTarget(sim);
      const what = t?.verb === 'pickup' && t.drop === stones ? 'mine' : t?.verb;
      expect(what, name).toBe(wants);
    }
  });

  it('is not before a deer that the player looks at, but before one that only is about', () => {
    const { sim } = beside(0.8, { item: 'bow', n: 1 }, { item: 'arrow', n: 5 });
    const p = sim.state.player;
    p.weapon = 'bow';
    const deer = spawnAnimal(sim, 'deer', p.x + 4, p.y);
    expect(pickTarget(sim)).toMatchObject({ verb: 'attack', foe: deer });
    deer.x = p.x - 4;
    expect(verb(sim)).toBe('pickup');
  });

  it('is not offered in a fight between two blows, or a tap too many would take it', () => {
    const { sim } = beside();
    const p = sim.state.player;
    const k = spawnKept(sim, 'watcher', p.x + 5, p.y);
    Object.assign(k, { mode: 'circle', t: 0, until: 99 });
    expect(verb(sim)).toBe(null);
    k.mode = 'watch';
    expect(verb(sim)).toBe('pickup');
    // Anything else that lies there is, as ever: it may be an arrow.
    k.mode = 'circle';
    delete lying(sim)!.shed;
    expect(verb(sim)).toBe('pickup');
  });

  it('is not in the way to a wall that comes down in a raid', () => {
    const { sim, stones } = beside(0.8, { item: 'wood', n: 9 });
    const p = sim.state.player;
    const wall = raise(sim, 'wall', X + 1, Y);
    wall.hp -= 40;
    Object.assign(stones, { x: p.x - 0.6, y: p.y + 0.6 });
    // A wall that is just out of reach, and that they look at.
    expect(wall.x - p.x).toBeGreaterThan(1.15);
    expect(verb(sim)).toBe('pickup');
    sim.state.groups[7] = { raid: true } as never;
    expect(verb(sim)).toBe(null);
    delete stones.shed;
    expect(verb(sim)).toBe('pickup');
  });

  it('is not spoken of when the bag is full, and stands behind what else cannot be done', () => {
    const full = Array.from({ length: 14 }, (): Stack => ({ item: 'leaves', n: 30 }));
    const { sim, stones } = beside();
    const p = sim.state.player;
    p.pack = [...full];
    expect(pickTarget(sim)).toMatchObject({ verb: 'pickup', obstacle: 'bagFull' });
    const wall = mark(sim, 'wall', X, Y - 1);
    // It is nearer than the wall that there is no wood for.
    Object.assign(stones, { x: p.x + 0.2, y: p.y });
    expect(pickTarget(sim)).toMatchObject({ piece: wall, obstacle: 'noMaterial' });
    // Work beside it does not bring up the bag, as it does beside anything else that has no room.
    const { sim: at, stones: mine } = beside();
    at.state.player.pack = [...full.slice(1), { item: 'wood', n: 5 }];
    mark(at, 'wall', X, Y - 1);
    const said = () => {
      run(at, 1);
      run(at, TICK, { action: true });
      expect(at.state.player.act).toMatchObject({ verb: 'build' });
      return at.events.filter((e) => e.type === 'refused').length;
    };
    expect(said()).toBe(0);
    delete mine.shed;
    expect(said()).toBe(1);
  });
});

describe('what counts as any other thing again', () => {
  const over = (sim: Sim, item: ItemId) => {
    const d = lying(sim, item)!;
    expect(d.shed).toBeUndefined();
    standAt(sim, d.x, d.y);
    run(sim, 0.6);
  };
  /** Nine stones that were put down once and taken up again. */
  const usedToLie = () => {
    const { sim } = beside();
    run(sim, TICK, { action: true });
    run(sim, TICK);
    expect(have(sim)).toBe(9);
    return sim;
  };

  it('what a thief lets fall', () => {
    const sim = usedToLie();
    const box = raise(sim, 'storage', X + 4, Y);
    box.box = sim.state.player.pack.splice(0);
    const loot = rob(sim, box)!;
    const k = spawnKept(sim, 'watcher', X + 2, Y + 3);
    k.loot = loot;
    dropLoot(sim, k);
    k.dead = true;
    sim.state.kept = [];
    over(sim, 'stone');
    expect(have(sim)).toBe(loot.n);
  });

  it('what falls out of a box that breaks', () => {
    const sim = usedToLie();
    const box = raise(sim, 'storage', X + 1, Y);
    box.box = sim.state.player.pack.splice(0);
    hurtStructure(sim, box, 1e9);
    over(sim, 'stone');
    expect(have(sim)).toBe(9);
  });

  it('what fell out of a bag that got smaller, and was never meant to go. The satchel was', () => {
    const sim = field({ item: 'satchel', n: 1 }, ...Array.from({ length: 14 }, (): Stack => ({ item: 'wood', n: 30 })), { item: 'stone', n: 9 });
    putDown(sim, 'satchel', 1);
    expect(have(sim)).toBe(0);
    expect(lying(sim, 'satchel')!.shed).toBe(true);
    sim.state.player.pack.length = 3;
    over(sim, 'stone');
    expect([have(sim), have(sim, 'satchel')]).toEqual([9, 0]);
  });

  it('what the next one finds in the bag of somebody who died', () => {
    const sim = newGame({ seed: 3, area: 'island', peaceful: true });
    const p = sim.state.player;
    p.pack = [{ item: 'stone', n: 9 }];
    putDown(sim);
    run(sim, 0.5);
    for (let i = 0; !have(sim) && i < 30; i++) run(sim, TICK, { action: i % 2 === 0 });
    expect(have(sim)).toBe(9);
    die(sim);
    next(sim);
    const pack = sim.state.packs.find((k) => k.pack.some((s) => s.item === 'stone'))!;
    standAt(sim, pack.x, pack.y);
    sim.state.player.area = pack.area;
    run(sim, TICK);
    for (let i = 0; !have(sim) && i < 30; i++) run(sim, TICK, { action: i % 2 === 0 });
    expect(have(sim)).toBe(9);
    // It has nothing on it of having been put down.
    expect(JSON.stringify(pack)).not.toContain('shed');
  });
});

describe('beside what is there for ever', () => {
  /** Every spot within reach of a way in or out, or of something to look at, on which a thing can lie; and whether there is one from which the button takes it. */
  function lost(sim: Sim, at: { x: number; y: number }, reach: ReadonlySet<number>, around = 1.5): string[] {
    const a = sim.area;
    const p = sim.state.player;
    const free = (x: number, y: number, r: number) => reach.has(Math.floor(y) * a.w + Math.floor(x)) && canStand(sim, a, x, y, r, heightAt(a, Math.floor(x), Math.floor(y))) && obstacleDepth(sim, a, x, y, r) === 0;
    const spots = (x0: number, y0: number, r: number, step: number, body: number) => {
      const out: { x: number; y: number }[] = [];
      for (let y = y0 - r; y <= y0 + r; y += step) for (let x = x0 - r; x <= x0 + r; x += step) if (free(x, y, body)) out.push({ x, y });
      return out;
    };
    const bad: string[] = [];
    for (const o of spots(at.x, at.y, around, 0.5, 0.15)) {
      const drop: Drop = { id: 901, area: a.id, ...o, item: 'machete', n: 1, delay: 0, shed: true };
      sim.state.drops = [drop];
      const got = spots(o.x, o.y, 1.8, 0.3, PLAYER.radius).some(({ x, y }) => [0, 1, 2, 3, 4, 5, 6, 7].some((i) => {
        standAt(sim, x, y, (i * Math.PI) / 4);
        const t = pickTarget(sim);
        return t?.verb === 'pickup' && t.drop === drop;
      }));
      if (!got) bad.push(`${a.id} ${o.x.toFixed(2)}, ${o.y.toFixed(2)}`);
    }
    p.aim = null;
    sim.state.drops = [];
    return bad;
  }

  it('can always be taken up again, also right in one, in front of the way out, or beside something to look at', () => {
    const sim = found(1);
    const p = sim.state.player;
    const island = getArea('island');
    // They have looked at everything. Before that, a press does it.
    for (const id of CAVE_IDS) sim.state.known.clues.push(...getArea(id).cave!.clues.map((c) => c.id));
    const keys = new Set(p.pack.map((o) => o.item));
    const all = flood(sim, island, p, keys);
    sim.state.finale.stage = 4;
    const bad: string[] = [];
    for (const { mouth } of island.places) if (mouth) {
      for (const n of island.nodes) if (!n.name && Math.hypot(n.x - mouth.x, n.y - mouth.y) < 5) sim.nodeChange('island', n.tile).back = 1e9;
      bad.push(...lost(sim, mouth, all));
    }
    for (const id of CAVE_IDS) {
      const a = getArea(id);
      for (const n of a.nodes) if (!n.name) sim.nodeChange(id, n.tile).back = 1e9;
      p.area = id;
      const inside = flood(sim, a, a.spawn, keys);
      // Vale has something to say to whoever comes near, as often as they like, and at the root they can choose, or not.
      for (const at of [a.spawn, ...a.cave!.clues, ...Object.values(a.cave!.later)]) bad.push(...lost(sim, at, inside));
    }
    // These places were looked at with her and the root there.
    const { vale } = getArea('choir').cave!.later;
    p.area = 'choir';
    sim.state.drops = [];
    standAt(sim, vale!.x, vale!.y + 1);
    expect(verb(sim)).toBe('talk');
    const root = rootAt(sim)!;
    standAt(sim, root.x, root.y);
    expect(verb(sim)).toBe('decide');
    const choir = getArea('choir');
    for (const [dx, dy] of [[0, 0], [2, 0], [-2, 0], [0, 2], [0, -2]] as const) bad.push(...lost(sim, { x: root.x + dx, y: root.y + dy }, flood(sim, choir, choir.spawn, keys)));
    expect(bad).toEqual([]);
  });

  it('can be taken out of a corner that a box shuts off, by whoever turns their back to the box', () => {
    const { sim, stones } = beside();
    const p = sim.state.player;
    // One free tile between three walls and a box.
    for (const [x, y] of [[X - 2, Y], [X - 1, Y - 1], [X - 1, Y + 1]] as const) raise(sim, 'wall', x, y);
    raise(sim, 'storage', X, Y);
    Object.assign(stones, { x: p.x, y: p.y });
    const turned = (facing: number) => ((p.facing = facing), verb(sim));
    expect([turned(0), turned(Math.PI)]).toEqual(['store', 'pickup']);
    // With the box in view it opens, also for somebody who stands on them.
    p.facing = 0;
    run(sim, 1, { action: true });
    expect(have(sim)).toBe(0);
  });

  it('can be taken beside a bag out of which nothing more fits, by whoever turns their back to that', () => {
    const { sim, stones } = beside(0, { item: 'cleanWater', n: 3 });
    const p = sim.state.player;
    sim.state.packs = [{ id: 902, area: 'test', x: p.x + 1, y: p.y, pack: [{ item: 'cleanWater', n: 2 }], weapon: null, quick: null, opened: true }];
    const turned = (facing: number) => ((p.facing = facing), pickTarget(sim));
    expect(turned(0)).toMatchObject({ verb: 'recover', obstacle: expect.any(String) as string });
    expect(turned(Math.PI)).toMatchObject({ verb: 'pickup', drop: stones });
    // One that has something for them goes first, whichever way they look.
    p.pack = [];
    expect(turned(Math.PI)).toMatchObject({ verb: 'recover' });
  });

  it('can always be taken up again beside fresh water and in it, with room for more of that', () => {
    const sim = newGame({ seed: 1, area: 'island', peaceful: true });
    const a = sim.area;
    const p = sim.state.player;
    p.pack = [];
    const all = flood(sim, a, p, new Set());
    for (const n of a.nodes) if (!n.name) sim.nodeChange('island', n.tile).back = 1e9;
    // Every fifth place in a pond, and the strip of land between two of them.
    const wet = [...a.fresh.keys()].filter((t) => a.fresh[t] && all.has(t)).filter((_, i) => i % 5 === 0).map((t) => ({ x: (t % a.w) + 0.5, y: Math.floor(t / a.w) + 0.5 }));
    expect(wet.length).toBeGreaterThan(150);
    expect([...wet, { x: 155.5, y: 120.5 }].flatMap((at) => lost(sim, at, all, 0))).toEqual([]);
  });

  it('leaves the water to whoever looks at it from the bank, or stands in it a step away', () => {
    const sim = newGame({ seed: 1, area: 'island', peaceful: true });
    const a = sim.area;
    const p = sim.state.player;
    p.pack = [];
    for (const n of a.nodes) if (!n.name) sim.nodeChange('island', n.tile).back = 1e9;
    const isWet = (x: number, y: number) => a.fresh[Math.floor(y) * a.w + Math.floor(x)] === 1;
    const stands = (x: number, y: number) => canStand(sim, a, x, y, PLAYER.radius, heightAt(a, Math.floor(x), Math.floor(y))) && obstacleDepth(sim, a, x, y, PLAYER.radius) === 0;
    const turned = (facing: number) => ((p.facing = facing), (p.aim = null), verb(sim));
    const put = (d: number) => (sim.state.drops = [{ id: 901, area: 'island', x: p.x + d, y: p.y, item: 'stone', n: 9, delay: 0, shed: true }]);
    const tiles = [...a.fresh.keys()].map((t) => ({ x: (t % a.w) + 0.5, y: Math.floor(t / a.w) + 0.5 }));

    // Land to the west, a pond to the east.
    const bank = tiles.find(({ x, y }) => [-2, -1, 0].every((dx) => [-1, 0, 1].every((dy) => !isWet(x + dx, y + dy) && stands(x + dx, y + dy))) && isWet(x + 1, y))!;
    standAt(sim, bank.x + 0.2, bank.y);
    put(0);
    expect([turned(0), turned(Math.PI)]).toEqual(['fill', 'pickup']);

    const pond = tiles.find(({ x, y }) => [-1, 0, 1].every((dx) => [-1, 0, 1].every((dy) => isWet(x + dx, y + dy) && stands(x + dx, y + dy))))!;
    standAt(sim, pond.x, pond.y);
    put(PICKUP.under - 0.1);
    expect([turned(0), turned(Math.PI)]).toEqual(['pickup', 'pickup']);
    put(PICKUP.under + 0.1);
    expect([turned(0), turned(Math.PI)]).toEqual(['fill', 'fill']);
    // The thumb that draws water does not go on to take them.
    run(sim, 0.2, { action: true });
    put(0);
    run(sim, 3, { action: true });
    expect(have(sim)).toBe(0);
    expect(have(sim, 'dirtyWater')).toBeGreaterThan(0);
  });

  it('does not keep anybody from going in who looks that way', () => {
    const sim = found(1);
    const p = sim.state.player;
    const { mouth } = getArea('island').places.find((o) => o.id === 'tidewell')!;
    standAt(sim, mouth!.x, mouth!.y);
    const turned = (facing: number) => ((p.facing = facing), verb(sim));
    sim.state.drops = [{ id: 901, area: 'island', x: p.x, y: p.y, item: 'stone', n: 9, delay: 0, shed: true }];
    // A step out of it, with the stones underfoot.
    p.x += 0.3;
    expect([turned(Math.PI), turned(0)]).toEqual(['enter', 'pickup']);
    // Not from farther off than that, whichever way they look.
    sim.state.drops[0]!.x = p.x - PICKUP.under - 0.1;
    expect([turned(Math.PI), turned(0)]).toEqual(['enter', 'enter']);
    expect(TARGET.meant).toBeLessThan(Math.PI);
  });
});

it('lets the thumb do what it does in play: a stack put down beside the player never comes back by itself', () => {
  // Any order of steps and presses that never begins on the stones.
  const { sim, stones } = beside(0.7);
  const input: Partial<Input>[] = [{ move: { x: 0.9, y: 0 } }, { move: { x: -0.9, y: 0 } }, { move: { x: 0.9, y: 0 }, dodge: true }, { move: { x: -0.4, y: 0 } }];
  for (let i = 0; i < 40; i++) run(sim, 0.4, input[i % input.length]);
  expect(have(sim)).toBe(0);
  expect(sim.state.drops).toEqual([stones]);
});
