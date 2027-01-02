import { readdirSync, readFileSync } from 'node:fs';
import { expect as strict, test, type Locator, type Page } from '@playwright/test';
import { ANIMAL_KINDS } from '../../src/data/animals.ts';
import { KEPT, type KeptType } from '../../src/data/enemies.ts';
import { ITEM_IDS } from '../../src/data/items.ts';
import { NODES, type NodeKind } from '../../src/data/nodes.ts';
import { STRUCTURE_IDS } from '../../src/data/structures.ts';
import { newGame } from '../../src/sim/newGame.ts';
import type { Target } from '../../src/sim/systems/context.ts';
import type { Sim } from '../../src/sim/sim.ts';
import type { Animal, Fallen, GameState, Kept, Structure } from '../../src/sim/types.ts';
import { audit } from '../helpers/audit.ts';
import { CAVE_IDS } from '../helpers/underground.ts';
import { compare, countGl, gameThere, holdFrames, ON_ISLAND, pictureBack, type TestWindow } from '../helpers/page.ts';

declare const window: Window & TestWindow & { __links: number; __used: Set<unknown>; __at: number; __pieces: { name: string; at: number; painted: boolean }[]; __made: number; __drawing: number; __asked: number; __answer(): void; __sounds: AudioContext[]; __loss: WEBGL_lose_context; __first?: number };

// The machine may be very slow, and the game is large.
const expect = strict.configure({ timeout: 30_000 });
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const mode = (page: Page) => page.evaluate(() => window.__game.mode);
const ready = (page: Page) => page.evaluate(() => window.__game.engine.ready);

/** Counts the programs that the browser is told to build. Must run before the game does. */
const countLinks = (page: Page) =>
  page.addInitScript(() => {
    window.__links = 0;
    window.__used = new Set();
    const P = WebGL2RenderingContext.prototype;
    const [link, use] = [P.linkProgram, P.useProgram];
    P.linkProgram = function (p) {
      window.__links++;
      link.call(this, p);
    };
    P.useProgram = function (p) {
      if (p) window.__used.add(p);
      use.call(this, p);
    };
  });
const links = (page: Page) => page.evaluate(() => window.__links);

/** Keeps the game itself on its way until the returned function is called, as a slow network or phone would. */
async function late(page: Page): Promise<() => void> {
  let go = () => {};
  const gate = new Promise<void>((done) => (go = done));
  await page.route('**/assets/*.js', async (route) => {
    await gate;
    await route.continue();
  });
  return go;
}

/** The title alone. What is behind it moves. */
async function title(page: Page): Promise<Buffer> {
  await page.addStyleTag({ content: '#view { visibility: hidden } * { transition: none !important; animation: none !important }' });
  return page.screenshot();
}

/** Runs frames until the game is played, and tells what each has left on the screen. The first picture counts from the drawing itself, not from what the game says. */
const untilPlay = (page: Page) =>
  page.evaluate(() => {
    const seen: { mode: string; pictures: boolean; title: string | undefined; hud: boolean }[] = [];
    window.__gl.calls = 0;
    while (window.__game.mode !== 'playing' && seen.length < 2000) {
      window.__frames(1);
      seen.push({
        mode: window.__game.mode,
        pictures: window.__gl.calls > 0,
        title: document.querySelector('.title .go')?.textContent,
        hud: document.querySelector('.hud')!.checkVisibility(),
      });
    }
    return seen;
  });

const setHidden = (page: Page, hidden: boolean) =>
  page.evaluate((h) => {
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => h });
    document.dispatchEvent(new Event('visibilitychange'));
  }, hidden);

const NO_FULLSCREEN = () => {
  const el = Element.prototype as { requestFullscreen?: unknown; webkitRequestFullscreen?: unknown };
  delete el.requestFullscreen;
  delete el.webkitRequestFullscreen;
};
/** The browser takes as long to hand over the saved game as the test wants, and the game waits for it. */
const SLOW_SAVES = () => {
  const waiting: (() => void)[] = [];
  let open = false;
  Object.defineProperty(IDBOpenDBRequest.prototype, 'onsuccess', {
    set(this: IDBOpenDBRequest, f: (this: IDBOpenDBRequest) => void) {
      this.addEventListener('success', () => (open ? f.call(this) : waiting.push(() => f.call(this))));
    },
  });
  window.__answer = () => {
    open = true;
    for (const f of waiting.splice(0)) f();
  };
  const real = window.setTimeout.bind(window) as (f: () => void, ms?: number) => number;
  // The one after which it would give up, which a slow machine may reach by itself.
  window.setTimeout = ((f: () => void, ms?: number) => real(f, ms === 8000 ? 1e6 : ms)) as typeof setTimeout;
};

const offCentre = (b: Locator) =>
  b.evaluate((e) => {
    const words = document.createRange();
    words.selectNodeContents(e);
    const [w, r] = [words.getBoundingClientRect(), e.getBoundingClientRect()];
    return Math.abs(w.left + w.right - r.left - r.right) / 2;
  });

