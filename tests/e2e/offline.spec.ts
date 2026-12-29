import { expect as strict, test as base, type BrowserContext, type Page } from '@playwright/test';
import { audit } from '../helpers/audit.ts';
import { countGl, gameThere, holdFrames, ON_ISLAND, type TestWindow } from '../helpers/page.ts';
import type { Backup } from '../../src/platform/backup.ts';
import { pack, unpack } from '../../src/platform/backupBody.ts';
import type { Saved } from '../../src/sim/save.ts';
import { backupServer, newerCopy } from '../helpers/backupServer.ts';
import { Site } from '../helpers/site.ts';

declare const window: Window & TestWindow & { __version: string; __same: boolean; __hidden: boolean; __offered: boolean; __changed: boolean; __told: number; __registered: boolean; __go(): void; __game: { backup: Backup; showNewer(): void; saves: { trouble: string | null }; sound: { ctx: AudioContext } } };

const expect = strict.configure({ timeout: 20_000 });
/** Each test has a server of its own, whose first version is called A. */
const test = base.extend<{ site: Site }>({
  site: async ({}, use) => {
    const site = await Site.open('A');
    await use(site);
    site.close();
  },
});

test.use({ ...ON_ISLAND, serviceWorkers: 'allow' });

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const version = (page: Page) => page.evaluate(() => window.__version);
const state = (page: Page) => page.evaluate(() => JSON.stringify(window.__game.sim.state));
const tick = (page: Page) => page.evaluate(() => window.__game.sim.state.tick);
const frames = (page: Page, n: number) => page.evaluate((n) => window.__frames(n), n);
/** Looks for a new version, as the page itself does when somebody comes back to it. */
const update = (page: Page) => page.evaluate(async () => void (await (await navigator.serviceWorker.getRegistration())!.update()));
const stores = (page: Page) => page.evaluate(() => caches.keys());
/** The start page and the script of every version that is stored whole. */
const stored = (page: Page) =>
  page.evaluate(async () => {
    const out: string[] = [];
    for (const name of await caches.keys()) {
      // Not `caches.open`: it would bring back, empty, a store that the worker has just taken away.
      const find = (path: string) => caches.match(path, { cacheName: name });
      const html = await (await find('/'))?.text();
      const script = /\/assets\/[^"]+\.js/.exec(html ?? '')?.[0];
      out.push(script && (await find(script)) ? /index-(.*)\.js/.exec(script)![1]! : 'half');
    }
    return out.sort();
  });

/** Nothing is drawn, and the test says when a frame happens. Returns what the page complained about. */
async function prepare(page: Page): Promise<string[]> {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await countGl(page, false);
  await holdFrames(page);
  return errors;
}

/** Opens the game, and waits until it is stored as well. */
async function visit(page: Page, site: Site): Promise<void> {
  await page.goto(site.url);
  await expect.poll(() => page.evaluate(() => navigator.serviceWorker.controller?.state)).toBe('activated');
}

/** The connection is gone, for the page and for the worker, whatever the browser under test makes of being offline. */
async function cutOff(context: BrowserContext, site: Site, on = true): Promise<void> {
  await context.setOffline(on);
  if (on) site.faults.set('*', 'refuse');
  else site.faults.clear();
}

const hide = (page: Page, hidden: boolean) =>
  page.evaluate((hidden) => {
    window.__hidden = hidden;
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => window.__hidden });
    document.dispatchEvent(new Event('visibilitychange'));
  }, hidden);

/** Walks until the player is somewhere else. */
async function walk(page: Page): Promise<void> {
  const place = () => page.evaluate(() => [window.__game.sim.state.player.x, window.__game.sim.state.player.y] as const);
  const [x, y] = await place();
  for (const key of ['w', 'a', 's', 'd']) {
    await page.keyboard.down(key);
    await frames(page, 20);
    await page.keyboard.up(key);
    const [a, b] = await place();
    if (Math.hypot(a - x, b - y) > 0.5) return;
  }
  throw new Error('The player did not move.');
}

