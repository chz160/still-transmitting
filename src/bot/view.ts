import { SCREEN, BOT } from '../data/bot.ts';
import { HEARING } from '../data/cues.ts';
import { SHOWN, tells, type Row } from '../data/difficulty.ts';
import { TICK_RATE } from '../data/tuning.ts';
import { ANIMALS, type AnimalKind } from '../data/animals.ts';
import type { KeptType } from '../data/enemies.ts';
import type { CaveId } from '../data/places.ts';
import type { Blow } from '../data/warden.ts';
import type { Sim } from '../sim/sim.ts';
import type { Point } from '../sim/path.ts';
import { pickTarget, type Target } from '../sim/systems/context.ts';
import { isAway, isSilent } from '../sim/systems/after.ts';
import { rootAt } from '../sim/systems/ending.ts';
import { incoming, isPeaceful } from '../sim/systems/foes.ts';
import { blowOf, depthIn, inChamber, isUp, talkNow, wardenOf } from '../sim/systems/warden.ts';
import { breathAt } from '../sim/systems/hazards.ts';
import { inSight, relayRuns, sees } from '../sim/systems/light.ts';
import { gateOpen, inOpenSafe, inSafe, isDone, poweredAt, roundSeen, safeMoves, turnsGone } from '../sim/systems/puzzles.ts';
import { goalOf } from '../sim/systems/signal.ts';
import { strokesSeen } from '../sim/systems/supper.ts';
import { bedDry, levelAt } from '../sim/systems/water.ts';
import { lostInFog, rainedOn } from '../sim/systems/weather.ts';
import { ROUND, STATION, STATIONS, type LeverId, type StationId, type StationLabel } from '../data/puzzles.ts';
import { heightAt } from '../sim/world/area.ts';
import { dayNumber, dayTime, darkness, phase, type Phase } from '../sim/systems/time.ts';
import type { AnimalMode, Body, Drop, Kept, KeptMode, LostPack, Player, SimEvent, Structure } from '../sim/types.ts';

/**
 * Everything that the bot knows about the present moment. Whatever is not in here or in its memory it must not use: this file and `memory.ts` are
 * the only ones that ask the sim what is there, and they ask the functions that the screen goes by.
 */
export interface View {
  tick: number;
  seconds: number;
  day: number;
  /** Seconds since first light. */
  time: number;
  phase: Phase;
  dark: number;
  /** It is getting wet, which the sign beside the hour says too. */
  wet: boolean;
  me: Readonly<Player>;
  /** What the context button shows. */
  target: Target | null;
  /** The Dodge button is lit. */
  lit: boolean;
  /** A blow is shown by more than the body: the button, the glow, the marks (`data/difficulty.ts`). */
  warned: boolean;
  kept: SeenKept[];
  /** The living ones. */
  animals: SeenAnimal[];
  heard: Heard[];
  /** What lies in sight and can be taken. And whether there is a safe that is shut. */
  drops: Readonly<Drop>[];
  locked: boolean;
  /** The stations of the puzzles that are in sight. */
  stations: SeenStation[];
  /** What can be seen of a cable that leads away from the mouth of a cave. `far`: how many of its pieces lie between there and here. */
  cable: (Point & { puzzle: CaveId; far: number })[];
  /** The lamps of the expedition in sight. `room`: which of the drawings on the screen shows the room that it is in, or -1. `sure`: there is light, and it stands close enough in the same room to tell. */
  lamps: (Point & { room: number; sure: boolean })[];
  /** What has just come of a hand on a station: which one it was laid on and what the button said, a lever that dropped back or burnt what was behind it, and the cave in which a way has opened. */
  hands: { laid: StationId | null; label: StationLabel | null; lever: 'holds' | 'drops' | 'burns' | null; opened: CaveId | null };
  /** The board of the Sump, for whoever stands at it: which levers are up, and whether there is wire around one of them, and whether it has just been said that the mast keeps its power because the basin is dry. */
  levers: { up: readonly LeverId[]; wire: boolean; keeps: boolean } | null;
  /** What is to be seen of the basin there, if it is in sight: water, its bed with steps that go down into the last of it, or all of it. And whether a lever has just gone up by itself, which is seen and heard. */
  basin: 'water' | 'bed' | 'dry' | null;
  springs: boolean;
  /** What is on the ring in the bag, or has been fitted where it belongs. */
  ring: Sim['state']['parts'];
  /** Something has just begun to hum, which is said in words too. */
  hum: boolean;
  /** The picture in the journal: for each room that is asked about whether its lamps burn, or null for one that nobody has looked at. Null before the question. */
  round: () => (boolean | null)[][] | null;
  /** The same for what somebody taps: long, short, or null for a stroke that it has missed. */
  strokes: () => (boolean | null)[];
  /** Packs that were lost and lie in sight, the nearest first. */
  packs: Readonly<LostPack>[];
  /** Journals in sight that nobody has read yet, the nearest first. */
  journals: (Point & { nth: number })[];
  /** What stands in sight in a cave to be looked at, and has not been yet. */
  clues: Point[];
  /** The last room of the Choir, for whoever is in it. */
  chamber: Chamber | null;
  /** On the way out in the tender: the scene is on, or the pages after it. Null on the island. */
  away: 'leaving' | 'away' | null;
  /** Seconds since the root last began to swell with light, or null where it does not reach, and once it is dead. */
  breath: number | null;
  /** Which way the signal is that is being heard in this moment, in radians, or null. */
  signal: number | null;
  /** What the journal says is to be done now. */
  goal: () => string;
}

