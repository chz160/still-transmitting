import { VALE_KNOWS, type TalkId } from '../../data/vale.ts';
import { KEPT } from '../../data/enemies.ts';
import { DT, KEPT_AI as AI, PLAYER, TICK_RATE } from '../../data/tuning.ts';
import { BLOWS, RELAY, VALE, WARDEN, type Blow } from '../../data/warden.ts';
import { angleDiff, moveBody, turnToward } from '../move.ts';
import type { Point } from '../path.ts';
import type { Sim } from '../sim.ts';
import type { Kept, WardenMode } from '../types.ts';
import type { Area, Cave } from '../world/area.ts';
import { spawnKept } from './keptArrive.ts';
import { enter, isWounded, type Mode, type Senses } from './keptBrain.ts';
import { canWalk, fits, follow, go, setOut, still } from './keptMove.ts';
import { relayRuns, sees } from './light.ts';
import { hearFrom } from './noise.ts';
import { hurtPlayer } from './player.ts';

/**
 * The last room of the Choir: Vale, the Warden and his four relays (GAME_DESIGN section 11). What the world keeps of it is `state.finale`. The Warden himself is one of `state.kept`, and
 * whatever takes him from there (a defeat, another cave, a map that has changed) only sends him back to the root: `stepFinale` puts him there again, in the phase that was reached.
 */

type Room = Cave & { later: { vale: Point; warden: Point } };

/** The cave that the player is in, if it is the one with that room. */
const roomOf = ({ cave }: Area): Room | null => (cave?.later.warden && cave.later.vale ? (cave as Room) : null);

const bitsAt = (a: Area, cave: Cave, at: Point): number => cave.rooms[Math.floor(at.y) * a.w + Math.floor(at.x)] ?? 0;

/** Whether the player is in the room itself. Its doorway belongs to the room before it as well: whoever stands there is not in yet. */
export function inChamber(sim: Sim, at: Point = sim.state.player): boolean {
  const room = roomOf(sim.area);
  return room !== null && bitsAt(sim.area, room, at) === bitsAt(sim.area, room, room.later.warden);
}

export const wardenOf = (sim: Sim): Kept | undefined => sim.state.kept.find((k) => k.type === 'warden' && k.area === sim.state.player.area);

/** Whether somebody has woken him and he has not gone back. */
export const isUp = (k: Kept | undefined): k is Kept => k !== undefined && k.mode !== 'rooted' && k.mode !== 'down';

const HP = KEPT.warden.hp;
const { radius: BODY, speed: SPEED, damage: DAMAGE } = KEPT.warden;
/** In thirty steps a second, so that a sum of seconds never decides. */
const ticks = (seconds: number) => Math.round(seconds * TICK_RATE);

/** Puts him where the game says that he is, lets the relays fail in their turn, and lets the player see Vale. Before anybody of the Kept moves. */
export function stepFinale(sim: Sim): void {
  const room = roomOf(sim.area);
  // Without visits nobody comes by themselves (tests), so nobody is there either.
  if (!room || !sim.state.visits) return;
  const { finale, tick } = sim.state;
  const k = wardenOf(sim) ?? atTheRoot(sim, room);
  finale.relays.forEach((until, i) => {
    if (until === tick) sim.emit({ type: 'relay', index: i, x: room.relays[i]!.x, y: room.relays[i]!.y, on: false });
  });
  const { vale } = room.later;
  const p = sim.state.player;
  if (finale.met.includes('vale') || isUp(k) || !inChamber(sim) || Math.hypot(vale.x - p.x, vale.y - p.y) > VALE.meets || !sees(sim, vale)) return;
  finale.met.push('vale');
  sim.emit({ type: 'met', who: 'vale', ...vale });
}

/** He stands there as he was when the phase began that has been reached, or sits there beaten. */
function atTheRoot(sim: Sim, room: Room): Kept {
  const { finale } = sim.state;
  const k = spawnKept(sim, 'warden', room.later.warden.x, room.later.warden.y);
  Object.assign(k, { facing: Math.PI / 2, mode: 'rooted', until: 0, hp: healthAt(finale.stage) });
  if (finale.stage === 4) Object.assign(k, { mode: 'down', dead: true, hp: 0 });
  finale.relays = [];
  return k;
}

const healthAt = (stage: number): number => HP * WARDEN.from[Math.max(0, stage - 1)]!;

