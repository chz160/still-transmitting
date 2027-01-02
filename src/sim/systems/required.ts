import { CAVES } from '../../data/caves.ts';
import { ITEM_IDS, ITEMS, type ItemId } from '../../data/items.ts';
import { NODES } from '../../data/nodes.ts';
import type { CaveId } from '../../data/places.ts';
import { GATES, STATION_IDS, STATIONS, STEPS } from '../../data/puzzles.ts';
import { PICKUP, PLAYER } from '../../data/tuning.ts';
import { keyTo } from '../pack.ts';
import type { Point } from '../path.ts';
import type { Sim } from '../sim.ts';
import type { AreaId, Stack } from '../types.ts';
import { solidGround, type Area } from '../world/area.ts';
import { getArea, mouthOf } from '../world/world.ts';
import { inArmsWay } from './context.ts';
import { gateOpen, leftFor } from './puzzles.ts';
import { middleOf, tilesAround } from './structures.ts';
import { leftInside, shutBy } from './ways.ts';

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

/** The place in a cave where a thing lies from the beginning. That is where it used to be in a game in which somebody had been near it there before it was moved: nobody is sent anywhere else for it then. */
export function sourceOf(sim: Pick<Sim, 'state'>, item: ItemId): (Point & { area: CaveId }) | null {
  for (const area of Object.keys(CAVES) as CaveId[]) {
    const at = getArea(area).cave!.gear.find((g) => g.item === item);
    if (!at) continue;
    const { x, y } = (sim.state.puzzles[area]?.open && at.before) || at;
    return { area, x, y };
  }
  return null;
}

/** Every place that a thing is in now, once for each of it. One place for each of `REQUIRED` in a game that is as it should be. */
export function whereabouts(sim: Sim, item: ItemId): Whereabouts[] {
  const { caves, drops, packs, player: p, structures } = sim.state;
  const source = sourceOf(sim, item);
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
  const source = sourceOf(sim, item);
  // One that was never laid out there still will be, when somebody first comes. And whatever comes from nowhere has not been in the game.
  if (source && sim.state.caves[source.area]?.laid.includes(item)) sim.state.drops.push({ id: sim.id(), ...source, item, n: 1, delay: 0 });
}

/**
 * 1 for every tile that can be walked to from a place with bare hands. The door of a cell can be broken with those. What grows or lies there and what is built is left where it is: somebody who
 * has just come ashore knows nothing of what is behind it. With `keys` it is for somebody who is alive and has this gear: they have time to fell a tree and to take down a wall, so only barriers count.
 */
export function reachFrom(sim: Sim, a: Area, from: Point, keys?: readonly Stack[]): Uint8Array {
  const { w, h, height } = a;
  const out = new Uint8Array(w * h);
  const start = Math.floor(from.y) * w + Math.floor(from.x);
  const todo = [start];
  out[start] = 1;
  const shut = (tile: number): boolean => {
    if (!keys && sim.base.shuts(a, tile)) return true;
    const n = sim.nodeOn(a, tile);
    if (!n) return false;
    const { barrier, harvest, radius } = NODES[n.kind];
    return keys ? barrier !== undefined && keyTo(keys, barrier) === null : radius > 0 && harvest !== 'force';
  };
  for (let t = todo.pop(); t !== undefined; t = todo.pop()) {
    const x = t % w;
    for (let d = 0; d < 4; d++) {
      const nx = d === 0 ? x - 1 : d === 1 ? x + 1 : x;
      const o = d === 0 ? t - 1 : d === 1 ? t + 1 : d === 2 ? t - w : t + w;
      if (out[o] || solidGround(a, nx, Math.floor((o - nx) / w)) || Math.abs(height[o]! - height[t]!) > 1 || shut(o)) continue;
      out[o] = 1;
      todo.push(o);
    }
  }
  return out;
}

/** Whether somebody who can walk there gets hold of it: from its own tile or over one of its sides. Over a corner there may be two walls that a hand does not get past. */
export function isAtHand(sim: Sim, reach: Uint8Array, o: Whereabouts): boolean {
  const a = getArea(o.area);
  if (o.in === 'box') return tilesAround(sim, sim.state.structures.find((s) => s.id === o.id)!).some((t) => reach[t]);
  const t = Math.floor(o.y) * a.w + Math.floor(o.x);
  return reach[t] === 1 || [t - 1, t + 1, t - a.w, t + a.w].some((n) => reach[n] === 1 && Math.abs(a.height[n]! - a.height[t]!) <= 1);
}

/**
 * Whether what a puzzle guards can still be had: every step that is left is done by itself or at a station that somebody gets to. Nothing on the island shuts a station off, but a map may be
 * changed some day, and then this has to say so. Of a map that nobody can walk to from here nothing is known.
 */
