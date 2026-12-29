import { DECOY } from '../../data/gear.ts';
import { KEPT } from '../../data/enemies.ts';
import { DT, GUARD, KEPT_AI as AI } from '../../data/tuning.ts';
import { canStand, obstacleDepth, turnToward } from '../move.ts';
import type { Point } from '../path.ts';
import type { Sim } from '../sim.ts';
import type { Decoy, Kept, KeptMode } from '../types.ts';
import { heightAt } from '../world/area.ts';
import { circle, enter, watchAgain, type Mode, type Senses } from './keptBrain.ts';
import { groupOf, rally } from './keptGroup.ts';
import { chase, fearsLight, fireAt, still } from './keptMove.ts';
import { sees } from './light.ts';

/** The decoy: how it leaves the hand, how long it rattles, who goes to look, and what they do there. */

/** Those on this map that have come down. */
export const rattling = (sim: Sim): Decoy[] => sim.state.decoys.filter((d) => d.air <= 0 && d.area === sim.state.player.area);

/**
 * Whoever stands throws it the way that they face, whoever is on the move lets it fall behind them. One thumb can choose between the two without another
 * button, and each is right for its moment: to draw somebody away, or to leave something for them to find.
 */
export function throwDecoy(sim: Sim): void {
  const p = sim.state.player;
  const at = Math.hypot(p.vx, p.vy) > DECOY.walks ? { x: p.x, y: p.y } : landing(sim);
  const far = Math.hypot(at.x - p.x, at.y - p.y) / DECOY.throws;
  sim.state.decoys.push({ id: sim.id(), area: p.area, ...at, from: { x: p.x, y: p.y }, air: DECOY.flight * Math.max(DECOY.shortest, far), left: DECOY.rattles, blows: DECOY.blows, told: false });
  sim.emit({ type: 'thrown', x: p.x, y: p.y });
}

/** Where it comes down: as far as it flies, or in front of the first thing that stops it. Never in a tree or in deep water, where nobody could get at it. */
function landing(sim: Sim): Point {
  const p = sim.state.player;
  const a = sim.area;
  const h = heightAt(a, Math.floor(p.x), Math.floor(p.y));
  let last = { x: p.x, y: p.y };
  for (let d = 0.25; d <= DECOY.throws; d += 0.25) {
    const x = p.x + Math.cos(p.facing) * d;
    const y = p.y + Math.sin(p.facing) * d;
    const [tx, ty] = [Math.floor(x), Math.floor(y)];
    const rise = heightAt(a, tx, ty);
    if (obstacleDepth(sim, a, x, y, 0.15) > 0 || rise > h + 2 || sim.base.tall(a, ty * a.w + tx)) break;
    if (canStand(sim, a, x, y, 0.15, rise)) last = { x, y };
  }
  return last;
}

export function stepDecoys(sim: Sim): void {
  const s = sim.state;
  for (const d of [...s.decoys]) {
    if (d.air > 0) {
      d.air = Math.max(0, d.air - DT);
      if (d.air > 0) continue;
    } else d.left -= DT;
    const ran = DECOY.rattles - d.left;
    if (d.left <= 0) finish(sim, d);
    else if (d.area !== s.player.area) continue;
    else if (ran % DECOY.beat < DT / 2 || DECOY.beat - (ran % DECOY.beat) < DT / 2) sim.emit({ type: 'rattle', id: d.id, x: d.x, y: d.y });
    tell(sim, d, ran);
  }
}

/** The player learns what it does from those whom they can see: that somebody goes there, once for each tin, or that nobody does. */
function tell(sim: Sim, d: Decoy, ran: number): void {
  if (d.told || d.left <= 0) return;
  const after = sim.state.kept.filter((k) => isAfter(k, d));
  if (after.some((k) => sees(sim, k))) {
    d.told = true;
    sim.emit({ type: 'fooled' });
  } else if (Math.abs(ran - DECOY.verdict) < DT / 2 && !after.length && sim.state.kept.some((k) => !KEPT[k.type].blind && hears(sim, k, d) && !DEAF.has(k.mode) && sees(sim, k))) sim.emit({ type: 'unmoved' });
}

/** All of them have run down: a night or half a day has passed. */
export function runDown(sim: Sim): void {
  for (const d of [...sim.state.decoys]) finish(sim, d);
}

/** It falls silent. Whoever was on their way stands there and wonders. */
function finish(sim: Sim, d: Decoy): void {
  sim.state.decoys.splice(sim.state.decoys.indexOf(d), 1);
  sim.state.drops.push({ id: sim.id(), area: d.area, x: d.x, y: d.y, item: DECOY.leaves, n: 1, delay: 0 });
  for (const k of sim.state.kept) if (goesTo(k, d)) k.quiet = 0;
}

