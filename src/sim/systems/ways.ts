import type { PlaceId } from '../../data/places.ts';
import type { Sim } from '../sim.ts';
import type { AreaId } from '../types.ts';
import { getArea } from '../world/world.ts';
import { prepareAnimals } from './animals.ts';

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
  sim.paths.prepare(sim.area);
  prepareAnimals(sim.area);
}

/** Whether something in there still belongs to the player, so that they may go back for it whatever else keeps the cave shut. */
export const leftInside = (sim: Sim, id: PlaceId): boolean => sim.state.packs.some((k) => k.area === id);

/** Through the mouth of a cave, in or out. */
export function goThrough(sim: Sim, id: PlaceId): void {
  if (sim.area.cave) {
    const { mouth } = getArea('island').places.find((o) => o.id === id)!;
    putDown(sim, 'island', { x: mouth!.x, y: mouth!.y + OUTSIDE }, Math.PI / 2);
  } else putDown(sim, id as AreaId, getArea(id as AreaId).spawn, -Math.PI / 2);
  sim.emit({ type: 'entered', area: sim.state.player.area, ...(!sim.area.cave && leftInside(sim, id) && { left: true }) });
}
