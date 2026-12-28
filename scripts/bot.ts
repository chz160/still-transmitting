import { fork } from 'node:child_process';
import { availableParallelism } from 'node:os';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { Signs } from '../src/audio/signs.ts';
import { play, type PlayOptions, type Result } from '../src/bot/play.ts';
import { failures, summary, table } from '../src/bot/report.ts';
import { STYLES, type StyleId } from '../src/data/bot.ts';

/**
 * The automated player on many seeds, one game to a process and as many processes as there are cores. Prints a table and a summary, and exits with
 * an error if the game broke or too few lived. What it says about difficulty is about the bot, not about people, and nothing about fun.
 */

const HELP = `npm run bot -- [options]
  --seeds 20         how many games, from seed 1 on (or --from)
  --from 1           the first seed
  --days 3           days to live through
  --style careful    careful, careless, wakeful (never sleeps, to see what a night is like), or all
  --map island       island or test
  --need 0.9         part of the games in which a careful bot has to do everything and live; 0 to look only for a broken game
  --jobs             processes at once; as many as there are cores if left out
  --seed 7           one game only, with a log of all that it does`;

const { values } = parseArgs({
  options: {
    seeds: { type: 'string', default: '20' }, from: { type: 'string', default: '1' }, days: { type: 'string', default: '3' }, style: { type: 'string', default: 'careful' },
    map: { type: 'string', default: 'island' }, need: { type: 'string', default: '0.9' }, jobs: { type: 'string' }, seed: { type: 'string' }, help: { type: 'boolean' },
  },
});

/** Seconds after which a game that does not end is given up. */
const PATIENCE = 180;

type Task = Pick<PlayOptions, 'seed' | 'days' | 'area' | 'style'>;
const start = (task: Task, log?: (line: string) => void): Result => play({ ...task, ears: new Signs(), ...(log && { log }) });

function number(name: 'seeds' | 'from' | 'days' | 'need' | 'jobs' | 'seed', least: number, whole = true): number {
  const n = Number(values[name]);
  if (Number.isFinite(n) && n >= least && (!whole || Number.isInteger(n))) return n;
  console.error(`--${name} has to be a number from ${least} on, not ${values[name]}\n\n${HELP}`);
  process.exit(2);
}

/** Plays all of them, a few at a time. A process that dies or does not answer counts as a broken game. */
async function playAll(tasks: readonly Task[], jobs: number): Promise<Result[]> {
  const results: Result[] = [];
  const todo = [...tasks];
  const hand = () =>
    new Promise<void>((done) => {
      let task: Task | undefined;
      let timer: NodeJS.Timeout | undefined;
      const child = fork(fileURLToPath(import.meta.url), [], { env: { ...process.env, BOT_CHILD: '1' } });
      const next = () => {
        clearTimeout(timer);
        task = todo.shift();
        if (!task) return child.disconnect();
        child.send(task);
        timer = setTimeout(() => child.kill(), PATIENCE * 1000);
      };
      child.on('message', (r: Result) => {
        results.push(r);
        next();
      });
      child.on('exit', (code, signal) => {
        clearTimeout(timer);
        if (!task) return done();
        results.push({ ...lostGame(task), broken: signal ? `did not end within ${PATIENCE} s` : `its process died (${code})` });
        // Somebody has to play the rest.
        void hand().then(done);
      });
      next();
    });
  await Promise.all(Array.from({ length: Math.min(jobs, tasks.length) }, hand));
  return results.sort((a, b) => a.seed - b.seed);
}

const lostGame = ({ seed }: Task): Result => ({
  seed, survived: false, days: 0, cause: null, hurt: { kept: 0, other: 0 }, lowest: { thirst: 0, warmth: 0, hunger: 0 }, made: {}, built: {}, eaten: 0, drunk: 0, nights: 0, asleep: 0,
  stuck: 0, snags: [], fights: 0, hitBy: 0, beaten: 0, busy: {}, broken: null,
});

async function main(): Promise<void> {
  if (values.help) return console.log(HELP);
  const area = values.map;
  const styles = (values.style === 'all' ? Object.keys(STYLES) : [values.style]) as StyleId[];
  if ((area !== 'island' && area !== 'test') || styles.some((s) => !Object.hasOwn(STYLES, s))) {
    console.error(HELP);
    process.exit(2);
  }
  const days = number('days', 1);
  const need = number('need', 0, false);
  const wrong: string[] = [];
  if (values.seed !== undefined) {
    const r = start({ seed: number('seed', 0), days, area, style: styles[0]! }, console.log);
    console.log(`\n${table([r])}\n\n${summary([r], `Seed ${r.seed}, ${styles[0]}`)}`);
    if (r.broken) wrong.push(r.broken);
  } else {
    const [seeds, from] = [number('seeds', 1), number('from', 0)];
    const jobs = values.jobs === undefined ? availableParallelism() : number('jobs', 1);
    for (const style of styles) {
      const began = Date.now();
      const results = await playAll(Array.from({ length: seeds }, (_, i) => ({ seed: from + i, days, area, style })), jobs);
      console.log(`\n${table(results)}\n\n${summary(results, `${days} days on the ${area === 'test' ? 'test map' : 'island'}, ${style} bot, seeds ${from} to ${from + seeds - 1}`)}`);
      console.log(`- ${((Date.now() - began) / 1000).toFixed(0)} s on ${Math.min(jobs, seeds)} processes.`);
      // Only the careful one is meant to live. The other is there to be compared with.
      wrong.push(...failures(results, style === 'careful' ? need : 0).map((w) => `${style}: ${w}`));
    }
  }
  if (!wrong.length) return;
  console.error(`\nFAILED\n${wrong.map((w) => `  ${w}`).join('\n')}\nSee all that one of them did with: npm run bot -- --days ${days} --map ${area} --style ${styles.join(' or ')} --seed N`);
  process.exitCode = 1;
}

if (process.env.BOT_CHILD) process.on('message', (task: Task) => process.send!(start(task)));
else await main();
