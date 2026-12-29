import { expect as strict, test, type CDPSession, type Page } from '@playwright/test';
import type { ItemId } from '../../src/data/items.ts';
import type { StructureKind } from '../../src/data/structures.ts';
import type { Structure } from '../../src/sim/types.ts';
import type { Need } from '../../src/data/needs.ts';
import { holdFrames, holdMessages, type TestWindow } from '../helpers/page.ts';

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
/** The page sleeps until it has been drawn, and for a moment after that. */
async function awake(page: Page): Promise<void> {
  await frames(page, 1);
  await page.waitForTimeout(400);
}
/** Seconds, as the browser counts them for touches. */
const now = (page: Page) => page.evaluate(() => (performance.timeOrigin + performance.now()) / 1000);
/** A tap that came at a time of its own, whenever the page gets to hear of it. */
async function touch(cdp: CDPSession, x: number, y: number, at: number): Promise<void> {
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y, id: 1 }], timestamp: at });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [], timestamp: at + 0.04 });
}

/** Seconds from one tap to the next in an unhurried double tap. */
const DOUBLE = 0.3;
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
  await awake(page);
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

for (const lefty of [false, true]) {
  test(`the second half of a double tap does nothing, wherever on the button it falls, ${lefty ? 'left' : 'right'}-handed`, async ({ page }) => {
    await start(page);
    const cdp = await page.context().newCDPSession(page);
    const hits: (string | undefined)[] = [];
    // From the top of the button to its bottom.
    for (const part of [0.08, 0.2, 0.35, 0.5, 0.7, 0.92]) {
      await pose(page, { pack: FOOD, lefty });
      const b = (await button(page).boundingBox())!;
      const [x, y] = [b.x + b.width / 2, b.y + b.height * part];
      const packed = () => page.evaluate(() => JSON.stringify(window.__game.sim.state.player.pack));
      const before = await packed();
      const first = await now(page);
      await touch(cdp, x, y, first);
      await frames(page);
      await expect(menu(page)).toBeVisible();
      hits.push(await page.evaluate(([x, y]) => document.elementFromPoint(x, y)?.closest('button')?.dataset.do, [x, y] as const));
      // A slow phone may be late with a tap that was quick, so what counts is when the thumb came down. Not when this test gets round to it either.
      await awake(page);
      await touch(cdp, x, y, first + DOUBLE);
      expect(await packed()).toBe(before);
      await expect(menu(page)).toBeVisible();
      await touch(cdp, x, y, await now(page));
      if (hits.at(-1)) expect(await packed()).not.toBe(before);
      await does(page, 'close').tap();
      await frames(page);
    }
    // Both buttons of the page come up under the thumb.
    expect([...new Set(hits.filter(Boolean))].sort()).toEqual(['feed', 'make']);
  });
}

test('until the page has been drawn a press does nothing either, however long a slow phone takes for that', async ({ page }) => {
  await start(page);
  await pose(page, { pack: FOOD });
  const cdp = await page.context().newCDPSession(page);
  const b = (await button(page).boundingBox())!;
  const [x, y] = [b.x + b.width / 2, b.y + b.height / 2];
  const packed = () => page.evaluate(() => JSON.stringify(window.__game.sim.state.player.pack));
  const before = await packed();
  await touch(cdp, x, y, await now(page));
  // One frame at a time, up to the one that opens the page. It ends when the next one comes.
  await expect(async () => {
    await frames(page, 1);
    expect(await menu(page).isVisible()).toBe(true);
  }).toPass();
  expect(await page.evaluate(([x, y]) => document.elementFromPoint(x, y)?.closest('button')?.dataset.do, [x, y] as const)).toMatch(/feed|make/);
  await page.waitForTimeout(600);
  await touch(cdp, x, y, await now(page));
  expect(await packed()).toBe(before);
  // Nor for a moment after that, in which nobody has seen yet what has come up under the thumb.
  const drawn = await page.evaluate(() => {
    // No time passes in this frame, so the moment in which it slept is known exactly.
    const at = performance.now();
    performance.now = () => at;
    window.__frames(1);
    delete (performance as { now?: unknown }).now;
    return (performance.timeOrigin + at) / 1000;
  });
  await page.waitForTimeout(400);
  await touch(cdp, x, y, drawn + DOUBLE);
  expect(await packed()).toBe(before);
  await touch(cdp, x, y, await now(page));
  expect(await packed()).not.toBe(before);
});

