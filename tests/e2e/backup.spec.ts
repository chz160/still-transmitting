import { expect, test, type BrowserContext, type Page, type Route } from '@playwright/test';
import type { SimEvent } from '../../src/sim/types.ts';
import type { Backup } from '../../src/platform/backup.ts';
import { pack } from '../../src/platform/backupBody.ts';
import { makeCode, showCode } from '../../src/platform/backupCode.ts';
import { backupServer, newerCopy, type BackupServer } from '../helpers/backupServer.ts';
import { countGl, holdFrames, pageProblems, type TestWindow } from '../helpers/page.ts';

declare const window: Window & TestWindow & { __game: { react(events: Partial<SimEvent>[]): void; saves: { trouble: string | null }; backup: Backup; onNewVersion(): void }; __said: string[] };

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const heading = (page: Page, name: string) => page.getByRole('heading', { name });
const said = (page: Page) => page.getByRole('status');
const state = (page: Page) => page.evaluate(() => JSON.stringify(window.__game.sim.state));
const tick = (page: Page) => page.evaluate(() => window.__game.sim.state.tick);
const frames = (page: Page, n: number) => page.evaluate((n) => window.__frames(n), n);
const pause = (page: Page) => page.evaluate(() => window.__game.pause());

/** The server's own code answers for the address. `way` may stand in front of it. */
interface Net {
  server: BackupServer;
  asked: number;
  way: ((route: Route, go: () => Promise<void>) => Promise<unknown>) | null;
}

async function connect(page: Page, net: Net): Promise<void> {
  await page.route('**/api/backup', async (route) => {
    net.asked++;
    const q = route.request();
    const go = async () => {
      const r = await net.server.call({ method: q.method(), headers: await q.allHeaders(), body: q.postDataBuffer() as Uint8Array<ArrayBuffer> | null });
      await route.fulfill({ status: r.status, headers: Object.fromEntries(r.headers), body: Buffer.from(await r.arrayBuffer()) });
    };
    // The page may be gone by the time that a slow answer comes.
    await (net.way ? net.way(route, go) : go()).catch(() => {});
  });
}
const net = (): Net => ({ server: backupServer(), asked: 0, way: null });

/** Nothing is drawn, and the test says when a frame happens. */
async function open(page: Page, n: Net): Promise<string[]> {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await countGl(page, false);
  await holdFrames(page);
  await connect(page, n);
  await page.goto('/');
  return errors;
}

/** Starts a quiet game, and pauses it. */
async function start(page: Page, n: Net): Promise<string[]> {
  const errors = await open(page, n);
  await button(page, 'Play').tap();
  await page.evaluate(() => Object.assign(window.__game.sim.state, { kept: [], visits: null }));
  await frames(page, 5);
  await pause(page);
  await expect(heading(page, 'Paused')).toBeVisible();
  return errors;
}

/** Turns the backup on from the pause page, and gives the code as it is shown. */
async function turnOn(page: Page): Promise<string> {
  await button(page, 'Backup').tap();
  return turnOnHere(page);
}
async function turnOnHere(page: Page): Promise<string> {
  await button(page, 'Turn on').tap();
  await expect(page.locator('.code')).toBeVisible();
  return (await page.locator('.code').textContent())!;
}

const another = async (context: BrowserContext, n: Net) => {
  const { origin } = new URL(context.pages()[0]!.url());
  const other = await context.browser()!.newContext({
    baseURL: origin, viewport: { width: 740, height: 360 }, hasTouch: true, isMobile: true, storageState: { cookies: [], origins: [{ origin, localStorage: [{ name: 'map', value: 'test' }] }] },
  });
  const page = await other.newPage();
  await open(page, n);
  return page;
};