/** Whether the page gets a script from the worker, without a connection. The browser's own store has it as well, and would hide that the worker does not. */
const has = (page: Page, name: string) => page.evaluate((name) => fetch(`/assets/index-${name}.js`, { cache: 'reload' }).then((r) => r.ok, () => false), name);

test('after one visit the game starts, plays, saves and goes on without a connection', async ({ page, context, site }) => {
  const errors = await prepare(page);
  await visit(page, site);
  await cutOff(context, site);
  const before = site.asked.length;

  await page.reload();
  await button(page, 'Play').tap();
  await expect(page.getByRole('meter', { name: 'Health' })).toBeVisible();
  await walk(page);
  await hide(page, true);
  const kept = await state(page);

  await page.reload();
  await expect(page.getByRole('heading', { name: 'Paused' })).toBeVisible();
  expect(await state(page)).toBe(kept);
  await button(page, 'Continue').tap();
  const from = await tick(page);
  await frames(page, 30);
  expect(await tick(page)).toBeGreaterThan(from);
  expect(await page.evaluate(() => window.__game.saves.trouble)).toBeNull();

  // Sound stops while nobody looks, and the tap to go on brings it back.
  const sound = () => page.evaluate(() => window.__game.sound.ctx.state);
  await expect.poll(sound).toBe('running');
  await hide(page, true);
  await expect.poll(sound).toBe('suspended');
  await hide(page, false);
  await button(page, 'Resume').tap();
  await expect.poll(sound).toBe('running');
  // With words after the address, too.
  await page.goto(`${site.url}/?from=home`);
  await expect(button(page, 'Continue')).toBeVisible();
  expect(errors).toEqual([]);
  // None of the game was asked for. Only the browser itself looks for a new worker.
  expect(site.asked.slice(before).filter((a) => a !== 'GET /sw.js')).toEqual([]);
});

test('a new version leaves the running game alone, and the next start has it', async ({ page, context, site }) => {
  const errors = await prepare(page);
  await visit(page, site);
  await button(page, 'Play').tap();
  await walk(page);
  await page.evaluate(() => (window.__same = true));

  site.publish('B');
  await update(page);
  await expect.poll(() => stored(page)).toEqual(['A', 'B']);
  await expect.poll(() => page.evaluate(async () => (await navigator.serviceWorker.getRegistration())!.installing)).toBeNull();
  await cutOff(context, site);

  // Same page, same version, still in play, and what belongs to it is still there. Nothing is said about it now.
  const from = await tick(page);
  await walk(page);
  expect(await tick(page)).toBeGreaterThan(from);
  expect(await page.evaluate(() => [window.__same, window.__version, window.__game.mode])).toEqual([true, 'A', 'playing']);
  expect(await has(page, 'A')).toBe(true);
  await expect(page.locator('.news')).toHaveCount(0);

  await page.evaluate(() => window.__game.pause());
  await expect(page.locator('.news')).toBeVisible();
  const kept = await state(page);
  await page.reload();
  expect(await version(page)).toBe('B');
  await expect(page.getByRole('heading', { name: 'Paused' })).toBeVisible();
  expect(await state(page)).toBe(kept);
  await expect(page.locator('.news')).toHaveCount(0);
  // Nobody needs the old one now.
  await expect.poll(() => stored(page)).toEqual(['B']);
  expect(errors).toEqual([]);
});

test('a game that comes back after days looks for a new version, says so, and does not change', async ({ page, site }) => {
  await prepare(page);
  await visit(page, site);
  await button(page, 'Play').tap();
  await hide(page, true);
  site.publish('B');
  await hide(page, false);
  await expect(page.locator('.news')).toBeVisible();
  const place = await button(page, 'Resume').boundingBox();
  await page.evaluate(() => document.querySelector('.news')!.remove());
  // It has not moved what a thumb was going for.
  expect(await button(page, 'Resume').boundingBox()).toEqual(place);
  expect(await version(page)).toBe('A');
  await button(page, 'Resume').tap();
  await walk(page);
});