/** In the dark he goes by what he has heard, and otherwise by what he sees. */
const inTheDark = (sim: Sim): boolean => sim.state.finale.stage === 3;
const target = (sim: Sim, k: Kept): Point => (inTheDark(sim) ? k.heard ?? k : sim.state.player);
const hasHeard = (k: Kept): boolean => k.quiet < WARDEN.dark.minds;

/** Which of his blows is on its way, and how long it takes until it lands. A run lands wherever somebody is in its way. */
const MARKS: Partial<Record<Kept['mode'], Blow>> = { swing: 'swing', slam: 'slam', burst: 'burst', brace: 'rush', rush: 'rush' };
export const blowOf = (k: Kept): Blow | null => (k.type === 'warden' ? MARKS[k.mode] ?? null : null);
/** 0 when he begins, 1 when it lands. */
export const blowDue = (k: Kept, blow: Blow): number => (k.mode === 'rush' ? 1 : Math.min(1, k.t / BLOWS[blow].windup));

/** How far a run would go from where he is now: to the first thing that is in his way. */
export function laneOf(sim: Sim, k: Kept): number {
  const most = BLOWS.rush.most - (k.mode === 'rush' ? k.t * BLOWS.rush.speed : 0);
  const at = { ...k };
  let far = 0;
  // Along the very steps that the run itself will take, less the sliding at the end of it.
  for (const step = 0.25; far < most; far += step) if (moveBody(sim, sim.area, at, Math.cos(k.facing) * step, Math.sin(k.facing) * step, BODY) < step * 0.8) break;
  return Math.max(0, Math.min(far, most));
}

/**
 * How deep a place is inside of what a blow of his is about to hit, in metres, or 0 if it is out of it. This is the one answer for what is hit, what the mark on the ground shows, when the
 * dodge button lights up, and where a dodge without a direction leads. A place is a player who stands there, with their feet.
 */
export function depthIn(sim: Sim, k: Kept, at: Point): number {
  const blow = blowOf(k);
  if (!blow) return 0;
  const { reach, arc } = BLOWS[blow];
  const feet = PLAYER.radius;
  if (blow === 'rush') {
    const [c, s] = [Math.cos(k.facing), Math.sin(k.facing)];
    const along = (at.x - k.x) * c + (at.y - k.y) * s;
    if (along < 0 || along > laneOf(sim, k) + BODY + feet) return 0;
    return Math.max(0, reach + feet - Math.abs((at.y - k.y) * c - (at.x - k.x) * s));
  }
  const from = blow === 'burst' ? k.heard ?? k : k;
  const d = Math.hypot(at.x - from.x, at.y - from.y);
  if (Math.abs(angleDiff(Math.atan2(at.y - from.y, at.x - from.x), k.facing)) > arc / 2 && d > BODY) return 0;
  return Math.max(0, reach + feet - d);
}

/** Speed for `go` and `chase`, which let the wounded limp. He does not. */
const pace = (k: Kept, part: number): number => (SPEED * part) / (isWounded(k) ? AI.limp : 1);

/** So many metres round are better than a tile that he does not fit into the middle of. */
const TIGHT = 50;

/** Walks to a place, round the few things that stand in the room. They are small and far apart, so he need not know a way: he keeps to one side until he is past. */
function walk(sim: Sim, k: Kept, to: Point, part: number): void {
  if (!inChamber(sim, k) && inChamber(sim, to)) {
    // From out there it is round a corner, so he does need to know the way, and he is too wide to keep close to a wall.
    const from = { x: k.x, y: k.y };
    if (k.plan <= 0 || !k.route.length) {
      k.plan = AI.replan;
      const cost = (x: number, y: number) => (fits(sim, sim.area, { x: x + 0.5, y: y + 0.5 }, BODY) ? 0 : TIGHT);
      setOut(sim, k, sim.paths.find(sim.area, k, to, { cost }) ?? [], [k]);
    }
    if (!follow(sim, k, pace(k, part))) still(k);
    return step(sim, k, Math.hypot(k.x - from.x, k.y - from.y));
  }
  if (k.route.length) k.route = [];
  const want = Math.atan2(to.y - k.y, to.x - k.x);
  const ahead = Math.min(1.4, Math.hypot(to.x - k.x, to.y - k.y));
  let ang: number | null = null;
  for (const side of [k.spin, -k.spin as 1 | -1]) {
    for (let off = 0; off < 2.4 && ang === null; off += 0.3) {
      const way = want + off * side;
      if (canWalk(sim, sim.area, k, { x: k.x + Math.cos(way) * ahead, y: k.y + Math.sin(way) * ahead })) ang = way;
    }
    if (ang === null) continue;
    k.spin = side;
    break;
  }
  if (ang === null) return still(k);
  step(sim, k, go(sim, k, ang, pace(k, part)));
}

