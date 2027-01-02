import { Bot } from '../../src/bot/bot.ts';
import { wrongWith } from '../../src/bot/check.ts';
import { GOALS } from '../../src/bot/layers/goals.ts';
import type { Layer } from '../../src/bot/mind.ts';
import type { StyleId } from '../../src/data/bot.ts';
import type { Difficulty } from '../../src/data/difficulty.ts';
import { TIME } from '../../src/data/light.ts';
import type { ItemId } from '../../src/data/items.ts';
import type { CaveId, PlaceId } from '../../src/data/places.ts';
import { STATIONS } from '../../src/data/puzzles.ts';
import { TICK_RATE } from '../../src/data/tuning.ts';
import { newGame } from '../../src/sim/newGame.ts';
import type { Sim } from '../../src/sim/sim.ts';
import type { Ears } from '../../src/bot/view.ts';
import { getArea } from '../../src/sim/world/world.ts';

/** What somebody carries who gets to a cave when GAME_DESIGN section 13 expects them there, besides the key gear of the caves before. */
const BAG: readonly [ItemId, number][] = [['bandage', 4], ['poultice', 2], ['cookedMeat', 6], ['cleanWater', 8], ['wood', 12]];
/**
 * `long`: what there is to do leads out of the cave and back. They set out early and in clear weather then, and know the places that they have come past, or some would turn back half way for the
 * night or because of the cold. In whole games they go on the next day.
 */
export const READY: Record<CaveId, { day: number; gear: readonly ItemId[]; long?: readonly PlaceId[] }> = {
  tidewell: { day: 3, gear: ['stoneAxe', 'stonePick', 'spear', 'torch'] },
  rootcellar: { day: 9, gear: ['stoneAxe', 'stonePick', 'machete', 'lantern'], long: ['tower'] },
  sump: { day: 17, gear: ['stoneAxe', 'machete', 'lantern', 'steelPick'], long: [] },
  choir: { day: 25, gear: ['stoneAxe', 'machete', 'lantern', 'steelPick', 'filterMask', 'modulator'] },
};

/** Sets the clock to the morning on which somebody sets out for a cave. */
export function setOut({ state: s }: Sim, id: CaveId): void {
  const { day, long } = READY[id];
  s.tick = Math.round(((day - 1) * TIME.day + (long ? 10 : 40)) * TICK_RATE);
  if (long) s.weather = { now: 'clear', since: 0, until: s.tick + TIME.day * TICK_RATE, next: 'clear', turn: 0 };
}

/** A new game that stands on a morning before the mouth of a cave, with what a real one could have by then. */
export function before(id: CaveId, seed: number, difficulty: Difficulty = 'easy'): Sim {
  const sim = newGame({ seed, area: 'island', difficulty });
  const { state: s } = sim;
  const { gear } = READY[id];
  setOut(sim, id);
  const { mouth } = getArea('island').places.find((o) => o.id === id)!;
  const p = s.player;
  Object.assign(p, { x: mouth!.x, y: mouth!.y + 3, prevX: mouth!.x, prevY: mouth!.y + 3 });
  p.pack = [...gear.map((item) => ({ item, n: 1 })), ...BAG.map(([item, n]) => ({ item, n }))];
  p.weapon = gear.includes('machete') ? 'machete' : 'spear';
  Object.assign(p.needs, { thirst: 90, hunger: 90, warmth: 90 });
  // No boar at the very place, or at what the cave needs outside: the bot would rightly not go near, and this is not about that.
  const at = [p, ...getArea('island').stations.filter((o) => STATIONS[o.id].puzzle === id)];
  s.animals = s.animals.filter((a) => at.every((o) => Math.hypot(a.x - o.x, a.y - o.y) > 20));
  sim.paths.prepare(sim.area);
  return sim;
}

/** Ticks in which it may do something else before it counts as done. */
const PONDERS = 5;

export interface Outing {
  /** What it got to: the gear in the bag, what it looked at, and the rooms that it was in. */
  gear: ItemId[];
  clues: number;
  rooms: number;
  /** Seconds from the first step to the last. */
  seconds: number;
  /** It walked out by itself. */
  back: boolean;
  taken: boolean;
  /** The least health that it had. */
  hp: number;
  wrong: string | null;
}

/** Lets the bot go into one cave and out again, with nothing but its inputs. `past`: what it has come past on the days before, so that it knows where that is. `until`: what it
 * came for, if it may see to something else in between and go in again, as in a whole game. */
export function outing(sim: Sim, id: CaveId, { seed = 1, style = 'careful', ears = [], limit = 480, until = () => true, past = READY[id].long ?? [], log }: { seed?: number; style?: StyleId; ears?: readonly Ears[]; limit?: number; until?: () => boolean; past?: readonly PlaceId[]; log?: ((line: string) => void) | undefined } = {}): Outing {
  const bot = new Bot({ seed, style, ears, ...(log && { log }) });
  // It is on its way already, and does not begin a camp first.
  const { step } = GOALS.find((g) => g.name === id)!;
  const layers = bot.layers as Layer[];
  const at = (name: string) => layers.findIndex((l) => l.name === name);
  layers.splice(at('bag'), 0, ...layers.splice(at('puzzles'), 1), { name: 'goals', think: step });
  const p = sim.state.player;
  const { x, y } = p;
  for (const place of past) {
    const at = sim.area.places.find((o) => o.id === place)!;
    Object.assign(p, { x: at.x - 3, y: at.y + 3 });
    bot.think(sim);
  }
  Object.assign(p, { x, y });
  const from = sim.seconds;
  let [was, wrong, least] = [false, null as string | null, p.hp];
  let [back, idle] = [false, 0];
  while (sim.seconds - from < limit && !back && !p.defeated && !wrong) {
    sim.step(bot.think(sim));
    least = Math.min(least, p.hp);
    if (sim.state.tick % 15 === 0) wrong = wrongWith(sim);
    if (p.area === id) was = true;
    // What is left to do outside belongs to it. It may think about the way there for a moment, eat what grows beside it, and has to
    // deal with whoever comes along.
    else idle = was && !['puzzles', 'escape', 'needs', 'fight'].includes(bot.doing.layer) ? idle + 1 : 0;
    back = idle > PONDERS && until();
  }
  const rooms = sim.state.caves[id]?.rooms ?? 0;
  return { gear: p.pack.map((o) => o.item), clues: sim.state.known.clues.length, rooms: rooms.toString(2).split('1').length - 1, seconds: Math.round(sim.seconds - from), back, taken: p.defeated, hp: Math.round(least), wrong };
}
