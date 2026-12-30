import { expect, test, type BrowserContext, type Page, type Route } from '@playwright/test';
import { cloneState, seal, sumOf } from '../../src/sim/save.ts';
import type { GameState, SimEvent } from '../../src/sim/types.ts';
import type { Backup } from '../../src/platform/backup.ts';
import { pack } from '../../src/platform/backupBody.ts';
import { makeCode, showCode } from '../../src/platform/backupCode.ts';
import { NOT_KEPT, PUT_ASIDE } from '../../src/ui/pages.ts';
import { backupServer, newerCopy, type BackupServer } from '../helpers/backupServer.ts';
import { audit } from '../helpers/audit.ts';
import { countGl, holdFrames, type TestWindow } from '../helpers/page.ts';
import { NO_SCENES, stored } from '../helpers/address.ts';

declare const window: Window & TestWindow & { __game: { react(events: Partial<SimEvent>[]): void; saves: { trouble: string | null }; backup: Backup; pages: { note(text: string): void }; onNewVersion(): void }; __said: string[] };

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const heading = (page: Page, name: string) => page.getByRole('heading', { name });
const said = (page: Page) => page.locator('.page').getByRole('status');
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
    baseURL: origin, viewport: { width: 740, height: 360 }, hasTouch: true, isMobile: true, storageState: stored({ ...NO_SCENES, map: 'test' }, origin),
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

test('the next survivor goes on in the same backup, and after starting over the pause page says that the new game has none, until it has one', async ({ page }) => {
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
    return button(page, 'Next survivor').isVisible();
  }).toBe(true);
  await button(page, 'Next survivor').tap();
  await frames(page, 5);
  await expect.poll(() => n.server.rows()[0]!.sum).not.toBe(old);
  const last = n.server.rows()[0]!.sum;
  await pause(page);
  await expect(note).toHaveCount(0);
  await button(page, 'New game').tap();
  await button(page, 'Start over').tap();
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
  expect(n.server.rows().map((r) => r.sum)).toEqual([last]);

  await button(page, 'Backup').tap();
  await button(page, 'Back up now').tap();
  await button(page, 'Replace it').tap();
  await expect(said(page)).toHaveText('Your game has been copied.');
  await button(page, 'Back').tap();
  await expect(button(page, 'Continue')).toBeVisible();
  await expect(note).toHaveCount(0);
  expect(n.server.rows()).toHaveLength(1);

  // A copy has come from elsewhere.
  await page.evaluate(() => {
    const key = 'still-transmitting/test/backup';
    localStorage.setItem(key, JSON.stringify({ ...(JSON.parse(localStorage.getItem(key)!) as object), failed: 'other' }));
  });
  await button(page, 'Continue').tap();
  await pause(page);
  await expect(note).toHaveText('Your backup has stopped: this phone does not know the copy that is there. Open Backup to choose.');
});

/** Puts another copy under the code, as another phone would, or this one before it forgot: the game that is open, with changes. */
async function plant(page: Page, n: Net, change: (state: GameState) => void): Promise<void> {
  const other = cloneState(JSON.parse(await state(page)) as GameState);
  change(other);
  const saved = seal(other, 0, '', 'x');
  n.server.db.prepare('UPDATE backups SET data = ?, sum = ?').run(await pack(JSON.stringify(saved)), saved.sum);
}
const DAY = 480 * 30;
/** What the phone of a player says who has the message already. */
const markStopped = (page: Page) =>
  page.evaluate(() => {
    const key = 'still-transmitting/test/backup';
    localStorage.setItem(key, JSON.stringify({ ...(JSON.parse(localStorage.getItem(key)!) as object), failed: 'other' }));
  });

