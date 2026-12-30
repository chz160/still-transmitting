import { CAPTURE } from '../../data/caves.ts';
import { ITEMS } from '../../data/items.ts';
import { TIME } from '../../data/light.ts';
import { DT, TICK_RATE } from '../../data/tuning.ts';
import { has, packSize, stow } from '../pack.ts';
import type { Sim } from '../sim.ts';
import type { Input, LostPack, Stack } from '../types.ts';
import { getArea } from '../world/world.ts';
import { passNight } from './animals.ts';
import { passTime, turnStage } from './attention.ts';
import { runCommands } from './commands.ts';
import { manCave, postGuards } from './caves.ts';
import { runDown } from './decoy.ts';
import { sendOff } from './keptArrive.ts';
import { NEED_IDS, needLevel, staminaCap } from './needs.ts';
import { loseSight } from './raid.ts';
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
  else Object.assign(old, { pack: [...lost.pack, ...old.pack], weapon: lost.weapon, quick: lost.quick });
  return old ?? lost;
}

/** Whether any of it would fit into the bag. */
export const roomFor = (sim: Sim, lost: LostPack): boolean => {
  const bag = { pack: sim.state.player.pack.map((o) => ({ ...o })) };
  return lost.pack.some((o) => stow(bag, o.item, o.n, o.wear) < o.n);
};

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

/** Takes back as much as fits, all at once, and what was in the hand is in the hand again. */
export function takeBack(sim: Sim, lost: LostPack): void {
  const p = sim.state.player;
  // Now, because nothing of theirs is lost any more once they have it.
  const whose = notTheirs(sim, lost);
  // As it was, unless two heaps have become one that is more than a bag holds.
  if (!p.pack.length && lost.pack.length <= packSize(lost)) {
    p.pack = lost.pack.splice(0);
    for (const o of p.pack) fetched(sim, lost, o, o.n);
  } else {
    // A satchel first, because it brings its own room, and then what must not be lost.
    const worth = (o: LostPack['pack'][number]) => (o.item === 'satchel' ? 0 : ITEMS[o.item].required ? 1 : 2);
    lost.pack.sort((a, b) => worth(a) - worth(b));
    for (const o of lost.pack) {
      const rest = stow(p, o.item, o.n, o.wear);
      fetched(sim, lost, o, o.n - rest);
      o.n = rest;
    }
    lost.pack = lost.pack.filter((o) => o.n > 0);
  }
  if (!p.weapon && lost.weapon && has(p.pack, lost.weapon)) p.weapon = lost.weapon;
  // What would leave the hand for good is only there again for the one who chose it. Anybody else would reach for food, and throw away a tin that they do not know of.
  if (!p.quick && lost.quick && has(p.pack, lost.quick) && (ITEMS[lost.quick].kind !== 'gadget' || !('of' in whose))) p.quick = lost.quick;
  if (!lost.pack.length) sim.state.packs.splice(sim.state.packs.indexOf(lost), 1);
  sim.emit({ type: 'packBack', x: lost.x, y: lost.y, left: lost.pack.length, ...whose });
}
