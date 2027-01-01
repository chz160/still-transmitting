import { AFTER } from '../../data/after.ts';
import { RAID } from '../../data/attention.ts';
import { KEPT } from '../../data/enemies.ts';
import { SLEEP } from '../../data/sleep.ts';
import { BREAKER, CALLER, COMBAT, DT, GUARD, HOLLOW, KEPT_AI as AI, PACK, PLAYER } from '../../data/tuning.ts';
import { angleDiff, moveBody, turnToward } from '../move.ts';
import type { Point } from '../path.ts';
import type { Sim } from '../sim.ts';
import type { GuestMode, Kept, KeptMode, WardenMode } from '../types.ts';
import { getArea } from '../world/world.ts';
import { isPeaceful } from './foes.ts';
import { spawnKept, stepVisits, vacate } from './keptArrive.ts';
import { isHaven } from './after.ts';
import { stepIslandVisits } from './islandVisits.ts';
import { circle, cornered, enter, evade, flee, isWounded, mayAttack, mayLand, readsSwing, rejoin, seesFor, sense, watchAgain, windUp, type Mode, type Senses } from './keptBrain.ts';
import { beatDecoy, fallsFor, LURED_MODES } from './decoy.ts';
import { announce, ERRAND_MODES, isProbing, knock } from './keptErrands.ts';
import { ally, groupOf, lose, panics, patience, rally, sendHelp, takeSide } from './keptGroup.ts';
import { canHit, chase, escape, fearsLight, fireAt, follow, hop, isCovered, isLookout, keepsToTheDark, offRing, orbit, planLookout, ringOf, separate, still, strikeRange, viewFor, go } from './keptMove.ts';
import { hasEnough, isHeldOff } from './keptLeave.ts';
import { aimOf, ROLE_MODES } from './keptRoles.ts';
import { hearFrom } from './noise.ts';
import { hurtPlayer } from './player.ts';
import { inItsWay, inTheLight, preyFor } from './quarry.ts';
import { hurtStructure, pieceById } from './structures.ts';
import { stepGuest, strikeGuest } from './supper.ts';
import { dropLoot } from './theft.ts';
import { darkness } from './time.ts';
import { hurtWarden, inChamber, stepWarden } from './warden.ts';

export { spawnKept };

/**
 * One entry per mode. A new type of Kept adds modes here, or changes how it moves between them through its numbers in `data/enemies.ts`.
 * The Warden has a table of his own, and whoever is called to one (`stepGuest`) needs none of this.
 */
