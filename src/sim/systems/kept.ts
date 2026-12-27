import { KEPT, type KeptDef, type KeptType } from '../../data/enemies.ts';
import { COMBAT, DT, KEPT_AI as AI, PLAYER } from '../../data/tuning.ts';
import { angleDiff, moveBody, turnToward } from '../move.ts';
import { lineClear } from '../path.ts';
import type { Sim } from '../sim.ts';
import type { Kept, KeptMode } from '../types.ts';
import { G, groundAt } from '../world/area.ts';
import { getArea } from '../world/world.ts';
import { weaponStats } from './context.ts';
import { canHit, chase, escape, fits, follow, hop, isLookout, offRing, orbit, planLookout, separate, still, strikeRange } from './keptMove.ts';
import { hurtPlayer } from './player.ts';

export function spawnKept(sim: Sim, type: KeptType, x: number, y: number): Kept {
  const k: Kept = {
    id: sim.id(), area: sim.state.player.area, x, y, prevX: x, prevY: y, facing: 0, vx: 0, vy: 0,
    type, hp: KEPT[type].hp, mode: 'watch', t: 0, until: sim.rng.range(AI.boldAfter[0], AI.boldAfter[1]), next: 'circle', spin: sim.rng.sign(), feint: false, bold: 0, chased: 0,
    route: [], plan: 0, stuck: 0,
  };
  sim.state.kept.push(k);
  return k;
}

