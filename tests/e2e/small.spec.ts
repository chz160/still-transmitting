import { expect as strict, test, type Page } from '@playwright/test';
import { ITEMS, type ItemId } from '../../src/data/items.ts';
import type { Region } from '../../src/data/needs.ts';
import { REGIONS } from '../../src/data/regions.ts';
import type { Loot, Structure } from '../../src/sim/types.ts';
import type { Placing } from '../../src/ui/placing.ts';
import { holdFrames, ON_ISLAND, type TestWindow } from '../helpers/page.ts';

/** The pages of the bag and of a storage box on the smallest phones: an old one is 568 by 260 with the browser's bars showing. */

declare const window: Window & TestWindow & { __game: { react(events: object[]): void; sound: { log: string[] }; placing: Placing }; __look(what: string, spaced: boolean, inset: Inset): string[]; __heard: string[] };

const expect = strict.configure({ timeout: 20_000 });

// With everything on the map.
test.use(ON_ISLAND);

interface Inset {
  left: number;
  right: number;
  bottom: number;
}
const INSETS: Inset[] = [{ left: 0, right: 0, bottom: 0 }, { left: 47, right: 47, bottom: 21 }];
const BOX = 900;

/** The whole island is known, and a full, damaged box stands beside the player. Time passes only through `__frames`, and nothing is drawn. */
async function start(page: Page, width: number, height: number, inset: Inset): Promise<void> {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: { top: 0, ...inset } });
  await page.setViewportSize({ width, height });
  await holdFrames(page);
  await page.addInitScript(() => (Element.prototype.requestFullscreen = () => Promise.resolve()));
  await page.goto('/');
  await page.evaluate((id) => {
    const g = window.__game;
    g.engine.renderer.render = () => {};
    g.play();
    const { sim } = g;
    const { state } = sim;
    Object.assign(state, { kept: [], animals: [], visits: null });
    const wide = Math.ceil(sim.area.w / 4);
    Object.assign(state.known, { seen: 'f'.repeat((wide * wide) / 4), found: sim.area.places.map((p) => p.id) });
    const { x, y } = state.player;
    const box: Structure = { id, kind: 'storage', area: sim.area.id, x: Math.floor(x) + 1, y: Math.floor(y), rot: 0, put: { wood: 8 }, done: true, solid: true, hp: 5, box: Array.from({ length: 16 }, () => ({ item: 'wood', n: 30 })) };
    state.structures.push(box);
    sim.base.refresh();
    window.__frames(2);
  }, BOX);
}

const carry = (page: Page, items: ItemId[]) =>
  page.evaluate(([items, stacks]) => {
    const p = window.__game.sim.state.player;
    p.pack.splice(0, 99, ...items.map((item, i) => ({ item, n: stacks[i]!, ...(item === 'torch' && { wear: 100 }) })));
    Object.assign(p, { hp: 64, weapon: items.includes('bow') ? 'bow' : null, needs: { hunger: 41, thirst: 32, warmth: 73 } });
    window.__frames(1);
  }, [items, items.map((i) => ITEMS[i].stack)] as const);
const openBag = (page: Page) => page.locator('[data-b=bag]').tap();
const openBox = (page: Page, taken?: Loot) => page.evaluate(([id, taken]) => window.__game.react([{ type: 'openBox', id, taken }]), [BOX, taken] as const);
const tab = (page: Page, id: string) => page.locator(`[data-tab=${id}]`);
const does = (page: Page, what: string) => page.locator(`.menu [data-do=${what}]`);

/**
 * Puts `__look` on the page. It finds what is wrong with the menu that is open: something cannot be reached, is under 48 px, or its words are small, cut
 * off or on top of others. What is in a list is scrolled to first, all else has to be on the screen as it is.
 */
