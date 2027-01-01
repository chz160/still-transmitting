import { BOT, SCREEN, STYLES, type Style, type StyleId } from '../data/bot.ts';
import type { EndId } from '../data/after.ts';
import { STATIONS } from '../data/puzzles.ts';
import { ITEMS, type ItemId } from '../data/items.ts';
import type { CaveId } from '../data/places.ts';
import { TICK_RATE } from '../data/tuning.ts';
import type { StructureKind } from '../data/structures.ts';
import { count, packSize } from '../sim/pack.ts';
import { lineClear, type Point } from '../sim/path.ts';
import { Rng } from '../sim/rng.ts';
import type { Sim } from '../sim/sim.ts';
import type { Target } from '../sim/systems/context.ts';
import { awayFor } from '../sim/systems/danger.ts';
import { recipeState, type RecipeState } from '../sim/systems/crafting.ts';
import { quickItem } from '../sim/systems/player.ts';
import { canPlace, type PlaceProblem } from '../sim/systems/structures.ts';
import type { AreaId, Command, Input, Structure, Turn } from '../sim/types.ts';
import type { RecipeId } from '../data/recipes.ts';
import { Legs, straight } from './legs.ts';
import { Memory, type KnownNode } from './memory.ts';
import { Senses, type Ears, type View } from './view.ts';
import { worthIt } from './work.ts';

/** What the thumbs do in one tick, and what for. */
export interface Act {
  why: string;
  move?: Point;
  action?: boolean;
  dodge?: boolean;
  quick?: boolean;
  commands?: Command[];
  /** That nothing comes of it is as it should be: it waits for the time to pass. */
  rest?: true;
}

/** One thing that keeps the bot busy: being hungry, a fight, the next piece of the camp. It says what to do now, or null to leave it to those after it. */
export interface Layer {
  name: string;
  think(m: Mind): Act | null;
}

export interface BotOptions {
  seed: number;
  style?: StyleId | Style;
  ears?: readonly Ears[];
  /** What it chooses at the root. Without it, it leaves the root alone and goes on living there. */
  end?: EndId;
  /** Told about every decision, for debugging. */
  log?: (line: string) => void;
}

/** Something that it is on its way to. */
export interface Errand {
  key: string;
  since: number;
  /** When it came close to it. */
  there: number | null;
  at: Point;
}

/** Where those are brought who are taken alive. */
const CELLS: CaveId = 'tidewell';

/** What all layers share: the present moment, the memory, the legs, and the questions about the game that the screens ask too. */
export class Mind {
  private readonly manner: Style;
  readonly rng: Rng;
  /** What it means to choose at the root, or null. */
  readonly end: EndId | null;
  readonly legs: Legs;
  view!: View;
  /** Of the map that it is on. What it knows of the others is kept, or it would come out of a cave as a stranger. */
  memory!: Memory;
  private maps = new Map<string, Memory>();
  errand: Errand | null = null;
  /** The middle of its camp, once it has chosen a place. */
  camp: Point | null = null;
  /** Things of which it is laying in more than it needs right now. */
  readonly filling = new Set<ItemId>();
  /** Where it means to go to see something new. */
  outing: Point | null = null;
  /** Where it walks to when there is nothing else to do. */
  walk: Point | null = null;
  /** The source that it has picked for what it needs, and until when it sticks to it. */
  seek: ({ names: string; until: number } & ({ node: KnownNode } | { drop: number })) | null = null;
  /** The tile where it draws water. */
  well: number | null = null;
  /** Looks around until then. */
  pause = 0;
  /** Something that it needs and has not seen anywhere. */
  lacks: ItemId | null = null;
  /** Caves in which it has seen all that there is. */
  readonly through = new Set<CaveId>();
  /** The Warden has sat down, so there is nothing more to do in the last cave. */
  won = false;
  /** Seconds that this visit to a cave has gone into the fight with him. They are not held against it when it looks at the clock. */
  fought = 0;
  /** Where the last room is, once it has been there. */
  room: Point | null = null;
  /** It has asked at the root for what has to be fitted there. And: it has been decided what becomes of the beacon. */
  asked = false;
  decided = false;
  /** Key gear that somebody has had in this game. It is no more where it came from. */
  readonly had = new Set<ItemId>();
  /** Where bags of the dead lie, as far as one remembers where they fell. Without a place it is somewhere on that map. */
  bags: { map: AreaId; at: Point | null }[] = [];
  /** From where the signal was heard since the last landing, and which way it was. */
  signals: (Point & { way: number })[] = [];
  /** The day on which it last went home for the night. */
  homeBound = -1;
  /** It has gone to the fire because of the cold, and stays there until it is warm. */
  warming = false;
  /** When it may search again for something new to see, and for a place for its camp. */
  nowhere = 0;
  siteAgain = 0;
  /** The piece that it is seeing to, by id. */
  tending = 0;
  /** The loose thing that it is going for. */
  fetching: { id: number; since: number } | null = null;
  /** The box that it is on its way to with what it can spare. */
  stowing: number | null = null;
  /** When it last needed each thing for a goal. Without a memory of that, two goals would throw out each other's things in turn. */
  private needed = new Map<ItemId, number>();
  /** Where it means to stand to work on a piece. */
  side: { key: string; at: Point | null; since: number | null; tried: Point[] } | null = null;
  /** Where it has marked something out itself, as `x,y`. What stands there is its own, and it knows that it may take it down. */
  readonly laid = new Set<string>();
  /** For how many seconds the tools for building have been making room for a fight, or null while a person could take something down. */
  toolsAway: number | null = null;
  /** Whether the thumb was on the button in the last tick. */
  held = false;
  private sim!: Sim;
  private senses: Senses;
  private said = '';

