import { KEPT } from '../../data/enemies.ts';
import type { CaveId } from '../../data/places.ts';
import { KEEPER, NOTED, RHYTHMS, SPOON, STATION, SUPPER } from '../../data/puzzles.ts';
import { DT, KEPT_AI as AI, PLACE, PLAYER, TICK_RATE } from '../../data/tuning.ts';
import { moveBody, turnToward } from '../move.ts';
import type { Point } from '../path.ts';
import type { Sim } from '../sim.ts';
import type { Kept } from '../types.ts';
import type { Area } from '../world/area.ts';
import { getArea } from '../world/world.ts';
import { isPeaceful } from './foes.ts';
import { spawnKept, vacate } from './keptArrive.ts';
import { enter } from './keptBrain.ts';
import { canWalk, go, isPlanted, still } from './keptMove.ts';
import { sees } from './light.ts';
import { begin, finish, canDo, gateOpen, isDone, isPressed, progress } from './puzzles.ts';
import { dayNumber } from './time.ts';

/**
 * Somebody who stands in a doorway and lets nobody through, and the supper for which he leaves it (docs/PUZZLES.md section 4). He is one of the Kept and is moved and drawn like all of them, but does
 * nobody any harm and takes none. Where he belongs goes by the state of the puzzle alone, so he is put there whenever the player comes, whatever has happened meanwhile.
 */

const HOME: CaveId = 'rootcellar';

export const isKeeper = (k: Pick<Kept, 'type'>): boolean => k.type === 'steward';
export const keeperOf = (sim: Sim): Kept | undefined => sim.state.kept.find((k) => isKeeper(k) && k.area === sim.state.player.area);

export interface Seat extends Point {
  /** To which side the table is. */
  facing: number;
}
const seats = new WeakMap<Area, { head: Seat; free: Seat; sides: Seat[] }>();
/** The places at the long table: the head of it, the one that is left for the player, and the others in the order in which they fill up: first with a gap between any two, from the head on, or a few of them would sit there as one heap. */
export function seatsOf(a: Area): { head: Seat; free: Seat; sides: Seat[] } {
  let known = seats.get(a);
  if (known) return known;
  const { table } = a.cave!;
  const end = table.at(-1)!;
  const chair = a.stations.find((s) => s.id === 'rootSeat')!;
  const at = (x: number, side: 1 | -1): Seat => ({ x, y: end.y + side * SUPPER.aside, facing: (-side * Math.PI) / 2 });
  const far = [...table].reverse();
  const order = [...far.filter((_, i) => i % 2 === 0), ...far.filter((_, i) => i % 2 === 1).reverse()];
  const sides = order.flatMap(({ x }) => [at(x, -1), at(x, 1)]).filter((s) => Math.hypot(s.x - chair.x, s.y - chair.y) > 0.5);
  seats.set(a, (known = { head: { x: end.x + SUPPER.head, y: end.y, facing: Math.PI }, free: at(chair.x, 1), sides }));
  return known;
}

/** Long and short, as he has it in this game. Seeds that are close together are as different as any. */
export const rhythmOf = (sim: Sim): readonly boolean[] => RHYTHMS[(Math.imul(sim.state.seed ^ 0x73706f6f, 0x9e3779b1) >>> 16) % RHYTHMS.length]!;

/** Whether they sit at the table, or are on their way there. */
export const supperOn = (sim: Sim): boolean => sim.state.supper !== null && sim.state.tick < sim.state.supper.until && sim.state.player.area === HOME;
/** Whether the bell has been rung today. They come once a day. */
export const hasRung = (sim: Sim): boolean => sim.state.supper?.day === dayNumber(sim);
/** It is over for today. */
export function endSupper(sim: Sim): void {
  const { supper, tick } = sim.state;
  if (supper) supper.until = Math.min(supper.until, tick);
}

/** The bell calls them, as it used to. Whatever they were at a moment ago is over. */
export function callSupper(sim: Sim): void {
  const { tick } = sim.state;
  sim.state.supper = { day: dayNumber(sim), from: tick, until: tick + Math.round(SUPPER.lasts * TICK_RATE) };
  const bell = sim.area.stations.find((s) => s.id === 'rootTable')!;
  sim.emit({ type: 'bell', x: bell.x, y: bell.y, rhythm: [...rhythmOf(sim)], right: true });
}

