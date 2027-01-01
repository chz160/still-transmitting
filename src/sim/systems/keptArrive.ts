import { KEPT, VISIT_CROWD, VISIT_LULL, VISITORS_LEAVE, VISITS, type KeptType } from '../../data/enemies.ts';
import { CALLER, DT, HOLLOW, KEPT_AI as AI, PACK, TICK_RATE } from '../../data/tuning.ts';
import { AFTER } from '../../data/after.ts';
import type { Point } from '../path.ts';
import type { Sim } from '../sim.ts';
import type { AreaId, Kept } from '../types.ts';
import { groundAt, isWater, type Area } from '../world/area.ts';
import { circle } from './keptBrain.ts';
import { isHaven, isSilent } from './after.ts';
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

/** Clears a map of them, or of `who` of them. Whoever was there has gone somewhere else after a time in which the player did not see them. */
export function sendOff(sim: Sim, area: AreaId, who: (k: Kept) => boolean = () => true): void {
  const s = sim.state;
  s.kept = s.kept.filter((k) => k.area !== area || !who(k));
  for (const id of Object.keys(s.groups).map(Number)) if (!s.kept.some((k) => k.group === id)) delete s.groups[id];
}

/** Room for a body on a tile, on dry land, clear of anything built and out of any fire's light. In the middle, because that is where routes run. */
export function room(sim: Sim, x: number, y: number, radius: number, a: Area = sim.area): Point | null {
  const at = { x: Math.floor(x) + 0.5, y: Math.floor(y) + 0.5 };
  // At its edge, a cliff or trunk beside it may leave the body no room.
  return sim.paths.open(a, Math.floor(at.x), Math.floor(at.y)) && !isWater(groundAt(a, at.x, at.y)) && !isHaven(sim, at, a.id, AFTER.transmit.edge) && !sim.base.at(a, Math.floor(at.y) * a.w + Math.floor(at.x)) && !fireAt(sim, at) && fits(sim, a, at, radius) ? at : null;
}

/** The direction that somebody comes from, in radians, and how far to either side of it. */
export interface Way {
  from: number;
  side: number;
}

/**
 * Puts a new Kept somewhere out of sight from which it can walk to the player. Returns nothing if there is no such place. Closed walls around the
 * player are no such reason: it comes as far as those.
 */
export function arrive(sim: Sim, type: KeptType, way?: Way): Kept | null {
  const p = sim.state.player;
  // Most places that have room can also be walked from. Where so many cannot, the player is somewhere shut off, and looking on would only cost time.
  let failed = 0;
  for (let i = 0; i < 80 && failed < AI.arriveTries; i++) {
    // From the side that they were expected on, unless that turns out to be no good.
    const ang = way && i < 40 && failed < AI.arriveTries / 2 ? way.from + sim.rng.range(-way.side, way.side) : sim.rng.range(-Math.PI, Math.PI);
    const r = sim.rng.range(AI.arriveAt[0], AI.arriveAt[1]);
    const at = room(sim, p.x + Math.cos(ang) * r, p.y + Math.sin(ang) * r, KEPT[type].radius);
    if (!at) continue;
    if (sim.paths.shutOff(sim.area, at, p) || sim.paths.find(sim.area, at, p, { near: 1, limit: AI.arriveSearch })) return spawnKept(sim, type, at.x, at.y);
    failed++;
  }
  return null;
}

/** Puts a whole group down out of sight, close together. The first of them decides where. */
export function arriveTogether(sim: Sim, types: readonly KeptType[], raid = false, way?: Way): Kept[] {
  const first = arrive(sim, types[0]!, way);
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
  const about = sim.state.kept.filter((k) => k.area === caller.area && k.mode !== 'down');
  if (about.length >= PACK.most) return;
  // Nor to a raid that nobody leads.
  if (isSilent(sim) && sim.state.groups[caller.group]?.raid) return;
  const k = arrive(sim, 'watcher');
  if (!k) return;
  if (!caller.group) bind(sim, [caller]);
  join(sim, k, caller.group);
  circle(sim, k, AI.waitFirst);
}

/** Draws a Hollow to a place some way from the player. It has heard nothing: it comes feeling its way, and finds only those who make a noise. */
function drawNear(sim: Sim, k: Kept): void {
  const p = sim.state.player;
  const from = Math.atan2(k.y - p.y, k.x - p.x);
  for (let i = 0; i < 20; i++) {
    const ang = from + sim.rng.range(-1, 1);
    const r = sim.rng.range(HOLLOW.comesTo[0], HOLLOW.comesTo[1]);
    const at = room(sim, p.x + Math.cos(ang) * r, p.y + Math.sin(ang) * r, KEPT[k.type].radius);
    const route = at && sim.paths.find(sim.area, k, at);
    if (!route) continue;
    k.route = route;
    return;
  }
}

/** The place of a Watcher that has gone for good is taken at once, unless they have given up for the night. */
export function vacate(sim: Sim, k: Kept): void {
  if (sim.state.visits && sim.state.visits.lull >= 0 && k.type === 'watcher') sim.state.visits.lull = VISIT_LULL;
}

/**
 * Lets every type be met on the test island. One Watcher is always about, or on its way. The others go by the moment that the clock passes,
 * so a night that is skipped brings nobody.
 */
export function stepVisits(sim: Sim): void {
  const { groups, kept, player, visits } = sim.state;
  if (player.area !== 'test' || !visits) return;
  // By who is there and not only by who leaves, because they go in more ways than one, and there may be no room to arrive at once.
  visits.lull = kept.some((k) => k.type === 'watcher' && k.mode !== 'down') ? 0 : visits.lull + DT;
  if (visits.lull >= VISIT_LULL) {
    arrive(sim, 'watcher');
    visits.lull = 0;
  }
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
    for (const k of arriveTogether(sim, v.types)) if (KEPT[k.type].blind) drawNear(sim, k);
  }
}
