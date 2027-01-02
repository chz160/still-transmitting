import { expect, test } from '@playwright/test';
import { PROMPTS } from '../../src/data/teaching.ts';
import { OPENING } from '../../src/data/scenes.ts';
import type { Point } from '../../src/sim/path.ts';
import { stored } from '../helpers/address.ts';
import { Hands, type Phone } from '../helpers/playthrough/hands.ts';
import { SEED } from '../helpers/playthrough/record.ts';

/**
 * A new game, played by touch alone from the title on: the first day and night, a second day with the settings, weather and a hunt, and the first cave. It is one game. Each part goes on from what
 * the part before has left on the phone, so if one fails the others are not played.
 */

test.describe.configure({ mode: 'serial', timeout: 600_000 });

/** What the part before has left: the phone, and where the player lives, which they know without being told. */
let phone: Phone;
let camp: Point | null = null;
test.use({ storageState: stored({}) });

async function leave(hands: Hands): Promise<void> {
  phone = await hands.phone();
  camp = await hands.camp();
}
const DRINKS = ['cleanWater', 'dirtyWater'];

test('a new game, the first day and night, save and reload', async ({ page }, info) => {
  const hands = await Hands.open(page, info, { seed: SEED });
  await expect(page.getByRole('heading', { name: 'Still Transmitting' })).toBeVisible();
  await hands.frames(1);
  await hands.picture('title');
  await hands.tap('[data-act="play"]');
  await hands.frames(1);
  await hands.picture('how hard');
  // What is suggested to somebody new.
  await hands.tap('[data-act="normal"]');
  await hands.frames(2);
  expect((await hands.opens()).mode).toBe('scene');
  await hands.frames(30, 100);
  await hands.picture('opening');
  expect(await hands.watch(), 'seconds of the opening').toBeGreaterThan(OPENING.shots.reduce((n, o) => n + o.seconds, 0) / 2);
  await hands.frames(90);
  await expect(page.locator('.prompt')).toContainText(PROMPTS.walk.text);
  await hands.picture('first steps');

  // From the beach to a camp.
  await hands.sit({ seed: SEED, fresh: true });
  expect(await hands.see(({ sim }) => [sim.state.seed, sim.state.player.nth, sim.state.structures.length])).toEqual([SEED, 1, 0]);
  await hands.play('picks something up', ({ has }) => has('pickup'), 60);
  await hands.play('makes an axe', ({ has }) => has('crafted', { item: 'stoneAxe' }), 120);
  await hands.play('fells a tree', ({ diary }) => diary.some((l) => l.type === 'nodeGone' && /pine|birch|tree/i.test(String(l.kind))), 180);
  await hands.play('holds the outline of a piece', () => window.__game.placing.on, 180);
  await hands.frames(15);
  await hands.picture('placing');
  await hands.play('has a fire', ({ has }) => has('placed', { kind: 'campfire' }), 180);
  await hands.play('has a roof', ({ has }) => has('worked', { kind: 'shelter', done: true }), 180);
  await hands.picture('camp by day');
  await hands.wish({ to: 'sit by the fire' });
  await hands.play('dusk', ({ phase }) => phase === 'dusk', 330);
  await hands.picture('dusk');
  const first = await hands.see(({ sim, diary }) => ({ used: diary.filter((l) => l.type === 'used').map((l) => String(l.item)), hp: sim.state.player.hp, needs: sim.state.player.needs }));
  expect(first.used.filter((o) => DRINKS.includes(o)), 'drinks').not.toHaveLength(0);
  expect(first.used, 'meals').toContain('berries');
  expect(Math.min(first.needs.thirst, first.needs.hunger, first.hp)).toBeGreaterThan(20);

  // The night by the fire, and to sleep.
  await hands.awakeAtNight(true);
  await hands.play('it is dark, and they are by their fire', ({ phase, sim }) => {
    const { player: p, structures, tick } = sim.state;
    return phase === 'night' && structures.some((s) => s.kind === 'campfire' && s.burns! > tick && Math.hypot(s.x - p.x, s.y - p.y) < 5);
  }, 160);
  await hands.picture('first night');
  await hands.wish({ to: 'live' });
  await hands.awakeAtNight(false);
  expect(await hands.play('sleeps until dawn', () => false, 200, { pages: ['woke'] })).toBe('woke');
  await expect(page.getByRole('heading', { name: 'Day 2' })).toBeVisible();
  await hands.picture('woke');
  await hands.leave('woke');
  expect(await hands.see(({ has }) => has('woke', { by: 'dawn' }))).toBe(true);

  // Closed and opened again, it goes on where it was.
  await hands.play('some steps', ({ time }) => time > 0, 5);
  await hands.rest();
  await hands.tap('[data-b="pause"]');
  await hands.picture('pause');
  await hands.report();
  await leave(hands);
  const state = () => page.evaluate(() => JSON.stringify(window.__game.sim.state));
  const before = await state();
  await page.reload();
  await expect(page.locator('.page.paused')).toContainText('Day 2');
  expect(await state()).toBe(before);
});

