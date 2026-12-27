import { KEPT } from '../../data/enemies.ts';
import { LIGHTS } from '../../data/light.ts';
import { BREAKER, CALLER, COMBAT, DT, KEPT_AI as AI, PACK, PLAYER } from '../../data/tuning.ts';
import { angleDiff, moveBody, turnToward } from '../move.ts';
import type { Sim } from '../sim.ts';
import type { Kept, KeptMode } from '../types.ts';
import { getArea } from '../world/world.ts';
import { arrive, spawnKept, stepVisits } from './keptArrive.ts';
import { circle, cornered, enter, evade, flee, isWounded, mayAttack, mayLand, readsSwing, rejoin, sense, watchAgain, windUp, type Mode, type Senses } from './keptBrain.ts';
import { ally, lose, panics, patience, rally, sendHelp, takeSide } from './keptGroup.ts';
import { canHit, chase, escape, fearsLight, fireAt, follow, hop, isLookout, offRing, orbit, planLookout, ringOf, separate, still, strikeRange } from './keptMove.ts';
import { aimOf, ROLE_MODES } from './keptRoles.ts';
import { stepNoise } from './noise.ts';
import { hurtPlayer } from './player.ts';
import { preyFor } from './quarry.ts';

export { spawnKept };

/**
 * One entry per mode. A new type of Kept adds modes here, or changes how it moves between them through its numbers in `data/enemies.ts`.
 */
