import { NODES } from '../../data/nodes.ts';
import type { CaveId, PlaceId } from '../../data/places.ts';
import { GATES, HINT_AFTER, NOTED, PART_IDS, PARTS, POWER, PUZZLE_LINES, ROUND, SAFE, STATION, STATIONS, STEP_IDS, STEPS, SUMP, THIN, type PartId, type PuzzleLine, type StationId, type StationLabel, type StepId } from '../../data/puzzles.ts';
import { TIME } from '../../data/light.ts';
import { DT, PLACE, TICK_RATE } from '../../data/tuning.ts';
import { Rng } from '../rng.ts';
import type { Sim } from '../sim.ts';
import type { Drop, Kept, PuzzleState } from '../types.ts';
import type { Area } from '../world/area.ts';
import { getArea } from '../world/world.ts';
import { FIGHTS } from './foes.ts';
import type { Lamp } from './light.ts';
import { heaterOf, isUp, knowsSluice, stepSump } from './sump.ts';
import { callSupper, hasRung, seatFree, supperOn } from './supper.ts';
import { darkAt, dayNumber, dayTime } from './time.ts';
import { bedDry, inShutPit, levelAt, settle } from './water.ts';

/**
 * The puzzles of the caves (docs/PUZZLES.md): steps, stations, parts, and the note that gets thin. What there is to do is data (`data/puzzles.ts`). Here is what it means that a step is done,
 * and what each of them sets off.
 */

/** How far somebody has got in a cave, or undefined if nobody has begun there. */
export const progress = (sim: Sim, id: CaveId): PuzzleState | undefined => sim.state.puzzles[id];

export const freshPuzzle = (): PuzzleState => ({ steps: {}, seen: [], idle: 0, day: 0, noted: 0, open: false, by: null });
export const begin = (sim: Sim, id: CaveId): PuzzleState => (sim.state.puzzles[id] ??= freshPuzzle());

/** What a graph of steps goes by. The test of all orders has made-up ones as well. */
export interface Progress<S extends string = StepId> {
  steps: Partial<Record<S, number>>;
  parts: Partial<Record<PartId, 'held' | 'fitted'>>;
}
export type Steps<S extends string = StepId> = Readonly<Record<S, { needs: readonly S[]; gives?: PartId; leans?: true; fits?: PartId }>>;

/** Whether a step does not have to be done any more. One that gives a part is done for as long as somebody has it: whoever dies with it leaves it to be taken again, unless it leans where it is wanted from then on. */
export const isDoneIn = <S extends string>(table: Steps<S>, at: Progress<S>, step: S): boolean => {
  const { gives, leans } = table[step];
  return gives && !leans ? at.parts[gives] !== undefined : at.steps[step] !== undefined;
};
/** Whether a part is where somebody can fit it: on their ring, or leaning right there since somebody has died with it. */
const isThere = <S extends string>(table: Steps<S>, { steps, parts }: Progress<S>, part: PartId): boolean => {
  if (parts[part]) return parts[part] === 'held';
  for (const s in table) if (table[s].leans && table[s].gives === part && steps[s] !== undefined) return true;
  return false;
};
/** Whether a step can be done now. */
export const canDoIn = <S extends string>(table: Steps<S>, at: Progress<S>, step: S): boolean => {
  const { needs, fits } = table[step];
  return !isDoneIn(table, at, step) && needs.every((s) => isDoneIn(table, at, s)) && (!fits || isThere(table, at, fits));
};
/** Notes a step down, with the part that goes with it. */
export function doIn<S extends string>(table: Steps<S>, at: Progress<S>, step: S, tick: number): void {
  const { gives, fits } = table[step];
  at.steps[step] = tick;
  if (gives) at.parts[gives] = 'held';
  if (fits) at.parts[fits] = 'fitted';
}
/** What is on the ring of somebody who dies goes back to where it belongs. Returns what that was. */
export function loseIn(at: Pick<Progress, 'parts'>): PartId[] {
  const lost = PART_IDS.filter((id) => at.parts[id] === 'held');
  for (const id of lost) delete at.parts[id];
  return lost;
}

