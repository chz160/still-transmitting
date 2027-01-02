import { ENDS } from '../data/after.ts';
import { STAGES, TRACES } from '../data/attention.ts';
import { CLUES } from '../data/clues.ts';
import { ANIMALS } from '../data/animals.ts';
import { DIFFICULTIES } from '../data/difficulty.ts';
import { KEPT } from '../data/enemies.ts';
import { ITEMS } from '../data/items.ts';
import { NODES } from '../data/nodes.ts';
import { PLACES } from '../data/places.ts';
import { REGIONS } from '../data/regions.ts';
import { STRUCTURES } from '../data/structures.ts';
import { LOOKS } from '../data/survivors.ts';
import { PLAYER } from '../data/tuning.ts';
import { LEVER_IDS, PART_IDS, STATION_IDS, STEP_IDS } from '../data/puzzles.ts';
import { TALKS } from '../data/vale.ts';
import { WEATHERS } from '../data/weather.ts';
import { canStand, obstacleDepth } from './move.ts';
import { Sim } from './sim.ts';
import { sourceOf } from './systems/required.ts';
import { makeUp } from './systems/ruins.ts';
import { mapWidth } from './systems/places.ts';
import { tilesUnder } from './systems/structures.ts';
import { idleInput, type AreaId, type Drop, type GameState } from './types.ts';
import { heightAt, type Area } from './world/area.ts';
import { getArea, isArea } from './world/world.ts';

/** Goes up by one with every change to the shape of `GameState`. "Saves" in docs/ARCHITECTURE.md says what else belongs to that. */
export const SAVE_VERSION = 22;

