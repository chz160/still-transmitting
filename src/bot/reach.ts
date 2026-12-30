import { ITEMS, type ItemId } from '../data/items.ts';
import { NODES } from '../data/nodes.ts';
import type { Barrier } from '../data/places.ts';
import type { Point } from '../sim/path.ts';
import type { Sim } from '../sim/sim.ts';
import { G, type Area } from '../sim/world/area.ts';

/**
 * Where somebody can get to on a map, worked out from its ground and from what is open in the state, for whoever checks the game. It shares nothing with how the game itself decides that
 * (`bareReach` in `sim/systems/remains.ts`, `Paths`), so a mistake there cannot hide here.
 */

const OPENS = new Map((Object.keys(ITEMS) as ItemId[]).flatMap((id) => (ITEMS[id].tool?.clears ? [[ITEMS[id].tool.clears, id] as const] : [])));
/** Whether somebody who has these gets past it. */
export const opens = (keys: ReadonlySet<ItemId>, by: Barrier): boolean => keys.has(OPENS.get(by)!);

/**
 * 1 for every tile that can be walked to with some key gear. A door needs none, a tree or a boulder is left where it is. What is built can be taken down with bare hands, so it is only in
 * the way if `built` says so.
 */
export function reachOf(sim: Sim, a: Area, from: Point, keys: ReadonlySet<ItemId>, built = false): Uint8Array {
  const out = new Uint8Array(a.w * a.h);
  const todo = [Math.floor(from.y) * a.w + Math.floor(from.x)];
  out[todo[0]!] = 1;
  while (todo.length) {
    const t = todo.pop()!;
    const x = t % a.w;
    for (const o of [x > 0 ? t - 1 : t, x < a.w - 1 ? t + 1 : t, t - a.w, t + a.w]) {
      if (o < 0 || o >= out.length || out[o] || a.ground[o] === G.wall || a.ground[o] === G.deep || a.solid[o] || Math.abs(a.height[o]! - a.height[t]!) > 1) continue;
      if (built && sim.base.blocks(a, o, 'player')) continue;
      const n = sim.nodeOn(a, o);
      const def = n && NODES[n.kind];
      if (def && def.radius > 0 && def.harvest !== 'force' && !(def.barrier && opens(keys, def.barrier))) continue;
      out[o] = 1;
      todo.push(o);
    }
  }
  return out;
}

/** Whether a hand gets to a tile from where somebody can walk: from that tile, or over one of its sides, if no cliff is in between. Over a corner there may be two walls. */
export function atHandFrom(a: Area, reach: Uint8Array, { x, y }: Point): boolean {
  const t = Math.floor(y) * a.w + Math.floor(x);
  return reach[t] === 1 || [t - 1, t + 1, t - a.w, t + a.w].some((o) => reach[o] === 1 && Math.abs(a.height[o]! - a.height[t]!) <= 1);
}
