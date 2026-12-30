import { parseArgs } from 'node:util';
import { legacy } from '../tests/helpers/heir.ts';
import { ordeal } from '../tests/helpers/ordeal.ts';

/**
 * Looks for a way to lose what it takes to finish (GAME_DESIGN section 7, rule 8): games in which everything happens in any order, and people who come ashore after somebody has died anywhere
 * and have to get into the next cave with what they are told. `tests/sim/required.test.ts` has a short run of both. Prints the seed of whatever fails, and exits with an error then.
 */

const HELP = `npm run ordeal -- [options]
  --seeds 60         how many games, from seed 1 on (or --from)
  --from 1           the first seed
  --turns 60         things that happen in each
  --heirs 9          how many deaths after which the bot has to find its way
  --seed 7           one game only, with a list of all that happens in it
  --heir 7           one death only, with all that the bot does after it`;

const { values } = parseArgs({
  options: { seeds: { type: 'string', default: '60' }, from: { type: 'string', default: '1' }, turns: { type: 'string', default: '60' }, heirs: { type: 'string', default: '9' }, seed: { type: 'string' }, heir: { type: 'string' }, help: { type: 'boolean' } },
});
const number = (name: 'seeds' | 'from' | 'turns' | 'heirs' | 'seed' | 'heir'): number => {
  const n = Number(values[name]);
  if (Number.isInteger(n) && n >= 0 && values[name]?.trim()) return n;
  console.error(`--${name} has to be a whole number, not ${values[name]}\n\n${HELP}`);
  process.exit(2);
};

if (values.help) {
  console.log(HELP);
  process.exit(0);
}
const only = values.seed !== undefined || values.heir !== undefined;
const range = (from: number, n: number) => Array.from({ length: n }, (_, i) => from + i);
const [from, turns] = [number('from'), number('turns')];
const games = values.seed !== undefined ? [number('seed')] : only ? [] : range(from, number('seeds'));
const deaths = values.heir !== undefined ? [number('heir')] : only ? [] : range(from, number('heirs'));
const began = Date.now();
const wrong: string[] = [];
const did: Record<string, number> = {};
let survivors = 0;
for (const seed of games) {
  try {
    const o = ordeal(seed, turns, { log: only ? console.log : undefined });
    survivors += o.survivors;
    for (const [what, n] of Object.entries(o.did)) did[what] = (did[what] ?? 0) + n;
  } catch (e) {
    wrong.push((e as Error).message);
  }
}
for (const seed of deaths) {
  const { log, seconds, story, through } = legacy(seed);
  if (only) console.log(log.join('\n'));
  console.log(`- heir ${seed}: ${story}: ${seconds < 0 ? 'NOT FOUND' : `there after ${seconds.toFixed(0)} s, by way of ${through.join(', ')}`}`);
  if (seconds < 0) wrong.push(`heir ${seed}, ${story}: did not get there\n  ${log.slice(-10).join('\n  ')}`);
}
if (games.length) console.log(`\n${games.length} games from seed ${games[0]}, ${survivors} survivors: ${Object.entries(did).map(([what, n]) => `${what} ${n}`).join(', ')}`);
console.log(`${((Date.now() - began) / 1000).toFixed(0)} s, ${wrong.length} went wrong.`);
if (wrong.length) {
  console.error(`\nFAILED\n${wrong.join('\n')}\nSee all of one with: npm run ordeal -- --turns ${turns} --seed N, or --heir N`);
  process.exitCode = 1;
}
