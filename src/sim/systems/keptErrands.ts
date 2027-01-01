import { KNOCKS, PROBE, SCOUT, type Errand } from '../../data/attention.ts';
import { DT, KEPT_AI as AI, PACK, TICK_RATE } from '../../data/tuning.ts';
import { angleDiff, turnToward } from '../move.ts';
import type { Point } from '../path.ts';
import type { Sim } from '../sim.ts';
import type { Kept, KeptMode, Structure } from '../types.ts';
import { G, groundAt, type Area } from '../world/area.ts';
import { getArea } from '../world/world.ts';
import { homeHere, homeNear } from './attention.ts';
import type { Home } from './home.ts';
import { enter, flee, windUp, type Mode } from './keptBrain.ts';
import { groupOf } from './keptGroup.ts';
import { giveUp, isHeldOff, turnToPlayer } from './keptLeave.ts';
import { canHit, chase, dryCost, fearsLight, fireAt, follow, orbit, reachFrom, setOut, still, wayOut } from './keptMove.ts';
import { inTheLight, isPrey, wreckRange } from './quarry.ts';
import { faceOf, gapTo, hurtStructure, isRuin, middleOf, pieceById } from './structures.ts';
import { prizeIn, rob } from './theft.ts';
import { flagWay, leaveTrace } from './traces.ts';

/** What the Kept do at the base before they turn to the player: scouts go round it, and those who probe knock on its walls and run. */

const errandOf = (sim: Sim, k: Kept) => groupOf(sim, k)?.errand;

/** Sends a group round the base, or to its walls. Without a base near by there is only the player to look at: nobody can knock on that. */
export function giveErrand(sim: Sim, all: readonly Kept[], what: Errand): void {
  const p = sim.state.player;
  const home = homeNear(sim);
  const g = all[0] && groupOf(sim, all[0]);
  if (!g || (what === 'probe' && !home)) return;
  const [time, left] = what === 'scout' ? [SCOUT.time, SCOUT.flags] : [PROBE.time, PROBE.knocks];
  const { x, y, r } = home ?? { x: p.x, y: p.y, r: 0 };
  g.errand = { do: what, x, y, r, until: sim.state.tick + time * TICK_RATE, left };
  const spin = sim.rng.sign();
  for (const k of all) {
    enter(k, what);
    // Side by side, not in opposite directions.
    k.spin = spin;
  }
  // The first word comes at once, so that there is time to do something about it.
  const [first] = all;
  sim.emit({ type: 'keptSignal', id: first!.id, x: first!.x, y: first!.y, about: what });
}

/**
 * They have got there, or have been met on the way: from now on whatever this night leaves behind is their doing. Not before that, or a pair that
 * the player has not even noticed, because they lay down in that moment, would keep a whole night free of signs.
 */
function arrived(sim: Sim, at: Point): void {
  const home = homeHere(sim);
  if (home && Math.hypot(at.x - home.x, at.y - home.y) < home.r + PROBE.near) sim.state.attention.came = true;
}

/** The round is over, for all of them. */
function finish(sim: Sim, k: Kept, then: (o: Kept) => void): void {
  const { errand } = groupOf(sim, k) ?? {};
  // Where they were going, wherever they have been stopped.
  if (errand) arrived(sim, errand);
  if (errand) errand.until = 0;
  for (const o of sim.state.kept) if (o === k || (o.group === k.group && k.group && (o.mode === 'scout' || o.mode === 'probe'))) then(o);
}

/** Now and then one of a group says something. Which one takes turns. */
function talk(sim: Sim, k: Kept, about: Errand): void {
  const { tick, kept } = sim.state;
  const every = SCOUT.signals * TICK_RATE;
  if ((tick + k.group * 31) % every) return;
  const all = kept.filter((o) => o.group === k.group && o.mode === k.mode);
  if (all[Math.floor((tick + k.group * 31) / every) % all.length] === k) sim.emit({ type: 'keptSignal', id: k.id, x: k.x, y: k.y, about });
}

/** Finds the next stop on the ring around the base. Returns false if there is none. */
function planStop(sim: Sim, k: Kept, e: { x: number; y: number; r: number }): boolean {
  const a = getArea(k.area);
  const now = Math.atan2(k.y - e.y, k.x - e.x);
  const shy = fearsLight(sim, k);
  const from = wayOut(sim, a, k);
  let tries = 0;
  for (let i = 0; i < 24 && tries < 4; i++) {
    const ang = now + k.spin * SCOUT.leg * (1 + Math.floor(i / 4) * 0.6);
    const r = Math.max(SCOUT.least, e.r + sim.rng.range(SCOUT.outside[0], SCOUT.outside[1]));
    const at = { x: Math.floor(e.x + Math.cos(ang) * r) + 0.5, y: Math.floor(e.y + Math.sin(ang) * r) + 0.5 };
    if (!sim.paths.open(a, Math.floor(at.x), Math.floor(at.y)) || groundAt(a, at.x, at.y) === G.shallow || (shy && fireAt(sim, at))) continue;
    tries++;
    const route = sim.paths.find(a, from.at(-1)!, at, { limit: AI.searchLimit, cost: dryCost(sim, a, k) });
    if (!route?.length) continue;
    setOut(sim, k, route, from);
    return true;
  }
  return false;
}