const MODES: Record<KeptMode, Mode> = {
  ...ROLE_MODES,

  /** Stands off and stares. Frozen while looked at; ignoring it makes it bolder. */
  watch(sim, k, s) {
    k.chased = Math.max(0, k.chased - AI.calm * DT);
    if (s.d < AI.retreatAt) return enter(k, 'retreat');
    if (s.d < AI.watchMax + 4) k.bold += DT * (s.watched ? AI.boldWatched : 1);
    if (k.bold > k.until) {
      sim.emit({ type: 'keptSpot', id: k.id, x: k.x, y: k.y });
      rally(sim, k);
      return circle(sim, k, AI.waitFirst);
    }
    if (keepsToTheDark(sim, k, s, AI.creep)) return;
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
    if (s.def.calls) return enter(k, 'lead');
    if (s.d > AI.sightRange + 4) {
      k.bold = 0;
      return watchAgain(sim, k);
    }
    if (readsSwing(sim, s)) return evade(k, 'charge');
    if (s.def.wrecks && k.grudge <= 0 && s.d > BREAKER.inTheWay && preyFor(sim, k, BREAKER.notices)) return enter(k, 'wreck');
    if (keepsToTheDark(sim, k, s, 0.5)) {
      if (k.t > PACK.edgeTime) {
        k.bold = 0;
        watchAgain(sim, k);
      }
      return;
    }
    takeSide(sim, k);
    const { near, far } = ringOf(sim, k);
    if (s.d > far + 0.4) chase(sim, k, sim.state.player, s.def.speed * 0.75);
    else orbit(sim, k, s.d, near, far, s.def.speed * (s.d < near - 0.8 ? 0.8 : 0.5));
    k.facing = turnToward(k.facing, s.toPlayer, 9 * DT);
    // A turned back is an invitation.
    const wait = k.until * patience(sim, k);
    // Going round usually brings the player back into view. If it does not, it comes in by a route instead of waiting for ever.
    if (k.t < wait + (s.see ? 0 : 1.5) || s.d > far + 1.5) return;
    if (!mayAttack(sim, k)) return circle(sim, k, AI.waitShort);
    k.feint = sim.rng.chance(AI.feintChance);
    k.next = 'circle';
    // The slow ones, and those that start from the edge of a light, need longer to get there.
    enter(k, 'charge', Math.max(AI.chargeTime, s.d / s.def.speed + 0.7));
    sim.emit({ type: 'keptCharge', id: k.id, x: k.x, y: k.y });
  },

  /** Runs in. A feint stops short and never raises its arm, so a raised arm always means a blow. */
  charge(sim, k, s) {
    // One that is punishing a miss does not hop away a second time, or it would go in and out for as long as the button is held.
    if (k.next !== 'charge' && readsSwing(sim, s)) return evade(k, 'charge');
    // Someone who has made it to a fire is safe there, unless this one has no other way out.
    if (k.next !== 'charge' && fearsLight(sim, k) && fireAt(sim, sim.state.player)) return circle(sim, k, AI.waitShort);
    const inRange = () => s.d < strikeRange(k) && canHit(sim, getArea(k.area), k, sim.state.player);
    if (!k.feint && !mayLand(sim, k) && inRange()) {
      // Another blow is on its way. It stands ready until there is room for its own.
      still(k);
      k.facing = turnToward(k.facing, s.toPlayer, 10 * DT);
      if (k.t > k.until) circle(sim, k, AI.waitShort);
      return;
    }
    const reachable = chase(sim, k, sim.state.player, s.def.speed);
    // Going round by a ramp takes as long as it takes. The clock runs once the way is straight.
    if (k.route.length > 1 && k.t < AI.detourTime) k.until = k.t + AI.chargeTime;
    if (s.see) k.facing = turnToward(k.facing, s.toPlayer, 10 * DT);
    if (k.feint && s.d < AI.feintStop) return circle(sim, k, AI.waitShort);
    if (inRange() && windUp(sim, k)) return;
    if (!reachable || k.t > k.until) circle(sim, k, AI.waitLong);
  },

  /** Raises an arm, then lunges. It is committed: nothing but the end of the blow stops it. */
  strike(sim, k, s) {
    // Tracks the player for the first half of the wind-up only, so that a dodge or sidestep works.
    if (k.t < s.def.windup * 0.5 && !k.prey) k.facing = turnToward(k.facing, aimOf(sim, k, s), 7 * DT);
    const a = getArea(k.area);
    if (!k.prey && k.t > s.def.windup - AI.leapTime && s.d > PLAYER.radius + s.def.radius + 0.25) {
      const step = (s.def.leap / AI.leapTime) * DT;
      moveBody(sim, a, k, Math.cos(k.facing) * step, Math.sin(k.facing) * step, s.def.radius);
    } else still(k);
    if (k.t < s.def.windup) return;
    const prey = k.prey && sim.breakables.find((b) => b.id === k.prey);
    if (prey) {
      prey.hurt(s.def.damage);
      sim.emit({ type: 'keptStrike', id: k.id, x: k.x, y: k.y, hit: true });
      return enter(k, 'recover', s.def.recover);
    }
    const p = sim.state.player;
    const now = sense(sim, k);
    const lands = now.d < s.def.reach + PLAYER.radius && Math.abs(angleDiff(now.toPlayer, k.facing)) < AI.strikeArc / 2 && canHit(sim, a, k, p);
    const hit = lands && hurtPlayer(sim, s.def.damage, now.dx / now.d, now.dy / now.d);
    sim.emit({ type: 'keptStrike', id: k.id, x: k.x, y: k.y, hit });
    k.vx = k.vy = 0;
    // The heavy ones need as long to get up again whether they hit anyone or not.
    const quick = hit && !s.def.steady;
    enter(k, 'recover', quick ? AI.recoverAfterHit : s.def.recover);
    k.next = quick ? 'evade' : 'circle';
  },

  /** Open to a counter. Backs off after landing a blow. */
  recover(sim, k, s) {
    still(k);
    if (k.t < k.until) return;
    if (s.wounded) flee(sim, k);
    else if (k.next === 'evade') breakAway(sim, k);
    else rejoin(sim, k);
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
      if (s.def.blind) enter(k, 'hunt');
      else enter(k, 'charge', AI.chargeTime);
    } else rejoin(sim, k);
  },

  /** Just hit. Then it breaks away, so that one hit never leads to an endless chain of them. */
  stagger(sim, k, s) {
    still(k);
    if (k.t < k.until) return;
    if (s.wounded) flee(sim, k);
    else breakAway(sim, k);
  },

  /** Beaten or fed up. Gone for good once out of sight. */
  flee(sim, k, s) {
    escape(sim, k, 12, s.def.speed * AI.fleeSpeed);
    if (cornered(sim, k, s)) return;
    if (s.d > AI.goneAt || (k.t > AI.goneAfter && !s.see && s.d > AI.watchMin)) leave(sim, k);
  },

  /** Lies where it fell. One that nobody comes for dies there, which is not the player's doing. */
  down(sim, k) {
    still(k);
    if (k.dead) {
      if (k.t > AI.bodyStays) leave(sim, k);
    } else if (k.t > PACK.downTime) {
      k.dead = true;
      k.t = 0;
    }
  },
};

/** Gets out of reach after an exchange. The heavy ones do not hop. */
function breakAway(sim: Sim, k: Kept): void {
  if (KEPT[k.type].steady) rejoin(sim, k);
  else evade(k, 'circle');
}

