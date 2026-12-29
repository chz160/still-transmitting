import { expect as strict, test, type Page } from '@playwright/test';
import { SIZES } from '../../src/data/controls.ts';
import { FEEL } from '../../src/data/feel.ts';
import type { PhoneSettings } from '../../src/platform/settings.ts';
import { audit, NOTCH } from '../helpers/audit.ts';
import { ON_ISLAND, type TestWindow } from '../helpers/page.ts';
import { HUD_SCREENS, show, stage, type Stage } from '../helpers/screens.ts';

/** What the settings of the phone do, and that they stay. That each layout fits is in screens.spec.ts, and where the Kept stand then in stalking.spec.ts. */

declare const window: Window & TestWindow & { __settings: PhoneSettings; __stage: Stage; __felt: number[][] };

const expect = strict.configure({ timeout: 20_000 });
test.use(ON_ISLAND);
test.describe.configure({ timeout: 180_000 });

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const flip = (page: Page, name: string) => page.getByRole('switch', { name });
const pick = (page: Page, name: string) => page.getByRole('radio', { name, exact: true });
const frames = (page: Page, n: number, ms = 33) => page.evaluate(([n, ms]) => window.__frames(n!, ms), [n, ms]);

/** What can be seen and measured of the settings, not what is written down about them. */
const shows = (page: Page) => page.evaluate(() => {
  const { hud, engine } = window.__game;
  // On the title page the controls are there, but not shown yet.
  const { hidden } = hud.root;
  hud.root.hidden = false;
  const at = (s: string) => hud.root.querySelector(s)!.getBoundingClientRect();
  const g = window.__game as unknown as { pace: { capped: boolean }; sound: { mixer: unknown } };
  const seen = {
    left: at('[data-b=action]').x < innerWidth / 2 && at('.vitals').x > innerWidth / 2,
    action: Math.round(at('[data-b=action]').width),
    level: engine.settings.quality === 'auto' ? 'auto' : engine.level.name,
    capped: g.pace.capped,
    shake: engine.settings.shake,
    volumes: { ...window.__settings.now.volumes },
    vibration: window.__settings.now.vibration,
    lessFlash: window.__settings.now.lessFlash,
  };
  hud.root.hidden = hidden;
  return seen;
});
const CHOSEN = { left: true, action: 135, level: 'high', capped: false, shake: 0, volumes: { effects: 8, music: 7, ambience: 7 }, vibration: false, lessFlash: true };

test('everything is set by thumb from the title page, shows at once, and stays through a reload, a new game and a loaded backup', async ({ page }) => {
  await stage(page);
  const first = await shows(page);
  expect(first).toMatchObject({ left: false, action: 108, level: 'auto', capped: true, shake: 1, vibration: true, lessFlash: false });
  await button(page, 'Settings').tap();
  await flip(page, 'Left-handed').tap();
  expect(await shows(page)).toEqual({ ...first, left: true });
  await pick(page, 'Large').tap();
  expect((await shows(page)).action).toBe(CHOSEN.action);
  await flip(page, 'Vibration').tap();
  await button(page, 'Picture').tap();
  await pick(page, 'High').tap();
  expect((await shows(page)).level).toBe('high');
  await flip(page, 'Smoother picture').tap();
  await flip(page, 'Less shaking').tap();
  await flip(page, 'Less flashing').tap();
  await button(page, 'Sound').tap();
  await button(page, 'Effects louder').tap();
  const chosen = { ...CHOSEN, volumes: { ...first.volumes, effects: first.volumes.effects + 1 } };
  expect(await shows(page)).toEqual(chosen);
  await button(page, 'Back').tap();
  await expect(button(page, 'Play')).toBeVisible();

  // This game is to be there again after the reload.
  await page.evaluate(() => void delete (window.__game as unknown as { saves: { save?: unknown } }).saves.save);
  await button(page, 'Play').tap();
  await frames(page, 5);
  expect(await page.evaluate(() => JSON.stringify(window.__game.sim.state))).not.toMatch(/buttons|lessFlash|lefty|vibration/);
  await page.reload();
  expect(await shows(page)).toEqual(chosen);
  await button(page, 'Continue').tap();
  await frames(page, 5);
  await button(page, 'Pause').tap();
  // The same page is there as well, with what was chosen.
  await button(page, 'Settings').tap();
  await button(page, 'Controls').tap();
  await expect(flip(page, 'Left-handed')).toHaveAttribute('aria-checked', 'true');
  await expect(pick(page, 'Large')).toHaveAttribute('aria-checked', 'true');
  await expect(flip(page, 'Vibration')).toHaveAttribute('aria-checked', 'false');
  await button(page, 'Picture').tap();
  await expect(pick(page, 'High')).toHaveAttribute('aria-checked', 'true');
  await button(page, 'Back').tap();
  await button(page, 'New game').tap();
  await button(page, 'Start over').tap();
  await frames(page, 5);
  expect(await shows(page)).toEqual(chosen);

  // A game that comes from another phone.
  await page.evaluate(() => {
    const { g } = { g: window.__game as unknown as Stage['g'] };
    g.pause();
    g.backupPages.askLoad(g.sim.state, null);
  });
  await page.locator('.page .go').first().tap();
  await frames(page, 5);
  expect(await shows(page)).toEqual(chosen);
});

