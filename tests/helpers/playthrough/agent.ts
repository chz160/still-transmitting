import type { EndId } from '../../../src/data/after.ts';
import { STRUCTURES, type StructureKind } from '../../../src/data/structures.ts';
import { TICK_RATE } from '../../../src/data/tuning.ts';
import { ELEVATION, worldToScreen } from '../../../src/render/direction.ts';
import type { ItemId } from '../../../src/data/items.ts';
import type { Point } from '../../../src/sim/path.ts';
import type { Sim } from '../../../src/sim/sim.ts';
import { dayNumber, dayTime, phase, type Phase } from '../../../src/sim/systems/time.ts';
import { footprint } from '../../../src/sim/systems/structures.ts';
import type { Command, Input, SimEvent } from '../../../src/sim/types.ts';
import type { Placing } from '../../../src/ui/placing.ts';
import type { TestWindow } from '../page.ts';
import { Person, type Wish } from './person.ts';

/**
 * The part of a playthrough that runs in the page. It lets `Person` decide what to do in each tick, and lets the game go on for as long as the fingers on the glass already do that. If they do not,
 * it stops and says what they should do (`Ask`), and `hands.ts` does it with real touches. It reads the game and never writes to it: no command, no input and no state comes from here.
 *
 * `hands.ts` puts this file into the page as one script.
 */

/** What the fingers do now, as `hands.ts` has told the browser. */
export interface Fingers {
  /** How far the thumb is from where it came down on the stick, in CSS px, or null if it is not on it. */
  stick: Point | null;
  action: boolean;
}

export type Button = 'action' | 'dodge' | 'quick' | 'place' | 'cancel' | 'bag';

export type Ask =
  /** Move the thumbs like this, and tap these. */
  | { kind: 'thumbs'; fingers: Fingers; taps: Button[] }
  /** Something that is done on one of the pages of the bag. */
  | { kind: 'command'; command: Command }
  /** A box or the page at a fire has been opened for this. */
  | { kind: 'inside'; command: Command; item: ItemId | null }
  /** Any other page is open, or a scene is on. */
  | { kind: 'page'; name: string }
  | { kind: 'scene'; scene: string }
  /** What the test waits for has happened. */
  | { kind: 'done' }
  /** The time that was given is over. */
  | { kind: 'time' };

/** What is kept of an event: everything that is a word, a number or a yes. */
export type Line = { type: SimEvent['type']; tick: number } & Record<string, string | number | boolean>;

/** What a condition is asked with. */
export interface Look {
  sim: Sim;
  day: number;
  /** Seconds since first light. */
  time: number;
  phase: Phase;
  /** All that has happened since the chapter began. */
  diary: Line[];
  /** Whether that has happened, with these words in it. */
  has(type: SimEvent['type'], more?: Record<string, unknown>): boolean;
}

type Game = TestWindow['__game'] & {
  pages: { name: string };
  placing: Placing;
  scenes: { at: { scene: string } | null };
  controls: { enabled: boolean };
  react(events: readonly SimEvent[]): void;
};
declare const window: Window & Omit<TestWindow, '__game'> & { __game: Game; __agent: Agent };

/** Of a frame, in ms, for exactly one tick. */
const FRAME = 1000 / TICK_RATE;
/** Of the stick, in CSS px, as in `ui/input.ts`: full tilt, and up to where it does not follow the thumb. */
const [RADIUS, FOLLOWS] = [50, 62.5];
/** A person does not aim more finely than this, in radians, nor hold the thumb more steadily, as a part of full tilt. */
const [ANGLE, TILT] = [0.13, 0.08];
/** A piece that has not been placed after so many seconds is given up. After the first number any free place will do for one that stands by itself. */
const [ANYWHERE, GIVES_UP] = [4, 14];
/** They happen all the time and say nothing. */
const NOISE: ReadonlySet<string> = new Set(['step', 'swing', 'crack', 'rummage', 'signal', 'breath', 'swell']);

/** What is said on a page of its own that comes up when it is time. */
const PAGES: ReadonlySet<Command['type']> = new Set(['next', 'choose', 'seek', 'left', 'return', 'report', 'takeOut'] as const);

export class Agent {
  person: Person;
  readonly diary: Line[] = [];
  /** Conditions of the test, by name. */
  readonly until: Record<string, (look: Look) => boolean> = {};
  private want: Input | null = null;
  private thought = -1;
  private watched: Sim | null = null;
  /** The piece that is to be placed there, since when, and whether it has to step back first. */
  private piece: { kind: StructureKind; x: number; y: number; since: number; back: boolean } | null = null;
  /** The box or fire that has to be opened first, and since when. */
  private open: { command: Extract<Command, { type: 'stash' | 'fetch' | 'feed' }>; item: ItemId | null; since: number } | null = null;
  /** What the game made of the fingers in the last tick. */
  private got: Input | null = null;
  /** Ticks in which the game did not get what the thumbs did, all of them, and what the first of the wrong ones were like. */
  readonly heard = { wrong: 0, all: 0, such: [] as string[] };