const looking = (page: Page) =>
  page.evaluate(() => {
    window.__look = (what, spaced, inset) => {
      const out: string[] = [];
      const root = document.querySelector<HTMLElement>('.menu')!;
      // What shakes its head or jumps is looked at when it stands still again.
      for (const a of root.getAnimations({ subtree: true })) a.finish();
      const safe = new DOMRect(inset.left, 0, innerWidth - inset.left - inset.right, innerHeight - inset.bottom);
      const name = (e: Element) => e.getAttribute('aria-label') ?? (e.textContent!.trim().slice(0, 40) || e.className);
      const says = (r: DOMRect) => [r.left, r.top, r.right, r.bottom].map(Math.round).join();
      const wide = (r: DOMRect, o: DOMRect) => r.left >= o.left - 0.6 && r.right <= o.right + 0.6;
      const inside = (r: DOMRect, o: DOMRect) => wide(r, o) && r.top >= o.top - 0.6 && r.bottom <= o.bottom + 0.6;
      const over = (a: DOMRect, b: DOMRect, by: number) => Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > by;
      const shown = [...root.querySelectorAll<HTMLElement>('*')].filter((e) => e.checkVisibility());

      const lists = shown.filter((e) => e.matches('.scroll'));
      for (const list of lists) {
        const { overflowY, touchAction } = getComputedStyle(list);
        if (list.scrollHeight > list.clientHeight + 1 && (overflowY !== 'auto' || touchAction !== 'pan-y')) out.push(`${name(list)} does not scroll by touch`);
        if (list.scrollWidth > list.clientWidth) out.push(`${name(list)} scrolls sideways`);
      }

      for (const e of shown.filter((e) => e.matches('button, .tile, .panel, .hold, .caption, .roll, .map'))) {
        const list = e.closest<HTMLElement>('.scroll');
        if (list) e.scrollIntoView({ block: 'nearest' });
        const r = e.getBoundingClientRect();
        if (!inside(r, safe)) out.push(`${name(e)} leaves the screen: ${says(r)}`);
        if (list && !inside(r, list.getBoundingClientRect())) out.push(`${name(e)} cannot be scrolled into view: ${says(r)}`);
        if (e.matches('button, .tile') && (r.width < 47.95 || r.height < 47.95)) out.push(`${name(e)} is ${r.width.toFixed(1)}x${r.height.toFixed(1)}`);
        // Two marks on the map may lie under one thumb, and a second tap goes on to the other.
        if (!e.matches('button:not(.pin)')) continue;
        for (const [dx, dy] of [[0, 0], [23, 0], [-23, 0], [0, 23], [0, -23]] as const) {
          if (!e.contains(document.elementFromPoint(r.left + r.width / 2 + dx, r.top + r.height / 2 + dy))) out.push(`${name(e)} is covered at ${dx},${dy}`);
        }
      }
      for (const list of lists) list.scrollTop = 0;

      const texts: { text: string; r: DOMRect; list: Element | null }[] = [];
      const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      while (walk.nextNode()) {
        const node = walk.currentNode;
        const e = node.parentElement!;
        const text = node.textContent!.trim();
        if (!text || !e.checkVisibility()) continue;
        if (parseFloat(getComputedStyle(e).fontSize) < 16) out.push(`"${text}" is under 16 px`);
        const range = document.createRange();
        range.selectNodeContents(node);
        const r = range.getBoundingClientRect();
        const list = e.closest('.scroll');
        const box = e.closest('button, .panel, .hold, .caption, .map')!;
        // The widest font of all has no room for 29 letters beside the panel, so there the line above a list may end in dots.
        const dots = box.matches('.caption') && spaced;
        if (!dots) {
          // What a list has is as high as it needs, and the list has been looked at above.
          const fits = list && !box.matches('button') ? wide : inside;
          if (!fits(r, box.getBoundingClientRect())) out.push(`"${text}" ${says(r)} leaves its box ${says(box.getBoundingClientRect())}`);
          // The arrow at the N reaches over its circle on purpose.
          if (e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).display !== 'inline' && !e.matches('.north')) out.push(`"${text}" is cut off`);
          if (e.matches('.hold p') && e.scrollHeight > e.clientHeight + 1) out.push(`"${text}" has too many lines`);
        }
        for (const o of texts) if (o.list === list && over(o.r, r, 4)) out.push(`"${o.text}" overlaps "${text}"`);
        texts.push({ text, r, list });
      }
      for (const n of root.querySelectorAll('.map .name')) {
        for (const o of root.querySelectorAll('.map :is(.pin, .north, .me)')) {
          const r = o.getBoundingClientRect();
          // Of a mark only the middle is to be seen. The rest is for the thumb.
          const rim = o.matches('.pin') ? 15 : 4;
          if (over(n.getBoundingClientRect(), new DOMRect(r.x + rim, r.y + rim, r.width - 2 * rim, r.height - 2 * rim), 0)) out.push(`the name ${n.textContent} is on ${name(o)}`);
        }
      }
      return out.map((o) => `${what}: ${o}`);
    };
  });

