import { ITEM_IDS, ITEMS, type ItemId } from '../data/items.ts';
import { CAVES } from '../data/caves.ts';
import { GATES, ROUND, STATION, STATION_IDS, STATIONS, STEP_IDS, STEPS, type StationId, type StepId } from '../data/puzzles.ts';
import { PLACES, type CaveId } from '../data/places.ts';
import type { Point } from '../sim/path.ts';
import type { Sim } from '../sim/sim.ts';
import type { AreaId, Structure } from '../sim/types.ts';
import type { Area } from '../sim/world/area.ts';
import { getArea, mouthOf } from '../sim/world/world.ts';
import { atHandFrom, opens, overSpores, reachOf } from './reach.ts';

/**
 * Whether the game can still be finished, as far as the things go that it takes for that (GAME_DESIGN section 7, rule 8). This is the one check of it, for every test and every game of
 * the bot. It must not be able to repeat a mistake of the game, so it asks none of the functions that look after these things, nor `whereabouts`: it goes through the whole state for whatever
 * is a thing, wherever that is, and walks the maps by itself.
 */

export const KEY_GEAR: readonly ItemId[] = ITEM_IDS.filter((id) => ITEMS[id].required);

/** Where a thing may be, by its path in the state. Whoever adds another place has to say here how a player gets at it, or every game fails in which key gear is there. */
const HOLDS: readonly [path: RegExp, how: 'carried' | 'heap' | 'loose' | 'box'][] = [
  [/^player\.pack\.\d+$/, 'carried'], [/^packs\.\d+\.pack\.\d+$/, 'heap'], [/^drops\.\d+$/, 'loose'], [/^structures\.\d+\.box\.\d+$/, 'box'],
];
/** What somebody had is written down as well, but those are words and not things. */
const WRITTEN = /^(player\.lost|fallen\.\d+\.bags\.\d+)\.carried\.\d+$/;

interface Found extends Point {
  item: ItemId;
  n: number;
  path: string;
  how: 'carried' | 'heap' | 'loose' | 'box' | 'source';
  area: AreaId;
  piece?: Structure;
}

/** Every stack of key gear in a value, by its path. */
function* stacksIn(value: unknown, path: string): Generator<{ item: ItemId; n: number; path: string }> {
  if (typeof value !== 'object' || value === null) return;
  const { item, n } = value as { item?: unknown; n?: unknown };
  if (typeof n === 'number' && KEY_GEAR.includes(item as ItemId)) yield { item: item as ItemId, n, path };
  for (const [key, v] of Object.entries(value)) if (typeof v === 'object') yield* stacksIn(v, path ? `${path}.${key}` : key);
}

/** Where a cave has each thing from the beginning, by its plan. */
const SOURCES = (Object.keys(CAVES) as CaveId[]).flatMap((area) => getArea(area).cave!.gear.map((g) => ({ ...g, area })));
/** In a game from before a puzzle the thing may have stayed where it was then. */
const sourceIn = (sim: Sim, s: (typeof SOURCES)[number]): Point => (sim.state.puzzles[s.area]?.open && s.before) || s;
const isSource = (sim: Sim, o: Found) =>
  o.how === 'source' || (o.how === 'loose' && SOURCES.some((s) => s.item === o.item && s.area === o.area && Math.hypot(sourceIn(sim, s).x - o.x, sourceIn(sim, s).y - o.y) < 0.1));

function find(sim: Sim): Found[] | string {
  const { state } = sim;
  const out: Found[] = [];
  for (const o of stacksIn(state, '')) {
    if (WRITTEN.test(o.path)) continue;
    const how = HOLDS.find(([path]) => path.test(o.path))?.[1];
    if (!how) return `the ${o.item} is at ${o.path}, where nobody gets at it`;
    const [list, i] = o.path.split('.');
    const holder = list === 'player' ? state.player : (state[list as 'packs' | 'drops' | 'structures'][Number(i)]!);
    out.push({ ...o, how, area: holder.area, x: holder.x, y: holder.y, ...(how === 'box' && { piece: holder as Structure }) });
  }
  // The first who comes into a cave finds it laid out.
  for (const s of SOURCES) if (!state.caves[s.area]?.laid.includes(s.item)) out.push({ item: s.item, n: 1, path: 'its place', how: 'source', area: s.area, ...spot(sourceIn(sim, s)) });
  return out;
}

const spot = ({ x, y }: Point): Point => ({ x, y });
const at = (o: Found) => `${o.path} (${o.area} ${o.x.toFixed(1)}, ${o.y.toFixed(1)})`;