test.describe('the title is there before the game', () => {
  // Real frames in the background would leave a slow machine no time for anything else.
  test.beforeEach(async ({ page }) => {
    await countGl(page, false);
    await holdFrames(page, false);
  });

  const looks: [string, (() => void) | null, { width: number; height: number }][] = [
    ['somebody new', null, { width: 915, height: 412 }],
    ['a small phone that cannot go full screen', NO_FULLSCREEN, { width: 667, height: 375 }],
    ['somebody who has played', SLOW_SAVES, { width: 740, height: 360 }],
    ['an upright phone', null, { width: 412, height: 915 }],
  ];
  for (const [who, before, size] of looks) {
    test(`and does not change when that comes: ${who}`, async ({ page }) => {
      const played = who === 'somebody who has played';
      await page.setViewportSize(size);
      let tick = 0;
      if (played) {
        await page.goto('/');
        await gameThere(page);
        tick = await page.evaluate(() => {
          window.__game.play();
          window.__frames(30);
          (window.__game as unknown as { pause(last: boolean): void }).pause(true);
          return window.__game.sim.state.tick;
        });
      }
      if (before) await page.addInitScript(before);
      const go = await late(page);
      await page.goto('/', { waitUntil: 'commit' });
      await expect(page.locator('.title h1')).toBeVisible();
      expect(await page.evaluate(() => '__game' in window)).toBe(false);
      if (size.height < size.width) expect(await audit(page)).toEqual([]);
      else await expect(page.getByRole('heading', { name: 'Turn your phone' })).toBeVisible();
      if (played) {
        // Nobody may start a new game before the old one has been looked for.
        await expect(page.getByText('Looking for your game…')).toBeVisible();
        await expect(button(page, 'Play')).toHaveCount(0);
      }
      const first = await title(page);
      await page.screenshot({ path: test.info().outputPath('first.png') });
      const element = await page.locator('.title').elementHandle();

      go();
      await gameThere(page);
      // The world is behind it now.
      await page.evaluate(() => window.__frames(5));
      expect(await page.evaluate(() => window.__gl.calls)).toBeGreaterThan(0);
      expect((await compare(page, first, await title(page))).changed, 'pixels that changed when the game took over').toBe(0);
      expect(await element!.evaluate((e) => e.isConnected && e === document.querySelector('.title')), 'the same element, so that a thumb on it is not lost').toBe(true);
      // And the one that the game makes when it comes back to the title.
      await page.evaluate((wait) => (window.__game as unknown as { showTitle(wait: boolean): void }).showTitle(wait), played);
      expect(await element!.evaluate((e) => e.isConnected)).toBe(false);
      expect((await compare(page, first, await title(page))).changed, 'pixels that differ from the title that the game makes').toBe(0);
      if (!played) return;

      await page.evaluate(() => window.__answer());
      await expect(page.getByRole('heading', { name: 'Paused' })).toBeVisible();
      await expect(page.locator('.title')).toHaveCount(0);
      // That game may stand elsewhere, and what is seen there is built first.
      await gameThere(page);
      await button(page, 'Continue').tap();
      expect(await mode(page)).toBe('playing');
      expect(await page.evaluate(() => window.__game.sim.state.tick)).toBe(tick);
    });
  }

  test('a tap on Play is answered at once, and the game starts by itself as soon as there is a picture', async ({ page }) => {
    await page.addInitScript(() => {
      window.__asked = 0;
      Element.prototype.requestFullscreen = () => Promise.resolve(void window.__asked++);
    });
    const go = await late(page);
    await page.goto('/', { waitUntil: 'commit' });
    const [play, load] = await Promise.all([button(page, 'Play').boundingBox(), button(page, 'Load a backup').boundingBox()]);
    await button(page, 'Play').tap();
    await expect(button(page, 'Starting…')).toBeVisible();
    // Nothing jumps, and the word fits.
    expect(await button(page, 'Starting…').boundingBox()).toEqual(play);
    expect(await offCentre(button(page, 'Starting…')), 'px that the words are off the middle').toBeLessThan(1);
    expect(await button(page, 'Load a backup').boundingBox()).toEqual(load);
    expect(await audit(page)).toEqual([]);
    await page.screenshot({ path: test.info().outputPath('pressed.png') });
    // Only a tap may ask for this, and the browser may have forgotten it by the time that the game is there.
    expect(await page.evaluate(() => window.__asked)).toBe(1);
    go();
    await page.waitForFunction(() => '__game' in window, null, { polling: 50 });
    const seen = await untilPlay(page);
    expect(seen.at(-1)).toEqual({ mode: 'playing', pictures: true, title: undefined, hud: true });
    // What a frame draws is only seen when it ends, so until then the title stays: an empty screen with a joystick on it looks broken.
    const first = seen.find((f) => f.pictures);
    expect(first).toEqual({ mode: 'title', pictures: true, title: 'Starting…', hud: false });
    expect(await ready(page)).toBe(true);
  });

  test('the answer to a tap fits the smallest screen, and so does what is said when the game does not come', async ({ page }) => {
    await page.setViewportSize({ width: 568, height: 260 });
    const go = await late(page);
    await page.goto('/', { waitUntil: 'commit' });
    const play = await button(page, 'Play').boundingBox();
    await button(page, 'Play').tap();
    await expect(button(page, 'Wait…')).toBeVisible();
    expect(await button(page, 'Wait…').boundingBox()).toEqual(play);
    expect(await offCentre(button(page, 'Wait…')), 'px that the words are off the middle').toBeLessThan(1);
    expect(await audit(page)).toEqual([]);
    await page.screenshot({ path: test.info().outputPath('pressed.png') });

    await page.route('**/assets/*.js', (route) => route.abort());
    go();
    await page.reload({ waitUntil: 'commit' });
    await expect(page.locator('.title')).toContainText('could not be loaded');
    // Without the game there is no page for a backup.
    await expect(page.getByRole('button')).toHaveText(['Play']);
    expect(await audit(page)).toEqual([]);
    await page.screenshot({ path: test.info().outputPath('failed.png') });
    await page.unrouteAll();
    await button(page, 'Play').tap();
    await gameThere(page);
    expect(await mode(page)).toBe('title');
  });

  for (const how of ['its code does not run', 'something fails while it is built']) {
    test(`a game that arrives but cannot start says so as well: ${how}`, async ({ page }) => {
      const go = await late(page);
      if (how === 'its code does not run') await page.route('**/assets/*.js', (route) => route.fulfill({ contentType: 'text/javascript', body: 'throw new Error("on purpose")' }));
      else {
        await page.addInitScript(() => (Element.prototype.before = () => {
          throw new Error('on purpose');
        }));
      }
      const errors: string[] = [];
      page.on('pageerror', (e) => errors.push(e.message));
      await page.goto('/', { waitUntil: 'commit' });
      go();
      await expect(page.locator('.title')).toContainText('could not be started');
      await expect(button(page, 'Play')).toBeVisible();
      expect(await audit(page)).toEqual([]);
      await page.screenshot({ path: test.info().outputPath('failed.png') });
      // Whoever looks for the reason still finds it.
      expect(errors).toEqual(['on purpose']);
    });
  }

  test('a tap on Load a backup opens that page as soon as there is one', async ({ page }) => {
    const go = await late(page);
    await page.goto('/', { waitUntil: 'commit' });
    await button(page, 'Load a backup').tap();
    go();
    await expect(page.getByRole('heading', { name: 'Type your recovery code' })).toBeVisible();
  });

  test('a browser that does not say whether there is a game gets no Play before the game has looked', async ({ page }) => {
    await page.addInitScript(() => Object.defineProperty(window, 'localStorage', {
      get() {
        throw new DOMException('no', 'SecurityError');
      },
    }));
    const go = await late(page);
    await page.goto('/', { waitUntil: 'commit' });
    await expect(page.getByText('Looking for your game…')).toBeVisible();
    await expect(button(page, 'Play')).toHaveCount(0);
    go();
    await gameThere(page);
    await expect(button(page, 'Play')).toBeVisible();
  });

  test('the guide can be closed, and stays closed', async ({ page }) => {
    await page.addInitScript(NO_FULLSCREEN);
    const go = await late(page);
    await page.goto('/', { waitUntil: 'commit' });
    await button(page, 'Got it').tap();
    await expect(page.locator('.home')).toHaveCount(0);
    go();
    await gameThere(page);
    await expect(page.locator('.home')).toHaveCount(0);
    expect(await mode(page)).toBe('title');
  });

  test('the settings are found on the title before the game is there, and the last tap is the one that counts', async ({ page }) => {
    const go = await late(page);
    await page.goto('/', { waitUntil: 'commit' });
    const gear = button(page, 'Settings');
    const picture = await gear.innerHTML();
    const place = await gear.boundingBox();
    await button(page, 'Play').tap();
    await gear.tap();
    // It says that it was heard, and Play no longer says that it starts.
    await expect(gear).toHaveClass(/busy/);
    expect(await gear.innerHTML()).toBe(picture);
    expect(await gear.boundingBox()).toEqual(place);
    await expect(button(page, 'Play')).toBeVisible();
    expect(await audit(page)).toEqual([]);
    await page.screenshot({ path: test.info().outputPath('pressed.png') });
    go();
    await expect(page.getByRole('heading', { name: 'Settings' })).toBeVisible();
    await gameThere(page);
    await page.evaluate(() => window.__frames(5));
    expect(await mode(page)).toBe('title');
    await button(page, 'Back').tap();
    await expect(button(page, 'Play')).toBeVisible();
    await expect(gear).not.toHaveClass(/busy/);
  });

  test('what was set on this phone holds from the first moment on, and so does what keeps the browser from zooming', async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem('still-transmitting/settings', JSON.stringify({ buttons: 'large', lessShake: true, lessFlash: true })));
    const go = await late(page);
    await page.goto('/', { waitUntil: 'commit' });
    await expect(button(page, 'Play')).toBeVisible();
    const now = () =>
      page.evaluate(() => {
        const on = document.querySelector('.title')!;
        return {
          classes: [...document.documentElement.classList].sort(),
          buttons: document.documentElement.style.getPropertyValue('--buttons'),
          stopped: ['contextmenu', 'dblclick', 'gesturestart', 'touchmove'].filter((t) => !on.dispatchEvent(new Event(t, { bubbles: true, cancelable: true }))),
        };
      });
    const before = await now();
    expect(before.classes).toEqual(['less-flash', 'less-shake']);
    expect(Number(before.buttons)).toBeGreaterThan(1);
    expect(before.stopped).toEqual(['contextmenu', 'dblclick', 'gesturestart', 'touchmove']);
    go();
    await gameThere(page);
    expect(await now()).toEqual(before);
  });

  for (const less of [true, false]) {
    test(`the world ${less ? 'comes out of the dark slowly with less flashing' : 'is behind the title at once without that'}`, async ({ page }) => {
      await page.addInitScript((lessFlash) => localStorage.setItem('still-transmitting/settings', JSON.stringify({ lessFlash })), less);
      await page.goto('/', { waitUntil: 'commit' });
      await page.waitForFunction(() => '__game' in window, null, { polling: 50 });
      // How dark it is over each picture, the first one included, at 20 frames a second.
      const dark = await page.evaluate(() => {
        const out: number[] = [];
        window.__gl.calls = 0;
        for (let i = 0; i < 2000 && out.length < 60; i++) {
          window.__frames(1, 50);
          if (window.__gl.calls) out.push(Number(document.querySelector<HTMLElement>('.night')!.style.opacity));
        }
        return out;
      });
      if (!less) return expect(new Set(dark)).toEqual(new Set([0]));
      expect(dark[0]).toBe(1);
      expect(most(dark.slice(1).map((d, i) => Math.abs(dark[i]! - d))), 'the most that changes from one frame to the next').toBeLessThan(0.05);
      expect(dark.filter((d) => d > 0).length / 20, 'seconds that it takes').toBeCloseTo(2, 0);
      expect(dark.at(-1)).toBe(0);
    });
  }

  test('a tap on Play already gives the game its sound, which some browsers only do for a tap', async ({ page }) => {
    await page.addInitScript(() => {
      window.__sounds = [];
      const Real = AudioContext;
      globalThis.AudioContext = new Proxy(Real, {
        construct(target, a: [AudioContextOptions?]) {
          const made = new target(...a);
          window.__sounds.push(made);
          return made;
        },
      });
    });
    const go = await late(page);
    await page.goto('/', { waitUntil: 'commit' });
    await button(page, 'Play').tap();
    await expect.poll(() => page.evaluate(() => window.__sounds.map((s) => s.state))).toEqual(['running']);
    go();
    await page.waitForFunction(() => '__game' in window, null, { polling: 50 });
    await untilPlay(page);
    // The same one, not another that nobody has tapped for.
    expect(await page.evaluate(() => [window.__sounds.length, (window.__game as unknown as { sound: { ctx: unknown } }).sound.ctx === window.__sounds[0]])).toEqual([1, true]);
  });

  const turned: [string, (page: Page) => Promise<unknown>][] = [
    ['the phone was put away for a moment', async (page) => {
      await setHidden(page, true);
      await setHidden(page, false);
    }],
    ['full screen was left again', async (page) => {
      const full = () => page.evaluate(() => document.fullscreenElement !== null);
      await expect.poll(full).toBe(true);
      await page.evaluate(() => document.exitFullscreen());
    }],
  ];
  for (const [what, comes] of turned) {
    test(`Play no longer counts once ${what}, although there is no game yet to see it`, async ({ page }) => {
      const go = await late(page);
      await page.goto('/', { waitUntil: 'commit' });
      await button(page, 'Play').tap();
      await expect(button(page, 'Starting…')).toBeVisible();
      await comes(page);
      await expect(button(page, 'Play')).toBeVisible();
      go();
      await gameThere(page);
      await page.evaluate(() => window.__frames(5));
      expect(await mode(page)).toBe('title');
      await button(page, 'Play').tap();
      expect(await mode(page)).toBe('playing');
    });
  }

  test('turning the phone and opening the page again in the middle do no harm', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    // The browser under test cannot resize a page that is in full screen.
    await page.addInitScript(() => (Element.prototype.requestFullscreen = () => Promise.reject(new TypeError('no'))));
    const go = await late(page);
    await page.goto('/', { waitUntil: 'commit' });
    await button(page, 'Play').tap();
    await page.reload({ waitUntil: 'commit' });
    // Whoever opens it again has not pressed anything yet.
    await expect(button(page, 'Play')).toBeVisible();
    const turn = page.getByRole('heading', { name: 'Turn your phone' });
    await expect(turn).toBeHidden();
    await button(page, 'Play').tap();
    await page.setViewportSize({ width: 412, height: 915 });
    await expect(turn).toBeVisible();
    go();
    await gameThere(page);
    // Nothing starts behind that page.
    expect(await mode(page)).toBe('title');
    await page.setViewportSize({ width: 915, height: 412 });
    await expect(turn).toBeHidden();
    await button(page, 'Play').tap();
    await untilPlay(page);
    expect(await mode(page)).toBe('playing');
    expect(errors).toEqual([]);
  });
});