const of = (sim: Sim, step: StepId): Progress => ({ steps: progress(sim, STEPS[step].puzzle)?.steps ?? {}, parts: sim.state.parts });
export const isDone = (sim: Sim, step: StepId): boolean => isDoneIn(STEPS, of(sim, step), step);
export const canDo = (sim: Sim, step: StepId): boolean => canDoIn(STEPS, of(sim, step), step);
export const loseParts = (sim: Sim): PartId[] => loseIn(sim.state);

/** Everything that still has to be done before a step is, itself included. For a part that it fits and nobody has, that is also what it takes to get it. */
export function leftFor(sim: Sim, step: StepId): StepId[] {
  if (isDone(sim, step)) return [];
  const { needs, fits } = STEPS[step];
  const from = STEP_IDS.filter((s) => fits !== undefined && STEPS[s].gives === fits);
  return [...new Set([...[...needs, ...from].flatMap((s) => leftFor(sim, s)), step])];
}

export function finish(sim: Sim, step: StepId): void {
  const { puzzle, gives, fits } = STEPS[step];
  const p = begin(sim, puzzle);
  doIn(STEPS, { steps: p.steps, parts: sim.state.parts }, step, sim.state.tick);
  p.idle = 0;
  sim.emit({ type: 'solved', puzzle, step });
  for (const [part, to] of [[gives, 'held'], [fits, 'fitted']] as const) if (part) sim.emit({ type: 'part', part, to });
}

/** Whether what a puzzle guards can be had. Once the story is over nothing is kept from anybody. */
export function gateOpen(sim: Sim, id: CaveId): boolean {
  const gate = GATES[id];
  return !gate || isDone(sim, gate.step) || progress(sim, id)?.open === true || sim.state.finale.end !== null;
}
/** Whether somebody stands on a tile who lets nobody through, or it is under water that nobody can stand in. The first is no matter of where his body is, so nobody slips past him. */
export const isBarred = (sim: Sim, a: Area, tile: number): boolean => a.cave !== undefined && ((a.cave.keeper?.tile === tile && !gateOpen(sim, a.cave.id)) || inShutPit(sim, a, tile));
/** Whether a loose thing is where its cave has it in a safe, open or not. */
export function inSafe(d: Pick<Drop, 'item' | 'area' | 'x' | 'y'>): boolean {
  const { cave } = getArea(d.area);
  if (!cave || !GATES[cave.id]?.safe || GATES[cave.id]!.gear !== d.item) return false;
  const at = cave.gear.find((g) => g.item === d.item)!;
  return Math.hypot(at.x - d.x, at.y - d.y) < 0.1;
}
/** Whether the door of a safe has been unlocked and is still on its way. It goes by the ticks since then, so a game that is loaded in the middle only waits for what is left of it. */
export function safeMoves(sim: Sim, id: CaveId): boolean {
  const at = progress(sim, id);
  const { safe, step, opens = 0 } = GATES[id] ?? {};
  const since = safe && at?.steps[step!];
  // Whoever found it open has no door to wait for.
  if (since === undefined || at!.open || sim.state.finale.end) return false;
  const gone = sim.state.tick - since;
  return gone >= 0 && gone < Math.round(opens * TICK_RATE);
}
/** Whether the line that tells what was in a safe is still there to be read by whoever has just taken it. */
const reads = (sim: Sim): boolean => sim.state.tick - sim.tookOut < (SAFE.reads / 1000) * TICK_RATE;
/** What can be taken out of the safe of a cave: nothing while it is shut or on its way, or once somebody has it. The button is for the safe, and not for what stands in it. */
export const inOpenSafe = (sim: Sim, id: CaveId): Drop | undefined => (gateOpen(sim, id) && !safeMoves(sim, id) ? sim.state.drops.find((d) => d.area === id && inSafe(d)) : undefined);

/** Whether a cave has its power back, and since which tick. */
export const poweredAt = (sim: Sim, id: CaveId): number | undefined => {
  const step = POWER[id];
  return step && progress(sim, id)?.steps[step];
};

const bitOf = (a: Area, at: { x: number; y: number }): number => a.cave!.rooms[Math.floor(at.y) * a.w + Math.floor(at.x)]!;

