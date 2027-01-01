import { ANIMALS } from '../../data/animals.ts';
import { ITEMS } from '../../data/items.ts';
import { TIME } from '../../data/light.ts';
import { NEEDS, type Region } from '../../data/needs.ts';
import type { CaveId } from '../../data/places.ts';
import { QUIET_OUT } from '../../data/regions.ts';
import { SIGNAL } from '../../data/signal.ts';
import { ASHORE, REMEMBERED } from '../../data/survivors.ts';
import { TICK_RATE } from '../../data/tuning.ts';
import { freshPlayer, lookFor, nameFor } from '../person.ts';
import type { Point } from '../path.ts';
import { Rng } from '../rng.ts';
import type { Sim } from '../sim.ts';
import type { Bag, Cause, Fallen } from '../types.ts';
import { regionAt, type Area } from '../world/area.ts';
import { getArea, mouthOf } from '../world/world.ts';
import { calm } from './animals.ts';
import { stageFor } from './attention.ts';
import { alike, throwDown } from './capture.ts';
import { loseParts } from './puzzles.ts';
import { postGuards } from './caves.ts';
import { sendOff } from './keptArrive.ts';
import { NEED_IDS, staminaCap } from './needs.ts';
import { loseSight } from './raid.ts';
import { remainsAt, rescue } from './remains.ts';
import { fade, leaveRuin, lootPacks } from './ruins.ts';
import { signalIn } from './signal.ts';
import { putDown } from './ways.ts';

/**
 * The second defeat ends a survivor, and somebody else comes ashore in the same world (GAME_DESIGN section 7). Between the two the state holds the dead: nothing moves, and only the
 * command `next` leads on. So wherever the game is closed in between, it opens on the same page.
 */

export interface Ending {
  name: string;
  /** Days lived on the island, with the fraction. */
  days: number;
  cause: Cause;
  /** Where the next one can look for what was theirs, each place once: where they fell, and the cave that they were taken to if they never got everything back. */
  bags: (Region | CaveId)[];
}

/** What there is to say about the one who has just died. Changes nothing. */
export function endingOf(sim: Sim): Ending {
  const { area } = sim;
  const { player: p, packs, tick } = sim.state;
  const nameOf = (a: Area, { x, y }: Point) => a.cave?.id ?? regionAt(a, x, y);
  const bags: Ending['bags'] = p.pack.length ? [nameOf(area, remainsAt(sim, nextLanding(sim)))] : [];
  const heap = packs.find((k) => k.id === p.lost?.pack);
  if (heap) bags.push(nameOf(getArea(heap.area), heap));
  return { name: p.name, days: (tick - p.ashore.tick) / (TIME.day * TICK_RATE), cause: p.cause ?? 'kept', bags: [...new Set(bags)] };
}

/** The map above, and the place on it that belongs to where the player is: under the ground that is the mouth of the cave. */
function above(sim: Sim): { area: Area; at: Point } {
  const { player } = sim.state;
  if (!sim.area.cave) return { area: sim.area, at: player };
  const mouth = mouthOf(player.area);
  return { area: getArea(mouth.area), at: mouth };
}

/**
 * Where the next one comes ashore: neither in the region where this one fell, nor in the one where they came from the sea, as far as the map has others. Goes by the landings of the map
 * alone, however many there are. On one that is all one region it is the landing farthest away.
 */
export function nextLanding(sim: Sim): Area['landings'][number] {
  const { player, seed } = sim.state;
  const { area, at } = above(sim);
  const here = regionAt(area, at.x, at.y);
  // Somebody from the test map can have died under the island, whose shore was never theirs.
  const came = regionAt(area, player.ashore.x, player.ashore.y);
  const others = area.landings.filter((l) => l.region !== here);
  const best = others.filter((l) => l.region !== came);
  if (others.length) return Rng.seeded(seed ^ Math.imul(player.nth, 0x2545f491)).pick(best.length ? best : others);
  return [...area.landings].sort((p, q) => Math.hypot(q.x - at.x, q.y - at.y) - Math.hypot(p.x - at.x, p.y - at.y))[0] ?? { region: here, ...area.spawn };
}

