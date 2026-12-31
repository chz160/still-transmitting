import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { TRIALS, type TrialName } from '../../src/platform/apart.ts';
import type { PhoneSettings } from '../../src/platform/settings.ts';
import { cannot, MORE, PARTS, TITLES } from '../../src/trial/pages.ts';
import type { Run } from '../../src/trial/run.ts';
import { audit } from '../helpers/audit.ts';
import { backupServer } from '../helpers/backupServer.ts';
import { countGl, gameReady, holdFrames, pictureBack, withoutScenes, type TestWindow } from '../helpers/page.ts';
import { countShades } from '../helpers/shades.ts';

/** The scenes that a player opens to measure the phone (#41): `/?scene=raid`, `/?scene=forest`, `/?scene=warden`, and `/?scene` that lists them. */

const budgets = JSON.parse(readFileSync('docs/budgets.json', 'utf8')) as Record<'drawCalls' | 'triangles' | 'textureBytes', number>;

declare const window: Window & TestWindow & { __game: { trial: Run | null; pace: { capped: boolean } }; __settings: PhoneSettings; __touched: string[]; __loss: WEBGL_lose_context };

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const part = (page: Page) => page.evaluate(() => window.__game.trial!.part);
/** A picture at 30 a second, which is one tick, and none that comes too early for the cap. */
const TICK = 1000 / 30 + 0.01;
const seconds = (page: Page, s: number, ms = TICK) => page.evaluate(([n, ms]) => window.__frames(n!, ms), [Math.ceil((s * 1000) / ms), ms]);
const WHOLE = PARTS.settles + PARTS.plays + PARTS.free + MORE.length * (PARTS.more + 1) + PARTS.looks + 2;

