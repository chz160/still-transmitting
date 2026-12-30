import { expect as strict, test, type Page } from '@playwright/test';
import type { Backup } from '../../src/platform/backup.ts';
import type { PhoneSettings } from '../../src/platform/settings.ts';
import type { Sim } from '../../src/sim/sim.ts';
import { audit } from '../helpers/audit.ts';
import { backupServer } from '../helpers/backupServer.ts';
import { countGl, holdFrames, type TestWindow } from '../helpers/page.ts';

declare const window: Window & TestWindow;

const expect = strict.configure({ timeout: 20_000 });
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const guide = (page: Page) => page.locator('.home');

/** Safari on an iPhone, as far as this is concerned: a page cannot ask for full screen. */
const NO_FULLSCREEN = () => {
  const el = Element.prototype as { requestFullscreen?: unknown; webkitRequestFullscreen?: unknown };
  delete el.requestFullscreen;
  delete el.webkitRequestFullscreen;
};
const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1';

const entry = (page: Page) => button(page, 'Play in full screen');
const steps = (page: Page) => page.locator('.steps');
/** From the title page or the pause page to the picture side of the settings, where the entry stands. */
async function toPicture(page: Page): Promise<void> {
  await button(page, 'Settings').tap();
  await button(page, 'Picture').tap();
}
/** A game that is played, and then paused. */
async function playAndPause(page: Page): Promise<void> {
  await button(page, 'Play').tap();
  await expect.poll(() => page.evaluate(() => (window.__frames(5), window.__game.mode))).toBe('playing');
  await page.evaluate(() => (window as unknown as { __game: { pause(): void } }).__game.pause());
  await expect(button(page, 'Resume')).toBeVisible();
}

async function open(page: Page, ...before: (() => void)[]): Promise<void> {
  await countGl(page, false);
  await holdFrames(page);
  for (const f of before) await page.addInitScript(f);
  await page.goto('/');
  await expect(button(page, 'Play')).toBeVisible();
}

test('shows the way to the home screen where there is no full screen, until it is closed', async ({ page }) => {
  await open(page, NO_FULLSCREEN);
  await expect(guide(page)).toContainText('Add to Home Screen');
  const play = await button(page, 'Play').boundingBox();
  await button(page, 'Got it').tap();
  await expect(guide(page)).toHaveCount(0);
  // It has not started the game, and Play is where it was.
  expect(await page.evaluate(() => window.__game.mode)).toBe('title');
  expect(await button(page, 'Play').boundingBox()).toEqual(play);

  await page.reload();
  await expect(button(page, 'Play')).toBeVisible();
  await expect(guide(page)).toHaveCount(0);
});

test('can be found again in the settings, where the card says, after it was closed', async ({ page }) => {
  await open(page, NO_FULLSCREEN);
  await expect(guide(page)).toContainText('in Settings, under Picture');
  const how = await guide(page).locator('p').first().textContent();
  await button(page, 'Got it').tap();
  await page.reload();
  await expect(button(page, 'Play')).toBeVisible();

  await toPicture(page);
  await entry(page).tap();
  await expect(steps(page).locator('p').first()).toHaveText(how!);
  // There is no game to take along yet.
  await expect(steps(page)).toContainText('a game begun here may stay here');
  await expect(button(page, 'Open Backup')).toHaveCount(0);
  await button(page, 'Picture').tap();
  await expect(entry(page)).toBeVisible();
  await button(page, 'Back').tap();
  await expect(button(page, 'Play')).toBeVisible();
});

test('tells whoever has a game how to take it along, and leaves it as it was', async ({ page }) => {
  await open(page, NO_FULLSCREEN);
  const how = await guide(page).locator('p').first().textContent();
  await playAndPause(page);
  const game = () => page.evaluate(() => JSON.stringify(window.__game.sim.state));
  const before = await game();

  await toPicture(page);
  await entry(page).tap();
  // Adding the icon leads away from here, so what has to be done before stands above it, and what comes after below.
  const lines = await steps(page).locator('p, button').allTextContents();
  expect(lines).toEqual([expect.stringMatching(/^Your game may not come along.*“Turn on”.*“Copy”/), 'Open Backup', how, expect.stringContaining('Open the icon. Tap “Load a backup”.')]);
  await button(page, 'Open Backup').tap();
  await expect(page.getByRole('heading', { name: 'Backup', exact: true })).toBeVisible();
  await expect(button(page, 'Turn on')).toBeVisible();
  // Back leads to where it was opened, and from there to the game.
  await button(page, 'Back').tap();
  await expect(steps(page)).toBeVisible();
  await button(page, 'Back').tap();
  await expect(button(page, 'Resume')).toBeVisible();
  expect(await game()).toBe(before);
  await button(page, 'Resume').tap();
  await expect.poll(() => page.evaluate(() => window.__game.mode)).toBe('playing');
});

