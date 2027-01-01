import { KEPT, type KeptDef } from '../../data/enemies.ts';
import { COMBAT, KEPT_AI as AI, PACK, TICK_RATE } from '../../data/tuning.ts';
import { angleDiff } from '../move.ts';
import { lineClear } from '../path.ts';
import type { Sim } from '../sim.ts';
import type { Kept, KeptMode } from '../types.ts';
import { getArea } from '../world/world.ts';
import { weaponStats } from './context.ts';
import { groupOf } from './keptGroup.ts';
import { heldLight } from './keptMove.ts';
import { hearFrom } from './noise.ts';

/** What a Kept knows, and the moves between modes that all types share. */

export interface Senses {
  def: KeptDef;
  /** Vector, distance and angle to the player. */
  dx: number;
  dy: number;
  d: number;
  toPlayer: number;
  see: boolean;
  /** The player is facing it. */
  watched: boolean;
  wounded: boolean;
}

export type Mode = (sim: Sim, k: Kept, s: Senses) => void;

/** How far they see. In fog no farther than the player does. */
export const seesFor = (sim: Sim): number => Math.min(AI.sightRange, sim.clearFor);

export function sense(sim: Sim, k: Kept): Senses {
  const p = sim.state.player;
  const def = KEPT[k.type];
  const dx = p.x - k.x;
  const dy = p.y - k.y;
  const d = Math.hypot(dx, dy) || 0.01;
  const see = d < seesFor(sim) && lineClear(sim, getArea(k.area), k, p, 'sight');
  return { def, dx, dy, d, toPlayer: Math.atan2(dy, dx), see, watched: see && facingIt(sim, k) < AI.staredAt, wounded: isWounded(k) };
}

export const isWounded = (k: Kept) => k.hp < KEPT[k.type].hp * AI.woundedBelow;

/** Where it stands around the player: 0 is right in front of them, and ±π behind their back. */
export const sideOf = (sim: Sim, k: Kept) => angleDiff(Math.atan2(k.y - sim.state.player.y, k.x - sim.state.player.x), sim.state.player.facing);

/** How far the player would have to turn to face it, 0 to π. */
export const facingIt = (sim: Sim, k: Kept) => Math.abs(sideOf(sim, k));

export function enter(k: Kept, mode: KeptMode, until = 0): void {
  k.mode = mode;
  k.t = 0;
  k.until = until;
  k.route = [];
  k.plan = 0;
  k.stuck = 0;
  if (mode !== 'drag') k.ward = 0;
  if (mode !== 'strike' && mode !== 'recover' && mode !== 'wreck' && mode !== 'probe') k.prey = 0;
}

/** Whoever has a post goes back to it. */
export const watchAgain = (sim: Sim, k: Kept) => (k.post ? enter(k, 'guard') : enter(k, 'watch', sim.rng.range(AI.boldAfter[0], AI.boldAfter[1])));

/** Joins the fight, going round by whichever side leads behind the player's back. */
export function circle(sim: Sim, k: Kept, wait: readonly [number, number]): void {
  const side = sideOf(sim, k);
  if (Math.abs(side) > 0.3 && Math.abs(side) < 2.6) k.spin = side > 0 ? 1 : -1;
  k.next = 'circle';
  // The more of them there are, the longer each one waits its turn, or a big group would be a storm of blows.
  const more = 1 + PACK.waitMore * Math.max(0, fighters(sim, k).length - 1);
  const light = heldLight(sim, k) ? PACK.torchWait : 1;
  enter(k, 'circle', sim.rng.range(wait[0], wait[1]) * more * light);
}

export function flee(sim: Sim, k: Kept): void {
  enter(k, 'flee');
  sim.emit({ type: 'keptFlee', id: k.id, x: k.x, y: k.y });
}

/** What it does after it was hit or has struck. */
export function rejoin(sim: Sim, k: Kept): void {
  if (KEPT[k.type].blind) enter(k, 'listen', AI.replan);
  else circle(sim, k, AI.waitLong);
}