type Knocker = Pick<Kept, 'type' | 'group'>;

/**
 * For a search: the spot in a tile from which a hand gets to a piece, or null. Not through a wall, nor past the corner where two of them meet. The very
 * spot matters: a piece that is dark itself may have its only free side in the light.
 */
export const spotAt = (sim: Sim, a: Area, k: Knocker, s: Structure) => (x: number, y: number): Point | null => reachFrom(sim, a, k, middleOf(s), wreckRange(k), x, y, s);

/** Whether one who stands at a place can walk to such a spot. Also asked for those whom nobody saw, so that the same walls help against both. */
export const canGetAt = (sim: Sim, a: Area, k: Point & Knocker, s: Structure): boolean => sim.paths.mayReach(a, k, middleOf(s), { accept: spotAt(sim, a, k, s) });

/** The piece that one of them tries: a box that somebody else is not at already, or else a gate or a wall. */
function pickPiece(sim: Sim, k: Kept): Structure | null {
  const { kept } = sim.state;
  const others = new Set(kept.filter((o) => o !== k && o.group === k.group).map((o) => o.prey));
  const thief = !kept.some((o) => o.group === k.group && (o.loot || (o !== k && pieceById(sim, o.prey)?.kind === 'storage')));
  const all: { s: Structure; d: number }[] = [];
  for (const s of sim.breakables) {
    if (!KNOCKS.has(s.kind) || isRuin(s) || others.has(s.id) || (s.kind === 'storage' && !(thief && prizeIn(s))) || !isPrey(sim, k, s)) continue;
    const d = gapTo(s, k);
    // Whatever stands open to them comes first, then the gates.
    if (d < PROBE.notices) all.push({ s, d: d - (s.kind === 'storage' ? PROBE.notices : s.kind === 'gate' ? PROBE.gate : 0) });
  }
  all.sort((p, q) => p.d - q.d);
  const a = getArea(k.area);
  return all.find(({ s }) => canGetAt(sim, a, k, s))?.s ?? null;
}

/** Whether the blow that is about to land is only a knock. */
export const isProbing = (sim: Sim, k: Kept): boolean => k.prey > 0 && errandOf(sim, k)?.do === 'probe';

/** Its hand comes down: on a wall, or into a box. However often they come, only a raid breaks anything. */
export function knock(sim: Sim, k: Kept, s: Structure): void {
  const e = errandOf(sim, k)!;
  e.left--;
  const loot = s.kind === 'storage' ? rob(sim, s) : null;
  if (!loot) return void hurtStructure(sim, s, Math.min(PROBE.damage, Math.max(0, s.hp - 1)), Math.cos(k.facing), Math.sin(k.facing), true);
  k.loot = loot;
  sim.emit({ type: 'stolen', id: s.id, ...middleOf(s) });
}