/** A server for the backup, for as many pages as ask it. */
async function serve(page: Page, server: ReturnType<typeof backupServer>): Promise<void> {
  await page.route('**/api/backup', async (route) => {
    const q = route.request();
    const r = await server.call({ method: q.method(), headers: await q.allHeaders(), body: q.postDataBuffer() as Uint8Array<ArrayBuffer> | null });
    await route.fulfill({ status: r.status, headers: Object.fromEntries(r.headers), body: Buffer.from(await r.arrayBuffer()) });
  });
}

test('its words lead to the code, whether the backup is still off or already on', async ({ page }) => {
  await serve(page, backupServer());
  await open(page, NO_FULLSCREEN);
  // What is tapped last, in an icon that has no game yet.
  await expect(button(page, 'Load a backup')).toBeVisible();
  await playAndPause(page);
  await toPicture(page);
  await entry(page).tap();
  await button(page, 'Open Backup').tap();
  await expect(button(page, 'Copy')).toHaveCount(0);
  await button(page, 'Turn on').tap();
  await expect(button(page, 'Copy')).toBeVisible();
  const code = await page.locator('.code').textContent();
  await button(page, 'Back').tap();
  await button(page, 'Open Backup').tap();
  await expect(button(page, 'Turn on')).toHaveCount(0);
  await expect(button(page, 'Copy')).toBeVisible();
  await expect(page.locator('.code')).toHaveText(code!);
});

test('whoever began a new game while the backup is still of the last one is told so before they leave, and the code then leads to the new one', async ({ page, browser }) => {
  const server = backupServer();
  await serve(page, server);
  await open(page, NO_FULLSCREEN);
  await playAndPause(page);
  await button(page, 'Backup').tap();
  await button(page, 'Turn on').tap();
  await expect(button(page, 'Copy')).toBeVisible();
  const code = (await page.locator('.code').textContent())!;
  await button(page, 'Back').tap();
  const seed = (p: Page) => p.evaluate(() => window.__game.sim.state.seed);
  const old = await seed(page);

  await page.evaluate(() => (window.__game as unknown as { restart(): void; pause(): void }).restart());
  await expect.poll(() => page.evaluate(() => (window.__frames(5), window.__game.mode))).toBe('playing');
  const now = await seed(page);
  expect(now).not.toBe(old);
  await page.evaluate(() => (window as unknown as { __game: { pause(): void } }).__game.pause());
  await toPicture(page);
  await entry(page).tap();
  const first = steps(page).locator('p').first();
  await expect(first).toHaveText('Your backup is of another game, not of this one. Open Backup, tap “Back up now”, and after that “Copy”.');
  // Taken at its word. Both games are shown before one of them goes.
  await button(page, 'Open Backup').tap();
  await button(page, 'Back up now').tap();
  await expect(page.getByRole('heading', { name: 'Replace the copy?' })).toBeVisible();
  await button(page, 'Replace it').tap();
  await expect(page.locator('.say')).toHaveText('Your game has been copied.');
  await expect(button(page, 'Copy')).toBeVisible();
  await expect(page.locator('.code')).toHaveText(code);
  await button(page, 'Back').tap();
  await expect(first).toContainText('tap “Turn on” if it is there, then “Copy”');

  // In the new icon.
  const icon = await browser.newContext();
  const other = await icon.newPage();
  await serve(other, server);
  await open(other, NO_FULLSCREEN);
  await button(other, 'Load a backup').tap();
  await other.locator('#code').fill(code);
  await button(other, 'Load').tap();
  await button(other, 'Load it').tap();
  await expect.poll(() => seed(other)).toBe(now);
  await icon.close();
});

