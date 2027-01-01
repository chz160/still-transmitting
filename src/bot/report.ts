import { ENDS } from '../data/after.ts';
import { STAGES, type Stage } from '../data/attention.ts';
import { CAVE_AIMS, STYLES } from '../data/bot.ts';
import { ANIMALS } from '../data/animals.ts';
import { CLUE_COUNT } from '../data/clues.ts';
import { KEPT } from '../data/enemies.ts';
import { ITEM_IDS, TOOL_IDS } from '../data/items.ts';
import type { CaveId } from '../data/places.ts';
import { WEATHERS } from '../data/weather.ts';
import { NEED_IDS } from '../sim/systems/needs.ts';
import type { Pastime } from './diary.ts';
import type { Result } from './play.ts';

/** Turns results into text for people. All of it can be pasted into an issue. */

const sum = (o: object): number => Object.values(o).reduce((a: number, b: number) => a + b, 0);
const middle = (list: number[]): number => [...list].sort((a, b) => a - b)[Math.floor(list.length / 2)] ?? 0;
const tools = (r: Result): number => TOOL_IDS.reduce((n, id) => n + (r.made[id] ?? 0), 0);

/** The parts of a whole life on the island (#16). The bot has played the game through only if it did all of them. Nobody has to sleep who is made to stay awake. */
const DUTIES: readonly [string, (r: Result) => boolean][] = [
  ['tool', (r) => tools(r) > 0], ['camp', (r) => Boolean(r.built.campfire && r.built.shelter)], ['food', (r) => r.eaten > 0], ['drink', (r) => r.drunk > 0], ['sleep', (r) => r.nights > 0 || !STYLES[r.style].sleeps],
];
export const missed = (r: Result): string[] => DUTIES.filter(([, did]) => !did(r)).map(([name]) => name);
export const passed = (r: Result): boolean => r.survived && !missed(r).length;

const COLUMNS: readonly [string, (r: Result) => string | number][] = [
  ['seed', (r) => r.seed],
  ['days', (r) => r.days.toFixed(1)],
  ['end', (r) => (r.stood ? 'STUCK' : r.broken ? 'BROKEN' : r.survived ? 'alive' : (r.cause ?? '?'))],
  ['survivors', (r) => r.survivors],
  ['lost: blows', (r) => Math.round(r.hurt.kept)],
  ['other', (r) => Math.round(r.hurt.other)],
  ...NEED_IDS.map((need): [string, (r: Result) => number] => [`low: ${need}`, (r) => Math.round(r.lowest[need])]),
  ['tools', tools],
  ['pieces', (r) => sum(r.built)],
  ['nights', (r) => r.nights],
  ['asleep s', (r) => Math.round(r.asleep)],
  ['stuck s', (r) => Math.round(r.stuck)],
  ['fights', (r) => r.fights],
  ['hits', (r) => r.hitBy],
  ['beaten', (r) => r.beaten],
  ['charged', (r) => r.charged],
  ['gored', (r) => r.gored],
  ['taken', (r) => r.captured],
  ['got out', (r) => r.escaped],
  ['caves', (r) => r.visits],
  ['notes', (r) => `${r.clues} of ${CLUE_COUNT}`],
  ['end', (r) => r.end ?? '-'],
  ['gear', (r) => r.gear.join(' ') || '-'],
  ['missed', (r) => missed(r).join(' ') || '-'],
];

export const table = (results: readonly Result[]): string => grid(COLUMNS, results);

function grid(columns: typeof COLUMNS, results: readonly Result[]): string {
  const rows = [columns.map(([name]) => name), ...results.map((r) => columns.map(([, of]) => String(of(r))))];
  const wide = columns.map((_, i) => Math.max(...rows.map((row) => row[i]!.length)));
  const line = (row: string[]) => `| ${row.map((cell, i) => cell.padStart(wide[i]!)).join(' | ')} |`;
  return [line(rows[0]!), `|${wide.map((n) => `${'-'.repeat(n + 1)}:`).join('|')}|`, ...rows.slice(1).map(line)].join('\n');
}

const list = (o: Partial<Record<string, number>>, most = 9): string => Object.entries(o).filter(([, n]) => Math.round(n!) > 0).sort(([, a], [, b]) => b! - a!).slice(0, most).map(([k, n]) => `${k} ${Math.round(n!)}`).join(', ') || '-';

/** What there is to meet in the game, and in how many of these games it was met. */
const MEETS: readonly [string, readonly string[], (r: Result) => readonly string[]][] = [
  ['Caves entered', Object.keys(CAVE_AIMS), (r) => Object.keys(r.caves)],
  ['Kept seen', Object.keys(KEPT), (r) => r.met.kept],
  ['Animals seen', Object.keys(ANIMALS), (r) => r.met.animals],
  ['Weather', WEATHERS, (r) => r.met.weather],
];