test('a game goes to another phone by its code, and the one that was there can be brought back', async ({ page, context }) => {
  const n = net();
  await start(page, n);
  await page.evaluate(() => {
    window.__game.sim.state.player.hp = 47;
    window.__game.sim.state.tick = 480 * 30 * 3;
  });
  const code = await turnOn(page);
  expect(code).toMatch(/^([2-9A-HJKMNP-Z]{4}-){5}[2-9A-HJKMNP-Z]{4}$/);
  const copied = await state(page);
  expect(JSON.stringify(n.server.rows().map((r) => r.code_hash))).not.toContain(code.replaceAll('-', ''));

  // A phone that has never seen the game.
  const other = await another(context, n);
  await button(other, 'Load a backup').tap();
  await other.getByLabel('Type your recovery code').fill(` ${code.toLowerCase().replaceAll('-', ' ')} `);
  await other.keyboard.press('Enter');
  await expect(heading(other, 'Load this game?')).toBeVisible();
  await button(other, 'Load it').tap();
  await expect(heading(other, 'Paused')).toBeVisible();
  await expect(other.getByText(/^Day 4/).last()).toBeVisible();
  expect(await state(other)).toBe(copied);
  // It is on this phone from now on, without any connection.
  await expect.poll(() => other.evaluate(() => window.__game.saves.trouble)).toBeNull();
  const { sum } = n.server.rows()[0]!;
  await button(other, 'Continue').tap();
  await frames(other, 5);
  await pause(other);
  const went = await state(other);
  // From here on, this phone renews the copy.
  await expect.poll(() => n.server.rows()[0]!.sum).not.toBe(sum);
  await other.reload();
  await expect(heading(other, 'Paused')).toBeVisible();
  expect(await state(other)).toBe(went);

  // The first phone starts something new, and then wants the copy back.
  await button(page, 'Back').tap();
  await button(page, 'New game').tap();
  await button(page, 'Start over').tap();
  await page.evaluate(() => Object.assign(window.__game.sim.state, { kept: [], visits: null }));
  await frames(page, 5);
  await pause(page);
  const fresh = await state(page);
  await button(page, 'Backup').tap();
  await expect(said(page)).toContainText('another game');
  await button(page, 'Load a game').tap();
  await button(page, 'Load').tap();
  await expect(page.getByText('Your present game (Day 1')).toBeVisible();
  // Asked first, and nothing has happened yet.
  await button(page, 'Cancel').tap();
  expect(await state(page)).toBe(fresh);
  await button(page, 'Load').tap();
  await button(page, 'Load it').tap();
  await expect(heading(page, 'Paused')).toBeVisible();
  expect(await state(page)).toBe(went);

  // Still there after the page was closed.
  await expect.poll(async () => {
    await page.reload();
    await expect(heading(page, 'Paused')).toBeVisible();
    return state(page);
  }).toBe(went);
  await button(page, 'Backup').tap();
  await button(page, 'Load a game').tap();
  await button(page, 'Back to the game from before: Day 1, daytime').tap();
  await button(page, 'Load it').tap();
  await expect(heading(page, 'Paused')).toBeVisible();
  expect(await state(page)).toBe(fresh);
  await other.context().close();
});

test('once it is on, the copy is renewed by itself: on a pause and after sleep', async ({ page }) => {
  const n = net();
  await start(page, n);
  await turnOn(page);
  const first = n.server.rows()[0]!.sum;
  await button(page, 'Back').tap();
  await button(page, 'Resume').tap();
  await frames(page, 10);
  expect(n.asked).toBe(1);
  await pause(page);
  await expect.poll(() => n.server.rows()[0]!.sum).not.toBe(first);

  // Five minutes later. The server has the copy a moment before the game has the answer, and the game then writes down when it was.
  const second = n.server.rows()[0]!.sum;
  await expect.poll(() => page.evaluate(() => window.__game.backup.link!.sum)).toBe(second);
  await page.evaluate(() => {
    const key = 'still-transmitting/test/backup';
    localStorage.setItem(key, JSON.stringify({ ...(JSON.parse(localStorage.getItem(key)!) as object), tried: Date.now() - 301_000 }));
  });
  await button(page, 'Resume').tap();
  await frames(page, 10);
  await page.evaluate(() => window.__game.react([{ type: 'woke', by: 'dawn', night: { fires: 0, meat: 0, hares: 0, water: 0 } } as Partial<SimEvent>]));
  await expect(button(page, 'Get up')).toBeVisible();
  await expect.poll(() => n.server.rows()[0]!.sum).not.toBe(second);
  expect(n.server.rows()).toHaveLength(1);
});