test('whatever keeps the backup from being this game is said, and only words that lead over the copy name the button for it', async ({ page }) => {
  await serve(page, backupServer());
  await open(page, NO_FULLSCREEN);
  await playAndPause(page);
  await button(page, 'Backup').tap();
  await button(page, 'Turn on').tap();
  await expect(button(page, 'Copy')).toBeVisible();
  await button(page, 'Back').tap();
  // What the phone would have noted in each case: a copy that is further on, with or without having been loaded here, and one that was loaded and may not have been kept.
  const cases = [
    ['older', 'Your backup is further on than this game. Open Backup to choose, and after that tap “Copy”.', false, { ahead: true }],
    ['loaded', 'Your backup is the game that you loaded, not this one. Open Backup to choose, and after that tap “Copy”.', false, { ahead: true, loaded: true }],
    ['unsure', 'Your backup has stopped, so it may not be this game. Open Backup, tap “Back up now”, and after that “Copy”.', true, { failed: 'other', loaded: true }],
    ['strange', 'Your backup has stopped, so it may not be this game. Open Backup, tap “Back up now”, and after that “Copy”.', true, { failed: 'other' }],
  ] as const;
  for (const [why, words, over, change] of cases) {
    const said = await page.evaluate((change) => {
      const { sim, backup } = (window as unknown as { __game: { sim: Sim; backup: Backup } }).__game;
      const { ahead, ...rest } = { ahead: false, ...change };
      const { loaded: _, ...link } = backup.link!;
      (backup as unknown as { memory: object }).memory = { ...link, failed: null, seed: sim.state.seed, tick: ahead ? sim.state.tick + 9000 : 0, ...rest };
      return backup.stalled(sim.state);
    }, change);
    expect(said, why).toBe(why);
    await toPicture(page);
    await entry(page).tap();
    const first = steps(page).locator('p').first();
    await expect(first, why).toHaveText(words);
    // Where the copy may be the game that they want, nothing leads straight to writing over it.
    expect(words.includes('Back up now'), why).toBe(over);
    // What the words name is there.
    await button(page, 'Open Backup').tap();
    for (const [, name] of words.matchAll(/“(.+?)”/g)) await expect(button(page, name!), why).toBeVisible();
    await button(page, 'Back').tap();
    await button(page, 'Back').tap();
  }
});

test('an upright phone is asked to turn, and then shows it as before', async ({ page }) => {
  await open(page, NO_FULLSCREEN);
  await toPicture(page);
  await entry(page).tap();
  await page.setViewportSize({ width: 390, height: 664 });
  await expect(page.locator('.turn')).toBeVisible();
  await page.setViewportSize({ width: 844, height: 340 });
  await expect(page.locator('.turn')).toBeHidden();
  await expect(steps(page)).toBeVisible();
});

test('never lies over the game or in the way of it', async ({ page }) => {
  await open(page, NO_FULLSCREEN);
  await expect(guide(page)).toBeVisible();
  // Not closed first.
  await button(page, 'Play').tap();
  await expect(page.locator('.hud')).toBeVisible();
  await expect(guide(page)).toHaveCount(0);
  await page.evaluate(() => window.__game.pause());
  await expect(button(page, 'Resume')).toBeVisible();
  await expect(guide(page)).toHaveCount(0);
  await page.reload();
  await expect(button(page, 'Continue')).toBeVisible();
  await expect(guide(page)).toHaveCount(0);
});

test('stays closed for the visit where the browser keeps nothing', async ({ page }) => {
  await open(page, NO_FULLSCREEN, () => {
    Object.defineProperty(window, 'localStorage', {
      get() {
        throw new DOMException('no', 'SecurityError');
      },
    });
  });
  await button(page, 'Got it').tap();
  await page.evaluate(() => (window.__game as unknown as { showTitle(): void }).showTitle());
  await expect(guide(page)).toHaveCount(0);
});

