/* eslint-disable @typescript-eslint/no-explicit-any -- the debug hook on window is untyped on purpose. */
import { expect as strict, test, type CDPSession, type Page } from '@playwright/test';
import { holdFrames, pictureBack, waitForGame } from '../helpers/page.ts';

// The title is on the screen before the game is there, and these tests are about the game.
test.beforeEach(({ page }) => waitForGame(page));

// Shared CI machines draw in software and can take seconds over a frame.
const expect = strict.configure({ timeout: 20_000 });


/** Real multi-touch, sent through the browser's own input pipeline. */
class Fingers {
  private at = new Map<number, { x: number; y: number; id: number }>();
  private constructor(private cdp: CDPSession) {}
  static async on(page: Page) {
    return new Fingers(await page.context().newCDPSession(page));
  }
  private send(type: string, touchPoints: unknown[]) {
    return this.cdp.send('Input.dispatchTouchEvent', { type: type as 'touchStart', touchPoints: touchPoints as [] });
  }
  async down(id: number, x: number, y: number) {
    this.at.set(id, { x, y, id });
    await this.send('touchStart', [...this.at.values()]);
  }
  async move(id: number, x: number, y: number) {
    this.at.set(id, { x, y, id });
    await this.send('touchMove', [...this.at.values()]);
  }
  async up(id: number) {
    const p = this.at.get(id)!;
    this.at.delete(id);
    await this.send('touchEnd', this.at.size ? [p] : []);
  }
  /** The system takes the touches away, as an edge swipe or a phone call does. */
  async cancel() {
    this.at.clear();
    await this.send('touchCancel', []);
  }
  async tap(id: number, x: number, y: number) {
    await this.down(id, x, y);
    await this.up(id);
  }
}

type FullscreenKind = 'works' | 'missing' | 'rejects' | 'throws' | 'lock hangs' | 'hangs';

/**
 * Replaces the browser's full screen and orientation calls with recorded ones. Chrome on Android answers a lock only once the screen has turned,
 * so a phone that stays upright never answers: 'lock hangs'. The emulation that these tests run in answers at once.
 */
async function fakeScreen(page: Page, kind: FullscreenKind) {
  await page.addInitScript((k) => {
    const calls: string[] = ((window as any).__calls = []);
    const answer = (name: string) => {
      calls.push(name);
      if (k === 'throws') throw new TypeError('no');
      if (k === 'hangs' || (k === 'lock hangs' && name !== 'fullscreen')) return new Promise(() => {});
      return k === 'rejects' ? Promise.reject(new TypeError('no')) : Promise.resolve();
    };
    const el = Element.prototype as any;
    const so = ScreenOrientation.prototype as any;
    delete el.webkitRequestFullscreen;
    if (k === 'missing') {
      delete el.requestFullscreen;
      delete so.lock;
    } else {
      el.requestFullscreen = () => answer('fullscreen');
      so.lock = (to: string) => answer(`lock ${to}`);
    }
  }, kind);
}

const errorsOf = (page: Page) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  return errors;
};

/**
 * Stops filling pixels. Everything else in a frame still runs: ticks, camera, figure positions and HUD. These tests measure those,
 * and software drawing would otherwise take most of the time and make touches arrive seconds apart. smoke.spec.ts draws for real.
 */
const skipDrawing = (page: Page) => page.evaluate(() => ((window as any).__game.engine.renderer.render = () => {}));

/** Starts a quiet game and records every input the simulation receives. */
async function play(page: Page, kind: FullscreenKind = 'works') {
  await fakeScreen(page, kind);
  await page.goto('/');
  await skipDrawing(page);
  await page.evaluate(() => {
    const game = (window as any).__game;
    game.sim.state.kept = [];
    const log: any[] = ((window as any).__log = []);
    const step = game.sim.step.bind(game.sim);
    game.sim.step = (input: any) => {
      step(input);
      const p = game.sim.state.player;
      log.push({ move: Math.hypot(input.move.x, input.move.y), action: input.action, dodge: input.dodge, quick: input.quick, acting: p.act !== null, speed: Math.hypot(p.vx, p.vy), hit: game.sim.events.some((e: any) => e.type === 'nodeHit') });
    };
  });
  await page.getByRole('button', { name: 'Play' }).tap();
  await expect(page.locator('.hud')).toBeVisible();
}

/** Inputs of the next few ticks. */
async function nextInputs(page: Page, n = 6): Promise<any[]> {
  await page.evaluate(() => ((window as any).__log.length = 0));
  await expect.poll(() => page.evaluate(() => (window as any).__log.length)).toBeGreaterThanOrEqual(n);
  return page.evaluate(() => (window as any).__log.slice());
}

const box = async (page: Page, sel: string) => {
  const b = (await page.locator(sel).boundingBox())!;
  return { ...b, cx: b.x + b.width / 2, cy: b.y + b.height / 2 };
};
const button = (name: string) => `[data-b="${name}"]`;