/** His feet are heard, and seen as rings on the ground. */
function step(sim: Sim, k: Kept, moved: number): void {
  k.bold += moved;
  if (k.bold < WARDEN.stride) return;
  k.bold = 0;
  sim.emit({ type: 'wardenStep', id: k.id, x: k.x, y: k.y });
}

/** Going about, until the next blow. After one that has landed it comes sooner. */
function goOn(sim: Sim, k: Kept, landed = false): void {
  const [least, most] = WARDEN.waits[Math.max(0, sim.state.finale.stage - 1)] ?? WARDEN.waits[0];
  enter(k, 'stalk', landed ? WARDEN.again : sim.rng.range(least, most));
}

/** Raises an arm, or whatever it is. */
function begin(sim: Sim, k: Kept, blow: Blow): void {
  const { windup } = BLOWS[blow];
  const at = target(sim, k);
  if (blow === 'burst') k.heard = { x: at.x, y: at.y };
  enter(k, blow === 'rush' ? 'brace' : blow);
  k.feint = false;
  sim.state.blowAt = sim.state.tick + ticks(windup);
  sim.emit({ type: 'wardenWindup', id: k.id, x: k.x, y: k.y, blow, seconds: windup });
}

/** A blow has come down. One that missed leaves him open. */
function land(sim: Sim, k: Kept, blow: Blow, hit: boolean): void {
  sim.emit({ type: 'wardenStrike', id: k.id, x: k.x, y: k.y, blow, hit, ...(blow === 'burst' && { at: { ...k.heard! } }) });
  k.vx = k.vy = 0;
  if (hit) goOn(sim, k, true);
  else enter(k, 'recover', BLOWS[blow].recover);
}

function hits(sim: Sim, k: Kept, blow: Blow): boolean {
  const p = sim.state.player;
  if (!depthIn(sim, k, p)) return false;
  const from = blow === 'burst' ? k.heard! : k;
  const d = Math.hypot(p.x - from.x, p.y - from.y);
  return hurtPlayer(sim, DAMAGE * BLOWS[blow].damage, d ? (p.x - from.x) / d : 1, d ? (p.y - from.y) / d : 0);
}

/** What he does next to somebody at a place, or null as long as he has to come nearer first. */
function choose(sim: Sim, d: number, late: boolean): Blow | null {
  const { swing, slam } = BLOWS;
  const loose = sim.state.finale.stage > 1;
  if (loose && (d > WARDEN.far[1] || (d > WARDEN.far[0] && sim.rng.chance(WARDEN.runs)))) return 'rush';
  const inReach = (blow: 'swing' | 'slam') => d < BLOWS[blow].reach + PLAYER.radius - WARDEN.inside[blow];
  if (inReach('swing') && (!inReach('slam') || sim.rng.chance(WARDEN.prefers))) return 'swing';
  if (inReach('slam')) return 'slam';
  if (!loose) {
    const { warden } = roomOf(sim.area)!.later;
    const p = sim.state.player;
    const beyond = Math.hypot(p.x - warden.x, p.y - warden.y) - WARDEN.tether;
    return late || beyond > Math.min(swing.reach, slam.reach) ? 'burst' : null;
  }
  return late ? 'rush' : null;
}

/** The relay that he has run into, or -1. */
const relayAt = (sim: Sim, k: Kept): number => sim.area.cave!.relays.findIndex((r) => Math.hypot(r.x - k.x, r.y - k.y) < BODY + RELAY.within);

const wind = (blow: 'swing' | 'slam' | 'burst'): Mode => (sim, k) => {
  const { windup, aims } = BLOWS[blow];
  still(k);
  const at = target(sim, k);
  if (k.t < aims) {
    k.facing = turnToward(k.facing, Math.atan2(at.y - k.y, at.x - k.x), WARDEN.turns * DT);
    if (blow === 'burst') k.heard = { x: at.x, y: at.y };
  }
  if (k.t >= windup) land(sim, k, blow, hits(sim, k, blow));
};