test('where the browser keeps nothing they hold until the page is closed, and damaged ones do no harm', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.addInitScript(() => localStorage.setItem('still-transmitting/settings', '{"left":1,"buttons":"huge","quality":"high","lessShake":'));
  await stage(page);
  expect(await shows(page)).toMatchObject({ left: false, action: 108, level: 'auto', shake: 1 });
  await page.addInitScript(() => Object.defineProperty(window, 'localStorage', { get: () => { throw new DOMException('no', 'SecurityError'); } }));
  await page.reload();
  await button(page, 'Settings').tap();
  await flip(page, 'Left-handed').tap();
  await pick(page, 'Small').tap();
  await button(page, 'Back').tap();
  await button(page, 'Play').tap();
  await frames(page, 5);
  expect(await shows(page)).toMatchObject({ left: true, action: 92 });
  await button(page, 'Pause').tap();
  await button(page, 'Settings').tap();
  await expect(flip(page, 'Left-handed')).toHaveAttribute('aria-checked', 'true');
  expect(errors).toEqual([]);
});

test('a phone that asks for less motion gets less shaking and flashing, until the player says otherwise', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await stage(page);
  expect(await shows(page)).toMatchObject({ shake: 0, lessFlash: true });
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await expect.poll(() => shows(page)).toMatchObject({ shake: 1, lessFlash: false });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await expect.poll(() => shows(page)).toMatchObject({ shake: 0, lessFlash: true });
  await button(page, 'Settings').tap();
  await button(page, 'Picture').tap();
  await expect(flip(page, 'Less shaking')).toHaveAttribute('aria-checked', 'true');
  await flip(page, 'Less shaking').tap();
  await page.reload();
  expect(await shows(page)).toMatchObject({ shake: 1, lessFlash: true });
});

test('a quality that was chosen stays, however slow the picture is, and the automatic one goes on from there', async ({ page }) => {
  await page.addInitScript(() => (performance.now = () => 0));
  await stage(page);
  const level = () => page.evaluate(() => window.__game.engine.level.name);
  const play = async (ms: number) => {
    await page.evaluate(() => window.__game.play());
    await frames(page, 700, ms);
    return level();
  };
  const names = new Set<string>();
  for (const quality of ['low', 'medium', 'high'] as const) {
    await page.evaluate((quality) => window.__settings.set({ quality }), quality);
    const at = await level();
    names.add(at);
    expect(await play(60), quality).toBe(at);
  }
  expect(names.size).toBe(3);
  await page.evaluate(() => window.__settings.set({ quality: 'auto' }));
  expect(await play(60)).not.toBe('high');
});

/** Notes what the phone is told to do. */
const feel = (page: Page) => page.addInitScript(() => {
  window.__felt = [];
  Navigator.prototype.vibrate = (how) => window.__felt.push([how].flat() as number[]) > 0;
});
const felt = (page: Page) => page.evaluate(() => window.__felt.splice(0));

test('the phone vibrates when the player is hit, when a blow is coming and when a piece falls nearby, and not when that is switched off', async ({ page }) => {
  await feel(page);
  await stage(page);
  for (const vibration of [true, false]) {
    const now = async (run: string) => {
      await show(page, { name: '', open: new Function('s', run) as () => void }, { vibration });
      return felt(page);
    };
    const want = (...of: (readonly number[])[]) => (vibration ? of : []);
    await felt(page);
    expect(await now("s.on({ type: 'playerHurt', x: 0, y: 0, damage: 20 })")).toEqual(want(FEEL.hurt));
    expect(await now("s.foe('strike')")).toEqual(want(FEEL.coming));
    // As long as it lasts, only once.
    await frames(page, 20);
    expect(await felt(page)).toEqual([]);
    const gone = (d: number) => `const p = s.g.sim.state.player; s.on({ type: 'pieceGone', id: 1, kind: 'wall', x: p.x + ${d}, y: p.y, broken: true })`;
    expect(await now(gone(2))).toEqual(want(FEEL.falls));
    expect(await now(gone(15))).toEqual([]);
  }
});

