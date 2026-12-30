import type { ItemId } from '../../data/items.ts';
import { BOX, BUILD, COLLECTOR, FIRE, POLE, RACK, SNARE, STRUCTURES, USES, type StructureKind } from '../../data/structures.ts';
import { RECIPES } from '../../data/recipes.ts';
import { TICK_RATE } from '../../data/tuning.ts';
import { add, has, keepsOut, stow, take } from '../pack.ts';
import type { Sim } from '../sim.ts';
import type { Obstacle, Player, Stack, Structure, Turn, WorkVerb } from '../types.ts';
import { cookFirst } from './crafting.ts';
import { spill } from './drops.ts';
import { inFight } from './foes.ts';
import { armed, burning, canPlace, contents, dryOn, gapTo, isRuin, middleOf, pieceById, removePiece, settlePiece, waterIn } from './structures.ts';
import { sleep, sleepProblem } from './sleep.ts';
import { closeBox } from './theft.ts';
import { phase, untilDawn } from './time.ts';

/** What the player does with structures: by the button (`jobAt`, `work`) and by commands. */

/** One material after the other, in an order that keeps to the proportions of the cost at every point. */
export function materials(kind: StructureKind): ItemId[] {
  const { cost } = STRUCTURES[kind];
  return (Object.entries(cost) as [ItemId, number][])
    .flatMap(([item, n]) => Array.from({ length: n }, (_, i) => ({ item, at: (i + 0.5) / n })))
    .sort((a, b) => a.at - b.at)
    .map((o) => o.item);
}

export const isKind = (kind: unknown): kind is StructureKind => typeof kind === 'string' && Object.hasOwn(STRUCTURES, kind);

/** What a ghost still needs. */
export function missing(s: Structure): { item: ItemId; n: number }[] {
  return (Object.entries(STRUCTURES[s.kind].cost) as [ItemId, number][]).map(([item, n]) => ({ item, n: n - (s.put[item] ?? 0) })).filter((m) => m.n > 0);
}

/** The material that the next bit of repair takes. Over a whole repair that comes to the damaged part of the cost. */
function patchWith(s: Structure): ItemId {
  const all = materials(s.kind);
  return all[Math.min(all.length - 1, Math.floor((s.hp / STRUCTURES[s.kind].hp) * all.length))]!;
}

/** The health of a piece after one more bit of repair. */
function mended(s: Structure): number {
  const { hp } = STRUCTURES[s.kind];
  // What is left of a worn-out trap is no part of its health.
  const next = (USES[s.kind] && !armed(s) ? 0 : s.hp) + hp / materials(s.kind).length;
  // Adding thirds up again must not leave a sliver to repair.
  return hp - next < 1e-6 ? hp : next;
}

/** Everything that it would take to make a piece whole again. */
export function repairNeeds(s: Structure): { item: ItemId; n: number }[] {
  const out: { item: ItemId; n: number }[] = [];
  for (let at = s; at.done && at.hp < STRUCTURES[s.kind].hp; at = { ...at, hp: mended(at) }) {
    const item = patchWith(at);
    const known = out.find((o) => o.item === item);
    if (known) known.n++;
    else out.push({ item, n: 1 });
  }
  return out;
}

const seconds = (n: number) => Math.round(n * TICK_RATE);
/** How long a fire still burns, in ticks. */
export const fuelLeft = (sim: Sim, s: Structure) => Math.max(0, (s.burns ?? 0) - sim.state.tick);

/** Whether the player has what it takes to put some health back into a piece. */
export const canMend = (sim: Sim, s: Structure): boolean => s.done && s.hp < STRUCTURES[s.kind].hp && has(sim.state.player.pack, patchWith(s));

/** What the button can do at a piece. `item` is what goes in or comes out. */
export interface Job {
  /** Cooking is no work at the piece itself: the button only opens the page for it. */
  verb: WorkVerb | 'cook';
  item?: ItemId;
  obstacle?: Obstacle;
  /** Can wait until there is nothing else to do nearby. */
  idle?: true;
}