const burning = new Map<string, readonly boolean[]>();
/** Which lamps of a cave are whole, by their place in `Cave.round`. It goes by the seed alone. */
export function wholeLamps(seed: number, id: CaveId): readonly boolean[] {
  const key = `${id} ${seed}`;
  const known = burning.get(key);
  if (known) return known;
  const a = getArea(id);
  const { round } = a.cave!;
  // Only the door of that one asks about them.
  if (id !== 'tidewell') return round.map(() => true);
  const dice = Rng.seeded(seed ^ 0x6c616d70);
  const out = round.map(() => true);
  const counts = ROUND.rooms.map(() => dice.int(1, ROUND.each));
  // Somebody has to be broken somewhere, or nobody would know what is meant.
  if (counts.every((n) => n === ROUND.each)) counts[0] = ROUND.each - 1;
  ROUND.rooms.forEach((digit, i) => {
    const here = round.flatMap((l, k) => (bitOf(a, l) === 1 << digit ? [k] : []));
    for (let n = counts[i]!; n < here.length; ) out[here.splice(dice.int(0, here.length - 1), 1)[0]!] = false;
  });
  // A test or a long evening goes through many seeds, a player through one.
  if (burning.size > 50) burning.clear();
  burning.set(key, out);
  return out;
}
/** The right answer: how many burn in each of the rooms that are asked about. */
export function rightCount(seed: number, id: CaveId): number[] {
  const a = getArea(id);
  const whole = wholeLamps(seed, id);
  return ROUND.rooms.map((digit) => a.cave!.round.filter((l, k) => whole[k] && bitOf(a, l) === 1 << digit).length);
}

/** The tick at which the lamp comes on whose turn this is, or would if it were whole. */
const dueAt = (since: number, turn: number): number => since + Math.round((ROUND.first + ROUND.every * turn) * TICK_RATE);

/** How many lamps of the round have had their turn. */
export function turnsGone(sim: Sim, id: CaveId): number {
  // There they hang on a lever, all together, and nobody sees them come on one by one a second time.
  if (id === 'sump') return isUp(sim, 'lamps') ? getArea(id).cave!.round.length : 0;
  const since = poweredAt(sim, id);
  if (since === undefined) return 0;
  const { length } = getArea(id).cave!.round;
  // In the very tick in which each of them says so: whoever hears one asks at once whether it can be seen.
  let n = Math.max(0, Math.min(length, Math.floor(((sim.state.tick - since) / TICK_RATE - ROUND.first) / ROUND.every)));
  while (n < length && dueAt(since, n) <= sim.state.tick) n++;
  return n;
}

/** All lights of a cave that burn now: those that always do, and those of the expedition as far as they have come on. Asked for every tile that is looked at, so the list is made once for each number of them. */
export function withRound(sim: Sim, id: CaveId, always: readonly Lamp[]): readonly Lamp[] {
  const n = turnsGone(sim, id);
  return n || heaterOf(sim) ? roundOf(sim, id, n, always).lamps : always;
}
function roundOf(sim: Sim, id: CaveId, n: number, always: readonly Lamp[] = getArea(id).cave!.lamps): NonNullable<Sim['round']> {
  const known = sim.round;
  const heater = heaterOf(sim);
  if (known?.id === id && known.n === n && known.hot === (heater !== null)) return known;
  const whole = wholeLamps(sim.state.seed, id);
  const burn = getArea(id).cave!.round.filter((l, k) => l.turn < n && whole[k]);
  return (sim.round = { id, n, hot: heater !== null, lamps: [...always, ...burn.map(({ x, y }): Lamp => ({ kind: 'watch', area: id, x, y })), ...(heater ? [heater] : [])], rooms: burn.reduce((bits, l) => bits | bitOf(getArea(id), l), 0) });
}
/** The rooms of a cave in which a lamp of the expedition burns by now, as bits. What their light falls on can be seen from elsewhere, also by somebody who has never been in them. */
export function litRooms(sim: Sim, id: CaveId): number {
  const n = turnsGone(sim, id);
  return n ? roundOf(sim, id, n).rooms : 0;
}