test.describe('beside a game of somebody', () => {
  /** Everything that this address has in the browser, byte by byte, seen from a page that has none of the game in it. */
  async function kept(context: BrowserContext): Promise<string> {
    const page = await context.newPage();
    await page.goto('/__empty');
    const all = await page.evaluate(async () => {
      const plain = (v: unknown): unknown =>
        v instanceof ArrayBuffer || ArrayBuffer.isView(v) ? [...new Uint8Array(ArrayBuffer.isView(v) ? v.buffer : v)].join() : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, o]) => [k, plain(o)])) : v;
      const asked = <T>(r: IDBRequest<T>) => new Promise<T>((yes, no) => ((r.onsuccess = () => yes(r.result)), (r.onerror = () => no(r.error!))));
      const databases: Record<string, unknown> = {};
      for (const { name, version } of await indexedDB.databases()) {
        const db = await asked(indexedDB.open(name!));
        for (const s of db.objectStoreNames) {
          const at = db.transaction(s).objectStore(s);
          databases[`${name}@${version}/${s}`] = [await asked(at.getAllKeys()), (await asked(at.getAll())).map(plain)];
        }
        db.close();
      }
      return { local: Object.fromEntries(Object.entries(localStorage).sort()), session: { ...sessionStorage }, cookies: document.cookie, databases, caches: await caches.keys(), persisted: await navigator.storage.persisted() };
    });
    await page.close();
    return JSON.stringify(all, null, 1);
  }

  /** Whatever a page asks of the real storage from now on, reading too, is written down. */
  const watch = (page: Page) =>
    page.addInitScript(() => {
      const log: string[] = (window.__touched = []);
      const spy = (on: object, name: string) => {
        const real = (on as Record<string, (...a: unknown[]) => unknown>)[name]!;
        (on as Record<string, unknown>)[name] = function (this: unknown, ...a: unknown[]) {
          log.push(`${name} ${String(a[0])}`);
          return real.apply(this, a);
        };
      };
      for (const f of ['getItem', 'setItem', 'removeItem', 'clear', 'key']) spy(Storage.prototype, f);
      for (const f of ['open', 'deleteDatabase']) spy(IDBFactory.prototype, f);
      for (const f of ['open', 'match', 'delete']) spy(CacheStorage.prototype, f);
      spy(StorageManager.prototype, 'persist');
    });

  let dir: string;
  test.beforeEach(() => {
    // Three starts of a browser, on a machine that is busy.
    test.setTimeout(300_000);
    dir = mkdtempSync(join(tmpdir(), 'st-trial-'));
  });
  test.afterEach(() => rmSync(dir, { recursive: true, force: true, maxRetries: 5 }));

  /** A browser with a profile on the disk, as on a phone, with a server for the backup. */
  async function phone(launch: () => Promise<BrowserContext>, server: ReturnType<typeof backupServer>, asked: string[]): Promise<BrowserContext> {
    const context = await launch();
    await context.route('**/__empty', (r) => r.fulfill({ contentType: 'text/html', body: '<title>empty</title>' }));
    await context.route('**/api/backup', async (r) => {
      const q = r.request();
      asked.push(q.method());
      const a = await server.call({ method: q.method(), headers: await q.allHeaders(), body: q.postDataBuffer() as Uint8Array<ArrayBuffer> | null });
      await r.fulfill({ status: a.status, headers: Object.fromEntries(a.headers), body: Buffer.from(await a.arrayBuffer()) }).catch(() => {});
    });
    return context;
  }

  async function open(page: Page, at: string): Promise<void> {
    await countGl(page, false);
    await holdFrames(page);
    await watch(page);
    await page.goto(at);
  }

  test('not a byte of the saved game, the settings and the backup is read or changed, whatever happens to the page', async ({ playwright, baseURL }) => {
    const launch = () => playwright.chromium.launchPersistentContext(dir, {
      baseURL, viewport: { width: 740, height: 360 }, hasTouch: true, isMobile: true, serviceWorkers: 'block',
      args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
    });
    const server = backupServer();
    const asked: string[] = [];
    let context = await phone(launch, server, asked);
    await withoutScenes(context);
    let page = await context.newPage();
    await countGl(page, false);
    await holdFrames(page);
    await page.goto('/?map=test');
    await button(page, 'Play').tap();
    await page.evaluate(() => Object.assign(window.__game.sim.state, { kept: [], visits: null }));
    await seconds(page, 3);
    await page.evaluate(() => window.__game.pause());
    await button(page, 'Settings').tap();
    await button(page, 'Picture').tap();
    await page.getByRole('switch', { name: 'Smoother picture, uses more battery' }).tap();
    await button(page, 'Back').tap();
    await page.evaluate(() => window.__settings.set({ left: true, buttons: 'large' }));
    await button(page, 'Backup').tap();
    await button(page, 'Turn on').tap();
    const code = (await page.locator('.code').textContent())!.replaceAll('-', '');
    // Everything is written down before the browser goes.
    await context.close();
    context = await phone(launch, server, asked);
    const before = await kept(context);
    for (const key of ['settings', 'smooth']) expect(before).toContain(`still-transmitting/${key}`);
    expect(before).toContain(code);
    expect(before).toMatch(/still-transmitting(\/test)?@1\//);
    const rows = JSON.stringify(server.rows());
    const requests = asked.length;
    const same = async (when: string) => {
      expect(await page.evaluate(() => window.__touched), when).toEqual([]);
      expect(await kept(context), when).toBe(before);
    };

    page = await context.newPage();
    await open(page, '/?scene=raid');
    await same('opened');
    await button(page, 'Start').tap();
    await seconds(page, 12);
    expect(await part(page)).toBe('plays');
    await same('in the middle');
    // Somebody looks at something else.
    await page.evaluate(() => {
      Object.defineProperty(document, 'hidden', { value: true, configurable: true });
      Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true });
      document.dispatchEvent(new Event('visibilitychange'));
      window.dispatchEvent(new Event('blur'));
      window.dispatchEvent(new Event('pagehide'));
    });
    await expect(page.getByText('It was broken off')).toBeVisible();
    await same('hidden');
    await page.reload();
    await same('opened again');
    await button(page, 'Start').tap();
    await seconds(page, WHOLE);
    await expect(page.locator('.numbers')).toBeVisible();
    await same('at the end');
    await button(page, 'Once more').tap();
    await seconds(page, 9);
    expect(await part(page)).toBe('plays');

    // The phone goes off.
    const mine = () => {
      try {
        return execFileSync('pgrep', ['-f', '--', `--user-data-dir=${dir}`], { encoding: 'utf8' }).trim().split('\n').map(Number);
      } catch {
        return [];
      }
    };
    expect(mine().length).toBeGreaterThan(0);
    for (const pid of mine()) {
      try {
        process.kill(pid, 'SIGKILL');
      } catch {
        // Gone with its parent.
      }
    }
    await expect.poll(mine).toEqual([]);
    context = await phone(launch, server, asked);
    expect(await kept(context), 'after the phone went off').toBe(before);
    expect(JSON.stringify(server.rows())).toBe(rows);
    expect(asked.length).toBe(requests);

    // And it is still there to be played.
    await withoutScenes(context);
    page = await context.newPage();
    await countGl(page, false);
    await holdFrames(page);
    await page.goto('/?map=test');
    await expect(button(page, 'Continue')).toBeVisible();
    await context.close();
  });

  test('a scene is not taken for the game by another page in which that is being played', async ({ page, context }) => {
    await countGl(page, false);
    await holdFrames(page);
    await page.goto('/');
    await button(page, 'Play').tap();
    await seconds(page, 2);
    const other = await context.newPage();
    await open(other, '/?scene=forest');
    await button(other, 'Start').tap();
    await seconds(other, 5);
    await seconds(page, 1);
    expect(await page.evaluate(() => window.__game.mode)).toBe('playing');
    expect(await part(other)).toBe('plays');
    expect(await other.evaluate(() => window.__touched)).toEqual([]);
  });
});

