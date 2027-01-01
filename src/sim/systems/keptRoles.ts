import { KEPT } from '../../data/enemies.ts';
import { BREAKER, CALLER, DT, HOLLOW, KEPT_AI as AI, PACK } from '../../data/tuning.ts';
import { angleDiff, moveBody, turnToward } from '../move.ts';
import type { Sim } from '../sim.ts';
import type { Kept, KeptMode } from '../types.ts';
import { getArea } from '../world/world.ts';
import { reinforce } from './keptArrive.ts';
import { circle, cornered, enter, evade, flee, mayAttack, readsSwing, seesFor, watchAgain, windUp, type Mode, type Senses } from './keptBrain.ts';
import { canBeSaved, groupOf, playerGuards } from './keptGroup.ts';
import { canHit, chase, escape, fearsLight, fireAt, fits, follow, keepsToTheDark, orbit, setOut, still, strikeRange, wayOut } from './keptMove.ts';
import { hearFrom } from './noise.ts';
import { inItsWay, inTheLight, preyFor, preyOf, spare, wreckRange } from './quarry.ts';
import { faceOf, gapTo, middleOf } from './structures.ts';

/** What sets the Caller, the Breaker and the Hollow apart, and how the downed are carried off. */

/** Whether a Caller still has anyone to direct. */
const hasFriends = (sim: Sim, k: Kept) => sim.state.kept.some((o) => o !== k && o.area === k.area && o.mode !== 'down' && o.mode !== 'flee' && !KEPT[o.type].blind);

const downed = (sim: Sim, k: Kept) => sim.state.kept.find((o) => o.id === k.ward && canBeSaved(o));

/** Leaves the body and goes back to what it was doing. */
function letGo(sim: Sim, k: Kept): void {
  if (groupOf(sim, k)?.broken) flee(sim, k);
  else circle(sim, k, AI.waitLong);
}

/** The farthest place that something dragged can lie at, in this direction. */
function lieBehind(sim: Sim, k: Kept, ang: number): { x: number; y: number } {
  const a = getArea(k.area);
  for (let d = PACK.haul; d > 0.1; d -= 0.2) {
    const at = { x: k.x + Math.cos(ang) * d, y: k.y + Math.sin(ang) * d };
    if (fits(sim, a, at, 0.1) && canHit(sim, a, k, at)) return at;
  }
  return { x: k.x, y: k.y };
}