/** Everything that could be done at a piece right now, most pressing first. */
function jobs(sim: Sim, s: Structure): Job[] {
  const { pack } = sim.state.player;
  if (!s.done) {
    const wants = missing(s);
    const next = wants.find((m) => has(pack, m.item));
    return [next ? { verb: 'build', item: next.item } : { verb: 'build', item: wants[0]!.item, obstacle: 'noMaterial' }];
  }
  const out: Job[] = [];
  const put = (verb: WorkVerb, item: ItemId, more: Partial<Job> = {}) => out.push({ verb, item, ...more, ...(!has(pack, item) && { obstacle: 'noMaterial' }) });
  const get = (item: ItemId) => {
    const obstacle = keepsOut(sim.state.player, item);
    out.push({ verb: 'take', item, ...(obstacle && { obstacle }) });
  };

  // What is left in a box is there for whoever comes. Everything else has to be made whole first, and then it is theirs.
  if (isRuin(s)) {
    if (s.kind === 'storage') out.push({ verb: 'store' });
    // It can wait, and what grows between the walls goes first.
    put('repair', patchWith(s), { idle: true });
    return out;
  }
  if (s.kind === 'collector' && waterIn(s) > 0) get(COLLECTOR.item);
  if (s.kind === 'snare' && s.caught) get(SNARE.item);
  if (s.kind === 'dryingRack' && dryOn(sim, s) > 0) get(RACK.to);
  const left = fuelLeft(sim, s);
  if (s.kind === 'campfire' && left <= seconds(FIRE.low)) put('feed', FIRE.fuel);
  // By day it is not worth the wood, and a thumb that is held down would light one torch after the other.
  if (s.kind === 'standingTorch' && !burning(sim, s) && ['dusk', 'night'].includes(phase(sim))) put('feed', POLE.fuel);
  // Before any repair, or whoever carries wood could not get at their things. The box can be repaired from its screen.
  if (s.kind === 'storage') out.push({ verb: 'store' });
  if (s.hp < STRUCTURES[s.kind].hp) put('repair', patchWith(s));
  if (s.kind === 'dryingRack' && s.hung!.length < RACK.holds && has(pack, RACK.from)) put('hang', RACK.from);
  if (s.kind === 'shelter') {
    const why = sleepProblem(sim);
    // Before any repair as soon as it is possible, or a scratch would cost all the wood in the bag before one could lie down.
    if (why) out.push({ verb: 'sleep', obstacle: why });
    else out.unshift({ verb: 'sleep' });
  }
  if (s.kind === 'campfire' && left > 0 && !inFight(sim)) {
    const first = cookFirst(sim);
    if (first === 'full') out.push({ verb: 'cook', obstacle: 'bagFull', idle: true });
    else if (first) out.push({ verb: 'cook', item: RECIPES[first].makes, idle: true });
  }
  if (s.kind === 'campfire' && left > seconds(FIRE.low) && !fuelProblem(sim, s)) put('feed', FIRE.fuel, { idle: true });
  return out;
}

/** Why no wood can go into a campfire now, or null. */
export function fuelProblem(sim: Sim, s: Structure): 'enough' | 'noMaterial' | null {
  return fuelLeft(sim, s) > seconds(FIRE.burns * (FIRE.holds - 1)) ? 'enough' : has(sim.state.player.pack, FIRE.fuel) ? null : 'noMaterial';
}

/**
 * The one thing that the button offers at a piece, or null. What cannot be done is offered only if there is nothing else, to say why. Opening a box
 * takes a press of its own, so for one that is spent on something else a damaged box is there to be repaired. `pressed` is what the thumb went down for,
 * if it is still there. One that adds wood goes on with that, and only the next press is for cooking.
 */