/** Whether one of the Kept is after the player, and so near that nobody would turn their back on them. */
export const isPressed = (sim: Sim): boolean => {
  const p = sim.state.player;
  return sim.state.kept.some((k) => k.area === p.area && FIGHTS.has(k.mode) && Math.hypot(k.x - p.x, k.y - p.y) < STATION.foes);
};

/** The door that a button on the wall belongs to, as long as it is shut. */
function doorOf(sim: Sim, at: { x: number; y: number }): number | undefined {
  const a = sim.area;
  return a.cave?.doors.find((t) => Math.hypot((t % a.w) + 0.5 - at.x, Math.floor(t / a.w) + 0.5 - at.y) < 2 && sim.nodeOn(a, t));
}

/** What a press does at a station. */
export interface Job {
  /** It can be done, but nobody is waiting for it. */
  idle: boolean;
  label: StationLabel;
  seconds: number;
}
/** Whether somebody has stood in the room with what a cave keeps locked up, from where they see the lock. */
function sawLock(sim: Sim, id: CaveId): boolean {
  const a = getArea(id);
  const gear = a.cave!.gear.find((g) => g.item === GATES[id]!.gear);
  return gear !== undefined && ((sim.state.caves[id]?.rooms ?? 0) & bitOf(a, gear)) !== 0;
}
/**
 * Whether anybody in this world has met the reason to touch the panels: they have flipped the breaker in vain, or have seen the lock without power. Not whoever plays now but the puzzle remembers it, so the next one
 * knows it too. In older games some of the panels were cleaned before, and nobody is sent back from there.
 * The lock hangs in that room, so whoever is in there is past it already: the journal says from then on that it is dead, and where the cable goes.
 */
export function knowsWhy(sim: Sim): boolean {
  const at = progress(sim, 'tidewell');
  return at !== undefined && (at.seen.includes('tideBox') || at.seen.includes('tideScreen') || Object.keys(at.steps).length > 0 || sawLock(sim, 'tidewell'));
}