/** A state of an older version. Its types are gone, so nothing here is checked. The stored saves in `tests/fixtures/saves` are what tests it. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type OldState = any;

/** `MIGRATIONS[n]` turns a state of version n into one of version n + 1, in place. Never change one that has been released. */
const MIGRATIONS: Record<number, (s: OldState) => void> = {
  // #15. Version 1 was never stored by a player. It is what games looked like before there were saves.
  1: (s) => {
    s.woken = 0;
  },
  // #23. The island, its map and its landmarks.
  2: (s) => {
    s.known = { region: null, seen: '', found: [] };
  },
  // #26. The animals. All of them are due at once, and so come one by one, out of the player's sight. There are none on the test map.
  3: (s) => {
    s.animals = [];
    s.gone = [];
    if (!s.visits || s.player.area !== 'island') return;
    for (const [kind, n] of Object.entries({ crab: 14, hare: 8, deer: 6, boar: 4 })) for (let i = 0; i < n; i++) s.gone.push({ kind, back: s.tick });
  },
  // #26. How long a boar still leaves the player alone.
  4: (s) => {
    for (const an of s.animals) an.spares = 0;
  },
  // #18. Attention and what the Kept leave behind. The first step decides the stage.
  5: (s) => {
    s.attention = { value: 0, stage: 'watch', turned: 0, loud: null, raid: null, came: false };
    s.traces = [];
  },
  // #22. The first defeat is not the end. Nobody has been taken yet, so whoever was defeated before this wakes in the cell as well.
  6: (s) => {
    s.player.captured = false;
    s.player.waking = null;
    s.packs = [];
    s.quiet = 0;
  },
  // #27. Weather. It stays clear for a while, and for ever where nothing ever comes, as on the test map. Whoever is in a cave comes out under a sky.
  7: (s) => {
    s.weather = { now: 'clear', since: s.tick, until: s.visits && s.player.area !== 'test' ? s.tick + 3600 : null, next: null, turn: 0 };
    s.player.soaked = 0;
  },
  // #24. The rest of the Tidewell, whose map grew from 54 to 78 tiles across. Everything that was there has kept its place, but a tile goes by another number now. Only a captive
  // can have been in there. What is new in it is laid out when the player next takes a step there.
  8: (s) => {
    const p = s.player;
    s.known.clues = [];
    s.caves = {};
    p.held = p.captured && p.area === 'tidewell';
    const moved = (tile: number) => Math.floor(tile / 54) * 78 + (tile % 54);
    if (s.nodes.tidewell) s.nodes.tidewell = Object.fromEntries(Object.entries(s.nodes.tidewell).map(([tile, change]) => [moved(Number(tile)), change]));
    if (p.area !== 'tidewell') return;
    if (p.act && 'node' in p.act) p.act.node = moved(p.act.node);
    for (const at of [p.aim?.on === 'node' && p.aim, p.pressed?.verb === 'force' && p.pressed]) if (at) at.id = moved(at.id);
  },
  // #25. Barriers that stay open, and three more caves. Nobody could open one before, and a cave that nobody has been in has no entry, so there is nothing to bring up to date.
  9: () => {},
  // #28. Decoys that rattle.
  10: (s) => {
    s.decoys = [];
  },
  // #29. The survivors. Whoever plays an older game is its first one, so all that has been done in it so far is their doing, as far as the state tells: nothing is said about the rest. One who
  // has died already stays where they are, and the page that tells of it leads on to the next.
  11: (s) => {
    const p = s.player;
    const names = ['Ines Farrow', 'Tomas Quist', 'Maren Halloran', 'Idris Ekholm', 'Oona Varley', 'Bram Castell', 'Lina Westby', 'Eero Sandell'];
    p.name = names[(s.seed >>> 0) % names.length];
    p.look = { skin: 'tan', hair: 'dark', cut: 'short', build: 'middle', clothes: 'navy', orange: 'vest', own: 'none' };
    p.nth = 1;
    p.ashore = p.area === 'test' ? { tick: 0, x: 28.5, y: 44.5 } : { tick: 0, x: 106.5, y: 176.5 };
    p.deeds = {
      since: s.tick, beaten: 0, hunted: 0, built: s.structures.filter((o: OldState) => o.done).length, nights: 0, regions: s.known.region ? [s.known.region] : [],
      caves: Object.keys(s.caves), read: [...s.known.clues],
      opened: Object.entries(s.nodes).flatMap(([area, map]: OldState) => Object.values(map).flatMap((c: OldState) => (c.cleared ? [`${area} ${c.cleared}`] : []))),
      taken: p.captured ? s.tick : null,
    };
    s.fallen = [];
    // Nobody but the player can have lost anything yet. What is still there of it is theirs.
    const heap = p.captured && s.packs.find((k: OldState) => k.area === 'tidewell');
    p.lost = heap ? { pack: heap.id, carried: heap.pack.map((o: OldState) => ({ ...o })) } : null;
  },
  // #30. Ruins and journals. The camps of those who have died so far still stand as they were. Here it is only worked out whose pieces they are: `openSave` makes the ruins (`makeUp`).
  12: (s) => {
    const p = s.player;
    for (const { deeds } of [p, ...s.fallen]) Object.assign(deeds, { out: false, first: { built: null, beaten: null }, raids: 0, raided: false, mended: 0, ruins: [] });
    p.deeds.out = p.deeds.taken !== null && !p.held;
    p.deeds.raided = Boolean(s.attention.raid?.group) && !s.attention.raid.over;
    const wide: Record<string, number> = { shelter: 2 };
    const middle = (o: OldState) => [o.x + (wide[o.kind] ?? 1) / 2, o.y + (wide[o.kind] ?? 1) / 2] as const;
    // Things are numbered as they come. So whatever has a lower number than the bag of somebody was there before they died, and a camp is that of the first of whom that is true.
    const mine = (o: OldState) => o.done && !s.fallen.some((f: OldState) => f.bags.some((b: OldState) => b.pack > o.id));
    for (const f of s.fallen) {
      f.deeds.out = f.deeds.taken !== null && f.area !== 'tidewell';
      Object.assign(f, { shore: null, region: null, left: null, dwellers: [], journal: { area: f.area, x: f.x, y: f.y, read: false } });
      const { home } = f;
      f.home = null;
      const inCamp = (o: OldState) => home && o.area === home.area && Math.hypot(middle(o)[0] - home.x, middle(o)[1] - home.y) < home.r + 4;
      // Somebody who fell with nothing on them has no bag to tell by. Their camp is known, and whether anybody has done anything since.
      const untold = !f.bags.length && f.nth === p.nth - 1 && !p.deeds.built && !p.deeds.nights;
      const before = s.structures.filter((o: OldState) => o.ruin === undefined && (untold ? inCamp(o) : f.bags.some((b: OldState) => b.pack > o.id)));
      // The one who is alive has built there as well, or has slept there and nowhere else: it is their camp by now, and stays as it is.
      const lived = (!untold && s.structures.some((o: OldState) => mine(o) && inCamp(o))) || (!untold && p.deeds.nights > 0 && !s.structures.some((o: OldState) => mine(o) && o.kind === 'shelter') && before.some((o: OldState) => o.kind === 'shelter' && inCamp(o)));
      for (const o of before) if (!lived || !inCamp(o)) o.ruin = f.nth;
    }
  },
  // #32. The signal, and the journal. The clues that were found so far had no notes, so all of them are new in it.
  13: (s) => {
    s.story = { next: s.tick + 900, heard: false, noted: 0 };
  },
  // #141. Whether something has been taken out of a heap. Until then only two things tell: what was in the hand is not in it any more, or less is there than the last who left it had.
  14: (s) => {
    const n = (stacks: OldState[], { item, wear }: OldState) => stacks.reduce((sum, o) => sum + (o.item === item && o.wear === wear ? o.n : 0), 0);
    for (const k of s.packs) {
      const had = s.player.lost?.pack === k.id ? null : s.fallen.findLast((f: OldState) => f.bags.some((b: OldState) => b.pack === k.id))?.bags.find((b: OldState) => b.pack === k.id).carried;
      if ((k.weapon && !k.pack.some((o: OldState) => o.item === k.weapon)) || had?.some((o: OldState) => n(k.pack, o) < n(had, o))) k.opened = true;
    }
  },
  // #33. Whoever has been to the end of the Choir before found nobody there.
  15: (s) => {
    // What later versions have in it is put there by them.
    s.finale = { stage: 0, met: [], talks: [], relays: [] } as unknown as GameState['finale'];
  },
  // #34. Whoever had beaten the engineer before still has everything to decide.
  16: (s) => {
    Object.assign(s.finale, { seeks: false, end: null });
  },
  // #205. The puzzles of the caves. What somebody has reached stays reached: whoever has had the machete in their hands finds its cage open, whatever has become of it since, and so does everybody in
  // a game in which the cave behind it has been opened, who stands at it, or whose bag was too full for it. All else about that puzzle can still be played.
  17: (s) => {
    s.puzzles = {};
    s.parts = {};
    s.thin = null;
    for (const f of s.fallen) f.ring = [];
    const things = [...s.player.pack, ...s.packs.flatMap((k: OldState) => k.pack), ...s.structures.flatMap((o: OldState) => o.box ?? [])];
    const lie = s.drops.filter((d: OldState) => d.item === 'machete');
    const hangs = lie.find((d: OldState) => d.area === 'tidewell' && Math.hypot(d.x - 51.5, d.y - 19.5) < 0.1);
    // One that nobody could get at any more was put back there. It tells by its number: what was laid out after the first one, the lantern and then the guards, has a lower one. Or somebody is known to
    // have died with it, or to have been caught.
    const first = [...s.drops.filter((d: OldState) => d.item === 'lantern' && d.area === 'tidewell' && Math.hypot(d.x - 49.5, d.y - 34.5) < 0.1), ...s.kept.filter((k: OldState) => k.area === 'tidewell' && k.post)];
    const lost = [s.player.lost, ...s.fallen.flatMap((f: OldState) => f.bags)].flatMap((b: OldState) => b?.carried ?? []);
    const back = hangs && (first.some((o: OldState) => o.id < hangs.id) || lost.some((o: OldState) => o.item === 'machete'));
    const at = hangs && (hangs.left || (s.player.area === 'tidewell' && Math.hypot(s.player.x - 51.5, s.player.y - 19.5) < 2.4));
    const had = back || at || [...things, ...lie.filter((d: OldState) => d !== hangs)].some((o: OldState) => o.item === 'machete') || (s.caves.tidewell?.laid.includes('machete') && !hangs);
    const cleared = Object.values(s.nodes).some((map: OldState) => Object.values(map).some((c: OldState) => c.cleared === 'rootcellar'));
    if (had || cleared || s.finale.end) s.puzzles.tidewell = { steps: {}, seen: [], idle: 0, day: 0, lamps: 0, open: true, by: null };
  },
  // #216. Visitors who have given up for the night.
  18: (s) => {
    if (s.visits) s.visits.gaveUp = null;
  },
  // #206. Somebody stands in a doorway of the Rootcellar now. Whoever has ever been in the room behind it finds him gone from there, wherever they are by now and whatever has become of what they found
  // in it, and so does everybody in a game in which that, or what it opens, tells that somebody has been. All else about that puzzle can still be played.
  19: (s) => {
    s.supper = null;
    for (const at of Object.values(s.puzzles) as OldState[]) {
      at.noted = at.lamps;
      delete at.lamps;
    }
    const cellar = s.caves.rootcellar;
    const things = [...s.player.pack, ...s.packs.flatMap((k: OldState) => k.pack), ...s.structures.flatMap((o: OldState) => o.box ?? []), ...[s.player.lost, ...s.fallen.flatMap((f: OldState) => f.bags)].flatMap((b: OldState) => b?.carried ?? [])];
    const lies = s.drops.filter((d: OldState) => d.item === 'steelPick');
    const source = (d: OldState) => d.area === 'rootcellar' && Math.hypot(d.x - 37.5, d.y - 19.5) < 0.1;
    const had = things.some((o: OldState) => o.item === 'steelPick') || lies.some((d: OldState) => !source(d) || d.left) || (cellar?.laid.includes('steelPick') && !lies.length);
    const behind = ((cellar?.rooms ?? 0) & (1 << 4)) !== 0 || (s.player.area === 'rootcellar' && s.player.y < 25 && s.player.x > 31 && s.player.x < 45);
    const cleared = Object.values(s.nodes).some((map: OldState) => Object.values(map).some((c: OldState) => c.cleared === 'sump'));
    if (had || behind || cleared || s.finale.end) s.puzzles.rootcellar = { steps: {}, seen: [], idle: 0, day: 0, noted: 0, open: true, by: null };
  },
  // #231. How hard it is. Who has played until now has seen everything that is shown, and goes on like that until they say otherwise.
  20: (s) => {
    s.difficulty = 'easy';
  },
  // #207. The filter mask lies in a case at the bottom of the basin of the Sump now, which has to be pumped out. Whoever has been near it where it lay, in any way, finds it there still, and so does everybody in a
  // game in which that, or what it opens, tells that somebody has had it. For them the case is empty. Everything else about that puzzle can still be played. One that nobody has seen moves into the case.
  21: (s) => {
    s.sump = { up: ['mast'], mast: null, water: { from: 0.86, since: 0 } };
    const at = s.caves.sump;
    const things = [...s.player.pack, ...s.packs.flatMap((k: OldState) => k.pack), ...s.structures.flatMap((o: OldState) => o.box ?? []), ...[s.player.lost, ...s.fallen.flatMap((f: OldState) => f.bags)].flatMap((b: OldState) => b?.carried ?? [])];
    const lies = s.drops.filter((d: OldState) => d.item === 'filterMask');
    const source = (d: OldState) => d.area === 'sump' && Math.hypot(d.x - 62.5, d.y - 30.5) < 0.1;
    const had = things.some((o: OldState) => o.item === 'filterMask') || lies.some((d: OldState) => !source(d) || d.left) || (at?.laid.includes('filterMask') && !lies.length);
    // The pump house is room 3. It notes down by itself that somebody has been in there, but for the very tick in which they come in.
    const near = ((at?.rooms ?? 0) & (1 << 3)) !== 0 || (s.player.area === 'sump' && s.player.x > 54 && s.player.x < 66 && s.player.y > 23 && s.player.y < 35);
    const behind = Object.values(s.nodes).some((map: OldState) => Object.values(map).some((c: OldState) => c.cleared === 'choir' || c.cleared === '3-4'));
    if (had || near || behind || s.caves.choir || s.finale.end) s.puzzles.sump = { steps: {}, seen: [], idle: 0, day: 0, noted: 0, open: true, by: null };
    else for (const d of lies) Object.assign(d, { x: 40.5, y: 35.5 });
    // A row of shelves stands where somebody kept watch in the workshop. They do so on the other side of it now, unless they lie there.
    for (const k of s.kept) {
      if (k.area !== 'sump' || k.post?.x !== 22.5 || k.post.y !== 33.5) continue;
      k.post = { x: 20.5, y: 28.5 };
      if (k.mode === 'guard') Object.assign(k, { ...k.post, prevX: k.post.x, prevY: k.post.y, route: [] });
    }
  },
};