/** A station as it looks from a few steps away. */
export interface SeenStation extends Point {
  id: StationId;
  /** It shows that there is something to do: a screen or a button that glows, a needle that trembles, panels under a crust, a safe whose door swings or has something behind it. */
  wants: boolean;
  /** A lever that is up. */
  on: boolean;
  /** There is soot on it. */
  burnt: boolean;
}

/** A Kept in plain view: where it is and what it can be seen to do. Not what it is about to do. */
export interface SeenKept extends Point {
  id: number;
  type: KeptType;
  d: number;
  doing: KeptMode;
  /** Seconds since it raised its arm, or null. */
  raised: number | null;
  /** The blow is for something that was built. */
  atPiece: boolean;
  /** One who stands in a doorway or sits at a table, and means no harm. */
  calm: boolean;
}

/** What one sees and hears in the room of the Warden. */
export interface Chamber {
  vale: Point;
  /** Something that Vale has not said yet, as far as somebody knows who has heard her out. Nothing, once she has died with the root. */
  unheard: boolean;
  /** Where he is: in sight, or where his last step was, which is drawn through the dark. */
  warden: Point & { d: number; doing: KeptMode; up: boolean; beaten: boolean };
  /** The mark of a blow that is on its way, since when, whether the player stands in it, and which way it is out of there. */
  mark: { blow: Blow; since: number; inside: boolean; out: number } | null;
  relays: (Point & { index: number; on: boolean })[];
  /** The root, once one can go to it, until it has been decided. And whether the page with the choice has just come up. */
  root: Point | null;
  asked: boolean;
}

/** An animal in plain view, in the same way. */
export interface SeenAnimal extends Point {
  id: number;
  kind: AnimalKind;
  d: number;
  doing: AnimalMode;
}
/** Whether it is one of a kind that attacks people. */
export const isBeast = (kind: AnimalKind): boolean => ANIMALS[kind].fights !== undefined;

/** A sound that has a mark at the edge of the screen, or is only heard where the game is harder. The last two are those of a boar: about to charge, and in a peaceful mood. */
export interface Heard extends Point {
  what: 'windup' | 'charge' | 'call' | 'sign' | 'snort' | 'grunt';
  at: number;
  /** By ear alone: from about there. */
  rough: boolean;
}

/**
 * The small sounds of those who are near: hidden Kept, and animals that feed. The game has them in `audio/signs.ts` and `audio/animalSigns.ts`, which are no
 * part of the simulation, so whoever makes a bot hands them over.
 */
export interface Ears {
  step(sim: Sim, brushed: () => void): (Point & { sound: string }) | null;
}

