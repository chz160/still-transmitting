import { expect as strict, test, type Page } from '@playwright/test';
import { SIZES } from '../../src/data/controls.ts';
import { FEEL } from '../../src/data/feel.ts';
import type { PhoneSettings } from '../../src/platform/settings.ts';
import { audit, NOTCH } from '../helpers/audit.ts';
import { ON_ISLAND, type TestWindow } from '../helpers/page.ts';
import { CAVE_SCREENS, HUD_SCREENS, show, stage, type Stage } from '../helpers/screens.ts';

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
  // Nor does it keep how hard the tests want it, and that they go past the opening.
  await page.locator('[data-act="normal"]').tap();
  await button(page, 'Skip').tap();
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

test('buttons stay 48 px where even that leaves no room for the rest', async ({ page }) => {
  await stage(page, 568, 230, NOTCH);
  await show(page, HUD_SCREENS.find((s) => s.name.startsWith('eating'))!);
  for (const buttons of SIZES) {
    await page.evaluate((buttons) => (window.__settings.set({ buttons }), window.__frames(2)), buttons);
    const wide = await page.locator('.pad .btn, .corner .btn').evaluateAll((all) => all.filter((b) => b.checkVisibility()).map((b) => [(b as HTMLElement).dataset.b, Math.min(b.clientWidth, b.clientHeight) + 2 * b.clientLeft] as const));
    expect(wide.length).toBeGreaterThan(4);
    expect(wide.filter(([, w]) => w < 48), buttons).toEqual([]);
  }
});

test('where the largest buttons cannot be larger, the page says so, and no longer once there is room', async ({ page }) => {
  const small = page.getByText('This screen is too small for larger buttons.');
  for (const [width, height, said] of [[568, 260, true], [740, 360, false], [915, 412, false]] as const) {
    await stage(page, width, height, NOTCH);
    await button(page, 'Settings').tap();
    await expect(pick(page, 'Large')).toBeVisible();
    await (said ? expect(small).toBeVisible() : expect(small).toBeHidden());
    // What it says has to be so.
    const dodge = await page.evaluate(() => {
      const { root } = window.__game.hud;
      const wide = (['normal', 'large'] as const).map((buttons) => {
        window.__settings.set({ buttons });
        root.hidden = false;
        const { width } = root.querySelector('[data-b=dodge]')!.getBoundingClientRect();
        root.hidden = true;
        return width;
      });
      return wide[1]! / wide[0]!;
    });
    if (said) expect(dodge).toBeLessThan(1.05);
    else expect(dodge).toBeGreaterThan(1.05);
    // Whatever is chosen, it tells what the phone has room for.
    await (said ? expect(small).toBeVisible() : expect(small).toBeHidden());
  }
  // As when the bars of the browser come and go.
  await page.setViewportSize({ width: 568, height: 260 });
  await expect(small).toBeVisible();
  await page.setViewportSize({ width: 740, height: 360 });
  await expect(small).toBeHidden();
});

test('less shaking holds in a cave too, and no shaking goes through its mouth', async ({ page }) => {
  await stage(page);
  const moves = async (lessShake: boolean) => {
    await show(page, { name: '', open: (s) => s.cave() }, { lessShake });
    return page.evaluate(() => {
      const engine = window.__game.engine as unknown as { camera: { position: { x: number; y: number; z: number } }; shake: number; bump: { x: number; y: number }; onEvents(e: object[]): void };
      const s = window.__stage;
      const { position } = engine.camera;
      const p = s.g.sim.state.player;
      const most = () => {
        window.__frames(60);
        const { x, y, z } = position;
        engine.onEvents([{ type: 'playerHurt', x: p.x, y: p.y, damage: 20, dx: 1, dy: 0 }]);
        engine.shake = 0.22;
        return Math.max(...Array.from({ length: 10 }, () => (window.__frames(1), Math.hypot(position.x - x, position.y - y, position.z - z))));
      };
      const inside = most();
      engine.onEvents([{ type: 'playerHurt', x: p.x, y: p.y, damage: 20, dx: 1, dy: 0 }]);
      engine.shake = 0.22;
      const before = Math.hypot(engine.bump.x, engine.bump.y);
      for (let i = 0; i < 40 && (p.area as string) !== 'island'; i++) s.play(1, true);
      return { inside, before, area: p.area as string, after: Math.hypot(engine.bump.x, engine.bump.y) + engine.shake };
    });
  };
  const [still, shaken] = [await moves(true), await moves(false)];
  expect(shaken).toMatchObject({ area: 'island', after: 0 });
  expect(shaken.inside).toBeGreaterThan(0.03);
  expect(shaken.before).toBeGreaterThan(0.03);
  expect(still).toMatchObject({ before: 0, area: 'island', after: 0 });
  expect(still.inside).toBeLessThan(0.001);
});