  constructor(readonly who: { seed: number; end?: EndId; awake?: boolean; camp?: Point | null; fresh?: boolean }) {
    this.person = new Person(who);
    this.watch();
    if (!who.fresh) this.person.goOn(window.__game.sim, who.camp ?? null);
  }

  set wish(to: Wish) {
    this.person.wish = to;
    this.thought = -1;
  }

  /** What the picture in the journal says about the lamps that the screen asks for, once they have looked at all of them. */
  counted(): number[] | null {
    const noted = this.person.bot.mind.view.round();
    return noted?.every((room) => room.every((burns) => burns !== null)) ? noted.map((room) => room.filter(Boolean).length) : null;
  }

  look(): Look {
    const { sim } = window.__game;
    const { diary } = this;
    return { sim, day: dayNumber(sim), time: dayTime(sim), phase: phase(sim), diary, has: (type, more = {}) => diary.some((l) => l.type === type && Object.entries(more).every(([k, v]) => l[k] === v)) };
  }

  /** Lets up to so many frames pass. `fingers` is how they are now, and `touched` that they have just done what was asked for, so that it counts before anything else is asked. */
  run(fingers: Fingers, { ticks, until, touched }: { ticks: number; until: string | null; touched: boolean }): Ask {
    const g = window.__game;
    if (touched && g.mode === 'playing') this.frame(fingers);
    for (let n = 0; n < ticks; n++) {
      if (until && this.until[until]!(this.look())) return { kind: 'done' };
      if (g.mode === 'scene') return { kind: 'scene', scene: g.scenes.at?.scene ?? '' };
      if (g.mode !== 'playing') return this.open && (g.pages.name === 'box' || g.pages.name === 'bag') ? this.inside() : { kind: 'page', name: g.pages.name };
      const ask = this.next(fingers);
      if (ask) return ask;
      this.frame(fingers);
    }
    return { kind: 'time' };
  }

  private frame(fingers: Fingers): void {
    this.watch();
    const { want } = this;
    this.got = null;
    window.__frames(1, FRAME * (this.calm() ? 2 : 1));
    const got = this.got as Input | null;
    if (!got || !want) return;
    this.heard.all++;
    // What the page made of the touches has to be what they were meant for.
    const moves = Math.hypot(got.move.x, got.move.y) > 0.1;
    if (moves === (fingers.stick !== null) && !(fingers.action && !got.action)) return;
    this.heard.wrong++;
    const { layer, why } = this.person.doing;
    if (this.heard.such.length < 20) this.heard.such.push(`${layer}: ${why}; thumbs ${JSON.stringify(fingers)}; got ${got.move.x.toFixed(2)},${got.move.y.toFixed(2)} ${got.action}`);
  }

  /** Nobody is near and nothing needs a steady hand, so that a picture for every second tick is enough, as on a slow phone. */
  private calm(): boolean {
    const { sim } = window.__game;
    const { player: p, kept, animals, attention } = sim.state;
    const near = (b: { area: string; x: number; y: number }) => b.area === p.area && Math.hypot(b.x - p.x, b.y - p.y) < 24;
    return !this.piece && !this.open && !sim.area.cave && this.want?.dodge === false && !(attention.raid && !attention.raid.over) && !kept.some(near) && !animals.some((b) => b.kind === 'boar' && near(b)) && this.person.wish.to !== 'hunt';
  }

  /** Looks at every tick of the game that is open. */
  private watch(): void {
    const { sim } = window.__game;
    if (sim === this.watched) return;
    // What is done in the bag happens between two ticks, and the page tells everything that has happened to the same place.
    if (!this.watched) {
      const g = window.__game;
      const react = g.react.bind(g);
      g.react = (events) => {
        this.note(events, g.sim.state.tick);
        react(events);
      };
    }
    this.watched = sim;
    const real = sim.step.bind(sim);
    sim.step = (input: Input) => {
      this.got = input;
      real(input);
    };
  }

  note(events: readonly SimEvent[], tick: number): void {
    for (const e of events) if (!NOISE.has(e.type)) this.diary.push({ ...Object.fromEntries(Object.entries(e).filter(([, v]) => ['string', 'number', 'boolean'].includes(typeof v))), type: e.type, tick } as Line);
  }