const EVENTS: Record<string, Heard['what']> = { keptWindup: 'windup', keptCharge: 'charge', keptSpot: 'charge', keptCall: 'call', animalWindup: 'snort' };

/** Which row of what is shown each of them belongs to. */
const ROW_OF: Record<Heard['what'], Row> = { windup: 'attack', snort: 'attack', charge: 'kept', call: 'kept', sign: 'kept', grunt: 'around' };

/** An angle as well as two ears tell it, when one of so many directions is all that they can tell. */
const roughly = (way: number, ways: number): number => (Math.round((way / (2 * Math.PI)) * ways) / ways) * 2 * Math.PI;

/** Where somebody thinks that a sound has come from who has no mark for it. */
export function byEarAt(me: Point, at: Point): Point {
  const d = Math.hypot(at.x - me.x, at.y - me.y);
  const far = BOT.ears.far.reduce((a, b) => (Math.abs(b - d) < Math.abs(a - d) ? b : a));
  const way = roughly(Math.atan2(at.y - me.y, at.x - me.x), BOT.ears.ways);
  return { x: me.x + Math.cos(way) * far, y: me.y + Math.sin(way) * far };
}

const [SIN, COS] = [Math.sin(SCREEN.yaw), Math.cos(SCREEN.yaw)];
/** Whether a place that far from the player is in the picture. */
export const onScreen = (dx: number, dy: number, rim = 0): boolean =>
  Math.abs(dx * COS - dy * SIN) < SCREEN.across + rim && Math.abs(dx * SIN + dy * COS) < SCREEN.deep + rim;

/** Whether the player can make out what lies or grows at a place. */
export const visible = (sim: Sim, x: number, y: number): boolean => {
  const p = sim.state.player;
  return onScreen(x - p.x, y - p.y) && inSight(sim, x, y);
};

/** Whether the player would see somebody who stood at a place. */
export const exposed = (sim: Sim, at: Point): boolean => onScreen(at.x - sim.state.player.x, at.y - sim.state.player.y) && sees(sim, at);

/** All that is built on this map, seen or not. Only for `Memory`, which sorts out what may be known. */
export const piecesNow = (sim: Sim): Readonly<Structure>[] => sim.state.structures.filter((s) => s.area === sim.state.player.area);

/** What is under water is not to be seen. It counts as soon as the upper half of it is out. */
const under = (sim: Sim, { x, y }: Point): boolean => Boolean(sim.area.cave?.pit) && heightAt(sim.area, Math.floor(x), Math.floor(y)) / 2 + BOT.stands < levelAt(sim);
/** What shows at a station that there is something to do there. Most show it until their step is done. */
function wantsNow(sim: Sim, id: StationId, on: boolean): boolean {
  const { step, until, puzzle } = STATIONS[id];
  switch (id) {
    // Whoever is driven off while the door is still on its way has seen that it opens, and comes back for that.
    case 'tideSafe':
    case 'sumpCase': return safeMoves(sim, puzzle) || inOpenSafe(sim, puzzle) !== undefined;
    case 'tideScreen':
    case 'cellButton': return on;
    case 'tideBox': return !on && isDone(sim, 'tideSun');
    case 'sumpBoard': return !isDone(sim, until!) && !gateOpen(sim, puzzle);
    default: return step !== undefined && !isDone(sim, step);
  }
}
const basinNow = (sim: Sim): View['basin'] => {
  const at = sim.area.stations.find((s) => s.id === 'sumpGlow');
  return !at || !visible(sim, at.x, at.y) ? null : isDone(sim, 'sumpDry') ? 'dry' : bedDry(sim) ? 'bed' : 'water';
};
const leversNow = (sim: Sim): View['levers'] => {
  const at = sim.area.stations.find((s) => s.id === 'sumpBoard');
  const p = sim.state.player;
  return at && Math.hypot(at.x - p.x, at.y - p.y) < STATION.reach ? { up: sim.state.sump.up, wire: !isDone(sim, 'sumpWire'), keeps: sim.events.some((e) => e.type === 'board' && e.did === 'keeps') } : null;
};