/** What may be wrong with the API. The game must not care. */
const WAYS: [string, Net['way']][] = [
  ['fails', (route) => route.fulfill({ status: 500, body: 'Internal error at line 3' })],
  ['cannot be reached', (route) => route.abort('connectionrefused')],
  ['never answers', () => new Promise(() => {})],
  ['answers nonsense', (route) => route.fulfill({ status: 200, contentType: 'text/html', body: '<h1>Welcome to our hotel</h1>' })],
];
for (const [what, way] of WAYS) {
  test(`the game is played, saved and opened as ever when the API ${what}`, async ({ page }) => {
    const n = net();
    const errors = await start(page, n);
    await turnOn(page);
    await button(page, 'Back').tap();
    n.way = way;
    // Messages go by in seconds, so they are written down.
    await page.evaluate(() => {
      window.__said = [];
      window.__game.hud.toast = (text) => void window.__said.push(text);
    });

    await button(page, 'Resume').tap();
    const before = await tick(page);
    await frames(page, 30);
    // The request goes out with the night, and the player goes on at once.
    await page.evaluate(() => window.__game.react([{ type: 'woke', by: 'dawn', night: { fires: 0, meat: 0, hares: 0, water: 0 } } as Partial<SimEvent>]));
    await expect.poll(() => n.asked).toBe(2);
    await button(page, 'Get up').tap();
    if (what !== 'never answers') await expect.poll(() => page.evaluate(() => localStorage.getItem('still-transmitting/test/backup'))).toContain('"failed":"away"');
    await frames(page, 30);
    expect(await tick(page)).toBeGreaterThan(before + 40);
    // Not a word about it in play.
    expect(await page.evaluate(() => window.__said)).toEqual([]);
    await expect(page.getByText(/backup|copy/i).filter({ visible: true })).toHaveCount(0);
    expect(await page.evaluate(() => window.__game.saves.trouble)).toBeNull();

    await pause(page);
    const at = await state(page);
    await button(page, 'Backup').tap();
    if (what === 'never answers') {
      // There is a way out while it waits.
      await button(page, 'Back up now').tap();
      await expect(said(page)).toHaveText('One moment…');
    } else {
      await expect(said(page)).toContainText('cannot be reached right now');
      await button(page, 'Back up now').tap();
      await expect(said(page)).toHaveText('The backup cannot be reached right now. Try again later. Your game is safe on this phone.');
      await button(page, 'Load a game').tap();
      await button(page, 'Load').tap();
      await expect(said(page)).toHaveText('The backup cannot be reached right now. Try again later.');
      await button(page, 'Back').tap();
    }
    await button(page, 'Back').tap();
    await expect(heading(page, 'Paused')).toBeVisible();
    expect(await state(page)).toBe(at);

    await page.reload();
    await expect(heading(page, 'Paused')).toBeVisible();
    expect(await state(page)).toBe(at);
    expect(errors).toEqual([]);
  });
}

test('without any connection the game goes on, and the page for the backup says so', async ({ page, context }) => {
  const n = net();
  const errors = await start(page, n);
  // Past the stand-in for the server, to the browser's own answer.
  await page.unroute('**/api/backup');
  await context.setOffline(true);
  await button(page, 'Backup').tap();
  await button(page, 'Turn on').tap();
  await expect(said(page)).toContainText('Your game is safe on this phone.');
  await expect(button(page, 'Turn on')).toBeEnabled();
  await button(page, 'Back').tap();
  await button(page, 'Resume').tap();
  const before = await tick(page);
  await frames(page, 30);
  expect(await tick(page)).toBeGreaterThan(before + 20);
  // Back in reach, the same page works.
  await context.setOffline(false);
  await connect(page, n);
  await pause(page);
  await turnOn(page);
  expect(n.server.rows()).toHaveLength(1);
  expect(errors).toEqual([]);
});

