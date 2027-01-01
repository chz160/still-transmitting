import { expect, test, type CDPSession, type Page } from '@playwright/test';
import { ROUND, SAID } from '../../src/data/puzzles.ts';
import { TERMINALS } from '../../src/data/terminals.ts';
import { rightCount } from '../../src/sim/systems/puzzles.ts';
import { ASLEEP } from '../../src/ui/pages.ts';
import { countGl, holdFrames, ON_ISLAND, type TestWindow } from '../helpers/page.ts';
import { toMouth } from '../helpers/underground.ts';

/** The first puzzle from the panels to the machete, with a thumb on the glass: what the button says, what the pages do, and what is still there after a reload. How they look is in screens.spec.ts and small.spec.ts. */

declare const window: Window & TestWindow;
test.use(ON_ISLAND);
test.setTimeout(240_000);

const action = (page: Page) => page.locator('[data-b="action"]');
const frames = (page: Page, n: number, ms?: number) => page.evaluate(([n, ms]) => window.__frames(n!, ms), [n, ms]);
const toast = (page: Page) => page.locator('.toast').last();
const fingers = new WeakMap<Page, CDPSession>();
async function thumb(page: Page, down: boolean): Promise<void> {
  const box = (await action(page).boundingBox())!;
  const cdp = fingers.get(page) ?? (await page.context().newCDPSession(page));
  fingers.set(page, cdp);
  await cdp.send('Input.dispatchTouchEvent', down ? { type: 'touchStart', touchPoints: [{ x: box.x + box.width / 2, y: box.y + box.height / 2 }] } : { type: 'touchEnd', touchPoints: [] });
}
/** Puts the player beside a station, on the first side on which the button is for that. */
async function beside(page: Page, id: string, label: string): Promise<void> {
  await page.evaluate((id) => {
    const { sim } = window.__game;
    const s = sim.area.stations.find((o) => o.id === id)!;
    const { player: p } = sim.state;
    for (const [dx, dy] of [[0, 1], [0.6, 0.9], [-0.6, 0.9], [1, 0.4], [-1, 0.4], [0.9, 1.1], [0, 1.4]] as const) {
      Object.assign(p, { x: s.x + dx, y: s.y + dy, prevX: s.x + dx, prevY: s.y + dy, vx: 0, vy: 0, facing: Math.atan2(-dy, -dx), aim: null });
      window.__frames(4);
      if (p.aim !== null && (p.aim as { on: string }).on === 'station') return;
    }
  }, id);
  await expect(action(page), id).toHaveAttribute('aria-label', label);
}
const press = async (page: Page, n = 3) => {
  await thumb(page, true);
  await frames(page, n);
  await thumb(page, false);
  await frames(page, 2);
};
/** Nothing on a page does anything for a moment after it has been drawn, and here it is only drawn when the test says so. */
async function awake(page: Page): Promise<void> {
  await frames(page, 1);
  await page.waitForTimeout(ASLEEP + 50);
}
async function tapOn(page: Page, name: string): Promise<void> {
  await awake(page);
  await page.locator(`.station [data-act="${name}"]`).tap();
}
const stepsOf = (page: Page) => page.evaluate(() => Object.keys(window.__game.sim.state.puzzles.tidewell?.steps ?? {}));
const seed = (page: Page) => page.evaluate(() => window.__game.sim.state.seed);

async function begin(page: Page): Promise<void> {
  await countGl(page, false);
  await holdFrames(page);
  await toMouth(page, 'tidewell', []);
}
async function goIn(page: Page): Promise<void> {
  await page.evaluate(() => {
    const { sim } = window.__game;
    const { mouth } = sim.area.places.find((p) => p.id === 'tidewell')!;
    Object.assign(sim.state.player, { x: mouth!.x, y: mouth!.y + 1, prevX: mouth!.x, prevY: mouth!.y + 1, aim: null });
    window.__frames(4);
  });
  await expect(action(page)).toHaveAttribute('aria-label', 'Go in');
  await press(page);
  expect(await page.evaluate(() => window.__game.sim.state.player.area)).toBe('tidewell');
}