const MODES: Record<WardenMode, Mode> = {
  /** Hangs on the root and does nothing. */
  rooted(sim, k, s) {
    still(k);
    if (inChamber(sim) && s.d < WARDEN.wakes) wake(sim, k);
  },

  /** Gets up, tears himself loose, or listens while the lights go out. Nothing happens to anybody until that is over. */
  wake(sim, k, s) {
    still(k);
    if (!inTheDark(sim)) k.facing = turnToward(k.facing, s.toPlayer, 2 * DT);
    if (k.t >= k.until) goOn(sim, k);
  },

  /** Goes after somebody, or in the dark after what he has heard, until it is time for a blow. */
  stalk(sim, k) {
    const { stage } = sim.state.finale;
    const { warden } = roomOf(sim.area)!.later;
    // A run or somebody at the door has led him out. What is in the room is behind a wall now, so he comes in before anything else.
    if (inChamber(sim) && !inChamber(sim, k)) return walk(sim, k, warden, WARDEN.pace.after);
    if (inTheDark(sim) && !hasHeard(k)) return grope(sim, k);
    const at = target(sim, k);
    const d = Math.hypot(at.x - k.x, at.y - k.y);
    k.facing = turnToward(k.facing, Math.atan2(at.y - k.y, at.x - k.x), WARDEN.turns * DT);
    if (k.t >= k.until) {
      const blow = choose(sim, d, k.t > k.until + WARDEN.tires);
      if (blow) return begin(sim, k, blow);
    }
    if (d <= WARDEN.near) return still(k);
    if (stage > 1) return walk(sim, k, at, WARDEN.pace.after);
    // As far as the root lets him.
    const off = Math.hypot(at.x - warden.x, at.y - warden.y);
    const to = off <= WARDEN.tether ? at : { x: warden.x + ((at.x - warden.x) / off) * WARDEN.tether, y: warden.y + ((at.y - warden.y) / off) * WARDEN.tether };
    if (Math.hypot(to.x - k.x, to.y - k.y) < 0.3) still(k);
    else walk(sim, k, to, WARDEN.pace.tied);
  },

  /** To the root, as harmless and as safe as if he hung there already, and he gets up again for the same things. So nobody finds him on his feet in a phase that has not begun anew. */
  back(sim, k, s) {
    const { warden } = roomOf(sim.area)!.later;
    if (inChamber(sim) && inChamber(sim, k) && s.d < WARDEN.wakes) return wake(sim, k);
    const d = Math.hypot(warden.x - k.x, warden.y - k.y);
    k.facing = turnToward(k.facing, d < 0.4 ? Math.PI / 2 : Math.atan2(warden.y - k.y, warden.x - k.x), WARDEN.turns * DT);
    // With nobody in the room to see it he takes the last step at once, or gets past whatever was in his way.
    if (d > 0.4 && (k.t < WARDEN.home || inChamber(sim))) return walk(sim, k, warden, WARDEN.pace.back);
    Object.assign(k, { ...warden, vx: 0, vy: 0, facing: Math.PI / 2 });
    enter(k, 'rooted');
  },

  swing: wind('swing'),
  slam: wind('slam'),
  burst: wind('burst'),

  /** Head down, and looks along the way that he is going to take. */
  brace(sim, k) {
    still(k);
    const at = target(sim, k);
    if (k.t < BLOWS.rush.aims) k.facing = turnToward(k.facing, Math.atan2(at.y - k.y, at.x - k.x), WARDEN.turns * DT);
    if (k.t < BLOWS.rush.windup) return;
    enter(k, 'rush');
  },

  /** In a straight line, until something stops him. */
  rush(sim, k) {
    const { speed, most } = BLOWS.rush;
    if (!k.feint && depthIn(sim, k, sim.state.player) && inTheWay(sim, k)) {
      // Whoever rolls through under his arms has done it.
      k.feint = true;
      if (hits(sim, k, 'rush')) return land(sim, k, 'rush', true);
    }
    [k.vx, k.vy] = [Math.cos(k.facing) * speed, Math.sin(k.facing) * speed];
    const moved = moveBody(sim, sim.area, k, k.vx * DT, k.vy * DT, BODY);
    step(sim, k, moved);
    if (moved >= speed * DT * 0.8 && k.t * speed < most) return;
    const relay = moved < speed * DT * 0.8 ? relayAt(sim, k) : -1;
    if (relay < 0) return land(sim, k, 'rush', false);
    k.vx = k.vy = 0;
    enter(k, 'stagger', RELAY.crash);
    const { finale, tick } = sim.state;
    const { x, y } = sim.area.cave!.relays[relay]!;
    sim.emit({ type: 'wardenCrash', id: k.id, x: k.x, y: k.y, relay });
    // In the dark that was all that the relay had left.
    if (finale.relays.length && relayRuns(sim, relay)) {
      finale.relays[relay] = tick;
      sim.emit({ type: 'relay', index: relay, x, y, on: false });
    }
  },
};

