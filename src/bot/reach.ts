import { ITEMS, type ItemId } from '../data/items.ts';
import { NODES } from '../data/nodes.ts';
import type { Barrier } from '../data/places.ts';
import { STRUCTURES } from '../data/structures.ts';
import { HARVEST, PICKUP, PLAYER } from '../data/tuning.ts';
import type { Point } from '../sim/path.ts';
import type { Sim } from '../sim/sim.ts';
import { G, type Area } from '../sim/world/area.ts';

/**
 * Where somebody can get to on a map, worked out from its ground and from what is open in the state, for whoever checks the game. It shares nothing with how the game itself decides that
 * (`reachFrom` in `sim/systems/required.ts`, `Paths`), so a mistake there cannot hide here.
 */

const OPENS = new Map((Object.keys(ITEMS) as ItemId[]).flatMap((id) => (ITEMS[id].tool?.clears ? [[ITEMS[id].tool.clears, id] as const] : [])));
/** Whether somebody who has these gets past it. */
export const opens = (keys: ReadonlySet<ItemId>, by: Barrier): boolean => keys.has(OPENS.get(by)!);

/** Whether something finished shuts a tile to the player. It lets them through for as long as somebody is still inside it, but that is over in a moment and no way to anything. */
const walled = (sim: Sim, a: Area, tile: number): boolean => {
  const s = sim.base.at(a, tile);
  return s !== null && s.done && STRUCTURES[s.kind].blocks === 'all';
};

/**
 * 1 for every tile that can be walked to with some key gear. A door needs none. `stands` is what somebody leaves as it is on the way: `all`, or only what has `grown` there, because what is built
 * can be taken down with bare hands, or `nothing`, because whoever has time can fell the tree as well and make a pick for the boulder.
 */
export function reachOf(sim: Sim, a: Area, from: Point, keys: ReadonlySet<ItemId>, stands: 'all' | 'grown' | 'nothing' = 'grown'): Uint8Array {
  const out = new Uint8Array(a.w * a.h);
  const todo = [Math.floor(from.y) * a.w + Math.floor(from.x)];
  out[todo[0]!] = 1;
  while (todo.length) {
    const t = todo.pop()!;
    const x = t % a.w;
    for (const o of [x > 0 ? t - 1 : t, x < a.w - 1 ? t + 1 : t, t - a.w, t + a.w]) {
      if (o < 0 || o >= out.length || out[o] || a.ground[o] === G.wall || a.ground[o] === G.deep || a.solid[o] || Math.abs(a.height[o]! - a.height[t]!) > 1) continue;
      if (stands === 'all' && walled(sim, a, o)) continue;
      const n = sim.nodeOn(a, o);
      const def = n && NODES[n.kind];
      if (def?.barrier ? !opens(keys, def.barrier) : stands !== 'nothing' && def && def.radius > 0 && def.harvest !== 'force') continue;
      out[o] = 1;
      todo.push(o);
    }
  }
  return out;
}

/** How far apart the game looks along the way of a hand. Looking closer would see corners of rock that it lets a hand past. */
const STEP = 0.25;
/** Where somebody may stand on a tile, from one side to the other. */
const SPOTS = [0, 0.25, 0.5, 0.75, 1];

/**
 * Whether the hand gets over spores to something that lies on the ground: those stop a body and nothing else. It is as if somebody stood in different spots right before them and pressed the
 * button. Rock and cliffs are in the way of the hand, open floor is not, wherever the line goes. What is built is left out, as `reachOf` does.
 */
export function overSpores(sim: Sim, a: Area, reach: Uint8Array, o: Point): boolean {
  const passes = (from: Point): boolean => {
    const far = Math.hypot(o.x - from.x, o.y - from.y);
    if (far >= PICKUP.buttonRadius) return false;
    const steps = Math.ceil(far / STEP);
    const start = a.height[Math.floor(from.y) * a.w + Math.floor(from.x)]!;
    for (let i = 1; i <= steps; i++) {
      const t = Math.floor(from.y + ((o.y - from.y) * i) / steps) * a.w + Math.floor(from.x + ((o.x - from.x) * i) / steps);
      if (a.ground[t] === G.wall || a.solid[t] === 2 || Math.abs(a.height[t]! - start) > HARVEST.rise) return false;
    }
    return true;
  };
  return a.nodes.some((n) => n.kind === 'spores' && sim.nodeOn(a, n.tile) !== null && [n.tile - 1, n.tile + 1, n.tile - a.w, n.tile + a.w].some((t) => {
    if (!reach[t]) return false;
    // The nearest spot of that tile is not always the best one: from the other side of a narrow gap one gets around its corner.
    const spots = (v: number, tile: number) => {
      const [low, high] = [tile + PLAYER.radius, tile + 1 - PLAYER.radius];
      return [Math.max(low, Math.min(high, v)), ...SPOTS.map((k) => low + (high - low) * k)];
    };
    return spots(o.x, t % a.w).some((x) => spots(o.y, Math.floor(t / a.w)).some((y) => passes({ x, y })));
  }));
}

/** Whether a hand gets to a tile from where somebody can walk: from that tile, or over one of its sides, if no cliff is in between. Over a corner there may be two walls. */
export function atHandFrom(a: Area, reach: Uint8Array, { x, y }: Point): boolean {
  const t = Math.floor(y) * a.w + Math.floor(x);
  return reach[t] === 1 || [t - 1, t + 1, t - a.w, t + a.w].some((o) => reach[o] === 1 && Math.abs(a.height[o]! - a.height[t]!) <= 1);
}
