import { KEPT } from '../../data/enemies.ts';
import { DT, KEPT_AI as AI, PLAYER } from '../../data/tuning.ts';
import { angleDiff, canStand, moveBody, obstacleDepth, turnToward } from '../move.ts';
import { lineClear, type Point } from '../path.ts';
import type { Sim } from '../sim.ts';
import type { Kept } from '../types.ts';
import { G, groundAt, heightAt, type Area } from '../world/area.ts';
import { getArea } from '../world/world.ts';

/**
 * How the Kept get around. Routes live on the Kept itself, so a loaded game continues exactly as it would have, and `plan` limits how
 * often a new one is searched for.
 */

const wet = (a: Area, x: number, y: number) => groundAt(a, x, y) === G.shallow;

/** Whether a body of this width can walk straight there. Stricter than `lineClear`, which lets shoulders catch on ledges. */
function canWalk(sim: Sim, a: Area, k: Kept, to: Point): boolean {
  const r = KEPT[k.type].radius;
  const steps = Math.max(1, Math.ceil(Math.hypot(to.x - k.x, to.y - k.y) / 0.3));
  let h = heightAt(a, Math.floor(k.x), Math.floor(k.y));
  for (let i = 1; i <= steps; i++) {
    const x = k.x + ((to.x - k.x) * i) / steps;
    const y = k.y + ((to.y - k.y) * i) / steps;
    if (!canStand(sim, a, x, y, r, h) || obstacleDepth(sim, a, x, y, r) > 0.05) return false;
    h = heightAt(a, Math.floor(x), Math.floor(y));
  }
  return true;
}

/** Walks at an angle. Returns the distance covered, and notes when something is in the way. */
export function go(sim: Sim, k: Kept, ang: number, speed: number): number {
  const s = Math.min(1, AI.accel * DT);
  k.vx += (Math.cos(ang) * speed - k.vx) * s;
  k.vy += (Math.sin(ang) * speed - k.vy) * s;
  const moved = moveBody(sim, getArea(k.area), k, k.vx * DT, k.vy * DT, KEPT[k.type].radius);
  k.stuck = moved < speed * DT * 0.25 ? k.stuck + DT : 0;
  return moved;
}

export function still(k: Kept): void {
  k.vx *= 0.7;
  k.vy *= 0.7;
}

/** The nearest open direction to the one wanted, or null. Dry feet are preferred to wading, unless it already stands in water. */
function openWay(sim: Sim, k: Kept, want: number, ahead: number): number | null {
  const a = getArea(k.area);
  const wading = wet(a, k.x, k.y);
  for (const off of [0, 0.45, -0.45, 0.9, -0.9]) {
    // The first try to each side follows the way it is circling, so it does not dither in front of a tree.
    const ang = want + off * k.spin;
    const to = { x: k.x + Math.cos(ang) * ahead, y: k.y + Math.sin(ang) * ahead };
    if ((wading || !wet(a, to.x, to.y)) && canWalk(sim, a, k, to)) return ang;
  }
  return null;
}

/** Goes round the player on a ring, drifting toward the middle of it. */
export function orbit(sim: Sim, k: Kept, d: number, near: number, far: number, speed: number): void {
  const p = sim.state.player;
  const out = Math.atan2(k.y - p.y, k.x - p.x);
  const drift = Math.max(-1.3, Math.min(0.6, (d - (near + far) / 2) * 0.4));
  const way = openWay(sim, k, out + k.spin * (Math.PI / 2 + drift), 0.9);
  if (way !== null) {
    go(sim, k, way, speed);
    return;
  }
  still(k);
  // Turns round at a shore or cliff, but not again at once: between two obstacles it waits instead of twitching.
  if (k.plan <= 0) {
    k.spin = k.spin === 1 ? -1 : 1;
    k.plan = AI.replan * 2;
  }
}

/** A quick hop straight back. Returns false when there is no room. */
export function hop(sim: Sim, k: Kept): boolean {
  const p = sim.state.player;
  const way = openWay(sim, k, Math.atan2(k.y - p.y, k.x - p.x), 0.8);
  if (way === null) return false;
  k.vx = Math.cos(way) * AI.hopSpeed;
  k.vy = Math.sin(way) * AI.hopSpeed;
  moveBody(sim, getArea(k.area), k, k.vx * DT, k.vy * DT, KEPT[k.type].radius);
  return true;
}

