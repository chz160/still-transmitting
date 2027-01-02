import { LAYOUT, type Layout } from '../../data/controls.ts';
import { KEPT } from '../../data/enemies.ts';
import type { NodeKind } from '../../data/nodes.ts';
import { SUPPER } from '../../data/puzzles.ts';
import { LIGHTS, TIME } from '../../data/light.ts';
import { CALLER, COVERED, DT, KEPT_AI as AI, OPEN, PACK, PLAYER, STEP_LIFTS } from '../../data/tuning.ts';
import { angleDiff, canStand, moveBody, obstacleDepth, turnToward } from '../move.ts';
import { lineClear, type Point } from '../path.ts';
import type { Sim } from '../sim.ts';
import type { Kept, Structure } from '../types.ts';
import { canWade, heightAt, type Area } from '../world/area.ts';
import { getArea } from '../world/world.ts';
import { isWounded, type Senses } from './keptBrain.ts';
import { ownLight, type Lamp } from './light.ts';
import { isPeaceful } from './foes.ts';
import { hurried } from './puzzles.ts';
import { faceOf, gapTo } from './structures.ts';
import { darkness } from './time.ts';
import { groundNow, groundsNow } from './water.ts';

/**
 * How the Kept get around. Routes live on the Kept itself, so a loaded game continues exactly as it would have, and `plan` limits how
 * often a new one is searched for.
 */

/** Tall enough to stand half behind. */
const COVER: ReadonlySet<NodeKind> = new Set(['pine', 'birch', 'deadTree', 'paleTree']);

/** Whether a light reaches a point, wherever that is. */
export function shinesOn(l: Lamp, x: number, y: number, more = 0): boolean {
  const r = LIGHTS[l.kind].radius + more;
  const dx = Math.abs(l.x - x);
  const dy = Math.abs(l.y - y);
  // Most points are too far away on one side alone, and `Math.hypot` makes garbage each time.
  return dx < r && dy < r && Math.hypot(dx, dy) < r;
}

/** The fire or standing torch whose light falls on a point, or null. By day no fire stands out. `more` widens its light, in metres. */
export function fireAt(sim: Sim, at: Point, more = 0): Lamp | null {
  if (!sim.lamps.length || darkness(sim) < TIME.litUntil) return null;
  return sim.lamps.find((l) => l.area === sim.state.player.area && shinesOn(l, at.x, at.y, more)) ?? null;
}

/** The blind do not know that there is a light, and on a raid nobody cares. */
/** Whoever goes to a table or comes from there minds nothing on the way. */
export const fearsLight = (sim: Sim, k: Pick<Kept, 'type' | 'group'> & Partial<Pick<Kept, 'mode'>>) => !KEPT[k.type].blind && !isPeaceful(k) && !sim.state.groups[k.group]?.raid;

/** Whether a straight line leads through the light of a fire that it would rather go round. From inside a light, or into one, any line will do. */
function litBetween(sim: Sim, k: Kept, to: Point): boolean {
  if (!sim.lamps.length || darkness(sim) < TIME.litUntil || !fearsLight(sim, k) || fireAt(sim, k) || fireAt(sim, to)) return false;
  const dx = to.x - k.x;
  const dy = to.y - k.y;
  return sim.lamps.some((l) => {
    const along = Math.max(0, Math.min(1, ((l.x - k.x) * dx + (l.y - k.y) * dy) / (dx * dx + dy * dy || 1)));
    return l.area === k.area && Math.hypot(k.x + dx * along - l.x, k.y + dy * along - l.y) < LIGHTS[l.kind].radius;
  });
}

/** Whether one that only watches would come so near to the player on a straight line that it had to back off again. */
function tooNear(sim: Sim, k: Kept, to: Point): boolean {
  if (k.mode !== 'watch') return false;
  const p = sim.state.player;
  const [dx, dy] = [to.x - k.x, to.y - k.y];
  const along = Math.max(0, Math.min(1, ((p.x - k.x) * dx + (p.y - k.y) * dy) / (dx * dx + dy * dy || 1)));
  return Math.hypot(k.x + dx * along - p.x, k.y + dy * along - p.y) < AI.retreatAt + AI.passBy;
}

/** How far the light in the player's hand reaches, if it makes this one hesitate. 0 if not. */
export function heldLight(sim: Sim, k: Kept): number {
  const own = ownLight(sim.state.player);
  return own === 'bare' || darkness(sim) < TIME.litUntil || !fearsLight(sim, k) ? 0 : LIGHTS[own].radius;
}

/** The ring that it waits on around the player: at the edge of a light in their hand, as far as the picture allows. */
export function ringOf(sim: Sim, k: Kept): { near: number; far: number } {
  const near = Math.max(AI.circleMin, Math.min(heldLight(sim, k), PACK.torchRing));
  return { near, far: near + AI.circleMax - AI.circleMin };
}