/** What there is to do at a station now, or null. */
export function stationJob(sim: Sim, id: StationId): Job | null {
  const { puzzle, step, label, seconds } = STATIONS[id];
  const at = progress(sim, puzzle);
  const powered = poweredAt(sim, puzzle) !== undefined;
  const seen = at?.seen.includes(id) === true;
  const job = (idle = false): Job => ({ idle, label, seconds });
  /** Only looks at it, or reads what is there. */
  const look = (idle: boolean): Job => ({ idle, label: 'Look', seconds: 0 });
  switch (id) {
    // It can be read again at any time. While it is dead there is no more to it than the first look tells, and it must not come before what is in a safe that stood open from before.
    // Nor while the door of the safe moves, or a thumb that taps on has the letters in front of it. Nor over the line about what was in there.
    case 'sumpGlow': return levelAt(sim) > SUMP.head ? look(seen) : null;
    // Nobody waits at it any more once the basin is dry, but the lamps and the heater still hang on it.
    case 'sumpBoard': return look(isDone(sim, 'sumpDry'));
    case 'sumpDesk': return look(seen && (!isDone(sim, 'sumpPump') || (at!.noted & NOTED.desk) !== 0));
    case 'sumpWheel': return canDo(sim, 'sumpWheel') && bedDry(sim) ? job() : null;
    case 'sumpSluice':
      if (canDo(sim, 'sumpFit')) return { idle: false, label: 'Fit', seconds: STATION.fits };
      return canDo(sim, 'sumpShut') ? job() : look(isDone(sim, 'sumpShut') || !knowsSluice(sim) || seen);
    // Nobody reaches over the edge of the pit for these, and nothing is offered while she goes and the lid is on its way.
    case 'sumpScreen': return !isDone(sim, 'sumpDry') || safeMoves(sim, puzzle) || reads(sim) ? null : look(isDone(sim, 'sumpShift'));
    case 'sumpCase':
      if (!isDone(sim, 'sumpDry') || safeMoves(sim, puzzle)) return null;
      return inOpenSafe(sim, puzzle) ? { idle: false, label: 'Take', seconds: 0 } : look(gateOpen(sim, puzzle) || seen);
    case 'tideScreen': return safeMoves(sim, puzzle) || reads(sim) ? null : job(powered ? isDone(sim, 'tideCount') : seen || at?.open === true);
    case 'tideSafe':
      if (safeMoves(sim, puzzle)) return null;
      if (inOpenSafe(sim, puzzle)) return { idle: false, label: 'Take', seconds: 0 };
      // Nobody waits for it once the screen asks, which has the same word on its button, nor once there is nothing more to be had from it.
      return job(gateOpen(sim, puzzle) || seen || powered);
    case 'tideBox': return powered ? null : job(seen && !canDo(sim, 'tideLever'));
    case 'cellButton': return powered && doorOf(sim, sim.area.stations.find((s) => s.id === id)!) !== undefined ? job() : null;
    case 'rootBox':
      if (powered) return null;
      if (canDo(sim, 'rootFit')) return { idle: false, label: 'Fit', seconds };
      // The lever, as long as there is a breaker behind it. The old one burns out whatever somebody has in their pocket.
      return isDone(sim, 'rootFit') || !isDone(sim, 'rootBurnt') ? job() : look(((at?.noted ?? 0) & NOTED.lid) !== 0);
    case 'rootTable':
      if (supperOn(sim)) return null;
      if (!powered) return look(seen);
      return isDone(sim, 'rootBell') ? (hasRung(sim) ? look(true) : job(true)) : job();
    // Nobody needs it any more once the box has its breaker.
    case 'rootHook': return canDo(sim, 'rootHandle') && !isDone(sim, 'rootFit') ? job() : null;
    case 'towerWinch': return isDone(sim, 'rootWind') ? null : canDo(sim, 'rootWind') ? job() : look(seen);
    case 'rootDesk': return look(seen);
    case 'rootSeat': return seatFree(sim) ? job() : null;
    case 'tidePanel1':
    case 'tidePanel2':
    case 'tidePanel3':
      if (!canDo(sim, step!)) return null;
      return knowsWhy(sim) ? job() : look(true);
    default: return step && canDo(sim, step) ? job() : null;
  }
}
/** The stations in the player's area that the button can be for. None, while somebody is after them. */
export const openStations = (sim: Sim): (Job & { id: StationId; index: number; x: number; y: number })[] =>
  sim.area.stations.length && !isPressed(sim)
    ? sim.area.stations.flatMap(({ id, x, y }, index) => {
      const job = stationJob(sim, id);
      return job ? [{ id, index, x, y, ...job }] : [];
    })
    : [];

/** The player has laid a hand on it. */
export function useStation(sim: Sim, id: StationId): void {
  const at = sim.area.stations.find((s) => s.id === id);
  const job = at && stationJob(sim, id);
  if (!job) return;
  // One that has no mark on the map is still known to have been looked at.
  const { puzzle, step, mark = id } = STATIONS[id];
  // Nothing begins with a look at what means nothing yet, neither in the journal nor on the map.
  if ((STATIONS[id].label === 'Wipe' || (id === 'sumpSluice' && !knowsSluice(sim))) && job.label === 'Look') return sim.emit({ type: 'station', station: id, job: job.label, x: at.x, y: at.y });
  const p = begin(sim, puzzle);
  if (!p.seen.includes(mark)) p.seen.push(mark);
  p.day = dayNumber(sim);
  sim.emit({ type: 'station', station: id, job: job.label, x: at.x, y: at.y, ...(id === 'sumpScreen' && !(p.noted & NOTED.screen) && { first: true }) });
  const lever = (holds: boolean, burns = false) => sim.emit({ type: 'lever', station: id, x: at.x, y: at.y, holds, ...(burns && { burns: true }) });
  switch (id) {
    case 'tideScreen':
      if (canDo(sim, 'tideAsk')) finish(sim, 'tideAsk');
      break;
    case 'tideBox': {
      const holds = canDo(sim, 'tideLever');
      lever(holds);
      if (!holds) break;
      finish(sim, 'tideLever');
      thinOut(sim, THIN.tideLever);
      break;
    }
    case 'cellButton': {
      const door = doorOf(sim, at)!;
      sim.nodeChange(sim.area.id, door).back = sim.state.tick + Math.round(NODES.cellDoor.regrowDays * TIME.day * TICK_RATE);
      sim.paths.changed(sim.area.id);
      sim.emit({ type: 'slides', x: at.x, y: at.y });
      break;
    }
    case 'rootBox':
      if (job.label === 'Look') p.noted |= NOTED.lid;
      else if (job.label === 'Fit') finish(sim, 'rootFit');
      else if (canDo(sim, 'rootLever')) {
        lever(true);
        finish(sim, 'rootLever');
        thinOut(sim, THIN.rootLever);
      } else {
        lever(false, true);
        finish(sim, 'rootBurnt');
      }
      break;
    case 'sumpDesk':
      if (isDone(sim, 'sumpPump')) p.noted |= NOTED.desk;
      break;
    case 'sumpWheel':
      finish(sim, 'sumpWheel');
      // What is said of it is read first. They see now where the ground ends.
      sim.brink = sim.state.tick;
      break;
    case 'sumpScreen':
      p.noted |= NOTED.screen;
      break;
    case 'sumpSluice':
      if (job.label === 'Fit') finish(sim, 'sumpFit');
      else if (job.label === 'Turn') {
        // From here on nothing runs in any more.
        settle(sim);
        finish(sim, 'sumpShut');
      }
      break;
    // The first time somebody has to know how it goes, and tells it (`ring`). After that the bell does.
    case 'rootTable':
      if (job.label === 'Ring' && isDone(sim, 'rootBell')) callSupper(sim);
      break;
    default:
      if (step && job.label !== 'Look') finish(sim, step);
  }
}