/** Follows the current route. Returns false when there is none left. */
export function follow(sim: Sim, k: Kept, speed: number): boolean {
  const a = getArea(k.area);
  // Skips ahead whenever the way is clear, which turns tile steps into smooth lines.
  while (k.route.length && (Math.hypot(k.route[0]!.x - k.x, k.route[0]!.y - k.y) < 0.35 || (k.route[1] && canWalk(sim, a, k, k.route[1])))) k.route.shift();
  const to = k.route[0];
  if (!to) return false;
  const ang = Math.atan2(to.y - k.y, to.x - k.x);
  k.facing = turnToward(k.facing, ang, 10 * DT);
  go(sim, k, ang, speed);
  return true;
}

const dryCost = (a: Area) => (tx: number, ty: number) => (a.ground[ty * a.w + tx] === G.shallow ? AI.waterCost : 0);

/** Heads for a moving target: straight when nothing is in the way, otherwise by a route. Returns false when it cannot get there. */
export function chase(sim: Sim, k: Kept, to: Point, speed: number): boolean {
  const a = getArea(k.area);
  if (canWalk(sim, a, k, to)) {
    k.route = [];
    const ang = Math.atan2(to.y - k.y, to.x - k.x);
    k.facing = turnToward(k.facing, ang, 10 * DT);
    go(sim, k, ang, speed);
    return true;
  }
  if (k.plan <= 0) {
    k.plan = AI.replan;
    const route = sim.paths.find(a, k, to, { limit: AI.searchLimit, near: sim.paths.open(a, Math.floor(to.x), Math.floor(to.y)) ? 0 : 1, cost: dryCost(a) });
    if (!route) {
      k.route = [];
      still(k);
      return false;
    }
    // Already beside the target with only a tree between them: go straight and slide round it.
    k.route = route.length ? route : [{ x: to.x, y: to.y }];
  }
  if (!follow(sim, k, speed)) still(k);
  return true;
}

/** Plans a way out: far from the player, never past them, never into the sea. Returns false when cornered. */
export function planEscape(sim: Sim, k: Kept, distance: number): boolean {
  k.plan = AI.replan * 2;
  const p = sim.state.player;
  const a = getArea(k.area);
  const out = Math.atan2(k.y - p.y, k.x - p.x);
  const spots: { at: Point; score: number }[] = [];
  for (let i = 0; i < 16; i++) {
    const ang = out + (i * Math.PI) / 8;
    for (const reach of [distance, distance / 2]) {
      const at = { x: k.x + Math.cos(ang) * reach, y: k.y + Math.sin(ang) * reach };
      if (!sim.paths.open(a, Math.floor(at.x), Math.floor(at.y)) || wet(a, at.x, at.y)) continue;
      const heading = Math.atan2(k.vy, k.vx);
      // Keeps to its present course when choices are close, so it does not zigzag.
      const turn = Math.hypot(k.vx, k.vy) > 1 ? Math.abs(angleDiff(ang, heading)) : 0;
      spots.push({ at, score: Math.hypot(at.x - p.x, at.y - p.y) - turn });
    }
  }
  spots.sort((x, y) => y.score - x.score);
  const near = Math.hypot(k.x - p.x, k.y - p.y);
  const dry = dryCost(a);
  const cost = (tx: number, ty: number) => {
    const d = Math.hypot(tx + 0.5 - p.x, ty + 0.5 - p.y);
    return dry(tx, ty) + (d < near && d < AI.circleMin ? 12 : 0);
  };
  k.route = [];
  let best = -Infinity;
  for (const { at, score } of spots.slice(0, 5)) {
    const route = sim.paths.find(a, k, at, { limit: 400, cost });
    if (!route?.length) continue;
    // A long way round is probably up a dead end, so open ground wins over a spot behind a cliff.
    const detour = Math.max(0, route.length - Math.hypot(at.x - k.x, at.y - k.y));
    if (score - detour * 1.5 <= best) continue;
    best = score - detour * 1.5;
    k.route = route;
  }
  return k.route.length > 0;
}

