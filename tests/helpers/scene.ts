import type { Page } from '@playwright/test';
import type { Target } from '../../src/sim/systems/context.ts';
import type { Kept } from '../../src/sim/types.ts';
import type { TestWindow } from './page.ts';

declare const window: Window & TestWindow;

/**
 * Finds the heaviest view on the map at the highest quality, looking from every second tile in all four directions, then adds the most that
 * play can put into it: a whole raid close by, a fight, falling trees, flying arrows, loot and as many particles as fit. A larger map takes a
 * wider `step`, or only one `region` of it.
 */
export async function worstScene(page: Page, where: { step: number; region?: number } = { step: 2 }) {
  return page.evaluate(({ step, region }) => {
    const { sim, engine } = window.__game;
    const gl = window.__gl;
    const p = sim.state.player;
    const area = sim.area;
    engine.settings.quality = 3;
    engine.applyQuality();
    // Nightfall, when the sun is lowest: long shadows bring in things from farther outside the picture.
    sim.state.tick = 289 * 30;
    const look = (x: number, y: number) => {
      p.x = p.prevX = x;
      p.y = p.prevY = y;
      // Terrain arrives one chunk a frame. The long time step lets the camera arrive at once.
      for (let i = 0; i < 10; i++) engine.render(1, 10, null);
      const { terrain } = engine as unknown as { terrain: { waiting: boolean } };
      while (terrain.waiting) engine.render(1, 10, null);
    };

    // Whatever trees grow there. On the test island those are pines first.
    const woody = new Set(region === undefined ? ['pine'] : ['pine', 'birch', 'paleTree', 'deadTree']);
    let best = { triangles: 0, x: 0, y: 0, turn: 0 };
    let views = 0;
    for (let y = 1; y < area.h; y += step) {
      for (let x = 1; x < area.w; x += step) {
        if (area.height[y * area.w + x]! < 1 || (region !== undefined && area.region[y * area.w + x] !== region)) continue;
        look(x + 0.5, y + 0.5);
        for (let turn = 0; turn < 4; turn++) {
          engine.render(1, 10, null);
          if (engine.stats.triangles > best.triangles) best = { triangles: engine.stats.triangles, x: x + 0.5, y: y + 0.5, turn };
          engine.rotate(1);
          views++;
        }
      }
    }
    look(best.x, best.y);
    for (let i = 0; i < best.turn; i++) engine.rotate(1);
    engine.render(1, 10, null);

    // GAME_DESIGN section 5: a raid is at most seven, with Breakers.
    const model = sim.state.kept[0]!;
    const types: Kept['type'][] = ['watcher', 'watcher', 'watcher', 'caller', 'breaker', 'breaker', 'watcher'];
    const modes: Kept['mode'][] = ['strike', 'charge', 'circle', 'circle', 'strike', 'recover', 'down'];
    sim.state.kept = types.map((type, i) => {
      const a = (i / types.length) * Math.PI * 2;
      const x = p.x + Math.cos(a) * 3;
      const y = p.y + Math.sin(a) * 3;
      return { ...model, id: 900 + i, type, mode: modes[i]!, t: 0.3, x, y, prevX: x, prevY: y, facing: a + Math.PI };
    });
    p.act = { kind: 'attack', t: 0.2, dur: 0.5, done: false, weapon: 'machete' };
    const items = ['wood', 'stone', 'fibre', 'leaves', 'scrap', 'arrow', 'rope', 'berries'] as const;
    sim.state.drops = Array.from({ length: 16 }, (_, i) => ({ id: 1000 + i, area: area.id, x: p.x + Math.cos(i * 2.4) * (1 + i * 0.25), y: p.y + Math.sin(i * 2.4) * (1 + i * 0.25), item: items[i % items.length]!, n: 1, delay: 0 }));
    sim.state.arrows = [0, 1].map((i) => ({ id: 1100 + i, area: area.id, x: p.x + 1, y: p.y + i, prevX: p.x + 0.5, prevY: p.y + i, vx: 18, vy: 0, left: 5, damage: 1 }));
    // Felled in the picture but still standing in the state, so that this frame has the trees twice.
    const near = area.nodes.filter((n) => woody.has(n.kind)).sort((a, b) => Math.hypot(a.x - p.x, a.y - p.y) - Math.hypot(b.x - p.x, b.y - p.y)).slice(0, 3);
    engine.onEvents(near.map((n) => ({ type: 'nodeGone' as const, node: n.tile, kind: n.kind, x: n.x, y: n.y, dx: 1, dy: 0 })));
    const target: Target = { verb: 'attack', foe: sim.state.kept[0]!, x: p.x, y: p.y };
    for (let i = 0; i < 12; i++) engine.render(1, 0.001, target);
    // Enough bursts to fill every particle slot.
    engine.onEvents(Array.from({ length: 40 }, () => ({ type: 'keptHit' as const, id: 900, x: p.x + 1, y: p.y, dx: 1, dy: 0, damage: 1, dead: true })));

    // The mark under an enemy is a few boxes. The line around a tree is that tree many times over.
    const tree = area.nodes.filter((n) => woody.has(n.kind) && !near.includes(n)).sort((a, b) => Math.hypot(a.x - p.x, a.y - p.y) - Math.hypot(b.x - p.x, b.y - p.y))[0]!;
    const [fight, chop] = ([target, { verb: 'chop', node: tree.tile, kind: tree.kind, x: tree.x, y: tree.y }] as Target[]).map((t) => {
      gl.calls = gl.triangles = 0;
      engine.render(1, 0.001, t);
      return { calls: gl.calls, triangles: gl.triangles, stats: { ...engine.stats } };
    });
    return { views, best, ...chop!, ring: chop!.triangles - fight!.triangles };
  }, where);
}