/** What a Kept knows this tick. */
interface Senses {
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

function sense(sim: Sim, k: Kept): Senses {
  const p = sim.state.player;
  const def = KEPT[k.type];
  const dx = p.x - k.x;
  const dy = p.y - k.y;
  const d = Math.hypot(dx, dy) || 0.01;
  const see = d < AI.sightRange && lineClear(sim, getArea(k.area), k, p, 'sight');
  return { def, dx, dy, d, toPlayer: Math.atan2(dy, dx), see, watched: see && facingIt(sim, k) < AI.staredAt, wounded: k.hp < def.hp * AI.woundedBelow };
}

/** How far the player would have to turn to face it, 0 to π. */
const facingIt = (sim: Sim, k: Kept) => Math.abs(angleDiff(Math.atan2(k.y - sim.state.player.y, k.x - sim.state.player.x), sim.state.player.facing));

function enter(k: Kept, mode: KeptMode, until = 0): void {
  k.mode = mode;
  k.t = 0;
  k.until = until;
  k.route = [];
  k.plan = 0;
  k.stuck = 0;
}

const watchAgain = (sim: Sim, k: Kept) => enter(k, 'watch', sim.rng.range(AI.boldAfter[0], AI.boldAfter[1]));

/** Joins the fight, going round by whichever side leads behind the player's back. */
function circle(sim: Sim, k: Kept, wait: readonly [number, number]): void {
  const p = sim.state.player;
  const side = angleDiff(Math.atan2(k.y - p.y, k.x - p.x), p.facing);
  if (Math.abs(side) > 0.3 && Math.abs(side) < 2.6) k.spin = side > 0 ? 1 : -1;
  k.next = 'circle';
  enter(k, 'circle', sim.rng.range(wait[0], wait[1]));
}

function flee(sim: Sim, k: Kept): void {
  enter(k, 'flee');
  sim.emit({ type: 'keptFlee', id: k.id, x: k.x, y: k.y });
}

/** At most a few attack at once, however many there are; the rest wait their turn on the ring. */
function mayAttack(sim: Sim, k: Kept): boolean {
  const busy = sim.state.kept.filter((o) => o !== k && o.area === k.area && (o.mode === 'charge' || o.mode === 'strike')).length;
  return busy < AI.maxAttackers;
}

/** Whether the player has just begun a swing that it could step back from. Checked once per swing. */
function readsSwing(sim: Sim, s: Senses): boolean {
  const { act, weapon } = sim.state.player;
  if (act?.kind !== 'attack' || act.t > 0) return false;
  const w = weaponStats(weapon);
  return !w.ranged && s.d < w.reach + COMBAT.aimSlack + 0.2 && sim.rng.chance(s.def.evade);
}

/** Hops back, then either circles again or charges straight in to punish a swing that missed. */
function evade(k: Kept, next: 'circle' | 'charge'): void {
  enter(k, 'evade', AI.hopTime);
  k.next = next;
}

/**
 * One entry per mode. A new type of Kept adds modes here, or changes how it moves between them through its numbers in `data/enemies.ts`.
 */
const MODES: Record<KeptMode, (sim: Sim, k: Kept, s: Senses) => void> = {
  /** Stands off and stares. Frozen while looked at; ignoring it makes it bolder. */
  watch(sim, k, s) {
    k.chased = Math.max(0, k.chased - AI.calm * DT);
    if (s.d < AI.retreatAt) return enter(k, 'retreat');
    if (s.d < AI.watchMax + 4) k.bold += DT * (s.watched ? AI.boldWatched : 1);
    if (k.bold > k.until) {
      sim.emit({ type: 'keptSpot', id: k.id, x: k.x, y: k.y });
      return circle(sim, k, AI.waitFirst);
    }
    const p = sim.state.player;
    const off = offRing(p, k);
    // Well outside the ring it is out of the picture, so nobody is really staring at it there.
    if (!s.watched || off > AI.watchSlack) {
      // One that was waiting to change its lookout must not wait when the player walks away.
      if (off > 0) k.plan = Math.min(k.plan, AI.replan);
      let going = isLookout(p, k.route.at(-1));
      if (!going && k.plan <= 0 && planLookout(sim, k)) {
        going = true;
        k.plan = off > 0 ? AI.replan * 2 : sim.rng.range(AI.shiftAfter[0], AI.shiftAfter[1]);
      }
      const speed = s.def.speed * (off > AI.hurryAt ? AI.keepUp : AI.creep);
      if (!going || !follow(sim, k, speed)) {
        if (off > 0) chase(sim, k, p, speed);
        else {
          still(k);
          k.route = [];
          k.plan = Math.max(k.plan, AI.replan);
        }
      }
    } else still(k);
    k.facing = turnToward(k.facing, s.toPlayer, 6 * DT);
  },

  /** Keeps its distance from a player who walks up to it. */
  retreat(sim, k, s) {
    if (s.d < AI.retreatAt + 3) k.chased += DT;
    escape(sim, k, 8, s.def.speed * 0.85);
    if (cornered(sim, k, s)) return;
    if (k.chased > AI.leaveAfterChase) flee(sim, k);
    else if (k.t > 0.8 && s.d > AI.retreatAt + 1.5) watchAgain(sim, k);
  },

  /** In a fight, going round the player and waiting for an opening. */
  circle(sim, k, s) {
    if (s.d > AI.sightRange + 4) {
      k.bold = 0;
      return watchAgain(sim, k);
    }
    if (readsSwing(sim, s)) return evade(k, 'charge');
    if (s.d > AI.circleMax + 0.4) chase(sim, k, sim.state.player, s.def.speed * 0.75);
    else orbit(sim, k, s.d, AI.circleMin, AI.circleMax, s.def.speed * (s.d < AI.circleMin - 0.8 ? 0.8 : 0.5));
    k.facing = turnToward(k.facing, s.toPlayer, 9 * DT);
    // A turned back is an invitation.
    const wait = k.until * (facingIt(sim, k) > 2 ? AI.waitBehind : 1);
    // Going round usually brings the player back into view. If it does not, it comes in by a route instead of waiting for ever.
    if (k.t < wait + (s.see ? 0 : 1.5) || s.d > AI.circleMax + 1.5) return;
    if (!mayAttack(sim, k)) return circle(sim, k, AI.waitShort);
    k.feint = sim.rng.chance(AI.feintChance);
    k.next = 'circle';
    enter(k, 'charge', AI.chargeTime);
  },

  /** Runs in. A feint stops short and never raises its arm, so a raised arm always means a blow. */
  charge(sim, k, s) {
    // One that is punishing a miss does not hop away a second time, or it would go in and out for as long as the button is held.
    if (k.next !== 'charge' && readsSwing(sim, s)) return evade(k, 'charge');
    const reachable = chase(sim, k, sim.state.player, s.def.speed);
    // Going round by a ramp takes as long as it takes. The clock runs once the way is straight.
    if (k.route.length > 1 && k.t < AI.detourTime) k.until = k.t + AI.chargeTime;
    if (s.see) k.facing = turnToward(k.facing, s.toPlayer, 10 * DT);
    if (k.feint && s.d < AI.feintStop) return circle(sim, k, AI.waitShort);
    if (s.d < strikeRange(k) && canHit(sim, getArea(k.area), k, sim.state.player)) {
      enter(k, 'strike');
      sim.emit({ type: 'keptWindup', id: k.id, x: k.x, y: k.y, seconds: s.def.windup });
    } else if (!reachable || k.t > k.until) circle(sim, k, AI.waitLong);
  },

  /** Raises an arm, then lunges. It is committed: nothing but the end of the blow stops it. */
  strike(sim, k, s) {
    // Tracks the player for the first half of the wind-up only, so that a dodge or sidestep works.
    if (k.t < s.def.windup * 0.5) k.facing = turnToward(k.facing, s.toPlayer, 7 * DT);
    const a = getArea(k.area);
    if (k.t > s.def.windup - AI.leapTime && s.d > PLAYER.radius + s.def.radius + 0.25) {
      const step = (s.def.leap / AI.leapTime) * DT;
      moveBody(sim, a, k, Math.cos(k.facing) * step, Math.sin(k.facing) * step, s.def.radius);
    } else still(k);
    if (k.t < s.def.windup) return;
    const p = sim.state.player;
    const now = sense(sim, k);
    const lands = now.d < s.def.reach + PLAYER.radius && Math.abs(angleDiff(now.toPlayer, k.facing)) < AI.strikeArc / 2 && canHit(sim, a, k, p);
    const hit = lands && hurtPlayer(sim, s.def.damage, now.dx / now.d, now.dy / now.d);
    sim.emit({ type: 'keptStrike', id: k.id, x: k.x, y: k.y, hit });
    k.vx = k.vy = 0;
    enter(k, 'recover', hit ? AI.recoverAfterHit : s.def.recover);
    k.next = hit ? 'evade' : 'circle';
  },

  /** Open to a counter. Backs off after landing a blow. */
  recover(sim, k, s) {
    still(k);
    if (k.t < k.until) return;
    if (s.wounded) flee(sim, k);
    else if (k.next === 'evade') evade(k, 'circle');
    else circle(sim, k, AI.waitLong);
  },

  /** Hopping back out of reach. */
  evade(sim, k, s) {
    k.facing = turnToward(k.facing, s.toPlayer, 12 * DT);
    const room = hop(sim, k);
    if (room && k.t < k.until) return;
    if (k.next === 'charge' && mayAttack(sim, k)) {
      // Plants its feet and springs, or it would drift back too long to catch the swing's recovery.
      k.vx = k.vy = 0;
      k.feint = false;
      enter(k, 'charge', AI.chargeTime);
    } else circle(sim, k, AI.waitLong);
  },

  /** Just hit. Then it breaks away, so that one hit never leads to an endless chain of them. */
  stagger(sim, k, s) {
    still(k);
    if (k.t < k.until) return;
    if (s.wounded) flee(sim, k);
    else evade(k, 'circle');
  },

  /** Beaten or fed up. Gone for good once out of sight. */
  flee(sim, k, s) {
    escape(sim, k, 12, s.def.speed * AI.fleeSpeed);
    if (cornered(sim, k, s)) return;
    if (s.d > AI.goneAt || (k.t > AI.goneAfter && !s.see && s.d > AI.watchMin)) leave(sim, k);
  },

  down(sim, k) {
    still(k);
    if (k.t > AI.bodyStays) leave(sim, k);
  },
};

/** With nowhere left to run, it turns and fights. */
function cornered(sim: Sim, k: Kept, s: Senses): boolean {
  if (k.stuck < AI.stuckFor || s.d > AI.circleMin) return false;
  k.feint = false;
  if (k.mode === 'retreat') sim.emit({ type: 'keptSpot', id: k.id, x: k.x, y: k.y });
  enter(k, 'charge', AI.chargeTime);
  return true;
}

export function stepKept(sim: Sim): void {
  const p = sim.state.player;
  for (const k of [...sim.state.kept]) {
    if (k.area !== p.area) continue;
    k.t += DT;
    k.plan -= DT;
    MODES[k.mode](sim, k, sense(sim, k));
  }
  separate(sim);
}

function leave(sim: Sim, k: Kept): void {
  sim.state.kept.splice(sim.state.kept.indexOf(k), 1);
  // The test island always has one Watcher about. On the real island, attention decides who comes (#18).
  if (k.area === 'test') arrive(sim, k.type);
}

/** Puts a new Kept somewhere out of sight from which it can walk to the player. */
function arrive(sim: Sim, type: KeptType): void {
  const p = sim.state.player;
  const a = sim.area;
  for (let i = 0; i < 80; i++) {
    const ang = sim.rng.range(-Math.PI, Math.PI);
    const r = sim.rng.range(AI.arriveAt[0], AI.arriveAt[1]);
    // The middle of the tile, because that is where routes run: at its edge, a cliff or trunk beside it may leave the body no room.
    const at = { x: Math.floor(p.x + Math.cos(ang) * r) + 0.5, y: Math.floor(p.y + Math.sin(ang) * r) + 0.5 };
    if (!sim.paths.open(a, Math.floor(at.x), Math.floor(at.y)) || groundAt(a, at.x, at.y) === G.shallow || !fits(sim, a, at, KEPT[type].radius)) continue;
    if (!sim.paths.find(a, at, p, { near: 1 })) continue;
    spawnKept(sim, type, at.x, at.y);
    return;
  }
}

export function hurtKept(sim: Sim, k: Kept, damage: number, dx: number, dy: number): void {
  if (k.mode === 'down') return;
  const def = KEPT[k.type];
  // Hitting it after it has struck is the reward for reading the attack. Hitting a raised arm only grazes, and does not stop it.
  const committed = k.mode === 'strike';
  const dealt = damage * (k.mode === 'recover' ? COMBAT.openBonus : committed ? COMBAT.graze : 1);
  k.hp -= dealt;
  const knock = def.knock * (committed ? 0.25 : 1);
  moveBody(sim, getArea(k.area), k, dx * knock, dy * knock, def.radius);
  const dead = k.hp <= 0;
  if (dead) {
    k.hp = 0;
    enter(k, 'down');
  } else if (!committed && k.mode !== 'stagger') enter(k, 'stagger', AI.staggerTime);
  sim.emit({ type: 'keptHit', id: k.id, x: k.x, y: k.y, dx, dy, damage: dealt, dead });
}
