import { expect as strict, test, type Page } from '@playwright/test';
import { audit } from '../helpers/audit.ts';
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
    });
  }
});

// What an iPhone leaves of its screen under Safari's bar, the smallest phone with a notch, and two old ones without.
for (const [width, height, side, bottom] of [[844, 340, 47, 21], [740, 360, 47, 21], [667, 331, 0, 0], [568, 260, 0, 0]] as const) {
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
