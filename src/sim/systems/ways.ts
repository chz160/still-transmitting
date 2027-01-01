import { RAID } from '../../data/attention.ts';
import { ITEMS } from '../../data/items.ts';
import { PLACES, type Barrier, type PlaceId } from '../../data/places.ts';
import { QUIET_AGAIN, QUIET_OUT } from '../../data/regions.ts';
import { SIGNAL } from '../../data/signal.ts';
import { TICK_RATE } from '../../data/tuning.ts';
import { keyTo } from '../pack.ts';
import type { Sim } from '../sim.ts';
import type { AreaId, LostPack } from '../types.ts';
import { getArea, mouthOf } from '../world/world.ts';
import { prepareAnimals } from './animals.ts';
import { layOut, openRooms, postGuards } from './caves.ts';
import { sendOff } from './keptArrive.ts';
import { quietLeft } from './keptLeave.ts';
import { signalIn } from './signal.ts';
import { loseSight, nearness, putOff } from './raid.ts';
import { clearFor } from './weather.ts';

/** How the player gets from one map to another. */

/** How far outside the mouth of a cave somebody comes out, in metres. Its rock is behind them there. */
const OUTSIDE = 0.6;

/**
 * Puts the player down on a map, this one or another. Whoever is after them stays behind, and what flies through the air is gone. A thumb that is
 * still down does nothing here until it has come up once.
 */
export function putDown(sim: Sim, area: AreaId, at: { x: number; y: number }, facing: number): void {
  const s = sim.state;
  const p = s.player;
  s.arrows = s.arrows.filter((a) => a.area === area);
  s.noises = [];
  sim.cough = null;
  sim.tried = null;
  sim.leans = 0;
  Object.assign(p, { area, x: at.x, y: at.y, prevX: at.x, prevY: at.y, vx: 0, vy: 0, facing, act: null, aim: null, dodge: null, striking: false, noise: 0, pressed: { verb: 'moved', id: 0 } });
  // There is no fog in a cave, and whoever comes out into it is in it at once.
  sim.clearFor = clearFor(sim);
  sim.paths.prepare(sim.area);
  prepareAnimals(sim.area);
  openRooms(sim);
  layOut(sim);
  signalIn(sim, SIGNAL.moved);
}

/** Nothing for the player's own bag. Else the last of those who are remembered to have left something in it, or null. The game must not call a thing theirs that they have never had. */
export function notTheirs(sim: Sim, lost: LostPack): { of?: string | null } {
  if (sim.state.player.lost?.pack === lost.id) return {};
  return { of: sim.state.fallen.findLast((o) => o.bags.some((b) => b.pack === lost.id))?.name ?? null };
}

/** A bag that still lies in there, their own before any other. They may go in for it whatever else keeps the cave shut. */
export function leftInside(sim: Sim, id: PlaceId): LostPack | undefined {
  const { packs, player } = sim.state;
  return packs.find((k) => k.area === id && k.id === player.lost?.pack) ?? packs.findLast((k) => k.area === id);
}

/** Something that it takes to finish has been put down in there. Without this, whoever goes out of the Choir and has left the mask behind would never get to it again. */
const holdsGear = (sim: Sim, id: PlaceId): boolean => sim.state.drops.some((d) => d.area === id && ITEMS[d.item].required && !getArea(id as AreaId).cave?.gear.some((g) => g.item === d.item));

/** What keeps the player out of a cave now. Growth and rubble are gone for good once they are cleared, spores never. */
export function shutBy(sim: Sim, id: PlaceId): Barrier | null {
  const { cave } = PLACES[id];
  if (!cave || cave === 'open') return null;
  const outside = getArea(mouthOf(id as AreaId).area);
  const { shut } = outside.places.find((o) => o.id === id)!;
  return (shut === undefined ? keyTo(sim.state.player.pack, cave) === null && !holdsGear(sim, id) : sim.nodeOn(outside, shut) !== null) ? cave : null;
}

/** The same for somebody who may have left a bag in there: whoever has goes in for it. */
export const barredBy = (sim: Sim, id: PlaceId): Barrier | null => (leftInside(sim, id) ? null : shutBy(sim, id));

/** Through the mouth of a cave, in or out. */
export function goThrough(sim: Sim, id: PlaceId): void {
  if (sim.area.cave) comeOut(sim, mouthOf(sim.area.id));
  else {
    loseSight(sim, false);
    sendOff(sim, sim.area.id);
    putDown(sim, id as AreaId, getArea(id as AreaId).spawn, -Math.PI / 2);
    // Nobody who had come as far as the way out is waiting there.
    postGuards(sim, id as AreaId);
  }
  const bag = sim.area.cave ? undefined : leftInside(sim, id);
  sim.emit({ type: 'entered', area: sim.state.player.area, ...(bag && { left: true, ...notTheirs(sim, bag) }) });
}

/**
 * Nobody new comes for a moment, but not again and again for whoever goes in and out. A raid that is on its way takes at least as long. One that the player has slipped away from is
 * nobody new. If it held to that moment as well, the night would mostly be over by then, and a cave would be the way to be rid of every raid. But its signs have to be noticed first.
 */
function comeOut(sim: Sim, mouth: { area: AreaId; x: number; y: number }): void {
  putDown(sim, mouth.area, { x: mouth.x, y: mouth.y + OUTSIDE }, Math.PI / 2);
  catchBreath(sim);
}

/** What has just been said, for whoever is on the open map again. */
export function catchBreath(sim: Sim): void {
  const s = sim.state;
  const p = s.player;
  if (p.held || !s.quiet || s.tick - s.quiet >= QUIET_AGAIN * TICK_RATE) {
    s.quiet = s.tick + QUIET_OUT * TICK_RATE;
    // Nobody has been waiting at the door. Those who have given up for this night do not begin it anew.
    if (s.visits) s.visits.lull = quietLeft(sim, s.visits.lull);
  }
  p.held = false;
  const { raid } = s.attention;
  const soonest = Math.max(raid?.left ? 0 : s.quiet, s.tick + RAID.regroup * TICK_RATE);
  if (raid && !raid.group && !raid.over && raid.at < soonest) putOff(sim, raid, soonest, nearness(sim, raid));
}