/** What a program and a model take to make in `openSlowly`, in ms. */
const PROGRAM = 50;
const MODEL_TIME = 20;
/** What one frame may take for them: until play is possible, and after that behind a page. The limit is looked at between two, so one more fits in. */
const AT_FIRST = 50 + PROGRAM;
const LATER = 6 + MODEL_TIME;

/** Opens a page in which each program and each model takes a set time to make, so that how much is done in a frame does not depend on the machine. */
async function openSlowly(page: Page): Promise<void> {
  await countGl(page, false);
  await holdFrames(page, false);
  await countLinks(page);
  await page.addInitScript(([program, model]) => {
    window.__at = window.__made = 0;
    performance.now = () => window.__at;
    const link = WebGL2RenderingContext.prototype.linkProgram;
    WebGL2RenderingContext.prototype.linkProgram = function (p) {
      window.__at += program;
      link.call(this, p);
    };
    // Before the game has its frames, it is built in pieces. What a frame shows is on the screen once its callback is over.
    window.__pieces = [];
    let [frames, last, inFrame] = [0, 0, false];
    const tap = new MessageChannel();
    tap.port1.onmessage = () => {
      last = frames;
      document.querySelector('.title h1')!.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
    };
    const ask = window.requestAnimationFrame.bind(window);
    window.requestAnimationFrame = (f) => ask((t) => {
      inFrame = true;
      f(t);
      inFrame = false;
      frames++;
    });
    const mark = performance.mark.bind(performance);
    performance.mark = (name, o) => {
      // Every model says so where it is made, and not only those from the queue.
      if (name === 'model') {
        window.__at += model;
        window.__made++;
      }
      if (name.startsWith('start: ')) {
        // Somebody taps in the middle of each piece, so this comes as soon as the piece is over.
        tap.port2.postMessage(0);
        window.__pieces.push({ name: name.slice(7), at: window.__at, painted: frames > last && !inFrame });
      }
      return mark(name, o);
    };
  }, [PROGRAM, MODEL_TIME] as const);
  await page.goto('/');
  await page.waitForFunction(() => '__game' in window, null, { polling: 50 });
  await page.evaluate(() => {
    const { engine } = window.__game;
    const render = engine.render.bind(engine);
    window.__drawing = 0;
    engine.render = (...a) => {
      const before = window.__made;
      render(...a);
      window.__drawing += window.__made - before;
    };
  });
}
/**
 * Runs frames until all programs are there and a picture, or all models as well, and tells how many programs were begun in each, how many models were
 * made, how many of these in the middle of a picture, and how long the work took.
 */