for (const name of TRIALS) {
  test(`${name}: every picture of the whole minute at the highest quality stays inside the budgets`, async ({ browser }) => {
    test.setTimeout(400_000);
    const context = await browser.newContext({ viewport: { width: 915, height: 412 }, deviceScaleFactor: 3, hasTouch: true, isMobile: true, serviceWorkers: 'block' });
    const page = await context.newPage();
    await countGl(page, false);
    await holdFrames(page);
    await page.goto(`/?scene=${name}`);
    await expect(page.getByRole('heading', { name: TITLES[name] })).toBeVisible();
    await button(page, 'Start').tap();
    const most = await page.evaluate(([n, ms]) => {
      const g = window.__game;
      const gl = window.__gl;
      window.__frames(1, ms);
      const { engine } = g;
      engine.settings.quality = 3;
      engine.applyQuality();
      window.__frames(1, ms);
      // As budgets.spec.ts counts it: each sample has colour and depth, and the picture that they make one colour more.
      const real = engine.renderer.getContext();
      const samples = real.getParameter(real.SAMPLES) as number;
      const canvas = real.drawingBufferWidth * real.drawingBufferHeight * (samples > 1 ? samples * 8 + 4 : 8);
      const most = { calls: 0, triangles: 0, bytes: 0, seen: 0, turns: new Set<number>(), done: '' };
      for (let i = 0; i < n!; i++) {
        gl.calls = gl.triangles = 0;
        window.__frames(1, ms);
        most.calls = Math.max(most.calls, gl.calls);
        most.triangles = Math.max(most.triangles, gl.triangles);
        // At the end more pixels are drawn on purpose than the game ever does.
        if (g.trial!.part !== 'more') most.bytes = Math.max(most.bytes, gl.bytes() + canvas);
        most.seen = Math.max(most.seen, g.sim.state.kept.filter((k) => engine.shows(k.id)).length);
        most.turns.add(Math.round(engine.cameraYaw * 10));
      }
      return { ...most, turns: most.turns.size, done: g.trial!.part };
    }, [Math.ceil((WHOLE * 1000) / TICK), TICK] as const);
    console.log(`${name}: at most ${most.calls} draw calls, ${most.triangles} triangles, ${(most.bytes / 2 ** 20).toFixed(1)} MB of textures, ${most.seen} Kept in the picture at once`);
    expect(most.done).toBe('done');
    expect(most.calls).toBeLessThanOrEqual(budgets.drawCalls);
    expect(most.triangles).toBeLessThanOrEqual(budgets.triangles);
    expect(most.bytes).toBeLessThanOrEqual(budgets.textureBytes);
    expect(most.bytes, 'with the canvas').toBeGreaterThan(40 * 2 ** 20);
    // It was the scene, and from all sides: a picture that lacks half of it would fit into every budget.
    expect(most.turns).toBeGreaterThan(3);
    expect(most.calls).toBeGreaterThan({ raid: 90, forest: 45, warden: 50 }[name]);
    if (name !== 'forest') expect(most.seen).toBeGreaterThanOrEqual(name === 'raid' ? 4 : 1);
    // And the page has the same numbers.
    await expect(page.locator('.numbers')).toContainText(`Draw calls, most${await page.evaluate(() => window.__game.trial!['play'].summary().calls.most)}`);
    expect(await page.evaluate(() => window.__game.trial!['play'].summary().calls.most)).toBeLessThanOrEqual(most.calls);
    await context.close();
  });
}

