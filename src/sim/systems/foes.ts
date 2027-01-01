import { ANIMALS } from '../../data/animals.ts';
import { KEPT } from '../../data/enemies.ts';
import { COMBAT, DODGE, DT, KEPT_AI, PLAYER, TARGET } from '../../data/tuning.ts';
import { angleDiff, moveBody } from '../move.ts';
import type { Point } from '../path.ts';
import type { Sim } from '../sim.ts';
import type { Animal, Body, Kept, KeptMode } from '../types.ts';
import { sees } from './light.ts';
import { blowOf, depthIn, isUp } from './warden.ts';

/** Whoever the player can hit. */
export type Foe = Kept | Animal;

export const isAnimal = (f: Foe): f is Animal => 'kind' in f;

/** Whether an animal would hurt the player if it is left alone now. */
export const isAngry = (an: Animal): boolean => an.angry > 0 && an.mode !== 'down';

export const FIGHTS: ReadonlySet<KeptMode> = new Set(['circle', 'charge', 'strike', 'sweep', 'recover', 'evade', 'stagger', 'hunt']);

/** What the Kept do who have been called to a table, or stand in a doorway (`systems/supper.ts`). None of them harms anybody or is drawn into anything. */
const PEACEFUL: ReadonlySet<string> = new Set<KeptMode>(['bars', 'comes', 'sits', 'goes']);
export const isPeaceful = (k: { mode?: Foe['mode'] }): boolean => k.mode !== undefined && PEACEFUL.has(k.mode);

/** Whether somebody whom the player sees is after them. Goes by nothing that the player cannot know, because the button shows the answer. */
export function inFight(sim: Sim): boolean {
  const p = sim.state.player;
  const near = (f: Foe) => f.area === p.area && Math.hypot(f.x - p.x, f.y - p.y) < TARGET.fight && sees(sim, f);
  return sim.state.kept.some((k) => (k.type === 'warden' ? k.area === p.area && isUp(k) : FIGHTS.has(k.mode) && near(k))) || sim.state.animals.some((an) => isAngry(an) && near(an));
}

/**
 * The blow that is about to land on the player: the direction to dodge away from, or null. With `seen`, only from those that the player can see.
 * The dodge button lights up for this, and a dodge without a direction goes by it. From a raised arm that is straight back. A charge would catch
 * up, so out of its line.
 */
export function incoming(sim: Sim, seen = false): number | null {
  const p = sim.state.player;
  let near: number = DODGE.threatRange;
  let ang: number | null = null;
  for (const k of sim.state.kept) {
    const d = Math.hypot(k.x - p.x, k.y - p.y);
    if (k.area !== p.area || (k.mode !== 'strike' && k.mode !== 'sweep') || k.prey || d >= near || (seen && !sees(sim, k))) continue;
    near = d;
    ang = Math.atan2(k.y - p.y, k.x - p.x);
  }
  if (ang !== null) return ang;
  // The marks of the Warden's blows are to be seen also where he is not, so it does not matter whether he is.
  const warden = sim.state.kept.find((k) => k.area === p.area && depthIn(sim, k, p) > 0);
  if (warden) return outOf(warden, p);
  for (const an of sim.state.animals) {
    const side = an.area === p.area ? offLine(an, sim) : null;
    if (side !== null && !(seen && !sees(sim, an))) return an.facing - (side * Math.PI) / 2;
  }
  return null;
}

/** Whether what is on its way is a blow that nothing but a dodge avoids, from somebody whom the player sees. */
export const mustDodge = (sim: Sim): boolean => {
  const p = sim.state.player;
  return sim.state.kept.some((k) => k.mode === 'sweep' && k.area === p.area && Math.hypot(k.x - p.x, k.y - p.y) < DODGE.threatRange && sees(sim, k));
};

/** Carries a body along for one tick of a dodge that has lasted `t` seconds. It does not last a whole number of ticks, so the last one covers only what is left. */
export function rollStep(sim: Sim, b: Body, dx: number, dy: number, t: number): void {
  const step = (DODGE.distance / DODGE.time) * Math.min(DT, DODGE.time - t);
  moveBody(sim, sim.area, b, dx * step, dy * step, PLAYER.radius);
}

/** Where a dodge at an angle would end. */
function landing(sim: Sim, ang: number): Point {
  const b = { ...sim.state.player };
  for (let t = 0; t < DODGE.time; t += DT) rollStep(sim, b, Math.cos(ang), Math.sin(ang), t);
  return b;
}

