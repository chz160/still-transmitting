import { readdirSync, readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { STYLES } from '../../src/data/bot.ts';

// Files that are kept out of the even split and then not run on their own would never run again, and nobody would see it.
test('every file of browser tests runs in one part of CI', () => {
  const yml = readFileSync('.github/workflows/ci.yml', 'utf8');
  const parts = /part: \[(.*)\]/.exec(yml)![1]!.split(', ');
  const apart = /APART: (.*)/.exec(yml)![1]!.split('|');
  const shards = parts.filter((p) => /^\d+$/.test(p));
  expect(parts.filter((p) => !shards.includes(p))).toEqual(apart);
  expect(shards).toEqual(shards.map((_, i) => `${i + 1}`));
  // Word for word: a wrong condition or a wrong number of parts leaves tests out while every job stays green.
  expect(yml).toContain(`
      - if: \${{ !contains(env.APART, matrix.part) }}
        run: npm run test:e2e -- --grep-invert "(\${APART})\\.spec" --shard=\${{ matrix.part }}/${shards.length}
      - if: \${{ contains(env.APART, matrix.part) }}
        run: npm run test:e2e -- "/\${{ matrix.part }}\\.spec"
`);
  const files = readdirSync('tests/e2e').filter((f) => f.endsWith('.spec.ts'));
  // Each takes out its own file and no other whose name ends alike.
  for (const name of apart) expect(files.filter((f) => f.includes(`${name}.spec`))).toEqual([`${name}.spec.ts`]);
});

// The game played from its beginning to both ends, by touch (#42). The jobs only say something about main if they run there.
test('every part of the playthrough has a machine of its own, on every merge', () => {
  const yml = readFileSync('.github/workflows/ci.yml', 'utf8');
  const apart = /APART: (.*)/.exec(yml)![1]!.split('|');
  const parts = readdirSync('tests/e2e').filter((f) => f.startsWith('playthrough')).map((f) => f.replace('.spec.ts', ''));
  expect(parts).toEqual(['playthrough-days', 'playthrough-end', 'playthrough-raid']);
  expect(apart).toEqual(expect.arrayContaining(parts));
  expect(/^on:\n([\s\S]*?)\n\S/m.exec(yml)![1]).toMatch(/push:\n\s+branches: \[main\]/);
});

test('both halves of the simulation tests run, and the file that is kept out of them', () => {
  const yml = readFileSync('.github/workflows/ci.yml', 'utf8');
  const apart = 'tests/sim/story.test.ts';
  expect(yml).toContain(`        tests: [--exclude ${apart} --shard=1/2, --exclude ${apart} --shard=2/2, ${apart}]\n`);
  expect(yml).toContain('      - run: npm run test:sim -- ${{ matrix.tests }}\n');
  expect(readdirSync('tests/sim')).toContain('story.test.ts');
});

// The automated player runs in several jobs since #217. A run that is in none of them, or in one that does not fail with it, would be gone without a sign.
test('every run of the automated player beside the stories is in one of three jobs, each of them once', () => {
  const yml = readFileSync('.github/workflows/ci.yml', 'utf8');
  const TABLE = ' | tee -a "$GITHUB_STEP_SUMMARY"';
  const HAS = {
    bot: ['bot -- --seeds 20', 'bot -- --seeds 5 --from 21 --style all --need 0', 'bot -- --seeds 4 --from 5 --days 10 --need 0'],
    careless: ['bot -- --seeds 20 --from ${{ matrix.from }} --days 10 --style careless --need 0 --json careless-${{ matrix.from }}.json'],
    danger: ['bot -- --read careless-21.json,careless-41.json --games 40 --need 0.65', 'ordeal -- --seeds 60 --heirs 24'],
  };
  for (const [name, runs] of Object.entries(HAS)) {
    const job = new RegExp(`^ {2}${name}:\\n([\\s\\S]*?)(?=^ {2}(?:#|\\w))`, 'm').exec(yml)![1]!;
    expect([...job.matchAll(/^ +- run: (.*)$/gm)].map((m) => m[1]), name).toEqual(['npm ci', ...runs.map((r) => `npm run ${r}${TABLE}`)]);
    // The tables go through a pipe, as in `story`.
    expect(job).toContain('run: { shell: bash }');
    // Only the one that judges waits for others, and it runs whatever has become of them.
    expect(name === 'danger' ? job.replace('    needs: careless\n', '').replace('    if: ${{ !cancelled() }}\n', '') : job).not.toMatch(/continue-on-error|\bif: |\bneeds: /);
  }
  const all = [...yml.matchAll(/npm run (?:bot|ordeal) .*/g)].map(([run]) => run).filter((run) => !run.includes('--story'));
  expect(all).toHaveLength(Object.values(HAS).flat().length);
});

// Nobody would notice otherwise if a number of the balance made the island far deadlier for those who play carelessly (#40).
test('somebody careless plays ten days on enough seeds to tell, on every merge', () => {
  const yml = readFileSync('.github/workflows/ci.yml', 'utf8');
  const job = (name: string) => new RegExp(`^ {2}${name}:\\n([\\s\\S]*?)(?=^ {2}(?:#|\\w))`, 'm').exec(yml)![1]!;
  const from = /from: \[(.*)\]/.exec(job('careless'))![1]!.split(', ').map(Number);
  const seeds = Number(/- run: npm run bot -- --seeds (\d+) --from \$\{\{ matrix\.from \}\} --days 10 --style careless /.exec(job('careless'))![1]);
  // Each seed once, and all of them in what is judged.
  expect(new Set(from.flatMap((f) => Array.from({ length: seeds }, (_, i) => f + i))).size).toBe(from.length * seeds);
  expect(from.length * seeds).toBeGreaterThanOrEqual(40);
  const [, files, games, need] = /- run: npm run bot -- --read (\S+) --games (\d+) --need ([\d.]+) \| tee -a "\$GITHUB_STEP_SUMMARY"\n/.exec(job('danger'))!;
  expect(files!.split(',')).toEqual(from.map((f) => `careless-${f}.json`));
  expect(Number(games)).toBe(from.length * seeds);
  expect(Number(need)).toBeGreaterThanOrEqual(0.65);
});

// The same for the games that are played through (#35): twenty in a row, and some in which somebody dies, on every merge.
test('the whole story is played on seeds 1 to 20 and after a death, whenever something is merged', () => {
  const yml = readFileSync('.github/workflows/ci.yml', 'utf8');
  expect(yml).toMatch(/^on:\n {2}pull_request:\n {2}push:\n {4}branches: \[main\]\n/m);
  const job = /^ {2}story:\n([\s\S]*?)(?=^ {2}(?:#|\w))/m.exec(yml)![1]!;
  const games = /games: \[(.*)\]/.exec(job)![1]!.split(', ').map((g) => /^(\w+) --from (\d+) --seeds (\d+)$/.exec(g)!.slice(1));
  const seeds = (style: string) => games.filter(([s]) => s === style).flatMap(([, from, n]) => Array.from({ length: Number(n) }, (_, i) => Number(from) + i));
  expect(seeds('careful')).toEqual(Array.from({ length: 20 }, (_, i) => i + 1));
  expect(STYLES.reckless.learns).toBe('careful');
  expect(seeds('reckless').length).toBeGreaterThanOrEqual(4);
  // The table goes through a pipe, and without this shell the job would be green whatever comes before it.
  expect(job).toContain('run: { shell: bash }');
  expect(job).toMatch(/- run: npm run bot -- --story --patience 400 --json story\.json --style \$\{\{ matrix\.games \}\} \| tee -a "\$GITHUB_STEP_SUMMARY"\n/);
  expect(job.match(/continue-on-error|\bif: (?!always\(\)\n)/)).toBeNull();
  // Ten games on four processes, each of them ended after its patience: that has to fit into the job, or it would be stopped without a table.
  const most = Math.max(...games.map(([, , n]) => Math.ceil(Number(n) / 4))) * 400;
  expect(Number(/timeout-minutes: (\d+)/.exec(job)![1]) * 60).toBeGreaterThan(most + 60);
});