const wet = (sim: Sim, a: Area, x: number, y: number) => canWade(groundNow(sim, a, x, y));

/** Whether a body of this width has room at a point. One that is put down where it has none cannot take a single step. */
export const fits = (sim: Sim, a: Area, at: Point, r: number) =>
  canStand(sim, a, at.x, at.y, r, heightAt(a, Math.floor(at.x), Math.floor(at.y))) && obstacleDepth(sim, a, at.x, at.y, r) === 0;

/** Whether a body of this width can walk straight there. Stricter than `lineClear`, which lets shoulders catch on ledges. */
export function canWalk(sim: Sim, a: Area, k: Kept, to: Point, from: Point = k): boolean {
  const r = KEPT[k.type].radius;
  const steps = Math.max(1, Math.ceil(Math.hypot(to.x - from.x, to.y - from.y) / 0.3));
  let h = heightAt(a, Math.floor(from.x), Math.floor(from.y));
  for (let i = 1; i <= steps; i++) {
    const x = from.x + ((to.x - from.x) * i) / steps;
    const y = from.y + ((to.y - from.y) * i) / steps;
    if (!canStand(sim, a, x, y, r, h) || obstacleDepth(sim, a, x, y, r) > 0.05) return false;
    h = heightAt(a, Math.floor(x), Math.floor(y));
  }
  return true;
}

/** Walks at an angle, or limps. Returns the distance covered, and notes when something is in the way. */
export function go(sim: Sim, k: Kept, ang: number, healthy: number): number {
  const speed = hurried(sim, k, isWounded(k) ? healthy * AI.limp : healthy);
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
  const wading = wet(sim, a, k.x, k.y);
  // One that already stands in a fire's light may go through it, to get out.
  const shy = sim.lamps.length > 0 && fearsLight(sim, k) && !fireAt(sim, k);
  for (const off of [0, 0.45, -0.45, 0.9, -0.9]) {
    // The first try to each side follows the way it is circling, so it does not dither in front of a tree.
    const ang = want + off * k.spin;
    const to = { x: k.x + Math.cos(ang) * ahead, y: k.y + Math.sin(ang) * ahead };
    if ((wading || !wet(sim, a, to.x, to.y)) && canWalk(sim, a, k, to) && !(shy && fireAt(sim, to))) return ang;
  }
  return null;
}

/** Goes round the player, or round another place, on a ring, drifting toward the middle of it. `d` is how far away that is now. */
export function orbit(sim: Sim, k: Kept, d: number, near: number, far: number, speed: number, p: Point = sim.state.player): void {
  const end = k.route.at(-1);
  if (end) {
    const left = Math.hypot(end.x - p.x, end.y - p.y);
    // On its way in between trees it goes on to the middle of the ring, or it would turn back at the edge again and again.
    if (left < near - 0.5 && d > (near + far) / 2) {
      chase(sim, k, p, speed);
      return;
    }
    // Now it is there, or the player has moved on.
    if (left < near - 0.5 || left > far + 0.5) k.route = [];
    else if (follow(sim, k, speed)) return;
  }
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
    k.plan = AI.replan * 2;
    if (!planRing(sim, k, out, near, far, p)) k.spin = k.spin === 1 ? -1 : 1;
  }
}

/** Paces along the edge of a fire's light while the player is in it, or gets out of it. Returns false where there is no such light. */
export function keepsToTheDark(sim: Sim, k: Kept, s: Senses, part: number): boolean {
  if (!sim.lamps.length || !fearsLight(sim, k)) return false;
  const own = fireAt(sim, k);
  const fire = fireAt(sim, sim.state.player) ?? own;
  if (!fire) return false;
  const { radius } = LIGHTS[fire.kind];
  const d = Math.hypot(k.x - fire.x, k.y - fire.y);
  const speed = s.def.speed * part;
  // Not into the arms of someone who stands at the edge as well.
  const close = s.d < (s.def.calls ? CALLER.near : AI.circleMin);
  if (close) k.spin = angleDiff(Math.atan2(k.y - fire.y, k.x - fire.x), Math.atan2(sim.state.player.y - fire.y, sim.state.player.x - fire.x)) > 0 ? 1 : -1;
  const end = k.route.at(-1);
  if (own && (close || (end && !fireAt(sim, end)))) {
    // The nearest way out may lead to the player. Once it has found another, it goes on to the end of that.
    if (!escape(sim, k, radius, speed * 2)) return false;
  } else if (k.mode === 'watch' && s.watched && !own) still(k);
  else if (d > radius + PACK.edge[1] + 0.4 && !close) chase(sim, k, fire, speed);
  else orbit(sim, k, d, radius + PACK.edge[0], radius + PACK.edge[1], speed * (own ? 2 : 1), fire);
  k.facing = turnToward(k.facing, s.toPlayer, 9 * DT);
  return true;
}