test('how often a pixel is worked out in the three scenes', async ({ page }) => {
  test.setTimeout(400_000);
  await countShades(page);
  await countGl(page, true);
  await holdFrames(page);
  for (const name of TRIALS) {
    await page.goto(`/?scene=${name}`);
    await button(page, 'Start').tap();
    const shaded: number[] = [];
    // One moment for each side of the camera, and in the last fight of each of its three parts.
    for (let i = 0; i < 6; i++) {
      shaded.push(await page.evaluate((ms) => {
        window.__gl.skip = true;
        window.__frames(Math.ceil(9000 / ms), ms);
        window.__gl.skip = false;
        const { engine } = window.__game;
        engine.settings.quality = 3;
        engine.applyQuality();
        engine.render(1, 0, null);
        const gl = engine.renderer.getContext();
        const [w, h] = [gl.drawingBufferWidth, gl.drawingBufferHeight];
        const px = new Uint8Array(w * h * 4);
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, px);
        let sum = 0;
        for (let i = 0; i < px.length; i += 4) sum += px[i]!;
        return sum / (w * h);
      }, TICK));
    }
    console.log(`${name}: each pixel worked out ${Math.min(...shaded).toFixed(2)} to ${Math.max(...shaded).toFixed(2)} times`);
    expect(Math.min(...shaded), name).toBeGreaterThan(0.5);
    expect(Math.max(...shaded), name).toBeLessThan(MOST_SHADED[name]);
  }
});

/** A little more than it is now. There is no budget for it, because what it costs depends on the chip. */
const MOST_SHADED: Record<TrialName, number> = { raid: 1.45, forest: 1.5, warden: 1.45 };

