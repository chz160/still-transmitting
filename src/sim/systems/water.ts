import { SUMP } from '../../data/puzzles.ts';
import { PLAYER, TICK_RATE } from '../../data/tuning.ts';
import type { Sim } from '../sim.ts';
import { G, type Area } from '../world/area.ts';
import { canDo, finish, isDone } from './puzzles.ts';

/**
 * The water in the basin of the Sump, which can be pumped out (docs/PUZZLES.md section 5). The map of the cave never changes, the pit in the bed of the basin included: what changes is a height, and it follows from
 * where the water stood when a pump or the sluice last changed and from the clock. So it is right after a reload, a night or a day in the cell, and nothing is counted up. Whoever asks what is under somebody's feet
 * asks here (`groundNow`), and never the map alone. Cold ground that somebody forgets to ask about freezes people on a dry floor.
 */

/** How many pumps run. Asked in every tick, so nothing is made for it. */
export function pumpsOn({ state: { sump } }: Sim): number {
  let n = 0;
  for (const id of sump.up) if (id === 'pumpA' || id === 'pumpB') n++;
  return n;
}

/** Where the water goes to as things are. */
function goal(sim: Sim): number {
  const n = pumpsOn(sim);
  if (isDone(sim, 'sumpShut')) return n ? SUMP.dry : sim.state.sump.water.from;
  return n === 2 ? SUMP.half : n ? SUMP.hand : SUMP.full;
}
/** Metres a second on the way there. */
function speed(sim: Sim): number {
  return goal(sim) > sim.state.sump.water.from ? SUMP.returns : (SUMP.sinks * pumpsOn(sim)) / 2;
}

/** How high the water stands, in metres on the map. Once the basin is dry for good nothing can fill it. */
export function levelAt(sim: Sim, tick = sim.state.tick): number {
  if (isDone(sim, 'sumpDry')) return SUMP.dry;
  const { from, since } = sim.state.sump.water;
  const to = goal(sim);
  const gone = (speed(sim) * Math.max(0, tick - since)) / TICK_RATE;
  return from > to ? Math.max(to, from - gone) : Math.min(to, from + gone);
}

/** Writes down how high it stands at a tick, before something changes what it does from there on. */
export const settle = (sim: Sim, tick = sim.state.tick): void => void (sim.state.sump.water = { from: levelAt(sim, tick), since: tick });

/** What a tile is like with the water at this height. */
function under(a: Area, tile: number, level: number): number {
  const g = a.ground[tile]!;
  if (g !== G.chill && g !== G.shallow) return g;
  const over = level - a.height[tile]! / 2;
  return over > SUMP.cold ? g : over > 0 ? G.shallow : G.cave;
}
/** The ground of a map as it is now, by the tile. For whoever asks about many of them at once: the water is looked at only once for all. Never keep it for another tick. */
export function groundsNow(sim: Sim, a: Area): (tile: number) => number {
  if (!a.cave?.pit) return (tile) => a.ground[tile]!;
  const level = levelAt(sim);
  return (tile) => under(a, tile, level);
}
/** The ground at a point as it is now. Only in a cave whose water moves is that ever anything but what the map has. */
export function groundNow(sim: Sim, a: Area, x: number, y: number): number {
  const [tx, ty] = [Math.floor(x), Math.floor(y)];
  if (tx < 0 || ty < 0 || tx >= a.w || ty >= a.h) return G.deep;
  const tile = ty * a.w + tx;
  return a.cave?.pit ? under(a, tile, levelAt(sim)) : a.ground[tile]!;
}

/** Whether the bed of the basin is dry now, wherever the player is. */
export const bedDry = (sim: Sim, tick?: number): boolean => levelAt(sim, tick) <= 0;
/** Nobody gets into the pit before the last of the water is gone, and then nothing can fill it. So the water never comes over anybody, and what can be walked on changes only once, and only to more. */
export const inShutPit = (sim: Sim, a: Area, tile: number): boolean => a.cave?.pit?.has(tile) === true && !isDone(sim, 'sumpDry');

/** Notes what the water has laid free by a tick. */
export function laidFree(sim: Sim, tick = sim.state.tick): void {
  if (canDo(sim, 'sumpHalf') && bedDry(sim, tick)) finish(sim, 'sumpHalf');
  if (!canDo(sim, 'sumpDry') || levelAt(sim, tick) > SUMP.dry) return;
  finish(sim, 'sumpDry');
  sim.paths.changed('sump');
  if (sim.state.player.area === 'sump') sim.emit({ type: 'water', now: 'dry' });
}

/** The tick in which it gets to where it goes. */
const thereAt = (sim: Sim): number => sim.state.sump.water.since + Math.ceil((Math.abs(goal(sim) - sim.state.sump.water.from) / speed(sim)) * TICK_RATE);

export function stepWater(sim: Sim): void {
  laidFree(sim);
  const { area, state: { kept, tick } } = sim;
  const { cave } = area;
  if (!cave?.pit) return;
  if (pumpsOn(sim) === 2 && !isDone(sim, 'sumpShut') && tick === thereAt(sim)) sim.emit({ type: 'water', now: 'stops' });
  // What the Kept would rather go round is another way now.
  const wet = (levelAt(sim) > SUMP.cold ? 2 : 0) + (bedDry(sim) ? 0 : 1);
  if (sim.wet !== null && sim.wet !== wet) for (const k of kept) if (k.area === area.id) Object.assign(k, { route: [], plan: 0 });
  sim.wet = wet;
  if (isDone(sim, 'sumpDry') || !atBrink(sim, area, cave.pit)) return;
  if (tick - sim.brink > SUMP.brink.again * TICK_RATE) sim.emit({ type: 'water', now: 'brink' });
  sim.brink = tick;
}

/** Whether somebody stands right at the edge of the pit. */
function atBrink(sim: Sim, a: Area, pit: ReadonlySet<number>): boolean {
  const p = sim.state.player;
  const by = PLAYER.radius + SUMP.brink.within;
  const on = (x: number, y: number) => pit.has(Math.floor(p.y + y) * a.w + Math.floor(p.x + x));
  return on(by, 0) || on(-by, 0) || on(0, by) || on(0, -by);
}