/** Finds a way to another part of the ring when trees or a cliff bar it here, by either side. Returns false if there is none. */
function planRing(sim: Sim, k: Kept, out: number, near: number, far: number, p: Point): boolean {
  const a = getArea(k.area);
  const from = wayOut(sim, a, k);
  for (let i = 0; i < 16; i++) {
    // The second half of the tries go farther round, and will do with wet feet: below a ledge there may be no dry part of the ring at all.
    const last = i >= 8;
    const side = i % 4 < 3 ? -k.spin : k.spin;
    const ang = out + side * sim.rng.range(0.5, last ? Math.PI : 1.6);
    const r = sim.rng.range(near, far);
    const at = { x: p.x + Math.cos(ang) * r, y: p.y + Math.sin(ang) * r };
    if (!sim.paths.open(a, Math.floor(at.x), Math.floor(at.y)) || (!last && wet(sim, a, at.x, at.y))) continue;
    const route = sim.paths.find(a, from.at(-1)!, at, { limit: AI.ringSearch, cost: dryCost(sim, a, k) });
    if (!route?.length) continue;
    setOut(sim, k, route, from);
    k.spin = side === 1 ? 1 : -1;
    return true;
  }
  // Then closer in, along the way to the player, as far as the ring goes.
  const inward = sim.paths.find(a, from.at(-1)!, p, { limit: AI.ringSearch, near: 1, cost: dryCost(sim, a, k) }) ?? [];
  setOut(sim, k, inward.filter((at) => Math.hypot(at.x - p.x, at.y - p.y) > near), from);
  return k.route.length > 0;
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
  // Pushed off its way, with a ledge now between: a new route from here is needed, or it would push against the ledge for good. One that
  // is only held up by another waits a little longer for that.
  const ahead = k.route[0];
  if (k.stuck >= AI.stuckFor || (k.stuck >= AI.offItsWay && ahead && !canWalk(sim, a, k, ahead))) {
    k.stuck = 0;
    k.route = [];
  }
  // Skips ahead whenever the way is clear, which turns tile steps into smooth lines. In a tight corner it goes to the point itself:
  // turning off early would leave its shoulder caught on a ledge.
  let clear = true;
  const feels = !sim.paths.canLeave(a, Math.floor(k.x), Math.floor(k.y));
  for (;;) {
    const [here, next] = k.route;
    if (!here) return false;
    if (next && !feels && canWalk(sim, a, k, next) && !litBetween(sim, k, next) && !tooNear(sim, k, next)) k.route.shift();
    else if (Math.hypot(here.x - k.x, here.y - k.y) < ON_THE_SPOT) {
      // The last few centimetres too: a Breaker is so wide that it catches on the ledges of a gap if it is that far off the middle.
      moveBody(sim, a, k, here.x - k.x, here.y - k.y, KEPT[k.type].radius);
      k.route.shift();
    }
    else {
      clear = !next && Math.hypot(here.x - k.x, here.y - k.y) > 1;
      break;
    }
  }
  const to = k.route[0]!;
  const ang = Math.atan2(to.y - k.y, to.x - k.x);
  k.facing = turnToward(k.facing, ang, 10 * DT);
  if (feels && Math.hypot(to.x - k.x, to.y - k.y) <= FEEL.step + ON_THE_SPOT) {
    // The same steps that `wayOut` found, in full. It hopped in here, and at walking pace a corner of the ledge would stop it.
    k.vx = (to.x - k.x) / DT;
    k.vy = (to.y - k.y) / DT;
    k.stuck = moveBody(sim, a, k, to.x - k.x, to.y - k.y, KEPT[k.type].radius) < 0.01 ? k.stuck + DT : 0;
    return true;
  }
  // Slows down for the last step to such a point, or it would overshoot and turn back.
  go(sim, k, ang, clear ? speed : Math.min(speed, 0.5 + Math.hypot(to.x - k.x, to.y - k.y) * 8));
  return true;
}

/** How it feels its way out of a corner: the length of a step, how fine the places are that it tells apart, and how many it tries. */
const FEEL = { step: 0.15, grain: 0.1, most: 900 };

/**
 * Where a route has to begin: usually just where it stands. But a body can slip round a trunk to a place that the grid of tiles knows no way
 * out of, the tile of a tree for one, and every route from there would fail or lead straight through the trunk. Then it feels its way back,
 * step by step, to the nearest place that a route can begin at. Returns the whole way there, where it stands now included.
 */
