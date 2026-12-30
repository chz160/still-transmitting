import { expect, test, type Page } from '@playwright/test';
import type { ItemId } from '../../src/data/items.ts';
import { holdFrames, holdMessages, type TestWindow } from '../helpers/page.ts';

declare const window: Window & TestWindow & { __game: { sound: { log: string[] } } };

/** A quiet game in which time passes only through `__frames`. */
async function start(page: Page): Promise<void> {
  await holdFrames(page);
  await page.goto('/');
  await page.evaluate(() => {
    const g = window.__game;
    g.engine.renderer.render = () => {};
    g.play();
    g.sim.state.kept.length = 0;
    window.__frames(3);
  });
}

const carry = (page: Page, needs: object, ...pack: [ItemId, number][]) =>
  page.evaluate(([needs, pack]) => {
    const p = window.__game.sim.state.player;
    Object.assign(p.needs, needs);
    p.pack.splice(0, 99, ...pack.map(([item, n]) => ({ item, n })));
    window.__frames(3);
  }, [needs, pack] as const);
const frames = (page: Page, n: number) => page.evaluate((n) => window.__frames(n), n);
const player = (page: Page) => page.evaluate(() => structuredClone(window.__game.sim.state.player));

test('the quick button shows what would help and how much of it there is, and a tap uses it', async ({ page }) => {
  await start(page);
  const quick = page.locator('[data-b=quick]');
  await carry(page, {}, ['berries', 3], ['wood', 5]);
  await expect(quick).toBeHidden();
  await carry(page, { hunger: 40 }, ['berries', 3], ['wood', 5]);
  await expect(quick).toHaveAttribute('aria-label', 'Use berries, 3 left');
  await expect(quick.locator('b')).toHaveText('3');
  await quick.tap();
  await frames(page, 5);
  expect((await player(page)).act?.kind).toBe('use');
  await expect(quick).toHaveClass(/off/);
  await frames(page, 30);
  await expect(quick).toHaveAttribute('aria-label', 'Use berries, 2 left');
  await expect(quick).not.toHaveClass(/off/);
  expect((await player(page)).needs.hunger).toBeGreaterThan(49);
  expect(await page.evaluate(() => window.__game.sound.log.filter((n) => n === 'eat').length)).toBe(1);
  // Something else once that helps more, and gone when nothing would.
  await carry(page, { hunger: 60, thirst: 30 }, ['berries', 2], ['cleanWater', 1]);
  await expect(quick).toHaveAttribute('data-item', 'cleanWater');
  await carry(page, { hunger: 80, thirst: 30 }, ['berries', 4], ['dirtyWater', 3]);
  await expect(quick).toHaveAttribute('data-item', 'dirtyWater');
  await carry(page, { hunger: 100, thirst: 100 }, ['berries', 2]);
  await expect(quick).toBeHidden();
});

for (const [width, height] of [[915, 412], [740, 360]] as const) {
  test(`at ${width}x${height} the quick button and its number are clear of everything, for either hand`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await start(page);
    await carry(page, { hunger: 40 }, ['berries', 10]);
    for (const lefty of [false, true]) {
      await page.evaluate((on) => document.querySelector('.hud')!.classList.toggle('lefty', on), lefty);
      const found = await page.evaluate(() => {
        const quick = document.querySelector('[data-b=quick]')!;
        const number = quick.querySelector('b')!;
        const mid = (e: Element) => {
          const r = e.getBoundingClientRect();
          return { x: r.x + r.width / 2, y: r.y + r.height / 2, r: r.width / 2, box: r };
        };
        const n = mid(number);
        const others = [...document.querySelectorAll('.pad .btn:not(.quick)')].map(mid);
        return {
          size: mid(quick).r * 2,
          font: parseFloat(getComputedStyle(number).fontSize),
          // Buttons are round, so their distance counts and not their boxes.
          button: Math.min(...others.map((o) => Math.hypot(o.x - mid(quick).x, o.y - mid(quick).y) - o.r - mid(quick).r)),
          number: Math.min(...others.map((o) => Math.hypot(Math.max(n.box.left, Math.min(n.box.right, o.x)) - o.x, Math.max(n.box.top, Math.min(n.box.bottom, o.y)) - o.y) - o.r)),
          inside: n.box.left >= 0 && n.box.right <= innerWidth && n.box.top >= 0,
          // Mirrored for the left hand, but not the number itself.
          mirrored: new DOMMatrix(getComputedStyle(number).transform).a * new DOMMatrix(getComputedStyle(document.querySelector('.pad')!).transform).a,
        };
      });
      expect(found.size).toBeGreaterThanOrEqual(48);
      expect(found.font).toBeGreaterThanOrEqual(16);
      expect(found.button).toBeGreaterThan(4);
      expect(found.number).toBeGreaterThan(4);
      expect(found.inside).toBe(true);
      expect(found.mirrored).toBe(1);
    }
  });
}

