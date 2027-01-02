import { expect, test, type Page, type Route } from '@playwright/test';
import type { Play } from '../../src/platform/playsBody.ts';
import { NO_SCENES, SITE, stored } from '../helpers/address.ts';
import { AT, playsServer, type PlaysServer } from '../helpers/playsServer.ts';
import { countGl, holdFrames, ON_ISLAND, type TestWindow } from '../helpers/page.ts';

/** Play statistics in a browser (#202): who sends any, what the switch does, and that the game does not care how it goes. The rest is in tests/unit/plays.test.ts. */

declare const window: Window & TestWindow & { __game: { autosave(last?: boolean): void } };

const KEY = 'still-transmitting/plays';
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const stats = (page: Page) => page.getByRole('switch', { name: 'Send anonymous play statistics' });
const frames = (page: Page, n: number, ms = 33) => page.evaluate(([n, ms]) => window.__frames(n!, ms), [n, ms]);
const kept = (page: Page) => page.evaluate((k) => localStorage.getItem(k), KEY);
const asks = { storageState: stored({ ...NO_SCENES, stats: 'on' }) };

interface Net {
  server: PlaysServer;
  sent: Play[];
  way: ((route: Route) => Promise<unknown>) | null;
}
/** The server's own code answers. */
async function open(page: Page, path = '/'): Promise<{ net: Net; errors: string[] }> {
  const net: Net = { server: playsServer(), sent: [], way: null };
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.route('**/api/plays', async (route) => {
    const q = route.request();
    net.sent.push(q.postDataJSON() as Play);
    if (net.way) return void (await net.way(route)?.catch(() => {}));
    const { origin, ...headers } = await q.allHeaders();
    expect(origin).toBe(new URL(SITE).origin);
    const r = await net.server.send(q.postData(), { ...headers, origin: AT });
    await route.fulfill({ status: r.status, body: await r.text() }).catch(() => {});
  });
  await countGl(page, false);
  await holdFrames(page);
  await page.goto(path);
  return { net, errors };
}
const play = async (page: Page) => {
  await button(page, 'Play').tap();
  await page.evaluate(() => Object.assign(window.__game.sim.state, { kept: [], visits: null }));
  await frames(page, 90);
};
/** Something that is worth a message, and then the page goes out of sight. */
const goAway = (page: Page, region: string) => page.evaluate((r) => {
  window.__game.sim.state.player.deeds.regions.push(r as 'fen');
  window.__game.autosave(true);
}, region);

test.describe('asked to', () => {
  test.use(asks);

  test('it tells how a game goes, from its first moment, and goes on with the same one after a reload', async ({ page }) => {
    const { net, errors } = await open(page);
    expect(net.sent).toEqual([]);
    await play(page);
    await expect.poll(() => net.server.games().length).toBe(1);
    expect(net.sent[0]).toMatchObject({ v: 2, difficulty: 'easy', began: true, day: 1, area: 'island', nth: 1, quality: 'auto' });
    expect(net.sent[0]!.build).toMatch(/^[0-9a-f]{7}\+?$/);
    expect(net.sent[0]!.moments[0]).toEqual(['begun', '', 1, 1, 0]);
    // The seed of the game stays on the phone.
    const seed = await page.evaluate(() => window.__game.sim.state.seed);
    expect(JSON.stringify(net.sent)).not.toContain(`${seed}`);
    await goAway(page, 'fen');
    await expect.poll(() => net.server.games()[0]!.moments.some((m) => m[1] === 'fen')).toBe(true);

    const [{ id, play: before }] = net.server.games() as [Play];
    expect(before).toBeGreaterThanOrEqual(2);
    await page.reload();
    await button(page, 'Continue').tap();
    await frames(page, 90);
    await goAway(page, 'orchard');
    await expect.poll(() => net.server.games()[0]!.moments.some((m) => m[1] === 'orchard')).toBe(true);
    expect(net.server.games()).toHaveLength(1);
    expect(net.server.games()[0]).toMatchObject({ id, began: true });
    expect(net.server.games()[0]!.play).toBeGreaterThan(before);
    expect(errors).toEqual([]);
  });

  test('the switch is on at first; off stops it at once, empties the phone and stays off', async ({ page }) => {
    const { net, errors } = await open(page);
    await play(page);
    await expect.poll(() => net.server.games().length).toBe(1);
    expect(await kept(page)).not.toBeNull();
    await button(page, 'Pause').tap();
    await button(page, 'Settings').tap();
    await button(page, 'More').tap();
    await expect(stats(page)).toHaveAttribute('aria-checked', 'true');
    await stats(page).tap();
    await expect(stats(page)).toHaveAttribute('aria-checked', 'false');
    expect(await kept(page)).toBeNull();
    const n = net.sent.length;
    await page.reload();
    await button(page, 'Continue').tap();
    await frames(page, 90);
    await goAway(page, 'fen');
    // Longer than a phone waits before it sends what is left.
    await page.waitForTimeout(6000);
    await page.evaluate(() => window.dispatchEvent(new Event('online')));
    await page.waitForTimeout(300);
    expect(net.sent).toHaveLength(n);
    expect(await kept(page)).toBeNull();
    expect(errors).toEqual([]);
  });

  for (const [name, way] of [
    ['is blocked', (r: Route) => r.abort('blockedbyclient')], ['says no', (r: Route) => r.fulfill({ status: 500, body: 'no' })], ['never answers', () => new Promise(() => {})],
  ] as const) {
    test(`the game goes on the same when the address ${name}, and what was not sent waits`, async ({ page }) => {
      const { net, errors } = await open(page);
      net.way = way;
      await play(page);
      await expect.poll(() => net.sent.length).toBe(1);
      const tick = await page.evaluate(() => window.__game.sim.state.tick);
      await frames(page, 60);
      expect(await page.evaluate(() => window.__game.sim.state.tick)).toBeGreaterThan(tick + 50);
      await goAway(page, 'fen');
      expect(await kept(page)).toContain('fen');
      expect((await kept(page))!.length).toBeLessThan(2000);
      net.way = null;
      await page.reload();
      await expect.poll(() => net.server.games().length, { timeout: 15_000 }).toBe(1);
      expect(net.server.games()[0]!.moments.map((m) => m[1])).toContain('fen');
      expect(errors).toEqual([]);
    });
  }

  test('a browser that keeps nothing plays the same', async ({ page }) => {
    await page.addInitScript(() => Object.defineProperty(window, 'localStorage', { get: () => { throw new DOMException('no', 'SecurityError'); } }));
    const { net, errors } = await open(page);
    await button(page, 'Play').tap();
    await frames(page, 60);
    expect(errors).toEqual([]);
    // Nor can it know that a test asks.
    expect(net.sent).toEqual([]);
  });

  test('never from a measured scene', async ({ page }) => {
    const { net } = await open(page, '/?scene=raid');
    await page.waitForTimeout(6000);
    expect([net.sent, await kept(page)]).toEqual([[], null]);
  });
});

for (const [name, use] of [['the island', ON_ISLAND], ['the small map', { storageState: stored({ ...NO_SCENES, map: 'test' }) }]] as const) {
  test.describe(name, () => {
    test.use(use);
    test('from this machine nothing is sent, and nothing written down', async ({ page }) => {
      const { net } = await open(page);
      await play(page);
      await goAway(page, 'fen');
      await page.waitForTimeout(6000);
      expect([net.sent, await kept(page)]).toEqual([[], null]);
    });
  });
}
