import { BOT, CARRY, JUNK, LUXURY, OUTDONE } from '../data/bot.ts';
import { GEAR } from '../data/gear.ts';
import { ITEMS, WATER, type ItemId } from '../data/items.ts';
import { NODES } from '../data/nodes.ts';
import { RECIPES, RECIPE_IDS, type RecipeId, type Station } from '../data/recipes.ts';
import { FIRE } from '../data/structures.ts';
import { HARVEST, PLAYER, TICK_RATE } from '../data/tuning.ts';
import type { Point } from '../sim/path.ts';
import { bestTool, type Target } from '../sim/systems/context.ts';
import { drinksIn, fits, mostDrinks, secondsLeft } from '../sim/pack.ts';
import { staysThere } from '../sim/systems/capture.ts';
import type { Drop, LostPack, Structure } from '../sim/types.ts';
import { FAR, type Flood, type KnownNode } from './memory.ts';
import type { Act, Mind } from './mind.ts';
import { middle, standBeside, standClear } from './places.ts';
import { isBeast } from './view.ts';

/** How the bot gets things done: walking up to something, gathering, making. Each function says what to do in this tick, or null when there is nothing left to do or no way to do it. */

type Is = (t: Target) => boolean;

/** Whether it has something that does all that this does, and better. */
export const outdone = (m: Mind, item: ItemId): boolean => OUTDONE[item] !== undefined && m.have(OUTDONE[item]) > 0;

/** Whether it would pick this up on the way. What it needs right now may take the last place in the bag, anything else must leave one free. */
export function wants(m: Mind, item: ItemId): boolean {
  if (!fits(m.view.me, item) || outdone(m, item)) return false;
  const needs = m.needs(item);
  return m.have(item) < (CARRY[item] ?? (needs ? ITEMS[item].stack : ITEMS[item].kind === 'resource' ? 0 : 1)) && (needs || m.freeStacks > 1 || m.have(item) % ITEMS[item].stack > 0);
}

/** Something useful within reach that is done in a moment. */
function byTheWay(m: Mind, t: Target | null): boolean {
  if (!t || t.obstacle || t.noted) return false;
  if (t.verb === 'pickup') return !t.drop.shed && wants(m, t.drop.item);
  return (t.verb === 'gather' || t.verb === 'open') && NODES[t.kind].drops.some((d) => wants(m, d.item));
}

/** The place in the bag of the stack that it misses least, or null. First what is more than it can use, however good it is, then what is easy to find again. */
export function spare(m: Mind): number | null {
  const { pack, weapon } = m.view.me;
  // The second axe of two, from the bag of somebody who has died: the one that will not last as long.
  const twice = pack.findIndex((s, i) => ITEMS[s.item].stack === 1 && pack.some((o, k) => k !== i && o.item === s.item && (secondsLeft(o) > secondsLeft(s) || (secondsLeft(o) === secondsLeft(s) && k < i))));
  if (twice >= 0) return twice;
  const smallest = (id: ItemId) => pack.reduce((best, s, i) => (s.item === id && (best < 0 || s.n < pack[best]!.n) ? i : best), -1);
  const extra = pack.find(({ item }) => item !== weapon && outdone(m, item))?.item ?? pack.find(({ item }) => CARRY[item] && m.have(item) - pack[smallest(item)]!.n >= CARRY[item])?.item;
  const junk = JUNK.filter((id) => id !== weapon && m.have(id) > 0);
  const luxury = LUXURY.find((id) => m.have(id) > 0 && !m.needs(id));
  // If it has a use for all of it, then what it has not thought of for the longest time.
  const item = extra ?? junk.find((id) => !m.needs(id)) ?? luxury ?? junk.filter((id) => m.sinceNeeded(id) > 1).sort((a, b) => m.sinceNeeded(b) - m.sinceNeeded(a))[0];
  return item ? smallest(item) : null;
}

/** Throws that away. */
export function makeRoom(m: Mind): Act | null {
  const from = spare(m);
  if (from === null) return null;
  const { item, n } = m.view.me.pack[from]!;
  return { why: `drops ${item}`, commands: [{ type: 'drop', item, count: n }] };
}

/** Whether a heap has key gear that it needs. */
export const holdsKey = (m: Mind, heap: Readonly<LostPack>): boolean => heap.pack.some(({ item }) => m.misses(item));