const PACKS: ItemId[][] = [
  ['wood', 'stone', 'fibre', 'leaves', 'resin', 'hide', 'feather', 'scrap', 'rope', 'berries', 'rawMeat', 'cookedMeat', 'driedMeat', 'dirtyWater', 'cleanWater', 'herbTea', 'stew', 'herbs', 'ration', 'satchel'],
  ['bandage', 'poultice', 'arrow', 'decoy', 'hideCoat', 'paddedVest', 'waterskin', 'modulator', 'club', 'stoneAxe', 'stonePick', 'spear', 'bow', 'torch', 'machete', 'steelPick', 'lantern', 'filterMask', 'rope', 'satchel'],
];

const SIZES = [[568, 260], [568, 320], [667, 331], [740, 360]] as const;
/** What this machine has, one that is a little wider, and one that is wider than that of any phone. A line that is just full in one of them is not in another. */
const FONTS = { own: '', wide: 'font-family: "DejaVu Sans"', spaced: 'font-family: "DejaVu Sans"; letter-spacing: 0.12em' };
type Font = keyof typeof FONTS;
/** For the left hand, and in which font. */
const HOW: readonly (readonly [boolean, Font])[] = [[false, 'own'], [true, 'own'], [false, 'wide'], [false, 'spaced'], [true, 'spaced']];
const dress = (page: Page, lefty: boolean, font: Font) =>
  page.evaluate(([lefty, css]) => {
    window.__game.hud.root.classList.toggle('lefty', lefty);
    document.body.style.cssText = css;
  }, [lefty, FONTS[font]] as const);

/** Where the places are on both sides. (The list may scroll to what has been put in.) */
const places = (page: Page) =>
  page.evaluate(() =>
    ['bag', 'box'].map((side) => {
      const [list, tiles] = ['.body', '.tiles'].map((s) => document.querySelector(`[data-side=${side}] ${s}`)!.getBoundingClientRect());
      return [side, list!.top, list!.height, tiles!.height];
    }),
  );

