import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { SAVE_VERSION } from '../src/sim/save.ts';
import { MAPS, richGame } from '../tests/helpers/richGame.ts';
import { changes, readShape, type Shape } from '../tests/helpers/shape.ts';

/** Stores a game of the present version on each map, and the shape of its state, for the tests. Run it once for each new `SAVE_VERSION`. */

const base = `tests/fixtures/saves/v${SAVE_VERSION}`;
const now = readShape();
const text = `${JSON.stringify(now, null, 1)}\n`;

if (existsSync(`${base}.shape.json`)) {
  const stored = JSON.parse(readFileSync(`${base}.shape.json`, 'utf8')) as Shape;
  const list = changes(stored, now);
  if (list.length) {
    console.error(`Version ${SAVE_VERSION} is stored already, and the state no longer looks like that:\n  ${list.join('\n  ')}`);
    console.error('Raise SAVE_VERSION in src/sim/save.ts, add a migration and run this again. "Saves" in docs/ARCHITECTURE.md has the steps.');
    process.exit(1);
  }
  // The stored game stays as it is. It stands for what players have.
  writeFileSync(`${base}.shape.json`, text);
  console.log(`Version ${SAVE_VERSION} is stored already. Its lists of names are up to date.`);
} else {
  writeFileSync(`${base}.shape.json`, text);
  const games = MAPS.map((map) => (map === 'test' ? `${base}.json` : `${base}.${map}.json`));
  MAPS.forEach((map, i) => writeFileSync(games[i]!, `${JSON.stringify(richGame('work', map).state)}\n`));
  console.log(`Stored ${games.join(', ')} and ${base}.shape.json. Commit all of them.`);
}
