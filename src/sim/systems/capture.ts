import { CAPTURE } from '../../data/caves.ts';
import { ITEMS, type ItemId } from '../../data/items.ts';
import { TIME } from '../../data/light.ts';
import { BUILD } from '../../data/structures.ts';
import { DT, TICK_RATE } from '../../data/tuning.ts';
import { add, has, keepsOut, PACK_STACKS, packSize, pour, stow, stowAll } from '../pack.ts';
import type { Sim } from '../sim.ts';
import type { Input, LostPack, Obstacle, Player, Stack } from '../types.ts';
import { getArea } from '../world/world.ts';
import { passNight } from './animals.ts';
import { passTime, turnStage } from './attention.ts';
import { runCommands } from './commands.ts';
import { manCave, postGuards } from './caves.ts';
import { runDown } from './decoy.ts';
import { sendOff } from './keptArrive.ts';
import { NEED_IDS, needLevel, staminaCap } from './needs.ts';
import { loseSight } from './raid.ts';
import { bringBack, withinReach } from './required.ts';
import { stepStructures } from './structures.ts';
import { notTheirs, putDown } from './ways.ts';
import { stepWeather } from './weather.ts';

/** The first defeat of a survivor is not the end: they are carried off, and wake in a cell. The second one is, and leads to the next survivor (GAME_DESIGN section 7). */

/** Whether it is over for this survivor. Until then a defeat is only a fall. */
export const isFinal = ({ state: { player: p } }: Sim): boolean => p.defeated && p.captured;

/** Runs instead of everything else while the player lies there. The world stands still for the fall, and then half a day is gone. After the last fall it stands still until somebody else is to come. */
export function stepFallen(sim: Sim, input: Input): void {
  const p = sim.state.player;
  if (p.captured) return runCommands(sim, input);
  p.sinceHurt += DT;
  if (p.sinceHurt >= CAPTURE.fall) takeAway(sim);
}

/**
 * All in one tick, as with a night that is slept through, and by the same rules: fires burn down, water and meat go on, the weather changes, plants and animals come back, the Kept
 * grow more or less interested, and if a dawn falls into it the camp has what a night leaves behind that nobody saw. This only ever takes the player somewhere,
 * wherever they fell and whatever they were doing, so no place on the map can spoil it.
 */
function takeAway(sim: Sim): void {
  const s = sim.state;
  const p = s.player;
  const cause = p.cause ?? 'kept';
  const cell = getArea(CAPTURE.cave);
  const { wake, heap, doors } = cell.cave!;

  // For a game whose clock was moved by hand, as in `sleep`.
  turnStage(sim);
  loseSight(sim, true);
  // Whoever stood around them has gone, and so has everybody in the cave: other guards are there now.
  // Those who keep another cave stay there, or being taken would be the way to have it empty.
  if (sim.area.cave && p.area !== cell.id) postGuards(sim, p.area);
  else sendOff(sim, p.area);
  sendOff(sim, cell.id);
  s.blowAt = 0;
  runDown(sim);
  passNight(sim);

  p.lost = p.pack.length ? { carried: p.pack.map((o) => ({ ...o })), pack: throwDown(sim, { id: sim.id(), area: cell.id, ...heap!, pack: p.pack, weapon: p.weapon, quick: p.quick }).id } : null;
  for (const tile of doors) delete s.nodes[cell.id]?.[tile];
  sim.paths.changed(cell.id);
  Object.assign(p, { hp: CAPTURE.health, rest: 9, dodgeCd: 0, grace: 0, soaked: 0, pack: [], weapon: null, quick: null, wants: null, defeated: false, cause: null, captured: true, held: true, waking: cause });
  for (const need of NEED_IDS) {
    p.needs[need] = Math.max(CAPTURE.needs, p.needs[need]);
    p.warned[need] = needLevel(p, need);
  }
  p.stamina = staminaCap(p);
  // First, because they are far from everything for all of that time.
  putDown(sim, cell.id, wake!, 0);
  for (const until = s.tick + Math.round(TIME.day * CAPTURE.away * TICK_RATE); s.tick < until; ) {
    const ticks = Math.min(TICK_RATE, until - s.tick);
    s.tick += ticks;
    stepWeather(sim);
    stepStructures(sim);
    passTime(sim, ticks / TICK_RATE);
  }
  // They may have put the mask down behind spores and fallen right there. Whoever is alive has to be able to finish, as whoever comes after them.
  bringBack(sim, withinReach(sim));
  manCave(sim);
  sim.regrow();
  p.deeds.taken = s.tick;
  p.deeds.raided = false;
  sim.emit({ type: 'captured', cause });
}

/** Onto the heap of one who was there before them, if they never came back for it. Returns the one that it is in now. */
export function throwDown(sim: Sim, lost: LostPack): LostPack {
  const old = sim.state.packs.find((k) => k.area === lost.area && Math.hypot(k.x - lost.x, k.y - lost.y) < CAPTURE.heap);
  if (!old) sim.state.packs.push(lost);
  else {
    Object.assign(old, { pack: [...lost.pack, ...old.pack], weapon: lost.weapon, quick: lost.quick });
    // There is a pack on top now that nobody has touched.
    delete old.opened;
  }
  return old ?? lost;
}

