import { KEPT } from '../../data/enemies.ts';
import { ITEMS } from '../../data/items.ts';
import { RUIN } from '../../data/ruins.ts';
import { STRUCTURES } from '../../data/structures.ts';
import { TICK_RATE } from '../../data/tuning.ts';
import { Rng } from '../rng.ts';
import type { Sim } from '../sim.ts';
import type { Drop, Fallen, Kept, Stack, Structure } from '../types.ts';
import { regionAt } from '../world/area.ts';
import { getArea, mouthOf } from '../world/world.ts';
import { room, sendOff, spawnKept } from './keptArrive.ts';
import { homeFrom } from './home.ts';
import { layJournals } from './remains.ts';
import { backToSource } from './required.ts';
import { gapTo, middleOf } from './structures.ts';

/**
 * What becomes of a base when its owner has died (GAME_DESIGN section 7). All of it happens in the tick in which the next one comes ashore, while the page of the death is still over the
 * picture: so nobody ever sees a camp turn into a ruin, or a ruin into a grave marker, however near to it the sea puts them down.
 */

/** Dice of their own for each ruin, by the game and the survivor. What is left does not depend on what else happens in that moment, and nothing else on this. */
const dice = (seed: number, nth: number): Rng => Rng.seeded(seed ^ Math.imul(nth, 0x6c8e9cf5) ^ 0x7b1d);

const isNeeded = (o: Stack): boolean => ITEMS[o.item].required === true;

/** Half of the stacks of a box, whichever they are, but at least so many. What is needed to finish is not looted, and does not count. */
function loot(rng: Rng, box: Stack[], least = 0): Stack[] {
  const left = box.filter((o) => !isNeeded(o));
  const half = left.length * RUIN.stacks;
  for (let n = Math.max(least, Math.floor(half) + (rng.chance(half % 1) ? 1 : 0)); left.length > n; ) left.splice(rng.int(0, left.length - 1), 1);
  return box.filter((o) => isNeeded(o) || left.includes(o));
}

/**
 * The packs that somebody has opened are looted like boxes when the living one dies, or they would be a safer store than those. One that nobody has touched is still tied up, and stays as it is. So does
 * the one that is about to be thrown down. Something is always left, because the page about the end may just have said that a bag lies there.
 */
export function lootPacks(sim: Sim): void {
  const { packs, player, seed } = sim.state;
  const rng = dice(~seed, player.nth);
  for (const k of packs) if (k.opened) k.pack = loot(rng, k.pack, 1);
}

/**
 * Makes a ruin of everything that belongs to the one who has just died: all that stands and is not a ruin already, wherever it is. What was only marked out goes. `mine` says which pieces
 * they are for somebody who died long ago (`makeUp`). Of the journal this only says where it ought to lie; `rescue` finds the spot that can be got to.
 */