test('a page that went past the worker, as after a hard reload, hears about a new version, but not about its own', async ({ page, site }) => {
  await prepare(page);
  await visit(page, site);
  await button(page, 'Play').tap();
  await hide(page, true);
  const cdp = await page.context().newCDPSession(page);
  const pastWorker = () => Promise.all([page.waitForEvent('load'), cdp.send('Page.reload', { ignoreCache: true })]);
  await pastWorker();
  expect(await page.evaluate(() => navigator.serviceWorker.controller)).toBeNull();
  await expect(button(page, 'Continue')).toBeVisible();
  site.publish('B');
  await update(page);
  await expect(page.locator('.news')).toBeVisible();
  expect(await version(page)).toBe('A');

  // The other way round: the page has the new version before its worker does.
  site.publish('C');
  await pastWorker();
  expect(await version(page)).toBe('C');
  await expect(button(page, 'Continue')).toBeVisible();
  await update(page);
  await expect.poll(() => page.evaluate(() => navigator.serviceWorker.controller?.state)).toBe('activated');
  // By then the page has the answer to the same question.
  await page.evaluate(() => fetch('/').then((r) => r.text()));
  await expect(page.locator('.news')).toHaveCount(0);
});

test.describe('while the game is still being built', () => {
  /** The page has its title and its code, but the game is not there before `go`. */
  async function building(page: Page): Promise<() => Promise<void>> {
    await page.addInitScript(() => {
      const real = window.requestAnimationFrame.bind(window);
      let waiting: FrameRequestCallback[] | null = [];
      // The first piece waits until the title has been painted.
      window.requestAnimationFrame = (f) => (waiting ? waiting.push(f) : real(f));
      window.__go = () => {
        for (const f of waiting ?? []) real(f);
        waiting = null;
      };
    });
    await countGl(page, false);
    await holdFrames(page, false);
    return async () => {
      expect(await page.evaluate(() => '__game' in window), 'the game was there before all this').toBe(false);
      await page.evaluate(() => window.__go());
      await gameThere(page);
    };
  }

  test('an offer to install the game that comes as soon as the page has loaded does not lie over the title', async ({ page, site }) => {
    const go = await building(page);
    await page.addInitScript(() => window.addEventListener('load', () => (window.__offered = window.dispatchEvent(new Event('beforeinstallprompt', { cancelable: true })))));
    await page.goto(site.url);
    await expect.poll(() => page.evaluate(() => window.__offered)).toBe(false);
    await go();
  });

  /** Another tab has stored the game before. */
  async function storedBefore(context: BrowserContext, site: Site): Promise<Page> {
    const before = await context.newPage();
    await prepare(before);
    await visit(before, site);
    await before.close();
    return context.newPage();
  }

  test('a new version that takes over is told on the pause page', async ({ context, site }) => {
    const page = await storedBefore(context, site);
    const go = await building(page);
    await page.addInitScript(() => navigator.serviceWorker.addEventListener('controllerchange', () => (window.__changed = true)));
    await page.goto(site.url, { waitUntil: 'commit' });
    await expect(button(page, 'Play')).toBeVisible();
    site.publish('B');
    await update(page);
    await expect.poll(() => page.evaluate(() => window.__changed)).toBe(true);
    // By then the page has the answer to the same question.
    await page.evaluate(() => fetch('/').then((r) => r.text()));
    await go();
    expect(await version(page)).toBe('A');
    await button(page, 'Play').tap();
    await page.evaluate(() => window.__game.pause());
    await expect(page.locator('.news')).toBeVisible();
  });

  test('the old worker is left alone while a new version is on its way in, so that nothing holds that one back', async ({ context, site }) => {
    const page = await storedBefore(context, site);
    const go = await building(page);
    await page.addInitScript(() => {
      window.__told = 0;
      const post = ServiceWorker.prototype.postMessage as (what: unknown) => void;
      ServiceWorker.prototype.postMessage = function (this: ServiceWorker, what: unknown) {
        window.__told++;
        post.call(this, what);
      };
      const register = navigator.serviceWorker.register.bind(navigator.serviceWorker);
      navigator.serviceWorker.register = async (...a) => {
        const r = await register(...a);
        // By then the page has had its turn.
        setTimeout(() => (window.__registered = true));
        return r;
      };
    });
    await page.goto(site.url);
    await expect(button(page, 'Play')).toBeVisible();
    site.publish('B');
    let release = () => {};
    site.holds.set('/icon-512.png', new Promise((done) => (release = done)));
    await update(page);
    await go();
    expect(await page.evaluate(async () => (await navigator.serviceWorker.getRegistration())!.installing?.state)).toBe('installing');
    release();
    await expect.poll(() => page.evaluate(() => window.__registered)).toBe(true);
    expect(await page.evaluate(() => window.__told)).toBe(0);
    await button(page, 'Play').tap();
    await page.evaluate(() => window.__game.pause());
    await expect(page.locator('.news')).toBeVisible();
  });
});