const stationsNow = (sim: Sim): SeenStation[] =>
  sim.area.stations.filter((s) => visible(sim, s.x, s.y) && !under(sim, s)).map(({ id, x, y }) => {
    const on = poweredAt(sim, STATIONS[id].puzzle) !== undefined;
    return { id, x, y, wants: wantsNow(sim, id, on), on: on && (id === 'tideBox' || id === 'rootBox'), burnt: id === 'rootBox' && isDone(sim, 'rootBurnt') && !isDone(sim, 'rootFit') };
  });
const cableNow = (sim: Sim): View['cable'] =>
  sim.area.outworks.flatMap(({ puzzle, cable }) => cable.flatMap(({ x, y }, far) => (visible(sim, x, y) ? [{ puzzle, far, x, y }] : [])));
const lampsNow = (sim: Sim): View['lamps'] => {
  const { area: { cave, w }, state: { player: p } } = sim;
  if (!cave?.round.length) return [];
  const turns = turnsGone(sim, cave.id);
  const roomAt = (at: Point) => cave.rooms[Math.floor(at.y) * w + Math.floor(at.x)]!;
  return cave.round.flatMap(({ x, y, turn }) => {
    const room = roomAt({ x, y });
    return visible(sim, x, y) ? [{ x, y, room: ROUND.rooms.findIndex((digit) => room === 1 << digit), sure: turn < turns && (room & roomAt(p)) !== 0 && Math.hypot(x - p.x, y - p.y) < BOT.reads }] : [];
  });
};

const signalNow = ({ events, state: { difficulty, player: p } }: Sim): number | null => {
  const e = events.find((o) => o.type === 'signal');
  if (e?.type !== 'signal') return null;
  const way = Math.atan2(e.y - p.y, e.x - p.x);
  return SHOWN.signal[difficulty] ? way : roughly(way, BOT.ears.turning);
};

/** In what the Warden is about to hit, or so near to its edge that nobody could tell without a mark. */
const nearly = (sim: Sim, k: Kept, p: Point): boolean =>
  [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]].some(([x, y]) => depthIn(sim, k, { x: p.x + x! * BOT.ears.room, y: p.y + y! * BOT.ears.room }) > 0);

export class Senses {
  private heard: Heard[] = [];
  /** Where the Warden was last seen or heard to tread. */
  private tread: Point | null = null;
  constructor(private ears: readonly Ears[]) {}