test('a second day: settings, left-handed, weather and a hunt', async ({ page }, info) => {
  const hands = await Hands.open(page, info, phone);
  await expect(page.locator('.page.paused')).toContainText('Day 2');
  await hands.sit({ seed: SEED, camp });

  // The settings, from the pause page.
  await hands.awake();
  await hands.tap('[data-act="settings"]');
  for (const tab of ['picture', 'sound', 'controls']) {
    await hands.tap(`[data-tab="${tab}"]`);
    await expect(page.locator(`[data-tab="${tab}"]`)).toHaveAttribute('aria-pressed', 'true');
    await hands.picture(`settings ${tab}`);
  }
  await expect(page.locator('[data-flip="left"]')).toHaveAttribute('aria-checked', 'false');
  await hands.tap('[data-flip="left"]');
  await expect(page.locator('[data-flip="left"]')).toHaveAttribute('aria-checked', 'true');
  await hands.tap('[data-act="back"]');
  await hands.leave('pause');
  const box = (await page.locator('[data-b="action"]').boundingBox())!;
  expect(box.x + box.width, 'the large button is under the left thumb').toBeLessThan(page.viewportSize()!.width / 2);

  // What is in the bag, and on its other pages.
  await hands.play('some steps with the other hand', ({ time }) => time > 0, 5);
  await hands.rest();
  await hands.tap('[data-b="bag"]');
  for (const tab of ['bag', 'craft', 'build', 'map']) {
    await hands.tap(`[data-tab="${tab}"]`);
    await hands.picture(`page ${tab}`);
  }
  await hands.tap('[data-do="close"]');

  // Whatever the sky does is said beside the clock.
  await hands.play('the weather turns', ({ sim }) => sim.state.weather.now !== 'clear', 480);
  await hands.frames(30);
  const now = await hands.see(({ sim }) => sim.state.weather.now);
  await expect(page.locator('.sky')).toBeVisible();
  await expect(page.locator('.sky')).toHaveAttribute('data-sky', now);
  await hands.picture(`weather ${now}`);

  await hands.wish({ to: 'hunt' });
  await hands.play('has hunted something down', ({ has }) => has('animalHit', { dead: true }), 480);
  await hands.picture('hunt');
  await hands.wish({ to: 'live' });
  await hands.play('has the meat', ({ has }) => has('pickup', { item: 'rawMeat' }), 60);

  expect(await hands.play('sleeps until the next day', () => false, 480, { pages: ['woke'] })).toBe('woke');
  await hands.leave('woke');
  expect(await hands.see(({ sim }) => [sim.state.player.captured, sim.state.player.nth])).toEqual([false, 1]);
  await hands.report();
  await hands.rest();
  await hands.tap('[data-b="pause"]');
  await leave(hands);
});

test('the first cave', async ({ page }, info) => {
  const hands = await Hands.open(page, info, phone);
  await expect(page.locator('.page.paused')).toContainText('Day 3');
  // The other hand is still the one that was chosen the day before.
  await expect(page.locator('.hud')).toHaveClass(/lefty/);
  await hands.sit({ seed: SEED, camp });
  await hands.leave('pause');
  await hands.play('goes under the ground', ({ sim }) => sim.area.id === 'tidewell', 480);
  await hands.play('has a light', ({ sim }) => sim.state.player.weapon === 'torch' || sim.state.player.pack.some((s) => s.item === 'lantern'), 60);
  await hands.frames(40);
  await hands.picture('cave');
  expect(await hands.play('finds a note', () => false, 200, { pages: ['clue'] })).toBe('clue');
  await hands.picture('note');
  await hands.leave('clue');
  await hands.play('has the machete and the lantern', ({ sim }) => ['machete', 'lantern'].every((item) => sim.state.player.pack.some((s) => s.item === item)), 240);
  await hands.picture('cave with a lantern');
  await hands.play('is out again', ({ sim }) => !sim.area.cave, 200);
  await hands.frames(20);
  await hands.picture('out by day');
  const { hp, read, captured } = await hands.see(({ sim }) => ({ hp: sim.state.player.hp, read: sim.state.known.clues.length, captured: sim.state.player.captured }));
  expect(hp).toBeGreaterThan(20);
  expect(read).toBeGreaterThan(0);
  expect(captured).toBe(false);
  await hands.report();
});

declare const window: Window & { __game: { placing: { on: boolean }; sim: { state: object } } };
