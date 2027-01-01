import { readFileSync } from 'node:fs';
import { expect as strict, test, type Page } from '@playwright/test';
import { ENDS, WARNING, type EndId } from '../../src/data/after.ts';
import { SILENCED, TRANSMITTED } from '../../src/data/endings.ts';
import { getArea } from '../../src/sim/world/world.ts';
import { cloneState } from '../../src/sim/save.ts';
import { applyNow } from '../../src/sim/systems/commands.ts';
import { setWeather } from '../../src/sim/systems/weather.ts';
import { tellWhere } from '../../src/sim/systems/ending.ts';
import type { Sim } from '../../src/sim/sim.ts';
import type { GameState } from '../../src/sim/types.ts';
import { ASLEEP } from '../../src/ui/pages.ts';
import { EASY, stored } from '../helpers/address.ts';
import { standAt } from '../helpers/build.ts';
import { inTheRoom, ROOM } from '../helpers/chamber.ts';
import { audit, NO_INSET, NOTCH } from '../helpers/audit.ts';
import { countGl, holdFrames, ON_ISLAND } from '../helpers/page.ts';
import { AWAY, button, frames, long, mode, state, until, type SceneWindow } from '../helpers/scenes.ts';
import { PAGE_SCREENS, settle, show, stage, WIDE } from '../helpers/screens.ts';

/** The choice at the root, both endings, the credits and the way back, as they are seen and touched. The rules are in tests/sim/ending.test.ts, and the words in tests/unit/credits.test.ts. */

declare const window: SceneWindow & { __game: { show(sim: object): void } };
/** What the picture is made of, which the game keeps to itself. */
interface Parts {
  chamber: { vale: { group: { visible: boolean } } };
  landmarks: { lamps: { visible: boolean } };
}

const expect = strict.configure({ timeout: 20_000 });
test.use({ storageState: stored(EASY) });
test.describe.configure({ timeout: 240_000 });

const budgets = JSON.parse(readFileSync('docs/budgets.json', 'utf8')) as Record<'drawCalls' | 'triangles', number>;
const HEART = getArea('choir').cave!.decor.find((d) => d.kind === 'heart')!;
const MAST = getArea('island').places.find((p) => p.id === 'mast')!;
const SCENES = { silence: SILENCED, transmit: TRANSMITTED };

/** He sits, and somebody stands at the root. */
function atTheRoot({ seed = 1, fit = true } = {}): Sim {
  const sim = inTheRoom({ seed, stage: 4 });
  sim.state.caves.sump = { ...structuredClone(sim.state.caves.choir!), laid: ['modulator', 'filterMask'] };
  if (fit) sim.state.player.pack.push({ item: 'modulator', n: 1 });
  sim.state.story.heard = true;
  standAt(sim, HEART.x + 2.3, HEART.y, Math.PI);
  return sim;
}
/** Back on the shore, with what they chose. */
function after(end: EndId): Sim {
  const sim = atTheRoot();
  applyNow(sim, [{ type: 'choose', end }]);
  applyNow(sim, [{ type: 'return' }]);
  return sim;
}

