import { CALLED, CALLS, ENDED, ENOUGH, JOURNAL, JOURNAL_WORDS, NUMBERS, ORDINALS, TELLS, type LineId } from '../data/journal.ts';
import type { Region } from '../data/needs.ts';
import { PLACES, type CaveId } from '../data/places.ts';
import { REGIONS } from '../data/regions.ts';
import type { StructureKind } from '../data/structures.ts';
import { Rng } from './rng.ts';
import { dayOf } from './systems/time.ts';
import type { Sim } from './sim.ts';
import type { AreaId, Fallen } from './types.ts';
import { regionAt } from './world/area.ts';
import { getArea, mouthOf } from './world/world.ts';

/**
 * What the journal of a survivor says. It is made from the record of them alone (`Fallen`), every time that somebody reads it, so it is the same on every phone and after every load. The record
 * holds plain facts and no words. Each sentence says one of them and has to be true: `tests/sim/journal.test.ts` holds all of them against what has happened in the game.
 */

export interface JournalLine {
  id: LineId;
  text: string;
}
export interface Journal {
  name: string;
  /** The day of their own on which it was over, from 1. */
  days: number;
  lines: JournalLine[];
  /** How it ended, and where. Said by the game and not by them. */
  end: string;
}

const cap = (s: string): string => s[0]!.toUpperCase() + s.slice(1);
const listed = (all: readonly string[]): string => (all.length < 2 ? (all[0] ?? '') : `${all.slice(0, -1).join(', ')} and ${all.at(-1)!}`);
const some = (n: number): string => NUMBERS[n] ?? `${n}`;
const of = (n: number, one: string, more: string): string => `${some(n)} ${n === 1 ? one : more}`;
const times = (n: number): string => (n === 1 ? 'once' : n === 2 ? 'twice' : `${some(n)} times`);
const wordsIn = (s: string): number => s.split(/\s+/).length;

export const placeName = (id: Region | CaveId): string => (id in REGIONS ? REGIONS[id as Region].where.replace(/^\w+ /, '') : PLACES[id as CaveId].name.replace('The', 'the'));
/** Where something lies, inside a sentence. */
export const whereIs = (id: Region | CaveId): string => (id in REGIONS ? REGIONS[id as Region].where : `in ${placeName(id)}`);

/** The day of theirs that a tick was in, from 1. They count dawns, as the sign on the screen does, but from the one before their landing. */
export const dayOfTheirs = (f: Pick<Fallen, 'ashore'>, tick: number): number => dayOf(tick) - dayOf(f.ashore.tick) + 1;
const ordinal = (n: number): string => {
  const end = n % 100 > 10 && n % 100 < 14 ? 'th' : (['th', 'st', 'nd', 'rd'][n % 10] ?? 'th');
  return ORDINALS[n] || `${n}${end}`;
};

/** What there is to be said, and the words that go into it. What is not here has not happened, or nobody knows. */
function facts(f: Fallen): Partial<Record<LineId, Record<string, string>>> {
  const { deeds: d, home, shore } = f;
  // Somebody from an older game: what they did before it was counted has no day.
  const counted = d.since === f.ashore.tick;
  const other = d.regions.filter((r) => r !== shore && r !== home?.region);
  const day = (tick: number) => ordinal(dayOfTheirs(f, tick));
  const kinds = home && (Object.keys(CALLED) as StructureKind[]).filter((k) => home.kinds.includes(k)).slice(0, CALLS).map((k) => CALLED[k]);
  return {
    ...(shore && { shore: { where: REGIONS[shore].where } }),
    ...(d.first.built && { first: { thing: CALLED[d.first.built.kind], day: day(d.first.built.tick) } }),
    ...(kinds?.length && { camp: { where: REGIONS[home!.region].where, things: listed(kinds) } }),
    ...(d.nights && { nights: { times: times(d.nights) } }),
    ...(d.hunted > 1 && { hunted: { animals: of(d.hunted, 'animal', 'animals') } }),
    ...(d.beaten && { beaten: { many: some(d.beaten) } }),
    ...(d.raids && { raids: { times: times(d.raids) } }),
    ...(d.ruins.length && { ruins: { name: d.ruins.at(-1)! } }),
    ...(d.mended && { mended: { pieces: of(d.mended, 'piece', 'pieces') } }),
    ...(d.caves.length && { caves: { caves: listed(d.caves.map(placeName)) } }),
    ...(d.opened.length && { opened: {} }),
    ...(d.read.length && { read: {} }),
    ...(d.taken !== null && (counted || d.taken > d.since ? { cell: { day: day(d.taken) } } : { cellOn: {} })),
    ...(d.out && { out: {} }),
    ...(other.length && { regions: { regions: listed(other.map(placeName)) } }),
  };
}