/** Somebody reaches into the safe and has no room for what is in it. What that is they are told the first time, and then not before they take it. */
export function reachIn(sim: Sim, id: StationId): void {
  const at = sim.area.stations.find((s) => s.id === id)!;
  const p = begin(sim, STATIONS[id].puzzle);
  const bit = id === 'sumpCase' ? NOTED.case : NOTED.safe;
  if (p.noted & bit) return;
  p.noted |= bit;
  sim.emit({ type: 'station', station: id, job: stationJob(sim, id)!.label, x: at.x, y: at.y });
}

/** What somebody tells the screen that they stand at. */
export function report(sim: Sim, count: readonly unknown[]): void {
  const p = sim.state.player;
  const at = sim.area.stations.find((s) => s.id === 'tideScreen');
  if (!at || !canDo(sim, 'tideCount') || Math.hypot(at.x - p.x, at.y - p.y) > STATION.reach + PLACE.enterReach) return;
  const right = rightCount(sim.state.seed, 'tidewell');
  if (!right.every((n, i) => count[i] === n)) return sim.emit({ type: 'wrong' });
  const before = gateOpen(sim, 'tidewell');
  finish(sim, 'tideCount');
  begin(sim, 'tidewell').by = p.name;
  const safe = sim.area.stations.find((s) => s.id === GATES.tidewell!.safe)!;
  sim.emit({ type: 'gate', puzzle: 'tidewell', x: safe.x, y: safe.y, ...(before ? { before } : {}) });
}

/** Somebody has taken power from the beacon. */
export function thinOut(sim: Sim, seconds: number): void {
  const { finale, tick } = sim.state;
  // There is nothing left that it could be taken from.
  if (finale.end) return;
  sim.state.thin = { from: tick, until: tick + Math.round(seconds * TICK_RATE), gone: false };
  sim.emit({ type: 'thin', seconds });
}
/** How far into its thin time the note is, from 0 to 1, or null at any other. */
export function thinness(sim: Sim): number | null {
  const { thin, tick } = sim.state;
  return thin && tick < thin.until ? (tick - thin.from) / (thin.until - thin.from) : null;
}
/** The Kept only lift their heads, all at once, and do nothing yet. */
export const lifted = (sim: Sim): boolean => thinness(sim) !== null && sim.state.tick - sim.state.thin!.from < THIN.lift * TICK_RATE;
/** How fast one of them goes who would go at this speed. Never so fast that a run does not get away. The engineer hears no note but his own. */
export function hurried(sim: Sim, k: Pick<Kept, 'type'>, speed: number): number {
  if (k.type === 'warden' || thinness(sim) === null) return speed;
  return lifted(sim) ? 0 : Math.max(speed, Math.min(speed * THIN.pace, THIN.most));
}