test('a copy from a newer version is refused in plain words, and stays', async ({ page }) => {
  const n = net();
  await start(page, n);
  await turnOn(page);
  n.server.db.prepare('UPDATE backups SET data = ?').run(await pack(newerCopy()));
  const there = JSON.stringify(n.server.rows());
  const at = await state(page);
  await button(page, 'Load a game').tap();
  await button(page, 'Load').tap();
  await expect(said(page)).toContainText('from a newer version of the game. It is safe.');
  // The new version asks for it again on a phone that has no backup of its own.
  await expect(said(page)).toContainText('then load the copy again. Keep the recovery code at hand for that.');
  await expect(button(page, 'Reload')).toBeVisible();
  expect(await state(page)).toBe(at);
  expect(JSON.stringify(n.server.rows())).toBe(there);
});

test('forgetting the code asks first, and can take the copy along', async ({ page }) => {
  const n = net();
  await start(page, n);
  await turnOn(page);
  await button(page, 'Forget code').tap();
  await expect(heading(page, 'Forget the code?')).toBeVisible();
  await button(page, 'Delete copy too').tap();
  await expect(button(page, 'Turn on')).toBeVisible();
  await expect(said(page)).toHaveText('The copy is deleted.');
  expect(n.server.rows()).toEqual([]);
  expect(await page.evaluate(() => Object.keys(localStorage).filter((k) => k.includes('backup')))).toEqual([]);
});

/** Holds back every answer from here on, until it is called. */
function holdBack(n: Net): () => void {
  let free = () => {};
  const until = new Promise<void>((done) => (free = done));
  n.way = async (_, go) => {
    await until;
    await go();
  };
  return () => {
    n.way = null;
    free();
  };
}

test('a second tap on "Turn on" does nothing, and the code that is shown is the one that counts', async ({ page }) => {
  const n = net();
  const errors = await start(page, n);
  const answer = holdBack(n);
  await page.evaluate(() => {
    const { backup } = window.__game;
    const real = backup.start.bind(backup);
    window.__said = [];
    backup.start = (s) => (window.__said.push('start'), real(s));
  });
  await button(page, 'Backup').tap();
  const b = (await button(page, 'Turn on').boundingBox())!;
  const at = [b.x + b.width / 2, b.y + b.height / 2] as const;
  await page.touchscreen.tap(...at);
  await expect(said(page)).toHaveText('One moment…');
  // Browsers send the touch to a button that is switched off as well.
  await page.touchscreen.tap(...at);
  expect(await page.evaluate(() => window.__said)).toEqual(['start']);
  answer();
  await expect(page.locator('.code')).toBeVisible();
  // Anything that came after the first would have been sent before this one.
  await button(page, 'Back up now').tap();
  await expect(said(page)).toHaveText('Your game has been copied.');
  expect(n.server.rows()).toHaveLength(1);
  expect(await page.locator('.code').textContent()).toBe(await page.evaluate(() => window.__game.backup.link!.code.match(/.{4}/g)!.join('-')));
  expect(errors).toEqual([]);
});

test('whoever leaves the page while the backup is turned on finds it still at it, and then the one code', async ({ page }) => {
  const n = net();
  await start(page, n);
  const answer = holdBack(n);
  await button(page, 'Backup').tap();
  await button(page, 'Turn on').tap();
  await button(page, 'Back').tap();
  await button(page, 'Backup').tap();
  await expect(said(page)).toHaveText('One moment…');
  await expect(button(page, 'Turn on')).toBeDisabled();
  answer();
  await expect(said(page)).toHaveText('Your game has a copy now. Write the code down.');
  await expect(page.locator('.code')).toBeVisible();
  expect(n.server.rows()).toHaveLength(1);
  expect(n.asked).toBe(1);
});

