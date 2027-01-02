import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { blank, type Result } from '../../src/bot/play.ts';
import { passed } from '../../src/bot/report.ts';
import { ENDS } from '../../src/data/after.ts';
import { STYLES } from '../../src/data/bot.ts';
import { WAITS } from '../helpers/busy.ts';

const bot = (...args: string[]) => botWith([], ...args);
/** Seconds of processor time, for the bot itself and for each process that it starts. Whatever takes longer never ends. By the clock on the wall, a busy machine would look the same. */
const MOST = 100;
const botWith = (preload: string[], ...args: string[]) => {
  const node = [process.execPath, '--import', 'tsx', ...preload, 'scripts/bot.ts', ...args];
  // The clock on the wall is only for one that waits for something that never comes.
  const r = spawnSync('sh', ['-c', `ulimit -t ${MOST} && exec "$@"`, 'sh', ...node], { encoding: 'utf8', timeout: WAITS });
  return { code: r.status, out: r.stdout, err: r.stderr };
};

it('prints a table with a row for each seed, and exits without an error if all is well', () => {
  const { code, out, err } = bot('--seeds', '3', '--from', '30', '--days', '1', '--jobs', '2');
  expect(err).toBe('');
  expect(code).toBe(0);
  expect(out).toMatch(/\| seed \| days \|/);
  for (const seed of [30, 31, 32]) expect(out).toMatch(new RegExp(`^\\| +${seed} \\|`, 'm'));
  expect(out).toContain('3 of 3 did everything and lived');
});

it('exits with an error if too few did it, and says so', () => {
  // More than there are, so that no bot is good enough.
  const { code, out, err } = bot('--seeds', '1', '--days', '1', '--need', '2');
  expect(code).toBe(1);
  expect(out).toMatch(/\| seed \| days \|/);
  expect(err).toContain('only 1 of 1 did everything and lived; 2 are needed');
});

it('exits with an error if the only game was not good enough, however it was asked for', () => {
  const fasting = ['--import', './tests/helpers/fastingBot.ts'];
  const all = botWith(fasting, '--seeds', '1', '--from', '17', '--days', '1');
  const one = botWith(fasting, '--seed', '17', '--days', '1');
  for (const r of [all, one]) {
    expect(r.out).toContain('0 of 1 did everything and lived');
    expect(r.out).toMatch(/food drink \|$/m);
    expect(r.err).toContain('only 0 of 1 did everything and lived; 1 are needed');
    expect(r.code).toBe(1);
  }
  expect(botWith(fasting, '--seed', '17', '--days', '1', '--need', '0').code).toBe(0);
  // The other styles are only there to be compared with, unless somebody asks for more.
  const careless = ['--seed', '17', '--days', '1', '--style', 'careless'];
  expect(botWith(fasting, ...careless).code).toBe(0);
  const asked = botWith(fasting, ...careless, '--need', '0.6');
  expect(asked.err).toContain('careless: only 0 of 1 did everything and lived; 1 are needed');
  expect(asked.code).toBe(1);
});

it('counts a process that dies or never ends as a broken game, and plays the rest', () => {
  const bad = ['--import', './tests/helpers/badBot.mjs'];
  // One process, so that somebody has to take over from the one that died. Nothing else could make this run fail.
  const died = botWith(bad, '--seeds', '4', '--from', '1', '--days', '1', '--jobs', '1', '--need', '0', '--patience', '2');
  expect(died.err).toContain('seed 2: its process died (7)');
  expect(died.err).toContain('seed 3: did not end within 2 s');
  expect(died.code).toBe(1);
  for (const [seed, end] of [[1, 'alive'], [2, 'BROKEN'], [3, 'BROKEN'], [4, 'alive']]) expect(died.out).toMatch(new RegExp(`^\\| +${seed} \\| +[\\d.]+ \\| +${end} \\|`, 'm'));
});

it('tells what one of them does', () => {
  const one = bot('--seed', '4', '--days', '1');
  expect(one.code).toBe(0);
  expect(one.out).toMatch(/^day 1 .* goals: /m);
});

it('names every style, map and end that it takes in its help, and no other style', () => {
  const { code, out, err } = bot('--help');
  expect([code, err]).toEqual([0, '']);
  const line = (option: string) => out.split('\n').find((l) => l.trimStart().startsWith(`--${option} `))!;
  // Without what stands in brackets about one of them.
  const styles = line('style').replace(/^ *--style +\S+ +/, '').replace(/\([^)]*\)/g, '').split(/,|\bor\b/).map((s) => s.trim()).filter(Boolean);
  expect(styles.sort()).toEqual([...Object.keys(STYLES), 'all'].sort());
  for (const end of [...ENDS, 'both']) expect(line('end')).toMatch(new RegExp(`\\b${end}\\b`));
  for (const map of ['island', 'test']) expect(line('map')).toMatch(new RegExp(`\\b${map}\\b`));
});