/** Only what he runs into, not all that is still ahead of him. */
const inTheWay = (sim: Sim, k: Kept): boolean => Math.hypot(sim.state.player.x - k.x, sim.state.player.y - k.y) < BLOWS.rush.reach + PLAYER.radius + 0.2;

/** Nobody is to be heard. He goes here and there in the dark, where somebody might be, and does not strike. */
function grope(sim: Sim, k: Kept): void {
  const room = roomOf(sim.area)!;
  const p = sim.state.player;
  if (!k.heard || k.plan <= 0 || Math.hypot(k.heard.x - k.x, k.heard.y - k.y) < 1 || k.stuck > AI.stuckFor) {
    const [ang, r] = [sim.rng.range(-Math.PI, Math.PI), sim.rng.range(WARDEN.dark.near[0], WARDEN.dark.near[1])];
    k.heard = { x: p.x + Math.cos(ang) * r, y: p.y + Math.sin(ang) * r };
    // Through the door he does not go on a guess.
    if (!inChamber(sim, k.heard) && bitsAt(sim.area, room, k.heard)) k.heard = { ...room.later.warden };
    k.plan = WARDEN.dark.minds;
    k.stuck = 0;
  }
  k.facing = turnToward(k.facing, Math.atan2(k.heard.y - k.y, k.heard.x - k.x), 2.5 * DT);
  walk(sim, k, k.heard, WARDEN.pace.gropes);
}

/** Somebody has come too near, or struck him. */
function wake(sim: Sim, k: Kept): void {
  const { finale } = sim.state;
  const first = !finale.met.includes('warden');
  if (first) finale.met.push('warden');
  const { rises } = WARDEN;
  finale.stage ||= 1;
  rise(sim, k, first ? rises.first : finale.stage === 3 ? rises.dark : rises.again);
  if (first) sim.emit({ type: 'met', who: 'warden', x: k.x, y: k.y });
}

/** Into the phase that has been reached. */
function rise(sim: Sim, k: Kept, seconds: number): void {
  const { finale, tick, player: p } = sim.state;
  enter(k, 'wake', seconds);
  Object.assign(k, { chased: 0, heard: { x: p.x, y: p.y }, quiet: 0, bold: 0 });
  if (finale.stage < 3) return void sim.emit({ type: 'wardenTurn', id: k.id, x: k.x, y: k.y, to: finale.stage as 1 | 2 });
  // Whoever stands still from now on is lost to him.
  k.quiet = WARDEN.dark.minds;
  finale.relays = sim.area.cave!.relays.map((_, i) => tick + ticks(RELAY.fails * (i + 1)));
  sim.emit({ type: 'wardenTurn', id: k.id, x: k.x, y: k.y, to: 3 });
}

/** Nobody is there any more. He has the health again with which this phase began, and the lights are on until it does. */
function goBack(sim: Sim, k: Kept): void {
  const { finale } = sim.state;
  finale.relays = [];
  enter(k, 'back');
  Object.assign(k, { hp: healthAt(finale.stage), chased: 0, quiet: 0 });
  sim.emit({ type: 'wardenBack', id: k.id, x: k.x, y: k.y });
}

/** One tick of him, in the place of what the others do. */
export function stepWarden(sim: Sim, k: Kept, s: Senses): void {
  // Without his room there is nothing that he could do. Only the root ties him to what he is.
  if (k.mode === 'down' || !roomOf(sim.area)) return still(k);
  if (!(k.mode in MODES) && k.mode !== 'stagger' && k.mode !== 'recover') enter(k, 'rooted');
  if (isUp(k) && k.mode !== 'back') {
    k.chased = inChamber(sim) ? 0 : k.chased + DT;
    if (k.chased > WARDEN.lets) goBack(sim, k);
    else if (inTheDark(sim)) listen(sim, k, s);
  }
  if (k.mode !== 'stagger' && k.mode !== 'recover') return MODES[k.mode as WardenMode](sim, k, s);
  still(k);
  if (k.t >= k.until) goOn(sim, k);
}