test('less shaking keeps the camera still when a barrier is struck and gives way and when the spores hit, and a root that cracks is seen and heard', async ({ page }) => {
  await stage(page);
  const moves = async (id: 'rootcellar' | 'choir', lessShake: boolean) => {
    await show(page, { name: '', open: new Function('s', `s.cave('', '${id}')`) as (s: Stage) => void }, { lessShake });
    return page.evaluate(() => {
      const s = window.__stage;
      const { sound, engine } = s.g as unknown as { sound: { log: string[] }; engine: { camera: { position: { x: number; y: number; z: number } }; particles: { bits: unknown[] }; onEvents(e: object[]): void } };
      const { position } = engine.camera;
      const { x, y } = s.g.sim.state.player;
      const node = s.g.sim.area.nodes.find((n) => n.kind === 'rubble')?.tile ?? 0;
      const way = { x, y, dx: 1, dy: 0 };
      const all: Record<string, object> = {
        stroke: { type: 'nodeHit', node, kind: 'rubble', ...way }, cut: { type: 'nodeHit', node, kind: 'growth', ...way }, gone: { type: 'nodeGone', node, kind: 'rubble', ...way },
        spores: { type: 'playerHurt', ...way, damage: 10, by: 'spores' }, cough: { type: 'cough', ...way, damage: 12 }, crack: { type: 'crack', x, y },
      };
      return Object.fromEntries(Object.entries(all).map(([name, e]) => {
        window.__frames(60);
        const from = { ...position };
        sound.log.length = 0;
        const chips = engine.particles.bits.length;
        engine.onEvents([e]);
        s.on(e);
        const seen = engine.particles.bits.length > chips;
        const by = Math.max(...Array.from({ length: 10 }, () => (window.__frames(1), Math.hypot(position.x - from.x, position.y - from.y, position.z - from.z))));
        return [name, { by, seen, heard: sound.log.length > 0 }];
      }));
    });
  };
  for (const id of ['rootcellar', 'choir'] as const) {
    const [still, shaken] = [await moves(id, true), await moves(id, false)];
    for (const [name, { by }] of Object.entries(shaken)) {
      // The ground does not shake because of a dry root.
      if (name !== 'crack') expect(by, name).toBeGreaterThan(0.02);
      expect(still[name]!.by, name).toBeLessThan(0.001);
      expect(still[name], name).toMatchObject({ seen: shaken[name]!.seen, heard: true });
    }
    expect(still.crack!.seen).toBe(true);
  }
});

for (const lessFlash of [false, true]) {
  test(`a blow in the last game and what was said there do not show in a new one${lessFlash ? ', nor its mark with less flashing' : ''}`, async ({ page }) => {
    await stage(page);
    const seen = await page.evaluate((lessFlash) => {
      window.__settings.set({ lessFlash });
      const s = window.__stage;
      const look = () => ({ red: Number(document.querySelector<HTMLElement>('.hurt')!.style.opacity), rim: document.querySelector('.health.struck') !== null, words: document.querySelectorAll('.toast').length });
      s.fresh();
      s.on({ type: 'playerHurt', x: 0, y: 0, damage: 20 });
      s.g.sim.state.player.sinceHurt = 0;
      s.say('Your bag is full');
      window.__frames(5);
      const before = look();
      s.g.restart();
      window.__frames(1);
      return { before, after: look() };
    }, lessFlash);
    expect(seen.before.words).toBe(1);
    expect(lessFlash ? seen.before.rim : seen.before.red > 0.3).toBe(true);
    expect(seen.after).toEqual({ red: 0, rim: false, words: 0 });
  });
}

test('what was said before another window took the game is not said again when it goes on here', async ({ page }) => {
  await stage(page);
  const words = await page.evaluate(() => {
    const { g, ...s } = window.__stage;
    const look = () => document.querySelectorAll('.toast').length;
    s.fresh();
    g.begun = true;
    s.say('Your bag is full');
    window.__frames(1);
    const before = look();
    g.onTrouble('taken');
    // The other window runs a newer version, and the player goes on with the game as it is here.
    g.showNewer();
    s.tap('[data-act=unsaved]');
    window.__frames(1);
    return { before, after: look(), hud: g.hud.root.checkVisibility() };
  });
  expect(words).toEqual({ before: 1, after: 0, hud: true });
});

test('the name of a place waits until nothing is being placed', async ({ page }) => {
  await stage(page);
  await show(page, CAVE_SCREENS.find((s) => s.name === 'placing under the ground')!);
  await expect(page.locator('.banner')).toBeHidden();
  await page.evaluate(() => (window.__stage.g.placing.stop(), window.__frames(2)));
  await expect(page.locator('.banner')).toContainText('The Tidewell');
});
