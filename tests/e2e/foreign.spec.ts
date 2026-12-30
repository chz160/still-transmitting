import { expect as strict, test as base, type BrowserContext, type Page } from '@playwright/test';
import { audit } from '../helpers/audit.ts';
import { countGl, ON_ISLAND, withoutScenes } from '../helpers/page.ts';
import { Foreign, Site } from '../helpers/site.ts';

/*
 * The start page is not always as it was built. Cloudflare writes a script for its statistics into the live one, and ad blockers, some browsers and some home networks refuse that.
 * The game does not need it, so nobody may notice. Nothing here asks for `__game`, so that this also runs on the build that players get (`npm run build`).
 */

declare const window: Window & { __troubles: string[]; __game?: { engine: { finish(): void } } };

const expect = strict.configure({ timeout: 30_000 });
const test = base.extend<{ site: Site; foreign: Foreign }>({
  site: async ({ context }, use) => {
    const site = await Site.open('A');
    await withoutScenes(context);
    await use(site);
    site.close();
  },
  foreign: async ({}, use) => {
    const foreign = await Foreign.open();
    await use(foreign);
    foreign.close();
  },
});
test.use({ ...ON_ISLAND, serviceWorkers: 'allow' });

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const health = (page: Page) => page.getByRole('meter', { name: 'Health' });
const troubles = (page: Page) => page.evaluate(() => window.__troubles);
const SCRIPT = '/assets/index-A.js';

/** Nothing is drawn, so that a slow machine has time for the rest. Notes whatever goes wrong on the page. */
async function prepare(page: Page): Promise<void> {
  await countGl(page, false);
  await page.addInitScript(() => {
    window.__troubles = [];
    window.addEventListener('error', (e: Event) => window.__troubles.push(e instanceof ErrorEvent ? e.message : (e.target as Element).tagName), true);
  });
}

/** Until the game has taken over the title, or that says why not. The page may have come only in part, without the title. */
async function there(page: Page): Promise<void> {
  await page.waitForFunction(() => document.querySelector('.hud') !== null || ('early' in window && window.early.failed), null, { polling: 50 });
  // What is left to build would come by itself, in more frames than a slow machine has.
  await page.evaluate(() => window.__game?.engine.finish());
}

/** The world is on the screen, and nothing lies over it. */
async function played(page: Page): Promise<void> {
  await expect(health(page)).toBeVisible();
  await expect(page.locator('.page:visible')).toHaveCount(0);
}

const stored = (page: Page) => expect.poll(() => page.evaluate(() => navigator.serviceWorker.controller?.state)).toBe('activated');

/** The connection is gone, for the page and for the worker. */
async function cutOff(context: BrowserContext, site: Site): Promise<void> {
  await context.setOffline(true);
  site.faults.set('*', 'refuse');
}

/** What is added to the page, and what goes wrong with it as the page sees it. */
const ADDED: Record<string, { html: (f: Foreign) => string; says: string[] }> = {
  'a script that is refused at once': { html: (f) => f.script('refused', 'script', true), says: ['SCRIPT'] },
  'a script that was changed on its way': { html: (f) => f.script('is not what was expected', 'script', true), says: ['SCRIPT'] },
  'a script that throws': { html: (f) => f.script('comes', 'thrower', true), says: ['Uncaught Error: not ours'] },
  'a script that throws and stands in the page itself': { html: () => `<script>${Foreign.BODIES.thrower}</script>`, says: ['Uncaught Error: not ours'] },
  'a script with the address of the game that is not there': { html: () => '<script src="/cdn-cgi/scripts/email-decode.min.js"></script>', says: ['SCRIPT'] },
  'a style sheet and a picture that are refused': {
    html: (f) => `<link rel="stylesheet" href="${f.address('style', 'refused')}"><img src="${f.address('script', 'refused')}" alt="" hidden>`,
    says: ['IMG', 'LINK'],
  },
};

for (const [what, { html, says }] of Object.entries(ADDED)) {
  test(`does not keep anybody from the game: ${what}`, async ({ page, site, foreign }) => {
    await prepare(page);
    site.added = html(foreign);
    let go = () => {};
    site.holds.set(SCRIPT, new Promise((done) => (go = done)));
    await page.goto(site.url, { waitUntil: 'commit' });
    await button(page, 'Play').tap();
    // It happens while the game is still on its way.
    await expect.poll(async () => (await troubles(page)).sort()).toEqual(says);
    await expect(button(page, 'Starting…')).toBeVisible();
    go();
    await there(page);
    await played(page);
    expect((await troubles(page)).sort()).toEqual(says);
  });
}

