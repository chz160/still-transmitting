import { expect as strict, test, type Page } from '@playwright/test';
import type { ItemId } from '../../src/data/items.ts';
import type { StructureKind } from '../../src/data/structures.ts';
import type { Structure } from '../../src/sim/types.ts';
import type { Need } from '../../src/data/needs.ts';
import { holdFrames, type TestWindow } from '../helpers/page.ts';

declare const window: Window & TestWindow & { __game: { sound: { log: string[] } } };

const expect = strict.configure({ timeout: 20_000 });
test.use({ viewport: { width: 740, height: 360 } });

interface Scene { stations?: StructureKind[]; burns?: number; pack: [ItemId, number][]; needs?: Partial<Record<Need, number>>; lefty?: boolean }

/** A quiet game in which time passes only through `__frames`. Nothing is drawn: these tests are about the buttons and the page over it. */
async function start(page: Page): Promise<void> {
  await holdFrames(page);
  await page.addInitScript(() => (Element.prototype.requestFullscreen = () => Promise.resolve()));
  await page.goto('/');
  await page.evaluate(() => {
    const g = window.__game;
    g.engine.renderer.render = () => {};
    g.play();
    g.sim.state.kept.length = 0;
    window.__frames(3);
  });
}

/** The player beside finished pieces, with nothing else about. `burns` is in seconds. */
const pose = (page: Page, scene: Scene) =>
  page.evaluate(({ stations = ['campfire'], burns = 170, pack, needs = {}, lefty = false }) => {
    const { sim, hud } = window.__game;
    const { state } = sim;
    const p = state.player;
    const [x, y] = [21, 33];
    for (const n of sim.area.nodes) sim.nodeChange(p.area, n.tile).back = 1e9;
    state.drops.length = state.animals.length = 0;
    Object.assign(p, { x: x - 0.5, y: y + 0.5, prevX: x - 0.5, prevY: y + 0.5, vx: 0, vy: 0, facing: 0, act: null, aim: null, pressed: null, pack: pack.map(([item, n]) => ({ item, n })) });
    Object.assign(p.needs, { hunger: 60, thirst: 70, ...needs });
    state.structures = stations.map((kind, i) => ({
      id: 900 + i, kind, area: p.area, x: x - 2 * i, y, rot: 0, put: {}, done: true, hp: 40, solid: true, ...(kind === 'campfire' && { burns: state.tick + burns * 30 }), ...(kind === 'dryingRack' && { hung: [] }),
    })) as unknown as Structure[];
    sim.base.refresh();
    hud.root.classList.toggle('lefty', lefty);
    window.__frames(2);
  }, scene);

const button = (page: Page) => page.locator('[data-b=action]');
const row = (page: Page, recipe: string) => page.locator(`[data-recipe=${recipe}]`);
const does = (page: Page, what: string) => page.locator(`.menu [data-do=${what}]`);
const menu = (page: Page) => page.getByRole('dialog', { name: 'Bag and crafting' });
const caption = (page: Page) => page.locator('.caption');
const order = (page: Page) => page.locator('.row').evaluateAll((all) => all.map((e) => (e as HTMLElement).dataset.recipe));
const frames = (page: Page, n = 2) => page.evaluate((n) => window.__frames(n), n);
const have = (page: Page, item: ItemId) => page.evaluate((item) => window.__game.sim.state.player.pack.reduce((n, s) => n + (s.item === item ? s.n : 0), 0), item);
/** Seconds that the fire still burns. */
const left = (page: Page) => page.evaluate(() => Math.round((window.__game.sim.state.structures[0]!.burns! - window.__game.sim.state.tick) / 30));
/** Whether a recipe can be seen whole: inside the list, and not under the fade at its end. */
const inView = (page: Page, recipe: string) =>
  row(page, recipe).evaluate((e) => {
    const [r, box, fade] = [e, e.closest('.scroll')!, e.closest('.roll')!.querySelector('.more')!].map((x) => x.getBoundingClientRect());
    return r!.top >= box!.top - 1 && r!.bottom <= (e.closest('.below') ? fade!.top : box!.bottom) + 1;
  });
