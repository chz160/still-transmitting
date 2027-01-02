import { fork } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { AnimalSigns } from '../src/audio/animalSigns.ts';
import { Signs } from '../src/audio/signs.ts';
import { blank, play, type PlayOptions, type Result } from '../src/bot/play.ts';
import { failures, story, summary, table } from '../src/bot/report.ts';
import { ENDS, type EndId } from '../src/data/after.ts';
import { STYLES, type StyleId } from '../src/data/bot.ts';
import { DIFFICULTIES, SUGGESTED, type Difficulty } from '../src/data/difficulty.ts';

/**
 * The automated player on many seeds, on as many processes as there are cores. Prints a table and a summary, and exits with an error if a game broke,
 * the bot got nowhere, or too few did everything and lived. What it says about difficulty is about the bot, not about people, and nothing about fun.
 */

const HELP = `npm run bot -- [options]
  --seeds 20         how many games, from seed 1 on (or --from)
  --from 1           the first seed
  --days 3           days to live through, at most 1000
  --style careful    careful, careless, wakeful (never sleeps, to see what a night is like), reckless, settler (a ring of stone before any cave), newcomer (slower, and builds, hunts and sits up), or all
  --map island       island or test
  --level normal     how hard the game is: easy, normal, hard. The bot sees only what is shown there
  --end              what it chooses at the root if it gets there: silence, transmit, or both for one after the other by seed; it leaves the root alone if left out
  --story            plays until the story has ended and some days on, and prints what #40 wants to know; --days is then the most that it may take, 40 if left out
  --after 2          the days that it goes on for after the end
  --json file        writes all results there as well
  --read a.json      plays nothing, and judges by --need what other runs have written with --json, all of them together; with commas between the files
  --games 40         with --read: how many games there have to be in the files. Fewer are an error, however well they went
  --need 0.9         part of the games in which the bot has to do everything and live, rounded up; 0 to look only for a broken game. Left out, only the careful one has to, in 0.9 of them
  --patience         seconds after which a game that does not end is given up; 60 for each day if left out; does nothing with --seed
  --jobs             processes at once; as many as there are cores if left out
  --seed 7           one game only, with a log of all that it does`;

const options = {
  seeds: { type: 'string', default: '20' }, from: { type: 'string', default: '1' }, days: { type: 'string' }, style: { type: 'string', default: 'careful' },
  map: { type: 'string', default: 'island' }, level: { type: 'string', default: SUGGESTED }, need: { type: 'string' }, jobs: { type: 'string' }, patience: { type: 'string' }, end: { type: 'string' },
  story: { type: 'boolean' }, after: { type: 'string', default: '2' }, json: { type: 'string' }, read: { type: 'string' }, games: { type: 'string' },
  seed: { type: 'string' }, help: { type: 'boolean' },
} as const;

/** Says what is wrong and how it is done, and ends. */
function refuse(why: string): never {
  console.error(`${why}\n\n${HELP}`);
  process.exit(2);
}

/** `--need -1` as `--need=-1`, or what is said about it would be about dashes and not about the number. */
function joined(args: readonly string[]): string[] {
  const out: string[] = [];
  for (const arg of args) {
    if (/^-[\d.]/.test(arg) && Object.hasOwn(options, out.at(-1)?.slice(2) ?? '')) out.push(`${out.pop()}=${arg}`);
    else out.push(arg);
  }
  return out;
}

/** What was asked for. An option that does not exist, or one without its value, is an error of the person and not of the program. */
function read() {
  try {
    return parseArgs({ options, args: joined(process.argv.slice(2)) }).values;
  } catch (e) {
    return refuse((e as Error).message);
  }
}
const values = read();

/** More would take hours for each game. */
const MOST_DAYS = 1000;
/** Seconds. Node takes no longer time for a timer than 2^31 ms, and one that is asked for more goes off at once. */
const MOST_PATIENCE = 2_000_000;

type Task = Pick<PlayOptions, 'seed' | 'days' | 'area' | 'difficulty' | 'style' | 'end' | 'after'>;
const start = (task: Task, log?: (line: string) => void): Result => play({ ...task, ears: [new Signs(), new AnimalSigns()], ...(log && { log }) });

function number(name: 'seeds' | 'from' | 'days' | 'after' | 'need' | 'jobs' | 'patience' | 'seed' | 'games', least: number, whole = true, most = Infinity): number {
  const given = values[name]!.trim();
  const range = `${whole ? 'a whole number' : 'a number'} from ${least} ${most < Infinity ? `to ${most}` : 'on'}`;
  // It would count as 0.
  if (!given) return refuse(`--${name} needs a value: ${range}`);
  const n = Number(given);
  if (Number.isFinite(n) && n >= least && n <= most && (!whole || Number.isInteger(n))) return n;
  return refuse(`--${name} has to be ${range}, not ${given}`);
}

/** Plays all of them, a few at a time. A process that dies or does not answer counts as a broken game. */
async function playAll(tasks: readonly Task[], jobs: number, patience: number): Promise<Result[]> {
  const results: Result[] = [];
  const todo = [...tasks];
  const hand = () =>
    new Promise<void>((done) => {
      let task: Task | undefined;
      let timer: NodeJS.Timeout | undefined;
      let late = false;
      let since = Date.now();
      const child = fork(fileURLToPath(import.meta.url), [], { env: { ...process.env, BOT_CHILD: '1' } });
      const next = () => {
        clearTimeout(timer);
        task = todo.shift();
        if (!task) return child.disconnect();
        since = Date.now();
        child.send(task);
        // Whatever it is busy with, it cannot refuse this one.
        timer = setTimeout(() => (late = child.kill('SIGKILL')), patience * 1000);
      };
      child.on('message', (r: Result) => {
        results.push(r);
        // The table comes last. On the way there one can see how far it is, and what is known already if the job is stopped.
        if (task?.after !== undefined) console.error(`seed ${r.seed}: ${r.broken ?? `${r.end} on day ${r.finished?.day}`}, after ${((Date.now() - since) / 1000).toFixed(0)} s`);
        next();
      });
      child.on('exit', (code, signal) => {
        clearTimeout(timer);
        if (!task) return done();
        results.push({ ...blank(task.seed, task.style!), broken: late ? `did not end within ${patience} s` : `its process died (${signal ?? code})` });
        // Somebody has to play the rest.
        void hand().then(done);
      });
      next();
    });
  await Promise.all(Array.from({ length: Math.min(jobs, tasks.length) }, hand));
  return results.sort((a, b) => a.seed - b.seed);
}