test('a phone whose backup has stopped gets out of it by two taps, and sees first which games it chooses between', async ({ page }) => {
  const n = net();
  const errors = await start(page, n);
  const code = await turnOn(page);
  const name = await page.evaluate(() => {
    window.__game.sim.state.tick += 480 * 30 * 2;
    return window.__game.sim.state.player.name;
  });
  await plant(page, n, (s) => (s.tick -= DAY));
  await markStopped(page);
  const old = JSON.stringify(n.server.rows());
  await button(page, 'Back').tap();
  await button(page, 'Backup').tap();
  await expect(said(page)).toContainText('This phone does not know the copy, so it no longer renews it. Back up now shows both games first.');
  await expect(page.locator('.page.backup')).not.toContainText(/another phone (renews|goes on)|comes from another phone/i);

  await button(page, 'Back up now').tap();
  await expect(heading(page, 'Replace the copy?')).toBeVisible();
  const text = page.locator('.page.backup');
  await expect(text).toContainText('Your game is not backed up yet.');
  await expect(text).toContainText(`The copy: ${name}, day 2, daytime`);
  await expect(text).toContainText(`This phone: ${name}, day 3, daytime`);
  await expect(text).toContainText('This phone is further on.');
  // The one that most want stands first.
  await expect(text.getByRole('button')).toHaveText(['Replace it', 'Keep the copy']);
  await button(page, 'Keep the copy').tap();
  await expect(said(page)).toHaveText('Nothing was copied. The backup is as it was.');
  expect(JSON.stringify(n.server.rows())).toBe(old);

  await button(page, 'Back up now').tap();
  await button(page, 'Replace it').tap();
  await expect(said(page)).toHaveText('Your game has been copied.');
  await expect(page.locator('.code')).toHaveText(code);
  expect(n.server.rows()).toHaveLength(1);
  expect(JSON.stringify(n.server.rows())).not.toBe(old);
  await button(page, 'Back').tap();
  await expect(page.locator('.note')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('what the phone knows of a copy is on the disk before the copy leaves, not only with the system, which a phone loses whose power goes', async ({ page }) => {
  await page.addInitScript(() => {
    const log = ((window as unknown as { __log: string[] }).__log = []) as string[];
    const real = IDBDatabase.prototype.transaction;
    IDBDatabase.prototype.transaction = function (...how) {
      const t = real.apply(this, how);
      if (this.name.endsWith('/backup') && t.mode === 'readwrite') {
        log.push(`writes, ${t.durability}`);
        t.addEventListener('complete', () => log.push('written'));
      }
      return t;
    };
    const ask = window.fetch;
    window.fetch = (...a) => {
      if (a[1]?.method === 'PUT') log.push('sends');
      return ask(...a);
    };
  });
  const n = net();
  await start(page, n);
  await turnOn(page);
  await button(page, 'Back up now').tap();
  await expect(said(page)).toHaveText('Your game has been copied.');
  await button(page, 'Forget code').tap();
  await button(page, 'Forget code').tap();
  await expect(said(page)).toHaveText('The code is forgotten.');
  // Reads what the browser says that it does, not what it was asked for.
  const once = ['writes, strict', 'written'];
  const copy = [...once, 'sends', ...once];
  expect(await page.evaluate(() => (window as unknown as { __log: string[] }).__log)).toEqual([...once, ...copy, ...copy, ...once]);
});

test('two games in the same part of the same day are told apart, and a copy that comes while there is none is asked about', async ({ page }) => {
  const n = net();
  await start(page, n);
  await turnOn(page);
  const text = page.locator('.page.backup');
  await plant(page, n, (s) => (s.tick -= 1));
  await button(page, 'Back up now').tap();
  await expect(said(page)).toHaveText('This phone is a little further on. If you replace the copy, it is gone for good.');
  await button(page, 'Keep the copy').tap();
  await plant(page, n, (s) => (s.tick += 1));
  await button(page, 'Back up now').tap();
  await expect(said(page)).toHaveText('The copy is a little further on. If you replace the copy, it is gone for good.');
  await button(page, 'Keep the copy').tap();

  // Another phone deletes it while this one looks, and makes one right after that.
  const row = n.server.rows()[0]!;
  let gone = 0;
  n.way = async (route, go) => {
    if (route.request().method() !== 'GET' || gone++) return go();
    n.server.db.prepare('DELETE FROM backups').run();
    await go();
    n.server.db.prepare('INSERT INTO backups (code_hash, data, updated_at, sum) VALUES (?, ?, ?, ?)').run(row.code_hash, row.data, row.updated_at, row.sum);
  };
  await button(page, 'Back up now').tap();
  await expect(heading(page, 'Replace the copy?')).toBeVisible();
  await expect(text).toContainText('The copy is a little further on.');
  expect(gone).toBe(2);
  expect(n.server.rows()[0]!.sum).toBe(row.sum);
});

test('a code that was forgotten in another tab is not taken for one without a copy', async ({ page, context }) => {
  await page.setViewportSize({ width: 568, height: 260 });
  const n = net();
  await start(page, n);
  await turnOn(page);
  // Any page of the same address will do, and this one does not take the game over.
  const other = await context.newPage();
  await other.goto('/manifest.webmanifest');
  await other.evaluate(() => localStorage.removeItem('still-transmitting/test/backup'));
  await button(page, 'Back up now').tap();
  await expect(said(page)).toHaveText('The code was forgotten or changed in another tab. Your game is safe on this phone.');
  await expect(button(page, 'Turn on')).toBeVisible();
  expect(await audit(page)).toEqual([]);
});

test('whoever loads a copy while the game goes on in another tab is told so, and not left with a game that nobody keeps', async ({ page, context }) => {
  const n = net();
  const other = await context.newPage();
  // This one still knows of no game.
  await open(other, n);
  await start(page, n);
  await turnOn(page);
  await button(page, 'Back').tap();
  await button(page, 'Resume').tap();
  await frames(page, 5);
  await pause(page);
  await expect.poll(() => page.evaluate(() => window.__game.saves.trouble)).toBeNull();
  const played = await tick(page);
  await button(other, 'Load a backup').tap();
  await button(other, 'Load').tap();
  await button(other, 'Load it').tap();
  await button(other, 'Play here').tap();
  await expect(heading(other, 'Paused')).toBeVisible();
  expect(await tick(other)).toBe(played);
});

test('a copy that is further on is named so, and one that changes while the question is open is asked about again', async ({ page }) => {
  const n = net();
  await start(page, n);
  await turnOn(page);
  const later = (days: number) => plant(page, n, (s) => {
    s.tick += days * DAY;
    s.player.name = 'Somebody';
  });
  await later(4);
  await button(page, 'Back up now').tap();
  const text = page.locator('.page.backup');
  await expect(text).toContainText('The copy: Somebody, day 5, daytime');
  await expect(text).toContainText('The copy is further on.');
  await expect(text.getByRole('button')).toHaveText(['Keep the copy', 'Replace it']);
  await later(6);
  const there = JSON.stringify(n.server.rows());
  await button(page, 'Replace it').tap();
  await expect(text).toContainText('The copy: Somebody, day 7, daytime');
  expect(JSON.stringify(n.server.rows())).toBe(there);
  // Without a connection nobody is asked to choose without knowing what.
  await button(page, 'Keep the copy').tap();
  n.way = (route) => route.abort();
  await markStopped(page);
  await button(page, 'Back up now').tap();
  await expect(said(page)).toHaveText('The backup cannot be reached right now. Try again later. Your game is safe on this phone.');
  n.way = null;
  const newer = async (sum: string) => n.server.db.prepare('UPDATE backups SET data = ?, sum = ?').run(await pack(newerCopy()), sum);
  await newer('f'.repeat(16));
  await button(page, 'Back up now').tap();
  await expect(text).toContainText('The copy: a game from a newer version');
  // The same goes for one that cannot be opened: yet another one has come.
  await newer('e'.repeat(16));
  const { asked } = n;
  await button(page, 'Replace it').tap();
  // It was refused, and the page has looked at what is there now.
  await expect.poll(() => n.asked).toBe(asked + 2);
  await expect(text).toContainText('The copy: a game from a newer version');
  expect(n.server.rows()[0]!.sum).toBe('e'.repeat(16));
  await button(page, 'Keep the copy').tap();
  // Deleted from elsewhere: nothing to lose, so nothing to ask.
  n.server.db.prepare('DELETE FROM backups').run();
  await button(page, 'Back up now').tap();
  await expect(said(page)).toHaveText('Your game has been copied.');
});

test('a browser whose database never answers still backs up, and forgets', async ({ page }) => {
  await page.addInitScript(() => {
    const real = indexedDB.open.bind(indexedDB);
    // Only the one for the backup: the game is another matter, see saves.spec.ts.
    indexedDB.open = (name, v) => (name.endsWith('/backup') ? ({} as IDBOpenDBRequest) : real(name, v));
  });
  const n = net();
  const errors = await start(page, n);
  await turnOnSlowly(page);
  await button(page, 'Back up now').tap();
  await expect(said(page)).toHaveText('Your game has been copied.');
  await button(page, 'Forget code').tap();
  await button(page, 'Delete copy too').tap();
  await expect(said(page)).toHaveText('The copy is deleted.');
  expect(n.server.rows()).toEqual([]);
  await page.reload();
  await button(page, 'Backup').tap();
  await expect(button(page, 'Turn on')).toBeVisible();
  expect(errors).toEqual([]);
});
/** It waits three seconds for that database, once, and a slow machine is slower. */
async function turnOnSlowly(page: Page): Promise<void> {
  await button(page, 'Backup').tap();
  await button(page, 'Turn on').tap();
  await expect(page.locator('.code')).toBeVisible({ timeout: 20_000 });
}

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

test.describe('a phone that works is never asked about its own copy', () => {
  /** Goes on for a moment, pauses, and makes a copy: nothing on the way may be a question or a note. */
  async function copyAgain(page: Page, n: Net, go: 'Continue' | 'Resume'): Promise<void> {
    await expect(page.locator('.note')).toHaveCount(0);
    await button(page, go).tap();
    await frames(page, 5);
    await pause(page);
    await expect(page.locator('.note')).toHaveCount(0);
    await copyHere(page, n);
  }
  async function copyHere(page: Page, n: Net): Promise<void> {
    await button(page, 'Backup').tap();
    await button(page, 'Back up now').tap();
    await expect(said(page)).toHaveText('Your game has been copied.');
    await button(page, 'Back').tap();
    const there = n.server.rows()[0]!.sum;
    // What it knows is written down, or the next start would ask.
    await expect.poll(() => page.evaluate(() => localStorage.getItem('still-transmitting/test/backup'))).toContain(`"sum":"${there}"`);
  }

  test('in play and after a reload, also straight from the page that a start leads to', async ({ page }) => {
    const n = net();
    const errors = await start(page, n);
    await turnOn(page);
    await button(page, 'Back').tap();
    for (let i = 0; i < 2; i++) await copyAgain(page, n, 'Resume');
    for (let i = 0; i < 2; i++) {
      await page.reload();
      await expect(button(page, 'Continue')).toBeVisible();
      await copyHere(page, n);
      await copyAgain(page, n, 'Continue');
    }
    expect(errors).toEqual([]);
  });

  test('after an update that changes the game on the phone, with what an earlier version has written down', async ({ page }) => {
    const n = net();
    const errors = await start(page, n);
    await turnOn(page);
    await expect.poll(() => page.evaluate(() => window.__game.saves.trouble)).toBeNull();
    // Another build, and a map that has changed since. The state is made to fit, so it is no longer what lies there.
    type Kept = Parameters<typeof sumOf>[0];
    const there = await page.evaluate(
      () =>
        new Promise<unknown[]>((done) => {
          const r = indexedDB.open('still-transmitting/test', 1);
          r.onsuccess = () => {
            const all = r.result.transaction('saves').objectStore('saves').getAll();
            all.onsuccess = () => done(all.result as unknown[]);
          };
        }),
    );
    const old = (there as Kept[]).map((o) => ({ ...o, build: '2026-01-01 10:00', land: Object.fromEntries(Object.keys(o.land).map((k) => [k, 'other'])) })).map((o) => ({ ...o, sum: sumOf(o) }));
    expect(old.length).toBeGreaterThan(0);
    await page.evaluate(async (old) => {
      const open = (name: string) =>
        new Promise<IDBObjectStore>((done) => {
          const r = indexedDB.open(name, 1);
          r.onsuccess = () => done(r.result.transaction('saves', 'readwrite').objectStore('saves'));
        });
      const ended = (s: IDBObjectStore) => new Promise((done) => (s.transaction.oncomplete = done));
      const key = 'still-transmitting/test/backup';
      const { tick: _, from: __, ...link } = JSON.parse(localStorage.getItem(key)!) as Record<string, unknown>;
      const games = await open('still-transmitting/test');
      games.clear();
      old.forEach((o, i) => games.put(o, i));
      await ended(games);
      const copies = await open(key);
      copies.put(link, 0);
      await ended(copies);
      for (const i of [0, 1]) localStorage.removeItem(`still-transmitting/test/save/${i}`);
      localStorage.setItem(key, JSON.stringify(link));
    }, old);
    await page.reload();
    await expect(button(page, 'Continue')).toBeVisible();
    expect(await page.evaluate(() => window.__game.backup.link!.tick)).toBeUndefined();
    await copyHere(page, n);
    await copyAgain(page, n, 'Continue');
    expect(errors).toEqual([]);
  });

  test('after the browser has put the page to sleep, at whatever moment', async ({ page }) => {
    const n = net();
    const errors = await start(page, n);
    await turnOn(page);
    await button(page, 'Back').tap();
    const cdp = await page.context().newCDPSession(page);
    const sleep = async () => {
      await cdp.send('Page.setWebLifecycleState', { state: 'frozen' });
      // Longer than the game waits for the disk, but not than it waits for the server.
      await new Promise((done) => setTimeout(done, 3500));
      await cdp.send('Page.setWebLifecycleState', { state: 'active' });
    };
    await sleep();
    await copyAgain(page, n, 'Resume');
    // Falls asleep in the middle of a copy.
    await button(page, 'Resume').tap();
    await frames(page, 5);
    await page.evaluate(() => {
      window.__game.pause();
      void window.__game.backup.now(window.__game.sim.state);
    });
    await sleep();
    await copyHere(page, n);
    await page.reload();
    await copyAgain(page, n, 'Continue');
    expect(errors).toEqual([]);
  });
});

test.describe('a game that is found on the phone only after another one has been loaded', () => {
  /** The game's database opens when the test says so, and nobody gives it up before that. */
  const hold = (page: Page) =>
    page.addInitScript(() => {
      const w = window as unknown as { __open: () => void; __later: () => void };
      // Only the first time that the page is opened.
      let held = !sessionStorage.getItem('opened');
      let go: (() => void)[] = [];
      let late: { ms: number; f: () => void }[] = [];
      const timer = window.setTimeout.bind(window);
      window.setTimeout = ((f: () => void, ms = 0) => (held && ms >= 3000 ? -late.push({ ms, f }) : timer(f, ms))) as typeof setTimeout;
      const real = indexedDB.open.bind(indexedDB);
      indexedDB.open = (name, v) => {
        if (!held || name.endsWith('/backup')) return real(name, v);
        const r = { result: null as unknown } as { result: unknown; onsuccess: () => void; onupgradeneeded: () => void; onerror: () => void };
        go.push(() => {
          const q = real(name, v);
          q.onupgradeneeded = () => {
            r.result = q.result;
            r.onupgradeneeded();
          };
          q.onsuccess = () => {
            r.result = q.result;
            r.onsuccess();
          };
        });
        return r as unknown as IDBOpenDBRequest;
      };
      w.__open = () => {
        held = false;
        sessionStorage.setItem('opened', 'yes');
        for (const f of go) f();
        go = [];
      };
      w.__later = () => {
        const due = late.filter((o) => o.ms === 3000);
        late = late.filter((o) => o.ms !== 3000);
        for (const { f } of due) f();
      };
    });
  const call = (page: Page, what: '__open' | '__later') => page.evaluate((what) => (window as unknown as Record<string, () => void>)[what]!(), what);

  test('is not there on a new phone whose database is only slow, so that phone knows its first copy and is asked nothing', async ({ page }) => {
    const n = net();
    await hold(page);
    await start(page, n);
    await button(page, 'Backup').tap();
    await button(page, 'Turn on').tap();
    await expect(said(page)).toHaveText('One moment…');
    await call(page, '__open');
    await expect(page.locator('.code')).toBeVisible();
    const { sum } = n.server.rows()[0]!;
    expect(await page.evaluate(() => window.__game.backup.link!.sum)).toBe(sum);
    await page.reload();
    await button(page, 'Continue').tap();
    await frames(page, 5);
    await pause(page);
    await expect.poll(() => n.server.rows()[0]!.sum).not.toBe(sum);
    await expect(page.locator('.note')).toHaveCount(0);
  });

  /** A phone with an older game that its browser has not handed over yet, at the last question before a later copy is loaded. */
  async function before(page: Page, n: Net): Promise<{ old: number; later: number }> {
    await start(page, n);
    await turnOn(page);
    const old = await tick(page);
    await plant(page, n, (s) => (s.tick += 3 * DAY));
    await expect.poll(() => page.evaluate(() => window.__game.saves.trouble)).toBeNull();
    await hold(page);
    // Nothing in localStorage tells of the game. If it did, the title would wait for that.
    await page.evaluate(() => ['open', 'last', 'save/0', 'save/1'].forEach((k) => localStorage.removeItem(`still-transmitting/test/${k}`)));
    await page.reload();
    await button(page, 'Load a backup').tap();
    await button(page, 'Load').tap();
    await expect(heading(page, 'Load this game?')).toBeVisible();
    await expect(button(page, 'Load it')).toBeEnabled();
    return { old, later: old + 3 * DAY };
  }
  const aside = (page: Page) => page.evaluate(() => window.__game.backup.aside()?.tick ?? null);

  for (const when of ['while the page still waits', 'when the loaded game is open']) {
    test(`is put aside, ${when}, and the loaded one stays`, async ({ page }) => {
      const n = net();
      const { old, later } = await before(page, n);
      await button(page, 'Load it').tap();
      await expect(said(page)).toHaveText('One moment…');
      if (when !== 'while the page still waits') {
        // The three seconds are over.
        await call(page, '__later');
        await expect(heading(page, 'Paused')).toBeVisible();
      }
      await call(page, '__open');
      await expect(page.locator('.note')).toHaveText('Another game was found on this phone and put aside. To go back to it, open Backup and Load a game.');
      expect(await tick(page)).toBe(later);
      expect(await aside(page)).toBe(old);
      // It is said once.
      await button(page, 'Continue').tap();
      await frames(page, 5);
      await pause(page);
      await expect(page.locator('.note')).toHaveCount(0);
      const at = await tick(page);
      await expect.poll(() => page.evaluate(() => window.__game.backup.link!.sum)).toBe(n.server.rows()[0]!.sum);
      await page.reload();
      await expect(button(page, 'Continue')).toBeVisible();
      expect(await tick(page)).toBe(at);
      expect(await aside(page)).toBe(old);
    });
  }

  test('comes up with a word about it if there is no room to put it aside', async ({ page }) => {
    const n = net();
    const { old } = await before(page, n);
    await page.evaluate(() => window.__game.backup.setAside({ ...window.__game.sim.state, tick: 7 }));
    await button(page, 'Load it').tap();
    await expect(said(page)).toHaveText('One moment…');
    await call(page, '__later');
    await expect(heading(page, 'Paused')).toBeVisible();
    await call(page, '__open');
    await expect(page.locator('.note')).toHaveText('There was a game on this phone already, so the one that you loaded was not kept. You can load it again.');
    expect(await tick(page)).toBe(old);
    expect(await aside(page)).toBe(7);
    // And that game does not replace the later copy.
    const there = n.server.rows()[0]!.sum;
    await button(page, 'Continue').tap();
    await frames(page, 5);
    await pause(page);
    await button(page, 'Backup').tap();
    await button(page, 'Back up now').tap();
    await expect(heading(page, 'Replace the copy?')).toBeVisible();
    expect(n.server.rows()[0]!.sum).toBe(there);
  });
});

test('whoever goes back to an earlier game is asked before that takes the place of the later copy', async ({ page }) => {
  const n = net();
  await start(page, n);
  await turnOn(page);
  const old = await tick(page);
  await plant(page, n, (s) => (s.tick += DAY));
  const there = n.server.rows()[0]!.sum;
  await button(page, 'Load a game').tap();
  await button(page, 'Load').tap();
  await button(page, 'Load it').tap();
  await expect(heading(page, 'Paused')).toBeVisible();
  await expect.poll(() => page.evaluate(() => window.__game.backup.link!.sum)).toBe(there);
  await button(page, 'Backup').tap();
  await button(page, 'Load a game').tap();
  await button(page, 'Back to the game from before: Day 1, daytime').tap();
  await button(page, 'Load it').tap();
  await expect(page.locator('.note')).toHaveText('Your backup is further on than this game. Open Backup to choose.');
  expect(await tick(page)).toBe(old);
  // Also once it has been played for longer than the copy.
  await button(page, 'Continue').tap();
  await expect.poll(() => page.evaluate(() => window.__game.backup.link!.failed)).toBe('other');
  await page.evaluate((day) => void (window.__game.sim.state.tick += day), 2 * DAY);
  await frames(page, 3);
  await pause(page);
  await expect(page.locator('.note')).toHaveText(/^Your backup has stopped/);
  await button(page, 'Backup').tap();
  await button(page, 'Back up now').tap();
  await expect(heading(page, 'Replace the copy?')).toBeVisible();
  await expect(page.locator('.page.backup')).toContainText('This phone had the game of the copy, but may have gone back to an earlier one since.');
  expect(n.server.rows()[0]!.sum).toBe(there);
});

for (const [width, height] of [[740, 360], [568, 320], [568, 260]] as const) {
  test(`what is said about a copy that was loaded, or is further on, fits ${width}×${height}`, async ({ page }, info) => {
    await page.setViewportSize({ width, height });
    const n = net();
    await start(page, n);
    await turnOn(page);
    const WIDE = ':root { --sl: 30px !important; font-family: Verdana, "DejaVu Sans", sans-serif !important; }';
    const look = async (what: string) => {
      const bad: string[] = [];
      for (const spaced of ['', '0.12em']) {
        await page.evaluate((spaced) => (document.body.style.letterSpacing = spaced), spaced);
        bad.push(...(await audit(page)).map((b) => `${spaced && 'spaced: '}${b}`));
      }
      await page.evaluate(() => (document.body.style.letterSpacing = ''));
      await page.screenshot({ path: info.outputPath(`${what}.png`) });
      expect.soft(bad, what).toEqual([]);
    };
    await plant(page, n, (s) => {
      s.tick += DAY;
      s.player.name = 'Teodor Lindqvist';
    });
    const at = (await tick(page)) + DAY;
    for (const [what, change] of [['loaded', { loaded: true, tick: at }], ['older', { tick: at }], ['unsure', { loaded: true, failed: 'other' }]] as const) {
      await page.evaluate((change) => {
        const key = 'still-transmitting/test/backup';
        const { loaded: _, ...link } = window.__game.backup.link!;
        localStorage.setItem(key, JSON.stringify({ ...link, n: Date.now() + 1000, failed: null, sum: '', sent: [], tick: 0, ...change }));
      }, change);
      await page.reload();
      await expect(button(page, 'Continue')).toBeVisible();
      await page.addStyleTag({ content: WIDE });
      await expect(page.locator('.note')).toBeVisible();
      await look(`${what} pause`);
      await button(page, 'Backup').tap();
      await look(`${what} backup`);
      await button(page, 'Back up now').tap();
      await expect(heading(page, 'Replace the copy?')).toBeVisible();
      await look(`${what} question`);
      await button(page, 'Keep the copy').tap();
      await button(page, 'Back').tap();
    }
    for (const note of [PUT_ASIDE, NOT_KEPT]) {
      await page.evaluate((note) => window.__game.pages.note(note), note);
      await look(note.slice(0, 7));
    }
    await page.evaluate((note) => (window.__game as unknown as { showNewer(note: string): void }).showNewer(note), NOT_KEPT);
    await look('newer');
  });
}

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
        expect.soft(await audit(page, { inset: { left: side, right: side, top: 0, bottom }, needs: ['h1, h2', 'button'] }), how).toEqual([]);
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

for (const left of [false, true]) {
  test(`what a stopped backup says fits the lowest screen with the largest buttons, for the ${left ? 'left' : 'right'} hand`, async ({ page }, info) => {
    await page.setViewportSize({ width: 568, height: 260 });
    await page.addInitScript((left) => localStorage.setItem('still-transmitting/settings', JSON.stringify({ left, buttons: 'large' })), left);
    const n = net();
    await start(page, n);
    await turnOn(page);
    await plant(page, n, (s) => (s.tick -= 1));
    await markStopped(page);
    const look = async (what: string) => {
      await page.screenshot({ path: info.outputPath(`${what}.png`) });
      expect.soft(await audit(page), what).toEqual([]);
    };
    await page.reload();
    await expect(page.locator('.note')).toHaveText(/^Your backup has stopped/);
    await look('pause');
    await button(page, 'Backup').tap();
    await look('stopped');
    await button(page, 'Back up now').tap();
    await expect(heading(page, 'Replace the copy?')).toBeVisible();
    await look('question');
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
      const bad: string[] = [];
      // The same as in the test above, and the widest that is allowed for.
      for (const spaced of ['', '0.12em']) {
        await page.evaluate((spaced) => (document.body.style.letterSpacing = spaced), spaced);
        bad.push(...(await audit(page)).map((b) => `${spaced && 'spaced: '}${b}`));
      }
      await page.evaluate(() => (document.body.style.letterSpacing = ''));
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
    await look('stopped');
    // With the longest names, and either game the later one.
    for (const days of [-1, 1]) {
      await plant(page, n, (s) => {
        s.tick += days * DAY;
        s.player.name = 'Teodor Lindqvist';
      });
      await button(page, 'Back up now').tap();
      await expect(heading(page, 'Replace the copy?')).toBeVisible();
      await look(`replace ${days}`);
      await button(page, 'Keep the copy').tap();
      await look('kept');
    }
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
