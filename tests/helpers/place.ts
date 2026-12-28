import type { NodeKind } from '../../src/data/nodes.ts';
import type { Sim } from '../../src/sim/sim.ts';
import { pickTarget } from '../../src/sim/systems/context.ts';

/** Stands the player next to the first reachable node of a kind. */
export function beside(sim: Sim, kind: NodeKind): number {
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