for (const [width, height] of SIZES) {
  for (const inset of INSETS) {
    test(`everything in the bag and the box can be reached, hit and read on ${width}x${height} with ${inset.left ? 'a notch and home bar' : 'no insets'}`, async ({ page }, info) => {
      test.slow();
      await start(page, width, height, inset);
      await looking(page);
      for (const [lefty, font] of HOW) {
        await dress(page, lefty, font);
        const spaced = font === 'spaced';
        const how = `${lefty ? 'left' : 'right'}-${font}`;
        const shot = (what: string) => page.screenshot({ path: info.outputPath(`${how}-${what}.png`) });
        /** Looks at the page as it is, and after a press on each of `buttons`. Presses like a keyboard does, which takes no time. */
        const look = (what: string, buttons = '') =>
          page.evaluate(([what, buttons, spaced, inset]) => {
            const out = window.__look(what, spaced, inset);
            for (let i = 0; buttons && i < document.querySelectorAll(buttons).length; i++) {
              const b = document.querySelectorAll<HTMLElement>(buttons)[i]!;
              b.click();
              out.push(...window.__look(`${what}, ${b.getAttribute('aria-label')}`, spaced, inset));
              // With the reason why not, or with what has been made.
              const make = document.querySelector<HTMLElement>('.menu [data-do=make]');
              if (!make?.checkVisibility() || !b.isConnected) continue;
              make.click();
              out.push(...window.__look(`${what}, made ${b.getAttribute('aria-label')}`, spaced, inset));
            }
            return out;
          }, [what, buttons, spaced, inset] as const);

        await carry(page, []);
        await openBag(page);
        await tab(page, 'bag').tap();
        await expect(page.locator('.rail button')).toHaveText(['Bag', 'Craft', 'Build', 'Map', 'Close']);
        expect.soft(await look('empty'), how).toEqual([]);
        for (const [i, pack] of PACKS.entries()) {
          await does(page, 'close').tap();
          await carry(page, pack);
          await openBag(page);
          await expect(page.locator('.tile')).toHaveCount(20);
          await shot(`bag-${i}`);
          expect.soft(await look('bag', 'button.tile'), how).toEqual([]);
        }
        await does(page, 'close').tap();
        await carry(page, ['wood', 'wood', 'stone', 'stone', 'fibre', 'rope', 'hide']);
        await openBag(page);
        await tab(page, 'craft').tap();
        await shot('craft');
        await expect(page.locator('[data-recipe]')).toHaveCount(20);
        expect.soft(await look('craft', '[data-recipe]'), how).toEqual([]);
        // At a fire there is a second button in the panel, and there is time for it to say more.
        await does(page, 'close').tap();
        await carry(page, ['wood', 'fibre', 'rope', 'rawMeat', 'dirtyWater', 'herbs']);
        const fire = (on: boolean) =>
          page.evaluate((on) => {
            const { sim } = window.__game;
            const { state } = sim;
            const { x, y } = state.player;
            state.structures.splice(1);
            if (on) state.structures.push({ id: 901, kind: 'campfire', area: sim.area.id, x: Math.floor(x) - 1, y: Math.floor(y), rot: 0, put: {}, done: true, solid: true, hp: 40, burns: state.tick + 200 * 30 } as Structure);
            sim.base.refresh();
          }, on);
        await fire(true);
        await openBag(page);
        await expect(does(page, 'feed')).toBeVisible();
        await shot('cook');
        expect.soft(await look('at a fire', '[data-recipe]'), how).toEqual([]);
        await page.locator('[data-recipe=stew]').evaluate((b) => (b as HTMLElement).click());
        for (let i = 0; i < 3; i++) {
          await does(page, 'feed').evaluate((b) => (b as HTMLElement).click());
          expect.soft(await look(`wood ${i}`), how).toEqual([]);
        }
        await expect(page.locator('.menu .caption')).toHaveText('The fire has enough wood');
        await fire(false);
        await tab(page, 'build').tap();
        await shot('build');
        await expect(page.locator('[data-plan]')).toHaveCount(12);
        await expect(does(page, 'clear')).toBeVisible();
        expect.soft(await look('build'), how).toEqual([]);
        await tab(page, 'map').tap();
        await shot('map');
        expect(await page.locator('.pin').count()).toBeGreaterThan(12);
        expect.soft(await look('map', '.pin'), how).toEqual([]);
        await tab(page, 'bag').tap();
        await does(page, 'close').tap();

        await carry(page, PACKS[0]!);
        await openBox(page);
        await expect(page.locator('.hold button.tile')).toHaveCount(36);
        await expect(does(page, 'mend')).toBeVisible();
        await shot('box');
        // The box is full, so nothing leaves the bag, and the satchel would leave too much behind.
        expect.soft(await look('box', '[data-side=bag] button.tile'), how).toEqual([]);
        await page.evaluate(() => void window.__game.sim.state.structures[0]!.box!.pop());
        await page.locator('[data-side=bag] [data-item=satchel]').evaluate((b) => (b as HTMLElement).click());
        await expect(page.locator('[data-side=bag] p')).toHaveText('5 would fall out without it');
        expect.soft(await look('box keeps the satchel out'), how).toEqual([]);
        await does(page, 'close').tap();
        // The longest that is ever said about a box.
        await openBox(page, { item: 'cookedMeat', n: 5 });
        await expect(page.locator('[data-side=box] p')).toHaveText('Someone was here. 5 cooked meat gone');
        await shot('theft');
        expect.soft(await look('box after a theft'), how).toEqual([]);
        // Whatever is said next takes no less room, so that no place moves away from under the thumb.
        const before = await places(page);
        await page.locator('[data-side=bag] .tile[data-item=wood]').evaluate((b) => (b as HTMLElement).click());
        await expect(page.locator('[data-side=box] p')).toHaveText('Put in 30 wood');
        expect.soft(await places(page), how).toEqual(before);
        await does(page, 'close').tap();
        // The next time it is an ordinary box again.
        await openBox(page);
        await expect(page.locator('[data-side=box] p')).toHaveText('Tap to take out');
        await expect(page.locator('p[data-room]')).toHaveCount(0);
        // The wood has filled it again. Its places also stay where they are when one is taken out and put back, and so do those of the bag.
        const count = (side: string) => page.locator(`[data-side=${side}] header b`);
        const full = await places(page);
        for (const [side, box, bag] of [['box', '15/16', 'Full'], ['bag', 'Full', '19/20'], ['box', '15/16', 'Full'], ['bag', 'Full', '19/20']] as const) {
          await expect(count('box')).toHaveText(side === 'box' ? 'Full' : '15/16');
          await page.locator(`[data-side=${side}] .tile[data-item=wood]`).first().evaluate((b) => (b as HTMLElement).click());
          await expect(count('box')).toHaveText(box);
          await expect(count('bag')).toHaveText(bag);
          expect.soft(await places(page), `${how}, ${box}`).toEqual(full);
        }
        await does(page, 'close').tap();
      }
    });
  }
}

