import { DIFFICULTIES } from '../../data/difficulty.ts';
import { SIGNAL } from '../../data/signal.ts';
import { ITEMS, type ItemId } from '../../data/items.ts';
import { RECIPES } from '../../data/recipes.ts';
import { has, move, overflow, remove } from '../pack.ts';
import type { Sim } from '../sim.ts';
import type { Command, Input, SimEvent } from '../types.ts';
import { dismantle, isKind, mend, place, stoke, transfer } from './build.ts';
import { isFinal, swap } from './capture.ts';
import { craft } from './crafting.ts';
import { shed } from './drops.ts';
import { isAway } from './after.ts';
import { choose, seek, stepAway } from './ending.ts';
import { noteNoises } from './noise.ts';
import { report } from './puzzles.ts';
import { pull, relieve } from './sump.ts';
import { ring } from './supper.ts';
import { relocate } from './relocate.ts';
import { signalIn } from './signal.ts';
import { nextSurvivor } from './survivors.ts';
import { tooWet } from './weather.ts';

/** Applies menu actions. Anything impossible is ignored: the UI may be a frame out of date, so nothing that it sends is trusted. */
export function runCommands(sim: Sim, input: Pick<Input, 'commands'>): void {
  // It belongs to the world and not to whoever is in it, so it works whatever has become of them.
  for (const c of input.commands as (Command | null | undefined)[]) if (c?.type === 'difficulty' && DIFFICULTIES.includes(c.to)) sim.state.difficulty = c.to;
  if (sim.state.player.defeated) {
    if (isFinal(sim) && input.commands.some((c) => c?.type === 'next')) nextSurvivor(sim);
    return;
  }
  if (isAway(sim)) return stepAway(sim, input);
  for (const c of input.commands as (Command | null | undefined)[]) if (c) run(sim, c);
  settle(sim);
}

/**
 * Carries out menu actions while the game is paused, so that the bag answers at once and no time passes for it. The same as if they had come with
 * the next tick. Returns what happened, because the next tick clears the events.
 */
export function applyNow(sim: Sim, commands: Command[]): SimEvent[] {
  sim.events = [];
  runCommands(sim, { commands });
  noteNoises(sim);
  return sim.events;
}

function run(sim: Sim, c: Command): void {
  const p = sim.state.player;
  // What names an item has to be about one that exists and is carried. Null empties the hand or the quick button.
  const carried = (item: ItemId) => Object.hasOwn(ITEMS, item) && has(p.pack, item);
  switch (c.type) {
    case 'equip':
      if (c.item === 'torch' && p.weapon !== 'torch' && carried('torch') && tooWet(sim)) sim.emit({ type: 'refused', why: 'tooWet' });
      else if (c.item === null || (carried(c.item) && ITEMS[c.item].tool?.damage)) p.weapon = c.item;
      break;
    case 'report':
      if (Array.isArray(c.count)) report(sim, c.count);
      break;
    case 'ring':
      if (Array.isArray(c.rhythm)) ring(sim, c.rhythm);
      break;
    case 'pull':
      pull(sim, c.lever);
      break;
    case 'relieve':
      relieve(sim, c.who);
      break;
    case 'setQuick':
      if (c.item === null || (carried(c.item) && ITEMS[c.item].use)) p.quick = c.item;
      break;
    case 'use':
      // One that is already being used does not count again, or a double tap would cost two. Anything else waits its turn.
      if (carried(c.item) && ITEMS[c.item].use && !(p.act?.kind === 'use' && p.act.item === c.item)) p.wants = c.item;
      break;
    case 'drop':
      if (carried(c.item)) shed(sim, remove(p.pack, c.item, Math.floor(c.count)));
      break;
    case 'move':
      move(p.pack, c.from, c.to);
      break;
    case 'craft':
      if (Object.hasOwn(RECIPES, c.recipe)) craft(sim, c.recipe);
      break;
    case 'place':
      if (isKind(c.kind)) place(sim, c.kind, c.x, c.y, c.rot);
      break;
    case 'dismantle':
      dismantle(sim, c.id);
      break;
    case 'relocate':
      relocate(sim, c.id, c.x, c.y, c.rot);
      break;
    case 'mend':
      mend(sim, c.id);
      break;
    case 'feed':
      stoke(sim, c.id);
      break;
    case 'stash':
      store(sim, c.id, c.from, c.n, 'in');
      break;
    case 'fetch':
      store(sim, c.id, c.from, c.n, 'out');
      break;
    case 'noted':
      sim.state.story.noted = sim.state.known.clues.length;
      // They have read the goal, which says that the signal leads there. Now it does.
      signalIn(sim, SIGNAL.asked);
      break;
    case 'choose':
      choose(sim, c.end);
      break;
    case 'seek':
      seek(sim);
      break;
  }
}

/** What lies in a heap is moved like what is in a box. Heaps and pieces are counted together, so a number is only ever one of the two. */
function store(sim: Sim, id: number, from: number, n: number | undefined, way: 'in' | 'out'): void {
  const heap = sim.state.packs.find((k) => k.id === id);
  if (heap) swap(sim, heap, from, n, way);
  else transfer(sim, id, from, n, way);
}

/**
 * Makes the hands and the bag agree with what is still carried, whatever took something away: a command, a burned-out torch, or later a thief
 * or a defeat. Runs before the player acts, so nothing is ever swung, eaten or worn that is not there.
 */
export function settle(sim: Sim): void {
  const p = sim.state.player;
  // First, because what falls out of a bag that got smaller may be what the hand holds.
  const extra = overflow(p);
  if (extra.length) shed(sim, extra, false);
  if (p.weapon && !has(p.pack, p.weapon)) p.weapon = null;
  const held = p.act?.kind === 'attack' ? p.act.weapon : p.act?.kind === 'use' ? p.act.item : null;
  if (held && !has(p.pack, held)) p.act = null;
}