  /** What the thumbs would have to do now, or null if they do it. */
  private next(now: Fingers): Ask | null {
    const { sim, placing } = window.__game;
    const { tick } = sim.state;
    if (this.thought !== tick || !this.want) {
      this.thought = tick;
      this.want = this.think(sim);
    }
    const want = this.want;
    // For these a page comes up by itself, and its buttons do it.
    want.commands = want.commands.filter((c) => !PAGES.has(c.type));
    const [command] = want.commands;
    if (command) {
      // With an outline in hand its button has the place of others, and most things need free hands.
      // Its buttons do nothing for a moment after they have come or gone, and that of the bag neither.
      if (!placing.settled && !(command.type === 'place' && command.kind === placing.tool)) want.commands = [];
      else if (placing.on && !(command.type === 'place' && command.kind === placing.tool)) return { kind: 'thumbs', fingers: { stick: null, action: false }, taps: ['cancel'] };
      else {
        want.commands = [];
        return this.start(command, tick);
      }
    }
    const taps: Button[] = [];
    // The three buttons of the outline are where the others were.
    if (want.quick) taps.push(placing.tool ? 'cancel' : 'quick');
    if (want.dodge && !placing.on) taps.push('dodge');
    if (this.piece && this.lays(placing)) taps.push('place');
    want.dodge = want.quick = false;
    const fingers = { stick: this.thumb(want.move, now.stick), action: want.action };
    const same = fingers.action === now.action && fingers.stick?.x === now.stick?.x && fingers.stick?.y === now.stick?.y;
    return same && !taps.length ? null : { kind: 'thumbs', fingers, taps };
  }

  private think(sim: Sim): Input {
    const want = this.person.think(sim);
    const { tick } = sim.state;
    const danger = ['fight', 'wish', 'escape', 'ending'].includes(this.person.doing.layer) && this.person.wish.to !== 'be loud';
    // One thing at a time: until it is done, only somebody who comes for them is more important.
    if (this.piece) {
      const { kind, since } = this.piece;
      const { placing } = window.__game;
      if (placing.tool !== kind || tick - since > GIVES_UP * TICK_RATE) this.piece = null;
      else if (placing.on && !danger) return { ...want, commands: [], action: false, quick: false, dodge: false, move: this.steer(sim, this.piece, placing) };
    } else if (this.open) {
      const { command, since } = this.open;
      if (tick - since > 10 * TICK_RATE) this.open = null;
      else if (!danger) return { ...want, commands: [], quick: false, dodge: false, ...this.reach(sim, command) };
    }
    return want;
  }

  /** A command of the bot is for the pages of the bag. What a player does in another way is begun here. */
  private start(command: Command, tick: number): Ask | null {
    if (command.type === 'place') {
      const { kind, x, y } = command;
      const inHand = window.__game.placing.tool === kind;
      this.piece = { kind, x, y, since: tick, back: false };
      this.thought = -1;
      return inHand ? null : { kind: 'command', command };
    }
    if (command.type === 'stash' || command.type === 'fetch' || command.type === 'feed') {
      const { state } = window.__game.sim;
      const from = command.type === 'stash' ? state.player.pack : command.type === 'fetch' ? state.structures.find((s) => s.id === command.id)?.box : null;
      this.open = { command, item: command.type === 'feed' ? null : from?.[command.from]?.item ?? null, since: tick };
      this.thought = -1;
      return null;
    }
    return { kind: 'command', command };
  }

  private inside(): Ask {
    const { command, item } = this.open!;
    this.open = null;
    return { kind: 'inside', command, item };
  }

  /** To the box or the fire, and then the large button. */
  private reach(sim: Sim, { id }: { id: number }): Pick<Input, 'move' | 'action'> {
    const { mind } = this.person.bot;
    const t = mind.view.target;
    if (t && (t.verb === 'store' || t.verb === 'cook') && t.piece.id === id) return { move: { x: 0, y: 0 }, action: !(this.got?.action ?? false) };
    const s = sim.state.structures.find((o) => o.id === id);
    if (!s) return { move: { x: 0, y: 0 }, action: false };
    const { x0, y0, x1, y1 } = footprint(s.kind, s.x, s.y, s.rot);
    return { move: mind.legs.toward(`open ${id}`, { x: (x0 + x1) / 2, y: (y0 + y1) / 2 }, 1) ?? { x: 0, y: 0 }, action: false };
  }

  /** The outline is where the piece should stand, or at least somewhere where it can. */
  private lays({ spot, settled }: Placing): boolean {
    const p = this.piece!;
    if (!spot || spot.problem || !settled) return false;
    if (spot.x === p.x && spot.y === p.y) return true;
    return !STRUCTURES[p.kind].row && p.kind !== 'gate' && window.__game.sim.state.tick - p.since > ANYWHERE * TICK_RATE;
  }