/** Puts the player back at the landing point, on ground levelled so that nothing but the thumb decides where they go. */
const toClearing = (page: Page) =>
  page.evaluate(() => {
    const { sim } = (window as any).__game;
    const a = sim.area;
    const { x, y } = a.spawn;
    const mid = Math.floor(y) * a.w + Math.floor(x);
    for (let j = -2; j <= 2; j++) {
      for (let i = -2; i <= 2; i++) {
        a.height[mid + j * a.w + i] = a.height[mid];
        a.ground[mid + j * a.w + i] = a.ground[mid];
      }
    }
    Object.assign(sim.state.player, { x, y, prevX: x, prevY: y, vx: 0, vy: 0 });
    return { x, y };
  });

test.describe('Play', () => {
  test('goes full screen, then asks for landscape', async ({ page }) => {
    const errors = errorsOf(page);
    await play(page, 'works');
    expect(await page.evaluate(() => (window as any).__calls)).toEqual(['fullscreen', 'lock landscape']);
    expect(errors).toEqual([]);
  });

  test('really enters full screen in this browser, and leaving it pauses', async ({ page }) => {
    await page.goto('/');
    await page.getByRole('button', { name: 'Play' }).tap();
    await expect.poll(() => page.evaluate(() => document.fullscreenElement !== null)).toBe(true);
    await page.evaluate(() => document.exitFullscreen());
    await expect(page.getByRole('heading', { name: 'Paused' })).toBeVisible();
  });

  for (const kind of ['missing', 'rejects', 'throws'] as const) {
    test(`starts the game when full screen ${kind}`, async ({ page }) => {
      const errors = errorsOf(page);
      await play(page, kind);
      if (kind !== 'missing') expect(await page.evaluate(() => (window as any).__calls)).toEqual(['fullscreen', 'lock landscape']);
      await toClearing(page);
      const f = await Fingers.on(page);
      await f.down(1, 160, 280);
      await f.move(1, 200, 280);
      expect((await nextInputs(page)).at(-1).speed).toBeGreaterThan(1);
      await f.up(1);
      expect(errors).toEqual([]);
    });
  }
});