test('a note takes the place of the line about a new version, which comes back after it', async ({ page, site }) => {
  await prepare(page);
  await visit(page, site);
  await button(page, 'Play').tap();
  site.publish('B');
  await page.evaluate(() => window.__game.pause());
  await hide(page, true);
  await hide(page, false);
  await expect(page.locator('.news')).toBeVisible();
  const trouble = (t: string | null) =>
    page.evaluate((t) => {
      window.__game.saves.trouble = t;
      window.__frames(1);
    }, t);
  await trouble('full');
  await expect(page.locator('.note')).toBeVisible();
  await expect(page.locator('.news')).toHaveCount(0);
  await trouble(null);
  await expect(page.locator('.note')).toHaveCount(0);
  await expect(page.locator('.news')).toBeVisible();
});

test('two tabs with different versions do not get in each other’s way', async ({ page: one, context, site }) => {
  const errors = await prepare(one);
  await visit(one, site);
  await button(one, 'Play').tap();
  await one.evaluate(() => (window.__same = true));

  site.publish('B');
  const two = await context.newPage();
  errors.push(...(await prepare(two)));
  await two.goto(site.url);
  // Whole, although B is what is online.
  expect(await version(two)).toBe('A');
  await expect.poll(() => stored(two)).toEqual(['A', 'B']);
  await expect.poll(async () => {
    await two.reload();
    return version(two);
  }).toBe('B');
  await cutOff(context, site);

  // The second goes on with the game. The first says so, as always, and can take it back.
  await button(two, 'Continue').tap();
  await walk(two);
  await expect(one.getByRole('heading', { name: 'Playing somewhere else' })).toBeVisible();
  await two.evaluate(() => window.__game.pause());
  const kept = await state(two);
  await button(one, 'Play here').tap();
  await expect(button(one, 'Continue')).toBeVisible();
  // The other game stands elsewhere, and what is seen there is built first.
  await gameThere(one);
  await button(one, 'Continue').tap();
  expect(await one.evaluate(() => [window.__same, window.__version, window.__game.mode])).toEqual([true, 'A', 'playing']);
  expect(await state(one)).toBe(kept);
  await walk(one);
  // B has started, and has seen that somebody still needs A.
  expect(await has(one, 'A')).toBe(true);
  expect(await stored(one)).toEqual(['A', 'B']);

  await two.close();
  await one.reload();
  expect(await version(one)).toBe('B');
  await expect.poll(() => stored(one)).toEqual(['B']);
  expect(errors).toEqual([]);
});

