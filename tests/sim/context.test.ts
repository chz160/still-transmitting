import { describe, expect, it } from 'vitest';
import { NODES, type NodeKind } from '../../src/data/nodes.ts';
import { HARVEST, PLAYER } from '../../src/data/tuning.ts';
import { canStand, obstacleDepth } from '../../src/sim/move.ts';
import { newGame } from '../../src/sim/newGame.ts';
import { add, count } from '../../src/sim/pack.ts';
import type { Sim } from '../../src/sim/sim.ts';
import { aimAt, pickTarget } from '../../src/sim/systems/context.ts';
import { spawnKept } from '../../src/sim/systems/kept.ts';
import { canHit } from '../../src/sim/systems/keptMove.ts';
import type { SimEvent } from '../../src/sim/types.ts';
import { heightAt, type MapNode } from '../../src/sim/world/area.ts';
import { run, scriptedInputs, until } from '../helpers/inputs.ts';

const peaceful = () => newGame({ seed: 1, peaceful: true });
const nodeOf = (sim: Sim) => {
  const t = pickTarget(sim);
  return t && 'node' in t ? t.node : null;
};

function stand(sim: Sim, x: number, y: number, facing = 0): boolean {
  const p = sim.state.player;
  if (!canStand(sim, sim.area, x, y, PLAYER.radius, heightAt(sim.area, Math.floor(x), Math.floor(y))) || obstacleDepth(sim, sim.area, x, y, PLAYER.radius) > 0) return false;
  Object.assign(p, { x, y, prevX: x, prevY: y, facing, vx: 0, vy: 0, act: null, aim: null });
  return true;
}

/** Leaves only the nodes that pass. */
function clear(sim: Sim, keep: (n: MapNode) => boolean = () => false): void {
  for (const n of sim.area.nodes) if (!keep(n)) sim.nodeChange('test', n.tile).back = 1e9;
}

const level = (sim: Sim, x: number, y: number, r: number) =>
  Array.from({ length: 16 }, (_, i) => heightAt(sim.area, Math.floor(x + Math.cos((i * Math.PI) / 8) * r), Math.floor(y + Math.sin((i * Math.PI) / 8) * r))).every((h) => h === heightAt(sim.area, Math.floor(x), Math.floor(y)));

/** Stands beside the first node of a kind that has level ground around it, with nothing else on the map. */
function alone(sim: Sim, kind: NodeKind, gap = 0.7, room = [1, 1.8]): MapNode {
  for (const n of sim.area.nodes.filter((o) => o.kind === kind)) {
    for (let i = 0; i < 8; i++) {
      const ang = (i * Math.PI) / 4;
      const d = NODES[kind].radius + gap;
      if (!room.every((r) => level(sim, n.x + Math.cos(ang) * d, n.y + Math.sin(ang) * d, r))) continue;
      if (!stand(sim, n.x + Math.cos(ang) * d, n.y + Math.sin(ang) * d, ang + Math.PI)) continue;
      clear(sim, (o) => o === n);
      return n;
    }
  }
  throw new Error(`no ${kind} with room beside it`);
}

/** Stands midway between two trees, facing across the line between them, with nothing else on the map. */
function between(sim: Sim): [MapNode, MapNode] {
  const trees = sim.area.nodes.filter((n) => NODES[n.kind].harvest === 'chop');
  for (const a of trees) {
    for (const b of trees) {
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      if (a.tile >= b.tile || d < 1.7 || d > 2.4) continue;
      if (!stand(sim, (a.x + b.x) / 2, (a.y + b.y) / 2, Math.atan2(b.y - a.y, b.x - a.x) + Math.PI / 2)) continue;
      clear(sim, (o) => o === a || o === b);
      if (pickTarget(sim)) return [a, b];
      sim.state.nodes = {};
    }
  }
  throw new Error('no two trees');
}