test('the page of numbers fits on one screen, says what was drawn and what it cannot tell, and goes on to the next scene', async ({ page }, info) => {
  test.setTimeout(300_000);
  await page.goto('/?scene');
  await countGl(page, false);
  await holdFrames(page);
  for (const name of TRIALS) await expect(page.getByRole('link', { name: TITLES[name] })).toHaveAttribute('href', `?scene=${name}`);
  await page.getByRole('link', { name: TITLES.warden }).tap();
  await expect(page.getByRole('heading', { name: TITLES.warden })).toBeVisible();
  await gameReady(page);
  await button(page, 'Start').tap();
  // As a screen of 120 Hz asks.
  const fast = 1000 / 120;
  await seconds(page, 1, fast);
  await expect(page.locator('.readout')).toBeVisible();
  await expect(page.locator('.readout')).toContainText('cap 60');
  await seconds(page, PARTS.settles + PARTS.plays - 0.5, fast);
  expect(await part(page)).toBe('free');
  // Now every call of the screen gets a picture, and the quality stands still.
  expect(await page.evaluate(() => [window.__game.pace.capped, typeof window.__game.engine.settings.quality])).toEqual([false, 'number']);
  const canvas = () => page.evaluate(() => {
    const gl = window.__game.engine.renderer.getContext();
    return gl.drawingBufferWidth * gl.drawingBufferHeight;
  });
  const usual = await canvas();
  await seconds(page, PARTS.free + 1, fast);
  // Then with the cap, and more pixels in each step.
  for (const times of MORE) {
    await seconds(page, 2, fast);
    expect([await part(page), await page.evaluate(() => window.__game.pace.capped)]).toEqual(['more', true]);
    expect((await canvas()) / usual).toBeCloseTo(times, 1);
    await seconds(page, PARTS.more - 1, fast);
  }
  await seconds(page, PARTS.looks + 2, fast);
  const numbers = page.locator('.numbers');
  await expect(numbers).toBeVisible();
  const value = (label: string) => numbers.locator('dl div', { hasText: label }).locator('dd');
  await expect(value('Frames a second, average')).toHaveText('60.0');
  await expect(value('In the slowest second')).toHaveText(/^(59|60)$/);
  await expect(value('Slowest 1%, longest')).toHaveText('16.7 ms, 17');
  await expect(value('Without the cap')).toHaveText('120 a second');
  await expect(value('Screen, asked in play')).toHaveText('120, 120');
  await expect(value('At 2, 3 times the pixels')).toHaveText('60, 60');
  await expect(value('Size')).toHaveText(/^915×412 at [\d.]+ of 1\.00$/);
  await expect(value('Main thread')).toHaveText(/^[\d.]+ ms, \d+%$/);
  const { play, free } = await page.evaluate(() => ({ play: window.__game.trial!['play'].summary(), free: window.__game.trial!['free'].summary() }));
  expect(play.seconds).toBeCloseTo(PARTS.plays, 0);
  // Not the second in which the canvas is made anew.
  for (const s of await page.evaluate(() => window.__game.trial!['more'].map((m) => m.meter.seconds))) expect(s).toBeCloseTo(PARTS.more, 1);
  await expect(numbers).toContainText(cannot(play, free, { most: 120, idle: 120, play: 120 }, MORE.map((times) => ({ times, fps: 60, cap: 60 }))));
  await expect(numbers).toContainText(play.chip ? 'rough' : 'browser does not say');
  // After it the phone is as it was.
  expect(await page.evaluate(() => [window.__game.pace.capped, window.__game.engine.settings.quality])).toEqual([true, 'auto']);
  await page.evaluate(() => window.__game.engine.render(1, 0, null));
  expect(await canvas()).toBeLessThanOrEqual(usual);
  await page.evaluate(() => document.fullscreenElement && document.exitFullscreen());
  for (const [width, height] of [[915, 412], [915, 340], [740, 360], [667, 375]] as const) {
    await page.setViewportSize({ width, height });
    await page.evaluate(() => window.__frames(1, 16.7));
    // Some phones have a wider font than this machine.
    for (const font of ['', '"DejaVu Sans"']) {
      await page.evaluate((font) => (document.body.style.fontFamily = font), font);
      await page.screenshot({ path: info.outputPath(`${width}${font && '-wide'}.png`) });
      expect.soft(await numbers.evaluate((e) => e.scrollHeight - e.clientHeight), `${width}×${height} ${font}`).toBeLessThanOrEqual(0);
      expect.soft(await audit(page), `${width}×${height} ${font}`).toEqual([]);
    }
    await page.evaluate(() => (document.body.style.fontFamily = ''));
  }
  await page.setViewportSize({ width: 915, height: 412 });
  await page.getByRole('link', { name: `Next: ${TITLES.raid}` }).tap();
  await expect(page.getByRole('heading', { name: TITLES.raid })).toBeVisible();
});

/**
 * A phone with a screen of 120 Hz on which every picture misses one refresh, so that the screen asks 60 times a second while there is something to draw. `known` if it was fast enough in the
 * first seconds for the pace to learn the real rate, and `sleepy` if the screen itself has gone down to 60 by the end.
 */