test.describe('a new version that does not come in whole leaves the old one as it is', () => {
  /** What goes wrong, and what puts it right. */
  const troubles: Record<string, (site: Site, page: Page) => Promise<() => Promise<unknown>>> = {
    'a file is refused': async (site) => {
      site.publish('B');
      site.faults.set('/icon-512.png', 'refuse');
      return async () => site.faults.clear();
    },
    'the connection breaks in the middle of the script': async (site) => {
      site.publish('B');
      site.faults.set('/assets/index-B.js', 'cut');
      return async () => site.faults.clear();
    },
    'the server still has the old start page': async (site) => {
      site.publish('B', { '/index.html': 'A' });
      return async () => site.publish('B');
    },
    'the phone is full': async (site, page) => {
      const cdp = await page.context().newCDPSession(page);
      site.publish('B');
      await cdp.send('Storage.overrideQuotaForOrigin', { origin: site.url, quotaSize: 1000 });
      return () => cdp.send('Storage.overrideQuotaForOrigin', { origin: site.url });
    },
  };
  for (const [what, start] of Object.entries(troubles)) {
    test(what, async ({ page, context, site }) => {
      const errors = await prepare(page);
      await visit(page, site);
      const repair = await start(site, page);
      const end = await page.evaluate(async () => {
        const r = (await navigator.serviceWorker.getRegistration())!;
        const state = new Promise<string>((done) =>
          r.addEventListener('updatefound', () => {
            const worker = r.installing;
            // It can be over before anybody hears of it.
            if (!worker || worker.state === 'redundant') return done('redundant');
            worker.onstatechange = () => /redundant|activated/.test(worker.state) && done(worker.state);
          }),
        );
        await Promise.allSettled([r.update()]);
        return state;
      });
      expect(end).toBe('redundant');
      expect(await stored(page)).toEqual(['A']);

      await context.setOffline(true);
      await page.reload();
      expect(await version(page)).toBe('A');
      await button(page, 'Play').tap();
      await walk(page);

      await context.setOffline(false);
      await repair();
      await page.reload();
      await expect.poll(() => stored(page)).toContain('B');
      await expect.poll(async () => {
        await page.reload();
        return version(page);
      }).toBe('B');
      expect(errors).toEqual([]);
    });
  }
});

test('a first visit that is cut off in the middle does no harm, and the next one stores the game', async ({ page, context, site }) => {
  const errors = await prepare(page);
  // Not even the game itself comes in.
  site.faults.set('/assets/index-A.js', 'cut');
  await page.goto(site.url);
  expect(await version(page)).toBeUndefined();
  await expect(page.locator('.title')).toContainText('The game could not be loaded.');
  expect(await audit(page)).toEqual([]);
  // It does, but the rest of what is to be stored does not.
  site.faults.clear();
  site.faults.set('/icon-512.png', 'cut');
  // Play opens the page again.
  await button(page, 'Play').tap();
  await expect(page.locator('.title .note')).toHaveCount(0);
  await gameThere(page);
  await button(page, 'Play').tap();
  await expect.poll(() => site.asked).toContain('GET /icon-512.png');
  await expect.poll(() => page.evaluate(async () => (await navigator.serviceWorker.getRegistration()) === undefined)).toBe(true);
  await walk(page);
  expect(await stores(page)).toEqual([]);
  await expect(page.locator(':is(.note, .news, .page):visible')).toHaveCount(0);
  await hide(page, true);

  site.faults.clear();
  await visit(page, site);
  await cutOff(context, site);
  await page.reload();
  await button(page, 'Continue').tap();
  await walk(page);
  expect(errors).toEqual([]);
});