const spread = (page: Page, models = false) =>
  page.evaluate((models) => {
    const { engine } = window.__game;
    const each: { links: number; made: number; drawing: number; ms: number }[] = [];
    while (!(models ? engine.prepared : engine.ready && engine.stocked && engine.drawn && !engine.stale) && each.length < 2000) {
      const [links, made, drawing, at] = [window.__links, window.__made, window.__drawing, window.__at];
      window.__frames(1);
      each.push({ links: window.__links - links, made: window.__made - made, drawing: window.__drawing - drawing, ms: window.__at - at });
    }
    return each;
  }, models);
/** What a test needs to open another game in place. */
interface Opens {
  sim: Sim;
  look(): Promise<void>;
  offer(state: GameState): void;
}
const sum = (n: number[]) => n.reduce((a, b) => a + b, 0);
const most = (n: number[]) => Math.max(...n);

test('what is needed later is built a little in every frame, again after a lost picture, and a tap waits for it', async ({ page }) => {
  await openSlowly(page);
  expect(await ready(page)).toBe(false);
  await button(page, 'Play').tap();
  await expect(button(page, 'Starting…')).toBeVisible();
  expect(await mode(page)).toBe('title');
  // The rest of the setting without shadows is still to come, at the least.
  const first = await spread(page);
  expect(most(first.map((f) => f.links))).toBeLessThanOrEqual(2);
  expect(most(first.map((f) => f.ms))).toBeLessThanOrEqual(AT_FIRST);
  expect(first.filter((f) => f.links).length).toBeGreaterThan(3);
  await untilPlay(page);
  expect(await mode(page)).toBe('playing');
  const all = await links(page);

  await page.evaluate(() => window.__frames(10));
  expect(await links(page)).toBe(all);

  await page.evaluate(() => {
    const loss = window.__game.engine.renderer.getContext().getExtension('WEBGL_lose_context')!;
    Object.assign(window, { __loss: loss });
    loss.loseContext();
  });
  const gone = page.getByRole('heading', { name: 'The picture is gone' });
  await expect(gone).toBeVisible();
  await page.evaluate(() => (window as unknown as { __loss: WEBGL_lose_context }).__loss.restoreContext());
  await expect.poll(() => page.evaluate(() => window.__game.engine.lost)).toBe(false);
  // Until there is a picture, the page goes on saying that there is none.
  await page.evaluate(() => window.__frames(1));
  await expect(gone).toBeVisible();
  const second = await spread(page);
  expect(most(second.map((f) => f.links))).toBeLessThanOrEqual(2);
  expect(most(second.map((f) => f.ms))).toBeLessThanOrEqual(AT_FIRST);
  expect(await links(page)).toBe(all * 2);
  await page.evaluate(() => window.__frames(1));
  await expect(gone).toBeHidden();
  await button(page, 'Resume').tap();
  expect(await mode(page)).toBe('playing');
  await page.evaluate(() => window.__frames(30));
  expect(await links(page)).toBe(all * 2);
});

test('the first picture waits for no program that it does not show', async ({ page }) => {
  await countGl(page, false);
  await countLinks(page);
  await page.addInitScript((model) => {
    const P = WebGL2RenderingContext.prototype;
    const draw = P.drawElements;
    P.drawElements = function (...a) {
      // This comes from the shadow map, which is drawn first.
      window.__first ??= window.__links;
      draw.apply(this, a);
    };
    // The browser is quick with the programs, and a model takes a set time.
    const ask = P.getProgramParameter;
    P.getProgramParameter = function (program, name) {
      return name === 0x91b1 || ask.call(this, program, name);
    };
    let at = 0;
    performance.now = () => at;
    let waiting: FrameRequestCallback[] = [];
    window.requestAnimationFrame = (f) => waiting.push(f);
    const frame = () => {
      const due = waiting;
      waiting = [];
      for (const f of due) f((at += 100));
    };
    // The pieces of the start and the frames take turns with the models, and either may make the last one. Before and after that frames just come.
    let turns = false;
    setInterval(() => (turns && !('__game' in window)) || frame());
    let skip = location.search ? 1 : 0;
    const mark = performance.mark.bind(performance);
    performance.mark = (name, o) => {
      if (name === 'model') at += model;
      if (name === 'start: game') turns = true;
      if (name === 'start: models' && skip-- <= 0) frame();
      return mark(name, o);
    };
  }, MODEL_TIME);
  for (const url of ['/', '/?turn']) {
    await page.goto(url);
    await page.waitForFunction(() => window.__first !== undefined && window.__game?.engine.ready, null, { polling: 50 });
    const [first, all] = await page.evaluate(() => [window.__first!, window.__links]);
    expect(first).toBeLessThan(all / 3);
  }
});

test('a saved game that is found just before the first picture gets that picture before the browser gets more programs', async ({ page }) => {
  await countGl(page, false);
  await countLinks(page);
  await holdFrames(page, false);
  await page.goto('/');
  await page.waitForFunction(() => '__game' in window, null, { polling: 50 });
  const { drawn, short, before, after, all } = await page.evaluate(() => {
    const { engine, sim } = window.__game;
    while (!engine.programs.drawable) engine.prepare(0);
    const before = window.__links;
    // Its models are asked for anew, and one frame has time for all of them and more.
    engine.setSim(sim);
    const [drawn, short] = [engine.drawn, !engine.stocked];
    engine.prepare(1e9);
    const after = window.__links;
    window.__frames(1);
    engine.finish();
    return { drawn, short, before, after, all: window.__links };
  });
  expect({ drawn, short }, 'nothing is drawn yet, and something is missing').toEqual({ drawn: false, short: true });
  expect(after, 'programs that the browser was given before the picture').toBe(before);
  expect(all).toBeGreaterThan(before);
});

test('a picture that is lost before the game is there is told and comes back like any other', async ({ page }) => {
  await page.addInitScript(() => {
    const real = HTMLCanvasElement.prototype.getContext as (this: HTMLCanvasElement, ...a: unknown[]) => unknown;
    HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, ...a: unknown[]) {
      const gl = real.apply(this, a);
      if (gl instanceof WebGL2RenderingContext) window.__loss ??= gl.getExtension('WEBGL_lose_context')!;
      return gl;
    } as typeof HTMLCanvasElement.prototype.getContext;
    const mark = performance.mark.bind(performance);
    let lost = false;
    performance.mark = (name, o) => {
      if (name === 'start: map' && !lost) {
        lost = true;
        window.__loss.loseContext();
      }
      return mark(name, o);
    };
  });
  await countGl(page, false);
  await holdFrames(page, false);
  await page.goto('/');
  await page.waitForFunction(() => '__game' in window, null, { polling: 50 });
  const gone = page.getByRole('heading', { name: 'The picture is gone' });
  await expect(gone).toBeVisible();
  // It is likely to come back by itself, so there is nothing to press yet.
  await expect(page.locator('.page.dark button')).toBeHidden();
  await page.evaluate(() => window.__loss.restoreContext());
  await pictureBack(page);
  await expect(gone).toBeHidden();
  await button(page, 'Play').tap();
  expect(await mode(page)).toBe('playing');
});

