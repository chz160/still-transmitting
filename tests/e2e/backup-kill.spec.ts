import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Backup } from '../../src/platform/backup.ts';
import { pack, PACKED_TYPE } from '../../src/platform/backupBody.ts';
import { cloneState, seal } from '../../src/sim/save.ts';
import type { GameState } from '../../src/sim/types.ts';
import { backupServer, type BackupServer } from '../helpers/backupServer.ts';
import { countGl, holdFrames, withoutScenes, type TestWindow } from '../helpers/page.ts';

/**
 * A phone whose browser is killed, for real: one with a profile on the disk, and all its processes end at once. A made-up storage would only show what we think
 * that a browser forgets. Chromium writes localStorage down long after the page has written to it.
 *
 * A phone whose power goes loses more: what the browser has handed to the system, and the system not yet to the disk. No test here can switch that off, so
 * backup.spec.ts checks that the browser is asked to wait for the disk, and is done with it before a copy leaves. For a copy that is loaded, `watched` does so here.
 */

declare const window: Window & TestWindow & Watch & { __game: { backup: Backup; saves: { trouble: string | null } } };

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const said = (page: Page) => page.locator('.page').getByRole('status');

/** What `watched` puts on the window. */
interface Watch {
  /** What the page has written down, in turn, and when the pause page was there. */
  __log: string[];
  /** Set to `slow`, the game's database does not get to the end of a write, and nobody gives it up before `__wait`. Set to `never`, it does not answer at all. */
  __database: 'slow' | 'never' | null;
  /** Lets this many ms go by for whoever waits for a slow one. */
  __wait(ms: number): void;
}

/** Sees what the browser itself says about each write, not what it was asked for. */
const watched = (page: Page) =>
  page.addInitScript(() => {
    const log: string[] = (window.__log = []);
    window.__database = null;
    // A slow machine would else give up before the test has looked.
    let waiting: { ms: number; go: () => void }[] = [];
    const real = window.setTimeout.bind(window);
    window.setTimeout = ((go: () => void, ms = 0) => (window.__database === 'slow' && ms >= 3000 ? -waiting.push({ ms, go }) : real(go, ms))) as typeof setTimeout;
    window.__wait = (ms) => {
      const due = waiting.filter((w) => w.ms <= ms);
      waiting = waiting.filter((w) => w.ms > ms);
      for (const w of due) w.go();
    };
    const { transaction } = IDBDatabase.prototype;
    IDBDatabase.prototype.transaction = function (...how) {
      const game = !this.name.endsWith('/backup');
      if (game && window.__database === 'never') return { objectStore: () => ({ get: () => ({}) }) } as unknown as IDBTransaction;
      const t = transaction.apply(this, how);
      if (t.mode !== 'readwrite') return t;
      const what = game ? 'game' : 'copy';
      log.push(`${what}: ${t.durability}`);
      t.addEventListener('complete', () => log.push(`${what}: written`));
      if (!game) return t;
      // One that is asked for something again and again does not end.
      const on = () => {
        if (window.__database === 'slow') t.objectStore('saves').get(0).onsuccess = on;
      };
      t.commit = on;
      return t;
    };
    const { setItem } = Storage.prototype;
    Storage.prototype.setItem = function (key, value) {
      setItem.call(this, key, value);
      if (key.endsWith('/backup')) log.push(`knows ${(JSON.parse(value) as { sum?: string }).sum || 'no copy'}`);
      if (key.includes('/save/')) log.push('game: quick');
    };
    new MutationObserver(() => {
      if (log.at(-1) !== 'paused' && document.querySelector('.page h2')?.textContent.startsWith('Paused')) log.push('paused');
    }).observe(document, { childList: true, subtree: true });
  });

/** What becomes of a copy on its way to the server. */
type Way = 'arrives' | 'is lost' | 'arrives, but the answer is lost';