/** Paces along the edge of a fire's light while the player is in it, or gets out of it. Returns false where there is no such light. */
function keepsToTheDark(sim: Sim, k: Kept, s: Senses, part: number): boolean {
  if (!sim.lamps.length || !fearsLight(sim, k)) return false;
  const own = fireAt(sim, k);
  const fire = fireAt(sim, sim.state.player) ?? own;
  if (!fire) return false;
  const { radius } = LIGHTS[fire.kind];
  const d = Math.hypot(k.x - fire.x, k.y - fire.y);
  const speed = s.def.speed * part;
  // Not into the arms of someone who stands at the edge as well.
  if (s.d < AI.circleMin) k.spin = angleDiff(Math.atan2(k.y - fire.y, k.x - fire.x), Math.atan2(sim.state.player.y - fire.y, sim.state.player.x - fire.x)) > 0 ? 1 : -1;
  if (k.mode === 'watch' && s.watched && !own) still(k);
  else if (d > radius + PACK.edge[1] + 0.4) chase(sim, k, fire, speed);
  else orbit(sim, k, d, radius + PACK.edge[0], radius + PACK.edge[1], speed * (own ? 2 : 1), fire);
  k.facing = turnToward(k.facing, s.toPlayer, 9 * DT);
  return true;
}

export function stepKept(sim: Sim): void {
  const { player: p, kept, groups } = sim.state;
  stepNoise(sim);
  stepVisits(sim);
  sendHelp(sim);
  const here = kept.filter((k) => k.area === p.area);
  const stuck = here.map((k) => k.stuck);
  for (const k of here) {
    // One that was dragged off to safety a moment ago.
    if (!kept.includes(k)) continue;
    k.t += DT;
    k.plan -= DT;
    k.grudge = Math.max(0, k.grudge - DT);
    if (!panics(sim, k)) MODES[k.mode](sim, k, sense(sim, k));
  }
  separate(sim);
  here.forEach((k, i) => {
    // Pushed back by someone in the way, it got nowhere, whatever it covered before that.
    const v = Math.hypot(k.vx, k.vy) * DT;
    if (!k.stuck && v > 0.02 && PUSHES.has(k.mode) && Math.hypot(k.x - k.prevX, k.y - k.prevY) < v * 0.25) k.stuck = stuck[i]! + DT;
  });
  if (sim.state.tick % 30 === 0) for (const id of Object.keys(groups)) if (!kept.some((k) => k.group === Number(id))) delete groups[Number(id)];
}

/** Modes in which it means to get somewhere. */
const PUSHES: ReadonlySet<KeptMode> = new Set(['watch', 'retreat', 'circle', 'charge', 'flee', 'lead', 'fetch', 'drag', 'hunt', 'wreck']);

function leave(sim: Sim, k: Kept): void {
  const { kept } = sim.state;
  kept.splice(kept.indexOf(k), 1);
  // The test island always has one Watcher about. On the real island, attention decides who comes (#18).
  if (k.area === 'test' && k.type === 'watcher' && !k.group && !kept.some((o) => o.type === 'watcher' && o.mode !== 'down')) arrive(sim, 'watcher');
}

export function hurtKept(sim: Sim, k: Kept, damage: number, dx: number, dy: number): void {
  if (k.mode === 'down') {
    // One that still lies there can be finished off.
    if (k.dead) return;
    k.dead = true;
    k.t = 0;
    sim.emit({ type: 'keptHit', id: k.id, x: k.x, y: k.y, dx, dy, damage, dead: true });
    return;
  }
  const def = KEPT[k.type];
  // Hitting it after it has struck is the reward for reading the attack. Hitting a raised arm only grazes, and does not stop it.
  const committed = k.mode === 'strike';
  const open = k.mode === 'recover';
  const dealt = damage * (open ? COMBAT.openBonus : committed ? COMBAT.graze : 1);
  k.hp -= dealt;
  k.grudge = BREAKER.grudge;
  // Whatever it was busy with on the radio has to wait.
  if (k.mode === 'call') k.callIn = CALLER.brokenOff;
  if (def.blind) k.heard = { x: sim.state.player.x, y: sim.state.player.y };
  const knock = def.knock * (committed ? 0.25 : 1);
  moveBody(sim, getArea(k.area), k, dx * knock, dy * knock, def.radius);
  const beaten = k.hp <= 0;
  if (beaten) {
    k.hp = 0;
    k.dead = !(sim.state.kept.some((o) => ally(k, o)) && sim.rng.chance(PACK.downChance));
    enter(k, 'down');
    if (!k.dead) sim.emit({ type: 'keptDown', id: k.id, x: k.x, y: k.y });
    lose(sim, k);
  } else if (!committed) {
    if (!def.steady || open) {
      if (k.mode !== 'stagger') enter(k, 'stagger', AI.staggerTime);
    } else if (isWounded(k) && k.mode !== 'flee') flee(sim, k);
  }
  rally(sim, k);
  sim.emit({ type: 'keptHit', id: k.id, x: k.x, y: k.y, dx, dy, damage: dealt, dead: beaten && k.dead });
}