for (const map of ['island', 'test'] as const) {
  test.describe(`no piece of work holds up a page for long on the ${map} map`, () => {
    if (map === 'island') test.use(ON_ISLAND);

    test('neither before the game has its frames, nor the programs, nor the models, whoever asks for them', async ({ page }) => {
      await openSlowly(page);
      const [pieces, end] = await page.evaluate(() => [window.__pieces, window.__at] as const);
      expect([...new Set(pieces.map((p) => p.name))]).toEqual(['renderer', 'body', 'engine', 'programs', 'map', 'ground', 'animals', 'sounds', 'world', 'game', 'models']);
      // This clock does not know how long the map takes. The unit tests have more about its parts.
      expect(pieces.filter((p) => p.name === 'map').length).toBeGreaterThan(map === 'island' ? 12 : 0);
      expect(pieces.filter((p) => !p.painted), 'pieces that begin before the answer to a tap is on the screen').toEqual([]);
      expect(most(pieces.map((p, i) => (pieces[i + 1]?.at ?? end) - p.at))).toBeLessThanOrEqual(AT_FIRST);
      const first = await spread(page);
      expect(await page.evaluate(() => window.__made), 'models for the first picture').toBeGreaterThan(map === 'island' ? 30 : 15);
      expect(sum(first.map((f) => f.drawing)), 'models made in the middle of the first picture').toBe(0);
      expect(most(first.map((f) => f.ms))).toBeLessThanOrEqual(AT_FIRST);
      const before = await page.evaluate(() => window.__made);
      const models = await spread(page, true);
      expect(await page.evaluate(() => window.__made) - before, 'models that are left for later').toBeGreaterThan(50);
      expect(most(models.map((f) => f.ms))).toBeLessThanOrEqual(LATER);
      expect(sum(models.map((f) => f.drawing))).toBe(0);
      expect(await mode(page)).toBe('title');
    });

    test('nor what a game shows that is opened again somewhere else, and Continue waits for that', async ({ page }) => {
      await openSlowly(page);
      await spread(page);
      await page.evaluate(async ({ pieces, kept, items, model }) => {
        const g = window.__game as unknown as Opens;
        await g.look();
        const { area } = g.sim;
        const s = structuredClone(g.sim.state);
        const p = s.player;
        // Beside a landmark where there are some, and otherwise at the far end.
        const at = area.places.find((o) => Math.hypot(o.x - p.x, o.y - p.y) > 60) ?? area.nodes.reduce((a, b) => (Math.hypot(b.x - p.x, b.y - p.y) > Math.hypot(a.x - p.x, a.y - p.y) ? b : a));
        Object.assign(p, { x: at.x, y: at.y + 4, prevX: at.x, prevY: at.y + 4, weapon: 'spear' });
        // Some of what grows there has been felled.
        for (const n of area.nodes) if (n.tile % 3 === 0 && Math.hypot(n.x - p.x, n.y - p.y) < 20) (s.nodes[area.id] ??= {})[n.tile] = { back: 1e9 };
        s.structures = pieces.flatMap((kind, i) => [1, 0.5, 0].map((part, j): Structure => ({
          id: 2000 + i * 10 + j, kind, area: p.area, x: Math.floor(p.x) - 6 + i, y: Math.floor(p.y) - 2 + j, rot: 0, put: { wood: 1 }, done: part > 0, hp: part * 10, solid: part > 0,
          ...((kind === 'campfire' || kind === 'standingTorch') && { burns: 1e9 }), ...(kind === 'dryingRack' && { hung: [] }), ...(kind === 'collector' && { water: j, since: 0 }), ...(kind === 'snare' && { next: 1e9 }), ...(kind === 'storage' && { box: [] }),
        })));
        // And the ruin of somebody who came before, with a grave next to it.
        s.structures.push(...pieces.map((kind, i): Structure => ({
          id: 2500 + i, kind, area: p.area, x: Math.floor(p.x) - 6 + i, y: Math.floor(p.y) - 4, rot: 0, put: {}, done: true, hp: 10, solid: true, ruin: 1,
          ...(kind === 'dryingRack' && { hung: [] }), ...(kind === 'collector' && { water: 0, since: 0 }), ...(kind === 'snare' && { next: 1e9 }), ...(kind === 'storage' && { box: [] }),
        })));
        s.fallen = (['ruin', 'grave'] as const).map((left, i): Fallen => ({
          nth: i + 1, name: 'Ada Moss', look: p.look, ashore: p.ashore, until: s.tick, cause: 'thirst', area: p.area, x: p.x - 3 + i * 6, y: p.y + 2, bags: [], shore: null, region: null, dwellers: [], ring: [], left,
          home: { area: p.area, x: p.x, y: p.y - 3, r: 6, region: 'coast', kinds: ['wall'] }, journal: { area: p.area, x: p.x - 3 + i * 6, y: p.y + 4, read: false }, deeds: p.deeds,
        }));
        s.player.nth = 3;
        s.kept = kept.map((type, i) => ({ ...model, area: p.area, id: 900 + i, type, x: p.x + i, y: p.y + 3, prevX: p.x + i, prevY: p.y + 3 }));
        s.drops = items.map((item, i) => ({ id: 1000 + i, area: p.area, x: p.x + i / 9, y: p.y, item, n: 1, delay: 0 }));
        s.traces = (['print', 'flag', 'lid'] as const).map((kind, i) => ({ kind, area: p.area, x: p.x + i, y: p.y, facing: 0, until: 1e9 }));
        s.decoys = [{ id: 1200, area: p.area, x: p.x + 1, y: p.y, from: { x: p.x, y: p.y }, air: 0, left: 5, blows: 3, told: false }];
        // With everything on that can be worn.
        p.pack = items.map((item) => ({ item, n: 1 }));
        g.offer(s);
      }, { ...ALL, model: MODEL });
      await button(page, 'Continue').tap();
      await expect(button(page, 'Starting…')).toBeVisible();
      expect(await mode(page)).toBe('paused');
      const each = await spread(page);
      expect(sum(each.map((f) => f.made)), 'models for that picture').toBeGreaterThan(30);
      expect(sum(each.map((f) => f.drawing)), 'models made in the middle of it').toBe(0);
      expect(most(each.map((f) => f.ms))).toBeLessThanOrEqual(AT_FIRST);
      await page.evaluate(() => window.__frames(1));
      expect(await mode(page)).toBe('playing');
    });
  });
}