for (const fate of ['refused', 'never answers', 'comes'] as const) {
  test(`the game is played, kept on the phone and played without a connection, with a script of others that ${fate === 'refused' ? 'is refused' : fate}`, async ({ page, context, site, foreign }) => {
    await prepare(page);
    site.added = foreign.script(fate);
    // One that never answers keeps the page from ever being loaded, as the browser sees it.
    await page.goto(site.url, { waitUntil: 'commit' });
    await there(page);
    await expect(button(page, 'Play')).toBeVisible();
    await expect(page.locator('.title .note')).toHaveCount(0);
    await button(page, 'Play').tap();
    await played(page);
    expect(await page.evaluate(() => document.readyState)).toBe(fate === 'never answers' ? 'interactive' : 'complete');
    expect(foreign.asked).toEqual([`script ${fate}`]);
    await stored(page);

    // From here on the page comes from the phone, as it was built.
    for (const offline of [false, true]) {
      if (offline) await cutOff(context, site);
      await page.reload();
      expect(await page.locator('script[data-cf-beacon]').count()).toBe(0);
      await there(page);
      await button(page, 'Continue').tap();
      await played(page);
    }
    expect(foreign.asked).toEqual([`script ${fate}`]);
  });
}

test('what others bring into the page while the game is played disturbs nobody', async ({ page, site, foreign }) => {
  await prepare(page);
  await page.goto(site.url);
  await there(page);
  await button(page, 'Play').tap();
  await played(page);
  await page.evaluate((from) => {
    for (const src of from) document.body.append(Object.assign(document.createElement('script'), { src }));
    document.head.append(Object.assign(document.createElement('link'), { rel: 'stylesheet', href: from[0] }));
  }, [foreign.address('script', 'refused'), foreign.address('thrower', 'comes'), '/cdn-cgi/scripts/email-decode.min.js']);
  await expect.poll(async () => (await troubles(page)).sort()).toEqual(['LINK', 'SCRIPT', 'SCRIPT', 'Script error.']);
  await played(page);
});

test.describe('what belongs to the game and does not come is told, and Play tries again', () => {
  const styles = async (page: Page, site: Site) => /\/assets\/[^"]+\.css/.exec(await (await page.request.get(site.url)).text())![0];
  const MISSING: Record<string, (page: Page, site: Site) => Promise<() => Promise<unknown>>> = {
    'its script': async (_, site) => {
      site.faults.set(SCRIPT, 'refuse');
      return async () => site.faults.clear();
    },
    'a piece that its script asks for': async (page) => {
      await page.route(`**${SCRIPT}`, async (route) => route.fulfill({ contentType: 'text/javascript', body: `import '/assets/piece.js';\n${await (await route.fetch()).text()}` }));
      return () => page.unrouteAll();
    },
    'its style sheet': async (page, site) => {
      site.faults.set(await styles(page, site), 'refuse');
      return async () => site.faults.clear();
    },
    // On a slow processor the browser often tells of it before it goes on with the page. Here a script in between holds the page back until then. After a lost connection there is
    // a sheet, but it belongs to nobody, and asking for its rules is an error.
    'its style sheet, and the error is over before the title is made': async (page, site) => {
      await page.route(`**${await styles(page, site)}`, (route) => route.abort('connectionreset'));
      await page.route(`${site.url}/`, async (route) => {
        const html = await (await route.fetch()).text();
        await route.fulfill({ contentType: 'text/html', body: html.replace('<div id="app">', '<script src="/between.js"></script>$&') });
      });
      await page.route('**/between.js', async (route) => {
        await page.waitForFunction(() => window.__troubles.includes('LINK'), null, { polling: 50 });
        expect(await page.evaluate(() => 'early' in window)).toBe(false);
        await route.fulfill({ contentType: 'text/javascript', body: '' });
      });
      return () => page.unrouteAll();
    },
    // As from a network that wants a login first. The browser takes it for an empty style sheet, without any error.
    'its style sheet, with some other page in its place': async (page, site) => {
      await page.route(`**${await styles(page, site)}`, (route) => route.fulfill({ contentType: 'text/html', body: '<h1>Log in</h1>' }));
      return () => page.unrouteAll();
    },
  };
  for (const [what, lose] of Object.entries(MISSING)) {
    test(what, async ({ page, site, foreign }) => {
      await prepare(page);
      // The one of the others comes, and changes nothing about it.
      site.added = foreign.script('comes');
      const repair = await lose(page, site);
      await page.goto(site.url, { waitUntil: 'commit' });
      await expect(page.locator('.title')).toContainText('The game could not be loaded. Check your connection, then tap Play to try again.');
      await expect.poll(() => page.evaluate(() => document.readyState)).toBe('complete');
      await expect(page.getByRole('button')).toHaveText(['Play']);
      expect(await audit(page)).toEqual([]);
      await page.screenshot({ path: test.info().outputPath('missing.png') });
      await repair();
      await button(page, 'Play').tap();
      await expect(page.locator('.title .note')).toHaveCount(0);
      await there(page);
      await button(page, 'Play').tap();
      await played(page);
    });
  }
});