const WITHOUT: Record<string, () => void> = {
  'there are no service workers': () => delete (Navigator.prototype as { serviceWorker?: unknown }).serviceWorker,
  'the browser refuses the worker': () => (ServiceWorkerContainer.prototype.register = () => Promise.reject(new DOMException('no', 'SecurityError'))),
  'asking for them fails': () =>
    void Object.defineProperty(Navigator.prototype, 'serviceWorker', {
      get() {
        throw new DOMException('no', 'SecurityError');
      },
    }),
};
for (const [what, take] of Object.entries(WITHOUT)) {
  test(`where ${what}, the game simply plays online`, async ({ page, site }) => {
    const errors = await prepare(page);
    await page.addInitScript(take);
    await page.goto(site.url);
    await button(page, 'Play').tap();
    await walk(page);
    await expect(page.locator(':is(.note, .news, .page):visible')).toHaveCount(0);
    await hide(page, true);
    await hide(page, false);
    // The page that asks for a newer version has to work without them too.
    await page.evaluate(() => window.__game.showNewer());
    site.publish('B');
    await button(page, 'Reload').tap();
    await expect.poll(() => version(page).catch(() => '')).toBe('B');
    expect(errors).toEqual([]);
  });
}

test('an old version that finds a newer game gets the new version with one press', async ({ page, site }) => {
  await prepare(page);
  await visit(page, site);
  site.publish('B');
  await page.evaluate(() => window.__game.showNewer());
  await button(page, 'Reload').tap();
  await expect.poll(() => version(page).catch(() => '')).toBe('B');
});

test('the worker keeps out of /api/ and of everything that is not part of the game', async ({ page, context, site }) => {
  await prepare(page);
  await visit(page, site);
  const ask = (path: string, method = 'GET') => page.evaluate(([path, method]) => fetch(path!, { method: method! }).then((r) => r.text(), () => 'failed'), [path, method]);
  const first = await ask('/api/health');
  expect(await ask('/api/health')).not.toBe(first);
  expect(site.asked.filter((a) => a === 'GET /api/health')).toHaveLength(2);
  const byWorker = async (path: string) => {
    const [answer] = await Promise.all([page.waitForResponse((r) => new URL(r.url()).pathname === path), ask(path)]);
    return answer.fromServiceWorker();
  };
  expect(await byWorker('/api/health')).toBe(false);
  expect(await byWorker('/assets/index-A.js')).toBe(true);
  await ask('/', 'POST');
  expect(site.asked).toContain('POST /');
  await context.setOffline(true);
  expect(await ask('/api/health')).toBe('failed');
  expect(await page.evaluate(async () => (await Promise.all((await caches.keys()).map(async (k) => (await (await caches.open(k)).keys()).map((r) => new URL(r.url).pathname)))).flat())).not.toContain('/api/health');
});