test.describe('into a cave and out again', () => {
  test.use(ON_ISLAND);

  test('the world waits in the dark until what is there is made, a little in every frame, and goes on after that', async ({ page }) => {
    await openSlowly(page);
    await button(page, 'Play').tap();
    await untilPlay(page);
    for (const id of [...CAVE_IDS, null]) {
      await page.evaluate((id) => {
        const { sim } = window.__game;
        const s = sim.state;
        const p = s.player;
        Object.assign(s, { kept: [], animals: [], visits: null });
        p.pack = [{ item: 'filterMask', n: 1 }];
        // What closes the mouths is out of the way. The last way is out again.
        if (!id) return void Object.assign(p, { x: sim.area.spawn.x, y: sim.area.spawn.y - 0.5, prevX: sim.area.spawn.x, prevY: sim.area.spawn.y - 0.5 });
        if (sim.area.cave) Object.assign(p, { area: 'island' });
        const { mouth } = sim.area.places.find((o) => o.id === id)!;
        for (const n of sim.area.nodes) if (Math.hypot(n.x - mouth!.x, n.y - mouth!.y) < 4) (s.nodes.island ??= {})[n.tile] = { back: 1e9 };
        Object.assign(p, { x: mouth!.x, y: mouth!.y + 0.6, prevX: mouth!.x, prevY: mouth!.y + 0.6, facing: -Math.PI / 2 });
      }, id);
      // Nobody can go from one cave to the front of the next like this, so what that takes is made here.
      await page.evaluate(() => {
        const { engine, sim } = window.__game;
        engine.setSim(sim);
        engine.finish();
        window.__frames(3);
      });
      const area = await page.evaluate(() => window.__game.sim.state.player.area);
      await page.keyboard.down('Space');
      const each = await page.evaluate((from) => {
        const g = window.__game;
        const out: { made: number; drawing: number; links: number; ms: number; tick: number; dark: number }[] = [];
        for (let i = 0, after = 0; i < 400 && after < 3; i++) {
          const [made, drawing, links, at] = [window.__made, window.__drawing, window.__links, window.__at];
          window.__frames(1);
          if (g.sim.state.player.area === from) continue;
          if (g.engine.stocked) after++;
          out.push({ made: window.__made - made, drawing: window.__drawing - drawing, links: window.__links - links, ms: window.__at - at, tick: g.sim.state.tick, dark: Number(document.querySelector<HTMLElement>('.night')!.style.opacity) });
        }
        return out;
      }, area);
      await page.keyboard.up('Space');
      const what = id ?? 'the island';
      expect(await page.evaluate(() => window.__game.sim.state.player.area), what).toBe(id ?? 'island');
      expect(sum(each.map((f) => f.made)), `models for ${what}`).toBeGreaterThan(3);
      expect(sum(each.map((f) => f.drawing)), `models made in the middle of a picture of ${what}`).toBe(0);
      expect(sum(each.map((f) => f.links)), `programs for ${what}`).toBe(0);
      expect(most(each.map((f) => f.ms)), what).toBeLessThanOrEqual(80 + MODEL_TIME);
      // Three frames of play at the end, and before them the dark, in which no time passes.
      const waits = each.slice(0, -3);
      expect(waits.length, `frames in the dark before ${what}`).toBeGreaterThan(0);
      expect(new Set(waits.map((f) => `${f.dark} ${f.tick}`)), what).toEqual(new Set([`1 ${waits[0]!.tick}`]));
      expect(each.at(-1)).toMatchObject({ dark: 0 });
      expect(each.at(-1)!.tick).toBeGreaterThan(waits[0]!.tick);
    }
  });
});

test('with less flashing the way into a cave gets lighter from full dark, however long its picture took', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('still-transmitting/settings', JSON.stringify({ lessFlash: true })));
  await openSlowly(page);
  await button(page, 'Play').tap();
  await untilPlay(page);
  const dark = await page.evaluate(() => {
    const g = window.__game as unknown as TestWindow['__game'] & { react(e: object[]): void };
    const { spawn } = g.sim.areaOf('tidewell');
    Object.assign(g.sim.state.player, { area: 'tidewell', x: spawn.x, y: spawn.y, prevX: spawn.x, prevY: spawn.y });
    g.sim.base.refresh();
    const events = [{ type: 'entered', area: 'tidewell' }];
    g.engine.onEvents(events as never);
    g.react(events);
    const out: { stocked: boolean; dark: number }[] = [];
    for (let i = 0; i < 400 && out.filter((f) => f.stocked).length < 30; i++) {
      const { stocked } = g.engine;
      window.__frames(1, 100);
      out.push({ stocked, dark: Number(document.querySelector<HTMLElement>('.night')!.style.opacity) });
    }
    return out;
  });
  const [waits, seen] = [dark.filter((f) => !f.stocked), dark.filter((f) => f.stocked).map((f) => f.dark)];
  expect(waits.length, 'frames in which the picture is made').toBeGreaterThan(5);
  expect(new Set(waits.map((f) => f.dark))).toEqual(new Set([1]));
  expect(seen[0]).toBeGreaterThan(0.9);
  expect(most(seen.slice(1).map((d, i) => Math.abs(seen[i]! - d)))).toBeLessThan(0.1);
  expect(seen.at(-1)).toBe(0);
});

test('somebody else goes ashore only once all is built, and nothing is made in the middle of their first picture', async ({ page }) => {
  await openSlowly(page);
  const name = await page.evaluate(async () => {
    const g = window.__game as unknown as Opens;
    // The search for a saved game may still be on its way, and would open the title when it ends. This one ends after that.
    await g.look();
    const s = structuredClone(g.sim.state);
    Object.assign(s.player, { hp: 0, defeated: true, captured: true, cause: 'thirst', pack: [{ item: 'wood', n: 3 }] });
    g.offer(s);
    return s.player.name;
  });
  const who = () => page.evaluate(() => {
    const { nth, defeated } = window.__game.sim.state.player;
    return { nth, defeated, mode: window.__game.mode };
  });
  await expect(page.getByRole('heading', { name })).toBeVisible();
  await button(page, 'Next survivor').tap();
  await expect(button(page, 'Starting…')).toBeVisible();
  expect(await who()).toEqual({ nth: 1, defeated: true, mode: 'defeat' });
  await spread(page);
  await page.evaluate(() => window.__frames(1));
  expect(await who()).toEqual({ nth: 2, defeated: false, mode: 'playing' });
  const [built, drawing] = await page.evaluate(() => [window.__links, window.__drawing] as const);
  await page.evaluate(() => window.__frames(3));
  expect(await page.evaluate(() => [window.__links, window.__drawing] as const)).toEqual([built, drawing]);
  expect(drawing).toBe(0);
});

test('models that are missing when play begins are made one a frame', async ({ page }) => {
  await openSlowly(page);
  await page.evaluate(() => window.__game.play());
  const left = () => page.evaluate(() => (window.__game.engine.models as unknown as { todo: unknown[] }).todo.length);
  const n = await left();
  expect(n).toBeGreaterThan(100);
  await page.evaluate(() => window.__frames(10));
  // The landmarks have joined them in the first of these.
  const then = await left();
  await page.evaluate(() => window.__frames(20));
  expect(await left()).toBe(then - 20);
});

const interruptions: Record<string, { comes(page: Page): Promise<void>; goes(page: Page): Promise<void> }> = {
  'the phone was turned': {
    async comes(page) {
      await page.setViewportSize({ width: 412, height: 915 });
      await expect(page.getByRole('heading', { name: 'Turn your phone' })).toBeVisible();
    },
    goes: (page) => page.setViewportSize({ width: 915, height: 412 }),
  },
  'the phone was put away for a moment': {
    async comes(page) {
      await setHidden(page, true);
      await setHidden(page, false);
    },
    goes: async () => {},
  },
  'the player turned to something else': {
    async comes(page) {
      await button(page, 'Load a backup').tap();
      await expect(page.getByRole('heading', { name: 'Type your recovery code' })).toBeVisible();
    },
    goes: (page) => button(page, 'Back').tap(),
  },
};
for (const [what, { comes, goes }] of Object.entries(interruptions)) {
  test(`a tap that waits no longer counts once ${what}`, async ({ page }) => {
    await openSlowly(page);
    await page.evaluate(() => (Element.prototype.requestFullscreen = () => Promise.reject(new TypeError('no'))));
    await button(page, 'Play').tap();
    await expect(button(page, 'Starting…')).toBeVisible();
    await comes(page);
    await spread(page);
    await page.evaluate(() => window.__frames(5));
    expect(await mode(page)).toBe('title');
    await goes(page);
    await button(page, 'Play').tap();
    expect(await mode(page)).toBe('playing');
  });
}

/** Everything that can be drawn, taken from the tables of the game, so that whatever is added to those is in here by itself. */
const ALL = { kept: Object.keys(KEPT) as KeptType[], animals: ANIMAL_KINDS, items: ITEM_IDS, nodes: Object.keys(NODES) as NodeKind[], pieces: STRUCTURE_IDS, caves: CAVE_IDS };

/** One of the Kept, for all of them to be made from. */
const MODEL: Kept = newGame({ seed: 1, area: 'test' }).state.kept[0]!;