test.describe('portrait', () => {
  test('pauses, asks for a turn, and comes back paused with nothing stuck', async ({ page }) => {
    await play(page);
    const f = await Fingers.on(page);
    const a = await box(page, button('action'));
    await f.down(1, 160, 280);
    await f.move(1, 200, 280);
    await f.down(2, a.cx, a.cy);
    expect((await nextInputs(page)).at(-1)).toMatchObject({ action: true });

    await page.setViewportSize({ width: 412, height: 915 });
    await expect(page.getByRole('heading', { name: 'Turn your phone' })).toBeVisible();
    const tick = () => page.evaluate(() => (window as any).__game.sim.state.tick);
    const stopped = await tick();
    await page.waitForTimeout(400);
    expect(await tick()).toBe(stopped);
    // The pause key must not resume the game behind this screen.
    await page.keyboard.press('KeyP');
    await page.waitForTimeout(400);
    expect(await tick()).toBe(stopped);

    await page.setViewportSize({ width: 915, height: 412 });
    await expect(page.getByRole('heading', { name: 'Turn your phone' })).toBeHidden();
    await expect(page.getByRole('heading', { name: 'Paused' })).toBeVisible();
    await page.waitForTimeout(400);
    expect(await tick()).toBe(stopped);

    // Both thumbs are still on the glass, but the game must wait for a fresh touch. A third finger resumes.
    const r = await box(page, '[data-act="resume"]');
    await f.tap(3, r.cx, r.cy);
    for (const i of await nextInputs(page)) expect(i).toMatchObject({ move: 0, action: false });
    await expect(page.locator('.btn.down')).toHaveCount(0);
    await f.up(2);
    await f.up(1);
    await f.down(1, 160, 280);
    await f.move(1, 200, 280);
    expect((await nextInputs(page)).at(-1).move).toBeGreaterThan(0.5);
  });

  test('offers to turn the screen when the browser can', async ({ page }) => {
    await fakeScreen(page, 'works');
    await page.setViewportSize({ width: 412, height: 915 });
    await page.goto('/');
    await page.getByRole('button', { name: 'Turn the screen for me' }).tap();
    expect(await page.evaluate(() => (window as any).__calls)).toEqual(['fullscreen', 'lock landscape']);
  });

  test('explains the rotation lock when the browser cannot', async ({ page }) => {
    await fakeScreen(page, 'missing');
    await page.setViewportSize({ width: 412, height: 915 });
    await page.goto('/');
    await expect(page.getByText('rotation lock')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Turn the screen for me' })).toHaveCount(0);
  });

  // Refused at once, agreed to without anything happening, and never answered.
  for (const kind of ['rejects', 'works', 'lock hangs', 'hangs'] as const) {
    test(`explains the rotation lock when the browser offers to turn the screen and then does not: ${kind}`, async ({ page }) => {
      await fakeScreen(page, kind);
      await page.setViewportSize({ width: 412, height: 915 });
      await page.goto('/');
      const turn = page.getByRole('button', { name: 'Turn the screen for me' });
      const hint = page.getByText('rotation lock');
      await expect(turn).toBeVisible();
      await expect(hint).toBeHidden();
      await turn.tap();
      await expect(hint).toBeVisible();
      await expect(turn).toBeVisible();
      expect(await audit(page, ['.turn h2', '.turn p', '.turn button'], { left: 0, right: 0, top: 0, bottom: 0 })).toEqual([]);

      // The phone turned after all, so the next time starts with the button alone.
      await page.setViewportSize({ width: 915, height: 412 });
      await expect(turn).toBeHidden();
      await page.setViewportSize({ width: 412, height: 915 });
      await expect(turn).toBeVisible();
      await expect(hint).toBeHidden();
    });
  }

  test('says nothing about the rotation lock when the screen turns', async ({ page }) => {
    await page.clock.install();
    await fakeScreen(page, 'lock hangs');
    await page.setViewportSize({ width: 412, height: 915 });
    await page.goto('/');
    await page.getByRole('button', { name: 'Turn the screen for me' }).tap();
    await page.setViewportSize({ width: 915, height: 412 });
    await expect(page.getByRole('heading', { name: 'Turn your phone' })).toBeHidden();
    // Jumps there without playing every frame in between.
    await page.clock.fastForward(5000);
    await page.setViewportSize({ width: 412, height: 915 });
    await expect(page.getByRole('heading', { name: 'Turn your phone' })).toBeVisible();
    await expect(page.getByText('rotation lock')).toBeHidden();
  });
});

/** Presses the joystick and the action button and waits until the game feels both. */
async function holdBoth(page: Page): Promise<Fingers> {
  const f = await Fingers.on(page);
  const a = await box(page, button('action'));
  await f.down(1, 160, 280);
  await f.move(1, 200, 280);
  await f.down(2, a.cx, a.cy);
  expect((await nextInputs(page)).at(-1)).toMatchObject({ action: true, move: expect.closeTo(0.8, 1) });
  return f;
}

/** Distance in CSS px from the joystick's knob to the middle of its ring. */
const knobOff = async (page: Page) => {
  const ring = await box(page, '.stick');
  const knob = await box(page, '.stick i');
  return Math.hypot(knob.cx - ring.cx, knob.cy - ring.cy);
};

test.describe('interruptions', () => {
  test('hiding the page pauses the game and lets go of everything', async ({ page }) => {
    await play(page);
    const f = await holdBoth(page);
    const setHidden = (hidden: boolean) =>
      page.evaluate((h) => {
        Object.defineProperty(document, 'hidden', { configurable: true, get: () => h });
        document.dispatchEvent(new Event('visibilitychange'));
        return (window as any).__game.sim.state.tick;
      }, hidden);
    const stopped = await setHidden(true);
    await expect(page.getByRole('heading', { name: 'Paused' })).toBeVisible();
    await expect(page.locator('.stick.on, .btn.down')).toHaveCount(0);
    // Coming back does not start the world either.
    await setHidden(false);
    await page.waitForTimeout(400);
    expect(await page.evaluate(() => (window as any).__game.sim.state.tick)).toBe(stopped);
    await expect(page.getByRole('heading', { name: 'Paused' })).toBeVisible();
    const r = await box(page, '[data-act="resume"]');
    await f.tap(3, r.cx, r.cy);
    for (const i of await nextInputs(page)) expect(i).toMatchObject({ move: 0, action: false });
  });

  test('losing focus lets go of everything', async ({ page }) => {
    await play(page);
    await holdBoth(page);
    await page.evaluate(() => window.dispatchEvent(new Event('blur')));
    for (const i of await nextInputs(page)) expect(i).toMatchObject({ move: 0, action: false });
    await expect(page.locator('.stick.on, .btn.down')).toHaveCount(0);

    await page.keyboard.down('KeyD');
    await page.keyboard.down('Space');
    expect((await nextInputs(page)).at(-1)).toMatchObject({ move: expect.closeTo(0.9, 1), action: true });
    await page.evaluate(() => window.dispatchEvent(new Event('blur')));
    for (const i of await nextInputs(page)) expect(i).toMatchObject({ move: 0, action: false });
  });

  test('the joystick returns to the middle after a pause, a lost picture and Try again', async ({ page }) => {
    // All of the graphics programs are built twice in this one, which leaves a slow machine no time for real frames.
    await holdFrames(page);
    await play(page);
    const f = await Fingers.on(page);
    const push = async () => {
      await f.down(1, 160, 280);
      await f.move(1, 200, 260);
      await expect.poll(() => knobOff(page)).toBeGreaterThan(40);
    };
    const middle = async (after: string) => {
      await expect(page.locator('.hud')).toBeVisible();
      expect(await knobOff(page), after).toBeLessThan(1);
      await f.up(1);
    };
    const resume = page.getByRole('button', { name: 'Resume' });

    await push();
    await page.evaluate(() => (window as any).__game.pause());
    await resume.click();
    await middle('a pause');

    await push();
    await page.evaluate(() => {
      const { engine } = (window as any).__game;
      (window as any).__loss = engine.renderer.getContext().getExtension('WEBGL_lose_context');
      (window as any).__loss.loseContext();
    });
    await expect(page.getByRole('heading', { name: 'The picture is gone' })).toBeVisible();
    await page.evaluate(() => (window as any).__loss.restoreContext());
    await pictureBack(page);
    await expect(page.getByRole('heading', { name: 'The picture is gone' })).toBeHidden();
    await resume.click();
    await middle('a lost picture');

    await push();
    await page.evaluate(() => (window as any).__game.react([{ type: 'defeat' }]));
    // The fall is shown first.
    await page.evaluate(() => (window as any).__frames(60));
    await page.getByRole('button', { name: 'Try again' }).click();
    await middle('Try again');
  });
});

test('short messages are readable for just as long with reduced motion', async ({ page }) => {
  await play(page);
  const seen = async (reducedMotion: 'reduce' | 'no-preference') => {
    await page.emulateMedia({ reducedMotion });
    return page.evaluate(() => {
      const { hud } = (window as any).__game;
      hud.toast('Your bag is full');
      const el = document.querySelector('.toast:last-child')!;
      const [a] = el.getAnimations();
      if (!a) return null;
      a.pause();
      return Array.from({ length: 19 }, (_, i) => {
        a.currentTime = i * 100;
        const s = getComputedStyle(el);
        return { opacity: Number(s.opacity), still: s.transform === 'none' || new DOMMatrix(s.transform).f === 0 };
      });
    });
  };
  const usual = (await seen('no-preference'))!;
  const calm = (await seen('reduce'))!;
  expect(usual.filter((s) => s.opacity === 1).length).toBeGreaterThan(11);
  expect(calm.map((s) => s.opacity)).toEqual(usual.map((s) => s.opacity));
  expect(usual.every((s) => s.still)).toBe(false);
  expect(calm.every((s) => s.still)).toBe(true);
});

test.describe('touch', () => {
  test('two fingers on one button: it is held until both are gone', async ({ page }) => {
    await play(page);
    const f = await Fingers.on(page);
    const a = await box(page, button('action'));
    for (const [first, second] of [[1, 2], [2, 1]] as const) {
      await f.down(1, a.cx - 20, a.cy);
      await f.down(2, a.cx + 20, a.cy);
      expect((await nextInputs(page)).at(-1)).toMatchObject({ action: true });
      await f.up(first);
      for (const i of await nextInputs(page)) expect(i).toMatchObject({ action: true });
      await expect(page.locator(button('action'))).toHaveClass(/\bdown\b/);
      await f.up(second);
      for (const i of (await nextInputs(page)).slice(1)) expect(i).toMatchObject({ action: false });
      await expect(page.locator('.btn.down')).toHaveCount(0);
    }
  });

  test('the joystick appears under the thumb wherever it lands', async ({ page }) => {
    await play(page);
    const f = await Fingers.on(page);
    const ring = page.locator('.stick');
    for (const [x, y] of [[90, 330], [300, 150], [200, 240]] as const) {
      await f.down(1, x, y);
      await expect(ring).toHaveClass(/\bon\b/);
      const b = await box(page, '.stick');
      expect(Math.hypot(b.cx - x, b.cy - y)).toBeLessThan(1);
      await f.move(1, x + 30, y - 20);
      const knob = await box(page, '.stick i');
      expect(Math.hypot(knob.cx - x - 30, knob.cy - y + 20)).toBeLessThan(1);
      await f.up(1);
      await expect(ring).toHaveCSS('opacity', '0');
      expect((await nextInputs(page)).at(-1).move).toBe(0);
    }
    // The other half of the screen is not a joystick.
    await f.down(1, 560, 200);
    await expect(ring).not.toHaveClass(/\bon\b/);
    await f.up(1);
  });

  test('a thumb that overshoots can turn back at once', async ({ page }) => {
    await play(page);
    const f = await Fingers.on(page);
    await f.down(1, 100, 250);
    await f.move(1, 260, 250);
    await f.move(1, 170, 250);
    // Only 90 px back from an overshoot of 160: a fixed stick would still be pushing right.
    const right = await page.evaluate(() => {
      const c = (window as any).__game.controls;
      return c.take(0).move.x;
    });
    expect(right).toBeLessThan(-0.4);
    await f.up(1);
  });

  test('moves and acts at once with two thumbs', async ({ page }) => {
    await play(page);
    // Stand beside a tree.
    const tree = await page.evaluate(() => {
      const { sim } = (window as any).__game;
      const a = sim.area;
      const free = (x: number, y: number) => a.nodeAt[y * a.w + x] < 0 && a.height[y * a.w + x];
      for (const n of a.nodes) {
        const x = n.tile % a.w;
        const y = Math.floor(n.tile / a.w);
        const h = a.height[n.tile];
        if (n.kind !== 'pine' || ![-2, -1, 0, 1, 2].every((i) => free(x + i, y + 1) === h && free(x + i, y + 2) === h)) continue;
        const at = { x: n.x, y: n.y + 1.1 };
        Object.assign(sim.state.player, { ...at, prevX: at.x, prevY: at.y, vx: 0, vy: 0, facing: -Math.PI / 2 });
        return at;
      }
      throw new Error('no tree');
    });
    await expect(page.locator(button('action'))).toHaveAttribute('data-verb', 'chop');
    const f = await Fingers.on(page);
    const a = await box(page, button('action'));
    await f.down(1, 160, 280);
    await f.move(1, 185, 280);
    await f.down(2, a.cx, a.cy);
    await expect
      .poll(() => page.evaluate(() => (window as any).__log.filter((l: any) => l.move > 0.3 && l.action && l.acting && l.speed > 0.1).length))
      .toBeGreaterThan(5);
    await expect.poll(() => page.evaluate(() => (window as any).__log.some((l: any) => l.hit && l.move > 0.3))).toBe(true);
    const p = await page.evaluate(() => (window as any).__game.sim.state.player);
    expect(Math.hypot(p.x - tree.x, p.y - tree.y)).toBeGreaterThan(0.1);

    // Each thumb lets go on its own.
    await f.up(2);
    for (const i of (await nextInputs(page)).slice(1)) expect(i).toMatchObject({ action: false, move: expect.closeTo(0.5, 1) });
    await f.up(1);
    expect((await nextInputs(page)).at(-1)).toMatchObject({ action: false, move: 0 });
  });

  test('sliding off a button and lifting lets go of it', async ({ page }) => {
    await play(page);
    const f = await Fingers.on(page);
    const a = await box(page, button('action'));
    const d = await box(page, button('dodge'));
    await f.down(1, a.cx, a.cy);
    await expect(page.locator(button('action'))).toHaveClass(/\bdown\b/);
    // Across the dodge button and out into the open: still held, and dodge is not pressed on the way.
    await f.move(1, d.cx, d.cy);
    await f.move(1, 480, 180);
    for (const i of await nextInputs(page)) expect(i).toMatchObject({ action: true, dodge: false });
    await f.up(1);
    for (const i of (await nextInputs(page)).slice(1)) expect(i).toMatchObject({ action: false, move: 0 });
    await expect(page.locator('.btn.down')).toHaveCount(0);

    // The same for the joystick, ending on top of the action button.
    await f.down(1, 200, 280);
    await f.move(1, 420, 300);
    await f.move(1, a.cx, a.cy);
    expect((await nextInputs(page)).at(-1)).toMatchObject({ move: expect.closeTo(1, 2), action: false });
    await f.up(1);
    for (const i of (await nextInputs(page)).slice(1)) expect(i).toMatchObject({ action: false, move: 0 });
  });

  test('a cancelled touch lets go of everything', async ({ page }) => {
    await play(page);
    const f = await Fingers.on(page);
    const a = await box(page, button('action'));
    await f.down(1, 160, 280);
    await f.move(1, 200, 280);
    await f.down(2, a.cx, a.cy);
    expect((await nextInputs(page)).at(-1)).toMatchObject({ action: true, move: expect.closeTo(0.8, 1) });
    await f.cancel();
    for (const i of (await nextInputs(page)).slice(1)) expect(i).toMatchObject({ action: false, move: 0 });
    await expect(page.locator('.stick.on, .btn.down')).toHaveCount(0);

    // A cancelled press on a corner button does nothing at all.
    const p = await box(page, button('pause'));
    await f.down(1, p.cx, p.cy);
    await f.cancel();
    await expect(page.getByRole('heading', { name: 'Paused' })).toBeHidden();
    await expect(page.locator('.btn.down')).toHaveCount(0);
  });

  test('dodge, quick item, camera, bag and pause answer a second finger while walking', async ({ page }) => {
    await play(page);
    // The quick slot only shows when it holds something.
    await page.locator(button('quick')).evaluate((b) => b.toggleAttribute('hidden', false));
    const f = await Fingers.on(page);
    await f.down(1, 160, 280);
    await f.move(1, 160, 250);
    const press = async (name: string) => {
      const b = await box(page, button(name));
      await page.evaluate(() => ((window as any).__log.length = 0));
      await f.tap(2, b.cx, b.cy);
    };
    for (const name of ['dodge', 'quick']) {
      await press(name);
      await expect.poll(() => page.evaluate((n) => (window as any).__log.filter((l: any) => l[n]).length, name)).toBe(1);
    }
    const yaw = () => page.evaluate(() => (window as any).__game.engine.cameraYaw);
    const before = await yaw();
    await press('rotate');
    expect(Math.abs((await yaw()) - before)).toBeCloseTo(Math.PI / 2);
    expect((await nextInputs(page)).at(-1).move).toBeGreaterThan(0.5);
    // The bag pauses the game, so walking on takes a fresh touch, as after the pause page.
    await press('bag');
    await expect(page.getByRole('dialog', { name: 'Bag and crafting' })).toBeVisible();
    const c = await box(page, '[data-do="close"]');
    await f.tap(2, c.cx, c.cy);
    for (const i of await nextInputs(page)) expect(i).toMatchObject({ move: 0 });
    await f.up(1);
    await f.down(1, 160, 280);
    await f.move(1, 160, 250);
    expect((await nextInputs(page)).at(-1).move).toBeGreaterThan(0.5);
    await press('pause');
    await expect(page.getByRole('heading', { name: 'Paused' })).toBeVisible();
    // Resume must also work with the first thumb still resting on the glass.
    const r = await box(page, '[data-act="resume"]');
    await f.tap(2, r.cx, r.cy);
    await expect(page.getByRole('heading', { name: 'Paused' })).toBeHidden();
  });
});

test('the player goes where the thumb points at all four camera angles', async ({ page }) => {
  test.slow();
  await play(page);
  const f = await Fingers.on(page);
  const yaws = new Set<number>();
  for (let turn = 0; turn < 4; turn++) {
    const home = await toClearing(page);
    // One long frame lets the camera finish easing to its new angle, however slow this machine draws.
    await page.evaluate(() => (window as any).__game.engine.render(1, 5, null));
    yaws.add(
      await page.evaluate(() => {
        const e = (window as any).__game.engine.camera.matrixWorld.elements;
        return Math.round((Math.atan2(e[8], e[10]) * 180) / Math.PI);
      }),
    );
    for (let i = 0; i < 8; i++) {
      const angle = (i * Math.PI) / 4;
      const thumb = { x: Math.cos(angle), y: Math.sin(angle) };
      await page.evaluate((at) => {
        const { sim, engine } = (window as any).__game;
        Object.assign(sim.state.player, { ...at, prevX: at.x, prevY: at.y, vx: 0, vy: 0, dodge: null, act: null });
        // Freeze the ruler: this copy of the real camera does not follow the player.
        (window as any).__ruler = engine.camera.clone();
      }, home);
      await f.down(1, 200, 220);
      await f.move(1, 200 + thumb.x * 40, 220 + thumb.y * 40);
      // Where the drawn figure is, in CSS px from where it started.
      const moved = () =>
        page.evaluate((at) => {
          const { engine } = (window as any).__game;
          const px = (v: any) => {
            const s = v.clone().project((window as any).__ruler);
            return { x: (s.x * innerWidth) / 2, y: (-s.y * innerHeight) / 2 };
          };
          const now = engine.player.group.position;
          const from = now.clone().set(at.x, now.y, at.y);
          const a = px(from);
          const b = px(now);
          return { x: b.x - a.x, y: b.y - a.y };
        }, home);
      await expect.poll(async () => Math.hypot((await moved()).x, (await moved()).y)).toBeGreaterThan(20);
      const m = await moved();
      await f.up(1);
      const off = Math.abs((Math.atan2(m.y * thumb.x - m.x * thumb.y, m.x * thumb.x + m.y * thumb.y) * 180) / Math.PI);
      expect(off, `camera turn ${turn}, thumb at ${i * 45} degrees: moved ${JSON.stringify(m)}`).toBeLessThan(4);
    }
    const b = await box(page, button('rotate'));
    await f.tap(1, b.cx, b.cy);
  }
  expect(yaws.size).toBe(4);
});

/** Everything on screen that must keep clear of the edges and of each other. */
const audit = (page: Page, parts: string[], insets: { left: number; right: number; top: number; bottom: number }) =>
  page.evaluate(
    ([parts, inset]) => {
      const problems: string[] = [];
      const shown = (e: Element) => (e as HTMLElement).checkVisibility() && !e.closest('.readout');
      const name = (e: Element) => e.getAttribute('aria-label') ?? e.textContent?.trim() ?? e.className;
      const all = parts.flatMap((s) => [...document.querySelectorAll(s)]).filter(shown);
      if (parts.some((s) => ![...document.querySelectorAll(s)].some(shown))) problems.push(`missing one of ${parts}`);
      const rects = all.map((e) => ({ e, r: e.getBoundingClientRect() }));
      for (const { e, r } of rects) {
        if (r.left < inset.left || r.top < inset.top || r.right > innerWidth - inset.right || r.bottom > innerHeight - inset.bottom)
          problems.push(`${name(e)} leaves the safe area: ${[r.left, r.top, r.right, r.bottom].map(Math.round)}`);
        if (e.matches('button')) {
          if (r.width < 48 || r.height < 48) problems.push(`${name(e)} is ${r.width}x${r.height}`);
          const [x, y] = [r.left + r.width / 2, r.top + r.height / 2];
          // A 48 px circle around the middle must belong to the button.
          for (const [dx, dy] of [[0, 0], [23, 0], [-23, 0], [0, 23], [0, -23]] as const) {
            if (!e.contains(document.elementFromPoint(x + dx, y + dy))) problems.push(`${name(e)} is covered at ${dx},${dy}`);
          }
        }
      }
      rects.forEach((a, i) => {
        for (const b of rects.slice(i + 1)) {
          if (a.r.left < b.r.right && b.r.left < a.r.right && a.r.top < b.r.bottom && b.r.top < a.r.bottom) problems.push(`${name(a.e)} overlaps ${name(b.e)}`);
        }
      });
      const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      while (walk.nextNode()) {
        const e = walk.currentNode.parentElement!;
        if (!walk.currentNode.textContent!.trim() || !shown(e) || e.closest('script, style')) continue;
        if (parseFloat(getComputedStyle(e).fontSize) < 16) problems.push(`"${e.textContent}" is under 16 px`);
        if (e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).display !== 'inline') problems.push(`"${e.textContent}" is clipped`);
      }
      return problems;
    },
    [parts, insets] as const,
  );