/** A phone with a browser of its own. */
class Phone {
  readonly server: BackupServer = backupServer();
  way: Way = 'arrives';
  /** Copies that have come to the end of their way. */
  sent = 0;
  /** The browser's databases do not even open, or only the one with the notes about the backup does not. */
  hung: boolean | 'notes' = false;
  /** What the browser has written down of localStorage about the backup, if it is not the latest. It does so when it likes, so a test that needs one certain state has to say which. */
  stored: [key: string, value: string] | null = null;
  private readonly dir = mkdtempSync(join(tmpdir(), 'st-phone-'));
  private context: BrowserContext | null = null;

  constructor(private launch: (dir: string) => Promise<BrowserContext>) {}

  /** Opens the browser, and in it the game: at the page that a start leads to if there is a game. */
  async on(): Promise<Page> {
    this.context = await this.launch(this.dir);
    const page = this.context.pages()[0] ?? (await this.context.newPage());
    await withoutScenes(this.context);
    await countGl(page, false);
    await holdFrames(page);
    await watched(page);
    if (this.hung) {
      await page.addInitScript((all) => {
        const { open } = IDBFactory.prototype;
        IDBFactory.prototype.open = function (name, version) {
          return all || name.endsWith('/backup') ? ({} as IDBOpenDBRequest) : open.call(this, name, version);
        };
      }, this.hung === true);
    }
    if (this.stored) await page.addInitScript(([key, value]) => localStorage.setItem(key, value), this.stored);
    await page.route('**/api/backup', async (route) => {
      const q = route.request();
      const { way } = this;
      const put = q.method() === 'PUT';
      if (!put || way !== 'is lost') {
        const r = await this.server.call({ method: q.method(), headers: await q.allHeaders(), body: q.postDataBuffer() as Uint8Array<ArrayBuffer> | null });
        // The page may be gone by now.
        if (!put || way === 'arrives') await route.fulfill({ status: r.status, headers: Object.fromEntries(r.headers), body: Buffer.from(await r.arrayBuffer()) }).catch(() => {});
      }
      if (put) this.sent++;
    });
    await page.goto('/?map=test');
    return page;
  }

  /** Closes the browser as it should be, which writes everything down. */
  async off(): Promise<void> {
    await this.context?.close();
    this.context = null;
  }