/** Whether the sun shines on the island, whatever the weather. */
const isDay = (sim: Sim): boolean => darkAt(dayTime(sim)) < TIME.litUntil;

/** The way from where the player is to what has just got its daylight: to the thing itself, or from inside of the cave to the way out. */
function wayToSun(sim: Sim, { puzzle, needs }: { puzzle: CaveId; needs: readonly StepId[] }): { x: number; y: number } | null {
  if (sim.area.cave) return sim.area.cave.id === puzzle ? { ...sim.area.spawn } : null;
  const lit = sim.area.stations.filter((s) => needs.includes(STATIONS[s.id].step!));
  return lit.length ? { x: lit.reduce((n, s) => n + s.x, 0) / lit.length, y: lit.reduce((n, s) => n + s.y, 0) / lit.length } : null;
}

export function stepPuzzles(sim: Sim): void {
  const { player: p, puzzles, tick } = sim.state;
  if (sim.state.thin && tick >= sim.state.thin.until) sim.state.thin = null;
  const { cave } = sim.area;
  // Whoever has seen a lock that does not open has begun, whether or not they have touched anything.
  if (cave?.id === 'tidewell' && !puzzles.tidewell && sawLock(sim, cave.id)) begin(sim, cave.id);
  for (const step of STEP_IDS) {
    if (STEPS[step].by !== 'daylight' || !canDo(sim, step)) continue;
    const { puzzle, needs } = STEPS[step];
    const since = Math.max(...needs.map((s) => puzzles[puzzle]!.steps[s]!));
    if (!isDay(sim) && tick - since < TIME.day * TICK_RATE) continue;
    finish(sim, step);
    sim.emit({ type: 'hum', at: wayToSun(sim, STEPS[step]) });
  }
  stepSump(sim);
  const today = dayNumber(sim);
  for (const [id, at] of Object.entries(puzzles) as [CaveId, PuzzleState][]) if ((p.area === id || at.day === today) && at.idle < HINT_AFTER) at.idle += DT;
  if (cave) stepRound(sim, cave.id);
}

/** Lamps that come on in this tick, and those that somebody looks at. */
function stepRound(sim: Sim, id: CaveId): void {
  const since = poweredAt(sim, id);
  if (since === undefined) return;
  const { player: p, seed, tick } = sim.state;
  const { round } = sim.area.cave!;
  const at = begin(sim, id);
  const whole = wholeLamps(seed, id);
  const here = bitOf(sim.area, p);
  round.forEach((l, k) => {
    const due = dueAt(since, l.turn);
    if (tick === due && whole[k]) sim.emit({ type: 'lampOn', x: l.x, y: l.y });
    if (id === 'tidewell' && tick >= due && !(at.noted & (1 << k)) && here & bitOf(sim.area, l) && Math.hypot(l.x - p.x, l.y - p.y) < ROUND.noted) at.noted |= 1 << k;
  });
}

/** What somebody has seen of the rooms that are asked about: for each lamp whether it burns, or null if nobody has looked. Null before anybody has read the question. */
export function roundSeen(sim: Sim, id: CaveId): (boolean | null)[][] | null {
  const at = progress(sim, id);
  if (!at?.steps.tideAsk) return null;
  const a = getArea(id);
  const whole = wholeLamps(sim.state.seed, id);
  return ROUND.rooms.map((digit) => a.cave!.round.flatMap((l, k) => (bitOf(a, l) === 1 << digit ? [at.noted & (1 << k) ? whole[k]! : null] : [])));
}

