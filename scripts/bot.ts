import { fork } from 'node:child_process';
import { availableParallelism } from 'node:os';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { AnimalSigns } from '../src/audio/animalSigns.ts';
import { Signs } from '../src/audio/signs.ts';
import { blank, play, type PlayOptions, type Result } from '../src/bot/play.ts';
import { failures, summary, table } from '../src/bot/report.ts';
import { STYLES, type StyleId } from '../src/data/bot.ts';

/**
 * The automated player on many seeds, on as many processes as there are cores. Prints a table and a summary, and exits with an error if a game broke,
 * the bot got nowhere, or too few did everything and lived. What it says about difficulty is about the bot, not about people, and nothing about fun.
 */

const HELP = `npm run bot -- [options]
  --seeds 20         how many games, from seed 1 on (or --from)
  --from 1           the first seed
  --days 3           days to live through
  --style careful    careful, careless, wakeful (never sleeps, to see what a night is like), or all
  --map island       island or test
  --need 0.9         part of the games in which a careful bot has to do everything and live, rounded up; 0 to look only for a broken game
  --patience         seconds after which a game that does not end is given up; 60 for each day if left out; does nothing with --seed
  --jobs             processes at once; as many as there are cores if left out
  --seed 7           one game only, with a log of all that it does`;

const options = {
  seeds: { type: 'string', default: '20' }, from: { type: 'string', default: '1' }, days: { type: 'string', default: '3' }, style: { type: 'string', default: 'careful' },
  map: { type: 'string', default: 'island' }, need: { type: 'string', default: '0.9' }, jobs: { type: 'string' }, patience: { type: 'string' },
  seed: { type: 'string' }, help: { type: 'boolean' },
} as const;

/** Says what is wrong and how it is done, and ends. */
function refuse(why: string): never {
  console.error(`${why}\n\n${HELP}`);
  process.exit(2);
}

/** What was asked for. An option that does not exist, or one without its value, is an error of the person and not of the program. */
function read() {
  try {
    return parseArgs({ options }).values;
  } catch (e) {
    return refuse((e as Error).message);
  }
}
const values = read();

type Task = Pick<PlayOptions, 'seed' | 'days' | 'area' | 'style'>;
const start = (task: Task, log?: (line: string) => void): Result => play({ ...task, ears: [new Signs(), new AnimalSigns()], ...(log && { log }) });

function number(name: 'seeds' | 'from' | 'days' | 'need' | 'jobs' | 'patience' | 'seed', least: number, whole = true): number {
  const n = Number(values[name]);
  if (Number.isFinite(n) && n >= least && (!whole || Number.isInteger(n))) return n;
  return refuse(`--${name} has to be ${whole ? 'a whole number' : 'a number'} from ${least} on, not ${values[name]}`);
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
      const child = fork(fileURLToPath(import.meta.url), [], { env: { ...process.env, BOT_CHILD: '1' } });
      const next = () => {
        clearTimeout(timer);
        task = todo.shift();
        if (!task) return child.disconnect();
        child.send(task);
        // Whatever it is busy with, it cannot refuse this one.
        timer = setTimeout(() => (late = child.kill('SIGKILL')), patience * 1000);
      };
      child.on('message', (r: Result) => {
        results.push(r);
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

async function main(): Promise<void> {
  if (values.help) return console.log(HELP);
  const area = values.map;
  const styles = (values.style === 'all' ? Object.keys(STYLES) : [values.style]) as StyleId[];
  if (area !== 'island' && area !== 'test') return refuse(`there is no map ${area}`);
  if (styles.some((s) => !Object.hasOwn(STYLES, s))) return refuse(`there is no style ${values.style}`);
  const days = number('days', 1);
  const need = number('need', 0, false);
  const one = values.seed === undefined ? null : number('seed', 0);
  const [seeds, from] = one === null ? [number('seeds', 1), number('from', 0)] : [1, one];
  const jobs = one !== null ? 1 : Math.min(seeds, values.jobs === undefined ? availableParallelism() : number('jobs', 1));
  const patience = values.patience === undefined ? 60 * days : number('patience', 1);
  const wrong: string[] = [];
  for (const style of styles) {
    const began = Date.now();
    const tasks = Array.from({ length: seeds }, (_, i): Task => ({ seed: from + i, days, area, style }));
    const results = one === null ? await playAll(tasks, jobs, patience) : tasks.map((task) => start(task, console.log));
    const title = `${days} days on the ${area === 'test' ? 'test map' : 'island'}, ${style} bot, ${one === null ? `seeds ${from} to ${from + seeds - 1}` : `seed ${one}`}`;
    console.log(`\n${table(results)}\n\n${summary(results, title)}\n- ${((Date.now() - began) / 1000).toFixed(0)} s on ${jobs} processes.`);
    // Only the careful one is meant to live. The others are there to be compared with.
    wrong.push(...failures(results, style === 'careful' ? need : 0).map((w) => `${style}: ${w}`));
  }
  if (!wrong.length) return;
  console.error(`\nFAILED\n${wrong.map((w) => `  ${w}`).join('\n')}\nSee all that one of them did with: npm run bot -- --days ${days} --map ${area} --style ${styles.join(' or ')} --seed N`);
  process.exitCode = 1;
}

if (process.env.BOT_CHILD) process.on('message', (task: Task) => process.send!(start(task)));
else await main();