test('after a defeat the pause page says that the new game has no backup, until it has one', async ({ page }) => {
  const n = net();
  await start(page, n);
  const note = page.locator('.note');
  await turnOn(page);
  const old = n.server.rows()[0]!.sum;
  await button(page, 'Back').tap();
  await expect(note).toHaveCount(0);
  await button(page, 'Resume').tap();
  await page.evaluate(() => {
    const p = window.__game.sim.state.player;
    // The second time that they fall. After the first the same game goes on.
    p.captured = true;
    p.hp = 0.0001;
    p.needs.thirst = 0;
  });
  await expect.poll(async () => {
    await frames(page, 30);
    return button(page, 'Try again').isVisible();
  }).toBe(true);
  await button(page, 'Try again').tap();
  await page.evaluate(() => Object.assign(window.__game.sim.state, { kept: [], visits: null }));
  await frames(page, 5);
  await pause(page);
  await expect(note).toHaveText('Your backup is of another game, not of this one. Open Backup to change that.');
  // Not only for the moment: also a frame later, and when the player comes back another day.
  await frames(page, 3);
  await expect(note).toBeVisible();
  await expect.poll(() => page.evaluate(() => window.__game.saves.trouble)).toBeNull();
  await page.reload();
  await expect(button(page, 'Continue')).toBeVisible();
  await frames(page, 3);
  await expect(note).toHaveText(/^Your backup is of another game/);
  expect(n.server.rows().map((r) => r.sum)).toEqual([old]);

  await button(page, 'Backup').tap();
  await button(page, 'Back up now').tap();
  await button(page, 'Replace it').tap();
  await expect(said(page)).toHaveText('Your game has been copied.');
  await button(page, 'Back').tap();
  await expect(button(page, 'Continue')).toBeVisible();
  await expect(note).toHaveCount(0);
  expect(n.server.rows()).toHaveLength(1);

  // Another phone has gone on with the code.
  await page.evaluate(() => {
    const key = 'still-transmitting/test/backup';
    localStorage.setItem(key, JSON.stringify({ ...(JSON.parse(localStorage.getItem(key)!) as object), failed: 'other' }));
  });
  await button(page, 'Continue').tap();
  await pause(page);
  await expect(note).toHaveText('Another phone renews your backup now, and this one does not. Open Backup to change that.');
});

test('whoever turns away while the copy is being deleted still sees what became of it', async ({ page }) => {
  const n = net();
  await start(page, n);
  await turnOn(page);
  const answer = holdBack(n);
  await button(page, 'Forget code').tap();
  await button(page, 'Delete copy too').tap();
  // It cannot be called off any more, so it does not say "Cancel".
  await expect(button(page, 'Cancel')).toHaveCount(0);
  await button(page, 'Back').tap();
  await expect(said(page)).toHaveText('One moment…');
  answer();
  await expect(said(page)).toHaveText('The copy is deleted.');
  await expect(button(page, 'Turn on')).toBeEnabled();
  await expect(page.locator('.code')).toHaveCount(0);

  // The same with one that fails.
  await turnOnHere(page);
  n.way = async (route) => {
    await wait;
    await route.abort();
  };
  let go = () => {};
  const wait = new Promise<void>((done) => (go = done));
  await button(page, 'Forget code').tap();
  await button(page, 'Delete copy too').tap();
  await button(page, 'Back').tap();
  await expect(said(page)).toHaveText('One moment…');
  go();
  await expect(said(page)).toHaveText('The backup cannot be reached right now. Try again later.');
  await expect(button(page, 'Forget code')).toBeEnabled();
  expect(n.server.rows()).toHaveLength(1);
});

