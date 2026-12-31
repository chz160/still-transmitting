import { readdirSync, readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { ITEMS } from '../../src/data/items.ts';
import { openSave } from '../../src/sim/save.ts';
import type { GameState } from '../../src/sim/types.ts';
import { FIXTURES, SEED, type Chapter } from '../helpers/playthrough/record.ts';

/** The two games that the browser goes on with (tests/e2e/playthrough-*.spec.ts). If one is no longer what its chapter begins with, this says so in a second and not after minutes in the browser. */
function open(name: string): GameState {
  const { saved } = JSON.parse(readFileSync(`${FIXTURES}/${name}.json`, 'utf8')) as Chapter;
  const opened = openSave(saved, '1');
  if (!('state' in opened)) throw new Error(opened.problem);
  expect(opened.state).toMatchObject({ seed: SEED, player: { area: 'island', captured: false, nth: 1 }, fallen: [] });
  return opened.state;
}

test('there are two, and both open in this version', () => {
  expect(readdirSync(FIXTURES).sort()).toEqual(['choir.json', 'evening.json']);
  for (const name of ['choir', 'evening']) open(name);
});

test('one is the evening on which a raid is on its way to a camp', () => {
  const { attention, structures } = open('evening');
  expect(attention.raid).not.toBeNull();
  expect(structures.filter((s) => s.done).map((s) => s.kind)).toEqual(expect.arrayContaining(['campfire', 'shelter']));
});

test('the other has all that the Choir and both endings need, and nothing of them has happened', () => {
  const { player, known, finale } = open('choir');
  expect(player.pack.map((s) => s.item)).toEqual(expect.arrayContaining(['filterMask', 'modulator']));
  expect(player.pack.some((s) => ITEMS[s.item].tool?.damage)).toBe(true);
  expect(known.found).toContain('choir');
  expect(finale).toMatchObject({ stage: 0, met: [], end: null });
});
