import { SPORES } from '../../data/hazards.ts';
import { NODES } from '../../data/nodes.ts';
import { PLACES } from '../../data/places.ts';
import { DT, PLAYER, TICK_RATE } from '../../data/tuning.ts';
import { moveBody } from '../move.ts';
import { keyTo } from '../pack.ts';
import type { Sim } from '../sim.ts';
import type { Input } from '../types.ts';
import { defeat } from './needs.ts';
import { barredBy } from './ways.ts';

/**
 * What spores do to somebody without the mask. Nobody gets past them, because they stop a body like anything solid: `passes` in `move.ts` for those in a gap, and the ground of the mouth for the
 * Choir. Here is only what happens to whoever tries.
 */

/** A cough that is going on. It is a cache of the sim and not saved: whoever opens the game again in the middle of one stands on this side of the spores, and has lost what it cost. */
export interface Cough {
  t: number;
  /** The way out. */
  dx: number;
  dy: number;
}

/** Spores in front of the player that would keep them out: how far they are from touching them, and which way leads out again. */
export interface Air {
  x: number;
  y: number;
  gap: number;
  dx: number;
  dy: number;
}

/** The nearest spores that the player does not get through, or null. */
export function airAhead(sim: Sim): Air | null {
  const { area, state: { player: p } } = sim;
  if (keyTo(p.pack, 'spores') !== null) return null;
  let best: Air | null = null;
  const offer = (air: Air) => {
    if (!best || air.gap < best.gap) best = air;
  };
  for (const { id, mouth } of area.places) {
    // Every mouth opens to the south.
    if (!mouth || PLACES[id].cave !== 'spores' || p.y < mouth.y || barredBy(sim, id) === null) continue;
    offer({ ...mouth, gap: Math.hypot(Math.max(0, Math.abs(p.x - mouth.x) - SPORES.mouth), Math.max(0, p.y - mouth.y - PLAYER.radius)), dx: 0, dy: 1 });
  }
  for (const n of area.nodes) {
    if (NODES[n.kind].harvest !== 'pass' || !sim.nodeOn(area, n.tile)) continue;
    const [x, y] = [p.x - n.x, p.y - n.y];
    const gap = Math.max(0, Math.hypot(x, y) - NODES[n.kind].radius - PLAYER.radius);
    // They stand in a doorway, so the way out is straight ahead and not into its frame.
    const across = Math.abs(x) > Math.abs(y);
    offer({ x: n.x, y: n.y, gap, dx: across ? Math.sign(x) : 0, dy: across ? 0 : Math.sign(y) || 1 });
  }
  return best;
}

/** How much of a direction points into them. */
const inward = (o: { dx: number; dy: number }, x: number, y: number): number => -(x * o.dx + y * o.dy);
const pointsIn = (o: { dx: number; dy: number }, x: number, y: number): boolean => inward(o, x, y) > SPORES.into * (Math.hypot(x, y) || 1);

/** They have breathed it in. It breaks off whatever they were doing, may be the end of them, and gives no protection against anybody else. */
export function choke(sim: Sim, air: Air): void {
  const p = sim.state.player;
  const { tick } = sim.state;
  // By a clock of its own: somebody who starves loses health all the time, and that is no shelter from it.
  const damage = p.grace <= 0 && tick - sim.choked >= SPORES.again * TICK_RATE ? SPORES.damage : 0;
  if (damage) {
    p.hp -= damage;
    p.sinceHurt = 0;
    sim.choked = tick;
  }
  Object.assign(p, { act: null, dodge: null, vx: 0, vy: 0, striking: false });
  sim.leans = 0;
  sim.cough = { t: 0, dx: air.dx, dy: air.dy };
  sim.tried = { dx: air.dx, dy: air.dy };
  sim.emit({ type: 'cough', x: p.x, y: p.y, dx: air.dx, dy: air.dy, damage });
  if (p.hp > 0) return;
  sim.cough = null;
  defeat(sim, 'spores');
}

/** Each time takes a new try: a stick that is still held as it was the last time is none, whatever has happened to them since. With the mask there is nothing left to try, and they walk on. */
export function letGo(sim: Sim, { move }: Input): void {
  if (sim.tried && (keyTo(sim.state.player.pack, 'spores') !== null || Math.hypot(move.x, move.y) <= PLAYER.deadZone || !pointsIn(sim.tried, move.x, move.y))) sim.tried = null;
}

/** After the player has moved: whether they were held up by spores that they went on into. `roll` is the dodge that carried them, if one did. */
export function meetSpores(sim: Sim, roll: { dx: number; dy: number } | null): void {
  const p = sim.state.player;
  const air = airAhead(sim);
  const [vx, vy] = roll ? [roll.dx, roll.dy] : [p.vx, p.vy];
  if (!air || air.gap > SPORES.touch || !pointsIn(air, vx, vy)) {
    sim.leans = 0;
    return;
  }
  if (roll) return choke(sim, air);
  if (sim.tried) return;
  // Somebody who still comes nearer is not leaning into them yet.
  if (inward(air, p.x - p.prevX, p.y - p.prevY) > inward(air, vx, vy) * DT * 0.5) sim.leans = 0;
  else if ((sim.leans += DT) >= SPORES.leans) choke(sim, air);
}

/** Whether the hands are not free yet. */
export const coughs = (sim: Sim): boolean => sim.cough !== null && sim.cough.t < SPORES.lasts;

/**
 * One tick of it. Returns how fast the feet are, as a part of the usual, or null once it is over. Being driven back is a walk like any other: it goes round what stands there and stops at walls,
 * water and cliffs. `anew`: the button has gone down for something else, which is the end of standing there.
 */
export function stepCough(sim: Sim, anew: boolean): number | null {
  const c = sim.cough;
  const p = sim.state.player;
  if (!c || p.act) return (sim.cough = null);
  const was = c.t;
  c.t += DT;
  if (was < SPORES.push) {
    // It slows down evenly, and ends where it should whatever the length of a tick.
    const at = (t: number) => SPORES.back * (1 - (1 - Math.min(1, t / SPORES.push)) ** 2);
    const by = at(c.t) - at(was);
    moveBody(sim, sim.area, p, c.dx * by, c.dy * by, PLAYER.radius);
    p.facing = Math.atan2(-c.dy, -c.dx);
    return 0;
  }
  if (c.t < SPORES.lasts) return sim.tried ? 0 : SPORES.pace;
  return sim.tried && !anew ? 0 : (sim.cough = null);
}