  /** The outline goes ahead of the player, so they walk toward the place until it lies there, and step back if they are too near. */
  private steer(sim: Sim, piece: NonNullable<Agent['piece']>, { spot }: Placing): Point {
    const { mind } = this.person.bot;
    const p = sim.state.player;
    if (!spot || (spot.x === piece.x && spot.y === piece.y)) return { x: 0, y: 0 };
    const { x0, y0, x1, y1 } = footprint(piece.kind, piece.x, piece.y, spot.rot);
    const to = { x: (x0 + x1) / 2, y: (y0 + y1) / 2 };
    const reach = (x1 - x0) / 2 + 0.65;
    const d = Math.hypot(to.x - p.x, to.y - p.y) || 0.01;
    if (d < reach) piece.back = true;
    else if (d > reach + 0.9) piece.back = false;
    const [ux, uy] = [(to.x - p.x) / d, (to.y - p.y) / d];
    if (piece.back) return mind.legs.toward('back', { x: to.x - (ux || 1) * (reach + 1.5), y: to.y - uy * (reach + 1.5) }, 0) ?? { x: -ux * 0.7, y: -uy * 0.7 };
    if (d > 2.6) return mind.legs.toward('place', to, 2) ?? { x: ux * 0.7, y: uy * 0.7 };
    return { x: ux * 0.5, y: uy * 0.5 };
  }

  /** Where the thumb goes for that, seen from where it came down. It stays where it is as long as that is near enough. */
  private thumb(move: Point, now: Point | null): Point | null {
    const tilt = Math.min(1, Math.hypot(move.x, move.y));
    if (tilt < 0.05) return null;
    const { right, up } = worldToScreen(move.x, move.y, window.__game.engine.cameraYaw);
    // The picture is seen at a slant, and the stick takes that into account.
    const [dx, dy] = [right, -up * Math.sin(ELEVATION)];
    const far = tilt >= 0.95 ? RADIUS + 5 : Math.max(8, tilt * RADIUS);
    const k = far / Math.hypot(dx, dy);
    const to = { x: Math.round(dx * k), y: Math.round(dy * k) };
    if (!now) return to;
    const turn = Math.atan2(to.x * now.y - to.y * now.x, to.x * now.x + to.y * now.y);
    const before = Math.min(1, Math.hypot(now.x, now.y) / RADIUS);
    const full = tilt >= 0.95 === before >= 1;
    return Math.abs(turn) < ANGLE && full && Math.abs(before - Math.min(1, far / RADIUS)) < TILT && Math.hypot(now.x, now.y) < FOLLOWS ? now : to;
  }
}

/** Where the middle of a button is. Throws if a finger there would touch something else: then a player could not press it either. */
function at(selector: string): Point {
  const all = [...document.querySelectorAll<HTMLElement>(selector)];
  const el = all.find((e) => e.getClientRects().length > 0);
  if (!el) throw new Error(`Nothing on the screen is ${selector}`);
  const r = el.getBoundingClientRect();
  const [x, y] = [r.left + r.width / 2, r.top + r.height / 2];
  const top = document.elementFromPoint(x, y);
  if (!top || !(el === top || el.contains(top))) throw new Error(`${selector} is covered by ${top?.outerHTML.slice(0, 120) ?? 'nothing, it is outside of the screen'}`);
  return { x, y };
}

/** A place for the thumb on the stick: where a small circle around it is still free of buttons. */
function stickAt(): Point {
  const zone = document.querySelector<HTMLElement>('.stick-zone')!;
  const r = zone.getBoundingClientRect();
  const free = (x: number, y: number) => document.elementFromPoint(x, y) === zone;
  for (const [px, py] of [[0.4, 0.66], [0.5, 0.6], [0.5, 0.75], [0.3, 0.6], [0.6, 0.5], [0.5, 0.4]] as const) {
    const x = r.left + r.width * (document.querySelector('.hud.lefty') ? 1 - px : px);
    const y = r.top + r.height * py;
    if ([[0, 0], [20, 0], [-20, 0], [0, 20], [0, -20]].every(([dx, dy]) => free(x + dx!, y + dy!))) return { x, y };
  }
  throw new Error('There is no room for a thumb on the stick');
}

/** Begins to play. Before it `hands.ts` has made sure that a game is there. */
Object.assign(window, { __at: at, __stickAt: stickAt, __begin: (who: Agent['who']) => void (window.__agent = new Agent(who)) });