/**
 * Whether it can get anything out of a heap: what fits into the bag as it is, or key gear, for which it throws something else away. Without that the first thing of a heap went into the last place of a full bag,
 * and the mask under it was left behind and forgotten, and with it the Choir and the whole story (#217).
 */
export const worthIt = (m: Mind, heap: Readonly<LostPack>): boolean => !staysThere(m.view.me, heap) || (holdsKey(m, heap) && spare(m) !== null);

/** Throws something away for the key gear in a heap that it stands beside and that nothing of fits. Null if there is no such heap. */
export function roomForKey(m: Mind): Act | null {
  const { me, packs } = m.view;
  const heap = packs.find((k) => staysThere(me, k) && holdsKey(m, k) && Math.hypot(k.x - me.x, k.y - me.y) < BOT.fell);
  return heap ? makeRoom(m) : null;
}

/** Walks up to something and holds the button on it. After too long, or if nothing comes of it, the place is left alone for a while. */
export function workAt(m: Mind, key: string, at: Point, is: Is, why: string, near = 1): Act | null {
  const { view: v, memory } = m;
  if (memory.avoided(key)) return null;
  if (m.errand?.key !== key) m.errand = { key, since: v.tick, there: null, at };
  const { errand } = m;
  const t = v.target;
  if (t && !t.obstacle && !t.noted && is(t)) {
    errand.there = null;
    return m.press(t, why);
  }
  if (byTheWay(m, t)) return m.press(t!, `${t!.verb} by the way`);
  if (Math.hypot(at.x - v.me.x, at.y - v.me.y) < 2.4) {
    errand.there ??= v.tick;
    // Something that lies there, or water that waits, has the button before the work has. The quickest way past it is to take it. What it threw away itself is never before any work.
    if (t && !t.obstacle && ((t.verb === 'pickup' && !t.drop.shed) || t.verb === 'take')) return t.noted ? { why: 'waits for what is falling' } : m.press(t, `${t.verb}: it is in the way`);
    // So does an animal that stands there. It gives meat. Only a boar is better left alone: if it does not go, the bot does.
    if (t?.verb === 'attack' && 'kind' in t.foe && !isBeast(t.foe.kind)) return m.press(t, `hits the ${t.foe.kind}: it is in the way`);
    if (t?.obstacle === 'bagFull' && is(t)) {
      const act = makeRoom(m);
      if (act) return act;
    }
  }
  const late = v.tick - errand.since > BOT.errand * TICK_RATE || (errand.there !== null && v.tick - errand.there > BOT.fumbles * TICK_RATE);
  // A box is also offered before a plant. It goes around to the other side of that.
  const block = errand.there !== null && t && !t.obstacle && 'piece' in t && key.startsWith('node') ? t : null;
  const d = block ? Math.hypot(at.x - block.x, at.y - block.y) || 1 : 1;
  const move = late ? null : block ? m.legs.toward(`${key}, around`, { x: at.x + (at.x - block.x) / d, y: at.y + (at.y - block.y) / d }, 0) : m.legs.toward(key, at, near);
  if (move) return { why, move };
  m.say(`gives up: ${why} (${key})`);
  memory.avoid(key);
  m.errand = null;
  return null;
}

/** Goes to within `within` metres of a place. Null when it is there; `false` if there is no way. */
export function goNear(m: Mind, key: string, at: Point, within: number, why: string, hurry = false): Act | null | false {
  const { me: p } = m.view;
  if (Math.hypot(at.x - p.x, at.y - p.y) <= within) return null;
  if (m.memory.avoided(key)) return false;
  const move = m.legs.toward(key, at, within > 2 ? Math.floor(within / 1.5) : 1, { hurry });
  if (move) return { why, move };
  m.memory.avoid(key, 30);
  return false;
}

/** Seconds that a harvest takes with what is in the bag, or Infinity. */
function labour(m: Mind, n: KnownNode): number {
  const { harvest, hp } = NODES[n.kind];
  if (harvest === 'gather') return HARVEST.gatherTime;
  if (harvest === 'open') return HARVEST.openTime;
  if (harvest === 'force') return hp * HARVEST.swing;
  // A barrier gives nothing. It is cleared by whoever wants to get past it (`layers/escape.ts`).
  if (harvest !== 'chop' && harvest !== 'mine') return Infinity;
  const { power } = bestTool(m.view.me, harvest);
  return power ? Math.ceil(hp / power) * HARVEST.swing + HARVEST.woodDelay : Infinity;
}