export const ERRAND_MODES: Record<Extract<KeptMode, 'scout' | 'probe'>, Mode> = {
  /** Goes round the base in short legs, stops to look, and puts up a flag here and there. Then it looks at the player. */
  scout(sim, k, s) {
    const e = errandOf(sim, k);
    const held = isHeldOff(sim, k);
    const left = e ? (e.until - sim.state.tick) / TICK_RATE - (held ? SCOUT.sooner : 0) : 0;
    const seenEnough = !e || left <= 0;
    if (seenEnough || (s.see && s.d < SCOUT.shy)) {
      finish(sim, k, (o) => turnToPlayer(sim, o, Math.max(SCOUT.stares, Math.min(PACK.edgeTime, left))));
      if (seenEnough && held) giveUp(sim, k);
      return;
    }
    arrived(sim, k);
    talk(sim, k, 'scout');
    if (follow(sim, k, s.def.speed * SCOUT.pace)) {
      k.next = 'charge';
      return;
    }
    still(k);
    // Just here: `next` is how it knows that it has walked since the last stop.
    if (k.next === 'charge') {
      k.next = 'circle';
      k.plan = sim.rng.range(SCOUT.pause[0], SCOUT.pause[1]);
      const out = Math.atan2(k.y - e.y, k.x - e.x);
      const at = { x: k.x + Math.cos(out) * 0.7, y: k.y + Math.sin(out) * 0.7 };
      if (e.left > 0 && sim.rng.chance(SCOUT.flagChance) && leaveTrace(sim, 'flag', at, flagWay(sim))) {
        e.left--;
        sim.emit({ type: 'flagged', ...at });
      }
    }
    k.facing = turnToward(k.facing, Math.atan2(e.y - k.y, e.x - k.x), 6 * DT);
    if (k.plan > 0) return;
    k.plan = AI.replan * 2;
    // Water or a cliff: back the other way.
    if (!planStop(sim, k, e)) k.spin = k.spin === 1 ? -1 : 1;
  },

  /** Up to the wall, a few knocks, and gone. A Caller stands off and tells them when. */
  probe(sim, k, s) {
    const e = errandOf(sim, k);
    if (!e || sim.state.tick >= e.until || e.left <= 0 || k.loot || (s.see && s.d < PROBE.shy)) return finish(sim, k, (o) => flee(sim, o));
    arrived(sim, k);
    if (s.def.calls) {
      talk(sim, k, 'probe');
      const d = Math.hypot(k.x - e.x, k.y - e.y);
      const near = Math.max(PROBE.callerAt[0], e.r + SCOUT.outside[1]);
      const far = near + PROBE.callerAt[1] - PROBE.callerAt[0];
      if (d > far + 2) chase(sim, k, e, s.def.speed * 0.6, near);
      else orbit(sim, k, d, near, far, s.def.speed * 0.35, e);
      return;
    }
    // From farther off they could not tell what they can get to.
    if (!k.prey && Math.hypot(k.x - e.x, k.y - e.y) > e.r + PROBE.near && !inTheLight(sim, k)) {
      chase(sim, k, e, s.def.speed * 0.75, e.r);
      return;
    }
    let piece = k.prey ? pieceById(sim, k.prey) : null;
    if (!piece || !isPrey(sim, k, piece)) {
      const waits = () => orbit(sim, k, Math.hypot(k.x - e.x, k.y - e.y), e.r + SCOUT.outside[0], e.r + SCOUT.outside[1], s.def.speed * 0.35, e);
      // Looking at every piece takes a while.
      if ((sim.state.tick + k.id) % PROBE.looks) return waits();
      piece = pickPiece(sim, k);
      if (!piece) {
        // There is only work for some of them. The others wait in the dark.
        if (sim.state.kept.some((o) => o !== k && o.group === k.group && o.mode !== 'down' && o.prey)) return waits();
        // Everything stands in the light, or out of reach. Then it is the player that they came for.
        return finish(sim, k, (o) => turnToPlayer(sim, o));
      }
      k.prey = piece.id;
      k.route = [];
    }
    const near = wreckRange(k);
    const face = faceOf(piece, k);
    if (gapTo(piece, k) > near || inTheLight(sim, k) || !canHit(sim, getArea(k.area), k, face)) {
      if (!chase(sim, k, middleOf(piece), s.def.speed * 0.75, near, piece)) {
        k.spared = [...(k.spared ?? []), { id: piece.id, until: e.until }];
        k.prey = 0;
      }
      return;
    }
    still(k);
    const ang = Math.atan2(face.y - k.y, face.x - k.x);
    k.facing = turnToward(k.facing, ang, 9 * DT);
    if (Math.abs(angleDiff(ang, k.facing)) <= 0.2) windUp(sim, k);
  },
};

/** For those who watch: they have just come near enough to be noticed. */
export const announce = (sim: Sim, k: Kept): void => sim.emit({ type: 'keptNear', id: k.id, x: k.x, y: k.y });

/** Where one stands who tries the walls of a base in the night, if anybody could get there. For what the player did not see. */
export function outside(sim: Sim, home: Home, tries = 40): Point | null {
  const a = sim.areaOf(home.area);
  for (let i = 0; i < tries; i++) {
    const ang = sim.rng.range(-Math.PI, Math.PI);
    const r = Math.max(SCOUT.least, home.r + sim.rng.range(SCOUT.outside[0], SCOUT.outside[1]));
    const at = { x: Math.floor(home.x + Math.cos(ang) * r) + 0.5, y: Math.floor(home.y + Math.sin(ang) * r) + 0.5 };
    if (sim.paths.open(a, Math.floor(at.x), Math.floor(at.y)) && groundAt(a, at.x, at.y) !== G.shallow && sim.paths.canLeave(a, Math.floor(at.x), Math.floor(at.y)) && sim.paths.mayReach(a, a.spawn, at, {})) return at;
  }
  return null;
}