/** Plays through all of it at one quality: a camp with a raid in it, fighting, shooting, building, and a walk to one of each thing on the map. */
function everything(page: Page, quality: number) {
  return page.evaluate(({ quality, kept, animals, items, nodes, pieces, caves, model }) => {
    const g = window.__game;
    const { sim, engine } = g;
    const s = sim.state;
    const p = s.player;
    engine.settings.quality = quality;
    engine.applyQuality();
    const seen = { kept: new Set<string>(), animals: new Set<string>() };
    const draw = (t: Target | null = null) => {
      engine.render(1, 0.05, t);
      for (const k of s.kept) if (engine.shows(k.id)) seen.kept.add(k.type);
      for (const k of s.animals) if (engine.shows(k.id)) seen.animals.add(k.kind);
    };
    const around = (i: number, n: number, d: number) => ({ x: p.x + Math.cos((i / n) * Math.PI * 2) * d, y: p.y + Math.sin((i / n) * Math.PI * 2) * d });
    const area = s.player.area;

    for (const night of [false, true]) {
      s.tick = (night ? 420 : 100) * 30;
      s.structures = pieces.flatMap((kind, i) => [1, 0.8, 0.5, 0.2, 0].map((part, j): Structure => ({
        id: 2000 + i * 10 + j, kind, area, x: Math.floor(p.x) - 6 + i, y: Math.floor(p.y) - 3 + j, rot: 0, put: { wood: 1 }, done: part > 0, hp: part * 10, solid: part > 0,
        ...((kind === 'campfire' || kind === 'standingTorch') && { burns: 1e9 }), ...(kind === 'dryingRack' && { hung: [] }), ...(kind === 'collector' && { water: j, since: 0 }), ...(kind === 'snare' && { next: 1e9 }), ...(kind === 'storage' && { box: [], taken: { item: 'wood' as const, n: 1 } }),
      })));
      sim.base.refresh();
      s.kept = kept.flatMap((type, i) => (['strike', 'stagger', 'down', 'circle'] as const).map((m, j) => {
        const at = around(i * 4 + j, kept.length * 4, 1.2);
        return { ...model, area, id: 900 + i * 10 + j, type, mode: m, t: 0.2, until: 5, ...at, prevX: at.x, prevY: at.y };
      }));
      s.animals = animals.flatMap((kind, i) => [0, 1].map((j): Animal => {
        const at = around(i * 2 + j, animals.length * 2, 1.6);
        return { id: 700 + i * 2 + j, area, ...at, prevX: at.x, prevY: at.y, facing: 0, vx: 0, vy: 0, kind, hp: 1, mode: 'flee', t: 0.3, until: 9, home: at, from: null, fright: 'kept', way: null, steer: 0, stuck: 0, nerve: 0, angry: 0, spares: 0, struck: false };
      }));
      s.drops = items.map((item, i) => ({ id: 1000 + i, area, ...around(i, items.length, 2), item, n: 1, delay: 0 }));
      s.traces = (['print', 'flag', 'lid'] as const).map((kind, i) => ({ kind, area, ...around(i, 3, 1), facing: 0, until: 1e9 }));
      s.arrows = [0, 1].map((i) => ({ id: 1100 + i, area, x: p.x + 1, y: p.y + i, prevX: p.x, prevY: p.y + i, vx: 18, vy: 0, left: 5, damage: 1 }));
      s.decoys = [0, 0.2].map((air, i) => ({ id: 1200 + i, area, x: p.x + 1, y: p.y + i, from: { x: p.x, y: p.y }, air, left: 5, blows: 3, told: false }));
      for (let i = 0; i < 4; i++) draw();
      // With everything on that can be worn.
      p.pack = items.map((item) => ({ item, n: 1 }));
      draw();
      p.pack = [];
      for (const k of s.kept) engine.onEvents([{ type: 'keptHit', id: k.id, x: k.x, y: k.y, dx: 1, dy: 0, damage: 1, dead: false }]);
      for (let i = 0; i < 4; i++) draw({ verb: 'attack', foe: s.kept[i]!, x: p.x, y: p.y });
      for (const drop of s.drops) draw({ verb: 'pickup', drop, x: drop.x, y: drop.y });
      for (const piece of s.structures) draw({ verb: 'build', piece, x: piece.x, y: piece.y });
      for (const kind of pieces) for (const ok of [true, false]) {
        engine.outline = { look: { kind, x: Math.floor(p.x) + 1, y: Math.floor(p.y), rot: 1, ok } };
        draw();
      }
      engine.outline = { look: { kind: 'wall', x: Math.floor(p.x), y: Math.floor(p.y), rot: 0, ok: false }, id: s.structures[0]!.id };
      draw();
      engine.outline = null;
      // It rains and is foggy, by day and at night, on dry ground and on wet.
      for (const sky of ['rain', 'fog'] as const) {
        window.__game.setWeather(sky);
        for (let i = 0; i < 4; i++) draw();
        // Everything that stands there is struck, gives way and comes down.
        for (const o of s.structures.filter((o) => o.done)) {
          const at = { id: o.id, kind: o.kind, x: o.x, y: o.y };
          engine.onEvents([{ type: 'pieceHit', ...at, dx: 1, dy: 0, damage: 1 }, { type: 'pieceGives', ...at }]);
        }
        draw();
      }
      const standing = s.structures;
      s.structures = [];
      sim.base.refresh();
      engine.onEvents(standing.map((o) => ({ type: 'pieceGone', id: o.id, kind: o.kind, x: o.x, y: o.y, broken: true })));
      for (let i = 0; i < 30; i++) draw();
      s.structures = standing;
      sim.base.refresh();
      window.__game.setWeather('clear');
      draw();
      for (const weapon of items) {
        p.weapon = weapon;
        p.act = { kind: 'attack', t: 0.2, dur: 0.5, done: false, weapon };
        draw();
      }
      p.act = null;
      draw();
    }
    // The world itself goes on as well, with everybody in it and the player hitting out.
    // A raid is about to come, and glows in the trees.
    s.attention.raid = { since: s.tick - 300, at: s.tick + 30, from: 1, group: 0, over: false };
    Object.assign(p, { weapon: null, hp: 100 });
    for (let i = 0; i < 60; i++) {
      p.hp = 100;
      window.__frames(1);
    }
    s.structures = [];
    sim.base.refresh();
    s.kept = s.animals = s.drops = s.arrows = s.decoys = [] as never[];

    // To one of each thing that grows or lies on the map, and to each landmark. Falling, chopped down, as a target.
    const was = { x: p.x, y: p.y };
    for (const kind of nodes) {
      const n = sim.area.nodes.find((o) => o.kind === kind);
      if (!n) continue;
      Object.assign(p, { x: n.x + 0.6, y: n.y + 0.6, prevX: n.x + 0.6, prevY: n.y + 0.6 });
      for (let i = 0; i < 3; i++) draw({ verb: 'chop', node: n.tile, kind, x: n.x, y: n.y });
      engine.onEvents([{ type: 'nodeGone', node: n.tile, kind, x: n.x, y: n.y, dx: 1, dy: 0 }]);
      draw();
    }
    for (const at of sim.area.places) {
      // The lamps of the mast are high up, so they are in the picture from farther off.
      for (const dy of at.id === 'mast' ? [3, 8, 13, 18, -8, -13, -18] : [3]) {
        Object.assign(p, { x: at.x, y: at.y + dy, prevX: at.x, prevY: at.y + dy });
        for (let i = 0; i < 40; i++) draw();
      }
    }
    Object.assign(p, { ...was, prevX: was.x, prevY: was.y });
    draw();

    // Into every cave and out again, with the lantern and the mask, and once into the cell.
    const inside: Record<string, { fittings: number; nodes: NodeKind[] }> = {};
    const go = (to: typeof area, at: { x: number; y: number }, how: 'entered' | 'captured' = 'entered') => {
      Object.assign(p, { area: to, x: at.x, y: at.y, prevX: at.x, prevY: at.y });
      sim.base.refresh();
      engine.onEvents([how === 'entered' ? { type: 'entered', area: to } : { type: 'captured', cause: 'kept' }]);
    };
    for (const id of caves) {
      const { spawn, cave, nodes: grown } = sim.areaOf(id);
      p.pack = [];
      go(id, spawn);
      draw();
      s.caves[id] = { rooms: 0xffff, laid: [] };
      p.pack = [{ item: 'lantern', n: 1 }, { item: 'filterMask', n: 1 }];
      const rest = (x: number, y: number, t: Target | null = null, n = 1) => {
        Object.assign(p, { x, y, prevX: x, prevY: y });
        for (let i = 0; i < n; i++) draw(t);
      };
      s.packs = [{ id: 5, area: id, x: spawn.x, y: spawn.y, pack: [], weapon: null, quick: null }];
      s.drops = items.map((item, i) => ({ id: 1000 + i, area: id, x: spawn.x + (i % 3) / 2, y: spawn.y, item, n: 1, delay: 0 }));
      // The Warden is about to strike, so what his blow will hit lies on the ground.
      s.kept = kept.map((type, i) => ({ ...model, area: id, id: 900 + i, type, x: spawn.x, y: spawn.y, prevX: spawn.x, prevY: spawn.y, ...(type === 'warden' && { mode: 'slam' as const }) }));
      s.traces = (['print', 'flag', 'lid'] as const).map((kind) => ({ kind, area: id, x: spawn.x, y: spawn.y, facing: 0, until: 1e9 }));
      sim.masked = true;
      rest(spawn.x, spawn.y, null, 50);
      sim.masked = false;
      // One of the blind is near, so how far the player is heard lies on the ground.
      const { loud } = engine;
      engine.loud = { radius: 4, share: 1 };
      draw();
      engine.loud = loud;
      for (const l of [...cave!.lamps, ...cave!.decor, ...cave!.clues]) rest(l.x, l.y + 1);
      const kinds = [...new Set(grown.map((n) => n.kind))];
      for (const kind of kinds) {
        const n = grown.find((o) => o.kind === kind)!;
        rest(n.x, n.y + 1, { verb: 'chop', node: n.tile, kind, x: n.x, y: n.y }, 2);
        (s.nodes[id] ??= {})[n.tile] = { back: 1e9 };
        engine.onEvents([{ type: 'nodeHit', node: n.tile, kind, x: n.x, y: n.y, dx: 1, dy: 0, weak: false }, { type: 'nodeGone', node: n.tile, kind, x: n.x, y: n.y, dx: 1, dy: 0 }]);
        rest(n.x, n.y + 1);
      }
      // The root draws a whole breath, and lets it go.
      const [{ x, y } = spawn] = cave!.hazard?.at ?? [];
      const tick = s.tick;
      for (let i = 0; i < 40; i++) {
        s.tick = tick + i * 10;
        rest(x, y);
      }
      s.tick = tick;
      inside[id] = { fittings: engine.fittings.shown, nodes: kinds };
      s.nodes[id] = {};
      s.kept = s.drops = s.packs = s.traces = [] as never[];
      go(area, was);
      draw();
    }
    go('tidewell', sim.areaOf('tidewell').cave!.wake!, 'captured');
    draw();
    go(area, was);
    draw();
    return { inside, kept: [...seen.kept].sort(), animals: [...seen.animals].sort(), level: engine.level.name };
  }, { quality, model: MODEL, ...ALL });
}