/** What each thing that is wanted is worth, and how much of it can be used. */
export type Wish = Partial<Record<ItemId, { worth: number; most: number }>>;

/** The known thing that gives most for the time that it takes. */
function bestSource(m: Mind, wish: Wish, flood: Flood): { node: KnownNode | null; rate: number } {
  let best: KnownNode | null = null;
  let most = 0;
  for (const n of m.memory.standing()) {
    let gain = 0;
    for (const d of NODES[n.kind].drops) {
      const w = wish[d.item];
      if (w) gain += Math.min(w.most, ((d.min + d.max) / 2) * (d.chance ?? 1)) * w.worth;
    }
    if (!gain || m.memory.avoided(`node ${n.tile}`)) continue;
    const steps = m.memory.stepsTo(flood, n.x, n.y);
    if (steps === FAR) continue;
    const rate = gain / (steps / PLAYER.walkSpeed + labour(m, n) + 0.8);
    if (rate > most) [best, most] = [n, rate];
  }
  return { node: best, rate: most };
}

/**
 * What it has thrown away itself and has a use for again, if that is the quickest. It never gets it by walking over it, and whoever fells another tree beside their own wood
 * makes a noise for nothing.
 */
function thrownOut(m: Mind, wish: Wish, flood: Flood, rate: number): Readonly<Drop> | null {
  let best: Readonly<Drop> | null = null;
  for (const d of m.memory.thrown.values()) {
    const w = !d.delay && fits(m.view.me, d.item, d.wear) ? wish[d.item] : undefined;
    if (!w || m.memory.avoided(`drop ${d.id}`)) continue;
    const steps = m.memory.stepsTo(flood, d.x, d.y);
    const now = steps === FAR ? 0 : (Math.min(w.most, d.n) * w.worth) / (steps / PLAYER.walkSpeed + 0.8);
    if (now <= rate) continue;
    // Right between the bushes the button is always for one of those.
    if (standClear(m, d, [], flood)) [best, rate] = [d, now];
    else m.memory.avoid(`drop ${d.id}`);
  }
  return best;
}

/** Fetches things that lie or grow somewhere. Null if it knows of no place. */
export function gather(m: Mind, wish: Wish, why: string): Act | null {
  const { view: v, memory } = m;
  const names = Object.keys(wish).join(' ');
  // Several goals may look for different things in the same tick. What has not been found is not looked for again at once: the search is a long one.
  if (memory.avoided(`find ${names}`)) return null;
  // With a full bag that it can spare nothing of, it would fell one tree after the other and leave all the wood there.
  if (!(Object.keys(wish) as ItemId[]).some((item) => fits(v.me, item)) && spare(m) === null) return null;
  if (m.seek?.names !== names || v.tick >= m.seek.until || !('drop' in m.seek ? lies(m, m.seek.drop) : stands(m, m.seek.node))) {
    const flood = memory.flood(v.me);
    const { node, rate } = bestSource(m, wish, flood);
    const own = thrownOut(m, wish, flood, rate);
    if (!node && !own) {
      memory.avoid(`find ${names}`, 2);
      return null;
    }
    m.seek = { names, ...(own ? { drop: own.id } : { node: node! }), until: v.tick + 12 * TICK_RATE };
    m.pause = v.tick + Math.round(m.style.dawdle * m.rng.range(0.5, 1.5) * TICK_RATE);
  }
  const { seek } = m;
  if (v.tick < m.pause) return byTheWay(m, v.target) ? m.press(v.target!, 'by the way') : { why: `${why}: looks around` };
  const act = 'drop' in seek
    ? takeBack(m, memory.thrown.get(seek.drop)!, wish, why)
    : workAt(m, `node ${seek.node.tile}`, seek.node, (t) => 'node' in t && NODES[t.kind].drops.some((d) => wish[d.item]), `${why}: ${seek.node.kind}`);
  if (!act) m.seek = null;
  return act;
}
const stands = (m: Mind, n: KnownNode) => m.memory.nodes.get(n.tile)?.gone === undefined || [...m.memory.standing()].includes(m.memory.nodes.get(n.tile)!);