/** What somebody rings who stands at the bell. */
export function ring(sim: Sim, rhythm: readonly unknown[]): void {
  const p = sim.state.player;
  const at = sim.area.stations.find((s) => s.id === 'rootTable');
  const right = rhythmOf(sim);
  if (!at || !canDo(sim, 'rootBell') || rhythm.length !== right.length || Math.hypot(at.x - p.x, at.y - p.y) > STATION.reach + PLACE.enterReach) return;
  if (!right.every((long, i) => rhythm[i] === long)) return sim.emit({ type: 'bell', x: at.x, y: at.y, rhythm: rhythm.map((o) => o === true), right: false });
  const shut = !gateOpen(sim, HOME);
  finish(sim, 'rootBell');
  begin(sim, HOME).by = p.name;
  callSupper(sim);
  const { keeper } = sim.area.cave!;
  if (!shut || !keeper) return;
  // Nobody stands in that way any more, for anybody.
  sim.paths.changed(HOME);
  sim.emit({ type: 'gate', puzzle: HOME, x: keeper.x, y: keeper.y });
}

/** Seconds into the time that he taps, from one beat to the next, or null while he does not: with somebody about who is after the player, at the table, or once they have all been called. */
export function beatOf(sim: Sim, k: Kept): number | null {
  if (!isKeeper(k) || isDone(sim, 'rootBell') || isPressed(sim) || !(k.mode === 'sits' || (k.mode === 'bars' && k.t >= k.until))) return null;
  return (sim.state.tick % (SPOON.every * TICK_RATE)) / TICK_RATE;
}
/** When the spoon comes down for one of the strokes. */
export const strokeAt = (i: number): number => SPOON.swing.long + i * SPOON.apart;

function taps(sim: Sim, k: Kept): void {
  const beat = beatOf(sim, k);
  if (beat === null) return;
  const i = rhythmOf(sim).findIndex((_, n) => Math.abs(beat - strokeAt(n)) < DT / 2);
  if (i < 0) return;
  sim.emit({ type: 'tap', id: k.id, x: k.x, y: k.y, long: rhythmOf(sim)[i]! });
  const p = sim.state.player;
  if (Math.hypot(k.x - p.x, k.y - p.y) < SPOON.noted && sees(sim, k)) begin(sim, HOME).noted |= 1 << i;
}
/** What somebody has seen of it so far: long, short, or null for a stroke that they have missed. */
export const strokesSeen = (sim: Sim): (boolean | null)[] => rhythmOf(sim).map((long, i) => ((progress(sim, HOME)?.noted ?? 0) & (1 << i) ? long : null));

/** Puts somebody right where they belong. */
const seatAt = (k: Kept, { x, y, facing }: Seat): void => void Object.assign(k, { x, y, prevX: x, prevY: y, facing, vx: 0, vy: 0, route: [] });

/** Sees to it that he is there, and where. */
function keeper(sim: Sim): void {
  const { cave } = sim.area;
  if (!cave?.keeper) return;
  const open = gateOpen(sim, HOME);
  const { head } = seatsOf(sim.area);
  const door: Seat = { ...cave.keeper, facing: Math.PI / 2 };
  let k = keeperOf(sim);
  if (!k) {
    k = spawnKept(sim, 'steward', door.x, door.y);
    k.post = { x: door.x, y: door.y };
    enter(k, open ? 'sits' : 'bars');
    seatAt(k, open ? head : door);
  }
  if (!open) {
    if (k.mode !== 'bars') enter(k, 'bars');
    seatAt(k, door);
  } else if (k.mode === 'bars' && !supperOn(sim)) {
    enter(k, 'sits');
    seatAt(k, head);
  }
  taps(sim, k);
  const p = sim.state.player;
  if (!open && Math.hypot(k.x - p.x, k.y - p.y) < KEEPER.met && sees(sim, k)) begin(sim, HOME).noted |= NOTED.keeper;
}

/** His hand, for somebody who wants to get past or has struck at him. It puts them back a step, and that is all. */
function hand(sim: Sim, k: Kept): void {
  const p = sim.state.player;
  const [dx, dy] = [p.x - k.x, p.y - k.y];
  const d = Math.hypot(dx, dy) || 1;
  if (k.t >= k.until) {
    if (d >= KEEPER.hand) return;
    enter(k, 'bars', KEEPER.takes);
    sim.emit({ type: 'handed', id: k.id, x: k.x, y: k.y, dx: dx / d, dy: dy / d });
  }
  if (d > KEEPER.hand + KEEPER.back) return;
  // Whoever goes on walking against it gets no farther.
  const against = Math.max(0, -(p.vx * dx + p.vy * dy) / d);
  const step = (KEEPER.back / KEEPER.takes + against) * DT;
  moveBody(sim, sim.area, p, (dx / d) * step, (dy / d) * step, PLAYER.radius);
}