/** What he hears turns him, but no blow that is on its way: that goes to where he heard them when he began, or a step could lead it. */
function listen(sim: Sim, k: Kept, s: Senses): void {
  k.quiet += DT;
  const n = s.d < WARDEN.dark.feels ? sim.state.player : hearFrom(sim, k);
  if (!n || k.mode === 'burst' || k.mode === 'rush') return;
  k.heard = { x: n.x, y: n.y };
  k.quiet = 0;
}

/** Whether a blow at him counts, or only scratches the root on him. */
export const isOpenWarden = (sim: Sim, k: Kept): boolean => k.mode === 'recover' || k.mode === 'stagger' || (inTheDark(sim) && k.mode === 'stalk' && k.quiet >= WARDEN.dark.calm);

/** Somebody has struck him. Nothing breaks off what he is doing. */
export function hurtWarden(sim: Sim, k: Kept, damage: number, dx: number, dy: number): void {
  const { finale, player: p } = sim.state;
  if (k.mode === 'down') return;
  const inside = inChamber(sim);
  const open = isOpenWarden(sim, k) && inside;
  const waits = k.mode === 'rooted' || (k.mode === 'back' && inChamber(sim, k));
  const dealt = waits || k.mode === 'back' || k.mode === 'wake' || !inside ? 0 : open ? WARDEN.open.least + damage * WARDEN.open.part : damage * WARDEN.hide;
  const end = HP * WARDEN.from[finale.stage as 1 | 2 | 3]!;
  if (waits && inside) wake(sim, k);
  // No phase is ever passed over, however hard the last blow was.
  if (dealt) k.hp = Math.max(end, k.hp - dealt);
  const over = dealt > 0 && k.hp <= end;
  const beaten = over && finale.stage === 3;
  sim.emit({ type: 'keptHit', id: k.id, x: k.x, y: k.y, dx, dy, damage: dealt, dead: beaten, ...(!open && { bark: true }) });
  if (dealt) Object.assign(k, { heard: { x: p.x, y: p.y }, quiet: 0 });
  if (!over) return;
  finale.stage++;
  if (!beaten) return rise(sim, k, finale.stage === 2 ? WARDEN.rises.loose : WARDEN.rises.dark);
  finale.relays = [];
  enter(k, 'down');
  Object.assign(k, { dead: true, vx: 0, vy: 0 });
  sim.emit({ type: 'wardenTurn', id: k.id, x: k.x, y: k.y, to: 4 });
}

/** Whether the button could start a relay: only one that has failed, and not while they are still failing one by one. */
export function canStart(sim: Sim, index: number): boolean {
  const k = wardenOf(sim);
  return sim.state.finale.relays.length > 0 && !relayRuns(sim, index) && isUp(k) && k.mode !== 'wake';
}

/** Starts a relay that has failed. That is loud. */
export function startRelay(sim: Sim, index: number): void {
  const at = sim.area.cave?.relays[index];
  const { relays } = sim.state.finale;
  if (!at || !canStart(sim, index)) return;
  relays[index] = sim.state.tick + ticks(RELAY.runs);
  sim.emit({ type: 'relay', index, x: at.x, y: at.y, on: true });
}

/** What Vale says to somebody who talks to her now. What was said last is not said again at once if there is something else. */
export function talkNow(sim: Sim): TalkId {
  const { finale: { stage, talks }, known } = sim.state;
  const knows = known.clues.length >= VALE_KNOWS;
  if (stage === 4) return knows ? 'afterKnown' : 'after';
  const first = knows ? 'known' : 'stranger';
  return stage > 0 && talks.length > 0 && talks.at(-1) !== 'again' && (talks.includes('known') || !knows) ? 'again' : first;
}

/** Where she is, if she would talk to somebody now. */
export function valeAt(sim: Sim): Point | null {
  const room = roomOf(sim.area);
  return room && !isUp(wardenOf(sim)) ? room.later.vale : null;
}

export function talkToVale(sim: Sim): void {
  const at = valeAt(sim);
  if (!at) return;
  const { finale } = sim.state;
  const talk = talkNow(sim);
  // The last one stands at the end.
  finale.talks = [...finale.talks.filter((o) => o !== talk), talk];
  if (!finale.met.includes('vale')) finale.met.push('vale');
  sim.emit({ type: 'talk', talk, x: at.x, y: at.y });
}