const drop = (sim: Sim, x: number, y: number, item: 'wood' | 'stone' | 'leaves' = 'wood') => sim.state.drops.push({ id: sim.id(), area: 'test', x, y, item, n: 1, delay: 0 });

/** A clear circle of level sand around the start, with one still Watcher. */
function watcherAt(sim: Sim, dx: number, dy: number) {
  const p = sim.state.player;
  const k = spawnKept(sim, 'watcher', p.x + dx, p.y + dy);
  Object.assign(k, { mode: 'recover', until: 99, t: 0 });
  return k;
}

describe('what the button chooses', () => {
  it('goes by priority, whatever is nearest: threat, loose item, crate', () => {
    const sim = peaceful();
    const p = sim.state.player;
    const crate = alone(sim, 'crate', 0.9, [0.4]);
    expect(pickTarget(sim)).toMatchObject({ verb: 'open', node: crate.tile });
    drop(sim, p.x + (p.x - crate.x) * 0.9, p.y + (p.y - crate.y) * 0.9);
    expect(pickTarget(sim)?.verb).toBe('pickup');
    const spot = [0, 1, 2, 3, 4, 5, 6, 7].map((i) => ({ x: Math.cos((i * Math.PI) / 4) * 1.7, y: Math.sin((i * Math.PI) / 4) * 1.7 })).find((o) => canHit(sim, sim.area, p, { x: p.x + o.x, y: p.y + o.y }))!;
    const k = watcherAt(sim, spot.x, spot.y);
    expect(pickTarget(sim)).toMatchObject({ verb: 'attack', foe: k });
    k.mode = 'down';
    expect(pickTarget(sim)?.verb).toBe('pickup');
  });

  it('opens a crate before it chops, mines or gathers what is nearer and straight ahead', () => {
    const sim = peaceful();
    const p = sim.state.player;
    add(p.pack, 14, 'stonePick', 1);
    const [a, b] = between(sim);
    p.facing = Math.atan2(a.y - p.y, a.x - p.x);
    p.x += (a.x - p.x) * 0.2;
    p.y += (a.y - p.y) * 0.2;
    // The map is shared by every game, so it is put back.
    const was = [a.kind, b.kind] as const;
    try {
      for (const kind of ['pine', 'boulder', 'fern', 'driftwood'] as const) {
        a.kind = kind;
        b.kind = was[1];
        expect(nodeOf(sim), kind).toBe(a.tile);
        b.kind = 'crate';
        expect(pickTarget(sim), kind).toMatchObject({ verb: 'open', node: b.tile });
      }
    } finally {
      [a.kind, b.kind] = was;
    }
  });

  it('takes the nearer of two trees, and turning toward the other one selects that', () => {
    const sim = peaceful();
    const [a, b] = between(sim);
    const p = sim.state.player;
    for (const n of [a, b, a]) {
      p.facing = Math.atan2(n.y - p.y, n.x - p.x);
      run(sim, 1 / 30);
      expect(nodeOf(sim)).toBe(n.tile);
    }
    const k = 0.25;
    p.aim = null;
    p.facing = Math.atan2(b.y - a.y, b.x - a.x) + Math.PI / 2;
    p.x += (b.x - p.x) * k;
    p.y += (b.y - p.y) * k;
    expect(nodeOf(sim)).toBe(b.tile);
  });

  it('does not offer a blow that cannot land: behind a trunk, or up or down a cliff', () => {
    const sim = peaceful();
    const p = sim.state.player;
    const tree = alone(sim, 'pine', 0.4);
    const ux = (tree.x - p.x) / Math.hypot(tree.x - p.x, tree.y - p.y);
    const uy = (tree.y - p.y) / Math.hypot(tree.x - p.x, tree.y - p.y);
    const k = watcherAt(sim, ux * 1.6, uy * 1.6);
    expect(pickTarget(sim)?.verb).toBe('chop');
    // The same distance without the tree.
    clear(sim);
    expect(pickTarget(sim)).toMatchObject({ verb: 'attack', foe: k });

    let cliffs = 0;
    const a = sim.area;
    for (let y = 8; y < 24; y++) {
      for (let x = 18; x < 40; x++) {
        const rise = heightAt(a, x + 1, y) - heightAt(a, x, y);
        if (Math.abs(rise) < 2 || !stand(sim, x + 0.5, y + 0.5)) continue;
        Object.assign(k, { x: x + 1.5, y: y + 0.5 });
        expect(pickTarget(sim), `cliff at ${x}, ${y}`).toBeNull();
        cliffs++;
      }
    }
    expect(cliffs).toBeGreaterThan(5);
  });

  it('aims a bow only with arrows, and only where an arrow would get to', () => {
    const sim = peaceful();
    const p = sim.state.player;
    // Low enough to see over, but not to shoot through.
    const tree = alone(sim, 'bush', 2.2);
    const d = Math.hypot(tree.x - p.x, tree.y - p.y);
    const k = watcherAt(sim, ((tree.x - p.x) / d) * 4, ((tree.y - p.y) / d) * 4);
    clear(sim);
    p.weapon = 'bow';
    p.pack.push({ item: 'bow', n: 1 });
    expect(pickTarget(sim)).toBeNull();
    add(p.pack, 14, 'arrow', 5);
    expect(pickTarget(sim)).toMatchObject({ verb: 'attack', foe: k });
    // It flies, and hits.
    expect(until(sim, 2, (s) => s.events.some((e) => e.type === 'keptHit'), (s) => ({ action: s.state.tick < 3 }))).toBeGreaterThan(0);
    Object.assign(k, { x: p.x + ((tree.x - p.x) / d) * 4, y: p.y + ((tree.y - p.y) / d) * 4, mode: 'recover', t: 0, until: 99 });
    delete sim.state.nodes.test![tree.tile];
    expect(pickTarget(sim)?.verb).not.toBe('attack');
  });

  it('reaches everything on the map that has standing room beside it, but not over a tall cliff', () => {
    const sim = peaceful();
    const a = sim.area;
    add(sim.state.player.pack, 14, 'stonePick', 1);
    const lost: number[] = [];
    for (const n of a.nodes) {
      let found = false;
      for (let i = 0; i < 16 && !found; i++) {
        const d = NODES[n.kind].radius + 0.7;
        found = stand(sim, n.x + Math.cos(i * 0.4) * d, n.y + Math.sin(i * 0.4) * d, i * 0.4 + Math.PI) && nodeOf(sim) === n.tile;
        const t = found ? null : pickTarget(sim);
        if (t) expect(Math.abs(heightAt(a, Math.floor(t.x), Math.floor(t.y)) - heightAt(a, Math.floor(sim.state.player.x), Math.floor(sim.state.player.y)))).toBeLessThanOrEqual(HARVEST.rise);
      }
      if (!found) lost.push(n.tile);
    }
    for (const tile of lost) {
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
        const [x, y] = [(tile % a.w) + dx, Math.floor(tile / a.w) + dy];
        expect(sim.paths.open(a, x, y) && Math.abs(heightAt(a, x, y) - a.height[tile]!) <= HARVEST.rise, `${tile} from ${x}, ${y}`).toBe(false);
      }
    }
    expect(lost.length).toBeLessThan(3);
  });
});