const minds = (k: Kept, d: Decoy): boolean => k.area === d.area && k.heard?.x === d.x && k.heard.y === d.y;
const goesTo = (k: Kept, d: Decoy): boolean => k.mode === 'lured' && minds(k, d);
/** On its way there, whichever way it goes about it. The blind are never `lured`: they hunt a tin and strike at it like at anybody whom they hear. */
const isAfter = (k: Kept, d: Decoy): boolean => goesTo(k, d) || (!!KEPT[k.type].blind && (k.mode === 'hunt' || k.mode === 'strike') && minds(k, d));

const hears = (sim: Sim, k: Kept, d: Decoy): boolean => k.area === d.area && sim.state.noises.some((n) => n.kind === 'rattle' && n.x === d.x && n.y === d.y && Math.hypot(n.x - k.x, n.y - k.y) < n.radius);

/** Nobody expects anything of them. */
const DEAF: ReadonlySet<KeptMode> = new Set(['down', 'flee']);
/** They have not begun a fight. */
const CURIOUS: ReadonlySet<KeptMode> = new Set(['watch', 'guard', 'scout', 'probe']);
/** They are in one, but do not see the player. */
const LOST: ReadonlySet<KeptMode> = new Set(['circle', 'lead']);

/**
 * Whether one that can see goes to look now. It has to hear the tin and to have nothing better to do: those on a raid know whom they have come for, and so does anybody who has the player
 * before their eyes in a fight. Nobody falls for it twice, or a bag of tins would be as good as a wall. The blind need nothing from here: they go by `state.noises` like after any sound.
 */
export function fallsFor(sim: Sim, k: Kept, s: Senses): boolean {
  if (k.wise || s.def.blind || !sim.state.decoys.length || groupOf(sim, k)?.raid) return false;
  if (!CURIOUS.has(k.mode) && !(LOST.has(k.mode) && !s.see)) return false;
  if (s.see && s.d < (k.mode === 'guard' ? GUARD.sees : DECOY.sees)) return false;
  const d = rattling(sim).find((o) => hears(sim, k, o) && !(fearsLight(sim, k) && fireAt(sim, o)));
  if (!d) return false;
  enter(k, 'lured');
  Object.assign(k, { wise: true, bold: 0, quiet: 0, heard: { x: d.x, y: d.y } });
  sim.emit({ type: 'keptLured', id: k.id, x: k.x, y: k.y });
  return true;
}

/** Back to what it came for. */
function goBack(sim: Sim, k: Kept): void {
  const errand = groupOf(sim, k)?.errand;
  if (errand && sim.state.tick < errand.until) enter(k, errand.do);
  else watchAgain(sim, k);
}

export const LURED_MODES: Record<Extract<KeptMode, 'lured'>, Mode> = {
  /** Stops, turns its head, goes there, looks at the thing, and treads on it. */
  lured(sim, k, s) {
    const at = k.heard ?? k;
    if (s.see && s.d < DECOY.sees) {
      sim.emit({ type: 'keptSpot', id: k.id, x: k.x, y: k.y });
      rally(sim, k);
      return circle(sim, k, AI.waitFirst);
    }
    if (k.t > DECOY.patience) return goBack(sim, k);
    const d = sim.state.decoys.find((o) => goesTo(k, o));
    const ang = Math.atan2(at.y - k.y, at.x - k.x);
    const there = Math.hypot(at.x - k.x, at.y - k.y) <= DECOY.near;
    if (d && k.t >= DECOY.startle && !there && chase(sim, k, at, s.def.speed * DECOY.pace, DECOY.near)) return;
    still(k);
    if (k.t < DECOY.startle) k.facing = turnToward(k.facing, ang, 9 * DT);
    else {
      k.quiet += DT;
      if (d && there) {
        if (k.quiet < DECOY.looks) return;
        sim.emit({ type: 'decoyHit', id: d.id, x: d.x, y: d.y, broken: true });
        finish(sim, d);
      } else {
        // Nothing there any more, or no way to it.
        k.facing += Math.sin(k.t * 3) * GUARD.turns * 2 * DT;
        if (k.quiet > DECOY.puzzled) goBack(sim, k);
      }
    }
  },
};

/** A Hollow has struck. It throws itself at what it hears, so whatever lies within its reach by then has been hit. */
export function beatDecoy(sim: Sim, k: Kept): void {
  const def = KEPT[k.type];
  if (!def.blind) return;
  const d = rattling(sim).find((o) => Math.hypot(o.x - k.x, o.y - k.y) < def.reach);
  if (!d) return;
  d.blows--;
  sim.emit({ type: 'decoyHit', id: d.id, x: d.x, y: d.y, broken: d.blows <= 0 });
  if (d.blows <= 0) finish(sim, d);
}