test('with two fires in reach the page is about the one that was pressed', async ({ page }) => {
  await start(page);
  const fires = () => page.evaluate(() => window.__game.sim.state.structures.map((s) => Math.max(0, Math.round((s.burns! - window.__game.sim.state.tick) / 30))));
  const fireLine = page.locator('.line').last();
  /** The player between two fires, a little nearer to the first and turned to the second. */
  const between = (first: number, second: number, pack: [ItemId, number][]) =>
    pose(page, { stations: ['campfire', 'campfire'], pack }).then(() =>
      page.evaluate(([first, second]) => {
        const { state, base } = window.__game.sim;
        Object.assign(state.player, { x: 20.6, prevX: 20.6, facing: Math.PI, aim: null });
        [first, second].forEach((s, i) => (state.structures[i]!.burns = state.tick + s * 30));
        base.refresh();
        window.__frames(1);
      }, [first, second] as const));

  // Both burn.
  await between(300, 170, FOOD);
  await expect(button(page)).toHaveAttribute('data-verb', 'cook');
  await press(page);
  await expect(fireLine).toHaveText(/^Fire2:/);
  const was = await fires();
  await awake(page);
  await does(page, 'feed').tap();
  expect(await fires()).toEqual([was[0], was[1]! + 90]);
  await expect(fireLine).toHaveText(/^Fire4:/);
  await does(page, 'close').tap();
  await frames(page);

  // The nearer one is out, and there is no wood for it.
  await between(0, 170, [['rawMeat', 3]]);
  await expect(button(page)).toHaveAttribute('data-verb', 'cook');
  await press(page);
  await expect(fireLine).toHaveText(/^Fire2:/);
  await awake(page);
  await does(page, 'close').tap();
  await frames(page);
  // Opened with the bag button nothing was pressed. A check mark goes with the fire that burns.
  await page.locator('[data-b=bag]').tap();
  await page.locator('[data-tab=craft]').tap();
  await row(page, 'cookedMeat').tap();
  await expect(fireLine).toHaveText(/^Fire2:/);
  await expect(fireLine).toHaveClass(/enough/);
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
  expect((await order(page)).slice(0, 3)).toEqual(['cookedMeat', 'herbTea', 'stew']);
  // How much meat was left each time that the list was sorted anew.
  await page.evaluate(() => {
    const sorted: number[] = [];
    Object.assign(window, { __sorted: sorted });
    const meat = () => window.__game.sim.state.player.pack.find((s) => s.item === 'rawMeat')?.n ?? 0;
    new MutationObserver(() => sorted.push(meat())).observe(document.querySelector('[data-recipe]')!.parentElement!, { childList: true });
  });
  const cdp = await page.context().newCDPSession(page);
  const at = (await does(page, 'make').boundingBox())!;
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: at.x + at.width / 2, y: at.y + at.height / 2, id: 1 }] });
  await expect.poll(() => have(page, 'cookedMeat')).toBe(3);
  await expect(page.locator('.why')).toBeVisible();
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  // Only the end of the making sorts anew, and the meat stays with what can be made at the fire.
  await expect(does(page, 'make')).not.toHaveClass(/down/);
  expect(await page.evaluate(() => (window as unknown as { __sorted: number[] }).__sorted)).toEqual([0]);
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
  await holdMessages(page);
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
  await awake(page);
  await does(page, 'close').tap();
  await frames(page);
  await side('bag');
  await press(page);
  await awake(page);
  await page.locator('[data-tab=map]').tap();
  await does(page, 'close').tap();
  await frames(page);
  await side('map');
});