export function jobAt(sim: Sim, s: Structure, pressed: Player['pressed'] = null): Job | null {
  const own = pressed?.id === s.id ? pressed.verb : null;
  const all = jobs(sim, s).filter((j) => !pressed || j.verb !== 'store' || own === 'store');
  const can = all.filter((j) => !j.obstacle);
  return (own === 'feed' && can.find((j) => j.verb === 'feed')) || (can[0] ?? all[0] ?? null);
}

/** Carries out what the button began. Nothing happens if it is not possible any more. */
export function work(sim: Sim, id: number, verb: WorkVerb): void {
  const s = pieceById(sim, id);
  // Whoever comes near in the meantime is a reason that `sleep` gives itself.
  const job = s && jobs(sim, s).find((j) => j.verb === verb && (!j.obstacle || verb === 'sleep'));
  if (!s || !job) return;
  const p = sim.state.player;
  const { tick } = sim.state;
  const { item } = job;
  switch (verb) {
    case 'build':
      take(p.pack, item!, 1);
      s.put[item!] = (s.put[item!] ?? 0) + 1;
      if (!missing(s).length) finish(sim, s);
      break;
    case 'repair':
      take(p.pack, item!, 1);
      s.hp = mended(s);
      if (isRuin(s) && s.hp >= STRUCTURES[s.kind].hp) reclaim(sim, s);
      break;
    case 'feed':
      take(p.pack, item!, 1);
      s.burns = s.kind === 'campfire' ? Math.max(tick, s.burns ?? 0) + seconds(FIRE.burns) : tick + seconds(untilDawn(sim));
      sim.base.refresh();
      break;
    case 'hang':
      take(p.pack, item!, 1);
      hang(sim, s);
      break;
    case 'take': {
      let n = 1;
      if (s.kind === 'collector') s.water = Math.max(0, s.water! - 1);
      else if (s.kind === 'dryingRack') s.hung!.splice(s.hung!.findIndex((t) => t <= tick), 1);
      else {
        n = SNARE.n;
        delete s.caught;
        s.next = tick + seconds(SNARE.every);
      }
      if (receive(sim, { item: item!, n }, p)) sim.emit({ type: 'spilled' });
      break;
    }
    case 'store': {
      const taken = closeBox(sim, s);
      sim.emit({ type: 'openBox', id, ...(taken && { taken }) });
      break;
    }
    case 'sleep':
      return sleep(sim, s);
  }
  sim.emit({ type: 'worked', verb, id, kind: s.kind, ...middleOf(s), done: verb === 'build' && s.done });
}

/** Puts one more piece of meat on a rack. The caller has taken it out of the bag. */
export function hang(sim: Sim, s: Structure): void {
  s.hung!.push(sim.state.tick + seconds(RACK.seconds));
}

/** The last material is in. */
function finish(sim: Sim, s: Structure): void {
  s.done = true;
  s.hp = STRUCTURES[s.kind].hp;
  begin(sim, s);
  sim.base.refresh();
  settlePiece(sim, s);
}

/** A piece of a ruin is whole again. It belongs to the one who has done that, and does its work as if it were new. */
function reclaim(sim: Sim, s: Structure): void {
  delete s.ruin;
  const { box } = s;
  begin(sim, s);
  if (box) s.box = box;
  // A gate has let everybody through until now, and somebody may be standing in it.
  if (s.kind === 'gate') s.solid = false;
  sim.base.refresh();
  settlePiece(sim, s);
  // Here and not in `stepDeeds`: a box is mended from its page, between two ticks.
  sim.state.player.deeds.mended++;
  sim.emit({ type: 'reclaimed', id: s.id, kind: s.kind, ...middleOf(s) });
}

/** Sets going whatever a piece does by itself. */
function begin(sim: Sim, s: Structure): void {
  const { tick } = sim.state;
  switch (s.kind) {
    case 'campfire':
      s.burns = tick + seconds(FIRE.burns * FIRE.first);
      break;
    case 'standingTorch':
      s.burns = tick + seconds(untilDawn(sim));
      break;
    case 'storage':
      s.box = [];
      break;
    case 'dryingRack':
      s.hung = [];
      break;
    case 'collector':
      s.water = 0;
      s.since = tick;
      break;
    case 'snare':
      s.next = tick + seconds(SNARE.every);
      break;
    default:
  }
}

