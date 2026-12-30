import { expect, test, type Page } from '@playwright/test';
import type { ItemId } from '../../src/data/items.ts';
import type { Loudness } from '../../src/ui/loudness.ts';
import { holdFrames, holdMessages, ON_ISLAND, type TestWindow } from '../helpers/page.ts';

declare const window: Window & TestWindow & { __game: { loudness: Loudness } };

/** A pack in the cell cave that does not go into the bag all at once (#141), from the button to the page and back. */

test.use(ON_ISLAND);

type Pile = [ItemId, number][];
/** What somebody had with them who reported that the spear stayed behind: one of each for every place in the bag. */
const KIT: Pile = [
  ['stoneAxe', 1], ['stonePick', 1], ['torch', 1], ['wood', 30], ['fibre', 20], ['berries', 7], ['bandage', 2], ['cookedMeat', 3], ['cleanWater', 3], ['rope', 2], ['leaves', 14], ['resin', 5], ['hideCoat', 1], ['spear', 1],
];
const frames = (page: Page, n: number) => page.evaluate((n) => window.__frames(n), n);
const action = (page: Page) => page.locator('[data-b="action"]');
const side = (page: Page, name: 'bag' | 'box') => page.locator(`[data-side=${name}]`);
const tile = (page: Page, name: 'bag' | 'box', item: ItemId) => side(page, name).locator(`[data-item=${item}]`);

/** In the cell cave beside a pack, with this in the bag, while those who live there stand two steps away and listen. */
async function beside(page: Page, bag: Pile, kit = KIT, weapon: ItemId | null = 'spear'): Promise<void> {
  await holdFrames(page);
  await page.goto('/');
  await page.getByRole('button', { name: 'Play', exact: true }).tap();
  await holdMessages(page);
  await frames(page, 2);
  await page.evaluate(([kit, weapon]) => {
    const { state } = window.__game.sim;
    state.kept = [];
    Object.assign(state.player, { hp: 0.001, pack: kit.map(([item, n]) => ({ item, n })), weapon });
    state.player.needs.thirst = 0;
  }, [kit, weapon] as const);
  const up = page.getByRole('button', { name: 'Get up', exact: true });
  for (let i = 0; i < 80 && !(await up.isVisible()); i++) await frames(page, 1);
  await up.tap();
  await frames(page, 60);
  await page.evaluate((bag) => {
    const { player: p, packs, kept } = window.__game.sim.state;
    const { x, y } = packs[0]!;
    p.pack = bag.map(([item, n]) => ({ item, n }));
    Object.assign(p, { x: x - 0.8, y, prevX: x - 0.8, prevY: y, held: false, facing: 0, grace: 0 });
    for (const [i, k] of kept.entries()) Object.assign(k, { x: x - 1 - i, y: y - 2.5, prevX: x - 1 - i, prevY: y - 2.5, mode: 'listen', until: 1e9, heard: null });
  }, bag);
  await frames(page, 2);
}

/** Presses the middle of the large button for some frames, as a thumb does. */
async function press(page: Page, n = 3): Promise<void> {
  const at = (await action(page).boundingBox())!;
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: at.x + at.width / 2, y: at.y + at.height / 2 }] });
  await frames(page, n);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await frames(page, 2);
}
const now = (page: Page) => page.evaluate(() => {
  const { sim, loudness: { on, share } } = window.__game;
  const { player: p, packs, kept, tick } = sim.state;
  return { tick, weapon: p.weapon, bag: p.pack.map((s) => s.item), left: packs.flatMap((k) => k.pack.map((s) => s.item)), hunting: kept.filter((k) => k.mode === 'hunt').length, noise: p.noise, ring: { on, share } };
});
/** Those who heard the pack taken up are where they were before. */
const settle = (page: Page) => page.evaluate(() => {
  const { kept, packs } = window.__game.sim.state;
  for (const [i, k] of kept.entries()) Object.assign(k, { x: packs[0]!.x - 1 - i, y: packs[0]!.y - 2.5, mode: 'listen', until: 1e9, heard: null, quiet: 99, route: [] });
});

test('a full pack, with two stones picked up on the way: the spear is in the hand again, the words count, and the rest can be swapped', async ({ page }) => {
  await beside(page, [['stone', 2]]);
  await expect(action(page)).toHaveAttribute('aria-label', 'Take your pack');
  await expect(page.locator('.tag')).toBeHidden();
  // The thumb stays down for a second, and that opens nothing.
  await press(page, 30);
  await expect(page.getByText('Took 13 things. 1 still here: your bag is full', { exact: true })).toBeVisible();
  await expect(page.locator('.menu.chest')).toBeHidden();
  expect(await now(page)).toMatchObject({ weapon: 'spear', left: ['resin'] });

  await settle(page);
  await frames(page, 30);
  await expect(action(page)).toHaveAttribute('aria-label', 'Open what is left');
  // It does something, so it does not look as if it did not.
  await expect(action(page)).not.toHaveClass(/off/);
  await expect(page.locator('.tag')).toHaveText('What is left 1 thing');
  await settle(page);
  const before = await now(page);
  expect(before).toMatchObject({ hunting: 0, noise: 0, ring: { on: true } });
  await press(page);
  await expect(page.getByRole('heading', { name: 'What is left' })).toBeVisible();
  await expect(side(page, 'box').locator('p')).toHaveText('Tap to take');
  await expect(side(page, 'bag').locator('p')).toHaveText('Tap to put down here');
  const opened = await now(page);
  await tile(page, 'box', 'resin').tap();
  await expect(side(page, 'bag').locator('p')).toHaveText('Your bag is full');
  await tile(page, 'bag', 'stone').tap();
  await expect(side(page, 'box').locator('p')).toHaveText('Put down 2 stone');
  await tile(page, 'box', 'resin').tap();
  await expect(side(page, 'bag').locator('p')).toHaveText('Took 5 resin');
  await frames(page, 60);
  const after = await now(page);
  expect(after).toMatchObject({ tick: opened.tick, left: ['stone'], weapon: 'spear', hunting: 0, noise: 0 });
  expect(after.bag).toHaveLength(14);
  // The ring is what it was before anybody touched the page.
  expect(after.ring).toEqual(opened.ring);
  await page.getByRole('button', { name: 'Close', exact: true }).tap();
  await frames(page, 20);
  expect(await now(page)).toMatchObject({ hunting: 0, noise: 0 });
  await expect(action(page)).toHaveAttribute('aria-label', 'Open what is left');
});