/** A 64-bit checksum. It is there to notice damage, not to keep anyone out. */
function checksum(text: string): string {
  let a = 0x811c9dc5;
  let b = 0x01000193;
  for (let i = 0; i < text.length; i++) {
    a = Math.imul(a ^ text.charCodeAt(i), 0x01000193);
    b = Math.imul(b + text.charCodeAt(i), 0x5bd1e995) ^ (b >>> 13);
  }
  return (a >>> 0).toString(16).padStart(8, '0') + (b >>> 0).toString(16).padStart(8, '0');
}

/** Order-independent only in that JSON key order is fixed by construction; used to compare runs. */
export const hashState = (state: GameState): string => checksum(JSON.stringify(state));

export const cloneState = (state: GameState): GameState => JSON.parse(JSON.stringify(state)) as GameState;

/**
 * One stored copy. This wrapper never changes, or an older version of the game could not tell that a copy is newer than itself, and would write
 * over it. It holds nothing about the player and no time: which copy is the latest goes by `n` alone, because clocks get set.
 */
export interface Saved {
  /** Counts up with every save. */
  n: number;
  /** The open page that wrote it, by a random name. Two tabs notice each other by this. */
  by: string;
  /** Version of the state. */
  v: number;
  /** The build that wrote it. */
  build: string;
  /** What the map looked like, for each area that the state says something about. */
  land: Partial<Record<AreaId, string>>;
  /** The state as JSON. */
  text: string;
  sum: string;
}

