import { expect, test, type Page } from '@playwright/test';
import type { Loudness } from '../../src/ui/loudness.ts';
import { countGl, holdFrames, ON_ISLAND, type TestWindow } from '../helpers/page.ts';

interface Inner {
  controls: { enabled: boolean };
  loudness: Loudness;
}
declare const window: Window & TestWindow & { __game: Inner };

test.use(ON_ISLAND);

const frames = (page: Page, n: number, ms?: number) => page.evaluate(([n, ms]) => window.__frames(n!, ms), [n, ms]);
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const action = (page: Page) => page.locator('[data-b="action"]');
const dark = (page: Page) => page.locator('.night').evaluate((e) => Number(getComputedStyle(e).opacity));
const taken = (page: Page) => page.getByRole('heading', { name: 'Taken alive' });
const player = (page: Page) =>
  page.evaluate(() => {
    const { area, hp, pack, weapon, defeated, captured, act } = window.__game.sim.state.player;
    return { area, hp, pack, weapon, defeated, captured, act };
  });
/** Puts the player somewhere on the map that they are on. */
const put = (page: Page, x: number, y: number) =>
  page.evaluate(([x, y]) => void Object.assign(window.__game.sim.state.player, { x, y, prevX: x, prevY: y }), [x, y] as const);
const PACK = [{ item: 'spear', n: 1 }, { item: 'wood', n: 12 }, { item: 'berries', n: 4 }];

async function open(page: Page, draw = false): Promise<void> {
  await countGl(page, draw);
  await holdFrames(page);
  await page.goto('/');
}

/** Starts a game and lets the player fall at the next tick. */
async function fall(page: Page, draw = false): Promise<void> {
  await open(page, draw);
  await button(page, 'Play').tap();
  await frames(page, 2);
  await page.evaluate((pack) => {
    const { state } = window.__game.sim;
    state.kept = [];
    Object.assign(state.player, { hp: 0.001, pack, weapon: 'spear' });
    state.player.needs.thirst = 0;
  }, PACK as never);
  await frames(page, 2);
}

/** Presses the middle of the context button for some frames, as a thumb does. */
async function press(page: Page, n: number): Promise<void> {
  const at = (await action(page).boundingBox())!;
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: at.x + at.width / 2, y: at.y + at.height / 2 }] });
  await frames(page, n);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await frames(page, 3);
}

