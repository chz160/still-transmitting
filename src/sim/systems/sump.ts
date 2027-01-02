import { CAVE_GROUND } from '../../data/caves.ts';
import { GATES, LEVER_IDS, LEVERS, NOTED, SHIFT, STATION, SUMP, type LeverId, type StationId } from '../../data/puzzles.ts';
import { DT, PLACE, TICK_RATE } from '../../data/tuning.ts';
import type { Point } from '../path.ts';
import type { Sim } from '../sim.ts';
import type { Area } from '../world/area.ts';
import { getArea } from '../world/world.ts';
import type { Lamp } from './light.ts';
import { begin, canDo, finish, gateOpen, isDone, progress, thinOut } from './puzzles.ts';
import { dayNumber, dayOf } from './time.ts';
import { laidFree, pumpsOn, settle, stepWater } from './water.ts';

/**
 * The machine in the Sump (docs/PUZZLES.md section 5): a board that carries less than what hangs on it, a lever on it that goes up again by itself, and whoever is on shift. What the water does is in `water.ts`.
 */

const HOME = 'sump';

export const isUp = ({ state: { sump } }: Sim, id: LeverId): boolean => sump.up.includes(id);
/** What the board has to carry now. */
export const loadOf = ({ state: { sump } }: Sim): number => sump.up.reduce((sum, id) => sum + LEVERS[id].takes, 0);

/** Whether the player has a hand on a station of this cave. A page is open at it then, so nobody walks away in between. */
function holds(sim: Sim, id: StationId): Point | null {
  const p = sim.state.player;
  const at = sim.area.stations.find((s) => s.id === id);
  return at && Math.hypot(at.x - p.x, at.y - p.y) <= STATION.reach + PLACE.enterReach ? at : null;
}

/** Puts a lever up or down. What follows for the water begins here. */
function set(sim: Sim, id: LeverId, up: boolean): void {
  const { sump } = sim.state;
  settle(sim);
  sump.up = LEVER_IDS.filter((o) => (o === id ? up : sump.up.includes(o)));
}

/** Somebody taps a lever of the board that they stand at, or the wire around one. */
export function pull(sim: Sim, lever: LeverId | 'wire'): void {
  if (!holds(sim, 'sumpBoard')) return;
  const said = (did: 'up' | 'down' | 'drops' | 'wired' | 'keeps' | 'unwound') => sim.emit({ type: 'board', lever, did });
  const { sump, tick } = sim.state;
  if (lever === 'wire') {
    if (!canDo(sim, 'sumpWire')) return;
    finish(sim, 'sumpWire');
    return said('unwound');
  }
  if (!LEVER_IDS.includes(lever)) return;
  if (!isUp(sim, lever)) {
    // The board carries no more than it carries. Only the one that is too much drops back: whoever tries has lost nothing of what they had set.
    if (loadOf(sim) + LEVERS[lever].takes > SUMP.carries) return said('drops');
    set(sim, lever, true);
    if (lever === 'mast') mastUp(sim);
    else if (lever.startsWith('pump') && canDo(sim, 'sumpPump')) finish(sim, 'sumpPump');
    return said('up');
  }
  if (lever !== 'mast') {
    set(sim, lever, false);
    return said('down');
  }
  if (!isDone(sim, 'sumpWire')) {
    begin(sim, HOME).noted |= NOTED.wire;
    return said('wired');
  }
  // There is nothing left that its power could be wanted for.
  if (isDone(sim, 'sumpDry')) return said('keeps');
  set(sim, lever, false);
  sump.mast = tick + Math.round(SUMP.back * TICK_RATE);
  if (canDo(sim, 'sumpMast')) finish(sim, 'sumpMast');
  // A note that is thin for longer already, from elsewhere, stays that.
  if (!(sim.state.thin && sim.state.thin.until > sump.mast)) thinOut(sim, SUMP.back);
  said('down');
}

/** The mast has its power again, and the note is as it was, unless somebody has taken something from it elsewhere. */
function mastUp(sim: Sim): void {
  const { sump, thin } = sim.state;
  if (thin && !thin.gone && thin.until === sump.mast) sim.state.thin = null;
  sump.mast = null;
}

/** Renn has seen to it that the lever goes up by itself. Then the board may carry too much, and the pumps drop out. It happens at its own tick, however far the clock has leapt since. */
function springs(sim: Sim): void {
  const { sump } = sim.state;
  const at = sump.mast!;
  laidFree(sim, at);
  settle(sim, at);
  const drops = loadOf(sim) + LEVERS.mast.takes > SUMP.carries && pumpsOn(sim) > 0;
  sump.up = LEVER_IDS.filter((id) => id === 'mast' || (sump.up.includes(id) && !(drops && id.startsWith('pump'))));
  mastUp(sim);
  const board = getArea(HOME).stations.find((s) => s.id === 'sumpBoard')!;
  if (sim.state.player.area === HOME) sim.emit({ type: 'springs', x: board.x, y: board.y, drops });
}

/** Seconds until the lever goes up by itself, or null while it is up. */
export const mastBack = ({ state: { sump, tick } }: Sim): number | null => (sump.mast === null ? null : Math.max(0, (sump.mast - tick) / TICK_RATE));