describe('what cannot be done', () => {
  const refusals = (sim: Sim) => sim.events.filter((e): e is SimEvent & { type: 'refused' } => e.type === 'refused').map((e) => e.why);

  it('leaves the button to the tree when the bag has no room for what lies there', () => {
    const sim = peaceful();
    const p = sim.state.player;
    const tree = alone(sim, 'pine');
    for (let i = 0; i < 14; i++) p.pack.push({ item: 'stone', n: 30 });
    drop(sim, p.x + (p.x - tree.x), p.y + (p.y - tree.y));
    expect(pickTarget(sim)).toMatchObject({ verb: 'chop' });
    expect(pickTarget(sim)?.obstacle).toBeUndefined();
    p.pack[3] = { item: 'wood', n: 29 };
    expect(pickTarget(sim)?.verb).toBe('pickup');
    p.pack[3] = { item: 'wood', n: 30 };
    clear(sim);
    expect(pickTarget(sim)).toMatchObject({ verb: 'pickup', obstacle: 'bagFull' });
    // The shortest tap says why.
    run(sim, 1 / 30, { action: true });
    expect(refusals(sim)).toEqual(['bagFull']);
    expect(sim.state.drops).toHaveLength(1);
  });

  it('asks for a pick instead of beating on rock with bare hands', () => {
    const sim = peaceful();
    const p = sim.state.player;
    const rock = alone(sim, 'boulder');
    expect(pickTarget(sim)).toMatchObject({ verb: 'mine', obstacle: 'noPick' });
    run(sim, 1 / 30, { action: true });
    expect(refusals(sim)).toEqual(['noPick']);
    expect(p.act).toBeNull();
    add(p.pack, 14, 'stonePick', 1);
    expect(pickTarget(sim)?.obstacle).toBeUndefined();
    expect(until(sim, 6, (s) => s.nodeOn(s.area, rock.tile) === null, () => ({ action: true }))).toBeGreaterThan(1);
  });
});

