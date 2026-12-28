import { spawnSync } from 'node:child_process';
import { expect, it } from 'vitest';

const bot = (...args: string[]) => {
  const r = spawnSync(process.execPath, ['--import', 'tsx', 'scripts/bot.ts', ...args], { encoding: 'utf8', timeout: 100_000 });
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

it('tells what one of them does, and refuses what it does not know', () => {
  const one = bot('--seed', '4', '--days', '1', '--map', 'test');
  expect(one.code).toBe(0);
  expect(one.out).toMatch(/^day 1 .* goals: /m);
  expect(bot('--style', 'perfect').code).toBe(2);
  expect(bot('--seeds', 'many').code).toBe(2);
});