  look(sim: Sim): View {
    const { state } = sim;
    const p = state.player;
    const away = (at: Point) => Math.hypot(at.x - p.x, at.y - p.y);
    const shown = (b: Body) => b.area === p.area && exposed(sim, b);
    this.heard = this.heard.filter((h) => state.tick - h.at < BOT.hears * TICK_RATE && h.at <= state.tick);
    const hear = (what: Heard['what'], at: Point) => {
      const rough = !SHOWN[ROW_OF[what]][state.difficulty];
      this.heard.push({ what, ...(rough ? byEarAt(p, at) : { x: at.x, y: at.y }), at: state.tick, rough });
    };
    // What the fog hides comes from no side, so there is nothing that it could do about it.
    for (const e of sim.events) {
      const what = e.type === 'animalAlert' && isBeast(e.kind) ? 'grunt' : EVENTS[e.type];
      if (what && 'x' in e && away(e) < HEARING.earshot && !lostInFog(sim, e)) hear(what, e);
    }
    for (const ears of this.ears) {
      const sign = ears.step(sim, () => {});
      // Of the peaceful animals only a boar matters. The others do nobody any harm.
      if (sign && sign.sound !== 'forage' && !lostInFog(sim, sign)) hear(sign.sound === 'grunt' ? 'grunt' : 'sign', sign);
    }
    const just = <T extends SimEvent['type']>(type: T) => sim.events.find((e): e is Extract<SimEvent, { type: T }> => e.type === type);
    const [laid, lever] = [just('station'), just('lever')];
    return {
      tick: state.tick, seconds: sim.seconds, day: dayNumber(sim), time: dayTime(sim), phase: phase(sim), dark: darkness(sim), wet: rainedOn(sim), me: p, target: pickTarget(sim), lit: tells(state.difficulty, 'dodge') && incoming(sim, true) !== null, warned: tells(state.difficulty, 'glow'),
      kept: state.kept
        .filter((k) => !k.dead && shown(k))
        .map((k) => ({ id: k.id, type: k.type, x: k.x, y: k.y, d: away(k), doing: k.mode, raised: k.mode === 'strike' || k.mode === 'sweep' ? k.t : null, atPiece: k.prey > 0 && (k.mode === 'strike' || k.mode === 'wreck'), calm: isPeaceful(k) }))
        .sort((a, b) => a.d - b.d),
      animals: state.animals.filter((an) => an.mode !== 'down' && shown(an)).map((an) => ({ id: an.id, kind: an.kind, x: an.x, y: an.y, d: away(an), doing: an.mode })).sort((a, b) => a.d - b.d),
      heard: this.heard,
      drops: state.drops.filter((d) => d.area === p.area && !inSafe(d) && visible(sim, d.x, d.y)),
      locked: sim.area.stations.some((s) => s.id === 'tideSafe' && visible(sim, s.x, s.y)) && !gateOpen(sim, 'tidewell'),
      stations: stationsNow(sim), cable: cableNow(sim), lamps: lampsNow(sim), round: () => (sim.area.cave ? roundSeen(sim, sim.area.cave.id) : null), hum: sim.events.some((e) => e.type === 'hum'),
      hands: {
        laid: laid?.station ?? null, label: laid?.job ?? null, lever: lever ? (lever.holds ? 'holds' : lever.burns ? 'burns' : 'drops') : null,
        opened: just('gate')?.puzzle ?? null,
      },
      levers: leversNow(sim), basin: basinNow(sim), springs: sim.events.some((e) => e.type === 'springs'), ring: state.parts, strokes: () => strokesSeen(sim),
      packs: state.packs.filter((k) => k.area === p.area && visible(sim, k.x, k.y)).sort((a, b) => away(a) - away(b)),
      journals: state.fallen.filter(({ journal: j }) => !j.read && j.area === p.area && visible(sim, j.x, j.y)).map(({ nth, journal: { x, y } }) => ({ nth, x, y })).sort((a, b) => away(a) - away(b)),
      clues: (sim.area.cave?.clues ?? []).filter((c) => !state.known.clues.includes(c.id) && visible(sim, c.x, c.y)),
      chamber: this.chamber(sim),
      away: isAway(sim) ? (sim.state.finale.end!.at as 'leaving' | 'away') : null,
      breath: sim.area.cave?.hazard?.id === 'pores' && !isSilent(sim) ? breathAt(sim) : null,
      signal: signalNow(sim), goal: () => goalOf(sim),
    };
  }

  private chamber(sim: Sim): Chamber | null {
    const k = wardenOf(sim);
    const { cave } = sim.area;
    if (!k || !cave || !inChamber(sim)) return (this.tread = null);
    const { finale, player: p, tick } = sim.state;
    for (const e of sim.events) if (e.type === 'wardenStep' || e.type === 'wardenWindup' || e.type === 'wardenStrike' || e.type === 'wardenCrash') this.tread = { x: e.x, y: e.y };
    if (sees(sim, k) || !this.tread) this.tread = { x: k.x, y: k.y };
    const blow = blowOf(k);
    return {
      vale: cave.later.vale!, unheard: !isSilent(sim) && !finale.talks.includes(talkNow(sim)),
      warden: { ...this.tread, d: Math.hypot(this.tread.x - p.x, this.tread.y - p.y), doing: k.mode, up: isUp(k), beaten: finale.stage === 4 },
      // With no mark on the ground it goes by his body, and keeps a little more room than it takes.
      mark: blow && { blow, since: tick - Math.round(k.t * TICK_RATE), inside: tells(sim.state.difficulty, 'ground') ? depthIn(sim, k, p) > 0 : nearly(sim, k, p), out: (incoming(sim) ?? k.facing) + Math.PI },
      relays: cave.relays.map(({ x, y }, index) => ({ index, x, y, on: relayRuns(sim, index) })),
      root: rootAt(sim), asked: sim.events.some((e) => e.type === 'root'),
    };
  }
}