describe('under a thumb', () => {
  it('stays on one of two trees while the thumb trembles', () => {
    const sim = peaceful();
    const [a, b] = between(sim);
    const p = sim.state.player;
    const mid = Math.atan2(b.y - a.y, b.x - a.x) + Math.PI / 2;
    const seen = new Set<number | null>();
    for (let i = 0; i < 60; i++) {
      p.facing = mid + (i % 2 ? 0.25 : -0.25);
      run(sim, 1 / 30);
      seen.add(nodeOf(sim));
    }
    expect(seen.size).toBe(1);
    // It would have changed every time without a memory.
    const fresh = [0.25, -0.25].map((off) => {
      p.aim = null;
      p.facing = mid + off;
      return nodeOf(sim);
    });
    expect(new Set(fresh).size).toBe(2);
  });

  it('does not blink at the edge of reach', () => {
    const sim = peaceful();
    const tree = alone(sim, 'pine', HARVEST.reach - 0.02);
    const p = sim.state.player;
    const d = Math.hypot(p.x - tree.x, p.y - tree.y);
    const [ux, uy] = [(p.x - tree.x) / d, (p.y - tree.y) / d];
    run(sim, 1 / 30);
    const verbs = Array.from({ length: 30 }, (_, i) => {
      const at = d + (i % 2 ? 0.1 : -0.05);
      Object.assign(p, { x: tree.x + ux * at, y: tree.y + uy * at });
      run(sim, 1 / 30);
      return pickTarget(sim)?.verb;
    });
    expect(new Set(verbs)).toEqual(new Set(['chop']));
    Object.assign(p, { x: tree.x + ux * (d + 0.7), y: tree.y + uy * (d + 0.7) });
    expect(pickTarget(sim)).toBeNull();
  });

  it('keeps to the tree through a held chop, though another is nearer by now and wood lies about', () => {
    const sim = peaceful();
    const [a, b] = between(sim);
    const p = sim.state.player;
    add(p.pack, 14, 'stoneAxe', 1);
    p.facing = Math.atan2(a.y - p.y, a.x - p.x);
    const hits: number[] = [];
    until(sim, 9, (s) => {
      for (const e of s.events) if (e.type === 'nodeHit') hits.push(e.node);
      if (hits.length === 1 && !s.state.drops.length) drop(s, p.x + (p.y - a.y), p.y - (p.x - a.x));
      if (hits.length === 1) expect(nodeOf(s)).toBe(a.tile);
      return s.nodeOn(s.area, a.tile) === null;
      // Leaning on the stick toward the other tree.
    }, () => ({ action: true, move: { x: (b.x - a.x) * 0.3, y: (b.y - a.y) * 0.3 } }));
    expect(new Set(hits)).toEqual(new Set([a.tile]));
    expect(hits.length).toBeGreaterThan(2);
    // Only now the loose wood.
    run(sim, 0.5, { action: true });
    expect(count(p.pack, 'wood')).toBeGreaterThan(0);
  });

  it('breaks off a held chop for a threat, and does not go back to chopping when the enemy hops away', () => {
    const sim = peaceful();
    const p = sim.state.player;
    const tree = alone(sim, 'pine');
    run(sim, 0.3, { action: true });
    expect(p.act?.kind).toBe('chop');
    const k = watcherAt(sim, (p.x - tree.x) * 1.2, (p.y - tree.y) * 1.2);
    k.hp = 1e6;
    expect(pickTarget(sim)?.verb).toBe('attack');
    expect(until(sim, 1, (s) => s.events.some((e) => e.type === 'keptHit'), () => ({ action: true }))).toBeGreaterThan(0);
    sim.state.kept.length = 0;
    until(sim, 1, () => p.act === null, () => ({ action: true }));
    const chops: string[] = [];
    run(sim, 1.5, (s) => {
      chops.push(...s.events.map((e) => e.type).filter((t) => t === 'nodeHit' || t === 'swing'));
      return { action: true };
    });
    expect(chops).toEqual([]);
    // The button says so, and a new press starts on the tree.
    expect(pickTarget(sim)).toBeNull();
    run(sim, 1 / 30);
    expect(pickTarget(sim)?.verb).toBe('chop');
    run(sim, 0.4, { action: true });
    expect(p.act?.kind).toBe('chop');
  });

  it('does exactly what it showed, all the time', () => {
    let acts = 0;
    for (let seed = 0; seed < 12; seed++) {
      const sim = newGame({ seed });
      const p = sim.state.player;
      const next = scriptedInputs(seed + 50);
      add(p.pack, 14, 'stoneAxe', 1);
      for (let i = 0; i < 2400 && !p.defeated; i++) {
        p.hp = 100;
        const shown = pickTarget(sim);
        const free = !p.act && !p.dodge;
        const held = p.striking;
        const input = { ...next(), dodge: false };
        // Letting go after a blow frees the button in the same tick, which the picture cannot know yet.
        if (held && !input.action) {
          sim.step(input);
          continue;
        }
        // It is the same object that the tick counts down.
        const landing = shown?.verb === 'pickup' && shown.drop.delay > 0;
        sim.step(input);
        if (!free || !input.action) continue;
        acts++;
        const act = p.act as typeof p.act;
        if (!shown) expect(act).toBeNull();
        else if (shown.obstacle) expect(sim.events).toContainEqual({ type: 'refused', why: shown.obstacle });
        else if (landing) expect(act).toBeNull();
        else if (shown.verb === 'pickup') expect(sim.events.some((e) => e.type === 'pickup' && e.item === shown.drop.item)).toBe(true);
        else if (act) {
          expect(act.kind).toBe(shown.verb);
          if ('node' in act && 'node' in shown) expect(act.node).toBe(shown.node);
        }
        else expect(sim.events.some((e) => e.type === 'playerHurt')).toBe(true);
      }
    }
    expect(acts).toBeGreaterThan(300);
  });

  it('is remembered in the save, as a name and not as a copy', () => {
    const sim = peaceful();
    const tree = alone(sim, 'pine');
    run(sim, 1 / 30);
    expect(sim.state.player.aim).toEqual({ on: 'node', id: tree.tile });
    expect(aimAt(pickTarget(sim))).toEqual(sim.state.player.aim);
  });
});