export function wayOut(sim: Sim, a: Area, k: Kept): Point[] {
  if (sim.paths.canLeave(a, Math.floor(k.x), Math.floor(k.y))) return [k];
  const r = KEPT[k.type].radius;
  const been = new Set<string>();
  const queue: { at: Point; from: number }[] = [{ at: k, from: -1 }];
  for (let i = 0; i < queue.length && i < FEEL.most; i++) {
    const { at } = queue[i]!;
    const tile = { x: Math.floor(at.x) + 0.5, y: Math.floor(at.y) + 0.5 };
    if (i && sim.paths.canLeave(a, Math.floor(at.x), Math.floor(at.y)) && canWalk(sim, a, k, tile, at)) {
      const way = [tile];
      for (let b = i; b > 0; b = queue[b]!.from) way.push(queue[b]!.at);
      return [...way, k].reverse();
    }
    for (let n = 0; n < 8; n++) {
      // Moved like the body itself, because the gap that it came through may be no wider than that.
      const to = { ...k, x: at.x, y: at.y };
      moveBody(sim, a, to, Math.cos((n * Math.PI) / 4) * FEEL.step, Math.sin((n * Math.PI) / 4) * FEEL.step, r);
      const cell = `${Math.round(to.x / FEEL.grain)},${Math.round(to.y / FEEL.grain)}`;
      if (been.has(cell)) continue;
      been.add(cell);
      queue.push({ at: { x: to.x, y: to.y }, from: i });
    }
  }
  return [k];
}

/** Sets out on a route, which began where `out` ends. One that stands at the edge of its tile may have to step to the middle of it first. */
export function setOut(sim: Sim, k: Kept, route: Point[], out: Point[]): void {
  if (out.length > 1 && route.length) {
    k.route = [...out.slice(1), ...route];
    return;
  }
  const a = getArea(k.area);
  const own = { x: Math.floor(k.x) + 0.5, y: Math.floor(k.y) + 0.5 };
  const [next] = route;
  k.route = next && !canWalk(sim, a, k, next) && canWalk(sim, a, k, own) && canWalk(sim, a, k, next, own) ? [own, ...route] : route;
}

/** What it would rather not walk through: water, and the light of a fire. */
export function dryCost(sim: Sim, a: Area, k: Kept): (tx: number, ty: number) => number {
  const ground = groundsNow(sim, a);
  const wade = (tx: number, ty: number) => (canWade(ground(ty * a.w + tx)) ? AI.waterCost : 0);
  if (!sim.lamps.length || darkness(sim) < TIME.litUntil || !fearsLight(sim, k)) return wade;
  // A search asks for every tile that it looks at, so what is the same for all of them is worked out once, here. Never keep it for the next search: a
  // fire may be lit, burn out or be broken in between, even within a tick.
  const fires = sim.lamps.filter((l) => l.area === sim.state.player.area);
  return (tx, ty) => wade(tx, ty) + (anyShinesOn(fires, tx + 0.5, ty + 0.5) ? PACK.lightCost : 0);
}

function anyShinesOn(fires: readonly Lamp[], x: number, y: number): boolean {
  for (const l of fires) if (shinesOn(l, x, y)) return true;
  return false;
}

/** Close enough to a point of a route, if it has to go to the point itself. */
const ON_THE_SPOT = 0.07;

/** The offsets of the places tried in a tile, middle first. */
const PLACES = [-0.4, -0.2, 0, 0.2, 0.4].flatMap((y) => [-0.4, -0.2, 0, 0.2, 0.4].map((x) => ({ x, y }))).sort((p, q) => Math.hypot(p.x, p.y) - Math.hypot(q.x, q.y));

const NUDGES = [[0.1, 0], [-0.1, 0], [0, 0.1], [0, -0.1]] as const;

/** Where somebody else stands to hit a piece, or is about to, and how wide they are. */
interface Held extends Point {
  r: number;
}

/**
 * The places before a piece that others have. Between trees there may be room for only one, and two that both want it would push each other off it for
 * as long as they like. Whoever strikes already has the place, then whoever is nearer to the piece.
 */
function placesHeld(sim: Sim, k: Kept, piece: Structure): Held[] {
  const out: Held[] = [];
  const own = gapTo(piece, k);
  for (const o of sim.state.kept) {
    if (o === k || o.area !== k.area || !o.prey) continue;
    const { radius: r } = KEPT[o.type];
    if (FIRM.has(o.mode)) out.push({ x: o.x, y: o.y, r });
    else if (o.prey === k.prey) {
      const ahead = own - gapTo(piece, o);
      const end = o.route.at(-1);
      if (end && (Math.abs(ahead) < AI.level ? o.id < k.id : ahead > 0)) out.push({ x: end.x, y: end.y, r });
    }
  }
  return out;
}