/** The checksum over everything else in a copy. */
export const sumOf = ({ n, by, v, build, land, text }: Omit<Saved, 'sum'>) => checksum(JSON.stringify([n, by, v, build, land]) + text);

/** Every area that something in the state is in. It may be a state from before there were animals, packs that lie about, caves to go into, decoys, or others who came before. */
function areasOf(s: Omit<GameState, 'animals' | 'packs' | 'caves' | 'decoys' | 'fallen'> & Partial<GameState>): AreaId[] {
  const things = [s.player, ...(s.fallen ?? []).flatMap((o) => [o, o.journal ?? []].flat()), ...s.structures, ...s.drops, ...(s.animals ?? []), ...(s.packs ?? []), ...(s.decoys ?? []), ...(s.kept ?? [])];
  return [...new Set<AreaId>([...things.map((o) => o.area), ...(Object.keys({ ...s.nodes, ...s.caves }) as AreaId[])])].sort();
}

const prints = new WeakMap<Area, string>();
/** A fingerprint of a map. States name places by tile, so one from another build may no longer fit. */
function printOf(id: AreaId): string {
  const a = getArea(id);
  let print = prints.get(a);
  if (!print) prints.set(a, (print = checksum(`${a.w}x${a.h} ${a.height.join('')} ${a.ground.join('')} ${a.solid.join('')} ${a.nodes.map((n) => n.kind + n.tile).join('')}`)));
  return print;
}