  constructor(private options: BotOptions) {
    const { style = 'careful', seed, ears = [], end = null } = options;
    this.end = end;
    this.manner = typeof style === 'string' ? STYLES[style] : style;
    // Not the seed of the game itself, or the two would draw the same numbers.
    this.rng = Rng.seeded(Math.imul(seed + 1, 0x5bd1e995));
    this.senses = new Senses(ears);
    this.legs = new Legs(this);
  }

  /** Whoever has lost somebody for good may have learned from it. */
  get style(): Style {
    const { learns } = this.manner;
    return learns && this.view?.me.nth > 1 ? STYLES[learns] : this.manner;
  }

  /** Takes in the present moment. */
  perceive(sim: Sim): void {
    this.sim = sim;
    this.memory = this.maps.get(sim.area.id) ?? this.maps.set(sim.area.id, new Memory(sim, sim.area)).get(sim.area.id)!;
    this.memory.attach(sim);
    this.view = this.senses.look(sim);
    this.toolsAway = awayFor(sim, this.toolsAway);
    this.memory.look();
    this.memory.lookForBoars(this.view);
    this.memory.lookForThrown(this.view);
    const { me, chamber, away, signal, packs } = this.view;
    for (const { item } of me.pack) if (ITEMS[item].required) this.had.add(item);
    if (chamber) this.room = chamber.vale;
    if (away) this.decided = true;
    if (signal !== null) this.signals = [...this.signals, { x: me.x, y: me.y, way: signal }].slice(-BOT.bearings);
    const theirs = packs.filter((k) => worthIt(this, k));
    for (const b of this.bags) if (b.map === me.area) b.at ??= theirs[0] ?? null;
    // It has come to the place, and there is nothing there that it could take.
    this.bags = this.bags.filter((b) => b.map !== me.area || !b.at || Math.hypot(b.at.x - me.x, b.at.y - me.y) > BOT.fell || theirs.length > 0);
  }

  /** The end of this one: everybody sees where they fall, and is told where the rest of their things lies if they never got them back out of the cave. */
  mourn(): void {
    const { me } = this.view;
    if (me.pack.length) this.bags.unshift({ map: me.area, at: { x: me.x, y: me.y } });
    if (me.lost && !this.bags.some((b) => b.map === CELLS)) this.bags.push({ map: CELLS, at: null });
  }
  hasBeen(id: CaveId): boolean {
    return this.maps.has(id);
  }