test('the tabs move to the top only on the smallest phones, and from 740x360 on nothing but the recipes and blueprints scrolls', async ({ page }) => {
  await start(page, 740, 360, INSETS[1]!);
  await carry(page, PACKS[1]!);
  await openBag(page);
  for (const [width, height, top] of [[568, 260, true], [568, 320, true], [640, 300, true], [667, 331, false], [740, 360, false], [844, 390, false], [915, 412, false]] as const) {
    await page.setViewportSize({ width, height });
    const seen = await page.evaluate(() => {
      const [first, last] = ['[data-tab=bag]', '.close'].map((s) => document.querySelector(`.rail ${s}`)!.getBoundingClientRect());
      const long = new Set<string>();
      for (const b of document.querySelectorAll<HTMLElement>('button.tile')) {
        b.click();
        for (const e of document.querySelectorAll<HTMLElement>('.menu .scroll')) if (e.scrollHeight > e.clientHeight + 1) long.add(e.parentElement!.className);
      }
      return { top: first!.top === last!.top, side: first!.left === last!.left, long: [...long] };
    });
    expect([width, height, seen.top, seen.side]).toEqual([width, height, top, !top]);
    if (width >= 740) expect([width, seen.long]).toEqual([width, []]);
  }
});

/** One finger. */
async function finger(page: Page) {
  const cdp = await page.context().newCDPSession(page);
  const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', at?: { x: number; y: number }) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: at ? [at] : [] });
  const middle = async (what: string) => {
    const b = (await page.locator(what).boundingBox())!;
    return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
  };
  return {
    down: async (what: string) => void (await touch('touchStart', await middle(what))),
    up: async () => void (await touch('touchEnd')),
    /** Up the screen from the middle of something, as a thumb goes. */
    async drag(what: string, by: number) {
      const { x, y } = await middle(what);
      await touch('touchStart', { x, y });
      for (let i = 1; i <= 10; i++) await touch('touchMove', { x: x - i, y: y - (by * i) / 10 });
      await touch('touchEnd');
    },
  };
}