/** A tap in play, and the ticks that it takes to be noticed. */
async function press(page: Page): Promise<void> {
  await button(page).tap();
  await frames(page);
}
/** Make sleeps for a moment after the button has opened the page. */
const awake = (page: Page) => page.waitForTimeout(400);

const FOOD: [ItemId, number][] = [['wood', 9], ['stone', 9], ['fibre', 9], ['rawMeat', 3], ['dirtyWater', 3], ['herbs', 1]];

for (const lefty of [false, true]) {
  test(`at a good fire the button cooks, and gives itself back, ${lefty ? 'left' : 'right'}-handed`, async ({ page }) => {
    await start(page);
    for (const [needs, recipe] of [[{ hunger: 20 }, 'cookedMeat'], [{ thirst: 20 }, 'cleanWater']] as const) {
      await pose(page, { pack: FOOD, needs, lefty });
      await expect(button(page)).toHaveAttribute('aria-label', 'Cook');
      await expect(button(page)).toHaveAttribute('data-verb', 'cook');
      await expect(page.locator('.tag')).toHaveText('Cook');
      const at = (await button(page).boundingBox())!;
      expect(at.x + at.width / 2 < 370).toBe(lefty);
      await page.evaluate(() => window.__game.sound.log.splice(0));
      await press(page);
      await expect(menu(page)).toBeVisible();
      // The page can be seen to open, and that is what is heard.
      expect(await page.evaluate(() => window.__game.sound.log.splice(0))).toEqual(['tap']);
      await expect(page.locator('[data-tab=craft]')).toHaveAttribute('aria-pressed', 'true');
      await expect(row(page, recipe)).toHaveAttribute('aria-pressed', 'true');
      expect(await inView(page, recipe)).toBe(true);
      // Under the thumb that has just opened the page.
      const makes = (await does(page, 'make').boundingBox())!;
      expect(makes.x + makes.width / 2 < 370).toBe(lefty);
      await awake(page);
      const before = await have(page, recipe);
      await does(page, 'make').tap();
      expect(await have(page, recipe)).toBe(before + 1);
      await does(page, 'close').tap();
      await frames(page);
      await expect(menu(page)).toBeHidden();
      await expect(button(page)).toHaveAttribute('aria-label', 'Cook');
    }
  });
}

test('a low fire asks for wood first, and a good one takes it from the page: two presses, without a step', async ({ page }) => {
  await start(page);
  await pose(page, { pack: FOOD, burns: 60 });
  await expect(button(page)).toHaveAttribute('aria-label', 'Add wood');
  await expect(page.locator('.tag')).toBeHidden();
  await press(page);
  await frames(page, 14);
  expect([await have(page, 'wood'), await menu(page).isVisible()]).toEqual([8, false]);
  await expect(button(page)).toHaveAttribute('aria-label', 'Cook');

  const was = await left(page);
  await press(page);
  await does(page, 'feed').tap();
  expect([await have(page, 'wood'), await left(page)]).toEqual([7, was + 90]);
  await expect(caption(page)).toHaveText('Wood on the fire');
  await expect(does(page, 'feed')).toHaveText('Add wood7');
  await expect(page.locator('.line').last()).toHaveText(new RegExp(`^Fire${Math.floor((was + 90) / 60)}:`));
  // It holds five. Then the button stays where it is, so that no tap lands on Make instead, and says why.
  for (let i = 0; i < 4; i++) await does(page, 'feed').tap();
  await expect(caption(page)).toHaveText('The fire has enough wood');
  await expect(does(page, 'feed')).toBeVisible();
  const wood = await have(page, 'wood');
  await does(page, 'feed').tap();
  expect(await have(page, 'wood')).toBe(wood);
  expect(await have(page, 'cookedMeat')).toBe(0);
  // It is about the fire, and not there for anything else.
  await row(page, 'rope').tap();
  await expect(does(page, 'feed')).toBeHidden();
  await does(page, 'close').tap();
  await frames(page);
  await expect(button(page)).toHaveAttribute('aria-label', 'Cook');
});