/** Whether something that it threw out is still there, as far as it knows, and has room in the bag. */
function lies(m: Mind, id: number): boolean {
  const d = m.memory.thrown.get(id);
  return d !== undefined && fits(m.view.me, d.item, d.wear);
}

/** Presses for something that it has thrown out, from where nothing else has the button. Another pile of what it looks for does as well. */
function takeBack(m: Mind, d: Readonly<Drop>, wish: Wish, why: string): Act | null {
  const key = `drop ${d.id}`;
  const act = fromSide(m, key, d, (tried) => standClear(m, d, tried), (t) => t.verb === 'pickup' && t.drop.shed === true && wish[t.drop.item] !== undefined, `${why}: takes back ${d.item}`);
  if (act && (m.side!.at || !act.move)) return act;
  // No side is left, or it took too long. On top of it the button would be for something else as well. Another time it looks for a place anew.
  m.memory.avoid(key);
  m.side = null;
  return null;
}

/** Draws water until there are n. */
function drawWater(m: Mind, why: string): Act | null {
  const { memory, view: v } = m;
  // With a full bag that it can spare nothing of, it would stand at one bank after the other.
  if (!fits(v.me, WATER.item) && spare(m) === null) return null;
  if (m.well === null || memory.avoided(`water ${m.well}`)) {
    const flood = memory.flood(v.me);
    let least = FAR;
    m.well = null;
    for (const tile of memory.fresh) {
      if (memory.avoided(`water ${tile}`)) continue;
      const d = memory.stepsTo(flood, tile % memory.area.w, Math.floor(tile / memory.area.w));
      if (d < least) [m.well, least] = [tile, d];
    }
  }
  if (m.well === null) return null;
  const at = { x: (m.well % memory.area.w) + 0.5, y: Math.floor(m.well / memory.area.w) + 0.5 };
  return workAt(m, `water ${m.well}`, at, (t) => t.verb === 'fill', why);
}

/** Things that wait in the boxes of the camp. */
function fromBox(m: Mind, item: ItemId, n: number): Act | null {
  // No more than it means to carry. What is above that goes back into the box, and it would take it out again, for ever.
  n = Math.min(n, (CARRY[item] ?? Infinity) - m.have(item));
  if (n <= 0) return null;
  const box = m.memory.boxes().find((s) => s.box!.some((o) => o.item === item) && !m.memory.avoided(`box ${s.id}`));
  if (!box || !fits(m.view.me, item)) return null;
  const at = middle(box);
  // What it takes to finish is worth any way.
  if (!ITEMS[item].required && Math.hypot(at.x - m.view.me.x, at.y - m.view.me.y) > 40) return null;
  const go = goNear(m, `box ${box.id}`, at, 2.8, `goes to the box for ${item}`);
  if (go === false) return null;
  return go ?? { why: `takes ${item} from the box`, commands: [{ type: 'fetch', id: box.id, from: box.box!.findIndex((o) => o.item === item), n }] };
}

const makerOf = (item: ItemId): RecipeId | null => RECIPE_IDS.find((r) => RECIPES[r].makes === item) ?? null;

/** Remembers that it has a use for something, and for all that goes into it if there is not enough of it yet. */
function keep(m: Mind, item: ItemId, n: number): void {
  m.need(item);
  const id = m.have(item) < n ? makerOf(item) : null;
  if (id) for (const { item: part, need } of m.recipe(id).needs) keep(m, part, need);
}

/** How many more of a drink it could have. What it is made from is carried already, and only turns into it. */
function roomForDrinks(m: Mind, item: ItemId): number {
  const { me } = m.view;
  const id = makerOf(item);
  const made = id ? (Object.keys(RECIPES[id].needs) as ItemId[]).filter((part) => GEAR.drinks.has(part)).reduce((k, part) => k + m.have(part), 0) : 0;
  return Math.max(0, mostDrinks(me) - drinksIn(me.pack)) + made;
}