describe('trees and crates', () => {
  it('gives wood that can all be picked up by holding the button where the player stands', () => {
    // Wood lands somewhere else every time.
    for (let seed = 0; seed < 40; seed++) {
      const kind = seed % 2 ? 'pine' : 'birch';
      const sim = newGame({ seed, peaceful: true });
      const p = sim.state.player;
      const tree = alone(sim, kind);
      add(p.pack, 14, 'stoneAxe', 1);
      let hits = 0;
      until(sim, 12, (s) => {
        hits += s.events.filter((e) => e.type === 'nodeHit').length;
        return s.nodeOn(s.area, tree.tile) === null;
      }, () => ({ action: true }));
      expect(hits).toBe(Math.ceil(NODES[kind].hp / 20));
      expect(sim.state.drops.length).toBeGreaterThan(0);
      run(sim, 1.2, { action: true });
      expect(count(p.pack, 'wood')).toBeGreaterThanOrEqual(3);
      expect(sim.state.drops).toHaveLength(0);
    }
  });

  it('gives the wood of every tree in the forest to a thumb that stays down, before the next tree', () => {
    const ref = peaceful();
    const trees = ref.area.nodes.filter((n) => NODES[n.kind].harvest === 'chop');
    const next = (sim: Sim, n: MapNode) =>
      trees.some((o) => o !== n && Math.hypot(o.x - sim.state.player.x, o.y - sim.state.player.y) - NODES[o.kind].radius < HARVEST.reach);
    let tried = 0;
    for (const axe of [false, true]) {
      for (const n of trees) {
        const sim = newGame({ seed: n.tile, peaceful: true });
        const p = sim.state.player;
        // At arm's length, where wood on the far side of the trunk would be out of reach.
        const d = NODES[n.kind].radius + (n.tile % 2 ? 0.65 : HARVEST.reach - 0.1);
        const from = Array.from({ length: 16 }, (_, i) => (i * Math.PI) / 8).find((ang) => stand(sim, n.x + Math.cos(ang) * d, n.y + Math.sin(ang) * d, ang + Math.PI) && nodeOf(sim) === n.tile && next(sim, n));
        if (from === undefined) continue;
        tried++;
        if (axe) add(p.pack, 14, 'stoneAxe', 1);
        expect(until(sim, 25, (s) => s.nodeOn(s.area, n.tile) === null, () => ({ action: true })), `${n.tile}`).toBeGreaterThan(0);
        // The button says so while the trunk is still on its way down.
        expect(pickTarget(sim), `${n.tile}`).toMatchObject({ verb: 'pickup' });
        const s = until(sim, HARVEST.woodDelay + 0.5, (o) => !o.state.drops.length, () => ({ action: true }));
        // All of it, but not before it is down.
        expect(s, `${n.tile}`).toBeGreaterThan(HARVEST.woodDelay - 0.1);
        expect(count(p.pack, 'wood')).toBeGreaterThanOrEqual(3);
        // Then the next one, perhaps after a fern that is closer.
        expect(until(sim, 5, (o) => o.events.some((e) => e.type === 'nodeHit'), () => ({ action: true })), `${n.tile}`).toBeGreaterThan(0);
      }
    }
    expect(tried).toBeGreaterThan(120);
  });

  it('opens a crate in one go, shows that at once, and hands over what was in it', () => {
    const sim = peaceful();
    const p = sim.state.player;
    const crate = alone(sim, 'crate', 0.7, [0.4]);
    run(sim, 1 / 30, { action: true });
    expect(sim.events).toContainEqual(expect.objectContaining({ type: 'rummage', node: crate.tile, kind: 'crate' }));
    expect(until(sim, 2, (s) => s.events.some((e) => e.type === 'nodeGone'), () => ({ action: true }))).toBeCloseTo(HARVEST.openTime, 1);
    run(sim, 0.6, { action: true });
    expect(count(p.pack, 'scrap')).toBeGreaterThanOrEqual(2);
  });
});
