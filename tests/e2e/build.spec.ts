import { expect, test, type Page } from '@playwright/test';
import type { StructureKind } from '../../src/data/structures.ts';
import type { ItemId } from '../../src/data/items.ts';
import type { Command, Structure } from '../../src/sim/types.ts';
import { compare, holdFrames, type TestWindow } from '../helpers/page.ts';

declare const window: Window & TestWindow & {
  __game: { sound: { log: string[] }; controls: { send(c: Command): void } };
  /** Draws nothing, for tests that do not look. */
  blind(on: boolean): void;
};

const AT = { x: 21, y: 33 };

/** Level ground with nothing on it, in which time passes only through `__frames`. The player looks at tile 21, 33. */
async function start(page: Page): Promise<void> {
  await holdFrames(page);
  await page.goto('/');
  await page.evaluate(({ x, y }) => {
    const g = window.__game;
    const real = g.engine.renderer.render.bind(g.engine.renderer);
    window.blind = (on) => void (g.engine.renderer.render = on ? () => {} : real);
    window.blind(true);
    g.play();
    const { sim } = g;
    sim.state.kept.length = 0;
    for (const n of sim.area.nodes) if (Math.hypot(n.x - x, n.y - y) < 12) sim.nodeChange('test', n.tile).back = 1e9;
    Object.assign(sim.state.player, { x: x - 0.5, y: y + 0.5, prevX: x - 0.5, prevY: y + 0.5, facing: 0 });
    window.__frames(60);
  }, AT);
}
const frames = (page: Page, n: number) => page.evaluate((n) => window.__frames(n), n);
const send = (page: Page, c: Command) => page.evaluate((c) => {
  window.__game.controls.send(c);
  window.__frames(4);
}, c);
const carry = (page: Page, ...pack: [ItemId, number][]) => page.evaluate((pack) => void window.__game.sim.state.player.pack.splice(0, 99, ...pack.map(([item, n]) => ({ item, n }))), pack);
const first = (page: Page) => page.evaluate(() => structuredClone(window.__game.sim.state.structures[0]!)) as Promise<Structure>;
const place = (page: Page, kind: StructureKind) => send(page, { type: 'place', kind, ...AT, rot: 0 });

/** Holds the big button for some frames. */
async function hold(page: Page, n: number): Promise<void> {
  const box = (await page.locator('[data-b=action]').boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await frames(page, n);
  await page.mouse.up();
  await frames(page, 3);
}

test('a campfire is marked out, built by holding the button, and burns', async ({ page }) => {
  await start(page);
  const button = page.locator('[data-b=action]');
  await place(page, 'campfire');
  // Without materials the button says what is missing.
  await expect(button).toHaveAttribute('aria-label', /build.*wood/i);
  await hold(page, 4);
  await expect(page.locator('.toasts')).toContainText('You need wood');
  await carry(page, ['wood', 4], ['stone', 3]);
  await frames(page, 4);
  await expect(button).toHaveAttribute('aria-label', 'Build');
  const looks = new Set<number>();
  const box = (await button.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  let s = await first(page);
  for (let i = 0; i < 40 && !s.done; i++) {
    looks.add(await page.evaluate((id) => window.__game.engine.structures.modelOf(id)!.geometry.index!.count, s.id));
    await frames(page, 4);
    s = await first(page);
  }
  await page.mouse.up();
  await frames(page, 4);
  expect([s.done, s.solid]).toEqual([true, true]);
  // Marked out, begun and half done all look different.
  expect(looks.size).toBe(3);
  expect(await page.evaluate(() => window.__game.engine.structures.fires.length)).toBe(1);
  expect(await page.evaluate(() => window.__game.sound.log.filter((n) => n === 'chop').length)).toBe(7);
  // Built things are really in the picture.
  await page.evaluate(() => (window.blind(false), window.__frames(1)));
  const withFire = await page.screenshot();
  await send(page, { type: 'dismantle', id: s.id });
  await frames(page, 1);
  const without = await page.screenshot();
  expect((await compare(page, withFire, without)).changed).toBeGreaterThan(0.002);
  expect(await page.evaluate((id) => window.__game.engine.structures.modelOf(id), s.id)).toBeNull();
});

test('a damaged wall looks damaged until it is repaired', async ({ page }) => {
  await start(page);
  await carry(page, ['wood', 8]);
  await place(page, 'wall');
  await hold(page, 60);
  const s = await first(page);
  expect(s.done).toBe(true);
  const look = () => page.evaluate((id) => window.__game.engine.structures.modelOf(id)!.geometry.index!.count, s.id);
  const looks = [await look()];
  for (const hp of [120, 80, 20]) {
    await page.evaluate((hp) => {
      window.__game.sim.state.structures[0]!.hp = hp;
      window.__frames(3);
    }, hp);
    looks.push(await look());
  }
  expect(new Set(looks).size).toBe(4);
  await expect(page.locator('[data-b=action]')).toHaveAttribute('aria-label', 'Repair');
  await hold(page, 60);
  expect((await first(page)).hp).toBe(160);
  expect(await look()).toBe(looks[0]);
});

test('a gate swings open for the player and shut behind them', async ({ page }) => {
  await start(page);
  await carry(page, ['wood', 5], ['rope', 1]);
  await place(page, 'gate');
  await hold(page, 90);
  const s = await first(page);
  expect(s.solid).toBe(true);
  const look = () => page.evaluate((id) => window.__game.engine.structures.modelOf(id)!.geometry.index!.count, s.id);
  const stand = (x: number) => page.evaluate((x) => {
    Object.assign(window.__game.sim.state.player, { x, prevX: x });
    window.__frames(3);
  }, x);
  await stand(AT.x - 1.5);
  const shut = await look();
  await stand(AT.x + 0.5);
  const open = await look();
  expect(open).not.toBe(shut);
  await stand(AT.x + 2.5);
  expect(await look()).toBe(shut);
});
