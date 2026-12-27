import { describe, expect, it } from 'vitest';
import { NODES } from '../../src/data/nodes.ts';
import { newGame } from '../../src/sim/newGame.ts';
import { add, count } from '../../src/sim/pack.ts';
import type { Sim } from '../../src/sim/sim.ts';
import { pickTarget } from '../../src/sim/systems/context.ts';
import { spawnKept } from '../../src/sim/systems/kept.ts';
import { canHit } from '../../src/sim/systems/keptMove.ts';
import { run, until } from '../helpers/inputs.ts';

/** Stands the player next to the first reachable node of a kind. */
function beside(sim: Sim, kind: keyof typeof NODES): number {
  const p = sim.state.player;
  for (const n of sim.area.nodes.filter((x) => x.kind === kind)) {
    for (const [dx, dy] of [[0, 1], [1, 0], [0, -1], [-1, 0]] as const) {
      if (!sim.paths.open(sim.area, Math.floor(n.x + dx), Math.floor(n.y + dy))) continue;
      p.x = p.prevX = Math.floor(n.x + dx) + 0.5;
      p.y = p.prevY = Math.floor(n.y + dy) + 0.5;
      p.facing = Math.atan2(n.y - p.y, n.x - p.x);
      const t = pickTarget(sim);
      if (t && 'node' in t && t.node === n.tile) return n.tile;
    }
  }
  throw new Error(`no free ${kind}`);
}

describe('harvesting', () => {
  it('takes five axe hits to fell a pine, then drops wood that can be collected', () => {
    const sim = newGame({ seed: 1, peaceful: true });
    add(sim.state.player.pack, 14, 'stoneAxe', 1);
    const tile = beside(sim, 'pine');
    let hits = 0;
    const s = until(sim, 10, (x) => {
      hits += x.events.filter((e) => e.type === 'nodeHit').length;
      return x.events.some((e) => e.type === 'nodeGone');
    }, () => ({ action: true }));
    expect(s).toBeGreaterThan(0);
    expect(hits).toBe(5);
    expect(sim.nodeOn(sim.area, tile)).toBeNull();
    until(sim, 5, (x) => count(x.state.player.pack, 'wood') >= 4, (x) => {
      const t = pickTarget(x);
      return { action: t?.verb === 'pickup' };
    });
    expect(count(sim.state.player.pack, 'wood')).toBeGreaterThanOrEqual(4);
  });

  it('gathers small things in one action and grows them back', () => {
    const sim = newGame({ seed: 1, peaceful: true });
    const tile = beside(sim, 'fern');
    until(sim, 2, (x) => x.events.some((e) => e.type === 'nodeGone'), () => ({ action: true }));
    expect(sim.nodeOn(sim.area, tile)).toBeNull();
    sim.state.tick += 480 * 30 * 2;
    sim.state.player.x += 3;
    run(sim, 1.1);
    expect(sim.nodeOn(sim.area, tile)).not.toBeNull();
  });

  it('puts threats before pickups before harvesting', () => {
    const sim = newGame({ seed: 1, peaceful: true });
    const p = sim.state.player;
    beside(sim, 'pine');
    expect(pickTarget(sim)?.verb).toBe('chop');
    sim.state.drops.push({ id: 90, area: 'test', x: p.x, y: p.y + 1.2, item: 'wood', n: 1, delay: 0 });
    expect(pickTarget(sim)?.verb).toBe('pickup');
    const free = [0, 1, 2, 3].map((i) => ({ x: p.x + Math.cos((i * Math.PI) / 2) * 1.2, y: p.y + Math.sin((i * Math.PI) / 2) * 1.2 })).find((at) => canHit(sim, sim.area, p, at))!;
    spawnKept(sim, 'watcher', free.x, free.y);
    expect(pickTarget(sim)?.verb).toBe('attack');
  });

  it('leaves items on the ground when the pack is full', () => {
    const sim = newGame({ seed: 1, peaceful: true });
    const p = sim.state.player;
    for (let i = 0; i < 14; i++) p.pack.push({ item: 'stone', n: 30 });
    sim.state.drops.push({ id: 90, area: 'test', x: p.x, y: p.y, item: 'wood', n: 3, delay: 0 });
    run(sim, 0.5);
    expect(sim.state.drops).toHaveLength(1);
  });
});

it('keeps the wear of a dropped torch', () => {
  const sim = newGame({ seed: 1, peaceful: true });
  const p = sim.state.player;
  p.pack.push({ item: 'torch', n: 1, wear: 10 });
  run(sim, 1 / 30, { commands: [{ type: 'drop', item: 'torch', count: 1 }] });
  expect(p.pack).toHaveLength(0);
  run(sim, 2, { action: true });
  expect(p.pack[0]).toEqual({ item: 'torch', n: 1, wear: 10 });
  p.pack.push({ item: 'torch', n: 1, wear: 50 });
  run(sim, 1 / 30, { commands: [{ type: 'drop', item: 'torch', count: 2 }] });
  expect(sim.state.drops.map((d) => d.wear).sort()).toEqual([10, 50]);
});
