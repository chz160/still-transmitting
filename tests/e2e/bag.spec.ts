import { expect as strict, test, type Locator, type Page } from '@playwright/test';
import { GEAR } from '../../src/data/gear.ts';
import type { ItemId } from '../../src/data/items.ts';
import { NEEDS, WEAK } from '../../src/data/needs.ts';
import type { StructureKind } from '../../src/data/structures.ts';
import type { Player, Stack, Structure } from '../../src/sim/types.ts';
import { audit } from '../helpers/audit.ts';
import { holdFrames, pictureBack, type TestWindow } from '../helpers/page.ts';

declare const window: Window & TestWindow & { __game: { sound: { log: string[] }; menu: { open(sim: object): void } } };

const expect = strict.configure({ timeout: 20_000 });

/** A quiet game in which time passes only through `__frames`. Nothing is drawn: these tests are about the page over it. */
async function start(page: Page): Promise<void> {
  await holdFrames(page);
  // The window of a browser that is really in full screen cannot be resized. shell.spec.ts tests the real thing.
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

type Carried = [ItemId, number, number?];
const carry = (page: Page, pack: Carried[], player: Partial<Player> = {}) =>
  page.evaluate(([pack, player]) => {
    const p = window.__game.sim.state.player;
    p.pack.splice(0, 99, ...pack.map(([item, n, wear]) => (wear === undefined ? { item, n } : { item, n, wear })));
    Object.assign(p, player);
    window.__frames(1);
  }, [pack, player] as const);
const frames = (page: Page, n: number) => page.evaluate((n) => window.__frames(n), n);
const state = (page: Page) => page.evaluate(() => structuredClone(window.__game.sim.state));
const player = async (page: Page) => (await state(page)).player;
const heard = (page: Page) => page.evaluate(() => window.__game.sound.log.splice(0));
const count = (pack: Stack[], item: ItemId) => pack.reduce((n, s) => n + (s.item === item ? s.n : 0), 0);

const menu = (page: Page) => page.getByRole('dialog', { name: 'Bag and crafting' });
const tile = (page: Page, item: ItemId) => page.locator(`.tile[data-item=${item}]`);
const row = (page: Page, recipe: string) => page.locator(`[data-recipe=${recipe}]`);
const does = (page: Page, what: string) => page.locator(`.menu [data-do=${what}]`);
const open = async (page: Page, tab: 'bag' | 'craft' = 'bag') => {
  await page.locator('[data-b=bag]').tap();
  await page.locator(`[data-tab=${tab}]`).tap();
};
/** Whether a recipe can be seen whole: inside the list, and not under the fade at its end. */
const inView = (page: Page, recipe: string) =>
  row(page, recipe).evaluate((e) => {
    const [r, box, fade] = [e, e.closest('.scroll')!, e.closest('.roll')!.querySelector('.more')!].map((x) => x.getBoundingClientRect());
    return r!.top >= box!.top - 1 && r!.bottom <= (e.closest('.below') ? fade!.top : box!.bottom) + 1;
  });
const order = (page: Page) => page.locator('.row').evaluateAll((all) => all.map((e) => (e as HTMLElement).dataset.recipe));

test('the bag pauses the game, and closing it goes on', async ({ page }) => {
  await start(page);
  await open(page);
  await expect(menu(page)).toBeVisible();
  await expect(page.locator('.hud')).toHaveCSS('visibility', 'hidden');
  const { tick } = await state(page);
  await frames(page, 30);
  expect((await state(page)).tick).toBe(tick);
  await does(page, 'close').tap();
  await expect(menu(page)).toBeHidden();
  await frames(page, 30);
  expect((await state(page)).tick).toBeGreaterThan(tick + 20);
  // The keyboard opens and closes it too.
  await page.keyboard.press('KeyI');
  await expect(menu(page)).toBeVisible();
  await page.keyboard.press('KeyI');
  await expect(menu(page)).toBeHidden();
});

test('an empty bag says where to begin', async ({ page }) => {
  await start(page);
  await open(page);
  await expect(page.locator('.tile')).toHaveCount(14);
  await expect(page.locator('button.tile')).toHaveCount(0);
  await expect(page.locator('.caption')).toHaveText('0 of 14 places used');
  await expect(page.locator('.panel')).toContainText('Your bag is empty');
});

test('food: a tap shows what it would do, the next one eats it, and play goes on', async ({ page }) => {
  await start(page);
  await carry(page, [['wood', 30], ['cookedMeat', 3]], { needs: { hunger: 40, thirst: 90, warmth: 80 } });
  await open(page);
  await tile(page, 'cookedMeat').tap();
  await expect(tile(page, 'cookedMeat')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('img', { name: 'Food from 40 to 78' })).toBeVisible();
  await page.getByRole('button', { name: 'Eat', exact: true }).tap();
  await expect(menu(page)).toBeHidden();
  await frames(page, 5);
  expect((await player(page)).act).toMatchObject({ kind: 'use', item: 'cookedMeat' });
  await frames(page, 40);
  const p = await player(page);
  expect(count(p.pack, 'cookedMeat')).toBe(2);
  expect(p.needs.hunger).toBeGreaterThan(75);
});

test('tea says how much stamina it gives: all of it, or what hunger leaves', async ({ page }) => {
  await start(page);
  const facts = page.locator('.facts');
  for (const [hunger, says, not] of [[100, 'Full stamina', 'hungry'], [NEEDS.weakBelow - 1, `Stamina up to ${WEAK.staminaCap}: you are hungry`, 'Full stamina']] as const) {
    await carry(page, [['herbTea', 2]], { needs: { hunger, thirst: 50, warmth: 50 }, hp: 100, stamina: 0 });
    await open(page);
    await tile(page, 'herbTea').tap();
    await expect(facts).toContainText(says);
    await expect(facts).not.toContainText(not);
    for (const [width, height] of [[915, 412], [568, 320]] as const) {
      await page.setViewportSize({ width, height });
      await page.evaluate(() => (document.body.style.cssText = 'letter-spacing: 0.06em; font-family: "DejaVu Sans"'));
      expect(await audit(page, { root: '.menu' }), `${says} at ${width}x${height}`).toEqual([]);
    }
    await does(page, 'close').tap();
  }
});

test('weapons are taken in hand and put away', async ({ page }) => {
  await start(page);
  await carry(page, [['spear', 1], ['club', 1]]);
  await open(page);
  await tile(page, 'spear').tap();
  await expect(page.locator('.facts')).toContainText('22 damage');
  await page.getByRole('button', { name: 'Take in hand' }).tap();
  expect((await player(page)).weapon).toBe('spear');
  await expect(tile(page, 'spear')).toHaveAttribute('aria-label', 'Spear, in your hand');
  await expect(tile(page, 'club')).toHaveAttribute('aria-label', 'Driftwood club');
  await expect(page.locator('.caption')).toHaveText('Spear in hand');
  await page.getByRole('button', { name: 'Put away' }).tap();
  expect((await player(page)).weapon).toBeNull();
});

test('the quick item that the player sets takes the place of the automatic choice', async ({ page }) => {
  await start(page);
  await carry(page, [['berries', 5], ['bandage', 2]], { hp: 60, needs: { hunger: 40, thirst: 90, warmth: 80 } });
  const quick = page.locator('[data-b=quick]');
  await expect(quick).toHaveAttribute('data-item', 'berries');
  await open(page);
  await tile(page, 'bandage').tap();
  await does(page, 'quick').tap();
  await expect(does(page, 'quick')).toHaveAttribute('aria-pressed', 'true');
  await expect(tile(page, 'bandage')).toHaveAttribute('aria-label', /on the quick button/);
  await does(page, 'close').tap();
  await frames(page, 2);
  await expect(quick).toHaveAttribute('data-item', 'bandage');
  await quick.tap();
  await frames(page, 60);
  const p = await player(page);
  expect(count(p.pack, 'bandage')).toBe(1);
  expect(p.hp).toBeGreaterThan(88);
  // Tapped again it is left to the game. The bag comes back with nothing chosen, so one tap chooses the same thing again and does not let go of it.
  await open(page);
  await expect(page.locator('.tile[aria-pressed=true]')).toHaveCount(0);
  await expect(page.locator('.gauge')).toHaveCount(4);
  await tile(page, 'bandage').tap();
  await expect(tile(page, 'bandage')).toHaveAttribute('aria-pressed', 'true');
  await does(page, 'quick').tap();
  await does(page, 'close').tap();
  await frames(page, 2);
  await expect(quick).toHaveAttribute('data-item', 'berries');
});

test('dropping puts down the very stack that was chosen, and never key gear', async ({ page }) => {
  await start(page);
  await carry(page, [['torch', 1, 40], ['wood', 30], ['wood', 7], ['machete', 1], ['torch', 1]], { weapon: 'torch' });
  await open(page);
  await expect(page.locator('.tile').first()).toHaveAttribute('aria-label', 'Torch, in your hand, 0:40 left');
  await page.locator('.tile').first().tap();
  await does(page, 'drop').tap();
  await page.getByRole('button', { name: 'Wood, 30' }).tap();
  await expect(does(page, 'drop')).toHaveText('Drop 30');
  await does(page, 'drop').tap();
  await expect(page.locator('.caption')).toHaveText('Dropped 30 wood');
  const s = await state(page);
  expect(s.drops.map(({ item, n, wear }) => [item, n, wear])).toEqual([['torch', 1, expect.closeTo(40, 0)], ['wood', 30, undefined]]);
  expect(s.player.pack).toEqual([{ item: 'wood', n: 7 }, { item: 'machete', n: 1 }, { item: 'torch', n: 1 }]);
  await tile(page, 'machete').tap();
  await expect(does(page, 'equip')).toBeVisible();
  await expect(does(page, 'drop')).toHaveCount(0);
});

test('a double tap on Drop costs one stack, not the next one of the same as well', async ({ page }) => {
  await start(page);
  await carry(page, [['wood', 30], ['wood', 30]]);
  await open(page);
  await tile(page, 'wood').first().tap();
  const b = (await does(page, 'drop').boundingBox())!;
  for (let i = 0; i < 2; i++) await page.touchscreen.tap(b.x + b.width / 2, b.y + b.height / 2);
  expect((await player(page)).pack).toEqual([{ item: 'wood', n: 30 }]);
  await expect(page.locator('.caption')).toHaveText('Dropped 30 wood');
});

test('dropping the satchel says that more fell out', async ({ page }) => {
  await page.setViewportSize({ width: 740, height: 360 });
  await start(page);
  await page.evaluate(() => (document.body.style.cssText = 'letter-spacing: 0.06em; font-family: "DejaVu Sans"'));
  await carry(page, [['satchel', 1], ...Array.from({ length: 19 }, (): Carried => ['wood', 30])]);
  await open(page);
  await tile(page, 'satchel').tap();
  await does(page, 'drop').tap();
  expect((await player(page)).pack).toHaveLength(14);
  await expect(page.locator('.caption')).toHaveText('Dropped satchel, 5 fell out');
  expect(await audit(page, { root: '.menu' })).toEqual([]);
});

/** 48 px tiles, and those that are larger. */
for (const [width, height] of [[568, 260], [740, 360]] as const) {
  test(`drinks: how many there are of how many, where the room comes from, and what becomes of them without the waterskin, at ${width}x${height}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await start(page);
    await page.evaluate(() => (document.body.style.cssText = 'font-family: "DejaVu Sans"'));
    const facts = page.locator('.facts');
    const caption = page.locator('.caption');
    const amount = (item: ItemId) => tile(page, item).locator('b');
    for (const lefty of [false, true]) {
      await page.evaluate((lefty) => window.__game.hud.root.classList.toggle('lefty', lefty), lefty);
      await carry(page, [['dirtyWater', 2], ['cleanWater', 1], ['stew', 4]], { needs: { hunger: 90, thirst: 40, warmth: 90 } });
      await open(page);
      await expect(amount('dirtyWater')).toHaveText('2/3');
      await expect(amount('cleanWater')).toHaveText('1/3');
      await expect(amount('stew')).toHaveText('4');
      await expect(tile(page, 'dirtyWater')).toHaveAttribute('aria-label', /2/);
      await expect(caption).toHaveText('3 of 14 places. Drinks 3/3');
      await tile(page, 'cleanWater').tap();
      await expect(facts).toContainText('A waterskin holds 10.');
      expect(await audit(page, { root: '.menu' })).toEqual([]);
      await does(page, 'close').tap();

      await carry(page, [['dirtyWater', 3], ['cleanWater', 7], ['waterskin', 1]], { needs: { hunger: 90, thirst: 40, warmth: 90 } });
      await open(page);
      await expect(amount('cleanWater')).toHaveText('7/10');
      await expect(caption).toHaveText('3 of 14 places. Drinks 10/10');
      // Beside its number the picture can still be told, and the number stays inside its tile.
      const fits = await tile(page, 'cleanWater').evaluate((e) => {
        const [t, b] = [e.getBoundingClientRect(), e.querySelector('b')!];
        const range = document.createRange();
        range.selectNodeContents(b);
        const r = range.getBoundingClientRect();
        return { inside: r.left >= t.left && r.right <= t.right && r.bottom <= t.bottom, size: parseFloat(getComputedStyle(b).fontSize) };
      });
      expect(fits.inside).toBe(true);
      expect(fits.size).toBeGreaterThanOrEqual(16);
      await tile(page, 'cleanWater').tap();
      await expect(facts).toContainText('Your waterskin holds 10.');
      // The same as without one.
      await expect(page.getByRole('img', { name: 'Water from 40 to 80' })).toBeVisible();
      await tile(page, 'waterskin').tap();
      await expect(facts).toContainText('Without it you keep your 10 drinks, but can take no more.');
      await does(page, 'drop').tap();
      await expect(caption).toHaveText('Dropped it, kept 10 drinks');
      expect((await player(page)).pack).toEqual([{ item: 'dirtyWater', n: 3 }, { item: 'cleanWater', n: 7 }]);
      await expect(amount('cleanWater')).toHaveText('7/3');
      expect(await audit(page, { root: '.menu' })).toEqual([]);
      await does(page, 'close').tap();
      await page.evaluate(() => (window.__game.sim.state.drops.length = 0));
    }
  });
}

test('recipes: what can be made comes first, and each shows its materials and its station', async ({ page }) => {
  await start(page);
  await carry(page, [['fibre', 9], ['wood', 4], ['stone', 6], ['rope', 1], ['dirtyWater', 2]]);
  await open(page, 'craft');
  await expect(page.locator('.caption')).toHaveText('Ready to make: 1');
  expect((await order(page)).slice(0, 3)).toEqual(['rope', 'cleanWater', 'stoneAxe']);
  await expect(page.locator('.row.ready')).toHaveCount(1);
  await expect(row(page, 'stoneAxe').locator('.needs-row span')).toHaveText(['4/4', '6/6', '1/2']);
  await expect(row(page, 'stoneAxe').locator('.needs-row .short')).toHaveText('1/2');
  await expect(row(page, 'cleanWater').locator('.place')).toHaveText('Fire');
  await expect(row(page, 'cleanWater').locator('.place')).toHaveClass(/short/);
  // Beside a burning fire it can be made.
  await does(page, 'close').tap();
  await page.evaluate(() => {
    const { sim } = window.__game;
    const { area, x, y } = sim.state.player;
    sim.lamps.push({ kind: 'campfire', area, x: x + 1, y });
  });
  await open(page, 'craft');
  await expect(row(page, 'cleanWater')).toHaveClass(/ready/);
  await expect(row(page, 'cleanWater').locator('.place')).toHaveClass(/enough/);
});

test('making something answers at once: a sound, the new number, and the thing stands out in the bag', async ({ page }) => {
  await start(page);
  await carry(page, [['fibre', 9], ['wood', 4], ['stone', 6]]);
  await open(page, 'craft');
  const { tick } = await state(page);
  await heard(page);
  await expect(page.locator('.recipe')).toContainText('You have 0');
  for (const n of [1, 2]) {
    await does(page, 'make').tap();
    await expect(page.locator('.recipe')).toContainText(`You have ${n}`);
    await expect(page.locator('.caption')).toHaveText(`Made rope. Now ${n}`);
  }
  expect((await heard(page)).filter((s) => s === 'pickup')).toHaveLength(2);
  // Two ropes were what the axe lacked, so now it leads the list. The panel keeps to the rope, whose button is under the thumb.
  expect((await order(page))[0]).toBe('stoneAxe');
  await expect(page.locator('.recipe h2')).toHaveText('Rope');
  await row(page, 'stoneAxe').tap();
  await does(page, 'make').tap();
  await page.getByRole('button', { name: 'Take in hand' }).tap();
  await expect(page.locator('.recipe')).toContainText('In your hand');
  const s = await state(page);
  expect(s.tick).toBe(tick);
  expect(s.player.weapon).toBe('stoneAxe');
  expect(s.player.pack).toEqual([{ item: 'fibre', n: 1 }, { item: 'stoneAxe', n: 1 }]);
  await page.locator('[data-tab=bag]').tap();
  await expect(tile(page, 'stoneAxe')).toHaveClass(/fresh/);
  await expect(tile(page, 'fibre')).not.toHaveClass(/fresh/);
});

/** A finger on the button until told otherwise. With `other`, a second finger taps something else meanwhile. */
async function press(page: Page, button: Locator): Promise<(() => Promise<void>) & { other(b: Locator): Promise<void> }> {
  const cdp = await page.context().newCDPSession(page);
  const middle = async (l: Locator, id: number) => {
    const b = (await l.boundingBox())!;
    return { x: b.x + b.width / 2, y: b.y + b.height / 2, id };
  };
  const touch = (type: 'touchStart' | 'touchEnd', touchPoints: { x: number; y: number; id: number }[]) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints });
  const first = await middle(button, 1);
  await touch('touchStart', [first]);
  return Object.assign(() => touch('touchEnd', []).then(() => {}), {
    other: async (b: Locator) => {
      const second = await middle(b, 2);
      await touch('touchStart', [first, second]);
      await touch('touchEnd', [second]);
    },
  });
}
const ropes = async (page: Page) => count((await player(page)).pack, 'rope');

test('holding the button makes more until it is let go or something runs out, but only ever one tool', async ({ page }) => {
  await start(page);
  await carry(page, [['fibre', 30], ['fibre', 30], ['fibre', 30], ['fibre', 30]]);
  await open(page, 'craft');
  const letGo = await press(page, does(page, 'make'));
  await expect.poll(() => ropes(page)).toBeGreaterThanOrEqual(4);
  await letGo();
  const made = await ropes(page);
  expect(made).toBeLessThan(30);
  await page.waitForTimeout(700);
  expect(await ropes(page)).toBe(made);
  await carry(page, [['fibre', 13]]);
  const stop = await press(page, does(page, 'make'));
  await expect(page.locator('.why')).toHaveText('Missing: 3 fibre');
  await stop();
  expect(await ropes(page)).toBe(3);
  // The success before it is no longer the news.
  await expect(page.locator('.caption')).toHaveText('Nothing ready yet');

  await carry(page, [['wood', 30]]);
  await row(page, 'club').tap();
  const end = await press(page, does(page, 'make'));
  await page.waitForTimeout(1200);
  await end();
  expect(count((await player(page)).pack, 'club')).toBe(1);
});

test('another recipe tapped while the button is held is only chosen, and never made by the old press', async ({ page }) => {
  await start(page);
  await carry(page, [['fibre', 30], ['fibre', 30], ['wood', 30], ['stone', 30]]);
  await open(page, 'craft');
  const letGo = await press(page, does(page, 'make'));
  await expect.poll(() => ropes(page)).toBeGreaterThanOrEqual(1);
  await letGo.other(row(page, 'club'));
  await expect(page.locator('.recipe h2')).toHaveText('Driftwood club');
  const { pack } = await player(page);
  await page.waitForTimeout(1200);
  expect((await player(page)).pack).toEqual(pack);
  await letGo();
  expect((await player(page)).pack).toEqual(pack);
  // The next press counts for the new one, and once.
  await does(page, 'make').tap();
  expect(count((await player(page)).pack, 'club')).toBe(1);
});

test('a tap on the tab that is already open ends the making as well', async ({ page }) => {
  await start(page);
  await carry(page, [['fibre', 30], ['fibre', 30]]);
  await open(page, 'craft');
  const letGo = await press(page, does(page, 'make'));
  await expect.poll(() => ropes(page)).toBeGreaterThanOrEqual(1);
  await letGo.other(page.locator('[data-tab=craft]'));
  const made = await ropes(page);
  await page.waitForTimeout(1200);
  expect(await ropes(page)).toBe(made);
  await letGo();
});

test('the list opens where the chosen recipe is', async ({ page }) => {
  await start(page);
  await open(page, 'craft');
  const seen = (recipe: string) => inView(page, recipe);
  const first = (await order(page))[0]!;
  const last = (await order(page)).at(-1)!;
  expect(await seen(first)).toBe(true);
  // A look into the bag for what is missing changes nothing.
  await row(page, last).tap();
  await page.locator('[data-tab=bag]').tap();
  await page.locator('[data-tab=craft]').tap();
  await expect(row(page, last)).toHaveAttribute('aria-pressed', 'true');
  expect(await seen(last)).toBe(true);
  // Something far down among many that can be made is still chosen the next time.
  await does(page, 'close').tap();
  await carry(page, [['wood', 30], ['stone', 30], ['fibre', 30], ['leaves', 30], ['rope', 9], ['hide', 9], ['resin', 9], ['feather', 9]]);
  await open(page, 'craft');
  const ready = await page.locator('.row.ready').evaluateAll((all) => all.map((e) => (e as HTMLElement).dataset.recipe!));
  expect(ready.length).toBeGreaterThan(6);
  await row(page, ready.at(-1)!).tap();
  await does(page, 'close').tap();
  await open(page, 'craft');
  await expect(row(page, ready.at(-1)!)).toHaveAttribute('aria-pressed', 'true');
  expect(await seen(ready.at(-1)!)).toBe(true);
});

test('opened again, the list begins with what is useful now and not with what can no longer be made', async ({ page }) => {
  await start(page);
  const chosen = page.locator('.row[aria-pressed=true]');
  const top = async (recipe: string) => {
    await expect(chosen).toHaveAttribute('data-recipe', recipe);
    expect([(await order(page))[0], await inView(page, recipe)]).toEqual([recipe, true]);
  };
  // The axe takes the last of the materials.
  await carry(page, [['wood', 4], ['stone', 6], ['rope', 2]]);
  await open(page, 'craft');
  await row(page, 'stoneAxe').tap();
  await does(page, 'make').tap();
  expect(count((await player(page)).pack, 'stoneAxe')).toBe(1);
  await expect(chosen).toHaveAttribute('data-recipe', 'stoneAxe');
  await does(page, 'close').tap();
  await carry(page, [['stoneAxe', 1], ['fibre', 30], ['wood', 30], ['leaves', 30]]);
  await open(page, 'craft');
  await top('rope');
  await does(page, 'close').tap();
  // Enough for a second axe, which hardly anybody wants.
  await carry(page, [['wood', 30], ['stone', 30], ['fibre', 30], ['rope', 9]]);
  await open(page, 'craft');
  await row(page, 'stoneAxe').tap();
  await does(page, 'make').tap();
  await does(page, 'close').tap();
  await open(page, 'craft');
  await top('rope');
});

test('a recipe that is tapped while half under the end of the list comes into view whole', async ({ page }) => {
  await page.setViewportSize({ width: 740, height: 360 });
  await start(page);
  await open(page, 'craft');
  const all = (await order(page)) as string[];
  for (const recipe of [all[3]!, all[4]!, all[9]!, all.at(-1)!]) {
    // Its upper half is in the list, the lower one under the fade or past the end.
    const at = await row(page, recipe).evaluate((e) => {
      const list = e.closest('.scroll')!;
      list.scrollTop = 0;
      const [r, box] = [e, list].map((x) => x.getBoundingClientRect());
      list.scrollTop = r!.top + r!.height / 2 - box!.bottom;
      const now = e.getBoundingClientRect();
      return { x: now.left + now.width / 2, y: Math.min(now.top + 12, box!.bottom - 4) };
    });
    await page.touchscreen.tap(at.x, at.y);
    await expect(row(page, recipe)).toHaveAttribute('aria-pressed', 'true');
    expect([recipe, await inView(page, recipe)]).toEqual([recipe, true]);
  }
});

test('what was just made stays in view when the list is sorted again', async ({ page }) => {
  await page.setViewportSize({ width: 740, height: 360 });
  await start(page);
  // Each time the materials for a second one are gone, so without care it would move far down. In the second case the axe, pick and spear come to the top.
  for (const [pack, recipe] of [
    [[['wood', 9], ['stone', 9], ['rope', 2], ['fibre', 9], ['leaves', 9]], 'stoneAxe'],
    [[['fibre', 4], ['rope', 1], ['wood', 30], ['stone', 30]], 'rope'],
    [[['wood', 4], ['stone', 6], ['rope', 2]], 'stoneAxe'],
  ] as [Carried[], string][]) {
    await carry(page, pack);
    await open(page, 'craft');
    await row(page, recipe).tap();
    await does(page, 'make').tap();
    await expect(page.locator('.recipe')).toContainText(/You have [12]/);
    expect([recipe, await inView(page, recipe)]).toEqual([recipe, true]);
    await expect(row(page, recipe)).toHaveAttribute('aria-pressed', 'true');
    await does(page, 'close').tap();
  }
});

test('arrows wait behind the bow, and are pointed out once there is one', async ({ page }) => {
  await start(page);
  await carry(page, [['wood', 2], ['stone', 1], ['feather', 2]]);
  await open(page, 'craft');
  await expect(page.locator('.caption')).toHaveText('Nothing ready yet');
  const list = await order(page);
  expect(list.indexOf('arrows')).toBe(list.indexOf('bow') + 1);
  await expect(row(page, 'arrows')).not.toHaveClass(/ready/);
  await expect(row(page, 'arrows').locator('.place')).toHaveText('No bow yet');
  await row(page, 'arrows').tap();
  await expect(page.locator('.recipe')).toContainText('Of no use without a bow.');
  await does(page, 'close').tap();
  await carry(page, [['wood', 2], ['stone', 1], ['feather', 2], ['bow', 1]]);
  await open(page, 'craft');
  expect((await order(page))[0]).toBe('arrows');
  await expect(row(page, 'arrows')).toHaveClass(/ready/);
  await does(page, 'make').tap();
  expect(count((await player(page)).pack, 'arrow')).toBe(5);
});

test('an axe says that it need not be held, a spear does not', async ({ page }) => {
  await start(page);
  await carry(page, [['wood', 30], ['stone', 30], ['rope', 9]]);
  await open(page, 'craft');
  for (const [recipe, says] of [['stoneAxe', 'To chop, just carry it.'], ['stonePick', 'To mine, just carry it.'], ['spear', '']] as const) {
    await row(page, recipe).tap();
    await does(page, 'make').tap();
    await expect(does(page, 'equip')).toBeVisible();
    await expect(page.locator('.recipe > p')).toHaveText(says ? [says] : []);
    await page.locator('[data-tab=bag]').tap();
    await tile(page, recipe as ItemId).tap();
    if (says) await expect(page.locator('.facts')).toContainText(says);
    else await expect(page.locator('.facts')).not.toContainText('just carry it');
    await page.locator('[data-tab=craft]').tap();
  }
});

test('real pieces are stations: a workbench, a fire until it burns out, and a rack that holds the meat', async ({ page }) => {
  await start(page);
  /** Puts one up beside the player, finished. */
  const raise = (kind: StructureKind, more: Partial<Structure>) =>
    page.evaluate(([kind, more]) => {
      const { sim } = window.__game;
      const { area, x, y } = sim.state.player;
      sim.state.structures = [{ id: 900, kind, area, x: Math.floor(x) + 1, y: Math.floor(y), rot: 0, put: {}, done: true, hp: 30, solid: true, ...more }];
      sim.base.refresh();
      window.__frames(2);
    }, [kind, more] as const);
  const { tick } = await state(page);
  const at = async (recipe: string, near: boolean) => {
    await open(page, 'craft');
    await expect(row(page, recipe).locator('.place')).toHaveClass(near ? /enough/ : /short/);
    await row(page, recipe).tap();
  };

  await carry(page, [['hide', 4], ['rope', 2], ['dirtyWater', 5], ['rawMeat', 5]]);
  await raise('workbench', {});
  await at('satchel', true);
  await does(page, 'make').tap();
  expect(count((await player(page)).pack, 'satchel')).toBe(1);
  await does(page, 'close').tap();

  await raise('campfire', { burns: tick + 100 });
  await at('cleanWater', true);
  await does(page, 'make').tap();
  expect(count((await player(page)).pack, 'cleanWater')).toBe(1);
  await does(page, 'close').tap();
  // It goes out in front of the player.
  await frames(page, 110);
  await at('cleanWater', false);
  await does(page, 'make').tap();
  await expect(page.locator('.why')).toHaveText('Stand next to a burning fire.');
  await does(page, 'close').tap();

  await raise('dryingRack', { hung: [] });
  await at('driedMeat', true);
  for (let i = 0; i < 3; i++) await does(page, 'make').tap();
  await expect(page.locator('.caption')).toHaveText('Hung up to dry');
  await does(page, 'make').tap();
  await expect(page.locator('.why')).toHaveText('The rack is full for now.');
  await expect(page.locator('.caption')).toContainText('Rack full');
  const s = await state(page);
  expect([s.structures[0]!.hung!.length, count(s.player.pack, 'rawMeat'), count(s.player.pack, 'driedMeat')]).toEqual([3, 2, 0]);
  await does(page, 'close').tap();
  // Broken, it is gone from the list too.
  await page.evaluate(() => {
    const { sim } = window.__game;
    sim.state.structures.length = 0;
    sim.base.refresh();
    window.__frames(1);
  });
  await at('driedMeat', false);
});

test('when it cannot be made it says why: materials, station, full bag', async ({ page }) => {
  await start(page);
  await carry(page, [['hide', 4], ['rope', 2], ['wood', 3]]);
  await open(page, 'craft');
  const before = (await player(page)).pack;
  for (const [recipe, why] of [['club', 'Missing: 2 wood'], ['satchel', 'Stand next to a workbench.']] as const) {
    await row(page, recipe).tap();
    await expect(page.locator('.why')).toHaveCount(0);
    await heard(page);
    await does(page, 'make').tap();
    await expect(page.locator('.why')).toHaveText(why);
    expect(await heard(page)).toEqual(['tap']);
  }
  expect((await player(page)).pack).toEqual(before);
  await does(page, 'close').tap();
  await carry(page, [...Array.from({ length: 13 }, (): Carried => ['spear', 1]), ['wood', 30]]);
  await open(page, 'craft');
  await expect(page.locator('.caption')).toHaveText('Nothing ready yet. Bag full');
  await row(page, 'club').tap();
  await does(page, 'make').tap();
  await expect(page.locator('.why')).toHaveText('Your bag is full. Drop something first.');
  expect(count((await player(page)).pack, 'wood')).toBe(30);
});

test('the recipes scroll up and down only, show that they go on, and a scroll chooses nothing', async ({ page }) => {
  await start(page);
  await open(page, 'craft');
  const roll = page.locator('.roll');
  const at = () => page.locator('.roll .scroll').evaluate((e) => ({ top: e.scrollTop, left: e.scrollLeft, end: e.scrollHeight - e.clientHeight, wide: e.scrollWidth - e.clientWidth }));
  await expect(roll).toHaveClass(/below/);
  await expect(page.locator('.more')).toHaveCSS('opacity', '1');
  const cdp = await page.context().newCDPSession(page);
  const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', at?: { x: number; y: number }) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: at ? [at] : [] });
  await touch('touchStart', { x: 300, y: 330 });
  // Mostly up, and a little to the side as a thumb goes.
  for (let i = 1; i <= 10; i++) await touch('touchMove', { x: 300 - i * 4, y: 330 - i * 20 });
  await touch('touchEnd');
  await expect.poll(async () => (await at()).top).toBeGreaterThan(80);
  expect(await at()).toMatchObject({ left: 0, wide: 0 });
  await expect(page.locator('.row[aria-pressed=true]')).toHaveAttribute('data-recipe', 'rope');
  await page.locator('.roll .scroll').evaluate((e) => (e.scrollTop = 1e5));
  await expect(roll).not.toHaveClass(/below/);
});

test.describe('interruptions while the bag is open', () => {
  const holding = async (page: Page) => {
    await start(page);
    await carry(page, [['fibre', 30], ['fibre', 30], ['fibre', 30], ['fibre', 30]]);
    await open(page, 'craft');
    const { tick } = await state(page);
    const letGo = await press(page, does(page, 'make'));
    await expect.poll(() => ropes(page)).toBeGreaterThanOrEqual(2);
    return { tick, letGo };
  };
  /** Nothing more is made, the world stands still, and the bag is there again. */
  const still = async (page: Page, { tick, letGo }: Awaited<ReturnType<typeof holding>>, back: () => Promise<unknown>) => {
    const made = await ropes(page);
    await page.waitForTimeout(700);
    expect(await ropes(page), 'made while interrupted').toBe(made);
    await letGo();
    await back();
    await expect(does(page, 'make')).toBeVisible();
    await frames(page, 10);
    expect((await state(page)).tick).toBe(tick);
    await does(page, 'close').tap();
    await frames(page, 10);
    expect((await state(page)).tick).toBeGreaterThan(tick);
  };

  test('turning the phone', async ({ page }) => {
    const held = await holding(page);
    await page.setViewportSize({ width: 412, height: 915 });
    await expect(page.getByRole('heading', { name: 'Turn your phone' })).toBeVisible();
    await page.keyboard.press('KeyI');
    await still(page, held, () => page.setViewportSize({ width: 915, height: 412 }));
  });

  test('a call', async ({ page }) => {
    const held = await holding(page);
    const hide = (on: boolean) =>
      page.evaluate((h) => {
        Object.defineProperty(document, 'hidden', { configurable: true, get: () => h });
        document.dispatchEvent(new Event('visibilitychange'));
      }, on);
    await hide(true);
    await still(page, held, () => hide(false));
  });

  test('a lost picture', async ({ page }) => {
    const held = await holding(page);
    await page.evaluate(() => {
      const loss = window.__game.engine.renderer.getContext().getExtension('WEBGL_lose_context')!;
      Object.assign(window, { __loss: loss });
      loss.loseContext();
    });
    await expect(page.getByRole('heading', { name: 'The picture is gone' })).toBeVisible();
    await page.keyboard.press('KeyI');
    await still(page, held, async () => {
      await page.evaluate(() => (window as unknown as { __loss: { restoreContext(): void } }).__loss.restoreContext());
      await pictureBack(page);
      await expect(page.getByRole('heading', { name: 'The picture is gone' })).toBeHidden();
    });
  });

  test('the back gesture still counts after one that came while the phone was turned', async ({ page }) => {
    // Escape is the desktop's back gesture: the browser gives it to the same watcher.
    await start(page);
    await page.evaluate(() => {
      const w = window as unknown as { CloseWatcher: new () => { onclose: unknown }; __open: Set<object> };
      const Real = w.CloseWatcher;
      w.__open = new Set();
      w.CloseWatcher = class extends Real {
        constructor() {
          super();
          w.__open.add(this);
          (this as unknown as EventTarget).addEventListener('close', () => w.__open.delete(this));
        }
      };
    });
    const watchers = () => page.evaluate(() => (window as unknown as { __open: Set<object> }).__open.size);
    await open(page);
    expect(await watchers()).toBe(1);
    await page.setViewportSize({ width: 412, height: 915 });
    await expect(page.getByRole('heading', { name: 'Turn your phone' })).toBeVisible();
    for (let i = 0; i < 2; i++) {
      await page.keyboard.press('Escape');
      expect(await watchers()).toBe(1);
    }
    await page.setViewportSize({ width: 915, height: 412 });
    await expect(menu(page)).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(menu(page)).toBeHidden();
  });

  test('the back gesture closes the bag, and where it leaves full screen first the game waits', async ({ page }) => {
    // What a phone does with the gesture cannot be done from here, so the browser's side of it is played.
    await page.addInitScript(() => {
      const open = new Set<object>();
      Object.assign(window, {
        __watchers: open,
        CloseWatcher: class {
          onclose: (() => void) | null = null;
          constructor() {
            open.add(this);
          }
          destroy() {
            open.delete(this);
          }
        },
      });
    });
    await start(page);
    const watchers = () => page.evaluate(() => (window as unknown as { __watchers: Set<object> }).__watchers.size);
    expect(await watchers()).toBe(0);
    await open(page);
    expect(await watchers()).toBe(1);
    await page.evaluate(() => [...(window as unknown as { __watchers: Set<{ onclose(): void }> }).__watchers][0]!.onclose());
    await expect(menu(page)).toBeHidden();
    expect(await watchers()).toBe(0);
    const { tick } = await state(page);
    await frames(page, 10);
    expect((await state(page)).tick).toBeGreaterThan(tick);

    await open(page);
    const stopped = (await state(page)).tick;
    await page.evaluate(() => document.dispatchEvent(new Event('fullscreenchange')));
    await expect(page.getByRole('heading', { name: 'Paused' })).toBeVisible();
    await expect(menu(page)).toBeHidden();
    expect(await watchers()).toBe(0);
    await frames(page, 10);
    expect((await state(page)).tick).toBe(stopped);
    await page.getByRole('button', { name: 'Resume' }).tap();
    await frames(page, 10);
    expect((await state(page)).tick).toBeGreaterThan(stopped);
  });
});

const EVERYTHING: ItemId[] = [
  'wood', 'stone', 'fibre', 'leaves', 'resin', 'hide', 'feather', 'scrap', 'rope', 'berries', 'rawMeat', 'cookedMeat', 'driedMeat', 'dirtyWater', 'cleanWater', 'herbTea', 'stew', 'herbs', 'ration',
  'bandage', 'poultice', 'arrow', 'decoy', 'hideCoat', 'paddedVest', 'waterskin', 'modulator', 'club', 'stoneAxe', 'stonePick', 'spear', 'bow', 'torch', 'machete', 'steelPick', 'lantern', 'filterMask',
];

for (const [width, height] of [[740, 360], [915, 412]] as const) {
  for (const inset of [{ left: 0, right: 0, top: 0, bottom: 0 }, { left: 47, right: 47, top: 0, bottom: 21 }]) {
    test(`everything in the bag fits ${width}x${height} with ${inset.left ? 'a notch and home bar' : 'no insets'}`, async ({ page }) => {
      test.slow();
      const cdp = await page.context().newCDPSession(page);
      await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: inset });
      await page.setViewportSize({ width, height });
      await start(page);
      for (const [lefty, wide] of [[false, false], [true, false], [false, true]]) {
        await page.evaluate(([lefty, wide]) => {
          document.querySelector('.hud')!.classList.toggle('lefty', lefty);
          // Some phones have a wider font than this machine.
          document.body.style.cssText = wide ? 'letter-spacing: 0.06em; font-family: "DejaVu Sans"' : '';
        }, [lefty, wide] as const);
        const how = `${lefty ? 'left' : 'right'}-handed${wide ? ', wide font' : ''}`;
        await carry(page, [], { needs: { hunger: 100, thirst: 100, warmth: 100 }, hp: 100, weapon: null, quick: null });
        await open(page);
        expect(await audit(page, { inset, root: '.menu' }), `${how}, empty`).toEqual([]);
        const panel = (await page.locator('.panel').boundingBox())!;
        expect(panel.x < width / 2, how).toBe(lefty);
        await does(page, 'close').tap();
        // Twenty places with the satchel. In two turns every item has been in there, and has been chosen.
        for (const [part, needs] of [[EVERYTHING.slice(0, 19), { hunger: 41, thirst: 32, warmth: 73 }], [EVERYTHING.slice(18), { hunger: 100, thirst: 100, warmth: 100 }]] as const) {
          await carry(page, [...part.map((item): Carried => (item === 'torch' ? [item, 1, 100] : [item, ['wood', 'arrow', 'fibre'].includes(item) ? 30 : GEAR.drinks.has(item) ? 10 : 1])), ['satchel', 1]], { weapon: part.includes('bow') ? 'bow' : null, hp: 64, needs });
          await open(page);
          for (const item of part) {
            await tile(page, item).tap();
            expect(await audit(page, { inset, root: '.menu' }), `${how}, ${item}`).toEqual([]);
          }
          // And what is said about them. The hands and the quick button take only what they can.
          for (const item of wide ? part : []) {
            for (const what of ['equip', 'quick', 'drop']) {
              if (!(await tile(page, item).count())) await page.evaluate((item) => (window.__game.sim.state.player.pack.push({ item, n: 1 }), window.__game.menu.open(window.__game.sim)), item);
              if ((await tile(page, item).getAttribute('aria-pressed')) === 'false') await tile(page, item).tap();
              if (!(await does(page, what).count())) continue;
              await does(page, what).tap();
              expect(await audit(page, { inset, root: '.menu' }), `${how}, ${what} ${item}`).toEqual([]);
            }
          }
          await does(page, 'close').tap();
        }
        // Every recipe, with large numbers, after a press that failed.
        await carry(page, [['wood', 30], ['wood', 30], ['stone', 30], ['stone', 30], ['rope', 1], ['hide', 2]], { weapon: null });
        await open(page, 'craft');
        const all = await order(page);
        expect(all).toHaveLength(20);
        for (const recipe of all) {
          await row(page, recipe!).tap();
          expect(await audit(page, { inset, root: '.menu' }), `${how}, ${recipe}`).toEqual([]);
          if (await does(page, 'make').evaluate((b) => b.classList.contains('off'))) {
            await does(page, 'make').tap();
            expect(await audit(page, { inset, root: '.menu' }), `${how}, ${recipe} refused`).toEqual([]);
          }
        }
        // The longest names, just made: the button to take a weapon in hand has to fit as well.
        await does(page, 'close').tap();
        await carry(page, [['wood', 30], ['stone', 30], ['rope', 30]], { weapon: null });
        await open(page, 'craft');
        for (const recipe of ['club', 'stoneAxe']) {
          await row(page, recipe).tap();
          await does(page, 'make').tap();
          await expect(does(page, 'equip')).toBeVisible();
          expect(await audit(page, { inset, root: '.menu' }), `${how}, ${recipe} made`).toEqual([]);
        }
        await page.locator('[data-tab=bag]').tap();
        await does(page, 'close').tap();
      }
    });
  }
}

for (const [width, height] of [[740, 360], [915, 412]] as const) {
  test(`the rail has room for a fourth tab at ${width}x${height} with a notch and home bar`, async ({ page }) => {
    const inset = { left: 47, right: 47, top: 0, bottom: 21 };
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: inset });
    await page.setViewportSize({ width, height });
    await start(page);
    await carry(page, [['wood', 30], ['stoneAxe', 1], ['berries', 4]]);
    // Stands in for the one that #14 brings.
    await page.evaluate(() => {
      const { menu } = window.__game as unknown as { menu: { root: HTMLElement; tabs: { id: string }[] } };
      const rail = menu.root.querySelector('.rail')!;
      if (menu.tabs.length > 3) return;
      const more = rail.querySelector('[data-tab=craft]')!.cloneNode(true) as HTMLElement;
      more.dataset.tab = 'blueprints';
      more.querySelector('span')!.textContent = 'Build';
      rail.querySelector('[data-tab=craft]')!.after(more);
    });
    for (const [lefty, wide] of [[false, false], [true, false], [false, true], [true, true]]) {
      await page.evaluate(([lefty, wide]) => {
        document.querySelector('.hud')!.classList.toggle('lefty', lefty);
        document.body.style.cssText = wide ? 'letter-spacing: 0.06em; font-family: "DejaVu Sans"' : '';
      }, [lefty, wide] as const);
      await open(page);
      await expect(page.locator('.rail button')).toHaveCount(5);
      for (const tab of ['bag', 'craft', 'map']) {
        await page.locator(`[data-tab=${tab}]`).tap();
        expect(await audit(page, { inset, root: '.menu' }), `${tab}, ${lefty ? 'left' : 'right'}-handed${wide ? ', wide font' : ''}`).toEqual([]);
      }
      await page.locator('[data-tab=bag]').tap();
      await does(page, 'close').tap();
    }
  });
}