test('water is taken from the pond with the large button, and drunk with the small one', async ({ page }) => {
  await start(page);
  await carry(page, { thirst: 40 });
  await page.evaluate(() => {
    const { sim } = window.__game;
    const { fresh, w, ground } = sim.area;
    const i = fresh.findIndex((f, k) => f === 1 && ground[k + 1] !== 1);
    const [x, y] = [(i % w) + 1.5, Math.floor(i / w) + 0.5];
    for (const n of sim.area.nodes) sim.nodeChange('test', n.tile).back = 1e9;
    Object.assign(sim.state.player, { x, y, prevX: x, prevY: y, facing: Math.PI });
    window.__frames(2);
  });
  const main = page.locator('[data-b=action]');
  await expect(main).toHaveAttribute('aria-label', 'Take water');
  // Shown on the water, not under it.
  const marker = await page.evaluate(() => {
    const b = (window.__game.engine as unknown as { marker: { brackets: { visible: boolean; position: { y: number } } } }).marker.brackets;
    return { visible: b.visible, y: b.position.y };
  });
  expect(marker.visible).toBe(true);
  expect(marker.y).toBeGreaterThan(0.86);
  await holdMessages(page);
  await main.tap();
  await frames(page, 40);
  expect((await player(page)).pack).toEqual([{ item: 'dirtyWater', n: 1 }]);
  await expect(page.locator('.toast')).toHaveText('+1 Dirty water');
  expect(await page.evaluate(() => window.__game.sound.log)).toContain('splash');
  await page.locator('[data-b=quick]').tap();
  await frames(page, 40);
  const p = await player(page);
  expect(p.pack).toEqual([]);
  expect(p.needs.thirst).toBeGreaterThan(60);
  expect(p.hp).toBeLessThan(93);
  // Full: it says what would hold more, once for a thumb that stays on it, and with that it goes on.
  await carry(page, {}, ['dirtyWater', 2], ['cleanWater', 1]);
  await expect(main).toHaveAttribute('aria-label', 'Take water: no more without a waterskin');
  await page.locator('.toast').evaluateAll((all) => all.forEach((el) => el.remove()));
  await main.tap();
  await frames(page, 40);
  await expect(page.locator('.toast')).toHaveText('No more without a waterskin');
  expect((await player(page)).pack).toEqual([{ item: 'dirtyWater', n: 2 }, { item: 'cleanWater', n: 1 }]);
  await carry(page, {}, ['dirtyWater', 2], ['cleanWater', 1], ['waterskin', 1]);
  await expect(main).toHaveAttribute('aria-label', 'Take water');
  await carry(page, {}, ['dirtyWater', 6], ['cleanWater', 4], ['waterskin', 1]);
  await expect(main).toHaveAttribute('aria-label', 'Take water: your waterskin is full');
});

test('with a bow in the dark neither the button, the marker nor the health bar shows a Kept that cannot be seen', async ({ page }) => {
  await start(page);
  const look = (tick: number, away: number) =>
    page.evaluate(([tick, away]) => {
      const g = window.__game;
      const { sim } = g;
      const p = sim.state.player;
      sim.state.tick = tick;
      Object.assign(p, { ...sim.area.spawn, prevX: sim.area.spawn.x, prevY: sim.area.spawn.y, facing: 0, weapon: 'bow', act: null });
      p.pack.splice(0, 99, { item: 'bow', n: 1 }, { item: 'arrow', n: 3 });
      if (!sim.state.kept.length) {
        sim.state.kept.push({
          id: 900, area: 'test', x: 0, y: 0, prevX: 0, prevY: 0, facing: 0, vx: 0, vy: 0, type: 'watcher', hp: 40, mode: 'recover', t: 0, until: 1e6, next: 'circle', spin: 1, feint: false, bold: 0, chased: 0,
          route: [], plan: 0, stuck: 0, group: 0, dead: false, ward: 0, prey: 0, heard: null, quiet: 9, calls: 0, callIn: 0, grudge: 0,
        });
      }
      Object.assign(sim.state.kept[0]!, { x: p.x + away, y: p.y, prevX: p.x + away, prevY: p.y, mode: 'recover', t: 0 });
      // As if an arrow had just hit it.
      (g as unknown as { foe: object }).foe = { id: 900, left: 4 };
      window.__frames(2);
      const { brackets, line } = (g.engine as unknown as { marker: Record<'brackets' | 'line', { visible: boolean }> }).marker;
      return { verb: (document.querySelector('[data-b=action]') as HTMLElement).dataset.verb, marked: brackets.visible || line.visible, bar: !(document.querySelector('.foe') as HTMLElement).hidden };
    }, [tick, away] as const);
  const shown = { verb: 'attack', marked: true, bar: true };
  expect(await look(100 * 30, 8)).toEqual(shown);
  expect(await look(400 * 30, 8)).toEqual({ verb: 'none', marked: false, bar: false });
  expect(await look(400 * 30, 3.5)).toEqual(shown);
});