export function leaveRuin(sim: Sim, f: Fallen, mine: (s: Structure) => boolean = (s) => s.ruin === undefined): void {
  const s = sim.state;
  const rng = dice(s.seed, f.nth);
  const all = s.structures.filter(mine);
  const stood = all.filter((o) => o.done);
  // Two things or one are no base to the Kept, but they are what is left of somebody.
  const home = homeFrom(stood, 1);
  f.dwellers = [];
  f.left = home && 'ruin';
  f.home = home && {
    area: home.area, x: home.x, y: home.y, r: home.r, region: regionAt(getArea(home.area), home.x, home.y),
    kinds: [...new Set(stood.filter((o) => o.area === home.area && Math.hypot(middleOf(o).x - home.x, middleOf(o).y - home.y) <= home.r + 1e-6).map((o) => o.kind))],
  };
  f.journal = { area: home?.area ?? f.area, x: home?.x ?? f.x, y: home?.y ?? f.y, read: false };

  const gone = new Set<Structure>(all.filter((o) => !o.done));
  for (const o of stood) {
    const falls = rng.chance(RUIN.falls);
    const health = rng.range(RUIN.health[0], RUIN.health[1]);
    const box = o.box && loot(rng, o.box);
    if (falls) {
      gone.add(o);
      for (const { item, n, wear } of box?.filter(isNeeded) ?? []) s.drops.push({ id: sim.id(), area: o.area, ...middleOf(o), item, n, delay: 0, ...(wear === undefined ? {} : { wear }) } satisfies Drop);
      continue;
    }
    // The fire is cold, nothing hangs to dry, and the traps have rusted open.
    for (const k of ['burns', 'hung', 'water', 'since', 'next', 'caught', 'ready', 'taken'] as const) delete o[k];
    Object.assign(o, { ruin: f.nth, hp: STRUCTURES[o.kind].hp * health, ...(box && { box }) });
  }
  s.structures = s.structures.filter((o) => !gone.has(o));
  // Nor does anybody see a fresh footprint among the moss.
  if (home) s.traces = s.traces.filter((t) => t.area !== home.area || Math.hypot(t.x - home.x, t.y - home.y) > home.r + RUIN.about);
  sim.base.refresh();
  if (home && rng.chance(RUIN.lived)) f.dwellers = [...rng.pick(RUIN.dwellers)];
  fadeOldest(sim);
}

/** Nothing is left of the oldest ones but a marker, where the journal has been lying. */
function fadeOldest(sim: Sim): void {
  const ruins = sim.state.fallen.filter((o) => o.left === 'ruin');
  for (const f of ruins.slice(0, Math.max(0, ruins.length - RUIN.most))) fade(sim, f);
}

/** Takes away all that stands of a ruin, and whoever lives there. What is needed to finish and was in there is back where it came from. */
export function fade(sim: Sim, f: Fallen): void {
  const s = sim.state;
  if (f.left !== 'ruin') return;
  const pieces = s.structures.filter((o) => o.ruin === f.nth);
  s.structures = s.structures.filter((o) => o.ruin !== f.nth);
  for (const o of pieces.flatMap((k) => k.box ?? [])) if (isNeeded(o)) backToSource(sim, o.item);
  f.left = 'grave';
  f.dwellers = [];
  if (f.home) sendOff(sim, f.home.area, (k) => k.ruin === f.nth);
  sim.base.refresh();
}

/** The button has been pressed at a journal. From then on it is known where that survivor lies. */
export function openJournal(sim: Sim, f: Fallen): void {
  const first = !f.journal.read;
  f.journal.read = true;
  sim.emit({ type: 'read', nth: f.nth, first, x: f.journal.x, y: f.journal.y });
}

/** The ruins that the player can come to. */
const here = (sim: Sim) => sim.state.fallen.filter((o) => o.left === 'ruin' && o.home?.area === sim.state.player.area);

/** Whether the player has made this place their own. Then nobody else lives there any more, whoever has done so before. */
function isTaken(sim: Sim, f: Fallen): boolean {
  const { home } = sim;
  return home !== null && home.area === f.home!.area && Math.hypot(home.x - f.home!.x, home.y - f.home!.y) < home.r + f.home!.r;
}

/** Puts those who live in a ruin there, long before the player can see it. Whoever has been driven out or killed is not on the list any more. */
function settleIn(sim: Sim, f: Fallen): void {
  const { attention: { raid }, kept, player: p, quiet, structures, tick, visits } = sim.state;
  const { x, y, r } = f.home!;
  const away = Math.hypot(p.x - x, p.y - y);
  // Nobody new comes to the shore either while somebody finds their feet there, and in a raid there are enough of them.
  if (!f.dwellers.length || !visits || tick < quiet || away > RUIN.comes[1] || (raid?.group && !raid.over) || isTaken(sim, f) || !structures.some((o) => o.ruin === f.nth)) return;
  const missing = [...f.dwellers];
  for (const k of kept) if (k.ruin === f.nth && missing.includes(k.type)) missing.splice(missing.indexOf(k.type), 1);
  for (const type of missing) {
    for (let i = 0; i < 40; i++) {
      const way = sim.rng.range(-Math.PI, Math.PI);
      const far = sim.rng.range(0, Math.min(RUIN.posts, Math.max(2, r)));
      const at = room(sim, x + Math.cos(way) * far, y + Math.sin(way) * far, KEPT[type].radius);
      if (!at || Math.hypot(at.x - p.x, at.y - p.y) < RUIN.comes[0] || sim.state.kept.some((k) => k.area === p.area && Math.hypot(k.x - at.x, k.y - at.y) < RUIN.apart)) continue;
      // Not where what is left of the walls would keep them in.
      if (!sim.paths.shutOff(sim.area, at, p) && !sim.paths.mayReach(sim.area, at, p, { near: 1 })) continue;
      const k = spawnKept(sim, type, at.x, at.y);
      Object.assign(k, { mode: 'guard', post: { ...at }, facing: way, ruin: f.nth });
      break;
    }
  }
}