test('the first defeat: it goes dark, a page says what happened, and the player gets out with the pack', async ({ page }) => {
  await fall(page);
  expect(await player(page)).toMatchObject({ area: 'island', defeated: true, captured: false });
  await frames(page, 15);
  const half = await dark(page);
  expect(half).toBeGreaterThan(0.2);
  expect(half).toBeLessThan(0.8);
  await frames(page, 30);
  await expect(taken(page)).toBeVisible();
  await expect(page.getByText('You collapsed from thirst')).toBeVisible();
  expect(await dark(page)).toBe(1);
  // Nothing goes on behind the page.
  const tick = await page.evaluate(() => window.__game.sim.state.tick);
  await frames(page, 30);
  expect(await page.evaluate(() => window.__game.sim.state.tick)).toBe(tick);
  const up = button(page, 'Get up');
  expect((await up.boundingBox())!.height).toBeGreaterThanOrEqual(48);
  await up.tap();
  await frames(page, 60);
  await expect(taken(page)).toBeHidden();
  expect(await dark(page)).toBe(0);
  expect(await player(page)).toMatchObject({ area: 'tidewell', pack: [], weapon: null, defeated: false, captured: true });
  await expect(page.locator('.banner')).toContainText('The Tidewell');

  // The door is at the thumb.
  await page.evaluate(() => {
    const { sim } = window.__game;
    const door = sim.area.nodes.find((n) => n.kind === 'cellDoor')!;
    Object.assign(sim.state.player, { x: door.x - 0.9, y: door.y, prevX: door.x - 0.9, prevY: door.y });
  });
  await frames(page, 2);
  await expect(action(page)).toHaveAttribute('aria-label', 'Break the door');
  await press(page, 150);
  expect(await page.evaluate(() => {
    const { sim } = window.__game;
    return sim.nodeOn(sim.area, sim.area.nodes.find((n) => n.kind === 'cellDoor')!.tile);
  })).toBeNull();

  const heap = await page.evaluate(() => window.__game.sim.area.cave!.heap!);
  await put(page, heap.x - 0.8, heap.y);
  await frames(page, 2);
  await expect(action(page)).toHaveAttribute('aria-label', 'Take your pack');
  await press(page, 3);
  await expect(page.getByText('You have your pack again')).toBeVisible();
  expect(await player(page)).toMatchObject({ pack: PACK, weapon: 'spear' });

  const out = await page.evaluate(() => window.__game.sim.area.spawn);
  await put(page, out.x, out.y - 0.5);
  // One of the blind is near until the last moment, so how loud the player is shows, and nothing of that comes along.
  await page.evaluate(([x, y]) => {
    const { kept, player } = window.__game.sim.state;
    player.grace = 1e9;
    Object.assign(kept.find((k) => k.type === 'hollow')!, { x, y, prevX: x, prevY: y, mode: 'listen', until: 1e9, heard: null });
  }, [out.x, out.y - 6] as const);
  await frames(page, 2);
  const loud = () => page.evaluate(() => {
    const { loudness: { on, share }, hud: { stick } } = window.__game;
    return { on, shown: share > 0, hush: stick.classList.contains('hush') };
  });
  expect(await loud()).toEqual({ on: true, shown: true, hush: true });
  await expect(action(page)).toHaveAttribute('aria-label', 'Go out');
  await press(page, 3);
  expect(await player(page)).toMatchObject({ area: 'island', pack: PACK });
  expect(await loud()).toEqual({ on: false, shown: false, hush: false });
  await expect(page.locator('.banner')).not.toContainText('Tidewell');
  await expect(page.locator('.banner')).toBeVisible();
  // The ground of the island is drawn again, and the picture is where the player is.
  const { left, stats } = await page.evaluate(() => ({ left: window.__game.engine.fittings.shown, stats: window.__game.engine.stats }));
  expect(left).toBe(0);
  expect(stats.triangles).toBeGreaterThan(5000);
});

test('a name or a message that is still up does not come along: neither into the cell nor out of the cave', async ({ page }) => {
  await open(page);
  await button(page, 'Play').tap();
  await frames(page, 2);
  const name = () => page.evaluate(() => {
    const e = document.querySelector<HTMLElement>('.banner')!;
    return e.hidden ? '' : e.textContent;
  });
  // The game begins with who the player is, and then has the name of the region. The player falls while that is up.
  for (let i = 0; i < 20 && !(await name()); i++) await frames(page, 1);
  expect(await name()).toContain('You are');
  for (let i = 0; i < 40 && (await name()) !== 'Wreck Coast'; i++) await frames(page, 5);
  expect(await name()).toBe('Wreck Coast');
  // Nor does what was said last. It would be there for ten minutes, so this does not hang on how quick the machine is.
  await page.evaluate(() => window.__game.hud.toast('Said on the coast', false, 600_000));
  await page.evaluate(() => {
    const { state } = window.__game.sim;
    state.kept = [];
    state.player.hp = 0.001;
    state.player.needs.thirst = 0;
  });
  for (let i = 0; i < 60 && !(await taken(page).isVisible()); i++) await frames(page, 1);
  await expect(taken(page)).toBeVisible();
  await expect(page.locator('.toast', { hasText: 'Said on the coast' })).toHaveCount(0);
  await button(page, 'Get up').tap();
  await frames(page, 1);
  expect(await name()).toBe('The Tidewell');
  // Out again while that is up.
  await page.evaluate(() => {
    const { sim } = window.__game;
    const { spawn } = sim.area;
    Object.assign(sim.state.player, { x: spawn.x, y: spawn.y - 0.5, prevX: spawn.x, prevY: spawn.y - 0.5 });
  });
  await frames(page, 2);
  expect(await name()).toBe('The Tidewell');
  await press(page, 3);
  expect(await player(page)).toMatchObject({ area: 'island' });
  expect(await name()).toBe('Wreck Coast');
});