test('a double tap on "Forget code" does not go through to the page that asks', async ({ page }) => {
  const n = net();
  await start(page, n);
  await turnOn(page);
  // Both in one go, or a slow machine would take too long for a double tap.
  const slept = await page.evaluate(() => {
    const press = (text: string) => [...document.querySelectorAll<HTMLButtonElement>('.backup button')].find((b) => b.textContent === text)!.click();
    press('Forget code');
    press('Forget code');
    press('Delete copy too');
    return document.querySelector('.backup h2')!.textContent;
  });
  expect(slept).toBe('Forget the code?');
  await button(page, 'Delete copy too').tap();
  await expect(said(page)).toHaveText('The copy is deleted.');
  expect(n.asked).toBe(2);
});

test('a pasted code takes the place of the one in the field, and so does a typed one', async ({ page }) => {
  const n = net();
  await start(page, n);
  await turnOn(page);
  await button(page, 'Load a game').tap();
  const field = page.getByLabel('Type your recovery code');
  await field.tap();
  await page.keyboard.type('abcd');
  await expect(field).toHaveValue('abcd');
  // A second tap sets the cursor, to mend a letter.
  await field.tap();
  await page.keyboard.type('e');
  expect((await field.inputValue()).split('').sort().join('')).toBe('abcde');
  const code = showCode(makeCode());
  const paste = (text: string) =>
    field.evaluate((el, text) => {
      const data = new DataTransfer();
      data.setData('text/plain', text);
      return el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
    }, text);
  expect(await paste(` ${code}\n`)).toBe(false);
  await expect(field).toHaveValue(code);
  // Part of one goes where the cursor is, as anywhere else.
  expect(await paste('ABCD')).toBe(true);
});

test('the code is copied with one tap, and can be marked by hand if the browser refuses', async ({ page }) => {
  const n = net();
  await start(page, n);
  const code = await turnOn(page);
  await page.evaluate(() => {
    const w = window as unknown as { __copied: string[] };
    w.__copied = [];
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async (t: string) => void w.__copied.push(t) } });
  });
  await button(page, 'Copy').tap();
  await expect(said(page)).toContainText('Copied.');
  expect(await page.evaluate(() => (window as unknown as { __copied: string[] }).__copied)).toEqual([code]);

  await page.evaluate(() => {
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: undefined });
    document.execCommand = () => false;
  });
  await button(page, 'Copy').tap();
  await expect(said(page)).toContainText('does not allow copying');
  expect(await page.evaluate(() => getSelection()!.toString())).toBe(code);
  // The rest of the game takes long presses and selections for itself. The code does not.
  const free = await page.evaluate(() => {
    const ask = (el: Element) => ['contextmenu', 'selectstart'].map((t) => el.dispatchEvent(new Event(t, { bubbles: true, cancelable: true })));
    const el = document.querySelector('.code')!;
    return { code: ask(el), page: ask(el.closest('.page')!), select: getComputedStyle(el).userSelect };
  });
  expect(free).toEqual({ code: [true, true], page: [false, false], select: 'text' });
});

test('typing mistakes are noticed without asking the server, and the keys of the game do nothing in the field', async ({ page }) => {
  const n = net();
  await start(page, n);
  const code = await turnOn(page);
  await button(page, 'Load a game').tap();
  const asked = n.asked;
  const field = page.getByLabel('Type your recovery code');
  await field.fill('');
  // P pauses, I opens the bag, and a space hits.
  await field.pressSequentially('pi e');
  await expect(field).toHaveValue('pi e');
  for (const [typed, words] of [[code.slice(0, -1), 'has 24 letters and digits. This one has 23.'], [`0${code.slice(1)}`, 'no 0, O, 1, I or L'], [(code[0] === '2' ? '3' : '2') + code.slice(1), 'typing mistake']]) {
    await field.fill(typed!);
    await button(page, 'Load').tap();
    await expect(said(page)).toContainText(words!);
  }
  expect(n.asked).toBe(asked);
});