  /** Somebody else has come ashore. Whoever holds the phone still knows the island, but nothing that they were about to do is of any use on this side of it, and their camp is far away. */
  forget(): void {
    this.errand = this.camp = this.outing = this.walk = this.seek = this.side = this.fetching = this.stowing = this.well = this.lacks = null;
    this.pause = this.nowhere = this.siteAgain = this.tending = 0;
    this.homeBound = -1;
    this.warming = false;
    this.signals = [];
    this.filling.clear();
    this.laid.clear();
    this.needed.clear();
  }

  say(line: string): void {
    if (line === this.said || !this.options.log) return;
    this.said = line;
    const { day, time, me: p } = this.view;
    this.options.log(`day ${day} ${String(Math.floor(time)).padStart(3)} s  ${p.x.toFixed(0)},${p.y.toFixed(0)}  hp ${p.hp.toFixed(0)}  ${line}`);
  }

  have(item: ItemId): number {
    return count(this.view.me.pack, item);
  }
  /** Whether it has this with it or in a box. */
  owns(item: ItemId): boolean {
    return this.have(item) > 0 || this.memory.boxes().some((s) => s.box!.some((o) => o.item === item));
  }
  /** Whether it is key gear that it still has a use for and that is neither with it nor in a box that it knows. The modulator is only for the one who means to transmit. */
  misses(item: ItemId): boolean {
    return ITEMS[item].required === true && !this.decided && !this.owns(item) && (item !== 'modulator' || this.end === 'transmit');
  }
  need(item: ItemId): void {
    this.needed.set(item, this.view.tick);
  }
  /** Seconds since it needed something, or Infinity. */
  sinceNeeded(item: ItemId): number {
    return (this.view.tick - (this.needed.get(item) ?? -Infinity)) / TICK_RATE;
  }
  needs(item: ItemId): boolean {
    return this.sinceNeeded(item) < BOT.needed;
  }
  get freeStacks(): number {
    return packSize(this.view.me) - this.view.me.pack.length;
  }

  /* What the bag, the blueprints and the button say. */
  recipe(id: RecipeId): RecipeState {
    return recipeState(this.sim, id);
  }
  mayPlace(kind: StructureKind, x: number, y: number, rot: Turn = 0): PlaceProblem | null {
    return canPlace(this.sim, kind, x, y, rot);
  }
  get quickItem(): ItemId | null {
    return quickItem(this.view.me);
  }
  piece(kind: StructureKind, done = true): Readonly<Structure> | null {
    return this.memory.pieces().find((s) => s.kind === kind && s.done === done) ?? null;
  }
  burns(s: Readonly<Structure>): number {
    return Math.max(0, ((s.burns ?? 0) - this.view.tick) / TICK_RATE);
  }

  straight(from: Point, to: Point): boolean {
    return straight(this, from, to);
  }
  lineClear(from: Point, to: Point): boolean {
    return lineClear(this.sim, this.memory.area, from, to, 'walk');
  }

  /** The button on what it shows. Some things need a press of their own, so the thumb comes up first. */
  press(t: Target, why: string): Act {
    const own = t.verb === 'feed' || t.verb === 'cook' || t.verb === 'hang' || t.verb === 'store' || t.verb === 'sleep' || t.verb === 'read' || t.verb === 'talk' || t.verb === 'decide' || (t.verb === 'station' && STATIONS[t.station].press === true) || (t.verb === 'pickup' && t.drop.shed);
    const { act, pressed } = this.view.me;
    // It has come through the mouth of a cave with the thumb down. Nothing happens here before that has come up.
    if (pressed?.verb === 'moved') return { why };
    // What takes a press of its own happens by itself after that.
    if (own && act?.kind === 'work') return { why };
    return { why, action: !(own && this.held) };
  }

  toInput(act: Act | null): Input {
    this.held = act?.action ?? false;
    for (const c of act?.commands ?? []) if (c.type === 'place') this.laid.add(`${c.x},${c.y}`);
    const { x, y } = act?.move ?? { x: 0, y: 0 };
    // A stick goes no farther than to its rim. No minus zero: a written input has none, and it would come back as another.
    const far = Math.max(1, Math.hypot(x, y));
    return { move: { x: x / far + 0, y: y / far + 0 }, action: act?.action ?? false, dodge: act?.dodge ?? false, quick: act?.quick ?? false, commands: act?.commands ?? [], view: SCREEN.yaw };
  }
}
