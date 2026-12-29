import { RAID } from '../../data/attention.ts';
import { KEPT } from '../../data/enemies.ts';
import { PLACES, type Barrier, type PlaceId } from '../../data/places.ts';
import { QUIET_AGAIN, QUIET_OUT } from '../../data/regions.ts';
import { TICK_RATE } from '../../data/tuning.ts';
import { keyTo } from '../pack.ts';
import type { Sim } from '../sim.ts';
import type { AreaId } from '../types.ts';
import { getArea, mouthOf } from '../world/world.ts';
import { prepareAnimals } from './animals.ts';
import { layOut, openRooms } from './caves.ts';
import { sendOff } from './keptArrive.ts';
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
  Object.assign(p, { area, x: at.x, y: at.y, prevX: at.x, prevY: at.y, vx: 0, vy: 0, facing, act: null, aim: null, dodge: null, striking: false, noise: 0, pressed: { verb: 'moved', id: 0 } });
  // There is no fog in a cave, and whoever comes out into it is in it at once.
  sim.clearFor = clearFor(sim);
  sim.paths.prepare(sim.area);
  prepareAnimals(sim.area);
  openRooms(sim);
  layOut(sim);
}

/** Whether something in there still belongs to the player, so that they may go back for it whatever else keeps the cave shut. */
export const leftInside = (sim: Sim, id: PlaceId): boolean => sim.state.packs.some((k) => k.area === id);

/** What keeps the player out of a cave now. Growth and rubble are gone for good once they are cleared, spores never. */
export function shutBy(sim: Sim, id: PlaceId): Barrier | null {
  const { cave } = PLACES[id];
  if (!cave || cave === 'open') return null;
  const outside = getArea(mouthOf(id as AreaId).area);
  const { shut } = outside.places.find((o) => o.id === id)!;
  return (shut === undefined ? keyTo(sim.state.player.pack, cave) === null : sim.nodeOn(outside, shut) !== null) ? cave : null;
}

/** Through the mouth of a cave, in or out. */
export function goThrough(sim: Sim, id: PlaceId): void {
  if (sim.area.cave) comeOut(sim, mouthOf(sim.area.id));
  else {
    loseSight(sim, false);
    sendOff(sim, sim.area.id);
    putDown(sim, id as AreaId, getArea(id as AreaId).spawn, -Math.PI / 2);
    // Guards who had come as far as the way out are not waiting there: they have gone back.
    for (const k of sim.state.kept) if (k.post && k.area === id && k.mode !== 'down') Object.assign(k, { ...k.post, prevX: k.post.x, prevY: k.post.y, vx: 0, vy: 0, mode: KEPT[k.type].blind ? 'listen' : 'guard', t: 0, bold: 0, until: 0, heard: null, quiet: 99, route: [] });
  }
  sim.emit({ type: 'entered', area: sim.state.player.area, ...(!sim.area.cave && leftInside(sim, id) && { left: true }) });
}

/**
 * Nobody new comes for a moment, but not again and again for whoever goes in and out. A raid that is on its way takes at least as long. One that the player has slipped away from is
 * nobody new. If it held to that moment as well, the night would mostly be over by then, and a cave would be the way to be rid of every raid. But its signs have to be noticed first.
 */
function comeOut(sim: Sim, mouth: { area: AreaId; x: number; y: number }): void {
  const s = sim.state;
  const p = s.player;
  putDown(sim, mouth.area, { x: mouth.x, y: mouth.y + OUTSIDE }, Math.PI / 2);
  if (p.held || !s.quiet || s.tick - s.quiet >= QUIET_AGAIN * TICK_RATE) {
    s.quiet = s.tick + QUIET_OUT * TICK_RATE;
    // Nobody has been waiting at the door.
    if (s.visits) s.visits.lull = 0;
  }
  p.held = false;
  const { raid } = s.attention;
  const soonest = Math.max(raid?.left ? 0 : s.quiet, s.tick + RAID.regroup * TICK_RATE);
  if (raid && !raid.group && !raid.over && raid.at < soonest) putOff(sim, raid, soonest, nearness(sim, raid));
}