test('from the first look to the machete, with one thumb', async ({ page }) => {
  await begin(page);
  await goIn(page);

  // Dead, and the wire holds what is behind it.
  await beside(page, 'tideScreen', 'Look');
  await press(page);
  await expect(toast(page)).toHaveText(SAID.dead);
  await expect(page.locator('.station')).toHaveCount(0);

  await beside(page, 'tideBox', 'Throw');
  await press(page);
  await frames(page, 60);
  await expect(toast(page)).toHaveText(SAID.drops);
  expect(await stepsOf(page)).toEqual([]);

  // One thumb stays down for all three, and the button fills up with each.
  await page.evaluate(() => {
    const { sim } = window.__game;
    const { spawn } = sim.area;
    Object.assign(sim.state.player, { x: spawn.x, y: spawn.y, prevX: spawn.x, prevY: spawn.y, aim: null });
    window.__frames(4);
  });
  await expect(action(page)).toHaveAttribute('aria-label', 'Go out');
  await press(page);
  await beside(page, 'tidePanel2', 'Wipe');
  await thumb(page, true);
  await frames(page, 30);
  await expect(action(page)).toHaveClass(/\bworks\b/);
  expect(Number(await action(page).evaluate((b) => b.style.getPropertyValue('--held')))).toBeGreaterThan(0.2);
  await frames(page, 300);
  await thumb(page, false);
  expect((await stepsOf(page)).sort()).toEqual(['tideSun', 'tideWipe1', 'tideWipe2', 'tideWipe3']);
  await expect(toast(page)).toHaveText(SAID.hum);

  await goIn(page);
  await beside(page, 'tideBox', 'Throw');
  await press(page, 20);
  expect(await stepsOf(page)).toContain('tideLever');
  // The beacon has less for a while: heard in the radio, and seen at the edge for as long.
  expect(await page.evaluate(() => (window.__game as unknown as { sound: { log: string[] } }).sound.log)).toContain('thin');
  await expect(page.locator('.cues i[data-look=thin]')).toHaveCount(1);
  // Nothing to press while the lamps come on, so that nobody walks out by mistake.
  await expect(action(page)).toHaveAttribute('aria-label', 'Nothing nearby');
  await frames(page, 300);

  await beside(page, 'tideScreen', 'Look');
  await press(page);
  await expect(page.locator('.station.read')).toContainText(TERMINALS.agnesKeys.text[0]!);
  // The world stands still.
  const tick = () => page.evaluate(() => window.__game.sim.state.tick);
  const now = await tick();
  await frames(page, 30);
  expect(await tick()).toBe(now);

  await tapOn(page, 'on');
  await expect(page.locator('.station.count')).toContainText(SAID.ask);
  const right = rightCount(await seed(page), 'tidewell');
  const turn = async (to: readonly number[]) => {
    for (const [i, n] of to.entries()) {
      const shown = page.locator('.dial output').nth(i);
      for (let now = Number(await shown.textContent()); now !== n; now += Math.sign(n - now)) await page.locator(`.dial [data-room="${i}"][data-turn="${n > now ? 1 : -1}"]`).tap();
      await expect(shown).toHaveText(`${n}`);
    }
  };
  // A dial goes no farther than there are lamps.
  await awake(page);
  for (let i = 0; i <= ROUND.each; i++) await page.locator('.dial [data-room="0"][data-turn="1"]').tap();
  await expect(page.locator('.dial output').first()).toHaveText(`${ROUND.each}`);
  const wrong = [right[0]!, right[1]!, (right[2]! + 1) % (ROUND.each + 1)];
  await turn(wrong);
  await tapOn(page, 'report');
  await expect(page.locator('.station .wrong')).toContainText(SAID.wrong);
  expect(await stepsOf(page)).not.toContain('tideCount');

  // Whoever goes round again finds their numbers as they left them.
  await tapOn(page, 'back');
  await expect(page.locator('.station')).toHaveCount(0);
  await frames(page, 3);
  await beside(page, 'tideScreen', 'Look');
  await press(page);
  await expect(page.locator('.station.count')).toBeVisible();
  await expect(page.locator('.dial output')).toHaveText(wrong.map(String));
  await awake(page);
  await turn(right);
  await tapOn(page, 'report');
  await expect(page.locator('.station.read')).toContainText('Relieved by');
  expect(await stepsOf(page)).toContain('tideCount');
  await tapOn(page, 'on');
  await expect(page.locator('.station.read')).toContainText(TERMINALS.rennPower.text[0]!);
  await tapOn(page, 'back');
  await frames(page, 3);

  // The wire is open.
  await page.evaluate(() => {
    const { sim } = window.__game;
    const d = sim.state.drops.find((o) => o.item === 'machete')!;
    Object.assign(sim.state.player, { x: d.x - 0.3, y: d.y + 1.1, prevX: d.x - 0.3, prevY: d.y + 1.1, aim: null });
    window.__frames(4);
  });
  if (!(await page.evaluate(() => window.__game.sim.state.player.pack.some((s) => s.item === 'machete')))) {
    await expect(action(page)).toHaveAttribute('aria-label', 'Pick up');
    await press(page);
  }
  expect(await page.evaluate(() => window.__game.sim.state.player.pack.map((s) => s.item))).toContain('machete');
});

test('the way back of the phone leaves the screen, and a reload in the middle loses nothing', async ({ page }) => {
  await begin(page);
  await page.evaluate(() => {
    const t = window.__game.sim.state.tick;
    window.__game.sim.state.puzzles.tidewell = { steps: { tideWipe1: t, tideWipe2: t, tideWipe3: t, tideSun: t, tideLever: t }, seen: ['tideBox', 'tideScreen', 'tidePanel2'], idle: 0, day: 0, noted: 0, open: false, by: null };
  });
  await goIn(page);
  await beside(page, 'tideScreen', 'Look');
  await press(page);
  await expect(page.locator('.station.read')).toBeVisible();
  // What the back gesture does in a browser that tells the page of it.
  await page.keyboard.press('Escape');
  await expect(page.locator('.station')).toHaveCount(0);
  expect(await page.evaluate(() => window.__game.mode)).toBe('playing');

  await page.reload();
  await page.getByRole('button', { name: 'Continue', exact: true }).tap();
  await frames(page, 4);
  expect(await stepsOf(page)).toEqual(expect.arrayContaining(['tideLever', 'tideAsk']));
  // The question has been read, so the screen asks at once.
  await beside(page, 'tideScreen', 'Look');
  await press(page);
  await expect(page.locator('.station.count')).toBeVisible();
  // And can be read again from there.
  await tapOn(page, 'again');
  await expect(page.locator('.station.read')).toContainText(TERMINALS.agnesKeys.text[1]!);
});