/** One verdict for games that were played on several machines. Half of the games on each, judged on its own, would say less. */
function judge(files: readonly string[], need: number, games: number): void {
  const results = files.flatMap((file) => {
    try {
      const all = JSON.parse(readFileSync(file, 'utf8')) as Result[];
      // A run without games must not pass for one in which nothing went wrong.
      return Array.isArray(all) && all.length ? all : refuse(`there are no games in ${file}`);
    } catch (e) {
      return refuse(`${file} cannot be read: ${(e as Error).message}`);
    }
  }).sort((a, b) => a.seed - b.seed);
  const twice = results.find((r, i) => results.slice(0, i).some((o) => o.seed === r.seed && o.style === r.style));
  if (twice) return refuse(`seed ${twice.seed} is there twice`);
  // A machine that stopped half way must not make it easier for the rest.
  if (results.length < games) return refuse(`there are only ${results.length} games in ${files.join(' and ')}, and not ${games}`);
  console.log(`\n${table(results)}\n\n${summary(results, `${results.length} games from ${files.join(' and ')}`)}`);
  const wrong = failures(results, need);
  if (!wrong.length) return;
  console.error(`\nFAILED\n${wrong.map((w) => `  ${w}`).join('\n')}`);
  process.exitCode = 1;
}

async function main(): Promise<void> {
  if (values.help) return console.log(HELP);
  if (values.read !== undefined) return values.need === undefined ? refuse('--read needs --need') : judge(values.read.split(','), number('need', 0, false), values.games === undefined ? 1 : number('games', 1));
  if (values.games !== undefined) return refuse('--games needs --read');
  const area = values.map;
  const styles = (values.style === 'all' ? Object.keys(STYLES) : [values.style]) as StyleId[];
  if (area !== 'island' && area !== 'test') return refuse(`there is no map ${area}`);
  const level = values.level as Difficulty;
  if (!DIFFICULTIES.includes(level)) return refuse(`there is no level ${values.level}`);
  if (styles.some((s) => !Object.hasOwn(STYLES, s))) return refuse(`there is no style ${values.style}`);
  const end = values.end ?? (values.story ? 'both' : undefined);
  if (end !== undefined && end !== 'both' && !ENDS.includes(end as EndId)) return refuse(`there is no end ${end}`);
  const endFor = (seed: number): EndId | undefined => (end === 'both' ? ENDS[(seed + 1) % ENDS.length] : (end as EndId | undefined));
  values.days ??= values.story ? '40' : '3';
  const days = number('days', 1, true, MOST_DAYS);
  const after = values.story ? number('after', 0, false, MOST_DAYS) : undefined;
  const asked = values.need === undefined ? undefined : number('need', 0, false);
  const one = values.seed === undefined ? null : number('seed', 0);
  const [seeds, from] = one === null ? [number('seeds', 1), number('from', 0)] : [1, one];
  const jobs = one !== null ? 1 : Math.min(seeds, values.jobs === undefined ? availableParallelism() : number('jobs', 1));
  const patience = values.patience === undefined ? (values.story ? 300 : 60 * days) : number('patience', 1, true, MOST_PATIENCE);
  const wrong: string[] = [];
  const all: Result[] = [];
  for (const style of styles) {
    const began = Date.now();
    const tasks = Array.from({ length: seeds }, (_, i): Task => {
      const e = endFor(from + i);
      return { seed: from + i, days, area, difficulty: level, style, ...(e && { end: e }), ...(after !== undefined && { after }) };
    });
    const results = one === null ? await playAll(tasks, jobs, patience) : tasks.map((task) => start(task, console.log));
    all.push(...results);
    const title = `${after === undefined ? `${days} days` : 'The whole story'} on the ${area === 'test' ? 'test map' : 'island'}, ${level}, ${style} bot, ${one === null ? `seeds ${from} to ${from + seeds - 1}` : `seed ${one}`}`;
    console.log(`\n${after === undefined ? `${table(results)}\n\n${summary(results, title)}` : story(results, title)}\n- ${((Date.now() - began) / 1000).toFixed(0)} s on ${jobs} processes.`);
    // Only the careful one is meant to live. The others are there to be compared with, unless somebody asks for more.
    const need = after === undefined ? (asked ?? (style === 'careful' ? 0.9 : 0)) : 0;
    wrong.push(...failures(results, need).map((w) => `${style}: ${w}`));
  }
  if (values.json) writeFileSync(values.json, `${JSON.stringify(all, null, 1)}\n`);
  if (!wrong.length) return;
  console.error(`\nFAILED\n${wrong.map((w) => `  ${w}`).join('\n')}\nSee all that one of them did with: npm run bot --${values.story ? ' --story' : ''} --days ${days} --map ${area} --level ${level} --style ${styles.join(' or ')} --seed N`);
  process.exitCode = 1;
}

if (process.env.BOT_CHILD) process.on('message', (task: Task) => process.send!(start(task)));
else await main();