export function seal(state: GameState, n: number, by: string, build: string): Saved {
  const land = Object.fromEntries(areasOf(state).map((id) => [id, printOf(id)])) as Saved['land'];
  const saved = { n, by, v: state.v, build, land, text: JSON.stringify(state) };
  return { ...saved, sum: sumOf(saved) };
}

/** `damaged` cannot be read by anyone. `newer` is fine, but not for this version of the game: it must be left alone. */
export type Opened = { state: GameState } | { problem: 'damaged' | 'newer' };

/** More saves than anyone makes. A number above this is damage, and counting on from it would soon run out of whole numbers. */
export const MOST = 2 ** 48;

export function isSaved(o: unknown): o is Saved {
  const s = o as Partial<Saved> | null | undefined;
  return typeof s === 'object' && s !== null && Number.isInteger(s.n) && s.n! >= 0 && s.n! < MOST && Number.isInteger(s.v) && typeof s.by === 'string' && typeof s.text === 'string';
}

/** The version from which on the camp of somebody who has died is made a ruin at once. */
const RUINS_SINCE = 13;

/** Reads a stored copy, brings it up to this version and makes sure that the game can go on from it. */
export function openSave(saved: unknown, build: string): Opened {
  if (!isSaved(saved) || saved.sum !== sumOf(saved)) return { problem: 'damaged' };
  if (saved.v > SAVE_VERSION) return { problem: 'newer' };
  try {
    const state = JSON.parse(saved.text) as GameState;
    migrate(state);
    if (!isKnown(state)) throw new Error('something in it is not in this version');
    for (const id of areasOf(state)) if (saved.land[id] !== printOf(id)) fitToMap(state, id);
    if (saved.v < RUINS_SINCE) makeUp(new Sim(state));
    // Better to find out now than to fall over at every start.
    new Sim(cloneState(state)).step(idleInput());
    return { state };
  } catch {
    // The checksum is right, so this is what was written. If a later build wrote it, that one will know what to do with it.
    return { problem: saved.build > build ? 'newer' : 'damaged' };
  }
}