/** A blow goes through him like through a coat. Whoever is near enough for one has his hand on them next. Returns whether it was for him, or for one who had come to eat: then that is over. */
export function strikeGuest(sim: Sim, k: Kept): boolean {
  if (isKeeper(k)) {
    sim.emit({ type: 'through', id: k.id, x: k.x, y: k.y });
    return true;
  }
  if (!isPeaceful(k)) return false;
  endSupper(sim);
  // He stays where he is. All others are who they were.
  for (const o of sim.state.kept) if (o.area === k.area && !isKeeper(o) && isPeaceful(o)) wakes(o);
  return false;
}
function wakes(k: Kept): void {
  enter(k, KEPT[k.type].blind ? 'listen' : 'guard');
  delete k.seat;
  Object.assign(k, { bold: 0, heard: null, quiet: 99, route: [], plan: 0 });
}

/** A place at the table for one who comes, and another if somebody stands there now. */
function placeFor(sim: Sim, k: Kept): Seat | null {
  const { sides } = seatsOf(sim.area);
  const p = sim.state.player;
  const taken = (i: number) => sim.state.kept.some((o) => o !== k && o.seat === i && o.area === k.area) || Math.hypot(sides[i]!.x - p.x, sides[i]!.y - p.y) < SUPPER.crowds;
  if (k.seat === undefined || (k.mode === 'comes' && taken(k.seat))) {
    const i = sides.findIndex((_, n) => !taken(n));
    if (i < 0) delete k.seat;
    else k.seat = i;
  }
  return k.seat === undefined ? null : sides[k.seat]!;
}

/** Whether nothing is between them and a place, nor anybody who sits or stands there and does not give way. */
function isFree(sim: Sim, k: Kept, to: Point): boolean {
  const [dx, dy] = [to.x - k.x, to.y - k.y];
  return canWalk(sim, sim.area, k, to) && !sim.state.kept.some((o) => {
    if (o === k || o.area !== k.area || !isPlanted(o)) return false;
    const along = Math.max(0, Math.min(1, ((o.x - k.x) * dx + (o.y - k.y) * dy) / (dx * dx + dy * dy || 1)));
    return Math.hypot(k.x + dx * along - o.x, k.y + dy * along - o.y) < KEPT[k.type].radius + KEPT[o.type].radius;
  });
}
/** Walks there and round all who sit. In a fight the others are in nobody's way for long (`chase`), here they stay where they are. */
function walkTo(sim: Sim, k: Kept, to: Point, speed: number): void {
  const a = sim.area;
  if (isFree(sim, k, to)) k.route = [{ x: to.x, y: to.y }];
  else if (k.plan <= 0) {
    k.plan = AI.replan;
    const sat = new Set(sim.state.kept.filter((o) => o !== k && o.area === k.area && isPlanted(o)).map((o) => Math.floor(o.y) * a.w + Math.floor(o.x)));
    k.route = sim.paths.find(a, k, to, { limit: a.w * a.h, cost: (tx, ty) => (sat.has(ty * a.w + tx) ? SUPPER.round : 0) }) ?? [];
  }
  while (k.route.length > 1 && (isFree(sim, k, k.route[1]!) || Math.hypot(k.route[0]!.x - k.x, k.route[0]!.y - k.y) < 0.12)) k.route.shift();
  const next = k.route[0];
  if (!next) return still(k);
  const ang = Math.atan2(next.y - k.y, next.x - k.x);
  k.facing = turnToward(k.facing, ang, 10 * DT);
  go(sim, k, ang, Math.min(speed, 0.5 + Math.hypot(next.x - k.x, next.y - k.y) * 8));
}

/** To where somebody goes first who wants to sit there: behind the place, and not along the row of those who sit already. */
function before(sim: Sim, k: Kept, to: Seat): Seat {
  const behind = { ...to, x: to.x - Math.cos(to.facing) * SUPPER.behind, y: to.y - Math.sin(to.facing) * SUPPER.behind };
  const across = Math.abs((k.x - to.x) * Math.sin(to.facing) - (k.y - to.y) * Math.cos(to.facing));
  return across < 0.3 || !sim.paths.open(sim.area, Math.floor(behind.x), Math.floor(behind.y)) ? to : behind;
}