function canBeOpened(sim: Sim, id: CaveId, maps: ReadonlyMap<AreaId, Uint8Array>): boolean {
  if (gateOpen(sim, id)) return true;
  return leftFor(sim, GATES[id]!.step).every((step) => {
    const at = STATION_IDS.filter((s) => STATIONS[s].step === step || s === STEPS[step].at);
    return at.every((s) => {
      const { outside } = STATIONS[s];
      const area = outside ? mouthOf(id).area : id;
      const reach = maps.get(area);
      const o = getArea(area).stations.find((k) => k.id === s)!;
      return reach ? isAtHand(sim, reach, { in: 'loose', area, x: o.x, y: o.y }) : outside !== undefined;
    });
  });
}

/** Whether it lies where a puzzle guards it, open or not. */
function isGuarded(sim: Sim, o: Whereabouts): boolean {
  const gate = GATES[o.area as CaveId];
  const at = gate && sourceOf(sim, gate.gear);
  return at?.x === o.x && at.y === o.y;
}

/** Where on a tile somebody may stand who presses the button right before spores, from one side of it to the other. */
const SPOTS = [0, 0.25, 0.5, 0.75, 1];

/** Whether a hand gets to it over spores, which stop a body and nothing else. What lies there can be picked up without the mask, so it is not out of reach. */
function overSpores(sim: Sim, reach: Uint8Array, o: Whereabouts): boolean {
  const a = getArea(o.area);
  const along = (v: number, tile: number) => {
    const [low, high] = [tile + PLAYER.radius, tile + 1 - PLAYER.radius];
    return [Math.max(low, Math.min(high, v)), ...SPOTS.map((k) => low + (high - low) * k)];
  };
  return a.nodes.some(({ kind, tile }) => NODES[kind].harvest === 'pass' && sim.nodeOn(a, tile) !== null && [tile - 1, tile + 1, tile - a.w, tile + a.w].some((t) => reach[t] === 1
    && along(o.x, t % a.w).some((x) => along(o.y, Math.floor(t / a.w)).some((y) => Math.hypot(o.x - x, o.y - y) < PICKUP.buttonRadius && inArmsWay(sim, a, { x, y }, o)))));
}

/**
 * For somebody who is alive and can get out of the cave that they are in, as a captive can: tells of each place that a thing is in whether they can have it from there. One thing opens the way to
 * the next, and what lies in the heap beside the cell is as good as theirs. What they have put away behind walls of their own is as well, because they can take those down.
 */
export function withinReach(sim: Sim): (o: Whereabouts) => boolean {
  const { player: p } = sim.state;
  const land = getArea(p.area).cave ? mouthOf(p.area) : p;
  const keys: Stack[] = [];
  const maps = new Map<AreaId, Uint8Array>([[land.area, reachFrom(sim, getArea(land.area), land, keys)]]);
  const gets = (o: Whereabouts): boolean => {
    if (o.in === 'source' && isGuarded(sim, o) && !canBeOpened(sim, o.area as CaveId, maps)) return false;
    // Nothing leads to an open map that is not above the caves.
    const reach = maps.get(o.area);
    return o.in === 'bag' || (reach !== undefined && (isAtHand(sim, reach, o) || (o.in !== 'box' && overSpores(sim, reach, o))));
  };
  const all = REQUIRED.flatMap((item) => whereabouts(sim, item).map((o) => ({ ...o, item })));
  for (let had = -1; had < keys.length; ) {
    had = keys.length;
    for (const id of Object.keys(CAVES) as CaveId[]) {
      const inside = id === p.area;
      const by = inside ? null : shutBy(sim, id);
      if (!by || keyTo(keys, by) !== null || leftInside(sim, id)) maps.set(id, reachFrom(sim, getArea(id), inside ? p : getArea(id).spawn, keys));
    }
    for (const o of all) if (!keys.some((k) => k.item === o.item) && gets(o)) keys.push({ item: o.item, n: 1 });
  }
  return gets;
}

/** Whatever it takes to finish and lies where nobody gets to it goes back to where it came from. What is still there or can be had stays where it is. */
export function bringBack(sim: Sim, canHave: (o: Whereabouts) => boolean): void {
  const s = sim.state;
  for (const item of REQUIRED) {
    // All of them are looked at before anything is moved.
    for (const o of whereabouts(sim, item).filter((w) => w.in !== 'bag' && w.in !== 'source' && !canHave(w))) {
      const rest = (stacks: Stack[]) => stacks.filter((k) => k.item !== item);
      if (o.in === 'loose') s.drops = s.drops.filter((d) => d.id !== o.id);
      for (const k of s.structures) if (o.in === 'box' && k.id === o.id) k.box = rest(k.box!);
      for (const k of s.packs) if (o.in === 'heap' && k.id === o.id) k.pack = rest(k.pack);
      s.packs = s.packs.filter((k) => k.pack.length);
      backToSource(sim, item);
    }
  }
}
