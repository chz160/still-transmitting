import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Backup } from '../../src/platform/backup.ts';
import { backupServer, type BackupServer } from '../helpers/backupServer.ts';
import { countGl, holdFrames, withoutScenes, type TestWindow } from '../helpers/page.ts';

/**
 * A phone whose browser is killed, for real: one with a profile on the disk, and all its processes end at once. A made-up storage would only show what we think
 * that a browser forgets. Chromium writes localStorage down long after the page has written to it.
 *
 * A phone whose power goes loses more: what the browser has handed to the system, and the system not yet to the disk. No test here can switch that off, so
 * backup.spec.ts checks that the browser is asked to wait for the disk, and is done with it before a copy leaves.
 */

declare const window: Window & TestWindow & { __game: { backup: Backup; saves: { trouble: string | null } } };

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const said = (page: Page) => page.locator('.page').getByRole('status');

/** What becomes of a copy on its way to the server. */
type Way = 'arrives' | 'is lost' | 'arrives, but the answer is lost';

/** A phone with a browser of its own. */
class Phone {
  readonly server: BackupServer = backupServer();
  way: Way = 'arrives';
  /** Copies that have come to the end of their way. */
  sent = 0;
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
  // The game itself is safe before anything else happens.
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
