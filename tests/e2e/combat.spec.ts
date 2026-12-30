import { expect as base, test, type Page } from '@playwright/test';
import { waitForGame } from '../helpers/page.ts';

// The title is on the screen before the game is there, and these tests are about the game.
test.beforeEach(({ page }) => waitForGame(page));

// CI draws about a frame a second in software, and at the start may draw nothing for over 20 s while it prepares the shaders. No limit here
// says anything about how fast the game is.
const expect = base.configure({ timeout: 60_000 });
test.describe.configure({ timeout: 240_000 });

/* eslint-disable @typescript-eslint/no-explicit-any -- the preview build's debug hook is untyped */

const drawnFrames = (page: Page): Promise<number> => page.evaluate(() => (window as any).__game.engine.renderer.info.render.frame);

/** Waits until more than `since` frames have been drawn. If none come, the message says whether the game stopped or the picture was lost. */
async function newFrame(page: Page, since: number, why: string): Promise<void> {
  const now = () =>
    page.evaluate((n) => {
      const { engine, mode } = (window as any).__game;
      return { mode, pictureLost: engine.lost, newFrame: engine.renderer.info.render.frame > n };
    }, since);
  await expect.poll(now, { message: `a new frame: ${why}` }).toEqual({ mode: 'playing', pictureLost: false, newFrame: true });
}

/** Starts a game with the Watcher beside the player and the clock stopped, so that one moment can be looked at. */
async function duel(page: Page): Promise<void> {
  await page.goto('/');
  await page.getByRole('button', { name: 'Play' }).tap();
  await page.evaluate(() => {
    const g = (window as any).__game;
    g.advance = g.clock.advance;
    g.clock.advance = () => 0;
    const p = g.sim.state.player;
    const k = g.sim.state.kept[0];
    Object.assign(p, { weapon: 'stoneAxe', pack: [{ item: 'stoneAxe', n: 1 }], facing: 0 });
    g.foe0 = k;
    g.pose = (mode: string, t: number, d: number) => Object.assign(k, { mode, t, until: 9, x: p.x + d, prevX: p.x + d, y: p.y, prevY: p.y, facing: Math.PI, feint: false });
    g.run = () => (g.clock.advance = g.advance.bind(g.clock));
  });
  // Several, because the browser queues a few frames before it waits for the first to finish.
  await newFrame(page, (await drawnFrames(page)) + 3, 'the game starts');
}

/** Poses the Watcher while the clock is stopped, and waits until that is on the screen. The old picture may look the same as the new one. */
async function pose(page: Page, mode: string, t: number, d: number): Promise<void> {
  const before = await page.evaluate(([m, at, far]) => {
    const g = (window as any).__game;
    g.pose(m, at, far);
    return g.engine.renderer.info.render.frame as number;
  }, [mode, t, d] as const);
  await newFrame(page, before, mode);
}

const scale = (page: Page, sel: string) => page.locator(sel).evaluate((el) => new DOMMatrix(getComputedStyle(el).transform).a);

test('a raised arm lights the dodge button, and an opening lights the attack button', async ({ page }) => {
  await duel(page);
  const dodge = page.getByRole('button', { name: 'Dodge' });
  const attack = page.locator('[data-b=action]');
  await pose(page, 'circle', 1, 2);
  await expect(attack).toHaveAttribute('aria-label', 'Attack');
  await expect(dodge).not.toHaveClass(/now/);
  await expect(attack).not.toHaveClass(/now/);
  await pose(page, 'strike', 0.3, 1.8);
  await expect(dodge).toHaveClass(/now/);
  await pose(page, 'recover', 0.3, 1.8);
  await expect(dodge).not.toHaveClass(/now/);
  await expect(attack).toHaveClass(/now/);
});