/** Notes and lines on the pause page, in the order of what is at stake. There is only ever room for one. */
for (const [width, height, side, bottom] of [[740, 360, 47, 21], [844, 340, 47, 21], [844, 336, 47, 21], [844, 331, 47, 21], [640, 360, 0, 0], [568, 336, 0, 0], [667, 375, 0, 0], [568, 320, 0, 0], [568, 310, 0, 0], [568, 301, 0, 0], [640, 301, 0, 0], [568, 260, 0, 0]] as const) {
  test(`the pause page tells the worst first and always fits ${width}×${height}, for either hand`, async ({ page }, info) => {
    await page.addInitScript(() => (Element.prototype.requestFullscreen = () => Promise.reject(new TypeError('no'))));
    await page.setViewportSize({ width, height });
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: { left: side, right: side, bottom } });
    const n = net();
    await start(page, n);
    await turnOn(page);
    await button(page, 'Back').tap();
    // Everything at once: a game to come back to, whose copy is of another one, a new version, and nothing can be saved.
    await page.evaluate(() => {
      const key = 'still-transmitting/test/backup';
      localStorage.setItem(key, JSON.stringify({ ...(JSON.parse(localStorage.getItem(key)!) as object), seed: 1 }));
    });
    await page.reload();
    await expect(button(page, 'Continue')).toBeVisible();
    const trouble = (t: string | null) =>
      page.evaluate((t) => {
        window.__game.saves.trouble = t;
        window.__frames(1);
      }, t);
    await page.evaluate(() => window.__game.onNewVersion());
    const lines = page.locator('.page:visible p:not(:first-of-type)');
    const look = async (what: string, words: string) => {
      await expect(lines).toHaveText([new RegExp(words)]);
      for (const name of ['Continue', 'New game', 'Backup', 'Performance readout']) await expect(button(page, name)).toBeVisible();
      for (const [lefty, wide] of [[false, false], [false, true], [true, false], [true, true]] as const) {
        await page.evaluate(([lefty, wide]) => {
          window.__game.hud.root.classList.toggle('lefty', lefty);
          // Some phones have a wider font than this machine.
          document.body.style.cssText = wide ? 'letter-spacing: 0.12em; font-family: "DejaVu Sans"' : '';
        }, [lefty, wide] as const);
        const how = `${what}${lefty ? '-left' : ''}${wide ? '-wide' : ''}`;
        await page.screenshot({ path: info.outputPath(`${how}.png`) });
        expect.soft(await pageProblems(page, side, bottom), how).toEqual([]);
      }
    };
    await trouble('newer');
    await look('unsaved', '^There is a game from a newer version here');
    await trouble('blocked');
    await look('blocked', '^This browser does not let the game keep anything');
    await trouble(null);
    await look('no-backup', '^Your backup is of another game');
    await button(page, 'Backup').tap();
    await button(page, 'Back up now').tap();
    await button(page, 'Replace it').tap();
    await expect(said(page)).toHaveText('Your game has been copied.');
    await button(page, 'Back').tap();
    await look('new-version', '^A new version is ready');
  });
}