for (const map of ['island', 'test'] as const) {
  test.describe(`on the ${map} map`, () => {
    if (map === 'island') test.use(ON_ISLAND);

    test('no graphics program is built after Play, whatever happens and whatever the quality', async ({ page }) => {
      test.setTimeout(180_000);
      await countGl(page, false);
      await holdFrames(page);
      await countLinks(page);
      await page.goto('/');
      const before = await links(page);
      expect(before).toBeGreaterThan(20);
      await page.evaluate(() => {
        window.__game.play();
        window.__used.clear();
        window.__frames(3);
      });
      const levels: string[] = [];
      // There and back, so that each comes after one with shadows and after one without. And everything is met first with them on one map and without on the other.
      const order = map === 'island' ? [3, 0, 2, 1] : [1, 2, 0, 3];
      for (const quality of order) {
        const r = await everything(page, quality);
        expect(r).toMatchObject({ kept: [...ALL.kept].sort(), animals: [...ALL.animals].sort() });
        expect(Object.keys(r.inside)).toEqual(CAVE_IDS);
        for (const { fittings } of Object.values(r.inside)) expect(fittings).toBeGreaterThan(2);
        expect(Object.values(r.inside).flatMap((o) => o.nodes)).toEqual(expect.arrayContaining(['cellDoor', 'crate', 'growth', 'rubble', 'spores']));
        levels.push(r.level);
        expect(await links(page), `built at ${r.level} quality`).toBe(before);
      }
      expect(levels).toEqual(order.map((q) => ['lowest', 'low', 'medium', 'high'][q]));
      expect(await page.evaluate(() => window.__game.engine.programs.late)).toEqual([]);
      // Nothing is prepared for nothing either. What has no light on it keeps the program that it was first drawn with, so of those two one stays idle.
      const idle = await page.evaluate(() => {
        const programs = window.__game.engine.renderer.info.programs!;
        const used = new Set(programs.filter((p) => window.__used.has(p.program)).map((p) => p.name));
        return programs.filter((p) => !window.__used.has(p.program)).filter((p) => p.name.startsWith('block') || p.name === 'water' || !used.has(p.name)).map((p) => p.name);
      });
      // There is no mast on the test map, but what shines in the water of the Sump is drawn with the same program as its glow.
      expect([...new Set(idle)]).toEqual([]);
    });
  });
}

test('every material in the source is among those that are prepared', async ({ page }) => {
  const dir = new URL('../../src/render/', import.meta.url);
  const code = readdirSync(dir, { recursive: true, encoding: 'utf8' }).filter((f) => f.endsWith('.ts') && f !== 'prepare.ts').map((f) => readFileSync(new URL(f, dir), 'utf8')).join('\n');
  // From three.js, by name or by any other way to get hold of one
  const made = [...code.matchAll(/new (\w+Material)\(([^)]*)/g)].map((m) => ({ made: m[0], name: /name: ['`]([^'`]+)['`]/.exec(m[2]!)?.[1] }));
  expect(made.length).toBeGreaterThan(8);
  expect(made.filter((m) => !m.name).map((m) => m.made), 'materials without a name').toEqual([]);
  const cuts = [...code.matchAll(/= blockMaterial\((?:'(\w+)')?\)/g)].map((m) => `block ${m[1] ?? 'scene'}`);
  const names = new Set([...made.map((m) => m.name!).filter((n) => !n.includes('$')), ...cuts]);

  await countGl(page, false);
  await holdFrames(page);
  await page.goto('/');
  const prepared = await page.evaluate(() => {
    const { first, later } = window.__game.engine.programs.looks;
    return [...first, ...later].flatMap((o) => o.material).map((m) => m.name);
  });
  expect([...new Set(prepared)].sort()).toEqual([...names].sort());
});
