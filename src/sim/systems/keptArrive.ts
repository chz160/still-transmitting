import { KEPT, VISIT_CROWD, VISITORS_LEAVE, VISITS, type KeptType } from '../../data/enemies.ts';
import { CALLER, KEPT_AI as AI, PACK, TICK_RATE } from '../../data/tuning.ts';
import type { Point } from '../path.ts';
import type { Sim } from '../sim.ts';
import type { Kept } from '../types.ts';
import { G, groundAt } from '../world/area.ts';
import { circle } from './keptBrain.ts';
import { bind, join } from './keptGroup.ts';
import { fireAt, fits } from './keptMove.ts';
import { dayTime } from './time.ts';

/** How the Kept come into the world. */

export function spawnKept(sim: Sim, type: KeptType, x: number, y: number): Kept {
  const { calls = 0, blind } = KEPT[type];
  const k: Kept = {
    id: sim.id(), area: sim.state.player.area, x, y, prevX: x, prevY: y, facing: 0, vx: 0, vy: 0,
    type, hp: KEPT[type].hp, mode: 'watch', t: 0, until: sim.rng.range(AI.boldAfter[0], AI.boldAfter[1]), next: 'circle', spin: sim.rng.sign(), feint: false, bold: 0, chased: 0,
    route: [], plan: 0, stuck: 0, group: 0, dead: false, ward: 0, prey: 0, heard: null, quiet: 99, calls, callIn: CALLER.first, grudge: 0,
  };
  if (blind) Object.assign(k, { mode: 'listen', until: 0 });
  sim.state.kept.push(k);
  return k;
}

/** Room for a body on a tile, on dry land and out of any fire's light. In the middle, because that is where routes run. */
function room(sim: Sim, x: number, y: number, radius: number): Point | null {
  const a = sim.area;
  const at = { x: Math.floor(x) + 0.5, y: Math.floor(y) + 0.5 };
  // At its edge, a cliff or trunk beside it may leave the body no room.
  return sim.paths.open(a, Math.floor(at.x), Math.floor(at.y)) && groundAt(a, at.x, at.y) !== G.shallow && !fireAt(sim, at) && fits(sim, a, at, radius) ? at : null;
}

/** Puts a new Kept somewhere out of sight from which it can walk to the player. Returns nothing if there is no such place. */
export function arrive(sim: Sim, type: KeptType): Kept | null {
  const p = sim.state.player;
  for (let i = 0; i < 80; i++) {
    const ang = sim.rng.range(-Math.PI, Math.PI);
    const r = sim.rng.range(AI.arriveAt[0], AI.arriveAt[1]);
    const at = room(sim, p.x + Math.cos(ang) * r, p.y + Math.sin(ang) * r, KEPT[type].radius);
    if (at && sim.paths.find(sim.area, at, p, { near: 1 })) return spawnKept(sim, type, at.x, at.y);
  }
  return null;
}

/** Puts a whole group down out of sight, close together. The first of them decides where. */
export function arriveTogether(sim: Sim, types: readonly KeptType[], raid = false): Kept[] {
  const first = arrive(sim, types[0]!);
  if (!first) return [];
  const all = [first];
  for (const type of types.slice(1)) {
    for (let i = 0; i < 40; i++) {
      const at = room(sim, first.x + sim.rng.range(-3, 3), first.y + sim.rng.range(-3, 3), KEPT[type].radius);
      if (!at || all.some((o) => Math.hypot(o.x - at.x, o.y - at.y) < 0.9) || !sim.paths.find(sim.area, at, first, { near: 1, limit: AI.ringSearch })) continue;
      all.push(spawnKept(sim, type, at.x, at.y));
      break;
    }
  }
  bind(sim, all, raid);
  return all;
}

/** Brings in one more, called by a Caller. It is out of sight at first and comes straight to the fight. */
export function reinforce(sim: Sim, caller: Kept): void {
  if (sim.state.kept.filter((k) => k.area === caller.area && k.mode !== 'down').length >= PACK.most) return;
  const k = arrive(sim, 'watcher');
  if (!k) return;
  if (!caller.group) bind(sim, [caller]);
  join(sim, k, caller.group);
  circle(sim, k, AI.waitFirst);
}

/**
 * Lets every type be met on the test island. It goes by the moment that the clock passes, so nothing has to be saved, and a night that is
 * skipped brings nobody. A game that began with nobody about stays empty.
 */
export function stepVisits(sim: Sim): void {
  const { groups, kept, player } = sim.state;
  if (player.area !== 'test' || !kept.length) return;
  const passes = (at: number) => Math.round(dayTime(sim) * TICK_RATE) === at * TICK_RATE;
  // Each of them goes when it can: an arm that is up still comes down. The Watcher that is always about has no group.
  const sendAway = () => {
    for (const g of Object.values(groups)) g.broken = true;
  };
  if (passes(VISITORS_LEAVE)) sendAway();
  for (const v of VISITS) {
    if (!passes(v.at)) continue;
    // Those who came before have had their time. Otherwise somebody who hides would never meet the later ones.
    if (kept.filter((k) => k.mode !== 'down').length >= VISIT_CROWD) sendAway();
    const all = arriveTogether(sim, v.types);
    // Something drew it here. It has nothing else to go by.
    for (const k of all) if (KEPT[k.type].blind) Object.assign(k, { mode: 'hunt', heard: { x: player.x, y: player.y }, quiet: 0 });
  }
}
