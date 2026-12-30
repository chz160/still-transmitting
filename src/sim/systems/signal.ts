import { ITEMS, type ItemId } from '../../data/items.ts';
import { PLACES, type Barrier, type CaveId } from '../../data/places.ts';
import { SIGNAL } from '../../data/signal.ts';
import { GOALS, GOALS_MET, LAST_CAVE } from '../../data/story.ts';
import { TICK_RATE } from '../../data/tuning.ts';
import { has } from '../pack.ts';
import type { Sim } from '../sim.ts';
import type { AreaId, KeptMode } from '../types.ts';
import { getArea, mouthOf } from '../world/world.ts';
import { hushed } from './attention.ts';
import { inFight } from './foes.ts';
import { sourceOf, whereabouts, type Whereabouts } from './required.ts';
import { darkness } from './time.ts';
import { leftInside, shutBy } from './ways.ts';

/** The beacon as the survivor hears it, and what it leads to. Everything here follows from which gear opens which cave and where it lies, so another cave needs nothing here. */

/** What opens each barrier. */
const KEYS = Object.fromEntries((Object.keys(ITEMS) as ItemId[]).flatMap((id) => (ITEMS[id].tool?.clears ? [[ITEMS[id].tool!.clears!, id]] : []))) as Record<Barrier, ItemId>;

/** What the player has to get to next. */
export interface Lead {
  area: AreaId;
  /** The gear that they need from there, or null if it is the place itself. */
  item: ItemId | null;
  /** Somebody has had it in their hands, so it may be called by its name. */
  held: boolean;
  /** Where in that area. Null for a cave that nobody has been in: it leads to the mouth. */
  at: { x: number; y: number } | null;
}

/** Where the nearest of an item lies that is not carried. Null as long as its cave has not been laid out, for then only the cave is known. */
function lying(sim: Sim, item: ItemId): Whereabouts | null {
  const { player: p } = sim.state;
  // What lies in the same place as the player is always nearer than what does not.
  const far = (o: Whereabouts) => (o.area === p.area ? 0 : 1e6) + Math.hypot(o.x - p.x, o.y - p.y);
  return whereabouts(sim, item).filter((o) => o.id !== undefined).reduce<Whereabouts | null>((best, o) => (best && far(best) <= far(o) ? best : o), null);
}

/** What comes next: from the last cave back, over whatever still keeps the player out, to something that they can get to now. */
export function leadOf(sim: Sim): Lead {
  let cave: CaveId = LAST_CAVE;
  let item: ItemId | null = null;
  // Each cave only once: gear that somebody has left behind its own barrier must not send this round in a circle.
  for (const seen = new Set<CaveId>(); !seen.has(cave); ) {
    seen.add(cave);
    if (cave === sim.state.player.area) break;
    const barrier = shutBy(sim, cave);
    if (!barrier) break;
    const key = KEYS[barrier];
    if (has(sim.state.player.pack, key)) break;
    const there = lying(sim, key);
    if (there) {
      const inside = getArea(there.area).cave?.id;
      if (!inside || !shutBy(sim, inside) || leftInside(sim, inside) || inside === sim.state.player.area || seen.has(inside)) return { area: there.area, item: key, held: there.in !== 'source', at: { x: there.x, y: there.y } };
      cave = inside;
      continue;
    }
    item = key;
    cave = sourceOf(key)!.area;
  }
  return { area: cave, item, held: false, at: null };
}

/** Where the signal comes from for somebody who stands where the player does, or null if nothing leads there from this map. */
export function heardFrom(sim: Sim, lead = leadOf(sim)): { x: number; y: number } | null {
  const { area } = sim;
  if (lead.area === area.id) return lead.at ?? area.cave?.later.vale ?? null;
  if (area.cave) return area.spawn;
  // A thing on another island would be out of reach.
  if (!getArea(lead.area).cave) return null;
  const mouth = mouthOf(lead.area);
  return mouth.area === area.id ? { x: mouth.x, y: mouth.y } : null;
}

const inTicks = (sim: Sim, seconds: number) => sim.state.tick + seconds * TICK_RATE;

/** Something has changed about where the player is: the signal comes again after a short while, and not before. */
export function signalIn(sim: Sim, seconds: number): void {
  sim.state.story.next = inTicks(sim, seconds);
}