/** Everyone who is in the fight now, this one included. A Caller only looks on, and a blind one is nobody's friend. */
export const fighters = (sim: Sim, k: Kept) =>
  sim.state.kept.filter((o) => o === k || (o.area === k.area && !KEPT[o.type].calls && !KEPT[o.type].blind && !o.prey && (o.mode === 'circle' || o.mode === 'charge' || o.mode === 'strike' || o.mode === 'sweep' || o.mode === 'recover')));

const ATTACKS: ReadonlySet<KeptMode> = new Set(['charge', 'strike', 'sweep', 'hunt']);

/** At most a few attack at once, however many there are; the rest wait their turn on the ring. */
export function mayAttack(sim: Sim, k: Kept): boolean {
  const busy = sim.state.kept.filter((o) => o !== k && o.area === k.area && !o.prey && ATTACKS.has(o.mode)).length;
  return busy < AI.maxAttackers;
}

const landsAt = (sim: Sim, windup: number) => sim.state.tick + windup * TICK_RATE;

/** Whether a blow begun now would leave the player time for a dodge of its own after the last one. A blow at a structure is nobody's concern. */
export const mayLand = (sim: Sim, k: Kept) => k.prey > 0 || landsAt(sim, KEPT[k.type].windup) >= sim.state.blowAt + PACK.blowGap * TICK_RATE;

/** Raises an arm if there is room for the blow. Returns whether it did. */
export function windUp(sim: Sim, k: Kept): boolean {
  const def = KEPT[k.type];
  if (!mayLand(sim, k)) return false;
  const sweep = maySweep(sim, k) && sim.rng.chance(def.sweep!.chance);
  const { windup } = sweep ? def.sweep! : def;
  if (!k.prey) sim.state.blowAt = landsAt(sim, windup);
  enter(k, sweep ? 'sweep' : 'strike');
  sim.emit({ type: 'keptWindup', id: k.id, x: k.x, y: k.y, seconds: windup, ...(sweep && { sweep }) });
  return true;
}

/** Whether a blow that has to be dodged would be fair now. Nobody gets one who is out of breath or has only just rolled, and a limp is too slow for it. */
function maySweep(sim: Sim, k: Kept): boolean {
  const { sweep } = KEPT[k.type];
  const p = sim.state.player;
  return sweep !== undefined && !k.prey && !isWounded(k) && !p.dodge && p.stamina >= sweep.stamina && p.dodgeCd <= sweep.ready;
}

/** Whether the player has just begun a swing that it could step back from. Checked once per swing. */
export function readsSwing(sim: Sim, s: Senses): boolean {
  const { act } = sim.state.player;
  if (act?.kind !== 'attack' || act.t > 0) return false;
  // Not what is in the hand: a bow without arrows fights with fists.
  const w = weaponStats(act.weapon);
  return !w.ranged && s.d < w.reach + COMBAT.aimSlack + 0.2 && sim.rng.chance(s.def.evade);
}

/** Hops back, then either circles again or charges straight in to punish a swing that missed. */
export function evade(k: Kept, next: 'circle' | 'charge'): void {
  enter(k, 'evade', AI.hopTime);
  k.next = next;
}

/** With nowhere left to run, it turns and fights. */
export function cornered(sim: Sim, k: Kept, s: Senses): boolean {
  if (k.stuck < AI.stuckFor || s.d > AI.circleMin || !mayAttack(sim, k)) return false;
  k.feint = false;
  if (k.mode === 'retreat') {
    k.bold = 0;
    sim.emit({ type: 'keptSpot', id: k.id, x: k.x, y: k.y });
  }
  if (KEPT[k.type].blind) {
    // It has to hear who stands in its way.
    const n = hearFrom(sim, k);
    if (!n) return false;
    enter(k, 'hunt');
    k.heard = { x: n.x, y: n.y };
    k.quiet = 0;
    return true;
  }
  enter(k, 'charge', AI.chargeTime);
  // Otherwise a broken nerve would send it off again at once.
  if (groupOf(sim, k)?.broken) k.next = 'charge';
  return true;
}