for (const [width, height] of [[740, 360], [640, 360], [600, 340], [568, 336], [667, 375], [667, 331], [568, 320], [568, 310], [568, 301], [640, 301], [568, 260]] as const) {
  test(`everything fits, can be read and be hit on a phone of ${width}×${height}, and the keyboard hides neither field nor answer`, async ({ page }, info) => {
    await page.setViewportSize({ width, height });
    const n = net();
    await open(page, n);
    // Phones have wider fonts than this machine. The text also gets the room beside a notch.
    const WIDE = ':root { --sl: 30px !important; font-family: Verdana, "DejaVu Sans", sans-serif !important; }';
    await page.addStyleTag({ content: WIDE });
    const look = async (what: string) => {
      const bad = await page.evaluate(() => [false, true].flatMap((spaced) => {
        const out: string[] = [];
        // The same as in the test above, and the widest that is allowed for.
        document.body.style.letterSpacing = spaced ? '0.12em' : '';
        for (const el of document.querySelectorAll('.page :is(button, p, h1, h2, input, .code)')) {
          const r = el.getBoundingClientRect();
          const name = `${spaced ? 'spaced: ' : ''}${el.textContent!.slice(0, 30)}`;
          if (!r.width) continue;
          if (r.left < 0 || r.top < 0 || r.right > innerWidth || r.bottom > innerHeight) out.push(`${name} leaves the screen: ${JSON.stringify(r)}`);
          if (el.scrollWidth > el.clientWidth + 1 && el.tagName !== 'INPUT') out.push(`${name} is cut off`);
          if (parseFloat(getComputedStyle(el).fontSize) < 16) out.push(`${name} is small`);
          if (el.matches('button, input') && (r.height < 48 || r.width < 48)) out.push(`${name} is hard to hit`);
        }
        document.body.style.letterSpacing = '';
        return out;
      }));
      await page.screenshot({ path: info.outputPath(`${what}.png`) });
      expect.soft(bad, what).toEqual([]);
    };
    await look('title');
    await button(page, 'Load a backup').tap();
    await look('typing');
    await button(page, 'Back').tap();
    await button(page, 'Play').tap();
    await frames(page, 3);
    await pause(page);
    await look('pause');
    await button(page, 'Backup').tap();
    await look('off');
    await button(page, 'Turn on').tap();
    await expect(page.locator('.code')).toBeVisible();
    await look('on');
    n.way = (route) => route.abort();
    await button(page, 'Back up now').tap();
    await expect(said(page)).toContainText('cannot be reached');
    await look('failed');
    await button(page, 'Back').tap();
    await button(page, 'Backup').tap();
    await expect(said(page)).toContainText('The last try failed');
    await look('failed before');
    n.way = null;
    // A copy that this version cannot read, with the most to say about it.
    const { data } = n.server.rows()[0]!;
    const put = (data: Uint8Array) => n.server.db.prepare('UPDATE backups SET data = ?').run(data);
    put(await pack(newerCopy()));
    await page.evaluate(() => (window.__game.saves.trouble = 'blocked'));
    await button(page, 'Load a game').tap();
    await button(page, 'Load').tap();
    await expect(button(page, 'Reload')).toBeVisible();
    await look('newer');
    await page.evaluate(() => (window.__game.saves.trouble = null));
    put(data);
    await button(page, 'Back').tap();
    await button(page, 'Back').tap();
    await button(page, 'Forget code').tap();
    await look('forget');
    await button(page, 'Cancel').tap();
    // With a game put aside, there is the most to say.
    for (let i = 0; i < 2; i++) {
      await button(page, 'Load a game').tap();
      await button(page, 'Load').tap();
      await expect(heading(page, 'Load this game?')).toBeVisible();
      await look('load');
      await button(page, 'Load it').tap();
      await button(page, 'Backup').tap();
    }
    await button(page, 'Load a game').tap();
    await look('typing with a game put aside');
    await button(page, 'Back').tap();
    // The fullest pause page: a game to come back to, and a backup that does not follow it.
    for (const change of [{ seed: 1 }, { failed: 'other' }]) {
      await page.evaluate((change) => {
        const key = 'still-transmitting/test/backup';
        localStorage.setItem(key, JSON.stringify({ ...window.__game.backup.link, seed: window.__game.sim.state.seed, ...change }));
      }, change);
      await page.reload();
      await expect(button(page, 'Continue')).toBeVisible();
      await expect(page.locator('.note')).toBeVisible();
      await page.addStyleTag({ content: WIDE });
      await look('pause with a note');
    }
    await button(page, 'Backup').tap();
    await button(page, 'Load a game').tap();
    await page.getByLabel('Type your recovery code').fill('0000');
    await button(page, 'Load').tap();
    // A keyboard takes about 200 px of a phone that lies on its side.
    for (const el of [page.getByLabel('Type your recovery code'), button(page, 'Load'), button(page, 'Back'), said(page)]) {
      const b = (await el.boundingBox())!;
      expect(b.y + b.height).toBeLessThan(150);
    }
  });
}