/** The same for the same survivor, and another for the next one. */
export function journalOf(f: Fallen): Journal {
  const rng = Rng.seeded([...f.name].reduce((n, c) => Math.imul(n ^ c.charCodeAt(0), 0x01000193), 0x811c9dc5 ^ f.nth));
  const known = facts(f);
  const said = new Map<LineId, string>();
  let words = 0;
  for (const id of TELLS) {
    const fill = known[id];
    // Drawn for each, also for what is not said: what somebody did changes that sentence and no other.
    const way = rng.pick(JOURNAL[id]);
    if (!fill) continue;
    const text = way.replace(/\{(\w+)\}/g, (_, key: string) => fill[key] ?? cap(fill[key.toLowerCase()]!));
    if (words + wordsIn(text) > JOURNAL_WORDS) continue;
    said.set(id, text);
    words += wordsIn(text);
  }
  if (said.size < ENOUGH) said.set('here', rng.pick(JOURNAL.here));
  const days = dayOfTheirs(f, f.until);
  const fell = f.region ?? (f.area in PLACES ? (f.area as CaveId) : null);
  return {
    name: f.name, days,
    lines: (Object.keys(JOURNAL) as LineId[]).flatMap((id) => (said.has(id) ? { id, text: said.get(id)! } : [])),
    end: `${ENDED[f.cause]} on the ${ordinal(days)} day${fell ? `, ${whereIs(fell)}` : ''}.`,
  };
}

/** A place where something of somebody lies: the remains, a bag, or both. */
export interface Rest {
  /** The region or the cave. */
  at: Region | CaveId;
  remains: boolean;
  bag: boolean;
  /** What else lies at the remains and never was theirs, if their own bag does not: a bag of the player, or of somebody else. */
  other?: 'player' | 'stranger';
  /** On the map of the open land: at the way in for what lies in a cave. */
  area: AreaId;
  x: number;
  y: number;
}

/** What lies so near to each other is one place on the map, in metres. A cave is one place, however large it is. */
const BESIDE = 3;

/** Where to look for somebody and for what was theirs, the remains first. What nobody has taken is there for as long as its heap is. */
export function restsOf(sim: Sim, f: Fallen): Rest[] {
  const all: Rest[] = [];
  const add = (area: AreaId, x: number, y: number, what: Partial<Rest>) => {
    const cave = Boolean(getArea(area).cave);
    const at = cave ? (area as CaveId) : regionAt(getArea(area), x, y);
    const same = all.find((o) => (cave ? o.at === at : o.area === area && Math.hypot(o.x - x, o.y - y) < BESIDE));
    if (same) Object.assign(same, what);
    else all.push({ at, remains: false, bag: false, ...(cave ? { area: mouthOf(area).area, x: mouthOf(area).x, y: mouthOf(area).y } : { area, x, y }), ...what });
  };
  add(f.area, f.x, f.y, { remains: true });
  for (const { pack } of f.bags) {
    const heap = sim.state.packs.find((k) => k.id === pack);
    if (heap) add(heap.area, heap.x, heap.y, { bag: true });
  }
  const [remains] = all;
  if (!remains!.bag) {
    const beside = sim.state.packs.filter((k) => k.area === f.area && (getArea(f.area).cave || Math.hypot(k.x - f.x, k.y - f.y) < BESIDE));
    const own = beside.some((k) => k.id === sim.state.player.lost?.pack);
    if (beside.length) remains!.other = own ? 'player' : 'stranger';
  }
  return all;
}

/** The whole of it as plain lines, for wherever journals that have been read are listed. */
export const journalLines = (f: Fallen): string[] => {
  const { lines, end } = journalOf(f);
  return [...lines.map((o) => o.text), end];
};