/** Brings a state up to the present version, in place. */
export function migrate(state: GameState): void {
  for (; state.v < SAVE_VERSION; state.v++) {
    const step = MIGRATIONS[state.v];
    if (!step) throw new Error(`no way from version ${state.v}`);
    step(state);
  }
}

/** Whether everything that the state names exists here. Items and the like may be added without a new version. */
function isKnown(s: GameState): boolean {
  const p = s.player;
  const items = [...p.pack, ...s.drops, ...[...s.packs.map((o) => o.pack), ...[p.lost ?? [], ...s.fallen.map((o) => o.bags)].flat().map((o) => o.carried)].flat(), ...s.structures.flatMap((o) => [o.box ?? [], o.taken ?? []].flat()), ...s.kept.flatMap((o) => o.loot ?? [])];
  return (
    items.every((o) => Object.hasOwn(ITEMS, o.item)) &&
    [...s.structures.map((o) => o.kind), ...s.fallen.flatMap((o) => o.home?.kinds ?? []), ...[p, ...s.fallen].flatMap((o) => o.deeds.first.built?.kind ?? [])].every((kind) => Object.hasOwn(STRUCTURES, kind)) &&
    [...s.kept.map((o) => o.type), ...s.fallen.flatMap((o) => o.dwellers), ...(s.attention.raid?.left ?? [])].every((type) => Object.hasOwn(KEPT, type)) &&
    s.traces.every((o) => Object.hasOwn(TRACES, o.kind)) &&
    Object.hasOwn(STAGES, s.attention.stage) &&
    DIFFICULTIES.includes(s.difficulty) &&
    [s.weather.now, s.weather.next ?? 'clear'].every((o) => WEATHERS.includes(o)) &&
    [...s.animals, ...s.gone].every((o) => Object.hasOwn(ANIMALS, o.kind)) &&
    s.known.found.every((id) => Object.hasOwn(PLACES, id)) &&
    s.known.clues.every((id) => Object.hasOwn(CLUES, id)) &&
    Object.entries(s.caves).every(([id, o]) => isArea(id) && o.laid.every((item) => Object.hasOwn(ITEMS, item))) &&
    (s.known.region === null || Object.hasOwn(REGIONS, s.known.region)) &&
    [p, ...s.fallen].every(({ look }) => (Object.keys(LOOKS) as (keyof typeof LOOKS)[]).every((part) => (LOOKS[part] as readonly string[]).includes(look[part]))) &&
    s.finale.talks.every((id) => Object.hasOwn(TALKS, id)) &&
    Object.entries(s.puzzles).every(([id, o]) => isArea(id) && Object.keys(o.steps).every((step) => (STEP_IDS as string[]).includes(step)) && o.seen.every((k) => STATION_IDS.includes(k))) &&
    s.sump.up.every((id) => LEVER_IDS.includes(id)) &&
    [...Object.keys(s.parts), ...s.fallen.flatMap((o) => o.ring)].every((part) => (PART_IDS as string[]).includes(part)) &&
    (s.finale.end === null || ENDS.includes(s.finale.end.choice)) &&
    [s.tick, s.nextId, p.x, p.y, p.hp, s.sump.water.from, s.sump.water.since].every(Number.isFinite)
  );
}

/**
 * Makes a state fit a map that has changed since. Nobody may end up inside a rock, and nothing that was built or put down may be lost. The Kept
 * and the animals of the area go: they come again by themselves. Only those who keep a post in a cave stay, because nobody would come in their place.
 */
