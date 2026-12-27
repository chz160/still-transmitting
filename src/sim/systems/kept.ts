import { KEPT, type KeptType } from '../../data/enemies.ts';
import { DT, KEPT_AI as AI, PLAYER } from '../../data/tuning.ts';
import { angleDiff, moveBody, turnToward } from '../move.ts';
import { lineClear, type Point } from '../path.ts';
import type { Sim } from '../sim.ts';
import type { Kept, KeptMode } from '../types.ts';
import { getArea } from '../world/world.ts';
import { hurtPlayer } from './player.ts';

export function spawnKept(sim: Sim, type: KeptType, x: number, y: number): Kept {
  const k: Kept = {
    id: sim.id(), area: sim.state.player.area, x, y, prevX: x, prevY: y, facing: 0, vx: 0, vy: 0,
    type, hp: KEPT[type].hp, mode: 'watch', t: 0, until: sim.rng.range(AI.boldAfter[0], AI.boldAfter[1]), spin: sim.rng.sign(), feint: false, bold: 0, chased: 0,
  };
  sim.state.kept.push(k);
  return k;
}

function enter(k: Kept, mode: KeptMode, until = 0): void {
  k.mode = mode;
  k.t = 0;
  k.until = until;
}

const fighting = (k: Kept) => k.mode === 'charge' || k.mode === 'strike';

export function stepKept(sim: Sim): void {
  const p = sim.state.player;
  for (const k of [...sim.state.kept]) {
    if (k.area !== p.area) continue;
    k.t += DT;
    think(sim, k);
  }
  separate(sim);
}

function think(sim: Sim, k: Kept): void {
  const p = sim.state.player;
  const def = KEPT[k.type];
  const dx = p.x - k.x;
  const dy = p.y - k.y;
  const d = Math.hypot(dx, dy) || 0.01;
  const toPlayer = Math.atan2(dy, dx);
  const wounded = k.hp < def.hp * AI.woundedBelow;
  const see = d < AI.sightRange && lineClear(sim, getArea(k.area), k, p, 'sight');

  switch (k.mode) {
    case 'watch': {
      // Being approached counts as a threat; being ignored makes it bolder.
      const approaching = d < AI.retreatAt;
      if (approaching) {
        k.chased += DT;
        enter(k, 'retreat', sim.rng.range(1.2, 2));
        break;
      }
      if (see) k.bold += DT * (d < AI.watchMax + 2 ? 1 : 0.5);
      if (k.bold > k.until) {
        sim.emit({ type: 'keptSpot', id: k.id, x: k.x, y: k.y });
        enter(k, 'circle', sim.rng.range(1.5, 3));
        break;
      }
      if (d > AI.watchMax) steer(sim, k, p, def.speed * 0.5);
      else if (d < AI.watchMin) away(sim, k, def.speed * 0.4);
      else {
        // Shifts position now and then, and freezes in between.
        const phase = (k.t + k.id * 1.7) % 6;
        if (phase > 4.4) orbit(sim, k, d, def.speed * 0.35);
        else still(k);
        k.facing = turnToward(k.facing, toPlayer, 5 * DT);
      }
      break;
    }
    case 'retreat':
      away(sim, k, def.speed * 0.85);
      if (d < AI.retreatAt + 2) k.chased += DT;
      if (k.chased > AI.leaveAfterChase) {
        // Cornered or fed up: a quarter of them turn and fight instead of leaving.
        if (sim.rng.chance(0.25)) enter(k, 'circle', 1);
        else flee(sim, k);
      } else if (k.t > k.until && d > AI.retreatAt) enter(k, 'watch', sim.rng.range(AI.boldAfter[0], AI.boldAfter[1]));
      break;
    case 'circle': {
      if (d > AI.sightRange + 4) {
        k.bold = 0;
        enter(k, 'watch', sim.rng.range(AI.boldAfter[0], AI.boldAfter[1]));
        break;
      }
      if (d > AI.circleMax) steer(sim, k, p, def.speed * 0.75);
      else if (d < AI.circleMin - 0.6) away(sim, k, def.speed * 0.6);
      else orbit(sim, k, d, def.speed * 0.5);
      k.facing = turnToward(k.facing, toPlayer, 8 * DT);
      if (k.t > k.until && see && d < AI.circleMax + 1.5) {
        const busy = sim.state.kept.filter((o) => o !== k && o.area === k.area && fighting(o)).length;
        if (busy < AI.maxAttackers) {
          k.feint = sim.rng.chance(AI.feintChance);
          enter(k, 'charge', 2.2);
        } else enter(k, 'circle', sim.rng.range(0.6, 1.4));
      }
      break;
    }
    case 'charge':
      steer(sim, k, p, def.speed);
      k.facing = turnToward(k.facing, toPlayer, 10 * DT);
      if (k.feint && d < AI.feintStop) {
        if (sim.rng.chance(0.5)) k.spin = k.spin === 1 ? -1 : 1;
        enter(k, 'circle', sim.rng.range(0.8, 1.6));
      } else if (d < def.reach * 0.92) {
        enter(k, 'strike');
        sim.emit({ type: 'keptWindup', id: k.id, x: k.x, y: k.y, seconds: def.windup });
      } else if (k.t > k.until) enter(k, 'circle', 1);
      break;
    case 'strike':
      still(k);
      // Tracks the player for the first half of the wind-up only, so that a dodge or sidestep works.
      if (k.t < def.windup * 0.5) k.facing = turnToward(k.facing, toPlayer, 7 * DT);
      if (k.t >= def.windup) {
        const inArc = Math.abs(angleDiff(toPlayer, k.facing)) < 0.95;
        const hit = d < def.reach + PLAYER.radius && inArc && hurtPlayer(sim, def.damage, dx / d, dy / d);
        sim.emit({ type: 'keptStrike', id: k.id, x: k.x, y: k.y, hit });
        enter(k, 'recover', hit ? def.recover * 0.6 : def.recover);
      }
      break;
    case 'recover':
      still(k);
      if (k.t > k.until) enter(k, 'circle', sim.rng.range(1, 2.4));
      break;
    case 'stagger':
      still(k);
      if (k.t > k.until) {
        if (wounded) flee(sim, k);
        else enter(k, 'circle', sim.rng.range(0.3, 1.2));
      }
      break;
    case 'flee':
      away(sim, k, def.speed * 1.05);
      if (d > AI.sightRange + 6 || k.t > 9) {
        // Back later, warier than before.
        k.bold = 0;
        k.chased = 0;
        k.hp = Math.min(def.hp, k.hp + def.hp * 0.5);
        enter(k, 'watch', sim.rng.range(AI.boldAfter[0], AI.boldAfter[1]));
      }
      break;
    case 'down':
      still(k);
      if (k.t > 10) sim.state.kept.splice(sim.state.kept.indexOf(k), 1);
      break;
  }
}

