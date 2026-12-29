import type { PlaceId } from '../../data/places.ts';
import { QUIET_OUT } from '../../data/regions.ts';
import { TICK_RATE } from '../../data/tuning.ts';
import type { Sim } from '../sim.ts';
import type { AreaId } from '../types.ts';
import { getArea, mouthOf } from '../world/world.ts';
import { prepareAnimals } from './animals.ts';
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
  // Nobody has been waiting at the door.
  if (s.visits) s.visits.lull = 0;
  // There is no fog in a cave, and whoever comes out into it is in it at once.
  sim.clearFor = clearFor(sim);
  sim.paths.prepare(sim.area);
  prepareAnimals(sim.area);
}

/** Whether something in there still belongs to the player, so that they may go back for it whatever else keeps the cave shut. */
export const leftInside = (sim: Sim, id: PlaceId): boolean => sim.state.packs.some((k) => k.area === id);

/** Through the mouth of a cave, in or out. */
export function goThrough(sim: Sim, id: PlaceId): void {
  if (sim.area.cave) comeOut(sim, mouthOf(sim.area.id));
  else {
    loseSight(sim, false);
    sendOff(sim, sim.area.id);
    putDown(sim, id as AreaId, getArea(id as AreaId).spawn, -Math.PI / 2);
    // Guards who had come as far as the way out are not waiting there: they have gone back.
    for (const k of sim.state.kept) if (k.post && k.area === id && k.mode !== 'down') Object.assign(k, { ...k.post, prevX: k.post.x, prevY: k.post.y, vx: 0, vy: 0, mode: 'listen', t: 0, until: 0, heard: null, quiet: 99, route: [] });
  }
  sim.emit({ type: 'entered', area: sim.state.player.area, ...(!sim.area.cave && leftInside(sim, id) && { left: true }) });
}

/** Nobody comes for a moment, and a raid that is on its way takes that long as well: they have only just seen where the player is, and its signs have to be noticed first. */
function comeOut(sim: Sim, mouth: { x: number; y: number }): void {
  const s = sim.state;
  putDown(sim, 'island', { x: mouth.x, y: mouth.y + OUTSIDE }, Math.PI / 2);
  s.quiet = s.tick + QUIET_OUT * TICK_RATE;
  const { raid } = s.attention;
  if (raid && !raid.group && !raid.over && raid.at < s.quiet) putOff(sim, raid, s.quiet, nearness(sim, raid));
}