test.describe('the backup', () => {
  const said = (page: Page) => page.locator('.page').getByRole('status');
  const pause = (page: Page) => page.evaluate(() => window.__game.pause());
  const api = (site: Site) => site.asked.filter((a) => a.includes('/api/'));
  const kept = async (site: Site) => JSON.parse((await unpack(site.backup!.rows()[0]!.data as Uint8Array<ArrayBuffer>))!) as Saved;
  /** Puts the last try this long into the past. */
  const wait = (page: Page, ms: number) =>
    page.evaluate((ms) => {
      const key = 'still-transmitting/backup';
      const link = JSON.parse(localStorage.getItem(key)!) as { tried: number };
      localStorage.setItem(key, JSON.stringify({ ...link, tried: Date.now() - ms }));
    }, ms);
  const AWAY = 'The backup cannot be reached right now. Try again later.';

  /** A quiet game that is paused, on a phone that has the whole game stored. */
  async function start(page: Page, site: Site): Promise<string[]> {
    const errors = await prepare(page);
    site.backup = backupServer();
    await visit(page, site);
    await button(page, 'Play').tap();
    await page.evaluate(() => Object.assign(window.__game.sim.state, { kept: [], visits: null }));
    await frames(page, 5);
    await pause(page);
    return errors;
  }
  async function turnOn(page: Page): Promise<string> {
    await button(page, 'Backup').tap();
    await button(page, 'Turn on').tap();
    await expect(said(page)).toHaveText('Your game has a copy now. Write the code down.');
    return (await page.locator('.code').textContent())!;
  }

  test('asks the server for nothing before the player turns it on, and then goes past the worker, which stores none of it', async ({ page, context, site }) => {
    const errors = await start(page, site);
    // Everything that makes a copy once it is on, and all of its pages.
    await button(page, 'Resume').tap();
    await page.evaluate(() => (window.__game as unknown as { react(e: unknown[]): void }).react([{ type: 'woke', by: 'dawn', night: { fires: 0, meat: 0, hares: 0, water: 0 } }]));
    await button(page, 'Get up').tap();
    await hide(page, true);
    await hide(page, false);
    await button(page, 'Backup').tap();
    await button(page, 'Load a game').tap();
    await button(page, 'Back').tap();
    await page.reload();
    await button(page, 'Continue').tap();
    await pause(page);
    expect(api(site)).toEqual([]);

    const byWorker: boolean[] = [];
    page.on('response', (r) => r.url().includes('/api/') && byWorker.push(r.fromServiceWorker()));
    const code = await turnOn(page);
    // The same twice, or an answer that somebody has kept would not show.
    for (let i = 0; i < 2; i++) {
      await button(page, 'Load a game').tap();
      await button(page, 'Load').tap();
      await button(page, 'Cancel').tap();
      await button(page, 'Back').tap();
    }
    expect(api(site)).toEqual(['PUT', 'GET', 'GET'].map((m) => `${m} /api/backup`));
    expect(byWorker).toEqual([false, false, false]);

    // The copy exists, but nobody on this phone may answer for the server.
    await cutOff(context, site);
    await button(page, 'Load a game').tap();
    await button(page, 'Load').tap();
    await expect(said(page)).toHaveText(AWAY);
    await button(page, 'Back').tap();
    await button(page, 'Back up now').tap();
    await expect(said(page)).toHaveText(`${AWAY} Your game is safe on this phone.`);
    await button(page, 'Forget code').tap();
    await button(page, 'Delete copy too').tap();
    await expect(said(page)).toHaveText(AWAY);
    expect(api(site)).toHaveLength(3);
    expect(site.backup!.rows()).toHaveLength(1);

    const stored = await page.evaluate(async () => {
      const out: string[] = [];
      for (const name of await caches.keys())
        for (const q of await (await caches.open(name)).keys()) out.push(q.url, ...[...q.headers].flat());
      return out;
    });
    expect(stored.length).toBeGreaterThan(5);
    expect(stored.filter((s) => s.includes('/api/') || s.includes(code.replaceAll('-', '')))).toEqual([]);
    expect(errors).toEqual([]);
  });

  test('waits while there is no connection, and renews itself on a pause soon after there is one again', async ({ page, context, site }) => {
    const errors = await start(page, site);
    await turnOn(page);
    const first = (await kept(site)).sum;
    await button(page, 'Back').tap();
    await cutOff(context, site);
    await wait(page, 301_000);
    await button(page, 'Resume').tap();
    await walk(page);
    await pause(page);
    await expect.poll(() => page.evaluate(() => window.__game.backup.link!.failed)).toBe('away');
    // Not a word on the pause page: nothing is lost.
    await expect(page.locator('.note')).toHaveCount(0);
    await button(page, 'Backup').tap();
    await expect(said(page)).toContainText(`The last try failed. ${AWAY}`);

    // Closed, and opened again from what is on the phone.
    await page.reload();
    await button(page, 'Continue').tap();
    await walk(page);
    await cutOff(context, site, false);
    // No try at every pause.
    await pause(page);
    await button(page, 'Resume').tap();
    await frames(page, 5);
    expect(api(site)).toHaveLength(1);
    expect((await kept(site)).sum).toBe(first);
    // A minute after the one that failed.
    await wait(page, 61_000);
    await pause(page);
    await expect.poll(async () => (await kept(site)).text).toBe(await state(page));
    await button(page, 'Backup').tap();
    await expect(said(page)).toHaveText('Last copy: just now. It is renewed after sleep and when you pause.');
    expect(api(site)).toHaveLength(2);
    expect(errors).toEqual([]);
  });

  test('a copy from a newer version offers the way to that version, which a plain reload is not', async ({ page, site }) => {
    const errors = await start(page, site);
    const code = await turnOn(page);
    const good = site.backup!.rows()[0]!.data;
    const put = (data: Uint8Array) => site.backup!.db.prepare('UPDATE backups SET data = ?').run(data);
    put(await pack(newerCopy()));
    const there = await state(page);
    const load = async () => {
      await button(page, 'Load a game').tap();
      await button(page, 'Load').tap();
    };
    await load();
    await expect(said(page)).toContainText('from a newer version of the game. It is safe. Reload');
    // Back leads to the code as it was typed.
    await button(page, 'Back').tap();
    await expect(page.getByLabel('Type your recovery code')).toHaveValue(code);

    // Whoever plays on without saving is told what a reload costs.
    await page.evaluate(() => (window.__game.saves.trouble = 'blocked'));
    await button(page, 'Load').tap();
    await expect(page.getByText('Your present game is not being saved. If you reload, it is gone.')).toBeVisible();
    await button(page, 'Back').tap();
    await page.evaluate(() => (window.__game.saves.trouble = null));
    await button(page, 'Load').tap();
    await expect(page.getByText('Your present game is not being saved.')).toHaveCount(0);

    site.publish('B');
    await button(page, 'Reload').tap();
    await expect.poll(() => version(page).catch(() => '')).toBe('B');
    // The page opened itself again.
    await gameThere(page);
    await expect(button(page, 'Continue')).toBeVisible();
    expect(await state(page)).toBe(there);
    // This one can read it.
    put(good);
    await button(page, 'Backup').tap();
    await load();
    await button(page, 'Load it').tap();
    await expect(button(page, 'Continue')).toBeVisible();
    expect(await state(page)).toBe(there);
    expect(errors).toEqual([]);
  });
});