test('a browser that cannot vibrate has no switch for it, and says so', async ({ page }) => {
  await page.addInitScript(() => delete (Navigator.prototype as { vibrate?: unknown }).vibrate);
  await stage(page);
  await button(page, 'Settings').tap();
  await expect(flip(page, 'Left-handed')).toBeVisible();
  await expect(flip(page, 'Vibration')).toHaveCount(0);
  await expect(page.getByText('Vibration is not possible in this browser.')).toBeVisible();
  // And the moments pass without an error.
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await show(page, HUD_SCREENS.find((s) => s.name.startsWith('just hit'))!);
  expect(errors).toEqual([]);
});

test('less shaking keeps the camera still when the player is hit, and takes away no warning', async ({ page }) => {
  await stage(page);
  const hit = HUD_SCREENS.find((s) => s.name.startsWith('just hit'))!;
  const moves = async (lessShake: boolean) => {
    await show(page, hit, { lessShake });
    return page.evaluate(() => {
      const { engine } = window.__game;
      const { position } = (engine as unknown as { camera: { position: { x: number; z: number } } }).camera;
      const s = window.__stage;
      window.__frames(60);
      const from = { x: position.x, z: position.z };
      document.querySelectorAll('.cues i').forEach((e) => e.remove());
      s.foe('strike');
      const p = s.g.sim.state.player;
      s.on({ type: 'playerHurt', x: p.x, y: p.y, damage: 20, dx: 1, dy: 0 }, { type: 'pieceGone', id: 1, kind: 'wall', x: p.x + 9, y: p.y, broken: true });
      (engine as unknown as { onEvents(e: object[]): void }).onEvents([{ type: 'playerHurt', x: p.x, y: p.y, damage: 20, dx: 1, dy: 0 }]);
      const hurt = document.querySelector<HTMLElement>('.hurt')!;
      let [most, red] = [0, 0];
      for (let i = 0; i < 15; i++) {
        window.__frames(1);
        red = Math.max(red, Number(hurt.style.opacity));
        most = Math.max(most, Math.hypot(position.x - from.x, position.z - from.z));
      }
      const now = [...document.querySelectorAll<HTMLElement>('.cues i')].map((e) => e.dataset.look);
      return { most, warned: s.g.hud.root.querySelector('.btn.dodge.now') !== null, edge: red > 0.5, marks: now };
    });
  };
  const [still, shaken] = [await moves(true), await moves(false)];
  expect(shaken.most).toBeGreaterThan(0.03);
  expect(still.most).toBeLessThan(0.001);
  expect({ ...still, most: 0 }).toEqual({ ...shaken, most: 0 });
  expect(still).toMatchObject({ warned: true, edge: true });
  expect(still.marks.length).toBeGreaterThan(0);
});

test('buttons keep 48 px at every size on every phone, and the largest are larger wherever there is room', async ({ page }) => {
  await stage(page, 740, 360, NOTCH);
  await show(page, HUD_SCREENS[0]!);
  for (const [width, height, inset, grows] of [[740, 360, NOTCH, 1.15], [915, 412, NOTCH, 1.2], [844, 340, NOTCH, 1.05], [568, 320, { ...NOTCH, left: 0, right: 0, bottom: 0 }, 1.05]] as const) {
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: inset });
    await page.setViewportSize({ width, height });
    const widths: number[] = [];
    for (const buttons of SIZES) {
      for (const left of [false, true]) {
        await page.evaluate(([buttons, left]) => (window.__settings.set({ buttons, left }), window.__frames(2)), [buttons, left] as const);
        expect.soft(await audit(page, { inset, needs: ['.vitals', '.corner .btn', '.pad .btn', '.stick'] }), `${width}x${height}, ${buttons}, ${left ? 'left' : 'right'}`).toEqual([]);
      }
      widths.push((await page.locator('[data-b=dodge]').boundingBox())!.width);
    }
    expect(Math.min(...widths), `${width}x${height}`).toBeGreaterThanOrEqual(48);
    expect(widths[1]!, `${width}x${height}`).toBeGreaterThan(widths[0]!);
    expect(widths[2]! / widths[1]!, `${width}x${height}`).toBeGreaterThan(grows);
  }
});