  /** Nothing in this browser gets to do anything any more. */
  async kill(): Promise<void> {
    const mine = () => {
      try {
        return execFileSync('pgrep', ['-f', '--', `--user-data-dir=${this.dir}`], { encoding: 'utf8' }).trim().split('\n').map(Number);
      } catch {
        // There is none.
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
    this.context = null;
  }

  async bin(): Promise<void> {
    await this.off();
    rmSync(this.dir, { recursive: true, force: true, maxRetries: 5 });
  }
}

let phone: Phone;
test.beforeEach(({ playwright, baseURL }) => {
  // Each start of the browser takes a while on a busy machine, and there are three.
  test.setTimeout(240_000);
  phone = new Phone((dir) =>
    playwright.chromium.launchPersistentContext(dir, {
      baseURL, viewport: { width: 740, height: 360 }, hasTouch: true, isMobile: true, serviceWorkers: 'block',
      args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
    }),
  );
});
test.afterEach(() => phone.bin());

/** Plays for a moment, so that the next copy is another one, and pauses. */
async function play(page: Page, start: 'Play' | 'Continue'): Promise<void> {
  await button(page, start).tap();
  await page.evaluate(() => Object.assign(window.__game.sim.state, { kept: [], visits: null }));
  await page.evaluate(() => window.__frames(5));
  await page.evaluate(() => window.__game.pause());
  // Nothing has gone wrong with the save so far. That it has arrived is not said by this.
  await expect.poll(() => page.evaluate(() => window.__game.saves.trouble)).toBeNull();
}

/** A phone with a backup that was made long enough ago for the browser to have written everything down. Gives the code as it is shown. */
async function withBackup(): Promise<string> {
  const page = await phone.on();
  await play(page, 'Play');
  await button(page, 'Backup').tap();
  await button(page, 'Turn on').tap();
  const code = (await page.locator('.code').textContent())!;
  await phone.off();
  return code;
}

for (const way of ['is lost', 'arrives, but the answer is lost', 'arrives'] as const) {
  test(`a phone whose browser is killed when a copy ${way} still knows its own copy afterwards`, async () => {
    const code = await withBackup();
    let page = await phone.on();
    await play(page, 'Continue');
    // The pause has sent one by itself, and the game has the answer.
    await expect.poll(() => phone.sent).toBe(2);
    const first = phone.server.rows()[0]!.sum;
    await expect.poll(() => page.evaluate(() => window.__game.backup.link!.sum)).toBe(first);
    await button(page, 'Continue').or(button(page, 'Resume')).tap();
    await page.evaluate(() => window.__frames(5));
    await page.evaluate(() => window.__game.pause());
    phone.way = way;
    await button(page, 'Backup').tap();
    await button(page, 'Back up now').tap();
    if (way === 'arrives') await expect(said(page)).toHaveText('Your game has been copied.');
    else await expect.poll(() => phone.sent).toBe(3);
    await phone.kill();
    const there = phone.server.rows()[0]!.sum;
    if (way === 'is lost') expect(there).toBe(first);
    else expect(there).not.toBe(first);

    phone.way = 'arrives';
    page = await phone.on();
    await play(page, 'Continue');
    await expect(page.locator('.note')).toHaveCount(0);
    await button(page, 'Backup').tap();
    await expect(page.locator('.code')).toHaveText(code);
    await button(page, 'Back up now').tap();
    await expect(said(page)).toHaveText('Your game has been copied.');
    expect(phone.server.rows()).toHaveLength(1);
    expect(phone.server.rows()[0]!.sum).not.toBe(there);
  });
}

test('a code that was just shown is still there after the browser was killed, and one that was just forgotten does not come back', async () => {
  let page = await phone.on();
  await play(page, 'Play');
  // The browser is closed without a word to the page, so nothing else would wait for this.
  await expect.poll(() => page.evaluate(() => window.__log.includes('game: written')), { timeout: 20_000 }).toBe(true);
  await phone.off();
  page = await phone.on();
  await button(page, 'Backup').tap();
  await button(page, 'Turn on').tap();
  const code = (await page.locator('.code').textContent())!;
  await phone.kill();

  page = await phone.on();
  await button(page, 'Backup').tap();
  await expect(page.locator('.code')).toHaveText(code);
  await phone.off();

  page = await phone.on();
  await button(page, 'Backup').tap();
  await button(page, 'Forget code').tap();
  await button(page, 'Delete copy too').tap();
  await expect(said(page)).toHaveText('The copy is deleted.');
  await phone.kill();

  page = await phone.on();
  await button(page, 'Backup').tap();
  await expect(button(page, 'Turn on')).toBeVisible();
  await expect(page.locator('.code')).toHaveCount(0);
});

test.describe('loading a later copy of the same game', () => {
  const tick = (page: Page) => page.evaluate(() => window.__game.sim.state.tick);
  const log = (page: Page) => page.evaluate(() => window.__log);
  const link = (page: Page) => page.evaluate(() => window.__game.backup.link!);
  /** The copy that is there, and when its game was. */
  let copy: { sum: string; tick: number };

  /** A phone with an older game, whose copy another phone has renewed three days further on. It stands before the last question. With `played` the older game has gone on since the start, so this page keeps it. */
  async function before(played = false): Promise<Page> {
    await withBackup();
    const page = await phone.on();
    if (played) {
      await play(page, 'Continue');
      // The pause has sent a copy by itself, and the game has the answer.
      await expect.poll(async () => phone.sent === 2 && (await link(page)).sum === phone.server.rows()[0]!.sum).toBe(true);
    }
    const { code, sum } = await link(page);
    const later = cloneState(JSON.parse(await page.evaluate(() => JSON.stringify(window.__game.sim.state))) as GameState);
    later.tick += 480 * 30 * 3;
    const saved = seal(later, 0, '', '2026-12-01 10:00');
    const headers = { authorization: `Bearer ${code}`, 'content-type': PACKED_TYPE, 'x-replaces': sum };
    expect((await phone.server.call({ method: 'PUT', headers, body: await pack(JSON.stringify(saved)) })).status).toBe(200);
    copy = { sum: saved.sum, tick: later.tick };
    await button(page, 'Backup').tap();
    await button(page, 'Load a game').tap();
    await button(page, 'Load').tap();
    await expect(page.getByRole('heading', { name: 'Load this game?' })).toBeVisible();
    await page.evaluate(() => void (window.__log.length = 0));
    return page;
  }

  test('puts the game on the disk before the phone knows the copy, and the note about that too', async () => {
    const page = await before();
    await button(page, 'Load it').tap();
    await expect.poll(() => log(page)).toContain('copy: written');
    expect(await log(page)).toEqual(['game: strict', 'game: written', `knows ${copy.sum}`, 'copy: strict', 'paused', `knows ${copy.sum}`, 'copy: written']);
    expect(await tick(page)).toBe(copy.tick);
  });

  test('a phone that is killed before the game is written down comes back with the older one, and asks before it replaces the later copy', async () => {
    let page = await before();
    const old = await tick(page);
    await page.evaluate(() => void (window.__database = 'slow'));
    await button(page, 'Load it').tap();
    await expect.poll(() => log(page)).toContain('game: strict');
    // It is too late to turn back, and nothing else can be pressed.
    await expect(said(page)).toHaveText('One moment…');
    await expect(page.locator('.backup button')).toHaveCount(2);
    await expect(page.locator('.backup button:enabled')).toHaveCount(0);
    expect(await log(page)).toEqual(['game: strict']);
    // After a moment the game goes on without that, and the phone does not claim to know the copy.
    await page.evaluate(() => window.__wait(3000));
    await expect.poll(() => log(page)).toContain('paused');
    expect(await log(page)).not.toContain('game: written');
    expect((await link(page)).sum).not.toBe(copy.sum);
    expect(await tick(page)).toBe(copy.tick);
    await phone.kill();

    page = await phone.on();
    expect(await tick(page)).toBe(old);
    // Nobody has to find out by themselves that this is not the game that they had.
    await expect(page.locator('.note')).toHaveText('This is not the game that you loaded. That one is still in your backup. Open Backup to load it again.');
    await play(page, 'Continue');
    await button(page, 'Backup').tap();
    await button(page, 'Back up now').tap();
    await expect(page.getByRole('heading', { name: 'Replace the copy?' })).toBeVisible();
    await expect(page.locator('.page.backup')).toContainText('You loaded the copy here, but this phone could not store that game for good.');
    expect(phone.server.rows()[0]!.sum).toBe(copy.sum);
  });

  test('a phone that is killed right after the game is there goes on with it, and with its copy', async () => {
    let page = await before();
    await button(page, 'Load it').tap();
    await expect.poll(() => log(page)).toContain('copy: written');
    await phone.kill();

    page = await phone.on();
    expect(await tick(page)).toBe(copy.tick);
    await play(page, 'Continue');
    await button(page, 'Backup').tap();
    await button(page, 'Back up now').tap();
    await expect(said(page)).toHaveText('Your game has been copied.');
    expect(phone.server.rows()[0]!.sum).not.toBe(copy.sum);
  });

  test('leaving the page before the game is written down does not put the older one over it, and Escape does not lead back to that', async () => {
    let page = await before(true);
    await page.evaluate(() => void (window.__database = 'slow'));
    await button(page, 'Load it').tap();
    await expect.poll(() => log(page)).toContain('game: strict');
    await page.evaluate(() => ['blur', 'pagehide'].forEach((name) => window.dispatchEvent(new Event(name))));
    await page.keyboard.press('Escape');
    await expect(said(page)).toHaveText('One moment…');
    await page.evaluate(() => void (window.__database = null));
    await expect.poll(() => log(page)).toContain('copy: written');
    expect(await log(page)).toEqual(['game: strict', 'game: written', `knows ${copy.sum}`, 'copy: strict', 'paused', `knows ${copy.sum}`, 'copy: written']);
    expect(await tick(page)).toBe(copy.tick);
    await phone.kill();

    page = await phone.on();
    expect(await tick(page)).toBe(copy.tick);
  });

  /** Loads the copy while the game's database does not answer, and waits until the game is in the other place and the phone has noted what it knows. */
  async function loadWithout(page: Page): Promise<void> {
    await page.evaluate(() => void (window.__database = 'never'));
    await button(page, 'Load it').tap();
    await expect(page.getByRole('heading', { name: 'Paused' })).toBeVisible({ timeout: 20_000 });
    expect(await tick(page)).toBe(copy.tick);
    // That place gets the game only once the database has been given up, and the player has not waited for that.
    await expect.poll(() => log(page), { timeout: 30_000 }).toContain('game: quick');
    const all = await log(page);
    expect(all.indexOf('paused')).toBeGreaterThanOrEqual(0);
    expect(all.indexOf('paused')).toBeLessThan(all.indexOf('game: quick'));
    // Comes after everything that has to do with the copy that was loaded, and changes nothing.
    await page.evaluate(() => window.__game.backup.fetch(window.__game.backup.link!.code));
  }

  test('works with a database that never answers, waits for it only a moment, and asks once before it replaces the copy', async () => {
    const page = await before();
    await loadWithout(page);
    expect(await log(page)).not.toContain(`knows ${copy.sum}`);
    await play(page, 'Continue');
    await button(page, 'Backup').tap();
    await button(page, 'Back up now').tap();
    await button(page, 'Replace it').tap();
    await expect(said(page)).toHaveText('Your game has been copied.', { timeout: 20_000 });
    const { sum } = phone.server.rows()[0]!;
    expect(sum).not.toBe(copy.sum);
    await button(page, 'Back').tap();
    await button(page, 'Resume').tap();
    await page.evaluate(() => window.__frames(5));
    await page.evaluate(() => window.__game.pause());
    await button(page, 'Backup').tap();
    await button(page, 'Back up now').tap();
    await expect(said(page)).toHaveText('Your game has been copied.', { timeout: 20_000 });
    expect(phone.server.rows()[0]!.sum).not.toBe(sum);
  });

  test('a phone that is killed while its database does not answer asks before it replaces the later copy, whichever game is back', async () => {
    let page = await before();
    await loadWithout(page);
    await phone.kill();

    // The browser writes localStorage down when it likes, so as a rule the older game is back. On a slow machine it may be the loaded one.
    page = await phone.on();
    await play(page, 'Continue');
    await button(page, 'Backup').tap();
    await button(page, 'Back up now').tap();
    await expect(page.getByRole('heading', { name: 'Replace the copy?' })).toBeVisible();
    expect(phone.server.rows()[0]!.sum).toBe(copy.sum);
  });
});

test.describe('a copy of a game that is not on the disk', () => {
  const tick = (page: Page) => page.evaluate(() => window.__game.sim.state.tick);

  /** A phone whose game goes on and is copied, while the game's database does not get to the end of a write. Gives when the game was that is on the disk. */
  async function ahead(database: 'slow' | 'never'): Promise<{ page: Page; old: number }> {
    await withBackup();
    const page = await phone.on();
    const old = await tick(page);
    await page.evaluate((how) => void (window.__database = how), database);
    await button(page, 'Continue').tap();
    await page.evaluate(() => Object.assign(window.__game.sim.state, { kept: [], visits: null }));
    await page.evaluate(() => window.__frames(60));
    // The pause sends a copy by itself.
    await page.evaluate(() => window.__game.pause());
    // Time enough for the phone to give up waiting for the disk, if it does wait.
    await expect
      .poll(async () => {
        await page.evaluate(() => window.__wait(3000));
        return phone.sent;
      }, { timeout: 30_000 })
      .toBe(2);
    return { page, old };
  }

  const text = (page: Page) => page.locator('.page.backup');
  /** All that the phone has written down about its copies. */
  const noted = (page: Page) => page.evaluate(() => JSON.stringify(window.__game.backup.link));
  const log = (page: Page) => page.evaluate(() => window.__log);

  test('is not known to the phone before the game is on the disk, and does not leave before that either', async () => {
    await withBackup();
    const page = await phone.on();
    await play(page, 'Continue');
    await expect.poll(async () => phone.sent === 2 && (await page.evaluate(() => window.__game.backup.link!.sum)) === phone.server.rows()[0]!.sum).toBe(true);
    // Comes after everything that has to do with that copy, and changes nothing.
    await page.evaluate(() => window.__game.backup.fetch(window.__game.backup.link!.code));
    await page.evaluate(() => void (window.__log.length = 0));
    await button(page, 'Resume').tap();
    await page.evaluate(() => window.__frames(5));
    await page.evaluate(() => window.__game.pause());
    // An ordinary save, as quick as ever. All of it is over before the copy is asked for, or it could be taken for a part of that.
    await expect.poll(async () => (await log(page)).filter((o) => o.startsWith('game'))).toEqual(['game: default', 'game: written']);
    await button(page, 'Backup').tap();
    await expect(button(page, 'Back up now')).toBeVisible();
    await page.evaluate(() => void (window.__log.length = 0));
    await button(page, 'Back up now').tap();
    await expect(said(page)).toHaveText('Your game has been copied.');
    const all = await log(page);
    expect(all.slice(0, 2)).toEqual(['game: strict', 'game: written']);
    expect(all.findIndex((o) => o.startsWith('knows'))).toBe(2);
    expect(all.filter((o) => o.startsWith('game'))).toHaveLength(2);
    expect(all).toContain(`knows ${phone.server.rows()[0]!.sum}`);
  });

  test('is not replaced without asking by a phone that is killed and comes back with an older game', async () => {
    const before = await ahead('slow');
    let { page } = before;
    const { old } = before;
    const { sum } = phone.server.rows()[0]!;
    // The page that made it goes on renewing it: its own game is the later one.
    await button(page, 'Backup').tap();
    await button(page, 'Back up now').tap();
    await expect
      .poll(async () => {
        await page.evaluate(() => window.__wait(3000));
        return said(page).textContent();
      }, { timeout: 30_000 })
      .toBe('Your game has been copied.');
    expect(phone.server.rows()[0]!.sum).toBe(sum);
    await phone.kill();

    page = await phone.on();
    expect(await tick(page)).toBe(old);
    expect(await noted(page)).not.toContain(sum);
    await play(page, 'Continue');
    await button(page, 'Backup').tap();
    await button(page, 'Back up now').tap();
    await expect(page.getByRole('heading', { name: 'Replace the copy?' })).toBeVisible();
    await expect(text(page)).toContainText('This phone had the game of the copy, but may have gone back to an earlier one since.');
    await expect(text(page)).toContainText('The copy is a little further on.');
    expect(phone.server.rows()[0]!.sum).toBe(sum);
    // Once is enough.
    await button(page, 'Replace it').tap();
    await expect(said(page)).toHaveText('Your game has been copied.');
    await button(page, 'Back').tap();
    await expect(page.locator('.note')).toHaveCount(0);
    await button(page, 'Resume').tap();
    await page.evaluate(() => window.__frames(5));
    await page.evaluate(() => window.__game.pause());
    await button(page, 'Backup').tap();
    await button(page, 'Back up now').tap();
    await expect(said(page)).toHaveText('Your game has been copied.');
  });

  test('is asked about again after a restart if the database did not work when the player replaced it', async () => {
    let { page } = await ahead('never');
    // A later copy from elsewhere, which the player gives up.
    const later = cloneState(JSON.parse(await page.evaluate(() => JSON.stringify(window.__game.sim.state))) as GameState);
    later.tick += 480 * 30;
    const saved = seal(later, 0, '', 'x');
    phone.server.db.prepare('UPDATE backups SET data = ?, sum = ?').run(await pack(JSON.stringify(saved)), saved.sum);
    await button(page, 'Backup').tap();
    await button(page, 'Back up now').tap();
    await button(page, 'Replace it').tap({ timeout: 20_000 });
    await expect(said(page)).toHaveText('Your game has been copied.', { timeout: 20_000 });
    const { sum } = phone.server.rows()[0]!;
    await phone.kill();

    page = await phone.on();
    expect(await noted(page)).not.toContain(sum);
    await play(page, 'Continue');
    await button(page, 'Backup').tap();
    await button(page, 'Back up now').tap();
    await expect(page.getByRole('heading', { name: 'Replace the copy?' })).toBeVisible();
    expect(phone.server.rows()[0]!.sum).toBe(sum);
  });

  test('is not replaced without asking by an older game that was played on for longer while the database did not answer', async () => {
    await withBackup();
    let page = await phone.on();
    await button(page, 'Continue').tap();
    await page.evaluate(() => Object.assign(window.__game.sim.state, { kept: [], visits: null }));
    await page.evaluate(() => window.__frames(5));
    // The player looks at another app for a moment. This is the older game, in the quick place.
    await page.evaluate(() => window.__game.pause(true));
    await expect.poll(() => phone.sent).toBe(2);
    await button(page, 'Resume').tap();
    await page.evaluate(() => window.__frames(60));
    await page.evaluate(() => window.__game.pause());
    await button(page, 'Backup').tap();
    await button(page, 'Back up now').tap();
    await expect(said(page)).toHaveText('Your game has been copied.');
    const { sum } = phone.server.rows()[0]!;
    const copied = await tick(page);
    // The browser has written localStorage down.
    await phone.off();

    phone.hung = true;
    page = await phone.on();
    await button(page, 'Play the older one').tap({ timeout: 60_000 });
    expect(await tick(page)).toBeLessThan(copied);
    await button(page, 'Continue').tap();
    await page.evaluate(() => Object.assign(window.__game.sim.state, { kept: [], visits: null }));
    await page.evaluate(() => window.__frames(150));
    expect(await tick(page)).toBeGreaterThan(copied);
    const quick = async () => (await log(page)).filter((o) => o === 'game: quick').length;
    const before = await quick();
    await page.evaluate(() => window.__game.pause(true));
    await expect.poll(quick).toBeGreaterThan(before);
    await phone.off();

    phone.hung = false;
    page = await phone.on();
    await expect(button(page, 'Continue')).toBeVisible();
    expect(await tick(page)).toBeGreaterThan(copied);
    await play(page, 'Continue');
    await button(page, 'Backup').tap();
    await button(page, 'Back up now').tap();
    await expect(page.getByRole('heading', { name: 'Replace the copy?' })).toBeVisible();
    await expect(text(page)).toContainText('This phone is a little further on.');
    expect(phone.server.rows()[0]!.sum).toBe(sum);
    await button(page, 'Replace it').tap();
    await expect(said(page)).toHaveText('Your game has been copied.');
    expect(phone.server.rows()[0]!.sum).not.toBe(sum);
  });

  test('is not replaced without asking when the backup is turned on again, because the phone has kept no more than the new code and the database does not answer', async () => {
    let page = await phone.on();
    await play(page, 'Play');
    phone.way = 'is lost';
    await button(page, 'Backup').tap();
    await button(page, 'Turn on').tap();
    await expect.poll(() => phone.sent).toBe(1);
    const early = await page.evaluate(() => Object.entries(localStorage as unknown as Record<string, string>).find(([key]) => key.endsWith('/backup'))!);
    // No backup yet, only a new code and the checksum of the one copy that was sent under it.
    expect(JSON.parse(early[1])).toEqual({ n: expect.any(Number), fresh: expect.any(String), sent: [expect.any(String)], of: expect.any(Object) });
    await phone.off();

    phone.way = 'arrives';
    page = await phone.on();
    await button(page, 'Continue').tap();
    await page.evaluate(() => Object.assign(window.__game.sim.state, { kept: [], visits: null }));
    await page.evaluate(() => window.__frames(5));
    // This is the older game, in the quick place.
    await page.evaluate(() => window.__game.pause(true));
    await button(page, 'Resume').tap();
    await page.evaluate(() => window.__frames(60));
    await page.evaluate(() => window.__game.pause());
    await button(page, 'Backup').tap();
    await button(page, 'Turn on').tap();
    await expect(said(page)).toHaveText('Your game has a copy now. Write the code down.');
    const code = (await page.locator('.code').textContent())!;
    const { sum } = phone.server.rows()[0]!;
    const copied = await tick(page);
    // Closed as it should be, or it would be up to chance whether the older game is there. What the browser has not written down of the backup comes with `stored`.
    await phone.off();

    phone.hung = true;
    phone.stored = early;
    page = await phone.on();
    await button(page, 'Play the older one').tap({ timeout: 60_000 });
    expect(await tick(page)).toBeLessThan(copied);
    await button(page, 'Continue').tap();
    await page.evaluate(() => Object.assign(window.__game.sim.state, { kept: [], visits: null }));
    await page.evaluate(() => window.__frames(5));
    await page.evaluate(() => window.__game.pause());
    await button(page, 'Backup').tap();
    await button(page, 'Turn on').tap();
    // The code that the player has written down, and no claim that this game is safe there.
    await expect(page.locator('.code')).toHaveText(code, { timeout: 30_000 });
    await expect(said(page)).toHaveText('This phone does not know the copy, so it no longer renews it. Back up now shows both games first.');
    expect(phone.server.rows()[0]!.sum).toBe(sum);
    await button(page, 'Back up now').tap();
    await expect(page.getByRole('heading', { name: 'Replace the copy?' })).toBeVisible({ timeout: 30_000 });
    await expect(text(page)).toContainText('The copy is a little further on.');
    expect(phone.server.rows()[0]!.sum).toBe(sum);
    await button(page, 'Replace it').tap();
    await expect(said(page)).toHaveText('Your game has been copied.', { timeout: 30_000 });
    expect(phone.server.rows()).toHaveLength(1);
    expect(phone.server.rows()[0]!.sum).not.toBe(sum);
  });

  test('is not replaced without asking by another game when the backup is turned on again, because the database with the notes only answers in the next visit and is empty', async () => {
    phone.hung = 'notes';
    let page = await phone.on();
    await play(page, 'Play');
    phone.way = 'arrives, but the answer is lost';
    await button(page, 'Backup').tap();
    await button(page, 'Turn on').tap();
    await expect.poll(() => phone.sent, { timeout: 30_000 }).toBe(1);
    const early = await page.evaluate(() => Object.entries(localStorage as unknown as Record<string, string>).find(([key]) => key.endsWith('/backup'))!);
    const { fresh, code: none } = JSON.parse(early[1]) as { fresh: string; code?: string };
    expect(none).toBeUndefined();
    phone.way = 'arrives';
    await button(page, 'Turn on').tap();
    const code = (await page.locator('.code').textContent({ timeout: 30_000 }))!;
    expect(await page.evaluate(() => window.__game.backup.link!.code)).toBe(fresh);
    const { sum } = phone.server.rows()[0]!;
    await phone.off();

    phone.hung = false;
    phone.stored = early;
    page = await phone.on();
    await button(page, 'New game').tap();
    await button(page, 'Start over').tap();
    await page.evaluate(() => Object.assign(window.__game.sim.state, { kept: [], visits: null }));
    await page.evaluate(() => window.__frames(5));
    await page.evaluate(() => window.__game.pause());
    await button(page, 'Backup').tap();
    await button(page, 'Turn on').tap();
    // The code that the player may have written down, and no claim that this game is safe there.
    await expect(page.locator('.code')).toHaveText(code, { timeout: 30_000 });
    await expect(said(page)).toHaveText('This phone does not know the copy, so it no longer renews it. Back up now shows both games first.');
    expect(phone.server.rows()[0]!.sum).toBe(sum);
    await button(page, 'Back up now').tap();
    await expect(page.getByRole('heading', { name: 'Replace the copy?' })).toBeVisible();
    expect(phone.server.rows()).toHaveLength(1);
    expect(phone.server.rows()[0]!.sum).toBe(sum);
  });
});