it('takes the ends in turn by the seed with --end both, as a story does if nothing is said, and one end for all if it is named', () => {
  /** What each process was told to play, without playing it. */
  const ends = (...args: string[]) => {
    const { out } = botWith(['--import', './tests/helpers/toldBot.mjs'], '--seeds', '4', '--from', '5', '--days', '1', '--need', '0', '--jobs', '2', ...args);
    return Object.fromEntries([...out.matchAll(/^told (\d+) (\w+)$/gm)].map(([, seed, end]) => [seed, end]));
  };
  // By the seed and not by the place in the row, so that `--seed 6` plays the same game once more.
  const turns = { 5: 'silence', 6: 'transmit', 7: 'silence', 8: 'transmit' };
  expect(ends('--end', 'both')).toEqual(turns);
  expect(ends('--story')).toEqual(turns);
  expect(ends('--end', 'transmit')).toEqual({ 5: 'transmit', 6: 'transmit', 7: 'transmit', 8: 'transmit' });
  expect(ends()).toEqual({ 5: 'none', 6: 'none', 7: 'none', 8: 'none' });
});

it('fails if a story does not come to its end in time, and writes all of it down', () => {
  const dir = mkdtempSync(join(tmpdir(), 'bot-'));
  try {
    const file = join(dir, 'story.json');
    const { code, out, err } = bot('--story', '--seeds', '2', '--days', '1', '--jobs', '1', '--json', file);
    expect(code).toBe(1);
    expect(out).toContain('0 of 2 came to the end');
    for (const seed of [1, 2]) {
      expect(out).toMatch(new RegExp(`^\\| +${seed} \\| +NOT FINISHED \\|`, 'm'));
      expect(err).toMatch(new RegExp(`careful: seed ${seed}: did not finish the story in 1 days`));
    }
    // What was seen and done until then is there all the same.
    const all = JSON.parse(readFileSync(file, 'utf8')) as Result[];
    expect(all.map((r) => r.seed)).toEqual([1, 2]);
    for (const r of all) expect(r).toMatchObject({ stood: true, finished: null, deaths: [], caves: {}, met: { weather: expect.arrayContaining(['clear']) as unknown } });
  } finally {
    rmSync(dir, { recursive: true });
  }
});

it.each([
  [['--style', 'perfect'], 'no style perfect'], [['--map', 'moon'], 'no map moon'], [['--end', 'happily'], 'no end happily'], [['--seeds', 'many'], '--seeds has to be a whole number from 1 on, not many'],
  [['--seed', '-1'], '--seed has to be a whole number from 0 on, not -1'], [['--seed=-1'], '--seed has to be a whole number from 0 on, not -1'], [['--sed', '4'], "'--sed'"],
  [['--need', '-1'], '--need has to be a number from 0 on, not -1'], [['--from', '-3'], '--from has to be a whole number from 0 on, not -3'],
  [['--seed='], '--seed needs a value: a whole number from 0 on'], [['--from', ' ', '--seeds', '1'], '--from needs a value'],
  [['--days', '40000', '--seeds', '1'], '--days has to be a whole number from 1 to 1000, not 40000'], [['--days', '1e300'], 'from 1 to 1000, not 1e300'],
  [['--story', '--after', 'dusk'], '--after has to be a number from 0 to 1000, not dusk'],
  [['--patience', '3000000', '--seeds', '1'], '--patience has to be a whole number from 1 to 2000000, not 3000000'],
])('refuses %j, says why and shows how it is done', (args, says) => {
  const { code, out, err } = bot(...args);
  expect(code).toBe(2);
  expect(out).toBe('');
  expect(err).toContain(says);
  expect(err).toContain('npm run bot -- [options]');
  expect(err).not.toMatch(/^ +at /m);
});

it('judges what several runs have written as one, and plays nothing for it', () => {
  const dir = mkdtempSync(join(tmpdir(), 'bot-'));
  try {
    const game = { ...blank(1, 'careless'), survived: true, made: { stoneAxe: 1 }, built: { campfire: 1, shelter: 1 }, eaten: 1, drunk: 1, nights: 1 } satisfies Result;
    const write = (name: string, games: Result[]) => {
      writeFileSync(join(dir, name), JSON.stringify(games));
      return join(dir, name);
    };
    // Each of the files on its own would be one good and one bad run.
    const lost = (seed: number): Result => ({ ...game, seed, survived: false, cause: 'kept' });
    const a = write('a.json', [1, 2, 3, 4].map((seed) => ({ ...game, seed })));
    const b = write('b.json', [{ ...game, seed: 5 }, lost(6), lost(7), lost(8)]);
    expect([passed(game), passed(lost(1))]).toEqual([true, false]);
    expect(bot('--read', `${a},${b}`, '--need', '0.625')).toMatchObject({ code: 0, err: '' });
    const bad = bot('--read', `${a},${b}`, '--need', '0.65');
    expect(bad.code).toBe(1);
    expect(bad.err).toContain('only 5 of 8 did everything and lived; 6 are needed');
    expect(bot('--read', `${a},${write('c.json', [{ ...game, seed: 9, broken: 'no' }])}`, '--need', '0')).toMatchObject({ code: 1 });
    // Nothing that is missing may pass for good.
    for (const files of [`${a},${join(dir, 'gone.json')}`, `${a},${write('none.json', [])}`, `${a},${a}`]) expect(bot('--read', files, '--need', '0.5').code, files).toBe(2);
    expect(bot('--read', a).code).toBe(2);
    // A machine that stopped half way: what is there would do, but not all of it is there.
    expect(bot('--read', `${a},${b}`, '--games', '8', '--need', '0.625')).toMatchObject({ code: 0, err: '' });
    expect(bot('--read', `${a},${b}`, '--games', '9', '--need', '0.625')).toMatchObject({ code: 2, err: expect.stringContaining('there are only 8 games') });
    expect(bot('--games', '8').code).toBe(2);
  } finally {
    rmSync(dir, { recursive: true });
  }
});