const STORY: readonly [string, (r: Result) => string | number][] = [
  ['seed', (r) => r.seed],
  ['ending', (r) => (r.broken ? (r.stood ? 'NOT FINISHED' : 'BROKEN') : (r.end ?? '-'))],
  ['by', (r) => (r.finished ? `no. ${r.finished.nth}` : '-')],
  ['on day', (r) => r.finished?.day ?? '-'],
  ['minutes', (r) => (r.finished ? Math.round(r.finished.minute) : '-')],
  ['taken alive', (r) => r.captured],
  ['deaths', (r) => r.deaths.map((d) => `day ${d.day}: ${d.cause}${d.cave ? ` (${d.cave})` : ''}`).join(', ') || '-'],
  ...(Object.keys(CAVE_AIMS) as CaveId[]).map((id): [string, (r: Result) => string] => [id, (r) => {
    const at = r.caves[id];
    return at ? `${at.day}${at.cleared ? (at.cleared.day === at.day ? '' : `-${at.cleared.day}`) : ' ?'}` : '-';
  }]),
  ['raids', (r) => r.raids],
  ['health lost to', (r) => list(r.harm)],
  ['ate and drank', (r) => list(r.ate, 4)],
  ['hits with', (r) => list(r.hitWith)],
];

const PASTIMES: Record<Pastime, string> = { walks: 'walking', searches: 'looking for the way', gathers: 'gathering', builds: 'building', eats: 'eating and dressing wounds', fights: 'fighting outside', caves: 'in caves', waits: 'standing' };

/** What the minutes went into, and how interested the Kept were. Means of all games, for `docs/BALANCE.md`. */
export function habits(results: readonly Result[]): string[] {
  const mean = (of: (r: Result) => number) => results.reduce((a, r) => a + of(r), 0) / (results.length || 1);
  const dusks = results.flatMap((r) => r.evenings);
  const first = results.flatMap((r) => r.raided[0]?.day ?? []);
  return [
    `- Minutes in a game, mean of ${mean((r) => r.played).toFixed(0)}: ${(Object.keys(PASTIMES) as Pastime[]).map((id) => `${PASTIMES[id]} ${mean((r) => r.spent[id] ?? 0).toFixed(1)}`).join(', ')}. In the open and awake at night: ${mean((r) => r.dark).toFixed(1)}. The bag was opened ${mean((r) => r.pages).toFixed(0)} times.`,
    `- What the Kept made of ${dusks.length} evenings: ${(Object.keys(STAGES) as Stage[]).map((id) => `${id} ${dusks.filter((d) => d.stage === id).length}`).join(', ')}. The most interested at any dusk, middle of all games: ${middle(results.map((r) => Math.max(0, ...r.evenings.map((d) => d.value))))} of 100. Trees felled: ${mean((r) => r.gone.chop ?? 0).toFixed(0)}, rocks broken: ${mean((r) => r.gone.mine ?? 0).toFixed(0)}.`,
    `- Raids: ${results.reduce((a, r) => a + r.raids, 0)} in ${results.length} games, ${first.length} of which had one${first.length ? `; the first on day ${middle(first)} (${Math.min(...first)} to ${Math.max(...first)})` : ''}. Pieces broken by others: ${mean((r) => r.broke).toFixed(1)}.`,
  ];
}

/** The whole games of #35, and what #40 wants to know of them. */
export function story(results: readonly Result[], title: string): string {
  const done = results.filter((r) => r.finished && !r.broken);
  const spread = (of: (r: Result) => number) => (done.length ? `${middle(done.map(of)).toFixed(0)} (${Math.min(...done.map(of)).toFixed(0)} to ${Math.max(...done.map(of)).toFixed(0)})` : '-');
  return [
    `**${title}: ${done.length} of ${results.length} came to the end**, ${ENDS.map((end) => `${done.filter((r) => r.end === end).length} with ${end}`).join(' and ')}, ${done.filter((r) => r.finished!.nth > 1).length} of them by somebody who came after a death.`,
    '',
    grid(STORY, results),
    '',
    `- A cave has the day on which somebody first went in, and after a dash the day on which they had what lies there, or in the Choir the day on which the Warden sat down. A question mark: never.`,
    `- To the end, middle of all that got there: day ${spread((r) => r.finished!.day)}, ${spread((r) => r.finished!.minute)} minutes of play, nights that were slept through not counted. That is a bot that knows what to do and reads nothing. A person needs longer.`,
    ...habits(results),
    `- ${MEETS.map(([what, all, of]) => `${what}: ${all.map((id) => `${id} ${results.filter((r) => of(r).includes(id)).length}`).join(', ')}`).join('. ')}.`,
  ].join('\n');
}