test('a thumb that is already down never opens the page, and one that opened it does not do so again', async ({ page }) => {
  await start(page);
  await pose(page, { pack: FOOD });
  const cdp = await page.context().newCDPSession(page);
  const at = (await button(page).boundingBox())!;
  const down = () => cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: at.x + at.width / 2, y: at.y + at.height / 2, id: 1 }] });
  const up = () => cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  // It goes down for some leaves that lie there, and stays.
  await page.evaluate(() => {
    const { state } = window.__game.sim;
    state.drops.push({ id: 950, area: state.player.area, x: state.player.x, y: state.player.y + 1.2, item: 'leaves', n: 1, delay: 0 });
    window.__frames(2);
  });
  await expect(button(page)).toHaveAttribute('aria-label', 'Pick up');
  await down();
  await expect(button(page)).toHaveClass(/down/);
  await frames(page, 60);
  expect(await have(page, 'leaves')).toBe(1);
  await expect(menu(page)).toBeHidden();
  await expect(button(page)).toHaveAttribute('data-verb', 'none');
  await up();
  await expect(button(page)).not.toHaveClass(/down/);
  await frames(page);
  await expect(button(page)).toHaveAttribute('data-verb', 'cook');
  await expect(menu(page)).toBeHidden();
  await down();
  await expect(button(page)).toHaveClass(/down/);
  await frames(page);
  await expect(menu(page)).toBeVisible();
  // Still down, where Make is now.
  await awake(page);
  await up();
  expect(await have(page, 'cookedMeat')).toBe(0);
});

test('the second half of a double tap cooks nothing', async ({ page }) => {
  await start(page);
  await pose(page, { pack: FOOD });
  await button(page).tap();
  // Both in one go, so that a slow machine does not make two slow taps of it.
  const made = await page.evaluate(() => {
    const { state } = window.__game.sim;
    const meat = () => state.player.pack.find((s) => s.item === 'rawMeat')!.n;
    const make = () => document.querySelector('.menu [data-do=make]')!.dispatchEvent(new PointerEvent('pointerdown', { button: 0, pointerId: 1, bubbles: true }));
    window.__frames(2);
    // The browser knows no such pointer, and nothing here needs it.
    Element.prototype.setPointerCapture = () => {};
    make();
    return meat();
  });
  await expect(menu(page)).toBeVisible();
  expect(made).toBe(3);
  await awake(page);
  await does(page, 'make').tap();
  expect(await have(page, 'rawMeat') + (await have(page, 'dirtyWater'))).toBe(5);
});

test('the list begins with the station: at a fire, at a workbench, at a rack, at all of them, and away from every one', async ({ page }) => {
  await start(page);
  const pack: [ItemId, number][] = [...FOOD, ['hide', 5], ['rope', 2]];
  for (const [stations, first, says] of [
    [['campfire'], ['cookedMeat', 'cleanWater', 'stew', 'herbTea', 'rope'], /^Ready: 2 here, \d below$/],
    [['workbench'], ['hideCoat', 'satchel', 'paddedVest', 'poultice', 'rope'], /^Ready: 2 here, \d below$/],
    [['dryingRack'], ['driedMeat', 'rope'], /^Ready: 1 here, \d below$/],
    [['campfire', 'workbench', 'dryingRack'], ['hideCoat', 'satchel', 'cookedMeat', 'cleanWater', 'driedMeat'], /^Ready: 5 here, \d below$/],
    [[], ['rope', 'club', 'stoneAxe', 'stonePick', 'spear'], /^Ready to make: \d$/],
  ] as [StructureKind[], string[], RegExp][]) {
    await pose(page, { stations, pack });
    if (stations.length === 3) await page.evaluate(() => Object.assign(window.__game.sim.state.structures[2]!, { x: 21, y: 34 }) && window.__game.sim.base.refresh());
    await page.locator('[data-b=bag]').tap();
    await page.locator('[data-tab=craft]').tap();
    const list = (await order(page)) as string[];
    expect(list.slice(0, first.length)).toEqual(first);
    await expect(caption(page)).toHaveText(says);
    // What was chosen elsewhere does not scroll the station away.
    expect(await inView(page, first[0]!)).toBe(true);
    await expect(row(page, first[0]!)).toHaveAttribute('aria-pressed', 'true');
    await row(page, 'rope').tap();
    await does(page, 'close').tap();
    await frames(page);
  }
});

