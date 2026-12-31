import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { GATHERING } from '../../src/data/raidScene.ts';
import { stored } from '../helpers/address.ts';
import { Hands } from '../helpers/playthrough/hands.ts';
import { FIXTURES, SEED, type Chapter } from '../helpers/playthrough/record.ts';

/**
 * The third evening of a game, played by touch alone: once by somebody who stands by their camp, and once by somebody who goes out to those who come, is taken, gets out, and dies. Then another survivor finds what is left.
 * Both begin with the same save. It was made by `helpers/playthrough/record.ts`, which has played the days before without a browser.
 */

test.use({ storageState: stored({}) });
test.describe.configure({ timeout: 600_000 });

const { saved, camp } = JSON.parse(readFileSync(`${FIXTURES}/evening.json`, 'utf8')) as Chapter;

test('a raid', async ({ page }, info) => {
  const hands = await Hands.open(page, info, { saved });
  await expect(page.locator('.page.paused h2')).toContainText('Paused');
  await hands.picture('comes back');
  await hands.sit({ seed: SEED, camp, awake: true });
  await hands.leave('pause');

  // Before they come it is quiet, there is a glow behind the trees, and a scene shows who is on the way.
  expect(await hands.play('the scene before the first raid', () => false, 60, { scenes: true })).toBe(`scene ${GATHERING.id}`);
  await hands.frames(20, 100);
  await hands.picture('raid scene');
  await hands.watch();
  await expect(page.locator('.gathering')).toBeVisible();
  await hands.picture('raid glow');
  await hands.play('they are there', ({ has }) => has('raid'), 90);
  await hands.play('they strike what was built', ({ has }) => has('pieceHit') || has('playerHurt'), 60);
  await hands.picture('raid');
  await hands.play('somebody has gone down', ({ has }) => has('keptDown') || has('keptHit', { dead: true }), 120);
  await hands.picture('raid fight');
  await hands.play('the raid is over', ({ sim }) => sim.state.attention.raid === null || sim.state.attention.raid.over, 240);
  await hands.picture('raid over');
  const { day, captured, down } = await hands.see(({ day, sim, has }) => ({ day, captured: sim.state.player.captured, down: has('keptDown') || has('keptHit', { dead: true }) }));
  expect({ day, captured, down }).toEqual({ day: 3, captured: false, down: true });
  await hands.report();
});

test('capture, the way out, the end, and what the next one finds', async ({ page }, info) => {
  const hands = await Hands.open(page, info, { saved });
  await hands.sit({ seed: SEED, camp, awake: true });
  await hands.leave('pause');
  const first = await hands.see(({ sim }) => sim.state.player.name);

  // Nobody defends themselves here.
  await hands.wish({ to: 'fall' });
  expect(await hands.play('the first fall', () => false, 200, { pages: ['captured'] })).toBe('captured');
  await expect(page.locator('.page.captured h2')).toHaveText('Taken alive');
  await hands.picture('captured');
  await hands.leave('captured');
  expect(await hands.see(({ sim, has }) => ({ area: sim.area.id, held: sim.state.player.held, bag: sim.state.player.pack.length, fell: has('captured') }))).toEqual({ area: 'tidewell', held: true, bag: 0, fell: true });
  await hands.frames(60);
  await hands.picture('cell');

  // Out by the door, with the bag that lies in the next room.
  await hands.wish({ to: 'live' });
  await hands.play('the door of the cell is broken', ({ has }) => has('nodeGone', { kind: 'cellDoor' }), 60);
  await hands.play('the bag is back', ({ sim }) => sim.state.player.pack.length > 3, 90);
  await hands.picture('bag back');
  await hands.play('the light of day', ({ sim }) => !sim.area.cave, 150);
  await hands.picture('out of the cave');

  // Down again to those who are blind.
  await hands.wish({ to: 'fall', in: 'tidewell' });
  expect(await hands.play('the last fall', () => false, 200, { pages: ['defeat'] })).toBe('defeat');
  await expect(page.locator('.page.ended h2')).toHaveText(first);
  await hands.picture('died');
  await hands.leave('defeat');
  await hands.watch(12);
  await hands.wish({ to: 'live' });
  const next = await hands.see(({ sim }) => ({ name: sim.state.player.name, nth: sim.state.player.nth, before: sim.state.fallen.map((f) => f.name), area: sim.area.id, left: sim.state.fallen[0]!.left, home: sim.state.fallen[0]!.home }));
  expect(next).toMatchObject({ nth: 2, before: [first], area: 'island', left: 'ruin' });
  expect(next.name).not.toBe(first);
  await hands.picture('next survivor');

  // The one who holds the phone knows where the camp was.
  await hands.wish({ to: 'go', at: { x: next.home!.x, y: next.home!.y }, near: 9 });
  expect(await hands.play('the journal in the ruin', () => false, 420, { pages: ['journal'] })).toBe('journal');
  await expect(page.locator('.page').filter({ hasText: first })).toBeVisible();
  await hands.picture('journal');
  await hands.leave('journal');
  await hands.picture('ruin');
  expect(await hands.see(({ sim }) => sim.state.fallen[0]!.journal.read)).toBe(true);
  await hands.report();
});
