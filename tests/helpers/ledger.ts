import type { StructureKind } from '../../src/data/structures.ts';
import { CALLED, ENDED, JOURNAL, NUMBERS, ORDINALS, type LineId } from '../../src/data/journal.ts';
import { PLACES, type CaveId } from '../../src/data/places.ts';
import type { Region } from '../../src/data/needs.ts';
import { REGIONS } from '../../src/data/regions.ts';
import type { Journal } from '../../src/sim/journal.ts';
import type { Sim } from '../../src/sim/sim.ts';
import type { Cause } from '../../src/sim/types.ts';
import { regionAt } from '../../src/sim/world/area.ts';
import { getArea } from '../../src/sim/world/world.ts';

/**
 * What a survivor has really done, written down from outside while a game goes on, and never from what the game itself remembers of it (`deeds`). A journal is read back out of its words and
 * held against this.
 */
export class Ledger {
  name = '';
  from = 0;
  regions = new Set<Region>();
  shore: Region | null = null;
  caves = new Set<CaveId>();
  built: { kind: StructureKind; day: number }[] = [];
  nights = 0;
  hunted = 0;
  beaten = 0;
  mended = 0;
  raids = 0;
  /** A raid that is not over yet is none that somebody has lived through. */
  private raid = false;
  taken: number | null = null;
  out = false;
  opened = 0;
  looked = 0;
  /** What stands that is theirs, and where they and it were a moment ago. */
  standing: { kind: StructureKind; region: Region }[] = [];
  /** The pieces that were still of a ruin a moment ago. One that is not any more has been mended, whether in a step of the game or from a page between two. */
  private broken = new Set<number>();
  last: { area: string; region: Region | null; cause: Cause | null; day: number; captured: boolean } = { area: '', region: null, cause: null, day: 0, captured: false };

  /** After every step of the game. Gives back the ledger of one who has just been followed by another, and begins a new one. */
  watch(sim: Sim, day: (tick: number) => number): Ledger | null {
    const { player: p, tick, structures, attention } = sim.state;
    let done: Ledger | null = null;
    if (p.name !== this.name) {
      if (this.name) done = Object.assign(new Ledger(), this);
      Object.assign(this, new Ledger(), { name: p.name, from: day(tick) });
      this.shore = regionAt(sim.area, p.x, p.y);
    }
    for (const e of sim.events) {
      if (e.type === 'worked' && e.verb === 'build' && e.done) this.built.push({ kind: e.kind, day: day(tick) - this.from + 1 });
      else if (e.type === 'woke' && e.by === 'dawn') this.nights++;
      else if (e.type === 'animalHit' && e.dead) this.hunted++;
      else if (e.type === 'keptHit' && e.dead) this.beaten++;
      else if (e.type === 'looked') this.looked++;
      else if (e.type === 'raid') this.raid = true;
      else if (e.type === 'nodeGone' && ['growth', 'rubble', 'mouthGrowth', 'mouthRubble'].includes(e.kind)) this.opened++;
    }
    this.mended += structures.filter((s) => s.ruin === undefined && this.broken.has(s.id)).length;
    this.broken = new Set(structures.filter((s) => s.ruin !== undefined).map((s) => s.id));
    if (p.captured && !this.last.captured) {
      this.taken = null;
      // One that has got the player is none that they have lived through, although it is over then.
      this.raid = false;
    }
    if (p.held) this.taken ??= day(tick) - this.from + 1;
    if (this.taken !== null && !p.held && !sim.area.cave) this.out = true;
    if (this.raid && !p.defeated && (!attention.raid || attention.raid.over)) {
      this.raid = false;
      this.raids++;
    }
    if (sim.area.cave) this.caves.add(p.area as CaveId);
    else this.regions.add(regionAt(sim.area, p.x, p.y));
    if (!p.defeated) this.standing = structures.filter((s) => s.ruin === undefined && s.done).map((s) => ({ kind: s.kind, region: regionAt(getArea(s.area), s.x, s.y) }));
    this.last = { area: p.area, region: sim.area.cave ? null : regionAt(sim.area, p.x, p.y), cause: p.cause, day: day(tick) - this.from + 1, captured: p.captured };
    return done;
  }
}

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const WHERE = Object.values(REGIONS).map((r) => r.where).join('|');
/** What a sentence says, or null if nobody could have written it. */
export function readLine(id: LineId, text: string): Record<string, string> | null {
  for (const way of JOURNAL[id]) {
    const names: string[] = [];
    const m = new RegExp(`^${escape(way).replace(/\\\{(\w+)\\\}/g, (_, n: string) => (names.push(n.toLowerCase()), n === 'where' ? `(${WHERE})` : '(.+?)'))}$`).exec(text);
    if (m) return Object.fromEntries(names.map((n, i) => [n, m[i + 1]!.toLowerCase()]));
  }
  return null;
}