/** Into the bag, and on the ground at a place whatever does not fit. Returns whether anything had to stay there. */
function receive(sim: Sim, s: Stack, at: { x: number; y: number }): boolean {
  const p = sim.state.player;
  const left = stow(p, s.item, s.n, s.wear);
  if (left < s.n) sim.emit({ type: 'pickup', item: s.item, n: s.n - left, x: at.x, y: at.y });
  if (left) spill(sim, p.area, at.x, at.y, s.item, left, undefined, s.wear);
  return left > 0;
}

/** Marks a piece out on the ground. It costs nothing until something is built. */
export function place(sim: Sim, kind: StructureKind, x: number, y: number, rot: Turn): Structure | null {
  if (!Number.isInteger(x) || !Number.isInteger(y) || ![0, 1, 2, 3].includes(rot) || canPlace(sim, kind, x, y, rot)) return null;
  const s: Structure = { id: sim.id(), kind, area: sim.area.id, x, y, rot, put: {}, done: false, hp: 0, solid: false };
  sim.state.structures.push(s);
  sim.base.refresh();
  sim.emit({ type: 'placed', id: s.id, kind, ...middleOf(s) });
  return s;
}

/** What taking a piece down gives back, besides what is in it: half of a finished one, and all that has gone into one that is not. */
export function salvage(s: Structure): Stack[] {
  const all = s.done ? STRUCTURES[s.kind].cost : s.put;
  return (Object.entries(all) as [ItemId, number][]).map(([item, n]) => ({ item, n: s.done ? Math.floor(n * BUILD.back) : n })).filter((o) => o.n > 0);
}

const within = (sim: Sim, s: Structure | null, reach: number): s is Structure => s !== null && s.area === sim.state.player.area && gapTo(s, sim.state.player) <= reach;

/** Takes a piece down. Nothing that was in it is lost: what the bag cannot hold lies where the piece stood. */
export function dismantle(sim: Sim, id: number): boolean {
  const s = pieceById(sim, id);
  if (!within(sim, s, BUILD.placeReach)) return false;
  const back = [...contents(sim, s), ...salvage(s)];
  removePiece(sim, s, false);
  // Once for all of it: a full box may hold sixteen stacks.
  if (back.filter((o) => receive(sim, o, middleOf(s))).length) sim.emit({ type: 'spilled' });
  return true;
}

/** One bit of repair at a piece that is near enough, as the button does it. */
export function mend(sim: Sim, id: number): void {
  if (within(sim, pieceById(sim, id), BUILD.placeReach)) work(sim, id, 'repair');
}

/** One piece of wood for a fire that is near enough, as the button does it. */
export function stoke(sim: Sim, id: number): void {
  if (within(sim, pieceById(sim, id), BUILD.placeReach)) work(sim, id, 'feed');
}

/** Moves up to n from one place of the bag into a box, or from the box into the bag. What does not fit stays where it was. */
export function transfer(sim: Sim, id: number, from: number, n: number | undefined, way: 'in' | 'out'): void {
  const p = sim.state.player;
  const s = pieceById(sim, id);
  if (!within(sim, s, BUILD.placeReach) || !s.box || !Number.isInteger(from)) return;
  const source = way === 'in' ? p.pack : s.box;
  const stack = source[from];
  const most = Math.min(stack?.n ?? 0, Math.floor(n ?? Infinity));
  // Also turns away what is not a number.
  if (!stack || !(most > 0)) return;
  const left = way === 'in' ? add(s.box, BOX, stack.item, most, stack.wear) : stow(p, stack.item, most, stack.wear);
  stack.n -= most - left;
  if (!stack.n) source.splice(source.indexOf(stack), 1);
}