test.describe('layout', () => {
  for (const [width, height] of [[915, 412], [740, 360], [844, 390]] as const) {
    for (const inset of [{ left: 0, right: 0, top: 0, bottom: 0 }, { left: 47, right: 47, top: 0, bottom: 21 }]) {
      test(`fits ${width}x${height} with ${inset.left ? 'a notch and home bar' : 'no insets'}`, async ({ page }) => {
        const cdp = await page.context().newCDPSession(page);
        await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: inset });
        await page.setViewportSize({ width, height });
        await fakeScreen(page, 'works');
        await page.goto('/');
        await skipDrawing(page);
        expect(await audit(page, ['.title h1', '.title p', '.title button'], inset)).toEqual([]);

        await page.getByRole('button', { name: 'Play' }).tap();
        await page.locator(button('quick')).evaluate((b) => b.toggleAttribute('hidden', false));
        // The day number at its widest.
        await page.evaluate(() => ((window as any).__game.sim.state.tick = 480 * 30 * 187));
        await expect(page.locator('.clock b')).toHaveText('Day 188');
        const hud = ['.vitals', '.corner .btn', '.pad .btn', '.toast'];
        // Some phones have a wider font than this machine, and so has the machine that runs CI. The widest is wider than any of them.
        const fonts = { 'own font': '', 'wide font': 'font-family: "DejaVu Sans"', 'widest font': 'letter-spacing: 0.12em; font-family: "DejaVu Sans"' };
        for (const [font, lefty] of Object.keys(fonts).flatMap((f) => [[f, false], [f, true]] as [keyof typeof fonts, boolean][])) {
          await page.evaluate((css) => (document.body.style.cssText = css), fonts[font]);
          await page.evaluate((on) => {
            const { hud } = (window as any).__game;
            hud.root.classList.toggle('lefty', on);
            for (const t of ['+12 Driftwood', 'Your bag is full', 'Your hide coat keeps you warm']) hud.toast(t);
            // Hold the messages at the moment they have finished sliding in.
            for (const a of document.getAnimations()) {
              a.pause();
              a.currentTime = 500;
            }
          }, lefty);
          const how = `${lefty ? 'left' : 'right'}-handed, ${font}`;
          expect(await audit(page, [...hud, '.stick.hint'], inset), how).toEqual([]);
          // The needs take the most room when all of them are empty. The clock is stopped meanwhile, or the day would warm the player.
          await page.evaluate(() => {
            const { sim, hud, clock } = (window as any).__game;
            clock.advance = () => 0;
            sim.state.player.needs = { thirst: 0, warmth: 0, hunger: 0 };
            hud.update(sim, null, 0);
          });
          await expect(page.locator('.need[data-level="2"]')).toHaveCount(3);
          // Beside them, what the game itself says as they get low and then empty.
          for (const level of [1, 2]) {
            const shown = await page.evaluate((level) => {
              const { hud } = (window as any).__game;
              document.querySelector('.toasts')!.replaceChildren();
              hud.onEvents(['thirst', 'warmth', 'hunger'].map((need) => ({ type: 'need', need, level })));
              for (const a of document.getAnimations()) {
                a.pause();
                a.currentTime = 500;
              }
              return document.querySelectorAll('.toast').length;
            }, level);
            // None of them pushes another off the screen before it can be read.
            if (font !== 'widest font') expect(shown, `${how}, messages of level ${level}`).toBe(3);
            expect(await audit(page, ['.bar', '.clock', '.need', ...hud.slice(1), '.stick.hint'], inset), `${how}, all needs empty, messages of level ${level}`).toEqual([]);
          }
          await page.evaluate(() => {
            const { sim, hud, clock } = (window as any).__game;
            delete clock.advance;
            sim.state.player.needs = { thirst: 100, warmth: 80, hunger: 100 };
            hud.update(sim, null, 0);
          });
        }
        await page.evaluate(() => document.body.removeAttribute('style'));

        await page.evaluate(() => (window as any).__game.pause());
        expect(await audit(page, ['.page h2', '.page button'], inset)).toEqual([]);

        await page.evaluate(async () => {
          const { sim } = (window as any).__game;
          (window as any).__game.resume();
          sim.state.player.hp = 0.01;
          sim.state.player.grace = 0;
          (window as any).__game.react([{ type: 'defeat' }]);
        });
        await expect(page.getByRole('heading', { name: 'They got you' })).toBeVisible();
        expect(await audit(page, ['.page h2', '.page p', '.page button'], inset)).toEqual([]);

        const tall = { left: 0, right: 0, top: inset.left, bottom: inset.bottom };
        await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: tall });
        await page.setViewportSize({ width: height, height: width });
        await expect(page.getByRole('heading', { name: 'Turn your phone' })).toBeVisible();
        expect(await audit(page, ['.turn h2', '.turn p', '.turn button'], tall)).toEqual([]);
      });
    }
  }
});