test('on the smallest phone a finger scrolls the places without choosing one, and what is tapped is described beside them', async ({ page }) => {
  await start(page, 568, 260, INSETS[1]!);
  await carry(page, PACKS[0]!);
  await openBag(page);
  const f = await finger(page);
  const list = page.locator('.places .scroll');
  const top = () => list.evaluate((e) => e.scrollTop);
  // It says that there is more.
  await expect(page.locator('.places .track')).toBeVisible();
  await f.drag('.tile[data-item=rawMeat]', 100);
  await expect.poll(top).toBeGreaterThan(30);
  await expect(page.locator('.tile[aria-pressed=true]')).toHaveCount(0);
  await page.locator('.tile[data-item=satchel]').tap();
  await expect(page.locator('.panel h2')).toHaveText('Satchel');
  // The list stays where it is.
  expect(await top()).toBeGreaterThan(30);
  await expect(page.locator('.panel h2')).toBeInViewport({ ratio: 1 });
  await expect(does(page, 'drop')).toBeInViewport({ ratio: 1 });
  // So do the words about food, which are longer than there is room for.
  const about = page.locator('.about > .scroll');
  await page.locator('.tile[data-item=stew]').tap();
  const more = await about.evaluate((e) => e.scrollHeight - e.clientHeight);
  expect(more).toBeGreaterThan(10);
  await f.drag('.about > .scroll', 60);
  await expect.poll(() => about.evaluate((e) => e.scrollTop)).toBeGreaterThan(5);
  await expect(does(page, 'use')).toBeInViewport({ ratio: 1 });
  // What it does can be read before one scrolls.
  await page.evaluate(() => Object.assign(window.__game.sim.state.player, { hp: 100, needs: { hunger: 100, thirst: 100, warmth: 100 } }));
  await page.locator('.tile[data-item=berries]').tap();
  await page.locator('.tile[data-item=stew]').tap();
  await expect(page.locator('.facts span')).toHaveCount(4);
  // The last 3 px of a line are empty.
  expect(await about.evaluate((e) => (e.scrollTop ? -99 : e.getBoundingClientRect().bottom - e.querySelector('.facts')!.getBoundingClientRect().bottom))).toBeGreaterThan(-3);
  // Without the satchel all places fit, and there is no track.
  await page.locator('.tile[data-item=satchel]').tap();
  await does(page, 'drop').tap();
  await expect(page.locator('.tile')).toHaveCount(14);
  await expect(page.locator('.places .track')).toBeHidden();
  await does(page, 'close').tap();
  await expect(page.locator('.menu')).toHaveCount(0);
});

test('on the smallest phone holding the button still makes more, and the reason why it ends is on the screen', async ({ page }) => {
  await start(page, 568, 260, INSETS[1]!);
  await carry(page, ['fibre', 'fibre']);
  await openBag(page);
  await tab(page, 'craft').tap();
  const f = await finger(page);
  const ropes = () => page.evaluate(() => window.__game.sim.state.player.pack.reduce((n, s) => n + (s.item === 'rope' ? s.n : 0), 0));
  await f.down('[data-do=make]');
  await expect.poll(ropes).toBeGreaterThanOrEqual(3);
  await f.up();
  const made = await ropes();
  await page.waitForTimeout(700);
  expect(await ropes()).toBe(made);
  // The reason stands above what was scrolled to.
  await page.locator('[data-recipe=stoneAxe]').evaluate((b) => (b as HTMLElement).click());
  await page.locator('.recipe').evaluate((e) => (e.scrollTop = 1e4));
  await does(page, 'make').tap();
  await expect(page.locator('.why')).toBeInViewport({ ratio: 0.99 });
});

test('on the smallest phone a stack can be put into a box from the end of the bag, and is shown where it went', async ({ page }) => {
  await start(page, 568, 260, INSETS[1]!);
  await page.evaluate(() => void window.__game.sim.state.structures[0]!.box!.splice(12));
  await carry(page, PACKS[1]!.slice(0, 14));
  await openBox(page);
  const f = await finger(page);
  const y = () => page.locator('[data-side=bag] [data-item=poultice]').evaluate((e) => e.getBoundingClientRect().top);
  const at = await y();
  await f.drag('[data-side=bag] [data-item=hideCoat]', 200);
  await expect.poll(y).toBeLessThan(at - 40);
  expect(await page.evaluate(() => window.__game.sim.state.structures[0]!.box!.length)).toBe(12);
  const said = page.locator('[data-side=bag] .tiles');
  const before = (await said.boundingBox())!.y;
  await page.locator('[data-side=bag] [data-item=torch]').tap();
  await expect(page.locator('[data-side=box] p')).toHaveText('Put in torch');
  await expect(page.locator('[data-side=box] .fresh')).toBeInViewport({ ratio: 0.99 });
  // Nothing has moved away from under the finger.
  expect((await said.boundingBox())!.y).toBeCloseTo(before, 0);
});