export const ROLE_MODES: Record<Extract<KeptMode, 'lead' | 'call' | 'fetch' | 'drag' | 'listen' | 'hunt' | 'wreck'>, Mode> = {
  /** Keeps back, calls the others in, and hits out only when somebody gets hold of it. */
  lead(sim, k, s) {
    if (s.d > seesFor(sim) + 4) {
      k.bold = 0;
      return watchAgain(sim, k);
    }
    k.callIn -= DT;
    if (!k.calls && !hasFriends(sim, k)) return flee(sim, k);
    if (readsSwing(sim, s)) return evade(k, 'circle');
    const reach = Math.min(CALLER.pressed, strikeRange(k));
    const shy = fearsLight(sim, k);
    // Someone who has made it to a fire is as safe from it as from the others.
    if (s.d < reach && !(shy && fireAt(sim, sim.state.player)) && mayAttack(sim, k) && canHit(sim, getArea(k.area), k, sim.state.player) && windUp(sim, k)) return;
    if (s.d < CALLER.backOff) {
      escape(sim, k, 8, s.def.speed * 0.85);
      cornered(sim, k, s);
      return;
    }
    if (k.callIn <= 0 && k.calls > 0 && !(shy && fireAt(sim, k))) {
      enter(k, 'call');
      sim.emit({ type: 'keptCall', id: k.id, x: k.x, y: k.y, seconds: CALLER.time });
      return;
    }
    if (keepsToTheDark(sim, k, s, 0.45)) return;
    if (s.d > CALLER.far + 0.4) chase(sim, k, sim.state.player, s.def.speed * 0.75);
    else orbit(sim, k, s.d, CALLER.near, CALLER.far, s.def.speed * 0.45);
    k.facing = turnToward(k.facing, s.toPlayer, 9 * DT);
  },

  /** Stands still with a hand to its headset. If nobody stops it, everyone in earshot joins in and somebody new sets out. */
  call(sim, k, s) {
    still(k);
    k.facing = turnToward(k.facing, s.toPlayer, 6 * DT);
    if (k.t < CALLER.time) return;
    k.calls--;
    k.callIn = CALLER.again;
    for (const o of sim.state.kept) {
      if (o.area !== k.area || (o.mode !== 'watch' && o.mode !== 'guard') || KEPT[o.type].blind || Math.hypot(o.x - k.x, o.y - k.y) > CALLER.range) continue;
      o.bold = 0;
      circle(sim, o, AI.waitFirst);
    }
    reinforce(sim, k);
    enter(k, 'lead');
  },

  /** On its way to one that is down. It waits at a distance while the player stands over it. */
  fetch(sim, k) {
    const o = downed(sim, k);
    if (!o || playerGuards(sim, o)) return letGo(sim, k);
    if (Math.hypot(o.x - k.x, o.y - k.y) < PACK.grabAt) {
      enter(k, 'drag');
      sim.emit({ type: 'keptDrag', id: k.id, x: k.x, y: k.y });
    } else if (!chase(sim, k, o, KEPT[k.type].speed * 0.8, PACK.grabAt) || k.t > PACK.downTime) {
      // There is no way to it. Nobody is sent again, or they would stand there looking for one instead of fighting on.
      o.plan = PACK.downTime;
      letGo(sim, k);
    }
  },

  /** Backs away, pulling the other one along. */
  drag(sim, k, s) {
    const o = downed(sim, k);
    if (!o) return letGo(sim, k);
    escape(sim, k, PACK.dragTo, PACK.dragSpeed);
    if (cornered(sim, k, s)) return;
    const dx = o.x - k.x;
    const dy = o.y - k.y;
    const d = Math.hypot(dx, dy) || 1;
    const ang = Math.atan2(dy, dx);
    if (d > PACK.haul) moveBody(sim, getArea(k.area), o, (-dx / d) * (d - PACK.haul), (-dy / d) * (d - PACK.haul), 0.1);
    // Caught behind a tree or a wall. It is lifted over rather than left hanging there, to where there is room on this side.
    if (Math.hypot(o.x - k.x, o.y - k.y) > PACK.haul + 0.6) Object.assign(o, lieBehind(sim, k, ang));
    o.facing = ang;
    k.facing = ang;
    // Time stands still for the one that is being helped.
    o.t -= DT;
    if (s.d < PACK.dragTo && (s.see || s.d < PACK.dragToHidden)) return;
    sim.state.kept.splice(sim.state.kept.indexOf(o), 1);
    letGo(sim, k);
  },

  /** Stands and listens. Now and then it takes a few steps. */
  listen(sim, k, s) {
    const heard = listenIn(sim, k);
    if (heard && mayAttack(sim, k)) {
      // The first sound after a silence makes it start, which gives the player a moment to freeze or run.
      const startled = k.quiet > HOLLOW.settled;
      k.quiet = 0;
      if (startled) sim.emit({ type: 'keptHear', id: k.id, x: k.x, y: k.y });
      return enter(k, 'hunt', startled ? HOLLOW.startle : 0);
    }
    k.quiet += DT;
    if (k.t > k.until && !k.route.length) {
      const ang = sim.rng.range(-Math.PI, Math.PI);
      // A guard goes back to where it stands guard, so the way past it is where it was.
      const [mid, far] = k.post ? [k.post, HOLLOW.guards] : [k, HOLLOW.wander];
      const to = { x: mid.x + Math.cos(ang) * far, y: mid.y + Math.sin(ang) * far };
      enter(k, 'listen', sim.rng.range(HOLLOW.wanderAfter[0], HOLLOW.wanderAfter[1]));
      const out = wayOut(sim, getArea(k.area), k);
      setOut(sim, k, sim.paths.find(getArea(k.area), out.at(-1)!, to, { limit: AI.ringSearch }) ?? [], out);
    }
    if (!follow(sim, k, s.def.speed * HOLLOW.shuffle)) still(k);
  },

  /** Goes to where the last sound came from, and hits out at that place, whether anyone is still there or not. */
  hunt(sim, k, s) {
    if (listenIn(sim, k)) k.quiet = 0;
    else k.quiet += DT;
    const at = k.heard;
    if (!at || k.quiet > HOLLOW.forget) return enter(k, 'listen', HOLLOW.wanderAfter[0]);
    const ang = Math.atan2(at.y - k.y, at.x - k.x);
    k.facing = turnToward(k.facing, ang, 9 * DT);
    if (k.t < k.until) return still(k);
    const near = strikeRange(k) * HOLLOW.strikeAt;
    if (Math.hypot(at.x - k.x, at.y - k.y) < near) {
      // It holds back while another blow is on its way.
      if (!windUp(sim, k)) still(k);
      return;
    }
    if (!chase(sim, k, at, s.def.speed, near)) k.quiet += DT * 2;
  },

  /** Walks up to a structure and hits it until it breaks or somebody hits the Breaker. */
  wreck(sim, k, s) {
    // It stays with someone in its way for a while, or it would be of two minds for as long as they stand there.
    if (inItsWay(sim, k, s)) k.grudge = BREAKER.grudge;
    const piece = k.grudge > 0 ? null : (preyOf(sim, k) ?? preyFor(sim, k));
    if (!piece) return circle(sim, k, AI.waitShort);
    if (k.prey !== piece.id) {
      enter(k, 'wreck');
      k.prey = piece.id;
    }
    const near = wreckRange(k);
    const face = faceOf(piece, k);
    if (gapTo(piece, k) > near || inTheLight(sim, k) || !canHit(sim, getArea(k.area), k, face)) {
      const gone = k.t > BREAKER.patience || gapTo(piece, k) > BREAKER.givesUp;
      if (gone || !chase(sim, k, middleOf(piece), s.def.speed * 0.75, near, piece)) spare(sim, k, piece);
      return;
    }
    still(k);
    const ang = Math.atan2(face.y - k.y, face.x - k.x);
    k.facing = turnToward(k.facing, ang, 7 * DT);
    if (Math.abs(angleDiff(ang, k.facing)) <= 0.2) windUp(sim, k);
  },
};

/** Takes note of the clearest sound there is, if any. */
function listenIn(sim: Sim, k: Kept): boolean {
  const n = hearFrom(sim, k);
  if (n) k.heard = { x: n.x, y: n.y };
  return n !== null;
}

/** Which way it swings. A Hollow swings at a sound, not at a person. */
export function aimOf(sim: Sim, k: Kept, s: Senses): number {
  if (!s.def.blind) return s.toPlayer;
  listenIn(sim, k);
  return k.heard ? Math.atan2(k.heard.y - k.y, k.heard.x - k.x) : k.facing;
}