test('the browser finds nothing that would keep the game from being installed', async ({ page, site }) => {
  await prepare(page);
  await visit(page, site);
  const cdp = await page.context().newCDPSession(page);
  const { errors, data } = await cdp.send('Page.getAppManifest');
  expect(errors).toEqual([]);
  expect((await cdp.send('Page.getInstallabilityErrors')).installabilityErrors).toEqual([]);
  const manifest = JSON.parse(data!) as { icons: { src: string; sizes: string; purpose: string }[] };
  expect(manifest).toMatchObject({ display: 'fullscreen', display_override: ['fullscreen', 'standalone'], orientation: 'landscape', start_url: '/' });
  // An iPhone goes by these.
  expect(Object.fromEntries(await page.locator('meta[name*=web-app]').evaluateAll((all) => all.map((e) => [e.getAttribute('name'), e.getAttribute('content')])))).toMatchObject({
    'apple-mobile-web-app-capable': 'yes',
    'apple-mobile-web-app-status-bar-style': 'black-translucent',
    'apple-mobile-web-app-title': 'Transmitting',
  });
  const touch = (await page.locator('link[rel=apple-touch-icon]').getAttribute('href'))!;
  for (const { src, sizes } of [...manifest.icons, { src: touch, sizes: '180x180' }]) {
    const size = await page.evaluate(async (src) => {
      const map = await createImageBitmap(await (await fetch(src)).blob());
      return `${map.width}x${map.height}`;
    }, src);
    expect(size, src).toBe(sizes);
  }
  expect(manifest.icons.map((i) => `${i.sizes} ${i.purpose}`)).toEqual(expect.arrayContaining(['192x192 any', '512x512 any', '512x512 maskable']));
  // The offer to install is the browser's to make when asked, never over the game.
  expect(await page.evaluate(() => !window.dispatchEvent(new Event('beforeinstallprompt', { cancelable: true })))).toBe(true);
});