/** Whether somebody who can walk there can take it. */
function canTake(o: Found, reach: Uint8Array): boolean {
  const a = getArea(o.area);
  if (!o.piece) return atHandFrom(a, reach, o);
  // A box stands on a single tile, and is opened over one of its sides.
  return atHandFrom(a, reach, { x: o.piece.x + 0.5, y: o.piece.y + 0.5 });
}

/** Whether there is a way through the mouth of a cave for somebody with these things. A cave lets everybody in who has something in there. */
export function letsIn(sim: Sim, id: CaveId, keys: ReadonlySet<ItemId>): boolean {
  const by = PLACES[id].cave!;
  const outside = mouthOf(id);
  const { shut } = getArea(outside.area).places.find((o) => o.id === id)!;
  if (by === 'open' || opens(keys, by) || (shut !== undefined && sim.state.nodes[outside.area]?.[shut]?.cleared)) return true;
  // Growth and rubble stand in the way as they are, and only spores let somebody through to a loose thing.
  if (shut !== undefined) return sim.state.packs.some((k) => k.area === id);
  return sim.state.packs.some((k) => k.area === id) || sim.state.drops.some((d) => d.area === id && KEY_GEAR.includes(d.item) && !SOURCES.some((s) => s.area === id && s.item === d.item));
}

/** Whether the mouth of a cave can be walked up to. */
const nearMouth = (id: CaveId, reach: Uint8Array): boolean => {
  const { area, x, y } = mouthOf(id);
  const { w } = getArea(area);
  for (let ty = Math.floor(y) - 1; ty <= y + 2; ty++) for (let tx = Math.floor(x) - 1; tx <= x + 1; tx++) if (reach[ty * w + tx]) return true;
  return false;
};

/** Whether somebody gets near enough to a place to lay a hand on it. */
const inReach = ({ w }: Area, reach: Uint8Array, { x, y }: Point, far: number): boolean => {
  for (let ty = Math.floor(y - far); ty <= y + far; ty++) for (let tx = Math.floor(x - far); tx <= x + far; tx++) if (reach[ty * w + tx] && Math.hypot(tx + 0.5 - x, ty + 0.5 - y) < far) return true;
  return false;
};

/** The stations at which a step is done. One that has none of its own is done on the page of another, or on the way to another and at the same one. */
function placesOf(step: StepId): StationId[] {
  const on = STEPS[step].at;
  if (on) return [on];
  const own = STATION_IDS.filter((s) => STATIONS[s].step === step);
  return own.length ? own : STEP_IDS.filter((o) => STEPS[o].needs.includes(step)).flatMap(placesOf);
}

/**
 * What keeps somebody from ever getting at a thing that is behind a puzzle, or null. What has been done stays done, and everything else has to be there to be done: each station where a hand gets
 * to it, each part that fits somewhere in a place where it can be had, and whatever is asked about in sight.
 */
function stuckAt(sim: Sim, id: CaveId, land: AreaId, reach: ReadonlyMap<AreaId, Uint8Array>): string | null {
  const gate = GATES[id];
  const at = sim.state.puzzles[id];
  if (!gate || at?.open || sim.state.finale.end) return null;
  const near = (area: AreaId, p: Point, far: number) => reach.has(area) && inReach(getArea(area), reach.get(area)!, p, far);
  const todo: StepId[] = [gate.step];
  const met = new Set<StepId>();
  while (todo.length) {
    const step = todo.pop()!;
    const { needs, by, gives, fits, leans } = STEPS[step];
    const done = at?.steps[step] !== undefined;
    if (met.has(step) || (gives ? sim.state.parts[gives] !== undefined || (leans && done) : done)) continue;
    met.add(step);
    todo.push(...needs, ...STEP_IDS.filter((s) => fits !== undefined && STEPS[s].gives === fits));
    if (by) continue;
    const places = [...reach.keys()].flatMap((area) => getArea(area).stations.map((s) => ({ ...s, area })));
    const where = placesOf(step);
    // From another map than that of the caves there is no way to walk there. Then it is as if there were.
    if (mouthOf(id).area !== land && where.every((s) => STATIONS[s].outside)) continue;
    if (!places.some((s) => where.includes(s.id) && near(s.area, s, STATION.reach))) return `nobody gets to where ${step} is done`;
  }
  const { round } = getArea(id).cave!;
  const dark = round.find((l) => !near(id, l, ROUND.noted));
  return dark && met.size ? `nobody gets to see the lamp at ${dark.x}, ${dark.y}` : null;
}
/** Whether a thing is still where the puzzle keeps it. */
const isGuarded = (sim: Sim, o: Found): boolean => isSource(sim, o) && GATES[o.area as CaveId]?.gear === o.item;

const CAVE_IDS = Object.keys(CAVES) as CaveId[];
const NONE: ReadonlySet<ItemId> = new Set();