function fitToMap(s: GameState, id: AreaId): void {
  const a = getArea(id);
  const p = s.player;
  const changes = s.nodes[id];
  for (const [key, c] of Object.entries(changes ?? {})) {
    const n = a.nodes[a.nodeAt[Number(key)] ?? -1];
    if (n && (c.cleared ? n.name === c.cleared : !n.name || c.back === undefined)) continue;
    delete changes![Number(key)];
    // What somebody has opened stays open, wherever it is now.
    const now = c.cleared && a.nodes.find((o) => o.name === c.cleared);
    if (now) changes![now.tile] = { cleared: c.cleared! };
  }
  s.arrows = s.arrows.filter((o) => o.area !== id);
  s.decoys = s.decoys.filter((o) => o.area !== id);
  // So does what they have left. There may be a cliff there now.
  s.traces = s.traces.filter((o) => o.area !== id);
  // Others are on their way already for those that lie there dead.
  for (const { area, kind, mode } of s.animals) if (area === id && mode !== 'down') s.gone.push({ kind, back: s.tick });
  s.animals = s.animals.filter((o) => o.area !== id);
  // On a map of another size the same squares lie elsewhere.
  if (id === 'island' && s.known.seen.length !== Math.ceil(mapWidth(a) ** 2 / 4)) s.known.seen = '';
  const sim = new Sim(s);
  const free = (x: number, y: number, r: number) => canStand(sim, a, x, y, r, heightAt(a, Math.floor(x), Math.floor(y)), 'player') && obstacleDepth(sim, a, x, y, r, 'player') === 0;
  // One that has only walked to where a wall is now is at its post again.
  for (const k of s.kept) if (k.area === id && k.post && !free(k.x, k.y, KEPT[k.type].radius)) Object.assign(k, { ...k.post, prevX: k.post.x, prevY: k.post.y });
  s.kept = s.kept.filter((k) => k.area !== id || (a.cave && k.post && free(k.post.x, k.post.y, KEPT[k.type].radius)));
  for (const k of s.kept) if (k.area === id) k.route = [];
  // What grows there now makes way for what was built, and comes back when that is gone.
  for (const o of s.structures) if (o.area === id) for (const tile of tilesUnder(sim, o)) if (sim.nodeOn(a, tile)) sim.nodeChange(id, tile).back = s.tick;
  // In a hollow between cliffs or on top of a rock there is room to stand as well, but no way out.
  if (p.area === id && (!free(p.x, p.y, PLAYER.radius) || sim.paths.marooned(a, p))) {
    let least = Infinity;
    const to = { ...a.spawn };
    for (let y = 1; y < a.h - 1; y++) {
      for (let x = 1; x < a.w - 1; x++) {
        const d = Math.hypot(x + 0.5 - p.x, y + 0.5 - p.y);
        if (d >= least || !free(x + 0.5, y + 0.5, PLAYER.radius) || !sim.paths.canLeave(a, x, y) || sim.paths.marooned(a, { x: x + 0.5, y: y + 0.5 })) continue;
        least = d;
        Object.assign(to, { x: x + 0.5, y: y + 0.5 });
      }
    }
    Object.assign(p, { ...to, prevX: to.x, prevY: to.y, vx: 0, vy: 0, act: null, aim: null, dodge: null });
  }
  // What was lost must be where one can get at it. The way in is.
  for (const k of s.packs) if (k.area === id && !free(k.x, k.y, PLAYER.radius)) Object.assign(k, a.spawn);
  // The remains lie where the pack does.
  for (const o of s.fallen.flatMap((f) => [f, f.journal])) if (o.area === id && !free(o.x, o.y, PLAYER.radius)) Object.assign(o, a.spawn);
  const home = (d: Drop) => {
    const from = sourceOf(sim, d.item);
    return from?.area === d.area && Math.hypot(from.x - d.x, from.y - d.y) < 0.1;
  };
  for (const d of s.drops) {
    // What lies where the cave has it from the beginning is in its right place, also in a safe that was not there before.
    if (home(d)) continue;
    const n = sim.nodeOn(a, Math.floor(d.y) * a.w + Math.floor(d.x));
    const buried = n !== null && Math.hypot(n.x - d.x, n.y - d.y) < NODES[n.kind].radius;
    if (d.area !== id || (!buried && canStand(sim, a, d.x, d.y, 0.15, heightAt(a, Math.floor(d.x), Math.floor(d.y))))) continue;
    // In a cave also while the player is elsewhere, and anywhere if it takes that to finish.
    if (p.area === id) Object.assign(d, { x: p.x, y: p.y });
    else if (a.cave || ITEMS[d.item].required) Object.assign(d, a.spawn);
  }
}