/** Why none of it would fit into the bag, or null if some would. */
export function staysThere(p: Pick<Player, 'pack'>, lost: LostPack): Obstacle | null {
  const all = lost.pack.map((o) => keepsOut(p, o.item, o.wear));
  return all.includes(null) ? null : all.includes('bagFull') ? 'bagFull' : all[0] ?? null;
}

/** One of these is the same as the other, however many of them there are. */
export const alike = (a: Stack, b: Stack): boolean => a.item === b.item && a.wear === b.wear;

/** Strikes out what they have fetched of their own. In a heap that they share with others the first of a kind is theirs. */
function fetched(sim: Sim, from: LostPack, what: Stack, n: number): void {
  const p = sim.state.player;
  if (p.lost?.pack !== from.id) return;
  for (const o of p.lost.carried) {
    if (!alike(o, what)) continue;
    const some = Math.min(o.n, n);
    o.n -= some;
    n -= some;
  }
  p.lost.carried = p.lost.carried.filter((o) => o.n > 0);
  if (!p.lost.carried.length) p.lost = null;
}

/** The same the other way round, for what they put down on a heap that has things of theirs. On any other it is nobody's. */
function putBack(sim: Sim, to: LostPack, { item, n, wear }: Stack): void {
  const { lost } = sim.state.player;
  if (lost?.pack === to.id) add(lost.carried, Infinity, item, n, wear);
}

/**
 * What was in the hand and on the quick button is there again as soon as they have it, unless they have put something else there. An empty hand also takes a weapon of the same
 * kind that they had in the bag already, whatever of the pack they have taken.
 */
function toHand(p: Player, { weapon, quick }: LostPack, got: ReadonlySet<ItemId>, theirs: boolean): void {
  if (!p.weapon && weapon && got.size && has(p.pack, weapon)) p.weapon = weapon;
  // What would leave the hand for good is only there again for the one who chose it. Anybody else would reach for food, and throw away a tin that they do not know of.
  if (!p.quick && quick && got.has(quick) && (ITEMS[quick].kind !== 'gadget' || theirs)) p.quick = quick;
}

const clearAway = (sim: Sim, lost: LostPack): void => {
  if (!lost.pack.length) sim.state.packs.splice(sim.state.packs.indexOf(lost), 1);
};

/** Takes back as much as fits, all at once and what matters most first, and what was in the hand is in the hand again. */
export function takeBack(sim: Sim, lost: LostPack): void {
  const p = sim.state.player;
  // Now, because nothing of theirs is lost any more once they have it.
  const whose = notTheirs(sim, lost);
  const got = new Set<ItemId>();
  let took = 0;
  stowAll(p, lost.pack, lost.weapon, (o, n) => {
    if (!n) return;
    took++;
    got.add(o.item);
    fetched(sim, lost, o, n);
  });
  if (took) lost.opened = true;
  toHand(p, lost, got, !('of' in whose));
  clearAway(sim, lost);
  const left = lost.pack.length;
  const why = staysThere(p, lost);
  sim.emit({ type: 'packBack', x: lost.x, y: lost.y, left, ...(left && { took }), ...(why && { why }), ...whose });
}

/**
 * How many stacks a heap has room for: as many as a bag without a satchel, so it is no better store than a box. More may lie there already, because everybody is brought to the same cell. Whoever has a
 * full bag can still put one thing down for another then, or there would be no way to get anything out.
 */
export const heapRoom = (p: Pick<Player, 'pack'>, lost: LostPack): number => Math.max(PACK_STACKS, lost.pack.length + (p.pack.length >= packSize(p) ? 1 : 0));

/**
 * Moves something between a heap and the bag, up to n from one place, from the page that shows both. What does not fit stays where it was. It is quiet and takes no time, like everything on a page.
 * Whoever does that has opened it, also if they only put something in: what lies open is looted when they die (`lootPacks`).
 */
export function swap(sim: Sim, lost: LostPack, from: number, n: number | undefined, way: 'in' | 'out'): void {
  const p = sim.state.player;
  // As far as the hands get at a box, which is farther than the button: whoever presses while walking away has gone on for a step when the page opens.
  if (lost.area !== p.area || Math.hypot(lost.x - p.x, lost.y - p.y) > BUILD.placeReach) return;
  if (way === 'in') {
    const down = pour(p.pack, from, n, (o, k) => add(lost.pack, heapRoom(p, lost), o.item, k, o.wear));
    if (!down) return;
    lost.opened = true;
    putBack(sim, lost, down);
    return;
  }
  const theirs = !('of' in notTheirs(sim, lost));
  const back = pour(lost.pack, from, n, (o, k) => stow(p, o.item, k, o.wear));
  if (!back) return;
  lost.opened = true;
  fetched(sim, lost, back, back.n);
  toHand(p, lost, new Set([back.item]), theirs);
  clearAway(sim, lost);
}