test('a blow that only a dodge avoids lights the dodge button in a way of its own, for either hand, and hides no other button', async ({ page }) => {
  await duel(page);
  const dodge = page.getByRole('button', { name: 'Dodge' });
  const attack = page.locator('[data-b=action]');
  await pose(page, 'strike', 0.3, 1.8);
  await expect(dodge).toHaveClass(/now/);
  await expect(dodge).not.toHaveClass(/must/);
  for (const lefty of [false, true]) {
    await page.evaluate((on) => {
      const g = (window as any).__game;
      g.hud.root.classList.toggle('lefty', on);
      g.foe0.type = 'breaker';
    }, lefty);
    await pose(page, 'sweep', 0.4, 1.8);
    await expect(dodge).toHaveClass(/now/);
    await expect(dodge).toHaveClass(/must/);
    const at = (await dodge.boundingBox())!;
    expect(at.x + at.width / 2 < 457, `on the left: ${lefty}`).toBe(lefty);
    expect(Math.min(at.width, at.height)).toBeGreaterThanOrEqual(48);
    // The ring around it takes no presses from its neighbours, not even where it is widest.
    const other = (await attack.boundingBox())!;
    const hit = await page.evaluate(([x, y]) => document.elementFromPoint(x!, y!)?.closest('button')?.getAttribute('data-b'), [lefty ? other.x + other.width - 4 : other.x + 4, other.y + other.height / 2]);
    expect(hit).toBe('action');
    const ring = await dodge.evaluate((el) => {
      const { content, pointerEvents, borderTopWidth } = getComputedStyle(el, '::after');
      return { content, pointerEvents, wide: parseFloat(borderTopWidth) };
    });
    expect(ring).toEqual({ content: '""', pointerEvents: 'none', wide: 4 });
    // Nobody is told to do what would not work.
    await page.evaluate(() => Object.assign((window as any).__game.sim.state.player, { dodgeCd: 0.5 }));
    await expect(dodge).not.toHaveClass(/must/);
    await page.evaluate(() => Object.assign((window as any).__game.sim.state.player, { dodgeCd: 0 }));
  }
});

test('the dodge button does not ask for a dodge that would be ignored', async ({ page }) => {
  await duel(page);
  const dodge = page.getByRole('button', { name: 'Dodge' });
  const set = (now: object) => page.evaluate((o) => Object.assign((window as any).__game.sim.state.player, o), now);
  await pose(page, 'strike', 0.2, 1.6);
  await expect(dodge).toHaveClass(/now/);
  await expect(dodge).not.toHaveClass(/off/);
  for (const why of [{ stamina: 0, dodgeCd: 0 }, { stamina: 100, dodgeCd: 0.6 }]) {
    await set(why);
    await expect(dodge).toHaveClass(/off/);
    await expect(dodge).not.toHaveClass(/now/);
    await set({ stamina: 100, dodgeCd: 0 });
    await expect(dodge).toHaveClass(/now/);
    await expect(dodge).not.toHaveClass(/off/);
  }
  // Lit means that a tap works.
  await page.evaluate(() => {
    const g = (window as any).__game;
    g.dodges = 0;
    const step = g.sim.step.bind(g.sim);
    g.sim.step = (input: unknown) => {
      step(input);
      g.dodges += g.sim.events.filter((e: any) => e.type === 'dodge').length;
    };
  });
  const at = (await dodge.boundingBox())!;
  await page.touchscreen.tap(at.x + at.width / 2, at.y + at.height / 2);
  await page.evaluate(() => (window as any).__game.run());
  await expect.poll(() => page.evaluate(() => (window as any).__game.dodges)).toBe(1);
  await expect.poll(() => page.evaluate(() => (window as any).__game.sim.state.player.hp)).toBe(100);
});

test('a raised arm glows, and lighting up does not change how the Watcher is cut away', async ({ page }) => {
  await duel(page);
  /** How the Watcher is drawn right now. The shader's key ends in how the cut-away applies to it:
   * `figure` keeps most of a Kept that covers the player. render.spec.ts measures that on the picture, raised arm included. */
  const drawn = () =>
    page.evaluate(() => {
      const g = (window as any).__game;
      const f = g.engine.kept.get(g.foe0.id)?.figure;
      if (!f) return null;
      const m = f.mesh.material;
      return { glows: Math.max(...m.emissive.toArray()) > 0.05, armUp: f.bones[4].rotation.x < -2, cut: m.customProgramCacheKey().split('-').pop() };
    });
  const modes: [string, number, boolean][] = [['circle', 1, false], ['strike', 0.35, true], ['charge', 0.3, false], ['strike', 0.5, true], ['recover', 0.6, false]];
  for (const [mode, t, raised] of modes) {
    await pose(page, mode, t, 1.6);
    expect(await drawn(), mode).toEqual({ glows: raised, armUp: raised, cut: 'figure' });
  }
});