const numberIn = (s: string): number => {
  const [w] = s.split(' ');
  if (w === 'once') return 1;
  if (w === 'twice') return 2;
  const n = (NUMBERS as readonly string[]).indexOf(w!);
  return n > 0 ? n : Number(w);
};
const dayIn = (s: string): number => (ORDINALS.indexOf(s as never) > 0 ? ORDINALS.indexOf(s as never) : parseInt(s));
const parts = (s: string): string[] => s.split(/, | and /);
const regionIn = (s: string): Region | undefined => (Object.keys(REGIONS) as Region[]).find((r) => REGIONS[r].where.toLowerCase().endsWith(s));
const caveIn = (s: string): CaveId | undefined => (Object.keys(PLACES) as CaveId[]).find((c) => PLACES[c].name.toLowerCase().endsWith(s.replace(/^(in )?(the )?/, '')));
const kindIn = (s: string) => (Object.keys(CALLED) as StructureKind[]).find((k) => CALLED[k] === s);

/** Every sentence that is not true, or that says less than somebody could check. Empty if all of it is as it was. */
export function lies(j: Journal, l: Ledger, others: readonly string[]): string[] {
  const wrong: string[] = [];
  const hold = (ok: boolean, line: string) => void (ok || wrong.push(`${line} [${j.name}]`));
  hold(j.name === l.name, `it is of ${l.name}`);
  for (const { id, text } of j.lines) {
    const f = readLine(id, text);
    if (!f) {
      wrong.push(text);
      continue;
    }
    const say = (ok: boolean) => hold(ok, text);
    const at = f.where && regionIn(f.where);
    if (id === 'shore') say(at === l.shore);
    else if (id === 'first') say(l.built[0]?.day === dayIn(f.day!) && kindIn(f.thing!) === l.built[0].kind);
    else if (id === 'camp') say(l.regions.has(at as Region) && parts(f.things!).every((t) => l.standing.some((s) => s.kind === kindIn(t))) && l.standing.some((s) => s.region === at));
    else if (id === 'nights') say(numberIn(f.times!) === l.nights);
    else if (id === 'hunted') say(numberIn(f.animals!) === l.hunted);
    else if (id === 'beaten') say(numberIn(f.many!) === l.beaten);
    else if (id === 'raids') say(numberIn(f.times!) === l.raids);
    else if (id === 'ruins') say(others.some((n) => n.toLowerCase() === f.name));
    else if (id === 'mended') say(numberIn(f.pieces!) === l.mended);
    else if (id === 'caves') say(parts(f.caves!).every((c) => l.caves.has(caveIn(c)!)) && parts(f.caves!).length === l.caves.size);
    else if (id === 'opened') say(l.opened > 0);
    else if (id === 'read') say(l.looked > 0);
    else if (id === 'cell') say(l.taken === dayIn(f.day!));
    else if (id === 'cellOn') say(l.taken !== null);
    else if (id === 'out') say(l.out);
    else if (id === 'regions') say(parts(f.regions!).every((r) => l.regions.has(regionIn(r)!)));
  }
  const end = /^(.+) on the (\w+) day(?:, (.+))?\.$/.exec(j.end);
  const fell = end?.[3] ?? '';
  const where = l.last.region ? regionIn(fell.toLowerCase()) === l.last.region : caveIn(fell.toLowerCase()) === l.last.area;
  hold(Boolean(end && ENDED[l.last.cause!] === end[1] && dayIn(end[2]!) === l.last.day && where), j.end);
  return wrong;
}