/** Lays down what the player had with them, writes down who they were and in which heaps their things are, and makes a ruin of what they have built. */
function bury(sim: Sim, landing: Point): void {
  const s = sim.state;
  const p = s.player;
  const at = remainsAt(sim, landing);
  const bags: Bag[] = [];
  // First, because what they carried may come onto one of them.
  lootPacks(sim);
  if (p.pack.length) bags.push({ carried: p.pack, pack: throwDown(sim, { id: sim.id(), area: p.area, ...at, pack: p.pack.map((o) => ({ ...o })), weapon: p.weapon, quick: p.quick }).id });
  // It may have come onto the same heap again.
  if (p.lost && bags[0]?.pack === p.lost.pack) bags[0].carried.push(...p.lost.carried);
  else if (p.lost) bags.push(p.lost);
  const fell = sim.area;
  const land = above(sim).area;
  s.fallen.push({
    nth: p.nth, name: p.name, look: p.look, ashore: p.ashore, until: s.tick, cause: p.cause ?? 'kept', area: p.area, ...at, bags,
    shore: regionAt(land, p.ashore.x, p.ashore.y), region: fell.cave ? null : regionAt(fell, p.x, p.y),
    // `leaveRuin` fills these in.
    home: null, left: null, dwellers: [], journal: { area: p.area, ...at, read: false }, ring: loseParts(sim), deeds: p.deeds,
  });
  leaveRuin(sim, s.fallen.at(-1)!);
  while (s.fallen.length > REMEMBERED) forget(sim, s.fallen.shift()!);
}

/**
 * After so many others nothing is left of somebody, nor of their base, but what is still needed to finish. Otherwise the heaps of a long game would fill its save. A heap may hold the things of others as
 * well, as the one in the cell does. What those who are remembered have left in it stays, and the last of them have theirs on top.
 */
function forget(sim: Sim, f: Fallen): void {
  // If few of those who came later have built anything, it still stands. Without its owner it would be a ruin that nobody can read about, and that never goes.
  fade(sim, f);
  const { packs, fallen } = sim.state;
  for (const { pack: id } of f.bags) {
    const heap = packs.find((k) => k.id === id);
    if (!heap) continue;
    const others = fallen.flatMap((o) => o.bags).filter((o) => o.pack === id).flatMap((o) => o.carried);
    heap.pack = heap.pack.filter((o) => {
      const whose = others.findIndex((c) => alike(c, o));
      if (whose >= 0) others.splice(whose, 1);
      return whose >= 0 || ITEMS[o.item].required;
    });
    if (!heap.pack.length) packs.splice(packs.indexOf(heap), 1);
  }
}

/**
 * Ends one life and begins the next, all in one tick, in which no time passes. Everything stays as it is that belongs to the world: `tests/sim/survivors.test.ts` has the list. Those who
 * were after the one who died have got what they wanted. They know nothing of the next one, so nobody waits on the shore and no raid comes for them in this night. But the island is awake,
 * so attention does not begin at nothing again.
 */
export function nextSurvivor(sim: Sim): void {
  const s = sim.state;
  const was = s.player;
  const { id: landArea } = above(sim).area;
  const { x, y } = nextLanding(sim);

  loseSight(sim, true);
  bury(sim, { x, y });
  if (sim.area.cave) postGuards(sim, was.area);
  sendOff(sim, landArea);
  s.blowAt = 0;

  const who = { nth: was.nth + 1, name: nameFor(s.seed, was.nth + 1, s.fallen), look: lookFor(s.seed, was.nth + 1, was.look) };
  const p = freshPlayer(who, landArea, { x, y }, s.tick);
  for (const need of NEED_IDS) p.needs[need] = Math.min(NEEDS.full, ASHORE.needs);
  p.pack = ASHORE.pack.map((o) => ({ ...o }));
  p.stamina = staminaCap(p);
  s.player = p;
  // What the camp has kept from growing comes back now that it is a ruin. First, or a tree would shut the way to something that has just been found to lie well.
  sim.regrow();
  rescue(sim, landArea, { x, y });
  putDown(sim, landArea, { x, y }, inland(getArea(landArea), { x, y }));

  // No animal is still angry at somebody else, and none of those that attack people is near.
  for (const an of [...s.animals]) {
    if (an.area !== landArea || an.mode === 'down') continue;
    if (!ANIMALS[an.kind].fights || Math.hypot(an.x - x, an.y - y) > ASHORE.clear) calm(an);
    else {
      s.animals.splice(s.animals.indexOf(an), 1);
      s.gone.push({ kind: an.kind, back: s.tick });
    }
  }
  const { attention } = s;
  attention.value = Math.min(attention.value, ASHORE.attention);
  attention.stage = stageFor(sim);
  attention.loud = null;
  // Also one that was still on its way: it was for somebody who is not there any more.
  attention.raid = null;
  s.quiet = s.tick + QUIET_OUT * TICK_RATE;
  if (s.visits) s.visits = { lull: 0, gaveUp: null };
  s.woken = 0;
  // Nobody has told them where they are.
  s.known.region = null;
  // Nor what they were looking for. They can ask at the root themselves.
  s.finale.seeks = false;
  sim.told = {};
  signalIn(sim, SIGNAL.ashore);
  sim.emit({ type: 'landed', x, y });
}

/** With the sea behind them. */
const inland = (a: Area, at: Point): number => Math.atan2(a.h / 2 - at.y, a.w / 2 - at.x);