test('hits show on both figures, on the health bar and above the Kept', async ({ page }) => {
  await duel(page);
  await page.evaluate(() => {
    const g = (window as any).__game;
    // Remembers the brightest each figure gets: a flash is over too soon to catch from here.
    g.peak = { player: 0, kept: 0 };
    const draw = g.engine.renderer.render.bind(g.engine.renderer);
    g.engine.renderer.render = (s: unknown, c: unknown) => {
      const lit = (v: any) => v?.figure.mesh.material.emissive.r ?? 0;
      g.peak.player = Math.max(g.peak.player, lit(g.engine.player));
      if (g.foe0.mode !== 'strike') g.peak.kept = Math.max(g.peak.kept, lit(g.engine.kept.get(g.foe0.id)));
      draw(s, c);
    };
  });
  await expect(page.locator('.foe')).toBeHidden();
  await page.evaluate(() => {
    const g = (window as any).__game;
    g.pose('recover', 0, 1.6);
    g.run();
  });
  const attack = (await page.locator('[data-b=action]').boundingBox())!;
  await page.touchscreen.tap(attack.x + attack.width / 2, attack.y + attack.height / 2);
  await expect(page.locator('.foe')).toBeVisible();
  await expect.poll(() => scale(page, '.foe i')).toBeCloseTo((45 - 24) / 45, 1);
  await expect.poll(() => page.evaluate(() => (window as any).__game.peak.kept)).toBeGreaterThan(0.1);
  expect(await page.evaluate(() => (window as any).__game.peak.player)).toBe(0);

  await page.evaluate(() => (window as any).__game.pose('strike', 0.3, 1.4));
  await expect.poll(() => scale(page, '.health i')).toBeCloseTo(0.91, 1);
  await expect.poll(() => page.evaluate(() => (window as any).__game.peak.player)).toBeGreaterThan(0.1);
  expect(await page.evaluate(() => (window as any).__game.sound.log)).toEqual(expect.arrayContaining(['hit', 'hurt']));
});

test('a slow frame at the last blow does not skip the fall', async ({ page }) => {
  await duel(page);
  const modes = await page.evaluate(() => {
    const g = (window as any).__game;
    // The second defeat. The first one has no such page (capture.spec.ts).
    Object.assign(g.sim.state.player, { hp: 5, captured: true });
    g.pose('strike', 0.3, 1.4);
    g.run();
    // Frames that each take longer than the whole fall.
    const slowFrame = () => (g.frame(g.last + 2000), g.mode);
    let blow = '';
    for (let i = 0; i < 20 && !g.sim.state.player.defeated; i++) blow = slowFrame();
    return { defeated: g.sim.state.player.defeated, blow, next: slowFrame() };
  });
  expect(modes).toEqual({ defeated: true, blow: 'playing', next: 'defeat' });
});

test('zero health shows the page about the end once, and leads on to somebody else in the same game', async ({ page }) => {
  await duel(page);
  await page.evaluate(() => {
    const g = (window as any).__game;
    g.first = { sim: g.sim, name: g.sim.state.player.name, x: g.sim.state.player.x };
    Object.assign(g.sim.state.player, { hp: 5, captured: true });
    g.pose('strike', 0.3, 1.4);
    // Pauses in the first frame after the last blow. Asked from out here, a slow machine may have shown the whole fall by then.
    const watch = () => (g.sim.state.player.defeated ? g.pause() : requestAnimationFrame(watch));
    requestAnimationFrame(watch);
    g.run();
  });
  await expect.poll(() => page.evaluate(() => (window as any).__game.sim.state.player.defeated)).toBe(true);
  // A pause during the fall must not skip the page or show it early.
  await expect(page.getByRole('heading', { name: 'Paused' })).toBeVisible();
  await page.waitForTimeout(1800);
  await expect(page.getByRole('heading', { name: 'Paused' })).toBeVisible();
  await page.getByRole('button', { name: 'Resume' }).tap();
  const end = page.getByRole('heading', { name: await page.evaluate(() => (window as any).__game.first.name) });
  await expect(end).toBeVisible();
  await expect(page.locator('.ended p').first()).toHaveText('Lived less than a day on the island. Killed in an attack.');
  await expect(page.locator('.hud')).toBeHidden();

  // No line of it is left with a single word.
  const lines = await page.locator('.veil p').first().evaluate((p) => {
    const range = document.createRange();
    range.selectNodeContents(p);
    return [...range.getClientRects()].map((r) => r.width);
  });
  expect(Math.min(...lines)).toBeGreaterThan(Math.max(...lines) / 2);

  const next = page.getByRole('button', { name: 'Next survivor' });
  expect((await next.boundingBox())!.height).toBeGreaterThanOrEqual(48);
  await next.tap();
  await expect(end).toBeHidden();
  await expect(page.locator('.hud')).toBeVisible();
  const now = await page.evaluate(() => {
    const g = (window as any).__game;
    return { same: g.sim === g.first.sim, other: g.sim.state.player.name !== g.first.name && g.sim.state.player.x !== g.first.x, hp: g.sim.state.player.hp, mode: g.mode, controls: g.controls.enabled };
  });
  expect(now).toEqual({ same: true, other: true, hp: 100, mode: 'playing', controls: true });
  await expect.poll(() => scale(page, '.health i')).toBeCloseTo(1, 1);
});
