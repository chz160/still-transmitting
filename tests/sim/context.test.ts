import { describe, expect, it } from 'vitest';
import { ITEMS, WEAPON_IDS } from '../../src/data/items.ts';
import { NODES, type NodeKind } from '../../src/data/nodes.ts';
import { COMBAT, HARVEST, PLAYER } from '../../src/data/tuning.ts';
import { canStand, obstacleDepth } from '../../src/sim/move.ts';
import { newGame } from '../../src/sim/newGame.ts';
import { add, count } from '../../src/sim/pack.ts';
import { Rng } from '../../src/sim/rng.ts';
import type { Sim } from '../../src/sim/sim.ts';
import { aimAt, pickTarget, weaponStats } from '../../src/sim/systems/context.ts';
import { spawnKept } from '../../src/sim/systems/kept.ts';
import { canHit, fits } from '../../src/sim/systems/keptMove.ts';
import type { Kept, SimEvent } from '../../src/sim/types.ts';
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
    // Down but alive: after what lies on the ground, before the crate. Dead: nothing more to do.
    sim.state.drops = [];
    expect(pickTarget(sim)).toMatchObject({ verb: 'attack', foe: k });
    k.dead = true;
    expect(pickTarget(sim)).toMatchObject({ verb: 'open', node: crate.tile });
  });

  it('offers no arrow for one that is down, because arrows fly over it', () => {
    const sim = peaceful();
    const p = sim.state.player;
    clear(sim);
    add(p.pack, 14, 'bow', 1);
    add(p.pack, 14, 'arrow', 1);
    p.weapon = 'bow';
    const k = watcherAt(sim, 1.7, 0);
    expect(pickTarget(sim)).toMatchObject({ verb: 'attack', foe: k });
    k.mode = 'down';
    expect(pickTarget(sim)?.verb).not.toBe('attack');
    // Without arrows it is fists, and they reach it.
    p.pack = p.pack.filter((s) => s.item !== 'arrow');
    expect(pickTarget(sim)).toMatchObject({ verb: 'attack', foe: k });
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

describe('Attack', () => {
  const MELEE = [null, ...WEAPON_IDS.filter((id) => !ITEMS[id].tool!.ranged)];
  const still = (k: Kept) => Object.assign(k, { mode: 'recover', t: 0, until: 99, vx: 0, vy: 0, hp: 45 });
  /** One tap, with the stick held as it was. Whether the blow landed. */
  const lands = (sim: Sim, k: Kept, move: { x: number; y: number }) =>
    until(sim, 1, (s) => s.events.some((e) => e.type === 'keptHit' && e.id === k.id), (s) => (still(k), { move, action: s.state.player.act === null && !s.state.player.striking })) >= 0;

  it.each(MELEE)('with %s lights up only where the first blow lands, however the player moves', (weapon) => {
    const from: Record<string, number> = {};
    for (const [name, speed] of [['standing', 0], ['walking up', 0.8], ['running up', 1], ['walking away', -0.8], ['running away', -1]] as const) {
      let farthest = 0;
      for (let far = 1; far < 4.5; far += 0.03) {
        const sim = peaceful();
        clear(sim);
        const p = sim.state.player;
        p.weapon = weapon;
        if (weapon) add(p.pack, 14, weapon, 1);
        const k = watcherAt(sim, speed ? 6 : far, 0);
        p.facing = 0;
        const move = { x: speed, y: 0 };
        if (speed > 0) until(sim, 3, () => k.x - p.x <= far, () => (still(k), { move }));
        if (speed < 0) {
          run(sim, 0.4, { move });
          k.x = p.x + far;
        }
        const d = k.x - p.x;
        const lit = pickTarget(sim)?.verb === 'attack';
        // Never dark while a blow would land without so much as a step.
        if (d < weaponStats(weapon).reach) expect(lit, `${name}, ${d.toFixed(2)} m`).toBe(true);
        if (!lit) continue;
        farthest = Math.max(farthest, d);
        expect(lands(sim, k, move), `${name}, ${d.toFixed(2)} m`).toBe(true);
      }
      from[name] = +(farthest - weaponStats(weapon).reach).toFixed(2);
    }
    console.log(`${weapon ?? 'bare hands'}: lit up to this far beyond its reach`, JSON.stringify(from));
    // Someone who comes closer sees it well before they are in the Kept's own reach.
    expect(Math.min(...Object.values(from))).toBeGreaterThan(0.7);
  });

  it('keeps that promise all over the map, beside trees, rocks, ledges and water', () => {
    const r = Rng.seeded(62);
    let lit = 0;
    let inWay = 0;
    for (let n = 0; n < 12_000; n++) {
      const sim = newGame({ seed: n, peaceful: true });
      const p = sim.state.player;
      if (!stand(sim, r.range(4, 52), r.range(4, 52), r.range(-Math.PI, Math.PI))) continue;
      p.weapon = r.pick(MELEE);
      if (p.weapon) add(p.pack, 14, p.weapon, 1);
      const ang = r.range(-Math.PI, Math.PI);
      const d = r.range(0.7, 3.6);
      const at = { x: p.x + Math.cos(ang) * d, y: p.y + Math.sin(ang) * d };
      if (!fits(sim, sim.area, at, 0.32)) continue;
      const k = watcherAt(sim, at.x - p.x, at.y - p.y);
      const tilt = r.pick([0, 0.4, 0.8, 1]);
      const way = r.range(-Math.PI, Math.PI);
      const move = { x: Math.cos(way) * tilt, y: Math.sin(way) * tilt };
      run(sim, r.range(0, 0.5), () => (still(k), { move }));
      // Never dark while a blow would land from where the player stands, whatever would be in the way of a step.
      const near = Math.hypot(k.x - p.x, k.y - p.y) <= weaponStats(p.weapon).reach + COMBAT.touch && canHit(sim, sim.area, p, k);
      if (pickTarget(sim)?.verb !== 'attack') {
        expect(near, `${n}`).toBe(false);
        if (canHit(sim, sim.area, p, k) && Math.hypot(k.x - p.x, k.y - p.y) < weaponStats(p.weapon).reach + 0.9) inWay++;
        continue;
      }
      lit++;
      expect(lands(sim, k, move), `${n}: ${p.weapon} at ${p.x.toFixed(2)}, ${p.y.toFixed(2)}, foe at ${k.x.toFixed(2)}, ${k.y.toFixed(2)}`).toBe(true);
    }
    console.log(`${lit} blows, all landed; ${inWay} times something was in the way of the step`);
    expect(lit).toBeGreaterThan(1500);
    expect(inWay).toBeGreaterThan(2);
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

  it('says once that the bag is full when a held button moves on from the wood to the next tree', () => {
    for (const taps of [false, true]) {
      const sim = peaceful();
      const p = sim.state.player;
      const [a, b] = between(sim);
      add(p.pack, 14, 'stoneAxe', 1);
      while (p.pack.length < 14) p.pack.push({ item: 'stone', n: 30 });
      p.facing = Math.atan2(a.y - p.y, a.x - p.x);
      const said: { tick: number; why: string }[] = [];
      run(sim, 14, (s) => {
        said.push(...refusals(s).map((why) => ({ tick: s.state.tick, why })));
        // Both trees come down, and then the thumb is on nothing but what the bag has no room for.
        return { action: s.nodeOn(s.area, b.tile) !== null && (!taps || s.state.tick % 6 < 3) };
      });
      expect([sim.nodeOn(sim.area, a.tile), sim.nodeOn(sim.area, b.tile)]).toEqual([null, null]);
      expect(said.map((s) => s.why), taps ? 'tapping' : 'holding').toEqual(['bagFull']);
      expect(count(p.pack, 'wood')).toBe(0);
      // Somewhere else, wood that is left behind is worth another word.
      sim.state.nodes = {};
      sim.state.drops.length = 0;
      const c = alone(sim, 'birch');
      drop(sim, p.x + (p.x - c.x), p.y + (p.y - c.y));
      run(sim, 1 / 30, { action: true });
      expect(refusals(sim)).toEqual(['bagFull']);
      expect(p.act?.kind).toBe('chop');
    }
  });

  it('mentions the same heap again once the bag has had room for it', () => {
    const sim = peaceful();
    const p = sim.state.player;
    const tree = alone(sim, 'pine');
    for (let i = 0; i < 14; i++) p.pack.push({ item: 'stone', n: 30 });
    drop(sim, p.x + (p.x - tree.x), p.y + (p.y - tree.y));
    /** One stroke at the tree beside it. */
    const said = () => {
      run(sim, 1 / 30, { action: true });
      const n = refusals(sim).length;
      expect(p.act?.kind).toBe('chop');
      until(sim, 2, () => p.act === null);
      return n;
    };
    expect([said(), said()]).toEqual([1, 0]);
    // Something is dropped elsewhere, and something else takes its place.
    const last = p.pack.pop()!;
    run(sim, 1 / 30);
    p.pack.push(last);
    expect([said(), said()]).toEqual([1, 0]);
  });

  it('says so too when the bag takes only a part', () => {
    const sim = peaceful();
    const p = sim.state.player;
    const tree = alone(sim, 'pine');
    for (let i = 0; i < 13; i++) p.pack.push({ item: 'stone', n: 30 });
    p.pack.push({ item: 'wood', n: 28 });
    drop(sim, p.x + (p.x - tree.x) * 1.4, p.y + (p.y - tree.y) * 1.4);
    sim.state.drops[0]!.n = 5;
    let said = 0;
    run(sim, 3, (s) => ((said += refusals(s).length), { action: true }));
    expect([count(p.pack, 'wood'), sim.state.drops[0]!.n, said]).toEqual([30, 3, 1]);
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

  /** A tree that has just been felled by short taps, with its wood on the way down. */
  const felled = (seed: number) => {
    const sim = newGame({ seed, peaceful: true });
    add(sim.state.player.pack, 14, 'stoneAxe', 1);
    const tree = alone(sim, 'pine');
    until(sim, 12, (s) => s.nodeOn(s.area, tree.tile) === null, (s) => ({ action: s.state.player.act === null }));
    return { sim, p: sim.state.player, tree };
  };

  it('remembers a tap on wood that is still coming down, also when the player walks on', () => {
    for (const walks of [false, true]) {
      for (let seed = 0; seed < 10; seed++) {
        const { sim, p } = felled(seed);
        const falling = sim.state.drops.length;
        // While the last stroke is still being finished, and after it.
        run(sim, seed % 2 ? 0.4 : 0.1);
        expect(p.act === null).toBe(seed % 2 === 1);
        // One tap of a single tick for each thing that the button names, and then nothing more.
        for (let i = 0; i < falling; i++) {
          const t = pickTarget(sim);
          expect(t).toMatchObject({ verb: 'pickup' });
          expect(t?.noted, `tap ${i}`).toBeUndefined();
          run(sim, 1 / 30, { action: true });
          run(sim, 1 / 30);
        }
        // The button shows that they have all been noted, and so does not ask for more.
        expect(pickTarget(sim)).toMatchObject({ verb: 'pickup', noted: true });
        expect(count(p.pack, 'wood')).toBe(0);
        const s = until(sim, 1, (o) => !o.state.drops.length, () => (walks ? { move: { x: 0, y: 0.9 } } : {}));
        expect(s, `seed ${seed}`).toBeGreaterThan(0.1);
        expect(count(p.pack, 'wood')).toBeGreaterThanOrEqual(4);
      }
    }
  });

  it.each([['a dodge', { dodge: true }], ['eating', { quick: true }]] as const)('takes a tap on Pick up during %s, for wood in the air and on the ground', (_name, start) => {
    for (const lies of [false, true]) {
      let tried = 0;
      for (let wait = 0; wait < 8; wait++) {
        const { sim, p } = felled(3);
        add(p.pack, 14, 'berries', 1);
        p.quick = 'berries';
        until(sim, 1, () => p.act === null);
        // One piece, right beside the player and still there after the dodge begins.
        const [d] = sim.state.drops;
        sim.state.drops.splice(1);
        run(sim, 1 / 30, start);
        Object.assign(d!, { x: p.x + 1.2, y: p.y, delay: lies ? 0 : 0.8 });
        run(sim, wait / 30);
        if (pickTarget(sim)?.verb !== 'pickup') continue;
        const busy = p.act !== null || p.dodge !== null;
        if (busy) tried++;
        run(sim, 1 / 30, { action: true });
        const name = `${lies ? 'on the ground' : 'in the air'}, tick ${wait}${busy ? ', busy' : ''}`;
        if (!lies) expect(d!.wanted, name).toBe(true);
        run(sim, 1);
        expect(sim.state.drops, name).toHaveLength(0);
      }
      expect(tried).toBeGreaterThan(2);
    }
  });

  it('does not pick up what was not asked for, and says so if the bag has filled up by the time that it lands', () => {
    const { sim, p } = felled(3);
    // Nobody pressed since: it lies there.
    const lying = structuredClone(sim.state);
    run(sim, 1);
    expect(sim.state.drops.length).toBeGreaterThan(0);
    // Pressed for, but then something else takes the last place.
    Object.assign(sim.state, lying);
    expect(sim.state.player).not.toBe(p);
    run(sim, 1 / 30, { action: true });
    while (sim.state.player.pack.length < 14) sim.state.player.pack.push({ item: 'stone', n: 30 });
    let said = 0;
    run(sim, 1, (s) => ((said += s.events.filter((e) => e.type === 'refused').length), {}));
    expect(said).toBe(1);
    expect(count(sim.state.player.pack, 'wood')).toBe(0);
    expect(sim.state.drops.every((d) => !d.wanted)).toBe(true);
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