for (const { name, known, sleepy, says, not } of [
  { name: 'after a quick start', known: true, sleepy: false, says: 'This screen can show 120, but without the cap only 60 came: the phone was too slow for more, so little or nothing is left.', not: /tell nothing|do not tell/ },
  { name: 'from the first picture on', known: false, sleepy: false, says: 'This screen can show 120, but without the cap only 60 came: the phone was too slow for more, so little or nothing is left.', not: /tell nothing|do not tell/ },
  { name: 'and the screen may have slowed down too', known: true, sleepy: true, says: 'This screen can show 120, but at the end it asked for only 60, even with nothing to draw.', not: /tell nothing|too slow for more, so/ },
]) {
  test(`too slow for a screen of 120 Hz, ${name}: the page does not pass it off as a screen of 60`, async ({ page }, info) => {
    test.setTimeout(300_000);
    await countGl(page, false);
    await holdFrames(page);
    await page.goto('/?scene=warden');
    await button(page, 'Start').tap();
    await page.evaluate(([known, sleepy]) => {
      const refresh = 1000 / 120;
      const { trial } = window.__game;
      if (known) window.__frames(240, refresh);
      for (let i = 0; i < 6000 && trial!.part !== 'done'; i++) window.__frames(1, trial!.part === 'looks' && !sleepy ? refresh : trial!.part === 'more' && (!sleepy || trial!['more'].length > 1) ? 3 * refresh : 2 * refresh);
    }, [known, sleepy]);
    const numbers = page.locator('.numbers');
    await expect(numbers).toBeVisible();
    await expect(numbers.locator('dl div', { hasText: 'Without the cap' }).locator('dd')).toHaveText('60 a second');
    // More pixels make it slower still, sooner or later.
    await expect(numbers).toContainText(sleepy
      ? 'With 2 times the pixels of high quality 60 still came, with 3 times only 40, so the graphics chip has some room left.'
      : 'With 2 times the pixels of high quality only 40 came, so there is no room for so many. How much less there is this does not tell.');
    await expect(numbers).toContainText(says);
    await expect(numbers).not.toContainText(not);
    await expect(numbers.locator('dl div', { hasText: 'Screen, asked in play' }).locator('dd')).toHaveText(known ? /^120, 6[01]$/ : '120, 60');
    // These are the longest words that it can have.
    await page.evaluate(() => document.fullscreenElement && document.exitFullscreen());
    for (const [width, height] of [[915, 412], [915, 340], [740, 360], [667, 375]] as const) {
      await page.setViewportSize({ width, height });
      await page.evaluate(() => window.__frames(1, 16.7));
      for (const font of ['', '"DejaVu Sans"']) {
        await page.evaluate((font) => (document.body.style.fontFamily = font), font);
        await page.screenshot({ path: info.outputPath(`${width}${font && '-wide'}.png`) });
        expect.soft(await numbers.evaluate((e) => e.scrollHeight - e.clientHeight), `${width}×${height} ${font}`).toBeLessThanOrEqual(0);
      }
    }
  });
}

test('on a screen of 90 Hz the cap makes 45, and one stop of the phone does not pass for a full graphics chip', async ({ page }) => {
  test.setTimeout(300_000);
  await countGl(page, false);
  await holdFrames(page);
  await page.goto('/?scene=forest');
  await button(page, 'Start').tap();
  await page.evaluate(() => {
    const { trial } = window.__game;
    let n = 0;
    for (let i = 0; i < 9000 && trial!.part !== 'done'; i++) {
      // The longest stop that the playtest phone has had, in the middle of the first step.
      window.__frames(1, trial!.part === 'more' && ++n === 270 ? 284 : 1000 / 90);
    }
  });
  const numbers = page.locator('.numbers');
  await expect(numbers.locator('dl div', { hasText: 'times the pixels' }).locator('dd')).toHaveText(/^4[45], 45$/);
  await expect(numbers).toContainText('With 3 times the pixels of high quality 45 a second still came, so the graphics chip has clear room left.');
});