/** The kind of moment it is, for how often and how loud. */
export const signalHour = (sim: Sim): keyof typeof SIGNAL.every => (sim.area.cave ? 'cave' : darkness(sim) > 0.5 ? 'night' : 'day');

/** Modes in which somebody comes for the player, also if the player does not see them. */
const COMING: ReadonlySet<KeptMode> = new Set(['charge', 'strike', 'sweep', 'hunt', 'call', 'circle', 'wake', 'stalk', 'swing', 'slam', 'burst', 'brace', 'rush']);

/** Whether there is something that the player should listen to instead. In a cave its keepers are always near, so there it takes one who has noticed something. */
function drowned(sim: Sim): boolean {
  const { player: p, kept } = sim.state;
  if (inFight(sim) || (p.act?.kind === 'work' && p.act.verb === 'sleep')) return true;
  return (!sim.area.cave && hushed(sim)) || kept.some((k) => k.area === p.area && COMING.has(k.mode));
}

/**
 * Whether they are still where they were brought as a captive, and the radio lies there with what they carried. It would come out of a pack that they do not have, and lead them to gear instead of out.
 * Once they have opened it the radio is out, whatever had to stay there for want of room.
 */
const withoutRadio = ({ state: { player: p, packs } }: Sim): boolean => p.held && packs.some((k) => k.id === p.lost?.pack && !k.opened);

/** Whether they are so close to where it leads that it keeps quiet. */
const closeTo = (sim: Sim, at: { x: number; y: number }): boolean => Math.hypot(at.x - sim.state.player.x, at.y - sim.state.player.y) < SIGNAL.near[sim.area.cave ? 'cave' : 'land'];

export function stepSignal(sim: Sim): void {
  const { story, tick } = sim.state;
  if (tick < story.next) return;
  // The night has passed at once, or half a day in the cell.
  if (tick - story.next > SIGNAL.waits * TICK_RATE) return signalIn(sim, SIGNAL.moved);
  if (withoutRadio(sim) || drowned(sim)) return signalIn(sim, SIGNAL.waits);
  const at = heardFrom(sim);
  if (!at) return signalIn(sim, SIGNAL.every.day);
  // It goes on as soon as they have what they came for, or have walked past.
  if (closeTo(sim, at)) return signalIn(sim, SIGNAL.waits);
  sim.emit({ type: 'signal', x: at.x, y: at.y, first: !story.heard });
  story.heard = true;
  signalIn(sim, SIGNAL.every[signalHour(sim)]);
}

/** In the cave where she is, with nothing more to fetch. */
function atTheEnd({ state: { finale: { stage, met, talks } } }: Sim): string {
  if (!met.includes('vale')) return GOALS.end;
  if (stage === 4) return GOALS_MET.root;
  return talks.length ? GOALS_MET.warden : GOALS_MET.talk;
}

/** What the player is to do now, in one sentence. It goes by the same lead as the signal and knows when that is quiet, so the two never say different things. */
export function goalOf(sim: Sim): string {
  // Somebody has found her already.
  return sim.state.finale.met.includes('vale') ? wayTo(sim).replace(GOALS_MET.find, GOALS_MET.met) : wayTo(sim);
}

function wayTo(sim: Sim): string {
  if (withoutRadio(sim)) return GOALS.captive;
  const lead = leadOf(sim);
  const { known, caves, player: p } = sim.state;
  const at = heardFrom(sim, lead);
  const near = at !== null && closeTo(sim, at);
  const there = lead.area === p.area;
  // At the mouth of the cave in which it lies they are close to the cave, and not yet to the thing.
  if (lead.item && lead.held && (there || !near)) return GOALS[near ? 'fetchNear' : 'fetch'].replace('{item}', ITEMS[lead.item].name.toLowerCase());
  if (there) return lead.item ? GOALS.here : atTheEnd(sim);
  if (sim.area.cave) return GOALS[near ? 'outNear' : 'out'];
  const id = getArea(lead.area).cave!.id;
  if (!known.found.includes(id) && !caves[id]) return GOALS[near ? 'unseenNear' : 'unseen'];
  const what = lead.item && caves[id] ? (near ? 'gearNear' : 'gear') : near ? 'caveNear' : 'cave';
  return GOALS[what].replace('{cave}', PLACES[id].name.replace(/^The /, 'the '));
}