/**
 * Where in a tile it could stand to get its hands on the target, or null. The target may be in a nook between trees or on a ledge that a
 * route cannot enter, but that an arm can: nobody is safe there. Of a structure, `piece`, it has to reach the side that it stands before.
 */
export function reachFrom(sim: Sim, a: Area, k: Pick<Kept, 'type' | 'group'>, to: Point, far: number, tx: number, ty: number, piece: Structure | null, held: readonly Held[] = []): Point | null {
  const middle = { x: tx + 0.5, y: ty + 0.5 };
  if ((piece ? gapTo(piece, middle) : Math.hypot(middle.x - to.x, middle.y - to.y)) > far + 0.5) return null;
  const { radius } = KEPT[k.type];
  const shy = piece !== null && fearsLight(sim, k);
  for (const { x, y } of PLACES) {
    const at = { x: tx + 0.5 + x, y: ty + 0.5 + y };
    const hand = piece ? faceOf(piece, at) : to;
    if (Math.hypot(at.x - hand.x, at.y - hand.y) > far - ON_THE_SPOT || !fits(sim, a, at, radius) || (shy && fireAt(sim, at))) continue;
    if (held.some((o) => Math.hypot(at.x - o.x, at.y - o.y) < radius + o.r)) continue;
    // Not through a crack: a hand's breadth to any side must do as well, because it never stands quite still.
    if (canHit(sim, a, at, hand) && NUDGES.every(([nx, ny]) => canHit(sim, a, { x: at.x + nx, y: at.y + ny }, hand))) return at;
  }
  return null;
}

/**
 * Heads for a moving target: straight when nothing is in the way, otherwise by a route. Returns false when it cannot get there.
 * `within` is how near the caller needs it to be. The route ends there and no sooner, or it would stand and wait just out of reach. If the target
 * is a structure, `piece`, that counts from its edge, and `to` is its middle.
 */