/** Where somebody stands in the Tidewell, by the name of its line in the journal. */
function tideLine(sim: Sim, at: PuzzleState): PuzzleLine | null {
  if (isDone(sim, 'tideCount')) return null;
  if (isDone(sim, 'tideAsk')) return 'tideAsks';
  if (isDone(sim, 'tideLever')) return 'tideLit';
  if (isDone(sim, 'tideSun')) return 'tideHum';
  if (canDo(sim, 'tideSun')) return 'tideNight';
  if (at.seen.includes('tideBox')) return 'tideDrops';
  // Somebody may have cleaned some of the panels before they ever went in. They know of no safe.
  return gateOpen(sim, 'tidewell') || !(at.seen.includes('tideScreen') || sawLock(sim, 'tidewell')) ? null : 'tideLock';
}
/** The same for the Rootcellar. Its parts are found in any order, so what somebody has in their hands or has seen last in the chain goes first. */
function rootLine(sim: Sim, at: PuzzleState): PuzzleLine | null {
  const { handle, breaker } = sim.state.parts;
  const burnt = isDone(sim, 'rootBurnt');
  if (isDone(sim, 'rootBell')) return null;
  if (isDone(sim, 'rootLever')) return 'rootRings';
  if (isDone(sim, 'rootFit')) return 'rootNew';
  if (breaker && burnt) return 'rootSpare';
  if (!breaker && at.seen.includes('towerWinch')) return handle ? 'rootPin' : 'rootTower';
  if (!breaker && burnt) return 'rootLid';
  if (at.seen.includes('rootTable')) return 'rootDead';
  return !gateOpen(sim, 'rootcellar') && at.noted & NOTED.keeper ? 'rootDoor' : null;
}
/** And for the Sump. */
function sumpLine(sim: Sim, at: PuzzleState): PuzzleLine | null {
  const saw = (id: StationId) => at.seen.includes(id);
  if (isDone(sim, 'sumpShift')) return null;
  if (isDone(sim, 'sumpDry')) return at.noted & NOTED.screen ? 'sumpAsks' : 'sumpDry';
  if (isDone(sim, 'sumpShut')) return 'sumpShut';
  if (isDone(sim, 'sumpWheel')) return sim.state.parts.wheel === 'held' ? 'sumpHeld' : 'sumpLeans';
  if (isDone(sim, 'sumpHalf')) return 'sumpHalf';
  if (isDone(sim, 'sumpMast')) return 'sumpSinks';
  if (isDone(sim, 'sumpWire')) return 'sumpLever';
  if (at.noted & NOTED.wire) return 'sumpWire';
  if (saw('sumpBoard')) return 'sumpBoard';
  return saw('sumpGlow') || saw('sumpDesk') ? 'sumpGlow' : null;
}
/** The one sentence about a puzzle that stands under the goal, or null: about the cave that the player is in, or else about the first that they have begun. */
export function puzzleLine(sim: Sim): string | null {
  const { player: p, puzzles } = sim.state;
  for (const id of [...new Set([p.area, ...Object.keys(puzzles)])] as CaveId[]) {
    const at = puzzles[id];
    const line = !at ? null : id === 'tidewell' ? tideLine(sim, at) : id === 'rootcellar' ? rootLine(sim, at) : id === 'sump' ? sumpLine(sim, at) : null;
    if (line) return PUZZLE_LINES[line][at!.idle >= HINT_AFTER ? 1 : 0];
  }
  return null;
}

/** What became of a part that somebody had on their ring when they died, for whoever comes next, until they have it in their own hands. */
export function partBack(sim: Sim): string | null {
  const last = sim.state.fallen.at(-1);
  const back = last?.ring.filter((id) => sim.state.parts[id] === undefined) ?? [];
  return back.length ? back.map((id) => PARTS[id].back).join(' ') : null;
}

/** The stations that somebody has laid a hand on and that have a mark, for the map: the place that it belongs to there, and whether there is nothing more to do. */
export const stationsSeen = (sim: Sim): { id: StationId; place: PlaceId; finished: boolean }[] =>
  Object.values(sim.state.puzzles).flatMap(({ seen }) => seen.filter((id) => STATIONS[id].mark === id).map((id) => ({ id, place: STATIONS[id].outside?.place ?? STATIONS[id].puzzle, finished: isFinished(sim, id) })));

/** Whether there is still something to do at a station that somebody has touched, for the map. */
export const isFinished = (sim: Sim, id: StationId): boolean => {
  const { mark = id } = STATIONS[id];
  return (Object.keys(STATIONS) as StationId[]).filter((s) => STATIONS[s].mark === mark).every((s) => {
    const last = STATIONS[s].until ?? STATIONS[s].step;
    return last === undefined || isDone(sim, last);
  });
};