test('a phone that is turned in the middle begins the minute again, and does not count half of it', async ({ page }) => {
  await countGl(page, false);
  await holdFrames(page);
  await page.goto('/?scene=forest');
  await button(page, 'Start').tap();
  await seconds(page, 20);
  expect(await part(page)).toBe('plays');
  await page.evaluate(() => window.__game.pause());
  await expect(page.getByText('It was broken off')).toBeVisible();
  expect(await page.evaluate(() => [window.__game.pace.capped, window.__game.mode === 'playing'])).toEqual([true, false]);
  // Nothing of the game shines through the card.
  for (const of of ['.hud', '.readout']) await expect(page.locator(of)).toBeHidden();
  await button(page, 'Start').tap();
  await seconds(page, 10);
  await expect(page.locator('.readout')).toBeVisible();
  expect(await page.evaluate(() => window.__game.trial!['play'].seconds)).toBeLessThan(10);
  expect(await part(page)).toBe('plays');
});

test('broken off while more pixels are drawn, the next minute has as many as always', async ({ page }) => {
  await countGl(page, false);
  await holdFrames(page);
  await page.goto('/?scene=forest');
  const width = () => page.evaluate(() => (window.__game.engine.render(1, 0, null), window.__game.engine.renderer.getContext().drawingBufferWidth));
  await button(page, 'Start').tap();
  await seconds(page, 1);
  const usual = await width();
  await page.evaluate(([most, ms]) => {
    for (let i = 0; i < most! && window.__game.trial!.part !== 'more'; i++) window.__frames(1, ms);
  }, [Math.ceil((WHOLE * 1000) / TICK), TICK]);
  await seconds(page, 1);
  expect(await part(page)).toBe('more');
  expect(await width()).toBeGreaterThan(usual * 1.3);
  await page.evaluate(() => window.__game.pause());
  await expect(page.getByText('It was broken off')).toBeVisible();
  await button(page, 'Start').tap();
  await seconds(page, 1);
  expect([await part(page), await width()]).toEqual(['settles', usual]);
});

test('when the browser takes the graphics away in the middle, the page does not speak of a game that waits, and the minute can begin again', async ({ page }) => {
  await countGl(page, false);
  await holdFrames(page);
  await page.goto('/?scene=forest');
  await button(page, 'Start').tap();
  await seconds(page, 9);
  await page.evaluate(() => {
    window.__loss = window.__game.engine.renderer.getContext().getExtension('WEBGL_lose_context')!;
    window.__loss.loseContext();
  });
  const gone = page.locator('.page:not([hidden])', { hasText: 'The picture is gone' });
  await expect(gone).toContainText('A minute that was not over has to be started again.');
  await expect(gone).not.toContainText('Your game');
  await page.evaluate(() => window.__loss.restoreContext());
  await pictureBack(page);
  await expect(page.getByText('It was broken off')).toBeVisible();
  await button(page, 'Start').tap();
  await seconds(page, 5);
  expect(await part(page)).toBe('plays');
});

test('the pause page leads to the scenes, and the game is saved on the way', async ({ page }) => {
  await countGl(page, false);
  await holdFrames(page);
  await page.goto('/');
  await button(page, 'Play').tap();
  await seconds(page, 2);
  await page.evaluate(() => window.__game.pause());
  // What a browser sends after a tap that has opened this page, if the thumb was where the button is now.
  await button(page, 'Measure this phone').dispatchEvent('click', { detail: 1 });
  await seconds(page, 1);
  expect(new URL(page.url()).search).toBe('');
  await button(page, 'Measure this phone').tap();
  await expect(page.getByRole('heading', { name: 'Three scenes to measure this phone with' })).toBeVisible();
  // No game is built behind a list.
  expect(await page.evaluate(() => '__game' in window)).toBe(false);
  await page.getByRole('link', { name: 'To the game' }).tap();
  await expect(button(page, 'Continue')).toBeVisible();
});