test('on the smallest phone a button in the panel leaves the words where they were scrolled to, and something else begins at its top', async ({ page }) => {
  await start(page, 568, 260, INSETS[1]!);
  await carry(page, ['stew', 'spear', 'bow', 'wood']);
  await openBag(page);
  const about = page.locator('.about > .scroll');
  const top = () => about.evaluate((e) => e.scrollTop);
  for (const [item, button, then] of [['stew', 'quick', 'quick'], ['spear', 'equip', 'away']] as const) {
    await page.locator(`.tile[data-item=${item}]`).tap();
    expect(await top()).toBe(0);
    const at = await about.evaluate((e) => {
      e.scrollTop = 1e4;
      return e.scrollTop;
    });
    expect(at, item).toBeGreaterThan(5);
    for (const press of [button, then]) {
      await does(page, press).tap();
      expect(await top(), `${item}, ${press}`).toBeCloseTo(at, 0);
    }
  }
  await page.locator('.tile[data-item=bow]').tap();
  expect(await top()).toBe(0);
  // Closed and opened again, it begins at the top as well.
  await about.evaluate((e) => (e.scrollTop = 1e4));
  await does(page, 'close').tap();
  await openBag(page);
  expect(await top()).toBe(0);
});

test('on the smallest phone the map always names the region where the player stands, and leaves out no name that has room beside its region', async ({ page }, info) => {
  await start(page, 568, 260, INSETS[1]!);
  // On the line between two regions it is neither.
  const stands = await page.evaluate(() => {
    const { sim } = window.__game;
    return sim.area.places.flatMap(({ id, x, y }) => {
      Object.assign(sim.state.player, { x, y, prevX: x, prevY: y });
      Object.assign(sim.state, { kept: [], animals: [] });
      sim.state.known.region = null;
      window.__frames(3);
      const region = sim.state.known.region as Region | null;
      return region ? [{ id, x, y, region }] : [];
    });
  });
  expect(new Set(stands.map((s) => s.region)).size).toBe(Object.keys(REGIONS).length);
  await openBag(page);
  await tab(page, 'map').tap();
  await expect(page.locator('.map .pin')).not.toHaveCount(0);
  // Letters as wide as those of most phones, of a wide font and of the widest. So it does not matter which fonts this machine has.
  for (const [letter, turned, least] of [[9, 0, 5], [9, 1, 5], [9, 2, 5], [9, 3, 5], [10.3, 0, 5], [10.3, 1, 4], [12.2, 0, 4], [12.2, 1, 4]] as const) {
    const maps = await page.evaluate(([letter, turned, stands]) => {
      const { sim, engine } = window.__game;
      document.querySelector('#letters')?.remove();
      document.head.append(Object.assign(document.createElement('style'), { id: 'letters', textContent: `.map .name { font: 700 16px/18px monospace; letter-spacing: calc(${letter}px - 1ch) }` }));
      (engine as unknown as { swing: { jump(turn: number): void } }).swing.jump(turned);
      return stands.map(({ id, x, y, region }) => {
        Object.assign(sim.state.player, { x, y });
        sim.state.known.region = region;
        for (const t of ['bag', 'map']) document.querySelector<HTMLElement>(`[data-tab=${t}]`)!.click();
        return { id, region, title: document.querySelector('.panel h2')!.textContent, names: [...document.querySelectorAll('.map .name')].map((n) => n.textContent) };
      });
    }, [letter, turned, stands] as const);
    await page.screenshot({ path: info.outputPath(`${letter}-${turned}.png`) });
    for (const { id, region, title, names } of maps) {
      const how = `${id}, ${letter} px, turned ${turned}: ${names.join()}`;
      expect.soft(title, how).toBe(REGIONS[region].name);
      expect.soft(names, how).toContain(REGIONS[region].name);
      expect.soft(new Set(names).size, how).toBeGreaterThanOrEqual(least);
    }
  }
});

