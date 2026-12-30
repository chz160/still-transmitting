import { CAVES } from '../../data/caves.ts';
import { ITEM_IDS, ITEMS, type ItemId } from '../../data/items.ts';
import type { CaveId } from '../../data/places.ts';
import type { Point } from '../path.ts';
import type { Sim } from '../sim.ts';
import type { AreaId } from '../types.ts';
import { getArea } from '../world/world.ts';
import { middleOf } from './structures.ts';

/**
 * Where everything is that it takes to finish. None of it is ever destroyed, looted or thrown away (GAME_DESIGN section 7, rule 8), so for each of these there is always an answer. #31 holds
 * the whole game to that.
 */

export const REQUIRED: readonly ItemId[] = ITEM_IDS.filter((id) => ITEMS[id].required);

export interface Whereabouts extends Point {
  /**
   * `bag`: the player has it. `heap`: beside the remains of somebody, or thrown down in the cell. `box`: in a storage box, of a base or of a ruin. `loose`: it lies about. `source`: it lies
   * where the cave has had it from the beginning, whether or not somebody has been there yet.
   */
  in: 'bag' | 'heap' | 'box' | 'loose' | 'source';
  area: AreaId;
  /** Of the heap, the box or the loose thing. */
  id?: number;
}

/** The place in a cave where a thing lies from the beginning. */
export function sourceOf(item: ItemId): (Point & { area: CaveId }) | null {
  for (const area of Object.keys(CAVES) as CaveId[]) {
    const at = getArea(area).cave!.gear.find((g) => g.item === item);
    if (at) return { area, x: at.x, y: at.y };
  }
  return null;
}

/** Every place that a thing is in now, once for each of it. One place for each of `REQUIRED` in a game that is as it should be. */
export function whereabouts(sim: Sim, item: ItemId): Whereabouts[] {
  const { caves, drops, packs, player: p, structures } = sim.state;
  const source = sourceOf(item);
  const holds = (pack: readonly { item: ItemId }[]) => pack.some((o) => o.item === item);
  const out: Whereabouts[] = [];
  if (holds(p.pack)) out.push({ in: 'bag', area: p.area, x: p.x, y: p.y });
  for (const k of packs) if (holds(k.pack)) out.push({ in: 'heap', area: k.area, x: k.x, y: k.y, id: k.id });
  for (const s of structures) if (holds(s.box ?? [])) out.push({ in: 'box', area: s.area, ...middleOf(s), id: s.id });
  for (const d of drops) {
    if (d.item !== item) continue;
    const home = source?.area === d.area && Math.hypot(d.x - source.x, d.y - source.y) < 0.1;
    out.push({ in: home ? 'source' : 'loose', area: d.area, x: d.x, y: d.y, id: d.id });
  }
  // It is laid out when somebody first comes there.
  if (source && !caves[source.area]?.laid.includes(item)) out.push({ in: 'source', ...source });
  return out;
}

/** Puts a thing back to where it came from, as it lay there at first. */
export function backToSource(sim: Sim, item: ItemId): void {
  const source = sourceOf(item);
  // One that was never laid out there still will be, when somebody first comes. And whatever comes from nowhere has not been in the game.
  if (source && sim.state.caves[source.area]?.laid.includes(item)) sim.state.drops.push({ id: sim.id(), ...source, item, n: 1, delay: 0 });
}