async function open(page: Page, sim: Sim, draw = false): Promise<void> {
  await countGl(page, draw);
  await holdFrames(page);
  await page.addInitScript(() => (Element.prototype.requestFullscreen = () => Promise.resolve()));
  await page.goto('/');
  await load(page, sim);
}
async function load(page: Page, sim: Sim): Promise<void> {
  await page.evaluate((game) => {
    const g = window.__game;
    const S = g.sim.constructor as new (state: object) => object;
    g.show(new S(game));
    g.play();
    const models = g.engine.models as unknown as { todo: unknown[]; step(): void };
    while (models.todo.length) models.step();
    window.__frames(3);
  }, cloneState(sim.state));
}
const end = async (page: Page) => (JSON.parse(await state(page)) as GameState).finale.end;
const main = (page: Page) => page.locator('.btn.main');
const choice = (page: Page) => page.locator('.page.decide:not(.surely)');
const surely = (page: Page) => page.locator('.page.surely');
const card = (page: Page, of: EndId) => choice(page).locator(`[data-act=${of}]`);
/** The page has come up under a thumb, and does nothing for a moment after it can be seen. */
async function awake(page: Page): Promise<void> {
  await frames(page, 1);
  await page.waitForTimeout(ASLEEP + 150);
}
/** A finger on the screen there, for so many frames. */
async function finger(page: Page, x: number, y: number, n: number): Promise<void> {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
  await frames(page, n);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await frames(page, 2);
}
async function press(page: Page, n = 4): Promise<{ x: number; y: number }> {
  // The thumb has been up for a moment.
  await frames(page, 3);
  await expect(main(page)).toHaveAttribute('data-verb', 'decide');
  const box = (await main(page).boundingBox())!;
  const at = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  await finger(page, at.x, at.y, n);
  await expect(choice(page)).toBeVisible();
  return at;
}

