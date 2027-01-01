import { DIFFICULTIES } from '../src/data/difficulty.ts';
import { ITEMS } from '../src/data/items.ts';
import { ENDED } from '../src/data/journal.ts';
import { PLACES, type CaveId } from '../src/data/places.ts';
import { REGIONS } from '../src/data/regions.ts';
import { MOMENTS, playIn, type Moment, type Play, type What } from '../src/platform/playsBody.ts';
import type { Cause } from '../src/sim/types.ts';

/** Turns what lies in the database into something to read. `scripts/plays.ts` fetches it. */

/** As it lies there: `first` and `last` in hours since 1970. */
export interface Row {
  id: string;
  first: number;
  last: number;
  n: number;
  body: string;
}
interface Game extends Omit<Row, 'body'> {
  play: Play;
}

/** Characters of an id that are shown, and that `--delete` needs at least. */
export const SHORT = 8;

const caveName = (id: string) => PLACES[id as CaveId].name;
const WORDS: Record<What, (of: string) => string> = {
  begun: () => 'Began',
  region: (of) => REGIONS[of as keyof typeof REGIONS].name,
  cave: caveName,
  gear: (of) => ITEMS[of as keyof typeof ITEMS].name,
  raid: () => 'First raid',
  raidEnd: (of) => (of === 'held' ? 'First raid over, still standing' : 'Fell in the first raid'),
  taken: (of) => `Taken alive (${of === 'kept' ? 'attack' : of})`,
  death: (of) => ENDED[of as Cause],
  next: () => 'Next survivor',
  choice: (of) => `Chose: ${of}`,
  ending: () => 'Saw the ending',
};
const say = ([what, of]: readonly [What, string, ...unknown[]]) => WORDS[what](of);

/** 7500 seconds are 2:05. */
export const time = (seconds: number) => `${Math.floor(seconds / 3600)}:${String(Math.floor(seconds / 60) % 60).padStart(2, '0')}`;
const date = (hours: number) => new Date(hours * 3_600_000).toISOString().slice(0, 13).replace('T', ' ') + 'h';
const median = (all: number[]) => all.sort((a, b) => a - b)[Math.floor((all.length - 1) / 2)]!;
const has = (g: Game, what: What) => g.play.moments.some((m) => m[0] === what);

/** Whoever lies there dead has not gone on: the next one would be counted. */
function stands({ play }: Game): string {
  if (play.moments.some((m) => m[0] === 'ending')) return `ended: ${play.moments.find((m) => m[0] === 'choice')?.[1] ?? '?'}`;
  return play.moments.some((m) => m[0] === 'death' && m[2] === play.nth) ? 'stopped dead' : 'open';
}
const where = ({ area, region }: Play) => (area === 'island' ? (region ? REGIONS[region as keyof typeof REGIONS].name : 'the shore') : caveName(area));

function table(rows: string[][]): string[] {
  const wide = rows[0]!.map((_, i) => Math.max(...rows.map((r) => r[i]!.length)));
  return rows.map((r) => r.map((c, i) => c.padEnd(wide[i]!)).join('  ').trimEnd());
}

const line = ([what, of, nth, day, play]: Moment) => `    ${play === null ? 'before  ' : `${time(play).padStart(5)}  day ${String(day).padEnd(3)}`}  ${say([what, of])}${nth > 1 ? ` (survivor ${nth})` : ''}`;