/** From where the player has to get away: the middle of the mark, or for a run the side of the lane that they are farther from. */
function outOf(k: Kept, p: Point): number {
  const blow = blowOf(k);
  if (blow === 'burst' && k.heard) return Math.atan2(k.heard.y - p.y, k.heard.x - p.x);
  if (blow !== 'rush') return Math.atan2(k.y - p.y, k.x - p.x);
  const aside = (p.y - k.y) * Math.cos(k.facing) - (p.x - k.x) * Math.sin(k.facing);
  return k.facing - ((aside < 0 ? -1 : 1) * Math.PI) / 2;
}

/** How far short a place falls of being out of the way of a raised arm, in metres. 0 if it is. */
function within(k: Kept, at: Point): number {
  const { reach, leap, windup } = KEPT[k.type];
  const sweeps = k.mode === 'sweep';
  // A sweep loses whoever rolls, and the other blow keeps its line from half way on. Then it is as good to be past it.
  const past = (sweeps || k.t >= windup / 2) && Math.abs(angleDiff(Math.atan2(at.y - k.y, at.x - k.x), k.facing)) > KEPT_AI.strikeArc / 2 + DODGE.aside;
  const far = (sweeps ? KEPT[k.type].sweep!.reach : reach + leap) + PLAYER.radius;
  return past ? 0 : Math.max(0, far - Math.hypot(at.x - k.x, at.y - k.y));
}

/**
 * Which way a dodge without a direction goes: straight away from a raised arm, out of the line of a charge, or else backwards. If a ledge, a trunk or
 * water would stop it short there, or another arm is up on that side, it turns aside, and no farther than it has to. An arm goes before a charge that
 * comes at the same time, and one that could not reach the player anywhere counts for nothing.
 */
export function dodgeWay(sim: Sim): number {
  const p = sim.state.player;
  const back = (incoming(sim) ?? p.facing) + Math.PI;
  const arms = sim.state.kept.filter((k) => k.area === p.area && (k.mode === 'strike' || k.mode === 'sweep') && !k.prey);
  const warden = sim.state.kept.find((k) => k.area === p.area && blowOf(k));
  const charge = sim.state.animals.find((an) => an.area === p.area && offLine(an, sim) !== null);
  let best = back;
  // What matters most comes first.
  let least = [Infinity, Infinity, Infinity];
  for (let i = 0; i < DODGE.turns * 2; i++) {
    // Straight, then a little to the one side and to the other, then more.
    const ang = back + (((i % 2 ? 1 : -1) * Math.ceil(i / 2)) / DODGE.turns) * Math.PI;
    const at = landing(sim, ang);
    const cost = [Math.max(0, ...arms.map((k) => within(k, at)), warden ? depthIn(sim, warden, at) : 0), charge ? inLine(charge, at) : 0, Math.max(0, DODGE.room - Math.hypot(at.x - p.x, at.y - p.y))];
    const differs = cost.findIndex((c, j) => c !== least[j]);
    if (differs < 0 || cost[differs]! > least[differs]!) continue;
    best = ang;
    least = cost;
    if (!cost.some(Boolean)) break;
  }
  return best;
}

/** How far a place still is inside the line that a charge comes along. */
function inLine(an: Animal, at: Point): number {
  const { fights, radius } = ANIMALS[an.kind];
  const aside = (at.y - an.y) * Math.cos(an.facing) - (at.x - an.x) * Math.sin(an.facing);
  return Math.max(0, radius + PLAYER.radius + fights!.touch - Math.abs(aside));
}

/** On which side of a charge the player is best off, or null if none is coming at them. Only once it has chosen its line: before that it turns with them. */
function offLine(an: Animal, sim: Sim): 1 | -1 | null {
  const { fights, radius } = ANIMALS[an.kind];
  if (!fights || !(an.mode === 'charge' ? !an.struck : an.mode === 'strike' && an.t >= fights.aims)) return null;
  const p = sim.state.player;
  const [c, s] = [Math.cos(an.facing), Math.sin(an.facing)];
  const [dx, dy] = [p.x - an.x, p.y - an.y];
  const along = dx * c + dy * s;
  const aside = dy * c - dx * s;
  const left = fights.distance - (an.mode === 'charge' ? an.t * fights.speed : 0);
  if (along < 0 || along > left + radius + PLAYER.radius || Math.abs(aside) > radius + PLAYER.radius + fights.touch + COMBAT.touch) return null;
  const own = aside < 0 ? -1 : 1;
  // Not against a trunk, if the other side is free.
  const room = (side: number) => moveBody(sim, sim.area, { ...p }, -s * side * DODGE.distance, c * side * DODGE.distance, PLAYER.radius);
  return room(own) >= DODGE.distance / 2 || room(-own) < DODGE.distance / 2 ? own : (-own as 1 | -1);
}