const MODES: Record<Exclude<KeptMode, WardenMode | GuestMode>, Mode> = {
  ...ROLE_MODES,
  ...ERRAND_MODES,
  ...LURED_MODES,

  /**
   * Stands at its post, looks about, and goes to see what makes a noise nearby. It takes a moment to believe its eyes. That is the player's chance to step back round the corner.
   */
  guard(sim, k, s) {
    const post = k.post ?? k;
    if (s.see && s.d < GUARD.sees) {
      still(k);
      k.route = [];
      k.facing = turnToward(k.facing, s.toPlayer, 6 * DT);
      if (!k.bold) announce(sim, k);
      k.bold += DT;
      if (k.bold < GUARD.believes) return;
      k.bold = 0;
      sim.emit({ type: 'keptSpot', id: k.id, x: k.x, y: k.y });
      rally(sim, k);
      return circle(sim, k, AI.waitFirst);
    }
    k.bold = Math.max(0, k.bold - DT);
    // Whether it goes to look at a decoy is up to `fallsFor`. Otherwise it would go to every one, however often it has seen what that is.
    const n = hearFrom(sim, k, 'rattle');
    k.quiet += DT;
    if (n && Math.hypot(n.x - post.x, n.y - post.y) < GUARD.looks) {
      if (k.quiet > HOLLOW.settled) sim.emit({ type: 'keptHear', id: k.id, x: k.x, y: k.y });
      k.heard = { x: n.x, y: n.y };
      k.quiet = 0;
    }
    const to = k.heard && k.quiet < GUARD.minds ? k.heard : post;
    if (Math.hypot(to.x - k.x, to.y - k.y) > GUARD.near) {
      if (chase(sim, k, to, s.def.speed * GUARD.pace, GUARD.near)) return;
      // No way to it. It listens for something else.
      k.quiet = GUARD.minds;
    }
    still(k);
    k.facing += Math.sin(k.t * 0.7) * GUARD.turns * DT;
  },

  /** Stands off and stares. Frozen while looked at; ignoring it makes it bolder. */
  watch(sim, k, s) {
    k.chased = Math.max(0, k.chased - AI.calm * DT);
    if (s.d < AI.retreatAt) return enter(k, 'retreat');
    if (s.d < AI.watchMax + 4 && !k.bold) announce(sim, k);
    // One that cannot get at the player has nothing to wait for, and comes to the edge of the light or to the walls the sooner. It must not stand there and stare from a little farther off all night either.
    const held = isHeldOff(sim, k);
    if (s.d < (held ? SLEEP.enemyWithin : AI.watchMax + 4)) k.bold += DT * (held ? AI.boldHeld : (s.watched ? AI.boldWatched : 1) * boldness(sim));
    if (k.bold > k.until) {
      k.bold = 0;
      sim.emit({ type: 'keptSpot', id: k.id, x: k.x, y: k.y });
      rally(sim, k);
      return circle(sim, k, AI.waitFirst);
    }
    if (keepsToTheDark(sim, k, s, AI.creep)) return;
    const p = sim.state.player;
    const view = viewFor(sim);
    const off = offRing(p, k, view);
    const covered = (at: Point) => view !== null && isCovered(sim.area, p, at, view, sim.layout);
    const under = covered(k);
    // Well outside the ring it is out of the picture, or it is under the controls, so nobody is really staring at it there.
    if (!s.watched || off > AI.watchSlack || under) {
      // One that was waiting to change its lookout must not wait when the player walks away.
      // Nor one that has lost sight of them: it is there to stare, and behind a trunk nobody would know that it does.
      if (off > 0 || !s.see || under) k.plan = Math.min(k.plan, AI.replan);
      const end = k.route.at(-1);
      let going = isLookout(p, end, view) && (k.plan > 0 || !covered(end!));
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
          if (s.see) k.plan = Math.max(k.plan, AI.replan);
          else if (k.plan <= 0) k.plan = AI.replan;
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
    // Raiders are not so easily shaken off.
    const gone = s.d > (groupOf(sim, k)?.raid ? RAID.follows : seesFor(sim) + 4);
    if (gone) k.grudge = 0;
    // First of all, because the player may be far from what it came for.
    if (s.def.wrecks && k.grudge <= 0 && !inItsWay(sim, k, s) && !inTheLight(sim, k) && preyFor(sim, k)) return enter(k, 'wreck');
    if (gone) {
      k.bold = 0;
      return watchAgain(sim, k);
    }
    if (readsSwing(sim, s)) return evade(k, 'charge');
    if (keepsToTheDark(sim, k, s, 0.5)) {
      // For those who do not go home: back to where they belong. Whoever does must not begin its wait anew here, because it may have been circling before the light held it off (`keptLeave.ts`).
      if (k.t > PACK.edgeTime && !isHeldOff(sim, k)) {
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
    const prey = k.prey ? pieceById(sim, k.prey) : null;
    // Somebody else was quicker, or the player has taken it down. The arm comes down too: this blow was never meant for anyone.
    if (k.prey && !prey) return circle(sim, k, AI.waitShort);
    // Tracks the player for the first half of the wind-up only, so that a dodge or sidestep works.
    if (k.t < s.def.windup * 0.5 && !k.prey) k.facing = turnToward(k.facing, aimOf(sim, k, s), 7 * DT);
    const a = getArea(k.area);
    if (!k.prey && k.t > s.def.windup - AI.leapTime && s.d > PLAYER.radius + s.def.radius + 0.25) {
      const step = (s.def.leap / AI.leapTime) * DT;
      moveBody(sim, a, k, Math.cos(k.facing) * step, Math.sin(k.facing) * step, s.def.radius);
    } else still(k);
    if (k.t < s.def.windup) return;
    if (prey) {
      if (isProbing(sim, k)) knock(sim, k, prey);
      else hurtStructure(sim, prey, s.def.damage, Math.cos(k.facing), Math.sin(k.facing));
      sim.emit({ type: 'keptStrike', id: k.id, x: k.x, y: k.y, hit: true });
      return enter(k, 'recover', s.def.recover);
    }
    beatDecoy(sim, k);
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

  /**
   * Draws back low, and strides along with the player until it swings all round. It goes by their feet: somebody who rolls is gone from in front of
   * it, and from then on (`until`) it stays where it is, and only hits what is still before it. So a roll is right in whatever direction.
   */
  sweep(sim, k, s) {
    const { sweep } = s.def;
    if (!sweep) return circle(sim, k, AI.waitShort);
    const p = sim.state.player;
    if (p.dodge) k.until = 1;
    if (!k.until) k.facing = turnToward(k.facing, s.toPlayer, 10 * DT);
    if (!k.until && s.d > sweep.apart) go(sim, k, s.toPlayer, sweep.stride);
    else still(k);
    if (k.t < sweep.windup) return;
    const now = sense(sim, k);
    const lands = now.d < sweep.reach + PLAYER.radius && (!k.until || Math.abs(angleDiff(now.toPlayer, k.facing)) < AI.strikeArc / 2);
    const hit = lands && canHit(sim, getArea(k.area), k, p) && hurtPlayer(sim, s.def.damage, now.dx / now.d, now.dy / now.d);
    sim.emit({ type: 'keptStrike', id: k.id, x: k.x, y: k.y, hit, sweep: true });
    k.vx = k.vy = 0;
    enter(k, 'recover', sweep.recover);
    k.next = 'circle';
  },

  /** Open to a counter. Backs off after landing a blow. */
  recover(sim, k, s) {
    still(k);
    if (k.t < k.until) return;
    if (s.wounded) flee(sim, k);
    // Goes on with the same piece.
    else if (k.prey) enter(k, isProbing(sim, k) ? 'probe' : 'wreck');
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
    // One that has only given up walks, unless somebody comes out after it.
    if (s.d < AI.retreatAt && !isHeldOff(sim, k)) k.until = 0;
    escape(sim, k, 12, s.def.speed * (k.t < k.until ? PACK.walkPace : AI.fleeSpeed));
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

/** How fast one that watches makes up its mind. By day it takes its time, for as long as they do no more than watch; toward night that wears off. */
function boldness(sim: Sim): number {
  const byDay = AI.boldByDay[sim.state.attention.stage];
  return byDay + (1 - byDay) * darkness(sim);
}

/** Gets out of reach after an exchange. The heavy ones do not hop. */
function breakAway(sim: Sim, k: Kept): void {
  if (KEPT[k.type].steady) rejoin(sim, k);
  else evade(k, 'circle');
}

export function stepKept(sim: Sim): void {
  const { player: p, kept, groups } = sim.state;
  sendHelp(sim);
  const here = kept.filter((k) => k.area === p.area);
  const stuck = here.map((k) => k.stuck);
  const his = inChamber(sim);
  for (const k of here) {
    // One that was dragged off to safety a moment ago.
    if (!kept.includes(k)) continue;
    k.t += DT;
    k.plan -= DT;
    k.grudge = Math.max(0, k.grudge - DT);
    if (isPeaceful(k)) {
      stepGuest(sim, k);
      continue;
    }
    if (panics(sim, k)) continue;
    const s = sense(sim, k);
    if (k.type === 'warden') stepWarden(sim, k, s);
    else if (his && k.mode !== 'down') keepOut(sim, k, s);
    else if (turnsAway(sim, k, s) || hasEnough(sim, k)) continue;
    else if (!fallsFor(sim, k, s)) MODES[k.mode as keyof typeof MODES](sim, k, s);
  }
  separate(sim);
  here.forEach((k, i) => {
    // Pushed back by someone in the way, it got nowhere, whatever it covered before that.
    const v = Math.hypot(k.vx, k.vy) * DT;
    if (!k.stuck && v > 0.02 && PUSHES.has(k.mode) && Math.hypot(k.x - k.prevX, k.y - k.prevY) < v * 0.25) k.stuck = stuck[i]! + DT;
  });
  stepVisits(sim);
  stepIslandVisits(sim);
  // Asked for anew: the visits may have put another list there, with somebody in it who has just come.
  if (sim.state.tick % 30 === 0) for (const id of Object.keys(groups)) if (!sim.state.kept.some((k) => k.group === Number(id))) delete groups[Number(id)];
}

/** Modes in which it means to get somewhere. */
const PUSHES: ReadonlySet<KeptMode> = new Set(['guard', 'watch', 'retreat', 'circle', 'charge', 'flee', 'lead', 'fetch', 'drag', 'hunt', 'wreck', 'scout', 'probe', 'lured']);

/** Nobody else goes to where the Warden stands. As long as the player is in there, those who were after them go back to their posts, and whoever has none goes away. */
function keepOut(sim: Sim, k: Kept, s: Senses): void {
  if (!k.post) {
    if (s.see) escape(sim, k, 12, s.def.speed * AI.fleeSpeed);
    else leave(sim, k);
    return;
  }
  const mode = s.def.blind ? 'listen' : 'guard';
  if (k.mode !== mode) enter(k, mode);
  Object.assign(k, { group: 0, bold: 0, heard: null, quiet: 99 });
  if (Math.hypot(k.post.x - k.x, k.post.y - k.y) > GUARD.near) chase(sim, k, k.post, s.def.speed * GUARD.pace, GUARD.near);
  else still(k);
}

/**
 * None of them goes near the mast once the beacon says what it is for. One that comes too near turns round, and so does everybody who was after a player who has gone in there. That is the end of what
 * they came for, also for a raid. They run from the mast and not from the player, or somebody outside would drive them through it. Nobody is struck by one that does this.
 */
function turnsAway(sim: Sim, k: Kept, s: Senses): boolean {
  if (k.mode === 'down') return false;
  const { player: p, groups } = sim.state;
  const near = isHaven(sim, k, k.area, AFTER.transmit.edge);
  // Those who keep a ruin outside have not come for anybody.
  if (!near && (k.mode === 'guard' || !isHaven(sim, p))) return false;
  if (k.mode !== 'flee') {
    if (groups[k.group]) groups[k.group]!.broken = true;
    flee(sim, k);
  }
  const speed = s.def.speed * AI.fleeSpeed;
  const mast = sim.area.places.find((o) => o.id === 'mast')!;
  if (near) go(sim, k, Math.atan2(k.y - mast.y, k.x - mast.x), speed);
  else escape(sim, k, 12, speed);
  // Where a cliff stops it nobody has to see it stand there for long.
  if (s.d > AI.goneAt || (k.t > AI.goneAfter && !s.see)) leave(sim, k);
  return true;
}

function leave(sim: Sim, k: Kept): void {
  sim.state.kept.splice(sim.state.kept.indexOf(k), 1);
  vacate(sim, k);
}

/** A trap does the same whatever the Kept is busy with, and is nobody that it could turn on. */
export function hurtKept(sim: Sim, k: Kept, damage: number, dx: number, dy: number, by: 'player' | 'trap' = 'player'): void {
  if (k.type === 'warden') return hurtWarden(sim, k, damage, dx, dy);
  if (strikeGuest(sim, k)) return;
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
  const committed = k.mode === 'strike' || k.mode === 'sweep';
  const open = k.mode === 'recover';
  const dealt = damage * (by === 'trap' ? 1 : open ? COMBAT.openBonus : committed ? COMBAT.graze : 1);
  k.hp -= dealt;
  if (by === 'player') k.grudge = BREAKER.grudge;
  // Whatever it was busy with on the radio has to wait.
  if (k.mode === 'call') k.callIn = CALLER.brokenOff;
  if (def.blind && by === 'player') k.heard = { x: sim.state.player.x, y: sim.state.player.y };
  const knock = def.knock * (committed ? 0.25 : 1);
  moveBody(sim, getArea(k.area), k, dx * knock, dy * knock, def.radius);
  const beaten = k.hp <= 0;
  if (beaten) {
    k.hp = 0;
    k.dead = !(sim.state.kept.some((o) => ally(k, o)) && sim.rng.chance(PACK.downChance));
    enter(k, 'down');
    dropLoot(sim, k);
    if (!k.dead) sim.emit({ type: 'keptDown', id: k.id, x: k.x, y: k.y });
    lose(sim, k);
  } else if (!committed) {
    if (!def.steady || open) {
      if (k.mode !== 'stagger') enter(k, 'stagger', AI.staggerTime);
    } else if (isWounded(k) && k.mode !== 'flee') flee(sim, k);
  }
  rally(sim, k);
  sim.emit({ type: 'keptHit', id: k.id, x: k.x, y: k.y, dx, dy, damage: dealt, dead: beaten && k.dead, ...(by === 'trap' && { trap: true }) });
}
