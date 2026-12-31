import { writeFileSync } from 'node:fs';
import type { ItemId } from '../../../src/data/items.ts';
import { TIME } from '../../../src/data/light.ts';
import { newGame } from '../../../src/sim/newGame.ts';
import type { Point } from '../../../src/sim/path.ts';
import { cloneState, seal, type Saved } from '../../../src/sim/save.ts';
import type { Sim } from '../../../src/sim/sim.ts';
import { dayTime } from '../../../src/sim/systems/time.ts';
import type { GameState } from '../../../src/sim/types.ts';
import { Person } from './person.ts';

/**
 * Plays the days that lie between two chapters of the playthrough, which would take too long by touch in CI, and keeps the game as it is then. `npx tsx tests/helpers/playthrough/record.ts` writes
 * them anew. That is not needed after every change: an old save opens in a new version, as on a player's phone (`tests/sim/playthrough-saves.test.ts`).
 *
 * All that happens in them is played, by `Person` and in ticks of `Sim`. Nothing is put into the state.
 */

/** The island that all chapters are about. */
export const SEED = 4;
export interface Chapter {
  saved: Saved;
  /** Where the one who lives there has their camp. The save does not say so, and a person who goes on would know. */
  camp: Point;
}
export const FIXTURES = 'tests/fixtures/playthrough';

function play(sim: Sim, who: Person, what: string, until: () => boolean, days: number, each = () => {}): void {
  const end = sim.seconds + days * TIME.day;
  while (!until()) {
    if (sim.seconds > end) throw new Error(`Not in ${days} days: ${what}`);
    sim.step(who.think(sim));
    each();
  }
  console.log(`day ${(sim.seconds / TIME.day + 1).toFixed(2)}: ${what}`);
}

function keep(name: string, state: GameState, camp: Point | null): void {
  if (!camp) throw new Error('They have no camp');
  const chapter: Chapter = { saved: seal(state, 1, 'playthrough', '0'), camp };
  writeFileSync(`${FIXTURES}/${name}.json`, `${JSON.stringify(chapter)}\n`);
  console.log(`${name}: ${(JSON.stringify(chapter).length / 1024).toFixed(0)} KB`);
}

/** Somebody loud lives there, until the evening of the first day on which the Kept have had enough of it. */
function evening(): void {
  const sim = newGame({ seed: SEED, area: 'island' });
  const who = new Person({ seed: SEED });
  play(sim, who, 'has a camp', () => sim.seconds > 1.2 * TIME.day, 2);
  who.wish = { to: 'be loud' };
  play(sim, who, 'a raid is on its way', () => sim.state.attention.raid !== null, 6);
  keep('evening', cloneState(sim.state), who.bot.mind.camp);
}

/** Somebody careful has got everything out of the caves that it takes to finish the story, and has just seen the mouth of the Choir. */
function choir(): void {
  const sim = newGame({ seed: SEED, area: 'island' });
  const who = new Person({ seed: SEED, end: 'transmit' });
  const has = (item: ItemId) => sim.state.player.pack.some((s) => s.item === item);
  play(sim, who, 'has the modulator', () => has('modulator') && !sim.area.cave, 20);
  play(sim, who, 'sees the mouth of the Choir', () => sim.state.known.found.includes('choir') && dayTime(sim) < TIME.duskStarts / 2, 10);
  if (!has('modulator')) throw new Error('The modulator is not in the bag');
  keep('choir', cloneState(sim.state), who.bot.mind.camp);
}

if (process.argv[1]?.endsWith('record.ts')) {
  for (const f of [evening, choir]) if (!process.argv[2] || process.argv[2] === f.name) f();
}