test('nothing moves under the thumb while several are made, and what was made stays in view', async ({ page }) => {
  await start(page);
  await pose(page, { pack: [['rawMeat', 3], ['cleanWater', 3], ['herbs', 3], ['fibre', 9]], needs: { hunger: 20 } });
  await press(page);
  await awake(page);
  await row(page, 'cookedMeat').tap();
  const before = await order(page);
  const cdp = await page.context().newCDPSession(page);
  const at = (await does(page, 'make').boundingBox())!;
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: at.x + at.width / 2, y: at.y + at.height / 2, id: 1 }] });
  await expect.poll(() => have(page, 'cookedMeat')).toBe(3);
  await expect(page.locator('.why')).toBeVisible();
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  // Only the end of the making sorts anew, and the meat stays with what can be made at the fire.
  await expect(does(page, 'make')).not.toHaveClass(/down/);
  expect(before.slice(0, 3)).toEqual(['cookedMeat', 'herbTea', 'stew']);
  expect(await inView(page, 'cookedMeat')).toBe(true);
  await expect(row(page, 'cookedMeat')).toHaveAttribute('aria-pressed', 'true');
  expect((await order(page)).slice(0, 2)).toEqual(['herbTea', 'cookedMeat']);
});

test('a full bag and a fire that goes out are named as such', async ({ page }) => {
  await start(page);
  const stuff = Array.from({ length: 13 }, (): [ItemId, number] => ['stone', 30]);
  await pose(page, { pack: [['rawMeat', 2], ...stuff] });
  await expect(button(page)).toHaveAttribute('aria-label', 'Cook: your bag is full');
  await expect(button(page)).toHaveClass(/off/);
  await press(page);
  await expect(page.locator('.toast').last()).toHaveText('Your bag is full');
  await expect(menu(page)).toBeHidden();
  // The page stops the time, so a fire in its last moment is still good for all that is made there.
  await pose(page, { pack: [['rawMeat', 2], ['wood', 2]], burns: 60 });
  await page.evaluate(() => {
    const { sim } = window.__game;
    sim.state.player.pack = [{ item: 'rawMeat', n: 2 }];
    window.__frames(1);
    sim.state.structures[0]!.burns = sim.state.tick + 6;
  });
  await press(page);
  await awake(page);
  await frames(page, 60);
  await does(page, 'make').tap();
  expect(await have(page, 'cookedMeat')).toBe(1);
  // Were it to go out all the same, the page says so and can light it again.
  await page.evaluate(() => {
    const { sim } = window.__game;
    sim.state.structures[0]!.burns = 0;
    sim.base.refresh();
  });
  await does(page, 'make').tap();
  await expect(page.locator('.why')).toHaveText('Stand next to a burning fire.');
  await does(page, 'feed').tap();
  await expect(caption(page)).toHaveText('You need wood');
  await page.evaluate(() => window.__game.sim.state.player.pack.push({ item: 'wood', n: 1 }));
  await does(page, 'feed').tap();
  await expect(caption(page)).toHaveText('The fire burns again');
  await does(page, 'make').tap();
  expect(await have(page, 'cookedMeat')).toBe(2);
});

test('cooking does not change on which side the bag opens, unless the player turns to another', async ({ page }) => {
  await start(page);
  await pose(page, { pack: FOOD });
  const side = async (tab: string) => {
    await page.locator('[data-b=bag]').tap();
    await expect(page.locator(`[data-tab=${tab}]`)).toHaveAttribute('aria-pressed', 'true');
    await does(page, 'close').tap();
    await frames(page);
  };
  await side('bag');
  await press(page);
  await does(page, 'close').tap();
  await frames(page);
  await side('bag');
  await press(page);
  await page.locator('[data-tab=map]').tap();
  await does(page, 'close').tap();
  await frames(page);
  await side('map');
});