/** Runs along a way out, choosing a new one when it ends or the player cuts it off. Returns false when cornered. */
export function escape(sim: Sim, k: Kept, distance: number, speed: number): boolean {
  const p = sim.state.player;
  const next = k.route[0];
  const cutOff = next && Math.hypot(k.x - p.x, k.y - p.y) < AI.circleMin && Math.abs(angleDiff(Math.atan2(next.y - k.y, next.x - k.x), Math.atan2(p.y - k.y, p.x - k.x))) < 0.8;
  if (k.plan <= 0 && (!next || cutOff)) planEscape(sim, k, distance);
  if (follow(sim, k, speed)) return true;
  still(k);
  k.stuck += DT;
  return false;
}

/** Finds the next place to stand and stare from: on the ring, in view, and beside a tree if there is one. */
export function planLookout(sim: Sim, k: Kept): void {
  const p = sim.state.player;
  const a = getArea(k.area);
  const now = Math.atan2(k.y - p.y, k.x - p.x);
  let best: Point | null = null;
  let bestScore = -Infinity;
  for (let i = 0; i < 12; i++) {
    const ang = now + sim.rng.range(-1, 1);
    const r = sim.rng.range(AI.watchMin + 0.5, AI.watchMax - 0.5);
    const at = { x: p.x + Math.cos(ang) * r, y: p.y + Math.sin(ang) * r };
    if (!sim.paths.open(a, Math.floor(at.x), Math.floor(at.y)) || wet(a, at.x, at.y) || !lineClear(sim, a, at, p, 'sight')) continue;
    const score = (besideTree(sim, a, at) ? 6 : 0) - Math.hypot(at.x - k.x, at.y - k.y) * 0.5;
    if (score > bestScore) {
      bestScore = score;
      best = at;
    }
  }
  k.route = (best && sim.paths.find(a, k, best, { limit: 500, cost: dryCost(a) })) ?? [];
}

function besideTree(sim: Sim, a: Area, at: Point): boolean {
  const tx = Math.floor(at.x);
  const ty = Math.floor(at.y);
  for (let y = ty - 1; y <= ty + 1; y++) for (let x = tx - 1; x <= tx + 1; x++) if (sim.nodeOn(a, y * a.w + x)?.kind === 'pine') return true;
  return false;
}

/** Whether a blow can travel between two bodies: no wall or trunk between, and no cliff. Used in both directions. */
export function canHit(sim: Sim, a: Area, from: Point, to: Point): boolean {
  const steps = Math.max(1, Math.ceil(Math.hypot(to.x - from.x, to.y - from.y) / 0.25));
  let last = heightAt(a, Math.floor(from.x), Math.floor(from.y));
  for (let i = 1; i <= steps; i++) {
    const h = heightAt(a, Math.floor(from.x + ((to.x - from.x) * i) / steps), Math.floor(from.y + ((to.y - from.y) * i) / steps));
    if (Math.abs(h - last) > 1) return false;
    last = h;
  }
  return lineClear(sim, a, from, to, 'sight');
}

/** Keeps bodies from standing inside each other or the player. */
export function separate(sim: Sim): void {
  const p = sim.state.player;
  const list = sim.state.kept.filter((k) => k.area === p.area && k.mode !== 'down');
  const a = sim.area;
  for (let i = 0; i < list.length; i++) {
    const k = list[i]!;
    const r = KEPT[k.type].radius;
    for (const o of [p, ...list.slice(i + 1)]) {
      const min = r + (o === p ? PLAYER.radius : KEPT[(o as Kept).type].radius);
      const dx = k.x - o.x;
      const dy = k.y - o.y;
      const d = Math.hypot(dx, dy);
      if (d >= min || (o === p && p.dodge)) continue;
      const push = (min - d) * 0.6;
      moveBody(sim, a, k, (dx / (d || 1)) * push, (dy / (d || 1)) * push, r);
    }
  }
}