test('the browser does not zoom, scroll, select or open menus', async ({ page }) => {
  // Safari ignores the zoom limits in the viewport tag, so drop them: the page itself must hold.
  await page.route('/', async (route) => {
    const res = await route.fetch();
    const html = (await res.text()).replace(', maximum-scale=1, user-scalable=no', '');
    expect(html).not.toContain('user-scalable');
    await route.fulfill({ response: res, body: html });
  });
  await play(page);
  await page.evaluate(() => {
    (window as any).__same = true;
    const seen: any = ((window as any).__seen = { menus: 0, blockedMenus: 0, moves: 0, freeMoves: 0 });
    window.addEventListener('contextmenu', (e) => {
      seen.menus++;
      if (e.defaultPrevented) seen.blockedMenus++;
    });
    window.addEventListener('touchmove', (e) => {
      seen.moves++;
      if (!e.defaultPrevented) seen.freeMoves++;
    });
  });
  // Two layers, because browsers differ in which one they respect: the style, and cancelled touch moves (counted above).
  const loose = await page.evaluate(() => [...document.body.querySelectorAll('*')].filter((e) => getComputedStyle(e).touchAction !== 'none' && !e.closest('.scroll')).length);
  expect(loose).toBe(0);
  const f = await Fingers.on(page);
  const calm = async (what: string) =>
    expect(
      await page.evaluate(() => [visualViewport!.scale, scrollX, scrollY, document.body.scrollTop, visualViewport!.pageTop, getSelection()!.toString(), (window as any).__same]),
      what,
    ).toEqual([1, 0, 0, 0, 0, '', true]);

  // Pinch out, on the game and then on a page with text.
  for (const paused of [false, true]) {
    if (paused) await page.evaluate(() => (window as any).__game.pause());
    await f.down(1, 430, 200);
    await f.down(2, 480, 200);
    for (let i = 1; i <= 10; i++) {
      await f.move(1, 430 - i * 20, 200);
      await f.move(2, 480 + i * 20, 200);
    }
    await f.up(2);
    await f.up(1);
    await calm(`pinch, paused: ${paused}`);
    for (let i = 0; i < 2; i++) await f.tap(1, 440, 60);
    await page.waitForTimeout(400);
    await calm(`double tap, paused: ${paused}`);
  }

  // Pull down from the top edge.
  await f.down(1, 450, 5);
  for (let i = 1; i <= 10; i++) await f.move(1, 450, 5 + i * 30);
  await f.up(1);
  await page.waitForTimeout(300);
  await calm('pull down');

  // Long press on text, then a menu request like the one a long press or right click makes.
  const h = await box(page, '.veil h2');
  await f.down(1, h.cx, h.cy);
  await page.waitForTimeout(900);
  await f.up(1);
  await calm('long press');
  await page.mouse.click(h.cx, h.cy, { button: 'right' });
  await page.mouse.dblclick(h.cx, h.cy);
  await calm('double click');
  const seen = await page.evaluate(() => (window as any).__seen);
  expect(seen.menus).toBeGreaterThan(0);
  expect(seen.blockedMenus).toBe(seen.menus);
  expect(seen.moves).toBeGreaterThan(5);
  expect(seen.freeMoves).toBe(0);
});