/** One of those at the table, or on the way there or back. In place of everything else that they would do. */
export function stepGuest(sim: Sim, k: Kept): void {
  const his = isKeeper(k);
  switch (k.mode) {
    case 'bars':
      if (!gateOpen(sim, HOME)) return hand(sim, k);
      if (supperOn(sim) && sim.state.tick - sim.state.supper!.from > SUPPER.last * TICK_RATE) enter(k, 'comes');
      return still(k);
    case 'comes': {
      if (!his && !supperOn(sim)) return enter(k, 'goes');
      const to = his ? seatsOf(sim.area).head : placeFor(sim, k);
      if (k.t < k.until || !to) return still(k);
      if (Math.hypot(to.x - k.x, to.y - k.y) > 0.3) return walkTo(sim, k, before(sim, k, to), his ? SUPPER.slow : SUPPER.walks);
      enter(k, 'sits');
      seatAt(k, to);
      sim.emit({ type: 'seat', id: k.id, x: k.x, y: k.y, up: false });
      return;
    }
    case 'sits':
      still(k);
      if (his || supperOn(sim)) return;
      // Not all at the same moment.
      if (sim.state.tick - sim.state.supper!.until < ((k.id % 5) * SUPPER.rises / 2) * TICK_RATE) return;
      enter(k, 'goes', SUPPER.sits);
      delete k.seat;
      sim.emit({ type: 'seat', id: k.id, x: k.x, y: k.y, up: true });
      return;
    default: {
      if (k.t < k.until) return still(k);
      // Whoever had been called in from elsewhere leaves again.
      const to = k.post ?? sim.area.spawn;
      if (Math.hypot(to.x - k.x, to.y - k.y) > 1) return walkTo(sim, k, to, SUPPER.walks);
      if (k.post) return wakes(k);
      sim.state.kept.splice(sim.state.kept.indexOf(k), 1);
      vacate(sim, k);
    }
  }
}

/** Before the Kept do anything in this tick. */
export function stepSupper(sim: Sim): void {
  const { player: p, kept } = sim.state;
  if (p.area !== HOME) return;
  keeper(sim);
  if (supperOn(sim)) {
    for (const k of kept) {
      if (k.area !== HOME || k.mode === 'down' || isPeaceful(k)) continue;
      const [least, most] = SUPPER.listens;
      // By who they are, and not by luck: nobody has to remember it.
      enter(k, 'comes', least + ((most - least) * (k.id % 7)) / 6);
      Object.assign(k, { group: 0, bold: 0, grudge: 0, chased: 0, prey: 0, ward: 0, heard: null, route: [], plan: 0, vx: 0, vy: 0 });
    }
  }
  const { act } = p;
  if (act?.kind !== 'station' || act.station !== 'rootSeat') return;
  const { free } = seatsOf(sim.area);
  // Onto the chair, and to the table.
  moveBody(sim, sim.area, p, (free.x - p.x) * Math.min(1, 6 * DT), (free.y - p.y) * Math.min(1, 6 * DT), PLAYER.radius);
  p.facing = turnToward(p.facing, free.facing, 8 * DT);
  const since = act.t - act.dur;
  const k = keeperOf(sim);
  if (act.done && k?.mode === 'sits' && since >= SUPPER.salt && since - DT < SUPPER.salt) sim.emit({ type: 'salt', x: k.x, y: k.y, to: { x: p.x, y: p.y } });
}

/** Whether the player sits at the table. They stay there until they walk on, or the others get up. */
export const isSeated = (sim: Sim): boolean => {
  const { act } = sim.state.player;
  return act?.kind === 'station' && act.station === 'rootSeat' && act.done && supperOn(sim);
};

/** The cave is left behind, or somebody has died there. Nobody waits at a table for them. */
export function leaveTable(sim: Sim, area: string): void {
  if (area !== HOME) return;
  endSupper(sim);
  for (const k of sim.state.kept) {
    if (k.area !== HOME) continue;
    delete k.seat;
    if (!isKeeper(k)) continue;
    const open = gateOpen(sim, HOME);
    enter(k, open ? 'sits' : 'bars');
    const a = getArea(HOME);
    seatAt(k, open ? seatsOf(a).head : { ...a.cave!.keeper!, facing: Math.PI / 2 });
  }
}

/** What there is to do at the table, for `stationJob`. */
export const seatFree = (sim: Sim): boolean => supperOn(sim) && !isSeated(sim) && keeperOf(sim)?.mode === 'sits';