test('in the bag and at the box only what does something is heard, and what is refused sounds like it', async ({ page }) => {
  await start(page, 568, 260, INSETS[1]!);
  await carry(page, PACKS[0]!);
  await page.evaluate(() => {
    const { sound } = window.__game as unknown as { sound: { play(name: string, how?: { as?: string[] }): void } };
    const play = sound.play.bind(sound);
    window.__heard = [];
    sound.play = (name, how) => {
      window.__heard.push(how?.as?.[0] ?? name);
      play(name, how);
    };
  });
  const heard = () => page.evaluate(() => window.__heard.splice(0));
  const f = await finger(page);
  await openBag(page);
  expect(await heard()).toEqual(['ui/open']);
  await f.drag('.tile[data-item=rawMeat]', 100);
  await expect.poll(() => page.locator('.places .scroll').evaluate((e) => e.scrollTop)).toBeGreaterThan(30);
  expect(await heard()).toEqual([]);
  await page.locator('.tile[data-item=stew]').tap();
  await does(page, 'quick').tap();
  expect(await heard()).toEqual(['tap', 'tap']);
  await tab(page, 'craft').tap();
  await page.locator('[data-recipe=stoneAxe]').evaluate((b) => (b as HTMLElement).click());
  await heard();
  await does(page, 'make').tap();
  expect(await heard()).toEqual(['ui/no']);
  await does(page, 'close').tap();
  expect(await heard()).toEqual(['ui/close']);

  await openBox(page);
  await heard();
  // The box is full.
  await page.locator('[data-side=bag] [data-item=stone]').tap();
  expect(await heard()).toEqual(['ui/no']);
  await page.evaluate(() => void window.__game.sim.state.structures[0]!.box!.splice(12));
  await page.locator('[data-side=bag] [data-item=stone]').tap();
  await expect(page.locator('[data-side=box] p')).toHaveText(/^Put in \d+ stone$/);
  expect(await heard()).toEqual(['rustle']);
});

test('what is said about a full bag stands in full between the bars and the buttons on every small phone', async ({ page }, info) => {
  await start(page, 568, 260, INSETS[0]!);
  const cdp = await page.context().newCDPSession(page);
  for (const [width, height] of SIZES) {
    for (const inset of INSETS) {
      await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: { top: 0, ...inset } });
      await page.setViewportSize({ width, height });
      for (const [lefty, font] of HOW) {
        const spaced = font === 'spaced';
        const how = `${width}x${height}${inset.left ? '-notch' : ''}${lefty ? '-left' : ''}-${font}`;
        await dress(page, lefty, font);
        for (const some of [false, true]) {
          const { out, said } = await page.evaluate(([some, inset]) => {
            const g = window.__game;
            document.querySelector('.toasts')!.replaceChildren();
            if (!g.placing.on) g.placing.start(g.sim, 'clear');
            window.__frames(2);
            g.hud.onEvents([...(some ? ['wood', 'stone', 'fibre'].map((item) => ({ type: 'pickup', item, n: 30, x: 0, y: 0 })) : []), { type: 'spilled' }] as never);
            for (const el of document.querySelectorAll('.toast')) for (const a of el.getAnimations()) Object.assign(a, { currentTime: 600 }).pause();
            const out: string[] = [];
            const said = [...document.querySelectorAll<HTMLElement>('.toast')];
            const others = [...document.querySelectorAll<HTMLElement>('.bar, .clock, .need, .tag, .btn')].filter((e) => e.checkVisibility());
            if (!others.some((e) => e.matches('.tag'))) out.push('no words at the player');
            for (const e of said) {
              const r = e.getBoundingClientRect();
              if (r.left < inset.left || r.right > innerWidth - inset.right || r.top < 0 || r.bottom > innerHeight - inset.bottom) out.push(`"${e.textContent}" leaves the screen`);
              if (e.scrollWidth > e.clientWidth + 1 || r.height > 62) out.push(`"${e.textContent}" does not fit: ${r.width}x${r.height}`);
              for (const o of [...others, ...said]) {
                const b = o.getBoundingClientRect();
                if (o !== e && Math.min(r.right, b.right) - Math.max(r.left, b.left) > 1 && Math.min(r.bottom, b.bottom) - Math.max(r.top, b.top) > 1) out.push(`"${e.textContent}" is on ${o.className} ${o.textContent!.trim().slice(0, 30)}`);
              }
            }
            return { out, said: said.map((e) => e.textContent) };
          }, [some, inset] as const);
          // Beside a notch the widest font of all has no room for both on the narrowest phone. What stays is the one that nothing else says.
          const both = !(spaced && inset.left && width === 568);
          expect.soft(said, how).toEqual(some ? [...(both ? ['+30 Wood and 2 other things'] : []), 'The rest is on the ground'] : ['No room: it is all on the ground']);
          await page.screenshot({ path: info.outputPath(`${how}${some ? '-some' : ''}.png`) });
          expect.soft(out, how).toEqual([]);
        }
      }
    }
  }
});