/** Sees to it that there are n of something in the bag, with everything that goes into it. Null when they are, or when it does not know how. Then `m.lacks` says what it could not find. */
export function obtain(m: Mind, item: ItemId, n: number, why: string): Act | null {
  const have = m.have(item);
  if (GEAR.drinks.has(item)) n = Math.min(n, have + roomForDrinks(m, item));
  if (have >= n) {
    // Also what it has got already. With a full bag it would throw that out on the way to where it is used, or put it back into the box, and fetch it again, for ever.
    m.need(item);
    return null;
  }
  keep(m, item, n);
  const box = fromBox(m, item, n - have);
  if (box) return box;
  if (item === WATER.item) return drawWater(m, `${why}: water`) ?? lacking(m, item);
  const id = makerOf(item);
  if (!id) return gather(m, { [item]: { worth: 1, most: n - have } }, why) ?? lacking(m, item);
  const recipe = m.recipe(id);
  const times = Math.ceil((n - have) / recipe.recipe.n);
  for (const { item: part, need } of recipe.needs) {
    // All that is short of, but no more than the bag takes in one go.
    const act = obtain(m, part, Math.min(need * times, ITEMS[part].stack), `${why}, ${item}`);
    if (act) return act;
    if (m.have(part) < need) return null;
  }
  // With no place in the bag for it there is nothing to go there for. It would turn round at the bench, and again a step farther off, for ever.
  if (recipe.station && !recipe.near) return recipe.full ? null : toStation(m, recipe.station, `${why}, ${item}`);
  if (recipe.ready) return { why: `makes ${item}`, commands: [{ type: 'craft', recipe: id }] };
  return null;
}

/** Notes what it cannot find, so that the search for new places can begin. */
function lacking(m: Mind, item: ItemId): null {
  m.lacks = item;
  return null;
}

/** Goes where a recipe can be made, and lights the fire there if it is out. */
export function toStation(m: Mind, kind: Station, why: string): Act | null {
  const piece = m.piece(kind === 'fire' ? 'campfire' : kind);
  if (!piece) return null;
  if (kind === 'fire' && m.burns(piece) < 5) return feed(m, piece, why);
  const go = goNear(m, `station ${piece.id}`, middle(piece), 2.3, `${why}: goes to the ${kind}`);
  return go || null;
}

/**
 * The same as `workAt`, from a place that `find` picks because nothing else is in reach of the hand there: the button may offer that one instead. It changes sides if it does.
 * Null from `find` means that there is no such place left.
 */
function fromSide(m: Mind, key: string, middle: Point, find: (tried: readonly Point[]) => Point | null, mine: Is, why: string): Act | null {
  const { me: p, tick } = m.view;
  if (m.side?.key !== key) m.side = { key, at: find([]), since: null, tried: [] };
  const { side } = m;
  if (!side.at) return workAt(m, key, middle, mine, why);
  const there = Math.hypot(side.at.x - p.x, side.at.y - p.y) < BOT.spot;
  if (there) side.since ??= tick;
  if (side.since !== null && tick - side.since > TICK_RATE && !p.act) {
    side.tried.push(side.at);
    side.at = find(side.tried);
    side.since = null;
  }
  const t = m.view.target;
  if (t && mine(t)) side.since = null;
  // On the spot it waits for what the button offers.
  else if (there && side.at && (t?.verb !== 'pickup' || t.drop.shed)) return { why };
  return workAt(m, key, side.at ?? middle, mine, why, 0);
}

/** `workAt` for something that was built. It stands on the side where no other piece is in reach of the hand. */
export function workOn(m: Mind, what: string, s: Readonly<Structure>, is: Is, why: string): Act | null {
  return fromSide(m, `${what} ${s.id}`, middle(s), (tried) => standBeside(m, s, tried), (t) => 'piece' in t && t.piece.id === s.id && is(t), why);
}

/** While there is something to cook, the button at a good fire is for that. Then the wood goes in from the page behind it, as a person would do it. */
export function feed(m: Mind, fire: Readonly<Structure>, why: string): Act | null {
  const t = m.view.target;
  if (t?.verb === 'cook' && t.piece.id === fire.id && m.have(FIRE.fuel) && m.burns(fire) <= FIRE.burns * (FIRE.holds - 1)) return { why: `${why}: feeds the fire`, commands: [{ type: 'feed', id: fire.id }] };
  return obtain(m, 'wood', 1, `${why}: fuel`) ?? workOn(m, 'feed', fire, (t) => t.verb === 'feed', `${why}: feeds the fire`);
}
