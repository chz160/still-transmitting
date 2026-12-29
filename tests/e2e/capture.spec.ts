import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { countGl, holdFrames, ON_ISLAND, type TestWindow } from '../helpers/page.ts';

interface Inner {
  controls: { enabled: boolean };
}
declare const window: Window & TestWindow & { __game: Inner };

test.use(ON_ISLAND);

const budgets = JSON.parse(readFileSync('docs/budgets.json', 'utf8')) as Record<'drawCalls' | 'triangles', number>;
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
  await frames(page, 2);
  await expect(action(page)).toHaveAttribute('aria-label', 'Go out');
  await press(page, 3);
  expect(await player(page)).toMatchObject({ area: 'island', pack: PACK });
  await expect(page.locator('.banner')).not.toContainText('Tidewell');
  await expect(page.locator('.banner')).toBeVisible();
  // The ground of the island is drawn again, and the picture is where the player is.
  const { left, stats } = await page.evaluate(() => ({ left: window.__game.engine.fittings.shown, stats: window.__game.engine.stats }));
  expect(left).toBe(0);
  expect(stats.triangles).toBeGreaterThan(5000);
});

test('a name that is still up does not come along: neither into the cell nor out of the cave', async ({ page }) => {
  await open(page);
  await button(page, 'Play').tap();
  await frames(page, 2);
  const name = () => page.evaluate(() => {
    const e = document.querySelector<HTMLElement>('.banner')!;
    return e.hidden ? '' : e.textContent;
  });
  // The game begins with the name of the region, and the player falls while it is up.
  for (let i = 0; i < 20 && !(await name()); i++) await frames(page, 1);
  expect(await name()).toBe('Wreck Coast');
  await page.evaluate(() => {
    const { state } = window.__game.sim;
    state.kept = [];
    state.player.hp = 0.001;
    state.player.needs.thirst = 0;
  });
  for (let i = 0; i < 60 && !(await taken(page).isVisible()); i++) await frames(page, 1);
  await expect(taken(page)).toBeVisible();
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
    await expect(page.getByText('Fall again, and it is over')).toBeVisible();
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

test('the second defeat has the page of the last one, also under the ground', async ({ page }) => {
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
  await expect(page.getByRole('heading', { name: 'You died of thirst' })).toBeVisible();
  await button(page, 'Try again').tap();
  await frames(page, 5);
  expect(await player(page)).toMatchObject({ area: 'island', captured: false, hp: 100 });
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

/** Pixels of the coat that have to be in the picture. Nearly everywhere there are about 100. */
const SEEN = 16;

// In two parts, because every view is drawn three times and a slow machine takes its time over that.
for (const part of [0, 1]) test(`from every place in the cave and from all four sides the player can be seen, inside the budgets (${part + 1} of 2)`, async ({ page }) => {
  test.setTimeout(240_000);
  await page.setViewportSize({ width: 458, height: 206 });
  await fall(page, true);
  await frames(page, 50);
  await button(page, 'Get up').tap();
  await frames(page, 40);
  const { views, calls, triangles } = await page.evaluate((part) => {
    const { sim, engine } = window.__game;
    const { area, state } = sim;
    const gl = engine.renderer.getContext();
    // Whatever is nearer to the camera than this place is cut away around it. In front of everything, it leaves all of it whole.
    const { mat } = engine as unknown as { mat: Parameters<typeof engine.renderer.properties.get>[0] };
    const cut = (engine.renderer.properties.get(mat) as { uniforms: { uCut: { value: { set(...at: number[]): unknown } } } }).uniforms.uCut.value;
    const { set } = cut;
    const p = state.player;
    // All rooms seen, and with the lantern, which shows the most that there can be in the picture.
    state.caves.tidewell!.rooms = 0xffff;
    p.pack.push({ item: 'lantern', n: 1 });
    const out = { views: [] as { at: string; open: number; shut: number }[], calls: 0, triangles: 0 };
    const w = 60;
    const pixels = new Uint8Array(w * w * 4);
    const coat = () => {
      engine.render(1, 10, null);
      gl.readPixels((gl.drawingBufferWidth - w) / 2, (gl.drawingBufferHeight - w) / 2, w, w, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
      let n = 0;
      for (let i = 0; i < pixels.length; i += 4) if (pixels[i]! > 60 && pixels[i]! > pixels[i + 1]! * 1.5 && pixels[i + 1]! > pixels[i + 2]! * 1.2) n++;
      return n;
    };
    for (let y = part; y < area.h; y += 2) for (let x = 0; x < area.w; x++) {
      const tile = y * area.w + x;
      if (area.ground[tile] === 13 || area.solid[tile] || area.nodeAt[tile]! >= 0) continue;
      // Every place beside a wall, and some in the open.
      const wall = [tile - 1, tile + 1, tile - area.w, tile + area.w].some((o) => area.ground[o] === 13);
      if (wall ? (x + y) % 2 : (x + y) % 6) continue;
      Object.assign(p, { x: x + 0.5, y: y + 0.5, prevX: x + 0.5, prevY: y + 0.5 });
      for (let turn = 0; turn < 4; turn++) {
        engine.rotate(1);
        for (let i = 0; i < 2; i++) engine.render(1, 10, null);
        const open = coat();
        out.calls = Math.max(out.calls, engine.stats.calls);
        out.triangles = Math.max(out.triangles, engine.stats.triangles);
        cut.set = () => set.call(cut, 0, 0, 1e6, 0);
        const shut = coat();
        cut.set = set;
        out.views.push({ at: `${x},${y} turn ${turn}`, open, shut });
      }
    }
    return out;
  }, part);
  const hidden = views.filter((v) => v.open < SEEN).map((v) => `${v.at}: ${v.open}`);
  const opened = views.filter((v) => v.shut < v.open * 0.8);
  console.log(`${views.length} views, ${calls} draw calls and ${triangles} triangles at most. Walls would cover more than a fifth of the player in ${opened.length} of them, and leave ${Math.min(...views.map((v) => v.shut))} pixels in the worst`);
  expect(views.length).toBeGreaterThan(150);
  expect(hidden).toEqual([]);
  // Few walls hide all of somebody, so the check above would hardly notice it if they were no longer cut away. This does: where they cover a part, it is opened.
  expect(opened.length).toBeGreaterThan(10);
  expect(calls).toBeLessThan(budgets.drawCalls);
  expect(triangles).toBeLessThan(budgets.triangles);
});