test.describe('goes by what the browser can do, not by what it is called', () => {
  test.describe('an iPhone by name', () => {
    test.use({ userAgent: IPHONE });
    test('with full screen gets no guide', async ({ page }) => {
      await open(page);
      await expect(guide(page)).toHaveCount(0);
      await toPicture(page);
      await expect(page.getByRole('switch', { name: 'Less flashing' })).toBeVisible();
      await expect(entry(page)).toHaveCount(0);
    });
  });
  const home: Record<string, () => void> = {
    'as Safari says it': () => Object.defineProperty(Navigator.prototype, 'standalone', { get: () => true }),
    'as others say it': () => {
      const real = window.matchMedia.bind(window);
      window.matchMedia = (q) => (q.includes('display-mode: standalone') ? ({ matches: true } as MediaQueryList) : real(q));
    },
  };
  for (const [how, started] of Object.entries(home)) {
    test(`not when the game was started from the home screen, ${how}`, async ({ page }) => {
      await open(page, NO_FULLSCREEN, started);
      await expect(guide(page)).toHaveCount(0);
      await toPicture(page);
      await expect(page.getByRole('switch', { name: 'Less flashing' })).toBeVisible();
      await expect(entry(page)).toHaveCount(0);
    });
  }
});

// What an iPhone leaves of its screen under Safari's bar, the smallest phone with a notch, and two old ones without.
const PHONES = [[844, 340, 47, 21], [740, 360, 47, 21], [667, 331, 0, 0], [568, 260, 0, 0]] as const;
for (const [width, height, side, bottom] of PHONES) {
  test(`fits ${width}x${height} beside the title, and the game plays there without full screen`, async ({ page }, info) => {
    await page.setViewportSize({ width, height });
    const inset = { left: side, right: side, top: 0, bottom };
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: inset });
    await open(page, NO_FULLSCREEN);
    for (const wide of [false, true]) {
      // Some phones have a wider font than this machine.
      await page.evaluate((on) => (document.body.style.cssText = on ? 'letter-spacing: 0.12em; font-family: "DejaVu Sans"' : ''), wide);
      await page.screenshot({ path: info.outputPath(`guide${wide ? '-wide' : ''}.png`) });
      const problems = await audit(page, { inset, needs: ['.title > h1', '.title > p', '.title > .row > button', '.home', '.home > *', '.home button'] });
      expect.soft(problems, wide ? 'wide font' : 'font of this machine').toEqual([]);
    }

    await button(page, 'Play').tap();
    await page.evaluate(() => window.__frames(5));
    expect(await page.locator('.hud button:visible').count()).toBeGreaterThanOrEqual(5);
    expect.soft(await audit(page, { inset, root: '.hud' })).toEqual([]);
    const x = () => page.evaluate(() => window.__game.sim.state.player.x + window.__game.sim.state.player.y * 1000);
    const before = await x();
    await page.keyboard.down('d');
    await page.evaluate(() => window.__frames(20));
    await page.keyboard.up('d');
    expect(await x()).not.toBe(before);
    await page.screenshot({ path: info.outputPath('play.png') });
  });
}

for (const [width, height, side, bottom] of PHONES) {
  test(`the entry in the settings and what it says fit ${width}x${height}, for either hand`, async ({ page }, info) => {
    await page.setViewportSize({ width, height });
    const inset = { left: side, right: side, top: 0, bottom };
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: inset });
    await open(page, NO_FULLSCREEN);
    const look = async (from: string) => {
      await toPicture(page);
      for (const part of ['entry', 'steps']) {
        if (part === 'steps') await entry(page).tap();
        for (const left of [false, true]) {
          for (const wide of [false, true]) {
            await page.evaluate(([left, wide]) => {
              (window as unknown as { __settings: PhoneSettings }).__settings.set({ left: left!, buttons: 'large' });
              document.body.style.cssText = wide ? 'letter-spacing: 0.12em; font-family: "DejaVu Sans"' : '';
              window.__frames(2, 1);
            }, [left, wide]);
            const name = `${part}, ${from}, ${left ? 'left' : 'right'}${wide ? ', wide' : ''}`;
            await page.screenshot({ path: info.outputPath(`${name}.png`) });
            expect.soft(await audit(page, { inset, needs: [part === 'entry' ? '[data-act=home]' : '.steps p'] }), name).toEqual([]);
          }
        }
      }
      await page.evaluate(() => (document.body.style.cssText = ''));
      await button(page, 'Back').tap();
    };
    await look('title');
    await playAndPause(page);
    await look('pause');
  });
}