export function report(rows: readonly Row[], from: string): string {
  const games: Game[] = [];
  let odd = 0;
  for (const { body, ...row } of rows) {
    let play: Play | null = null;
    try {
      // Nothing that was not let in by the same rules gets onto the screen.
      play = playIn(JSON.parse(body));
    } catch {
      // Counted below.
    }
    if (play) games.push({ ...row, play });
    else odd++;
  }
  games.sort((a, b) => b.last - a.last);
  const out = [`Play statistics from ${from}: ${games.length} ${games.length === 1 ? 'game' : 'games'}. Times are hours:minutes of play, dates are UTC.`];
  if (odd) out.push(`${odd} more cannot be read by this version.`);
  if (!games.length) return out.join('\n');

  const head = ['Game', 'Last seen', 'Played', 'Pages', 'Day', 'Survivor', 'Deaths', 'Stopped in', 'Last thing reached', 'State', 'Version', 'Difficulty', 'Quality', 'Pictures/s'];
  out.push('', ...table([head, ...games.map((g) => {
    const p = g.play;
    const last = p.moments.at(-1);
    return [
      g.id.slice(0, SHORT), date(g.last), time(p.play), time(p.pages), `${p.day}`, `${p.nth}`, `${p.moments.filter((m) => m[0] === 'death').length}`, where(p), last ? say(last) : '', stands(g),
      p.build || '?', p.difficulty ?? '-', p.quality === 'auto' ? `auto, ${p.level}` : p.quality, p.fps ? `${p.fps}` : '?',
    ];
  })]));

  out.push('', 'The course of each game');
  for (const g of games) {
    out.push('', `  ${g.id.slice(0, SHORT)}, first seen ${date(g.first)}${g.play.began ? '' : ', begun before that or on another phone'}`);
    out.push(...g.play.moments.map(line));
    out.push(`    ${time(g.play.play).padStart(5)}  day ${String(g.play.day).padEnd(3)}  Last heard of, in ${where(g.play)}`);
  }

  const reached: string[][] = [];
  for (const [what, all] of Object.entries(MOMENTS) as [What, readonly string[]][]) {
    for (const of of all) {
      const mine = games.flatMap((g) => g.play.moments.filter((m) => m[0] === what && m[1] === of).slice(0, 1).map((m) => ({ g, play: m[4] })));
      if (!mine.length) continue;
      // Of a game that nobody saw begin it is not known how long it took.
      const times = mine.flatMap(({ g, play }) => (g.play.began && play !== null ? [play] : []));
      reached.push([`  ${say([what, of])}`, `${mine.length} of ${games.length}`, times.length ? time(median([...times])) : '-', times.length ? `${time(Math.min(...times))} to ${time(Math.max(...times))}` : '-']);
    }
  }
  const sum = (f: (p: Play) => number) => games.reduce((n, g) => n + f(g.play), 0);
  out.push(
    '', 'All games together', `  Played ${time(sum((p) => p.play))}, on pages ${time(sum((p) => p.pages))}, half of the games ${time(median(games.map((g) => g.play.play)))} or longer`,
    `  Deaths ${sum((p) => p.moments.filter((m) => m[0] === 'death').length)}, taken alive ${sum((p) => p.moments.filter((m) => m[0] === 'taken').length)}, endings seen ${games.filter((g) => has(g, 'ending')).length}`,
    `  Difficulty: ${[...DIFFICULTIES, undefined].map((d) => [d ?? 'not told', games.filter((g) => g.play.difficulty === d)] as const).filter(([, l]) => l.length).map(([d, l]) => `${d} ${l.length} (${time(sum((p) => (p.difficulty ?? 'not told') === d ? p.play : 0))}, deaths ${sum((p) => (p.difficulty ?? 'not told') === d ? p.moments.filter((m) => m[0] === 'death').length : 0)})`).join(', ')}`,
    '', ...table([['  Reached', 'Games', 'Median', 'From to'], ...reached]),
  );
  return out.join('\n');
}

/** Which rows somebody means who types the beginning of an id. Never more than one. */
export function idFor(rows: readonly { id: string }[], typed: string): string {
  if (!new RegExp(`^[0-9a-f]{${SHORT},32}$`).test(typed)) throw new Error(`"${typed}" is not a game. Give at least the ${SHORT} characters from the table, or the word all.`);
  const found = rows.filter((r) => r.id.startsWith(typed));
  if (found.length !== 1) throw new Error(found.length ? `More than one game begins with ${typed}. Give more of it.` : `No game begins with ${typed}.`);
  return found[0]!.id;
}