test('keyboard and mouse work for development', async ({ page }) => {
  await play(page);
  const last = async () => (await nextInputs(page)).at(-1);
  const heading = () =>
    page.evaluate(() => {
      const { controls } = (window as any).__game;
      const m = controls.take(0).move;
      return [Math.round(m.x * 10), Math.round(m.y * 10)];
    });
  for (const [key, want] of [['KeyW', [0, -9]], ['ArrowDown', [0, 9]], ['KeyA', [-9, 0]], ['ArrowRight', [9, 0]]] as const) {
    await page.keyboard.down(key);
    expect((await heading()).map((n) => n + 0)).toEqual(want);
    await page.keyboard.up(key);
  }
  // Letting go of a key while a browser shortcut is held must still count.
  await page.keyboard.down('KeyW');
  await page.keyboard.down('Control');
  await page.keyboard.up('KeyW');
  await page.keyboard.up('Control');
  expect((await last()).move).toBe(0);

  await page.keyboard.down('Space');
  expect((await last()).action).toBe(true);
  await page.keyboard.up('Space');
  expect((await last()).action).toBe(false);

  // Mouse: drag the stick, hold the button.
  await page.mouse.move(160, 280);
  await page.mouse.down();
  await page.mouse.move(200, 280);
  expect((await last()).move).toBeCloseTo(0.8, 1);
  await page.mouse.up();
  const a = await box(page, button('action'));
  await page.mouse.move(a.cx, a.cy);
  await page.mouse.down();
  expect(await last()).toMatchObject({ action: true, move: 0 });
  // Released away from the button, which a mouse does not report to the button by itself.
  await page.mouse.move(480, 200);
  await page.mouse.up();
  expect((await last()).action).toBe(false);

  // Clicking a corner button must not leave Space pressing it.
  const yaw = () => page.evaluate(() => (window as any).__game.engine.cameraYaw);
  const y0 = await yaw();
  await page.locator(button('rotate')).click();
  const y1 = await yaw();
  expect(y1).not.toBe(y0);
  await page.keyboard.press('Space');
  expect(await yaw()).toBe(y1);
  await page.keyboard.press('KeyR');
  expect(await yaw()).toBe(y0);

  await page.keyboard.press('Escape');
  await expect(page.getByRole('heading', { name: 'Paused' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('heading', { name: 'Paused' })).toBeHidden();
});