export function chase(sim: Sim, k: Kept, to: Point, speed: number, within = strikeRange(k), piece: Structure | null = null): boolean {
  const a = getArea(k.area);
  if (canWalk(sim, a, k, to) && !litBetween(sim, k, to)) {
    // Kept as a route of one step, so that one on its way in to the ring still knows it in the next moment.
    k.route = [{ x: to.x, y: to.y }];
    // If the way closes again in the next moment, it must not have to stop and wait for a route.
    k.plan = Math.min(k.plan, AI.replan / 4);
    const ang = Math.atan2(to.y - k.y, to.x - k.x);
    k.facing = turnToward(k.facing, ang, 10 * DT);
    go(sim, k, ang, speed);
    return true;
  }
  if (k.plan <= 0) {
    k.plan = AI.replan;
    const out = wayOut(sim, a, k);
    const held = piece ? placesHeld(sim, k, piece) : [];
    const route = sim.paths.find(a, out.at(-1)!, to, { limit: AI.searchLimit, accept: (tx, ty) => reachFrom(sim, a, k, to, within, tx, ty, piece, held), cost: dryCost(sim, a, k) });
    if (!route) {
      // As near as it can get, rather than standing wherever it happens to be.
      setOut(sim, k, sim.paths.nearest(a), out);
      if (!follow(sim, k, speed)) still(k);
      return false;
    }
    // Already beside the target with only a tree between them: go straight and slide round it.
    setOut(sim, k, route.length ? route : [{ x: to.x, y: to.y }], out);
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
  const shy = fearsLight(sim, k);
  const spots: { at: Point; score: number }[] = [];
  for (let i = 0; i < 16; i++) {
    const ang = out + (i * Math.PI) / 8;
    for (const reach of [distance, distance / 2]) {
      const at = { x: k.x + Math.cos(ang) * reach, y: k.y + Math.sin(ang) * reach };
      if (!sim.paths.open(a, Math.floor(at.x), Math.floor(at.y)) || wet(sim, a, at.x, at.y)) continue;
      const heading = Math.atan2(k.vy, k.vx);
      // Keeps to its present course when choices are close, so it does not zigzag.
      const turn = Math.hypot(k.vx, k.vy) > 1 ? Math.abs(angleDiff(ang, heading)) : 0;
      const lit = shy && fireAt(sim, at) ? PACK.lightCost : 0;
      spots.push({ at, score: Math.hypot(at.x - p.x, at.y - p.y) - turn - lit });
    }
  }
  spots.sort((x, y) => y.score - x.score);
  const near = Math.hypot(k.x - p.x, k.y - p.y);
  const dry = dryCost(sim, a, k);
  const cost = (tx: number, ty: number) => {
    const d = Math.hypot(tx + 0.5 - p.x, ty + 0.5 - p.y);
    return dry(tx, ty) + (d < near && d < AI.circleMin ? 12 : 0);
  };
  let way: Point[] = [];
  const from = wayOut(sim, a, k);
  let best = -Infinity;
  for (const { at, score } of spots.slice(0, 5)) {
    const route = sim.paths.find(a, from.at(-1)!, at, { limit: 400, cost });
    if (!route?.length) continue;
    // A long way round is probably up a dead end, so open ground wins over a spot behind a cliff.
    const detour = Math.max(0, route.length - Math.hypot(at.x - k.x, at.y - k.y));
    if (score - detour * 1.5 <= best) continue;
    best = score - detour * 1.5;
    way = route;
  }
  setOut(sim, k, way, from);
  return k.route.length > 0;
}

/** Runs along a way out, choosing a new one when it ends or the player cuts it off. Returns false when cornered. */
export function escape(sim: Sim, k: Kept, distance: number, speed: number): boolean {
  const p = sim.state.player;
  // It may have been on its way to a fire, to pace along the edge of its light.
  const end = k.route.at(-1);
  if (end && fearsLight(sim, k) && fireAt(sim, end) && !fireAt(sim, k)) k.route = [];
  const next = k.route[0];
  const cutOff = next && Math.hypot(k.x - p.x, k.y - p.y) < AI.circleMin && Math.abs(angleDiff(Math.atan2(next.y - k.y, next.x - k.x), Math.atan2(p.y - k.y, p.x - k.x))) < 0.8;
  if (k.plan <= 0 && (!next || cutOff)) planEscape(sim, k, distance);
  if (follow(sim, k, speed)) return true;
  still(k);
  k.stuck += DT;
  return false;
}

/** The picture that one who watches wants to stand in, or null in the dark, where nobody would see it so far out. */
export const viewFor = (sim: Sim): number | null => (darkness(sim) < TIME.litUntil ? sim.view : null);

/** How far a place is to the right of the player and up from them, in metres on the ground as the picture shows it. */
function inPicture(p: Point, at: Point, view: number): { right: number; up: number } {
  const [s, c] = [Math.sin(view), Math.cos(view)];
  return { right: (at.x - p.x) * c - (at.y - p.y) * s, up: -(at.x - p.x) * s - (at.y - p.y) * c };
}

/** The reverse: a step on the ground that goes so far to the right and up in the picture. */
function onGround(right: number, up: number, view: number): Point {
  const [s, c] = [Math.sin(view), Math.cos(view)];
  return { x: right * c - up * s, y: -right * s - up * c };
}

/** How far a place is outside the ring around the player that it watches from. 0 when inside. With a `view` that ring is as wide as the picture. */
export function offRing(p: Point, at: Point, view: number | null = null): number {
  if (view !== null) {
    const { right, up } = inPicture(p, at, view);
    return Math.max(0, Math.hypot(right, up) - AI.watchFar, Math.abs(right) - AI.watchSide, Math.abs(up) - AI.watchAcross);
  }
  const dx = at.x - p.x;
  const dy = at.y - p.y;
  return Math.max(0, Math.hypot(dx, dy) - AI.watchMax, Math.max(Math.abs(dx + dy), Math.abs(dx - dy)) * Math.SQRT1_2 - AI.watchAcross);
}

/** Whether the controls would cover somebody who stands there, or the picture ends before their head or feet do. */
export function isCovered(a: Area, p: Point, at: Point, view: number, { left, buttons }: Layout = LAYOUT): boolean {
  const { right, up } = inPicture(p, at, view);
  const shown = up + (heightAt(a, Math.floor(at.x), Math.floor(at.y)) - heightAt(a, Math.floor(p.x), Math.floor(p.y))) * STEP_LIFTS;
  const side = left ? -right : right;
  return COVERED[buttons].some((c) => side > c.from && side < c.to && shown > c.low && shown < c.high);
}

/** Whether a place is on the ring now, neither too far nor too near. */
export const isLookout = (p: Point, at: Point | undefined, view: number | null = null) => at !== undefined && offRing(p, at, view) <= 0 && Math.hypot(at.x - p.x, at.y - p.y) >= AI.watchMin;

const TRIES = 32;

/** A place in the picture that the controls leave free, on flat ground. */
function between(sim: Sim, view: number, i: number): Point {
  const { left, buttons } = sim.layout;
  const { right, up } = OPEN[buttons][i % OPEN[buttons].length]!;
  return onGround(sim.rng.range(...right) * (left ? -1 : 1), sim.rng.range(...up), view);
}

/** Finds the next place to stand and stare from: on the ring, in view, and beside a tree if there is one. Returns false if there is none. */
export function planLookout(sim: Sim, k: Kept): boolean {
  const p = sim.state.player;
  const a = getArea(k.area);
  const now = Math.atan2(k.y - p.y, k.x - p.x);
  const view = viewFor(sim);
  const outside = offRing(p, k, view) > AI.watchSlack;
  // Somebody who walks off has to be kept up with. Coming up to one who stays where they are, by day, it may as well make for the best place at once.
  const behind = outside && (view === null || Math.hypot(p.vx, p.vy) > AI.walksOff);
  // From under the controls only a place in the open is worth the walk.
  const picky = !outside && view !== null && isCovered(a, p, k, view, sim.layout);
  const shy = fearsLight(sim, k);
  // Where the others of its group stand or are going to stand.
  const taken = sim.state.kept.filter((o) => o !== k && k.group > 0 && o.group === k.group && o.mode === 'watch').map((o) => o.route.at(-1) ?? o);
  let best: Point | null = null;
  let bestScore = -Infinity;
  for (let i = 0; i < TRIES + (view === null ? 0 : AI.sideTries); i++) {
    // Nearby first, then all the way round, unless the player is getting away.
    const ang = now + sim.rng.range(-1, 1) * (i < 20 || behind ? 1 : Math.PI);
    const r = sim.rng.range(AI.watchMin, view === null ? AI.watchMax : AI.watchFar);
    const spot = i < TRIES
      ? { x: Math.cos(ang) * r, y: Math.sin(ang) * r }
      // Then where there is the most room between the controls.
      : between(sim, view!, i);
    // The middle of the tile, because that is where a route ends.
    const at = { x: Math.floor(p.x + spot.x) + 0.5, y: Math.floor(p.y + spot.y) + 0.5 };
    const walk = Math.hypot(at.x - k.x, at.y - k.y);
    if (walk < AI.shiftBy || !isLookout(p, at, view) || !sim.paths.open(a, Math.floor(at.x), Math.floor(at.y)) || wet(sim, a, at.x, at.y) || !lineClear(sim, a, at, p, 'sight')) continue;
    if (shy && fireAt(sim, at, PACK.edge[0])) continue;
    if (taken.some((o) => Math.hypot(o.x - at.x, o.y - at.y) < PACK.watchApart)) continue;
    if (picky && isCovered(a, p, at, view, sim.layout)) continue;
    const score = cover(sim, a, at) - walk * AI.walkCost + (view === null ? 0 : roomy(a, p, at, view, sim.layout, behind));
    if (score > bestScore) {
      bestScore = score;
      best = at;
    }
  }
  // Not past the player on the way there.
  const dry = dryCost(sim, a, k);
  const cost = (tx: number, ty: number) => dry(tx, ty) + (Math.hypot(tx + 0.5 - p.x, ty + 0.5 - p.y) < AI.retreatAt + 0.5 ? 12 : 0);
  const out = wayOut(sim, a, k);
  const route = (best && sim.paths.find(a, out.at(-1)!, best, { limit: 500, cost })) ?? [];
  // If there is no other way it stays, or it would turn back half way, again and again, until it had enough of it.
  const past = route.some((at) => Math.hypot(at.x - p.x, at.y - p.y) < AI.retreatAt);
  setOut(sim, k, past ? [] : route, out);
  return k.route.length > 0;
}

/** What a place in a wide picture is worth: far out, but not under the controls. After a player who walks off, any place will do that is soon reached. */
const roomy = (a: Area, p: Point, at: Point, view: number, layout: Layout, behind: boolean) =>
  (behind ? 0 : (Math.hypot(at.x - p.x, at.y - p.y) - AI.watchMin) * AI.farWorth) - (isCovered(a, p, at, view, layout) ? AI.coveredCost : 0);

/** The four sides that the picture can be taken from. It is always from a corner of the map, and the player may turn it at any moment. */
const SIDES = [[1, 1], [1, -1], [-1, 1], [-1, -1]] as const;

/**
 * How good a place is for being half seen. A tree a step away gives it an edge to stand at; a tree or cliff close by on one of the four
 * sides hides it altogether when the picture is taken from there.
 */
function cover(sim: Sim, a: Area, at: Point): number {
  const tx = Math.floor(at.x);
  const ty = Math.floor(at.y);
  const h = heightAt(a, tx, ty);
  let edge = 0;
  const hidden = SIDES.map(([sx, sy]) => [1, 2, 3].some((n) => heightAt(a, tx + sx * n, ty + sy * n) - h > n + 2));
  for (let y = ty - 3; y <= ty + 3; y++) {
    for (let x = tx - 3; x <= tx + 3; x++) {
      const n = sim.nodeOn(a, y * a.w + x);
      if (!n || !COVER.has(n.kind)) continue;
      const dx = n.x - at.x;
      const dy = n.y - at.y;
      if (Math.hypot(dx, dy) < AI.coverNear) edge = AI.coverWorth;
      SIDES.forEach(([sx, sy], i) => {
        const toward = (dx * sx + dy * sy) * Math.SQRT1_2;
        // Trees narrow toward the top, and the picture looks over the far ones.
        hidden[i] ||= toward > 0 && Math.abs(dx * sy - dy * sx) * Math.SQRT1_2 < 1.1 - toward * 0.27;
      });
    }
  }
  return edge - hidden.filter(Boolean).length * AI.hiddenCost;
}

/** How far away it raises its arm: the lunge covers the rest. */
export const strikeRange = (k: Kept) => KEPT[k.type].reach + KEPT[k.type].leap * 0.5;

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

/** On its way somewhere, rather than waiting or holding its ground. */
const underWay = (k: Kept) => k.vx * k.vx + k.vy * k.vy > 0.25;
const FIRM: ReadonlySet<Kept['mode']> = new Set(['strike', 'sweep', 'recover', 'stagger', 'rooted', 'wake', 'swing', 'slam', 'burst', 'brace', 'rush']);
const URGENT: ReadonlySet<Kept['mode']> = new Set(['charge', 'flee', 'fetch', 'drag', 'hunt']);
/** Who makes way for whom: the lower for the higher. */
const claim = (k: Kept) => (FIRM.has(k.mode) ? 3 : !underWay(k) ? 0 : URGENT.has(k.mode) ? 2 : 1);

/** In a doorway or on a chair one stays where they are, whoever pushes. */
export const isPlanted = (k: Kept): boolean => k.mode === 'bars' || k.mode === 'sits';

/**
 * Keeps bodies from standing inside each other or the player. Of two Kept, one that only stands there makes way for one that is on its way
 * somewhere, and one that only circles for one in a hurry, or they would shut a narrow gap for as long as they like. Of two
 * equals that are both on their way, always the same one goes first. Pushing alike, or taking turns, they would hold each other up head on.
 */
export function separate(sim: Sim): void {
  const p = sim.state.player;
  const list = sim.state.kept.filter((k) => k.area === p.area && k.mode !== 'down');
  const a = sim.area;
  for (let i = 0; i < list.length; i++) {
    const k = list[i]!;
    const r = KEPT[k.type].radius;
    const min = r + PLAYER.radius;
    const px = k.x - p.x;
    const py = k.y - p.y;
    const pd = Math.hypot(px, py);
    const fast = isPlanted(k);
    if (pd < min && fast) {
      // Whoever is shut in between those who sit and the rock gets out behind their backs.
      const push = (min - pd) * (k.mode === 'sits' ? SUPPER.gives : 1);
      moveBody(sim, a, p, (-px / (pd || 1)) * push, (-py / (pd || 1)) * push, PLAYER.radius);
    }
    else if (pd < min && !p.dodge && !(k.type === 'warden' && k.mode === 'rush')) {
      const push = (min - pd) * 0.6;
      // Nobody shoves the Warden about: whoever walks into him is held up. Unless there is a wall behind them, or they could not get out.
      if (k.type === 'warden' && moveBody(sim, a, p, (-px / (pd || 1)) * push, (-py / (pd || 1)) * push, PLAYER.radius) > push * 0.3) continue;
      moveBody(sim, a, k, (px / (pd || 1)) * push, (py / (pd || 1)) * push, r);
    }
    for (const o of list.slice(i + 1)) {
      const apart = r + KEPT[o.type].radius;
      let dx = k.x - o.x;
      let dy = k.y - o.y;
      const d = Math.hypot(dx, dy);
      if (d >= apart) continue;
      if (d < 0.01) [dx, dy] = [Math.cos(k.id), Math.sin(k.id)];
      const ang = Math.atan2(dy, dx);
      const push = (apart - d) * 0.8;
      // How much of it falls to the first of the two.
      const more = claim(k) - claim(o) || (underWay(k) && underWay(o) ? o.id - k.id : 0);
      const mine = more === 0 ? 0.5 : more > 0 ? 0.1 : 0.9;
      if (!fast) shove(sim, a, k, ang, push * (isPlanted(o) ? 1 : mine), r);
      if (!isPlanted(o)) shove(sim, a, o, ang + Math.PI, push * (fast ? 1 : 1 - mine), KEPT[o.type].radius);
    }
  }
}

/** Pushes one aside, a little toward its own right, so that two who meet head on slip past each other. */
function shove(sim: Sim, a: Area, k: Kept, ang: number, by: number, r: number): void {
  const way = ang + PACK.slip;
  if (moveBody(sim, a, k, Math.cos(way) * by, Math.sin(way) * by, r) < by * 0.3) moveBody(sim, a, k, Math.cos(ang) * by, Math.sin(ang) * by, r);
}