for (const [width, height, left, font] of [[915, 412, false, ''], [915, 412, true, ''], [740, 360, true, ''], [568, 260, false, WIDE], [568, 260, true, '']] as const) {
  test(`two steps, away from each other, and nothing happens by accident, at ${width}x${height}, ${left ? 'left' : 'right'}-handed${font && ', in a wide font'}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await open(page, atTheRoot());
    await page.evaluate(([left, font]) => {
      window.__settings.set({ left });
      if (font) document.body.style.fontFamily = `"${font}"`;
    }, [left, font] as const);
    // The thumb that opened it is held for a long time, and taps once more at once.
    const thumb = await press(page, 60);
    await page.touchscreen.tap(thumb.x, thumb.y);
    await expect(choice(page)).toBeVisible();

    // Both are as large, as high and as near to the edge, and look the same.
    const [a, b] = await Promise.all(ENDS.map((o) => card(page, o).boundingBox()));
    expect(Math.abs(a!.width - b!.width)).toBeLessThan(1);
    expect(Math.abs(a!.height - b!.height)).toBeLessThan(1);
    expect(Math.abs(a!.y - b!.y)).toBeLessThan(1);
    expect(Math.abs(Math.min(a!.x, b!.x) - (width - Math.max(a!.x + a!.width, b!.x + b!.width)))).toBeLessThan(1);
    const [p, q] = await Promise.all(ENDS.map((o) => card(page, o).evaluate((e) => ((s) => [s.color, s.backgroundColor, s.borderColor, s.boxShadow, s.opacity, document.activeElement === e])(getComputedStyle(e)))));
    expect(p).toEqual(q);

    for (const of of ENDS) {
      await awake(page);
      const box = (await card(page, of).boundingBox())!;
      const at = [box.x + box.width / 2, box.y + box.height / 2] as const;
      // Twice as fast as anybody taps, and then once more where the finger still is.
      await page.touchscreen.tap(...at);
      await page.touchscreen.tap(...at);
      await expect(surely(page)).toBeVisible();
      await awake(page);
      await page.touchscreen.tap(...at);
      await expect(surely(page)).toBeVisible();
      await expect(surely(page)).toContainText('It cannot be undone');
      const yes = (await surely(page).locator('[data-act=do]').boundingBox())!;
      const no = (await button(page, 'Not yet').boundingBox())!;
      for (const o of [yes, no]) expect(Math.min(o.width, o.height)).toBeGreaterThanOrEqual(48);
      // On the other side than the card that was tapped, with "Not yet" between them.
      expect(yes.x + yes.width / 2 > width / 2).toBe(at[0] < width / 2);
      expect(yes.x >= box.x + box.width || yes.x + yes.width <= box.x).toBe(true);
      expect(Math.abs(no.x + no.width / 2 - width / 2)).toBeLessThan(2);
      expect(yes.x + yes.width <= no.x || no.x + no.width <= yes.x).toBe(true);
      expect(await end(page)).toBeNull();
      await button(page, 'Not yet').tap();
      expect(await mode(page)).toBe('playing');
      expect(await end(page)).toBeNull();
      await press(page);
    }
    await awake(page);
    await button(page, 'Not yet').tap();
    expect(await mode(page)).toBe('playing');
    await expect(page.getByRole('dialog')).toHaveCount(0);
    // The large button is there for it again.
    await frames(page, 4);
    await expect(main(page)).toHaveAttribute('data-verb', 'decide');
  });
}

test('a tap that began before the page was there does not count, and a second one that comes at once does not either', async ({ page }) => {
  await open(page, atTheRoot());
  await press(page);
  await awake(page);
  const box = (await card(page, 'silence').boundingBox())!;
  await button(page, 'Not yet').tap();
  const cdp = await page.context().newCDPSession(page);
  // A finger rests where the card will be, and is taken away when it is there.
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: box.x + 60, y: box.y + 60 }] });
  await frames(page, 2);
  await page.evaluate(() => (window.__game as unknown as { choose(): void }).choose());
  await awake(page);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await expect(choice(page)).toBeVisible();
  await expect(surely(page)).toHaveCount(0);
  // Where the button of the second page will be.
  await card(page, 'silence').tap();
  await awake(page);
  const yes = (await surely(page).locator('[data-act=do]').boundingBox())!;
  await button(page, 'Not yet').tap();
  /** A tap of its own that comes before the page could be seen, there. */
  const early = async (at: typeof box) => {
    await finger(page, at.x + at.width / 2, at.y + at.height / 2, 1);
    await expect(page.getByRole('dialog')).toHaveCount(1);
  };
  await page.evaluate(() => (window.__game as unknown as { choose(): void }).choose());
  await early(box);
  await expect(surely(page)).toHaveCount(0);
  await awake(page);
  await card(page, 'silence').tap();
  await early(yes);
  await expect(surely(page)).toBeVisible();
  expect(await end(page)).toBeNull();
  // The world stands still behind it.
  const was = await state(page);
  await frames(page, 60);
  expect(await state(page)).toBe(was);
});

test('a call, a turned phone, the back gesture and a page that is thrown away leave it open as it was, or lead back into the room', async ({ page }) => {
  await open(page, atTheRoot());
  for (const second of [false, true]) {
    for (const how of ['a call', 'the phone turned upright', 'leaving full screen']) {
      await press(page);
      await awake(page);
      if (second) await card(page, 'transmit').tap();
      const [go, back] = AWAY[how]!;
      await go(page);
      await frames(page, 5);
      await back(page);
      await frames(page, 5);
      expect(await end(page), how).toBeNull();
      await awake(page);
      if (await button(page, 'Not yet').isVisible()) await button(page, 'Not yet').tap();
      else await button(page, 'Resume').tap();
      expect(await mode(page), how).toBe('playing');
    }
    await press(page);
    await awake(page);
    if (second) await card(page, 'transmit').tap();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);
    expect(await mode(page)).toBe('playing');
  }
  await press(page);
  await awake(page);
  await card(page, 'silence').tap();
  await page.reload();
  expect(await end(page)).toBeNull();
  expect((JSON.parse(await state(page)) as GameState).player).toMatchObject({ area: 'choir' });
});

test('without the modulator both are there, the page says where it is and leads there, and the choice waits', async ({ page }) => {
  const sim = atTheRoot({ fit: false });
  sim.state.drops.push({ ...sim.state.drops[0]!, id: 4000, item: 'modulator', n: 1, area: 'island', x: MAST.x + 6, y: MAST.y + 6 });
  await open(page, sim);
  await press(page);
  await awake(page);
  await expect(choice(page)).toContainText('You lack the modulator');
  for (const of of ENDS) await expect(card(page, of)).toBeVisible();
  await card(page, 'transmit').tap();
  const where = tellWhere(sim)!;
  expect(where).toMatch(/^It lies on the ground /);
  await expect(surely(page)).toContainText(where);
  await expect(surely(page).locator('[data-act=do]')).toHaveCount(0);
  await awake(page);
  await button(page, 'Lead me there').tap();
  expect(await mode(page)).toBe('playing');
  expect((JSON.parse(await state(page)) as GameState).finale).toMatchObject({ seeks: true, end: null });
  // They have been there, and come back with it.
  await page.evaluate(() => {
    const { player, drops } = window.__game.sim.state;
    drops.splice(drops.findIndex((d) => d.item === 'modulator'), 1);
    player.pack.push({ item: 'modulator', n: 1 });
  });
  await press(page);
  await awake(page);
  await expect(choice(page)).toContainText('It cannot be undone');
  await card(page, 'transmit').tap();
  await awake(page);
  await surely(page).locator('[data-act=do]').tap();
  expect(await end(page)).toMatchObject({ choice: 'transmit', at: 'leaving' });
  expect((JSON.parse(await state(page)) as GameState).player.pack.map((s) => s.item)).not.toContain('modulator');
});

for (const of of ENDS) {
  test(`${of}: it is saved before the ending begins, and the ending, the credits and the way back come one after the other, also after closing the game`, async ({ page }) => {
    // The phone does not say when it throws a page away, so nothing may be saved only because it does.
    await page.addInitScript(() => {
      for (const type of ['pagehide', 'beforeunload', 'blur', 'visibilitychange']) window.addEventListener(type, (e) => e.stopImmediatePropagation(), true);
    });
    // One of the two in the rain, which has materials of its own.
    const sim = atTheRoot();
    if (of === 'transmit') setWeather(sim, 'rain');
    await open(page, sim);
    await press(page);
    await awake(page);
    await card(page, of).tap();
    await awake(page);
    await surely(page).locator('[data-act=do]').tap();
    expect(await mode(page)).toBe('scene');
    // The page is thrown away by the phone before anything of it could be seen.
    await page.reload();
    expect(await end(page)).toMatchObject({ choice: of, at: 'leaving' });
    await button(page, 'Continue').tap();
    await until(page, SCENES[of].shots[0]!.name, 0.2);
    const run = await page.evaluate(() => {
      const g = window.__game;
      const out = { shots: [] as string[], seconds: 0, calls: {} as Record<string, number>, triangles: 0, said: [] as string[] };
      while (g.scenes.at && out.seconds < 30) {
        const { shot } = g.scenes.at;
        if (out.shots.at(-1) !== shot) out.shots.push(shot);
        window.__gl.calls = window.__gl.triangles = 0;
        window.__frames(1, 50);
        out.seconds += 0.05;
        out.calls[shot] = Math.max(out.calls[shot] ?? 0, window.__gl.calls);
        out.triangles = Math.max(out.triangles, window.__gl.triangles);
        const said = document.querySelector('.telling')?.textContent ?? '';
        if (said && !out.said.includes(said)) out.said.push(said);
      }
      return { ...out, log: g.sound.log };
    });
    console.log(`${of}: ${run.seconds.toFixed(1)} s, draw calls ${JSON.stringify(run.calls)}, at most ${Math.round(run.triangles)} triangles`);
    expect(run.shots).toEqual(SCENES[of].shots.map((s) => s.name));
    expect(Math.abs(run.seconds + 0.2 - long(SCENES[of]))).toBeLessThan(0.4);
    expect(Math.max(...Object.values(run.calls))).toBeLessThanOrEqual(budgets.drawCalls);
    expect(run.triangles).toBeLessThanOrEqual(budgets.triangles);
    // The radio warns in words, and only if they chose that.
    expect(run.said).toEqual(of === 'transmit' ? WARNING.slice(0, 2) : []);

    const credits = page.getByRole('dialog', { name: 'Credits' });
    await expect(credits).toContainText(of === 'silence' ? 'silenced the beacon' : 'gave the beacon a voice');
    await expect(page.locator('.hud')).toBeHidden();
    // Closed here, it goes on here.
    await page.reload();
    expect(await end(page)).toMatchObject({ at: 'away' });
    await button(page, 'Continue').tap();
    await expect(credits).toBeVisible({ timeout: 20_000 });
    await awake(page);
    await button(page, 'Go on').tap();
    const told = page.getByRole('dialog', { name: 'What is different now' });
    await expect(told).toBeVisible();
    await awake(page);
    // One can also begin anew from here, which asks first.
    await button(page, 'New game').tap();
    await button(page, 'Keep my game').tap();
    await expect(told).toBeVisible();
    await awake(page);
    await button(page, 'Back to the island').tap();
    await expect.poll(async () => (await frames(page, 2), mode(page))).toBe('playing');
    const back = JSON.parse(await state(page)) as GameState;
    expect(back.finale.end).toMatchObject({ choice: of, at: 'back' });
    expect(back.player.area).toBe('island');
    await frames(page, 60);
    await expect.poll(() => page.locator('.night').evaluate((e) => Number(getComputedStyle(e).opacity))).toBe(0);
    // And that is over for good.
    await page.reload();
    expect(await end(page)).toMatchObject({ choice: of, at: 'back' });
    await button(page, 'Continue').tap();
    await expect.poll(async () => (await frames(page, 2), mode(page))).toBe('playing');
    await expect(page.getByRole('dialog')).toHaveCount(0);
  });
}

test('one tap goes past either ending from its first moment on, for either hand, and a call in the middle does not lose it', async ({ page }) => {
  await open(page, atTheRoot());
  for (const [of, left] of [['silence', false], ['transmit', true]] as const) {
    await load(page, atTheRoot());
    await page.evaluate((left) => window.__settings.set({ left }), left);
    await press(page);
    await awake(page);
    await card(page, of).tap();
    await awake(page);
    await surely(page).locator('[data-act=do]').tap();
    await until(page, SCENES[of].shots[1]!.name, 1);
    await AWAY['a call']![0](page);
    await frames(page, 10);
    await AWAY['a call']![1](page);
    await button(page, 'Go on').tap();
    await until(page, SCENES[of].shots[1]!.name, 1.5);
    await button(page, 'Skip').tap();
    await expect(page.getByRole('dialog', { name: 'Credits' })).toBeVisible();
    expect(await end(page)).toMatchObject({ choice: of, at: 'away' });
  }
});

test('on the island one sees and hears what was chosen: a dark mast and an empty tangle, or a line of the warning', async ({ page }) => {
  const near = (of: EndId) => {
    const sim = after(of);
    standAt(sim, MAST.x + 5, MAST.y + 5);
    return sim;
  };
  await open(page, near('silence'));
  const seen = () => page.evaluate(() => {
    const g = window.__game;
    window.__frames(30 * 31);
    return { lamps: (g.engine as unknown as Parts).landmarks.lamps.visible, log: g.sound.log, said: [...document.querySelectorAll('.toast.radio')].map((e) => e.textContent) };
  });
  const dark = await seen();
  expect(dark.lamps).toBe(false);
  for (const name of ['ping', 'warning']) expect(dark.log).not.toContain(name);
  await load(page, near('transmit'));
  const lit = await seen();
  expect(lit.lamps).toBe(true);
  expect(lit.log).toContain('warning');
  expect(lit.said.some((s) => WARNING.some((w) => s!.includes(w)))).toBe(true);

  for (const of of ENDS) {
    const sim = after(of);
    sim.state.player.area = 'choir';
    standAt(sim, ROOM.vale.x + 2, ROOM.vale.y);
    await load(page, sim);
    expect(await page.evaluate(() => (window.__game.engine as unknown as Parts).chamber.vale.group.visible), of).toBe(of === 'transmit');
  }
});

test('the back key leads from the credits to the settings that they were opened from, and only the next one to the page before', async ({ page }) => {
  await open(page, after('silence'));
  await page.evaluate(() => (window.__game as unknown as { pause(): void }).pause());
  await button(page, 'Settings').tap();
  await page.locator('[data-tab=picture]').tap();
  for (const how of ['Escape', 'Back', 'Escape']) {
    await page.locator('[data-act=credits]').tap();
    await expect(page.getByRole('dialog', { name: 'Credits' })).toBeVisible();
    if (how === 'Escape') await page.keyboard.press('Escape');
    else await button(page, 'Back').tap();
    // The browser gives the same key to more than one listener, and a page that closes too much does so at once.
    await expect(page.getByRole('dialog', { name: 'Credits' })).toHaveCount(0);
    await frames(page, 3);
    await expect(page.getByRole('dialog', { name: 'Settings' })).toBeVisible();
    if (!(await page.locator('[data-act=credits]').isVisible())) await page.locator('[data-tab=picture]').tap();
  }
  await page.keyboard.press('Escape');
  await expect(button(page, 'Resume')).toBeVisible();
  expect(await mode(page)).toBe('paused');
});

test('the same words twice in a row take one place in the stack', async ({ page }) => {
  await open(page, atTheRoot());
  await page.evaluate(() => {
    for (let i = 0; i < 2; i++) window.__game.hud.onEvents([{ type: 'wardenTurn', to: 3, x: 0, y: 0 } as never]);
  });
  const toasts = page.locator('.toast', { hasText: 'The lights are out' });
  await expect(toasts).toHaveCount(1);
});

test('what was said in the last room does not come along to the island', async ({ page }) => {
  await open(page, atTheRoot());
  // It would be there for ten minutes, so this does not hang on how quick the machine is.
  await page.evaluate(() => window.__game.hud.toast('The way is open', false, 600_000));
  await expect(page.locator('.toast')).toHaveCount(1);
  await press(page);
  await awake(page);
  await card(page, 'silence').tap();
  await awake(page);
  await surely(page).locator('[data-act=do]').tap();
  await until(page, SCENES.silence.shots[1]!.name, 1);
  await button(page, 'Skip').tap();
  await expect(page.getByRole('dialog', { name: 'Credits' })).toBeVisible();
  await awake(page);
  await button(page, 'Go on').tap();
  await awake(page);
  await button(page, 'Back to the island').tap();
  await expect.poll(async () => (await frames(page, 2), mode(page))).toBe('playing');
  await expect(page.locator('.toast', { hasText: 'The way is open' })).toHaveCount(0);
});

test.describe('on the list of all screens', () => {
  test.use(ON_ISLAND);
  for (const [width, height, inset, font] of [[568, 260, NOTCH, WIDE], [568, 260, NO_INSET, ''], [640, 300, NOTCH, WIDE], [915, 412, NOTCH, '']] as const) {
    test(`every page of the choice and of what comes after it can be read and hit at ${width}x${height}${inset.left ? ', with a notch' : ''}${font && ', in a wide font'}`, async ({ page }) => {
      await stage(page, width, height, inset, font);
      const mine = PAGE_SCREENS.filter((s) => /^(the choice|where the modulator|the end, |the credits|what is different)/.test(s.name));
      expect(mine.length).toBeGreaterThanOrEqual(17);
      for (const screen of mine) {
        await show(page, screen, { lessFlash: true });
        for (const left of [false, true]) {
          await settle(page, { left });
          expect.soft(await audit(page, { inset, needs: screen.sees ? [screen.sees] : [] }), `${screen.name}, ${left ? 'left' : 'right'}-handed`).toEqual([]);
        }
      }
    });
  }
});