test('the last thing out of it: the page says so, stays until it is closed, and nothing lies there any more', async ({ page }) => {
  await beside(page, KIT.map(([item, n]) => [item, n]), [['stone', 4]], null);
  // Nothing of it fits, but nobody has been at it yet.
  await expect(action(page)).toHaveAttribute('aria-label', 'Open your pack');
  await expect(page.locator('.tag')).toHaveText('Your pack 1 thing');
  await press(page);
  await expect(page.getByRole('heading', { name: 'Your pack' })).toBeVisible();
  // What is in the way is dropped as from any bag.
  await page.evaluate(() => void window.__game.sim.state.player.pack.pop());
  await tile(page, 'box', 'stone').tap();
  await expect(side(page, 'box').locator('p')).toHaveText('That was all of it');
  await expect(page.locator('.menu.chest')).toBeVisible();
  await tile(page, 'bag', 'fibre').tap();
  await expect(side(page, 'box').locator('p')).toHaveText('Nothing lies here any more');
  expect((await now(page)).left).toEqual([]);
  await page.getByRole('button', { name: 'Close', exact: true }).tap();
  await frames(page, 3);
  await expect(action(page)).not.toHaveAttribute('data-verb', 'recover');
});

test('drinks: the words at a pack and at a box say what there is room for', async ({ page }) => {
  await beside(page, [['stone', 2]], [['cleanWater', 8]], null);
  await press(page);
  await expect(page.getByText('Took 1 thing. 1 still here: you have no waterskin', { exact: true })).toBeVisible();
  await settle(page);
  await frames(page, 30);
  await press(page);
  await tile(page, 'box', 'cleanWater').tap();
  await expect(side(page, 'bag').locator('p')).toHaveText('No more without a waterskin');
  await page.getByRole('button', { name: 'Close', exact: true }).tap();
  // The same at a box, with one and with the waterskin put away.
  await page.evaluate(() => {
    const { sim } = window.__game;
    const { player: p } = sim.state;
    p.pack = [{ item: 'waterskin', n: 1 }, { item: 'cleanWater', n: 9 }];
    sim.state.structures.push({ id: 900, kind: 'storage', area: 'tidewell', x: Math.floor(p.x) + 1, y: Math.floor(p.y) + 1, rot: 0, put: {}, done: true, solid: false, hp: 100, box: [{ item: 'herbTea', n: 5 }] } as never);
    sim.base.refresh();
    (window.__game as unknown as { react(events: object[]): void }).react([{ type: 'openBox', id: 900 }]);
  });
  await expect(page.getByRole('heading', { name: 'Storage box' })).toBeVisible();
  await tile(page, 'box', 'herbTea').tap();
  await expect(side(page, 'bag').locator('p')).toHaveText('Full. Only 1 herb tea fitted');
  await tile(page, 'box', 'herbTea').tap();
  await expect(side(page, 'bag').locator('p')).toHaveText('Your waterskin is full');
  await tile(page, 'bag', 'waterskin').tap();
  await expect(side(page, 'bag').locator('p')).toHaveText('Kept 10 drinks, room for 3');
});

test('the second half of a double tap moves nothing, but the first tap on another page does, however soon it comes', async ({ page }) => {
  await beside(page, [['stone', 2], ['rope', 2], ['hide', 1]], [['wood', 30]], null);
  // All of it in one go, so that it is as fast on every machine.
  const moved = await page.evaluate(() => {
    const { sim } = window.__game;
    const { player: p, packs, structures } = sim.state;
    const react = (e: object) => (window.__game as unknown as { react(events: object[]): void }).react([e]);
    const tap = () => document.querySelector<HTMLElement>('[data-side=bag] [data-tile="0"]')!.click();
    structures.push({ id: 900, kind: 'storage', area: 'tidewell', x: Math.floor(p.x) + 1, y: Math.floor(p.y) + 1, rot: 0, put: {}, done: true, solid: false, hp: 100, box: [] } as never);
    sim.base.refresh();
    const names = () => [structures.at(-1)!.box!, packs[0]!.pack].map((stacks) => stacks.map((s) => s.item));
    react({ type: 'openBox', id: 900 });
    tap();
    tap();
    const first = names();
    document.querySelector<HTMLElement>('.menu.chest [data-do=close]')!.click();
    react({ type: 'openPack', id: packs[0]!.id });
    tap();
    return [first, names()];
  });
  expect(moved).toEqual([[['stone'], ['wood']], [['stone'], ['wood', 'rope']]]);
});
