import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { stored } from '../helpers/address.ts';
import { Hands, PHONES } from '../helpers/playthrough/hands.ts';
import { FIXTURES, SEED, type Chapter } from '../helpers/playthrough/record.ts';

/**
 * The end of the story, played by touch alone: into the Choir, Vale, the Warden, the choice, and both endings. It begins with a save that `helpers/playthrough/record.ts` has made by playing the
 * days before without a browser, a few seconds before the mouth of the Choir. The second ending goes on from what the phone had kept when the choice came up.
 */

test.use({ storageState: stored({}) });
test.describe.configure({ timeout: 600_000 });

const { saved, camp } = JSON.parse(readFileSync(`${FIXTURES}/choir.json`, 'utf8')) as Chapter;

test('the Choir, the Warden and both endings', async ({ page, browser }, info) => {
  const hands = await Hands.open(page, info, { saved });
  await hands.sit({ seed: SEED, camp, end: 'transmit' });
  await hands.leave('pause');
  await hands.play('goes into the Choir', ({ sim }) => sim.area.id === 'choir', 90);
  await hands.frames(60);
  await hands.picture('choir');

  // She is met in a scene, and talks on pages.
  await hands.play('the last room', ({ has }) => has('met', { who: 'vale' }), 240);
  await hands.watch();
  expect(await hands.play('Vale talks', () => false, 60, { pages: ['talk'] })).toBe('talk');
  await hands.picture('vale');
  const pages = Number(/of (\d+)/.exec(await page.locator('.talk .dim').innerText())![1]);
  for (let i = 1; i < pages; i++) {
    await expect(page.locator('.talk .dim')).toHaveText(`${i} of ${pages}`);
    await hands.awake();
    await hands.tap('.talk [data-act="on"]');
  }
  await expect(page.locator('.talk .dim')).toHaveText(`${pages} of ${pages}`);
  await hands.leave('talk');

  // He gets up, and changes twice before he sits down for good.
  await hands.play('the Warden gets up', ({ has }) => has('wardenTurn', { to: 1 }), 90);
  await hands.play('he has struck', ({ has }) => has('wardenStrike'), 60);
  await hands.picture('warden');
  await hands.play('his second way to fight', ({ has }) => has('wardenTurn', { to: 2 }), 200);
  await hands.play('it goes dark', ({ has }) => has('wardenTurn', { to: 3 }), 200);
  await hands.frames(60);
  await hands.picture('warden in the dark');
  await hands.play('he is beaten', ({ has }) => has('wardenTurn', { to: 4 }), 200);
  const fight = await hands.see(({ sim, diary }) => ({
    hits: diary.filter((l) => l.type === 'keptHit').length, dodges: diary.filter((l) => l.type === 'dodge').length, defeated: sim.state.player.defeated, captured: sim.state.player.captured,
  }));
  expect(fight).toMatchObject({ defeated: false, captured: false });
  expect(fight.hits).toBeGreaterThan(4);
  expect(fight.dodges).toBeGreaterThan(0);
  await hands.picture('warden beaten');

  // Both ends are offered, and nothing is decided by the first tap.
  expect(await hands.play('the choice', () => false, 90, { pages: ['choice'] })).toBe('choice');
  await hands.picture('choice');
  // On a second phone the same game comes to the other end.
  const there = await browser.newContext({ viewport: PHONES[0], isMobile: true, hasTouch: true, baseURL: info.project.use.baseURL!, storageState: stored({}) });
  const other = await Hands.open(await there.newPage(), info, await hands.phone());

  await expect(page.locator('.page.decide')).toContainText('It cannot be undone.');
  await hands.awake();
  await hands.tap('[data-act="silence"]');
  await expect(page.locator('.page.surely')).toBeVisible();
  await hands.picture('surely');
  expect(await hands.see(({ sim }) => sim.state.finale.end)).toBeNull();
  await hands.awake();
  await hands.tap('[data-act="do"]');
  await hands.frames(20, 100);
  await hands.picture('silence');
  expect(await hands.watch(), 'seconds of the scene').toBeGreaterThan(15);
  await expect(page.locator('.page.credits')).toContainText('silenced the beacon');
  await hands.picture('credits');
  await hands.leave('credits');
  await expect(page.locator('.page.after')).toContainText('The mast is dark.');
  await hands.picture('after silence');
  await hands.leave('after');
  await hands.play('some steps on the island', ({ sim, diary }) => !sim.area.cave && sim.state.finale.end?.at === 'back' && diary.length > 0, 60);
  // What was said to them in the cave does not come along.
  await expect(page.locator('.toasts')).not.toContainText('The way to the root is open');
  await hands.frames(60);
  await hands.picture('back on the island');
  await hands.report();

  // The other one.
  await other.sit({ seed: SEED, camp, end: 'transmit' });
  await other.leave('pause');
  expect(await other.play('the choice', () => false, 60, { pages: ['choice'] })).toBe('choice');
  await other.awake();
  await other.tap('[data-act="transmit"]');
  await other.awake();
  await other.picture('surely transmit');
  await other.tap('[data-act="do"]');
  await other.frames(20, 100);
  await other.picture('transmit');
  expect(await other.watch(), 'seconds of the scene').toBeGreaterThan(15);
  await expect(other.page.locator('.page.credits')).toContainText('gave the beacon a voice');
  await other.leave('credits');
  await expect(other.page.locator('.page.after')).toContainText('The beacon speaks');
  await other.picture('after transmit');
  expect(await other.see(({ sim }) => [sim.state.finale.end?.choice, sim.state.player.pack.some((s) => s.item === 'modulator')])).toEqual(['transmit', false]);
  await other.leave('after');
  expect(await other.see(({ sim }) => [sim.area.id, sim.state.finale.end?.at])).toEqual(['island', 'back']);
  await other.report();
  await other.page.context().close();
});