export interface Look {
  /**
   * For the moment in which somebody has come ashore. Then everything that is not where it was in the beginning has to be within reach of bare hands, without taking down a wall.
   */
  landed?: boolean;
  /** For a game to which somebody has given things that its caves have as well: there may be more than one of each. Never for a game that was played. */
  given?: boolean;
  /** Only whether everything is there, and somewhere that is a place for it. That takes no time, the ways do. */
  quick?: boolean;
}

/**
 * What is wrong with the things that it takes to finish, or null. Each has to be there once, in a place where a player can get at it, and whoever plays has to be able to gather all of
 * them from where they are now, one opening the way to the next, up to the last room of the last cave.
 */
export function gearWrong(sim: Sim, { landed = false, given = false, quick = false }: Look = {}): string | null {
  const found = find(sim);
  if (typeof found === 'string') return found;
  for (const item of KEY_GEAR) {
    const all = found.filter((o) => o.item === item);
    const n = all.reduce((sum, o) => sum + o.n, 0);
    // Fitted into the beacon it has done what it is for. Then there must be none left.
    if (item === 'modulator' && sim.state.finale.end?.choice === 'transmit') {
      if (n && !given) return `the ${item} has been fitted, and is there once more: ${all.map(at).join(', ')}`;
      continue;
    }
    if (!n) return `the ${item} is nowhere any more`;
    if (n > 1 && !given) return `there are ${n} of the ${item}: ${all.map(at).join(', ')}`;
  }
  if (quick) return null;

  const { player: p } = sim.state;
  const land = getArea(p.area).cave ? mouthOf(p.area).area : p.area;
  if (landed) {
    const reach = new Map<AreaId, Uint8Array>();
    for (const o of found) {
      if (o.how === 'carried' || isSource(sim, o)) continue;
      const { cave, spawn } = getArea(o.area);
      if (cave && !letsIn(sim, cave.id, NONE)) return `the ${o.item} lies behind the closed mouth of a cave, at ${at(o)}`;
      if (!reach.has(o.area)) reach.set(o.area, reachOf(sim, getArea(o.area), cave ? spawn : p, NONE, 'all'));
      if (!canTake(o, reach.get(o.area)!)) return `the ${o.item} is out of reach of bare hands, at ${at(o)}`;
    }
  }

  // From here on with everything that can be had on the way.
  const keys = new Set(found.filter((o) => o.how === 'carried').map((o) => o.item));
  let free = !getArea(p.area).cave;
  let left = found.filter((o) => o.how !== 'carried');
  let last: Uint8Array | null = null;
  let lastReach: ReadonlyMap<AreaId, Uint8Array> = new Map();
  // The open land does not change with what somebody has: its barriers are the mouths, and those are asked for by name.
  const outside = reachOf(sim, getArea(land), getArea(p.area).cave ? mouthOf(p.area) : p, NONE, 'nothing');
  for (let more = true; more; ) {
    more = false;
    const reach = new Map<AreaId, Uint8Array>();
    for (const id of CAVE_IDS) {
      const a = getArea(id);
      const inside = p.area === id;
      // From another map than that of the caves there is no way to walk there. Then it is as if there were.
      if (!inside && !(free && letsIn(sim, id, keys) && (mouthOf(id).area !== land || nearMouth(id, outside)))) continue;
      const tiles = reachOf(sim, a, inside && !free ? p : a.spawn, keys, 'nothing');
      if (inside && !free && atHandFrom(a, tiles, a.spawn)) free = more = true;
      reach.set(id, tiles);
    }
    if (free) reach.set(land, outside);
    last = reach.get('choir') ?? null;
    lastReach = reach;
    // Somebody inside can put the mask down on a heap outside the spores, and takes it back the same way.
    const now = left.filter((o) => reach.has(o.area) && !(isGuarded(sim, o) && stuckAt(sim, o.area as CaveId, land, reach)) && (canTake(o, reach.get(o.area)!) || (!o.piece && overSpores(sim, getArea(o.area), reach.get(o.area)!, o))));
    for (const o of now) keys.add(o.item);
    if (now.length) more = true;
    left = left.filter((o) => !now.includes(o));
  }
  const shut = left.filter((o) => isGuarded(sim, o)).map((o) => stuckAt(sim, o.area as CaveId, land, lastReach)).find((s) => s !== null);
  if (shut) return shut;
  if (left.length) return `nobody gets to the ${left.map((o) => `${o.item} at ${at(o)}`).join(' or the ')} any more`;
  const { later } = getArea('choir').cave!;
  if (!last || Object.values(later).some((o) => !atHandFrom(getArea('choir'), last, o))) return 'nobody gets to the end of the Choir any more';
  return null;
}