const OUT: ReadonlySet<Kept['mode']> = new Set(['down', 'flee']);

/** Comes after everything that the Kept do. */
export function stepRuins(sim: Sim): void {
  const { fallen, kept, player: p, tick } = sim.state;
  for (const k of kept) {
    if (k.ruin === undefined || !OUT.has(k.mode)) continue;
    // Beaten or driven off: the ruin is not its home any more, so it does not go back there, and is not there again.
    const f = fallen.find((o) => o.nth === k.ruin);
    const i = f?.dwellers.indexOf(k.type) ?? -1;
    if (i >= 0) f!.dwellers.splice(i, 1);
    delete k.ruin;
    delete k.post;
  }
  // As soon as somebody comes near enough, one of them can be heard, and from then on now and then.
  const comes = (k: Kept) => Math.hypot(k.x - p.x, k.y - p.y) < RUIN.heard && Math.hypot(k.x - p.prevX, k.y - p.prevY) >= RUIN.heard;
  const speaks = kept.find((k) => k.ruin !== undefined && k.area === p.area && k.mode === 'guard' && !k.bold && comes(k));
  if (speaks) sim.emit({ type: 'keptSignal', id: speaks.id, x: speaks.x, y: speaks.y, about: 'scout' });
  if (tick % (TICK_RATE / 5)) return;
  for (const f of here(sim)) {
    if (tick % TICK_RATE === 0) settleIn(sim, f);
    const { x, y, r } = f.home!;
    if (!p.deeds.ruins.includes(f.name) && Math.hypot(p.x - x, p.y - y) < r + RUIN.about && sim.state.structures.some((o) => o.ruin === f.nth && gapTo(o, p) < RUIN.about)) {
      p.deeds.ruins.push(f.name);
      sim.emit({ type: 'ruin', nth: f.nth, name: f.name, x, y });
    }
    if (tick % (RUIN.talks * TICK_RATE)) continue;
    const at = kept.filter((k) => k.ruin === f.nth && k.mode === 'guard' && !k.bold);
    const one = at[Math.floor(tick / (RUIN.talks * TICK_RATE)) % (at.length || 1)];
    if (one && Math.hypot(one.x - p.x, one.y - p.y) < RUIN.heard) sim.emit({ type: 'keptSignal', id: one.id, x: one.x, y: one.y, about: 'scout' });
  }
}

/** For a game from before there were ruins, in which `save.ts` has marked whose pieces they are. The game was closed all that time, so nobody sees it happen. The oldest first, as it would have been. */
export function makeUp(sim: Sim): void {
  const { fallen } = sim.state;
  for (const f of fallen) {
    const land = getArea(f.area).cave ? getArea(mouthOf(f.area).area) : getArea(f.area);
    f.shore = regionAt(land, f.ashore.x, f.ashore.y);
    f.region = land.id === f.area ? regionAt(land, f.x, f.y) : null;
    leaveRuin(sim, f, (s) => s.ruin === f.nth);
  }
  for (const id of new Set(fallen.map((o) => o.journal.area))) layJournals(sim, getArea(id));
}