/** Places where more than one of them got stuck, or one for long, the worst first. */
export function snags(results: readonly Result[]): { x: number; y: number; seconds: number; seeds: number }[] {
  const all: { x: number; y: number; seconds: number; of: Set<number> }[] = [];
  for (const r of results) {
    for (const s of r.snags) {
      const same = all.find((o) => Math.hypot(o.x - s.x, o.y - s.y) < 2);
      if (same) {
        same.seconds += s.seconds;
        same.of.add(r.seed);
      } else all.push({ ...s, of: new Set([r.seed]) });
    }
  }
  return all.map(({ of, ...s }) => ({ ...s, seeds: of.size })).filter((s) => s.seeds > 1 || s.seconds >= 5).sort((a, b) => b.seconds - a.seconds);
}

/** What makes the run a failure: anything wrong with the game, and a smaller part than `need` that played it through. */
export function failures(results: readonly Result[], need: number): string[] {
  const out = results.filter((r) => r.broken).map((r) => `seed ${r.seed}: ${r.broken}`);
  const well = results.filter(passed).length;
  // Rounded up, or one game that failed would be good enough.
  const least = Math.ceil(results.length * need - 1e-9);
  if (well < least) out.push(`only ${well} of ${results.length} did everything and lived; ${least} are needed`);
  return out;
}

export function summary(results: readonly Result[], title: string): string {
  const n = results.length;
  const count = (of: (r: Result) => boolean) => results.filter(of).length;
  const causes = new Map<string, number>();
  for (const r of results) {
    if (r.survived) continue;
    const cause = r.stood ? 'getting nowhere' : r.broken ? 'a broken game' : (r.cause ?? '?');
    causes.set(cause, (causes.get(cause) ?? 0) + 1);
  }
  const mean = (of: (r: Result) => number) => (results.reduce((a, r) => a + of(r), 0) / n).toFixed(1);
  const built = [...new Set(results.flatMap((r) => Object.keys(r.built)))].map((kind) => `${kind} ${count((r) => (r.built[kind as keyof Result['built']] ?? 0) > 0)}`);
  const made = [...new Set(results.flatMap((r) => Object.keys(r.made)))].map((item) => `${item} ${count((r) => (r.made[item as keyof Result['made']] ?? 0) > 0)}`);
  const spots = snags(results).slice(0, 5).map((s) => `${s.x.toFixed(0)},${s.y.toFixed(0)} (${s.seconds.toFixed(0)} s, ${s.seeds} seeds)`);
  return [
    `**${title}: ${count(passed)} of ${n} did everything and lived**, ${count((r) => r.survived)} of ${n} lived.`,
    `- Lost: ${[...causes].map(([cause, k]) => `${k} to ${cause}`).join(', ') || 'none'}. Health lost, mean: ${mean((r) => r.hurt.kept)} to blows, ${mean((r) => r.hurt.other)} to needs and bad water.`,
    `- Survivors that it took, mean: ${mean((r) => r.survivors)}, most ${Math.max(...results.map((r) => r.survivors))}. All that follows is about all of them.`,
    `- Lowest need, middle of all seeds: ${NEED_IDS.map((need) => `${need} ${middle(results.map((r) => r.lowest[need])).toFixed(0)}`).join(', ')}.`,
    `- Fights, mean: ${mean((r) => r.fights)}, blows taken ${mean((r) => r.hitBy)}, Kept put down ${mean((r) => r.beaten)}. Charges of boars ${mean((r) => r.charged)}, of which hit ${mean((r) => r.gored)}. Animals killed ${mean((r) => r.hunted)}. Nights slept: ${mean((r) => r.nights)}.`,
    ...habits(results),
    `- Seeds that built: ${built.join(', ') || 'nothing'}.`,
    `- Seeds that made: ${made.join(', ') || 'nothing'}.`,
    `- Went into a cave: ${count((r) => r.visits > 0)}. Have what is there: ${ITEM_IDS.filter((id) => results.some((r) => r.gear.includes(id))).map((id) => `${id} ${count((r) => r.gear.includes(id))}`).join(', ') || 'nobody'}. Read ${mean((r) => r.clues)} of the ${CLUE_COUNT} notes in there, mean; the most is ${Math.max(0, ...results.map((r) => r.clues))}.`,
    `- Stuck, mean: ${mean((r) => r.stuck)} s${spots.length ? `; mostly at ${spots.join(', ')}` : ''}.`,
  ].join('\n');
}
