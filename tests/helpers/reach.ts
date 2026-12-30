import { ITEMS, type ItemId } from '../../src/data/items.ts';
import { KEY_GEAR } from '../../src/bot/keygear.ts';
import { opens, reachOf } from '../../src/bot/reach.ts';
import { PLACES, type CaveId } from '../../src/data/places.ts';
import type { Sim } from '../../src/sim/sim.ts';
import type { Area } from '../../src/sim/world/area.ts';
import { getArea } from '../../src/sim/world/world.ts';

/** Where somebody can get to in a game, worked out from the maps and from what is open in its state, without a single step. */

export const CAVE_IDS: readonly CaveId[] = ['tidewell', 'rootcellar', 'sump', 'choir'];
export { KEY_GEAR };

/** Every tile of a map that can be walked to with some key gear. */
export const flood = (sim: Sim, a: Area, from: { x: number; y: number }, keys: ReadonlySet<ItemId>): Set<number> => {
  const reach = reachOf(sim, a, from, keys);
  return new Set([...reach.keys()].filter((t) => reach[t]));
};
const near = (a: Area, all: ReadonlySet<number>, { x, y }: { x: number; y: number }) => [-1, 0, 1].some((dy) => [-1, 0, 1].some((dx) => all.has((Math.floor(y) + dy) * a.w + Math.floor(x) + dx)));

/** The mouths of the caves are a walk away from each other, whatever grows there (`barriers.test.ts` walks it once). */
export interface Reached {
  keys: Set<ItemId>;
  /** In the order in which they were found. */
  order: ItemId[][];
  tiles: Partial<Record<CaveId, Set<number>>>;
}

/** Gathers key gear and goes wherever that leads, until nothing new comes of it. `not` is what it never picks up. */
export function explore(sim: Sim, not: readonly ItemId[] = []): Reached {
  const { player: p, drops, packs, structures, nodes } = sim.state;
  const keys = new Set(p.pack.map((s) => s.item).filter((id) => ITEMS[id].required && !not.includes(id)));
  for (const s of structures) for (const o of s.box ?? []) if (ITEMS[o.item].required) keys.add(o.item);
  const out: Reached = { keys, order: [], tiles: {} };
  const laid = (id: CaveId) => sim.state.caves[id]?.laid ?? [];
  // Whoever is in a cave has to get out of it first. Somebody behind a barrier with nothing to open it is stuck there.
  let free = p.area === 'island' || p.area === 'test';
  for (;;) {
    const found = new Set<ItemId>();
    const was = free;
    const take = (item: ItemId) => ITEMS[item].required && !keys.has(item) && !not.includes(item) && found.add(item);
    for (const d of drops) if (d.area === 'island') take(d.item);
    for (const id of CAVE_IDS) {
      const a = getArea(id);
      const mouth = getArea('island').places.find((o) => o.id === id)!;
      const by = PLACES[id].cave!;
      const shut = by !== 'open' && !opens(keys, by) && !(mouth.shut !== undefined && nodes.island?.[mouth.shut]?.cleared) && !packs.some((k) => k.area === id)
        // Spores let whoever has left key gear in there come back for it.
        && !(by === 'spores' && drops.some((d) => d.area === id && ITEMS[d.item].required && !a.cave!.gear.some((g) => g.item === d.item)));
      const inside = p.area === id;
      if (!inside && (shut || !free)) continue;
      const all = flood(sim, a, inside && !free ? p : a.spawn, keys);
      out.tiles[id] = all;
      if (inside && near(a, all, a.spawn)) free = true;
      for (const { item, x, y } of a.cave!.gear) if (!laid(id).includes(item) && near(a, all, { x, y })) take(item);
      for (const d of drops) if (d.area === id && near(a, all, d)) take(d.item);
      for (const k of packs) if (k.area === id && near(a, all, k)) k.pack.forEach((s) => take(s.item));
    }
    // Out of there now, so the others are open to them as well.
    if (!found.size && free !== was) continue;
    if (!found.size) return out;
    out.order.push([...found].sort());
    found.forEach((item) => keys.add(item));
  }
}

/** Whether the last room of the Choir can still be got to, from here, by anybody. */
export function finishes(sim: Sim): boolean {
  const a = getArea('choir');
  const { tiles } = explore(sim);
  const last = [...a.cave!.rooms.keys()].filter((t) => a.cave!.rooms[t] === 1 << 5 && !a.solid[t]);
  return last.length > 0 && last.every((t) => tiles.choir?.has(t));
}
