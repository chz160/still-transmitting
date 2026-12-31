import { ROOT, type EndId } from '../../data/after.ts';
import { DECOR } from '../../data/caves.ts';
import type { EndingFacts } from '../../data/endings.ts';
import type { ItemId } from '../../data/items.ts';
import { PLACES, type CaveId } from '../../data/places.ts';
import { REGIONS } from '../../data/regions.ts';
import { SIGNAL } from '../../data/signal.ts';
import { has, remove } from '../pack.ts';
import type { Point } from '../path.ts';
import type { Sim } from '../sim.ts';
import type { AreaId, Command, Input } from '../types.ts';
import { regionAt } from '../world/area.ts';
import { getArea, mouthOf } from '../world/world.ts';
import { whereabouts, type Whereabouts } from './required.ts';
import { signalIn } from './signal.ts';
import { pieceById } from './structures.ts';
import { darkAt, dayTime } from './time.ts';
import { inChamber } from './warden.ts';
import { catchBreath, putDown } from './ways.ts';
import { skyOver, strength } from './weather.ts';

/**
 * The choice at the root, what comes after it, and what is different on the island from then on (GAME_DESIGN section 1). All of it hangs on `state.finale.end`: null until somebody has decided, and never
 * taken back. The scene and the credits are no part of the game: it only knows that they are being shown (`leaving`) or have been (`away`), and stands still for that long.
 */

/** The part needed for "Keep transmitting". */
export const FITS: ItemId = 'modulator';

/** The root, and the point of its bark that is nearest to the player. Null where there is none, and as long as nobody may touch it or once it has been decided. */
export function rootAt(sim: Sim): Point | null {
  const { finale: { stage, end }, player: p } = sim.state;
  if (stage !== 4 || end || !inChamber(sim)) return null;
  const heart = sim.area.cave?.decor.find((d) => d.kind === 'heart');
  if (!heart) return null;
  const half = DECOR.heart.half + 0.5;
  return { x: Math.max(heart.x - half, Math.min(heart.x + half, p.x)), y: Math.max(heart.y - half, Math.min(heart.y + half, p.y)) };
}

const atTheRoot = (sim: Sim): boolean => {
  const at = rootAt(sim);
  const { player: p } = sim.state;
  // A step more than the button needs: whoever pressed it while walking has gone on for a moment.
  return at !== null && !p.defeated && Math.hypot(at.x - p.x, at.y - p.y) <= ROOT.reach + 1;
};

/** Whether this choice can be made here and now. */
export const canChoose = (sim: Sim, end: EndId): boolean => atTheRoot(sim) && (end === 'silence' || (end === 'transmit' && has(sim.state.player.pack, FITS)));

export function choose(sim: Sim, choice: EndId): void {
  if (!canChoose(sim, choice)) return;
  const { finale, player: p, tick } = sim.state;
  if (choice === 'transmit') remove(p.pack, FITS, 1);
  finale.end = { choice, tick, by: { nth: p.nth, name: p.name }, at: 'leaving', told: p.nth };
  finale.seeks = false;
  sim.emit({ type: 'chosen', choice });
}

/** From now on the signal and the journal lead to the modulator, until it is in the bag. */
export function seek(sim: Sim): void {
  const { finale, player: p } = sim.state;
  if (finale.stage !== 4 || finale.end || has(p.pack, FITS)) return;
  finale.seeks = true;
  signalIn(sim, SIGNAL.asked);
}

/** Runs in the place of everything else while they are away. No tick is counted: the day and the weather wait for them. */
export function stepAway(sim: Sim, { commands }: Pick<Input, 'commands'>): void {
  for (const c of commands as (Command | null | undefined)[]) {
    const end = sim.state.finale.end!;
    if (c?.type === 'left' && end.at === 'leaving') end.at = 'away';
    // Also if nobody has told of the scene.
    if (c?.type === 'return') return comeBack(sim);
  }
}

/** Where the tender puts in: at the landing that is nearest to their base, or to where the first of them came ashore. */
export function harbour(sim: Sim): { area: AreaId; at: Point } {
  const { player: p } = sim.state;
  const area = mouthOf(p.area).area;
  const a = getArea(area);
  const near = sim.home?.area === area ? sim.home : a.spawn;
  const at = [...a.landings].sort((m, n) => Math.hypot(m.x - near.x, m.y - near.y) - Math.hypot(n.x - near.x, n.y - near.y))[0] ?? a.spawn;
  return { area, at: { x: at.x, y: at.y } };
}

function comeBack(sim: Sim): void {
  const s = sim.state;
  const { area, at } = harbour(sim);
  const a = getArea(area);
  // With the sea behind them, and as after coming out of a cave: whoever was after them in there has stayed there.
  putDown(sim, area, at, Math.atan2(a.h / 2 - at.y, a.w / 2 - at.x));
  s.player.wants = null;
  s.finale.end!.at = 'back';
  s.quiet = 0;
  catchBreath(sim);
  sim.emit({ type: 'returned', ...at });
}

/** Where the modulator is, for whoever needs it: like `whereabouts`, and with one of the Kept as well, who may have carried it off. */
export interface Hold extends Omit<Whereabouts, 'in'> {
  in: Whereabouts['in'] | 'kept';
}
export function holdsOf(sim: Sim, item: ItemId): Hold[] {
  const kept = sim.state.kept.filter((k) => k.loot?.item === item).map((k): Hold => ({ in: 'kept', area: k.area, x: k.x, y: k.y, id: k.id }));
  return [...whereabouts(sim, item), ...kept];
}

const inCave = (id: CaveId): string => `in ${PLACES[id].name.replace(/^The /, 'the ')}`;
/** The cave or the part of the island. */
const whereIs = (sim: Sim, { area, x, y }: Hold): string => {
  const a = sim.areaOf(area);
  return a.cave ? inCave(a.cave.id) : REGIONS[regionAt(a, x, y)].where;
};
const whose = (name: string | undefined, what: string): string => (name ? `${name}’s ${what}` : `the ${what} of somebody who came before`);

/** One sentence that says where the modulator is, or null if they have it with them. True for every place that it can be in. */
export function tellWhere(sim: Sim, item: ItemId = FITS): string | null {
  const all = holdsOf(sim, item);
  const { fallen, player: p } = sim.state;
  if (all.some((o) => o.in === 'bag')) return null;
  const at = all[0];
  if (!at) return 'It is nowhere to be found.';
  const where = whereIs(sim, at);
  switch (at.in) {
    case 'source':
      return `It lies ${where}, where it has been for years.`;
    case 'box': {
      const s = pieceById(sim, at.id!);
      return s?.ruin === undefined ? `It is in one of your boxes, ${where}.` : `It is in a box in ${whose(fallen.find((o) => o.nth === s.ruin)?.name, 'ruined camp')}, ${where}.`;
    }
    case 'heap': {
      if (p.lost?.pack === at.id) return `It is in the pack that you lost, ${where}.`;
      return `It is in ${whose(fallen.findLast((o) => o.bags.some((b) => b.pack === at.id))?.name, 'pack')}, ${where}.`;
    }
    case 'kept':
      return `One of the Kept has it, ${where}.`;
    default:
      return `It lies on the ground ${where}.`;
  }
}

/** What the scene of an ending has to know so as not to lie. The survivor is under rock while it begins, and it ends under the sky of the island. */
export function outside(sim: Sim): EndingFacts {
  const [hour, sky, much] = [dayTime(sim), skyOver(sim, 'island'), strength(sim, 'island')];
  return { hour, dark: darkAt(hour), rain: sky === 'rain' ? much : 0, clouds: much };
}