function flee(sim: Sim, k: Kept): void {
  enter(k, 'flee');
  sim.emit({ type: 'keptFlee', id: k.id, x: k.x, y: k.y });
}

export function hurtKept(sim: Sim, k: Kept, damage: number, dx: number, dy: number): void {
  if (k.mode === 'down') return;
  const def = KEPT[k.type];
  // Hitting it during its recovery is the reward for reading the attack.
  const dealt = k.mode === 'recover' ? damage * 1.5 : damage;
  k.hp -= dealt;
  moveBody(sim, getArea(k.area), k, dx * def.knock, dy * def.knock, def.radius);
  const dead = k.hp <= 0;
  if (dead) {
    k.hp = 0;
    enter(k, 'down');
  } else if (def.knock > 0.3 || k.mode !== 'strike') enter(k, 'stagger', 0.35);
  sim.emit({ type: 'keptHit', id: k.id, x: k.x, y: k.y, dx, dy, damage: dealt, dead });
}

function go(sim: Sim, k: Kept, ang: number, speed: number): number {
  const s = Math.min(1, 12 * DT);
  k.vx += (Math.cos(ang) * speed - k.vx) * s;
  k.vy += (Math.sin(ang) * speed - k.vy) * s;
  return moveBody(sim, getArea(k.area), k, k.vx * DT, k.vy * DT, KEPT[k.type].radius);
}

function still(k: Kept): void {
  k.vx *= 0.7;
  k.vy *= 0.7;
}

/** Runs toward a point: straight if the way is clear, otherwise along a path. */
function steer(sim: Sim, k: Kept, to: Point, speed: number): void {
  const a = getArea(k.area);
  let aim: Point = to;
  if (!lineClear(sim, a, k, to, 'walk')) {
    const path = sim.paths.find(a, k, to, { limit: 1500, near: 1 });
    // Look two tiles ahead for a smoother line, but only if that is still walkable.
    if (path?.length) aim = path[1] && lineClear(sim, a, k, path[1], 'walk') ? path[1] : path[0]!;
  }
  const ang = Math.atan2(aim.y - k.y, aim.x - k.x);
  k.facing = turnToward(k.facing, ang, 10 * DT);
  go(sim, k, ang, speed);
}

function orbit(sim: Sim, k: Kept, d: number, speed: number): void {
  const p = sim.state.player;
  const out = Math.atan2(k.y - p.y, k.x - p.x);
  // Drift outward or inward toward the middle of the ring while going round.
  const mid = k.mode === 'watch' ? (AI.watchMin + AI.watchMax) / 2 : (AI.circleMin + AI.circleMax) / 2;
  const ang = out + k.spin * (Math.PI / 2 + Math.max(-0.6, Math.min(0.6, (d - mid) * 0.35)));
  if (go(sim, k, ang, speed) < speed * DT * 0.25 && k.t > 0.4) k.spin = k.spin === 1 ? -1 : 1;
}

/** Backs off, trying wider and wider angles when the straight way is blocked. */
function away(sim: Sim, k: Kept, speed: number): void {
  const p = sim.state.player;
  const out = Math.atan2(k.y - p.y, k.x - p.x);
  const a = getArea(k.area);
  for (const off of [0, 0.5, -0.5, 1, -1, 1.5, -1.5]) {
    const ang = out + off * k.spin;
    if (!lineClear(sim, a, k, { x: k.x + Math.cos(ang) * 1.6, y: k.y + Math.sin(ang) * 1.6 }, 'walk')) continue;
    k.facing = turnToward(k.facing, k.mode === 'watch' ? out + Math.PI : ang, 10 * DT);
    go(sim, k, ang, speed);
    return;
  }
  still(k);
}

/** Keeps bodies from standing inside each other or the player. */
function separate(sim: Sim): void {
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