/** So many ticks have been heard by this many seconds after the first: once a second in the beginning, and faster and faster. */
const ticked = (t: number): number => Math.floor(t + ((SUMP.fastest - 1) * t * t) / (2 * SUMP.ticks) + 1e-6);

export function stepSump(sim: Sim): void {
  const { sump, player: p, tick } = sim.state;
  if (sump.mast !== null && tick >= sump.mast) springs(sim);
  stepWater(sim);
  if (p.area !== HOME) return;
  const left = mastBack(sim);
  if (left !== null && left < SUMP.ticks && ticked(SUMP.ticks - left) !== ticked(SUMP.ticks - left - DT)) {
    const board = sim.area.stations.find((s) => s.id === 'sumpBoard')!;
    if (Math.hypot(board.x - p.x, board.y - p.y) < SUMP.heard) sim.emit({ type: 'ticks', x: board.x, y: board.y });
  }
  const since = progress(sim, HOME)?.steps.sumpShift;
  if (since !== undefined && tick - since === Math.round(SUMP.shift.looks * TICK_RATE)) sim.emit({ type: 'looksAt' });
}

/** Somebody tells the screen in the pit who is on shift, and takes over from her. */
export function relieve(sim: Sim, who: unknown): void {
  if (!holds(sim, 'sumpScreen') || !canDo(sim, 'sumpShift')) return;
  if (who !== SHIFT.on) return sim.emit({ type: 'wrong' });
  const before = gateOpen(sim, HOME);
  finish(sim, 'sumpShift');
  begin(sim, HOME).by = sim.state.player.name;
  const at = sim.area.stations.find((s) => s.id === GATES[HOME]!.safe)!;
  sim.emit({ type: 'gate', puzzle: HOME, x: at.x, y: at.y, ...(before ? { before } : {}) });
}

/** The lights that hang on the board besides the lamps: the heater beside the planks, which warms like a small fire. */
const heaters = new WeakMap<Area, Lamp>();
export function heaterOf(sim: Sim): Lamp | null {
  const a = sim.area;
  const at = a.cave?.decor.find((d) => d.kind === 'heater');
  if (!at || !isUp(sim, 'heater')) return null;
  let lamp = heaters.get(a);
  if (!lamp) heaters.set(a, (lamp = { kind: 'heater', area: a.id, x: at.x, y: at.y }));
  return lamp;
}

/**
 * Whoever has stood on shift down there since the water came. She is none of those who are after anybody, blocks nobody and cannot be struck. Where she is follows from when she was relieved, so nothing has to be kept: she
 * stands at the screen, then she turns to whoever has relieved her, walks up the steps past them, and out.
 */
export interface Shift extends Point {
  /** Where she looks. Null is at the player. */
  facing: number | null;
  /** Metres a second. */
  speed: number;
}
let ways: { at: Point; from: number }[] | null = null;
function wayOut(): { at: Point; from: number }[] {
  if (ways) return ways;
  const by = CAVE_GROUND.margin + 0.5;
  let from = 0;
  ways = SHIFT.way.map(([x, y], i, all) => {
    if (i) from += Math.hypot(x - all[i - 1]![0], y - all[i - 1]![1]);
    return { at: { x: x + by, y: y + by }, from };
  });
  return ways;
}
export function shiftAt(sim: Sim, into: Shift): Shift | null {
  if (sim.state.player.area !== HOME) return null;
  const since = progress(sim, HOME)?.steps.sumpShift;
  const way = wayOut();
  const gone = since === undefined ? 0 : (sim.state.tick - since) / TICK_RATE;
  const far = (gone - SUMP.shift.goes) * SUMP.shift.walks;
  if (far <= 0) {
    Object.assign(into, way[0]!.at);
    into.facing = gone < SUMP.shift.turns ? SHIFT.faces : null;
    into.speed = 0;
    return into;
  }
  const i = way.findIndex((o) => o.from > far);
  if (i < 0) return null;
  const [a, b] = [way[i - 1]!, way[i]!];
  const part = (far - a.from) / (b.from - a.from);
  into.x = a.at.x + (b.at.x - a.at.x) * part;
  into.y = a.at.y + (b.at.y - a.at.y) * part;
  into.facing = Math.atan2(b.at.y - a.at.y, b.at.x - a.at.x);
  into.speed = SUMP.shift.walks;
  return into;
}
/** Whether she sits at the tents in the sun: from the day after she was relieved, by day. */
export const isOffDuty = (sim: Sim): boolean => {
  const since = progress(sim, HOME)?.steps.sumpShift;
  return since !== undefined && dayNumber(sim) > dayOf(since);
};

/** Whether anybody in this world has met the reason to touch the shaft at the gauge house: the page at the desk has been read, the bed of the basin has been dry, or somebody has had the wheel. */
export function knowsSluice(sim: Sim): boolean {
  const at = progress(sim, HOME);
  return at !== undefined && ((at.noted & NOTED.desk) !== 0 || isDone(sim, 'sumpHalf') || isDone(sim, 'sumpWheel'));
}