test('closing the browser at any moment on the way: it goes on from there', async ({ page }) => {
  const goOn = async () => {
    await page.reload();
    await expect(page.getByRole('heading', { name: 'Paused' })).toBeVisible();
    await button(page, 'Continue').tap();
  };
  await fall(page);
  // During the fall. That it happened cannot be undone, but it is not the end either.
  await goOn();
  await frames(page, 50);
  await expect(taken(page)).toBeVisible();
  // On the page, which is the only thing that explains quiet steps and that the next defeat is the last. It comes back, as often as it takes, and nothing has gone on.
  const { tick } = await page.evaluate(() => ({ tick: window.__game.sim.state.tick }));
  for (let i = 0; i < 2; i++) {
    await page.reload();
    await expect(page.getByText('You are in a cave')).toBeVisible();
    await button(page, 'Continue').tap();
    await frames(page, 30);
    await expect(taken(page)).toBeVisible();
    await expect(page.getByText('You collapsed from thirst')).toBeVisible();
    await expect(page.getByText('Fall again, and you will not wake')).toBeVisible();
    expect(await dark(page)).toBe(1);
    expect(await page.evaluate(() => window.__game.sim.state.tick)).toBe(tick);
  }
  await button(page, 'Get up').tap();
  await frames(page, 5);
  await expect(taken(page)).toBeHidden();
  // Once they are up it has been read.
  await page.evaluate(() => window.__game.pause());
  await goOn();
  await frames(page, 5);
  await expect(taken(page)).toBeHidden();
  expect(await player(page)).toMatchObject({ area: 'tidewell', pack: [] });
  expect((await player(page)).hp).toBeCloseTo(40, 0);
  expect(await page.evaluate(() => window.__game.controls.enabled)).toBe(true);
  // With the pack on the back, still under the ground.
  await page.evaluate(() => {
    const { sim } = window.__game;
    const { heap } = sim.area.cave!;
    Object.assign(sim.state.player, { x: heap!.x - 0.8, y: heap!.y, prevX: heap!.x - 0.8, prevY: heap!.y });
  });
  await frames(page, 3);
  await press(page, 3);
  await page.evaluate(() => window.__game.pause());
  await goOn();
  await frames(page, 5);
  expect(await player(page)).toMatchObject({ area: 'tidewell', pack: PACK, captured: true });
});

test('the second defeat has the page about the end, also under the ground, and somebody else comes ashore', async ({ page }) => {
  await fall(page);
  await frames(page, 50);
  await button(page, 'Get up').tap();
  await frames(page, 5);
  await page.evaluate(() => {
    const { player: p } = window.__game.sim.state;
    p.hp = 0.001;
    p.needs.thirst = 0;
  });
  await frames(page, 60);
  await expect(page.locator('.ended')).toContainText('Died of thirst. The bag still lies in the Tidewell, for whoever comes next.');
  await button(page, 'Next survivor').tap();
  await frames(page, 5);
  expect(await player(page)).toMatchObject({ area: 'island', captured: false, hp: 100, pack: ['torch', 'ration', 'bandage'].map((item) => expect.objectContaining({ item })) });
});

test('neither the bag nor a pause gets in the way of the fall', async ({ page }) => {
  await fall(page);
  await page.locator('[data-b="bag"]').tap({ force: true });
  await expect(page.locator('.menu')).toBeHidden();
  await page.evaluate(() => window.__game.pause());
  await frames(page, 60);
  await expect(page.getByRole('heading', { name: 'Paused' })).toBeVisible();
  await button(page, 'Resume').tap();
  await frames(page, 60);
  await expect(taken(page)).toBeVisible();
});

test('the map page shows nothing of the island in there', async ({ page }) => {
  await fall(page);
  await frames(page, 50);
  await button(page, 'Get up').tap();
  await frames(page, 5);
  await page.locator('[data-b="bag"]').tap();
  const map = page.locator('[data-tab="map"]');
  await map.tap();
  await frames(page, 5);
  await expect(page.locator('.menu')).toBeVisible();
  await expect(page.locator('.menu')).toContainText('There is no map of this place');
});
