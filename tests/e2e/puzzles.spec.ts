import { expect, test, type CDPSession, type Page } from '@playwright/test';
import { ROUND, SAFE, SAID } from '../../src/data/puzzles.ts';
import type { CaveId } from '../../src/data/places.ts';
import { TERMINALS } from '../../src/data/terminals.ts';
import { rightCount } from '../../src/sim/systems/puzzles.ts';
import { rhythmOf } from '../../src/sim/systems/supper.ts';
import type { Sim } from '../../src/sim/sim.ts';
import { ASLEEP } from '../../src/ui/pages.ts';
import { countGl, holdFrames, ON_ISLAND, type TestWindow } from '../helpers/page.ts';
import { goInto, toMouth } from '../helpers/underground.ts';

/** The puzzles from the first look to what they guard, with a thumb on the glass: what the button says, what the pages do, and what is still there after a reload. How they look is in screens.spec.ts and small.spec.ts. */

declare const window: Window & TestWindow & { __settings: { set(to: { lessFlash: boolean }): void } };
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
const stepsOf = (page: Page, cave: CaveId = 'tidewell') => page.evaluate((cave) => Object.keys(window.__game.sim.state.puzzles[cave]?.steps ?? {}), cave);
const heard = (page: Page) => page.evaluate(() => (window.__game as unknown as { sound: { log: string[] } }).sound.log);
const seed = (page: Page) => page.evaluate(() => window.__game.sim.state.seed);

async function begin(page: Page): Promise<void> {
  await countGl(page, false);
  await holdFrames(page);
  await toMouth(page, 'tidewell', []);
}
async function goIn(page: Page, cave: CaveId = 'tidewell'): Promise<void> {
  await page.evaluate((cave) => {
    const { sim } = window.__game;
    const { mouth } = sim.area.places.find((p) => p.id === cave)!;
    Object.assign(sim.state.player, { x: mouth!.x, y: mouth!.y + 1, prevX: mouth!.x, prevY: mouth!.y + 1, aim: null });
    window.__frames(4);
  }, cave);
  await expect(action(page)).toHaveAttribute('aria-label', 'Go in');
  await press(page);
  expect(await page.evaluate(() => window.__game.sim.state.player.area)).toBe(cave);
}

async function goOut(page: Page): Promise<void> {
  await page.evaluate(() => {
    const { sim } = window.__game;
    const { spawn } = sim.area;
    Object.assign(sim.state.player, { x: spawn.x, y: spawn.y, prevX: spawn.x, prevY: spawn.y, aim: null });
    window.__frames(4);
  });
  await expect(action(page)).toHaveAttribute('aria-label', 'Go out');
  await press(page);
}

test('somebody who has not been in the cave can look at the panels outside, and no more', async ({ page }) => {
  await begin(page);
  await beside(page, 'tidePanel2', 'Look');
  // The line comes and goes by the clock and not by the frames that are made here. So what was to be seen of it is written down as it happens, however slow the machine is.
  await page.evaluate((text) => {
    const w = window as unknown as { __line: { most: number; came: number } };
    w.__line = { most: 0, came: 0 };
    const here = () => [...document.querySelectorAll('.toast')].find((e) => e.textContent === text);
    new MutationObserver((all) => void (w.__line.came += all.flatMap((m) => [...m.addedNodes]).filter((n) => n.textContent === text).length)).observe(document.querySelector('.toasts')!, { childList: true });
    setInterval(() => {
      const e = here();
      if (e) w.__line.most = Math.max(w.__line.most, Number(getComputedStyle(e).opacity));
    }, 30);
  }, SAID.panels);
  const line = () => page.evaluate(() => (window as unknown as { __line: { most: number; came: number } }).__line);
  // It can be read while the thumb is still down, and it comes once.
  await thumb(page, true);
  await expect.poll(async () => (await frames(page, 2), (await line()).most), { timeout: 30_000 }).toBe(1);
  await page.evaluate(() => {
    window.__gl.skip = true;
    window.__frames(300);
    window.__gl.skip = false;
  });
  expect((await line()).came).toBe(1);
  await thumb(page, false);
  await frames(page, 2);
  expect((await line()).came).toBe(1);
  // Whoever taps on sees it all the time, and not its beginning again and again. The first one is held, so that it is still there.
  await press(page);
  await toast(page).evaluate((e) => e.getAnimations().forEach((o) => o.pause()));
  await press(page);
  await expect(page.locator('.toast')).toHaveText([SAID.panels]);
  expect((await line()).came).toBe(3);
  expect(await toast(page).evaluate((e) => Number(e.getAnimations()[0]!.effect!.getComputedTiming().delay))).toBeLessThan(0);
  expect(await page.evaluate(() => window.__game.sim.state.puzzles)).toEqual({});
  await page.locator('[data-b=bag]').tap();
  await frames(page, 2);
  await page.locator('[data-tab=map]').tap();
  await frames(page, 2);
  await expect(page.locator('.map .worked')).toHaveCount(0);
});

test('from the first look to the machete, with one thumb', async ({ page }) => {
  await begin(page);
  await goIn(page);

  // Dead, and so is the lock of the safe.
  await beside(page, 'tideSafe', 'Look');
  await press(page);
  await expect(toast(page)).toHaveText(SAID.safe);
  await beside(page, 'tideScreen', 'Look');
  await press(page);
  await expect(toast(page)).toHaveText(SAID.dead);
  await expect(page.locator('.station')).toHaveCount(0);

  await beside(page, 'tideBox', 'Flip');
  await press(page);
  await frames(page, 60);
  await expect(toast(page)).toHaveText(SAID.drops);
  expect(await stepsOf(page)).toEqual([]);

  // One thumb stays down for all three, and the button fills up with each.
  await goOut(page);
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
  await beside(page, 'tideBox', 'Flip');
  await press(page, 20);
  expect(await stepsOf(page)).toContain('tideLever');
  // The beacon has less for a while: heard in the radio, and seen at the edge for as long.
  expect(await heard(page)).toContain('thin');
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
  // All the time that they read, the safe is shut, and nobody has said what is in it.
  const door = () => page.evaluate(() => (window.__game.engine.stations as unknown as { things: Map<string, { rotation: { y: number } }> }).things.get('door')!.rotation.y);
  const inThere = () => page.evaluate((item) => {
    const g = window.__game;
    const { drops } = g.engine as unknown as { drops: Map<number, { visible: boolean }> };
    return drops.get(g.sim.state.drops.find((d) => d.item === item)!.id)!.visible;
  }, 'machete');
  expect(await door()).toBe(0);
  expect(await heard(page)).not.toContain('safe');

  // It opens when they look up, where they see it: the bolt, then the door. Until that has gone round there is nothing to do at it, also for a thumb that taps on.
  await tapOn(page, 'back');
  await frames(page, 3);
  expect(await heard(page)).toContain('safe');
  expect(await door()).toBe(0);
  await frames(page, 24);
  const halfway = await door();
  expect(halfway).toBeGreaterThan(0.1);
  await press(page);
  await press(page);
  await expect(page.locator('.station')).toHaveCount(0);
  await expect(action(page)).not.toHaveAttribute('aria-label', /Pick up|Take|Look/);
  await frames(page, 40);
  expect(await door()).toBeCloseTo((SAFE.to * Math.PI) / 180, 3);
  expect(await inThere()).toBe(true);
  // No line of what is in there comes by itself.
  const line = page.locator('.toast', { hasText: SAID.safeFull });
  await expect(page.locator('.toast', { hasText: 'rifles' })).toHaveCount(0);

  const pack = () => page.evaluate(() => window.__game.sim.state.player.pack.map((s) => s.item));
  await beside(page, 'tideSafe', 'Take');
  expect(await pack()).not.toContain('machete');
  // What was said before is read by now.
  const read = () => page.locator('.toast').evaluateAll((all) => all.forEach((e) => e.getAnimations().forEach((a) => a.finish())));
  await read();
  // With a full bag it says so, and what there is, and that only once.
  await page.evaluate(() => {
    const p = window.__game.sim.state.player;
    (window as unknown as { __had: unknown }).__had = p.pack;
    p.pack = Array.from({ length: 14 }, () => ({ item: 'stoneAxe' as const, n: 1 }));
  });
  await frames(page, 2);
  const full = page.locator('.toast', { hasText: 'Your bag is full' });
  await press(page);
  await expect(full).toHaveCount(1);
  await expect(line).toHaveCount(1);
  await read();
  await expect(line).toHaveCount(0);
  // Nor is the same reason said again at once.
  await page.waitForTimeout(1600);
  await press(page);
  await expect(full).toHaveCount(1);
  await expect(line).toHaveCount(0);
  await read();
  await page.evaluate(() => void (window.__game.sim.state.player.pack = (window as unknown as { __had: typeof window.__game.sim.state.player.pack }).__had));
  await frames(page, 2);
  // One press has it, and says what there is. No page comes for it.
  await press(page);
  expect(await pack()).toContain('machete');
  await expect(page.locator('.station')).toHaveCount(0);
  await expect(page.locator('.toast', { hasText: '+1 Machete' })).toHaveCount(1);
  await expect(line).toHaveCount(1);
  // A thumb that taps on does not take the line away or put another over it, and it is still there for somebody who walks off.
  // Counted at once: an assertion that waits would wait until the second line has gone by itself, and never see it.
  const told = () => page.locator('.toast').evaluateAll((all) => all.flatMap((e) => (e.textContent!.includes('rifles') ? [e.textContent] : [])));
  for (let i = 0; i < 3; i++) {
    await expect(action(page)).toHaveAttribute('aria-label', 'Look');
    await press(page);
    expect(await told(), `after press ${i + 1}`).toEqual([SAID.safeFull]);
  }
  expect(await line.evaluate((e) => parseFloat(getComputedStyle(e).animationDuration) * 1000)).toBe(SAFE.reads);
  await page.evaluate(() => {
    const p = window.__game.sim.state.player;
    Object.assign(p, { y: p.y + 2, prevY: p.y + 2, aim: null });
    window.__frames(20);
  });
  await expect(line).toHaveCount(1);
  // After that the rest stays to be looked at.
  await read();
  await expect(line).toHaveCount(0);
  await beside(page, 'tideSafe', 'Look');
  await press(page);
  await expect(toast(page)).toHaveText(SAID.safeLeft);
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

/** At the last question, with the right answer given. */
async function answer(page: Page): Promise<void> {
  await begin(page);
  await page.evaluate(() => {
    const t = window.__game.sim.state.tick;
    window.__game.sim.state.puzzles.tidewell = { steps: { tideWipe1: t, tideWipe2: t, tideWipe3: t, tideSun: t, tideLever: t, tideAsk: t }, seen: ['tideBox', 'tideScreen', 'tidePanel2'], idle: 0, day: 0, noted: 0, open: false, by: null };
  });
  await goIn(page);
  await beside(page, 'tideScreen', 'Look');
  await press(page);
  await awake(page);
  for (const [i, n] of rightCount(await seed(page), 'tidewell').entries()) for (let k = 0; k < n; k++) await page.locator(`.dial [data-room="${i}"][data-turn="1"]`).tap();
  await tapOn(page, 'report');
  await expect(page.locator('.station.read')).toContainText('Relieved by');
}
test('whoever taps on where they gave the answer has the machete, then the line about the rest in peace, and after that the letters', async ({ page }) => {
  await answer(page);
  await tapOn(page, 'on');
  await tapOn(page, 'back');
  // They stand at the screen, and nearer to that than to the safe.
  const nearer = await page.evaluate(() => {
    const { area, state: { player: p } } = window.__game.sim;
    const to = (id: string) => area.stations.filter((s) => s.id === id).map((s) => Math.hypot(s.x - p.x, s.y - p.y))[0]!;
    return to('tideSafe') - to('tideScreen');
  });
  expect(nearer).toBeGreaterThan(0);
  await frames(page, Math.ceil((SAFE.bolt + SAFE.swings) * 30) + 4);
  await expect(action(page)).toHaveAttribute('aria-label', 'Take');
  await press(page);
  const line = page.locator('.toast', { hasText: SAID.safeFull });
  expect(await line.count()).toBe(1);
  for (let i = 0; i < 4; i++) {
    await press(page);
    expect(await page.locator('.station').count(), `after press ${i + 1}`).toBe(0);
    expect(await line.count(), `after press ${i + 1}`).toBe(1);
  }
  // Once the line has gone the letters are there to be read. Who has tapped on has turned to the safe, so they turn to the screen again.
  await frames(page, Math.ceil((SAFE.reads / 1000) * 30));
  await beside(page, 'tideScreen', 'Look');
  await press(page);
  await expect(page.locator('.station.read')).toContainText(TERMINALS.rennPower.text[0]!);
});

for (const [when, moved] of [['while the last page is still open', false], ['while the door moves', true]] as const) test(`whoever closes the browser ${when} finds the safe open, with everything in it`, async ({ page }) => {
  await answer(page);
  const door = () => page.evaluate(() => (window.__game.engine.stations as unknown as { things: Map<string, { rotation: { y: number } }> }).things.get('door')!.rotation.y);
  if (moved) {
    await tapOn(page, 'on');
    await expect(page.locator('.station.read')).toContainText(TERMINALS.rennPower.text[0]!);
    await tapOn(page, 'back');
    await frames(page, 24);
    expect(await door()).toBeGreaterThan(0.1);
    expect(await door()).toBeLessThan(3);
  }
  await page.reload();
  await page.getByRole('button', { name: 'Continue', exact: true }).tap();
  await frames(page, 4);
  expect(await door()).toBeCloseTo((SAFE.to * Math.PI) / 180, 3);
  expect(await heard(page)).not.toContain('safe');
  await frames(page, 50);
  await beside(page, 'tideSafe', 'Take');
  await press(page);
  await expect(page.locator('.toast', { hasText: SAID.safeFull })).toHaveCount(1);
  expect(await page.evaluate(() => window.__game.sim.state.player.pack.map((s) => s.item))).toContain('machete');
});

test('no picture tells what is in the safe while it is shut', async ({ page }) => {
  await page.setViewportSize({ width: 458, height: 206 });
  // Unlike the others here it needs the pictures themselves.
  await countGl(page, true);
  await holdFrames(page);
  await goInto(page, 'tidewell');
  const { pairs, shown, differ, open } = await page.evaluate(() => {
    const g = window.__game;
    const { sim, engine } = g;
    const { area, state } = sim;
    g.mode = 'held';
    // Every star is there all the time then, and not only now and then.
    window.__settings.set({ lessFlash: true });
    state.kept = [];
    state.caves.tidewell!.rooms = 0xffff;
    const all = state.drops;
    const it = all.find((d) => d.item === 'machete')!;
    const { drops } = engine as unknown as { drops: Map<number, { visible: boolean }> };
    const gl = engine.renderer.getContext();
    const [w, h] = [gl.drawingBufferWidth, gl.drawingBufferHeight];
    const picture = () => {
      engine.render(1, 0, null);
      const into = new Uint8Array(w * h * 4);
      gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, into);
      return into;
    };
    const t = state.tick;
    const clean = { tideWipe1: t, tideWipe2: t, tideWipe3: t, tideSun: t, tideLever: t };
    const out = { pairs: 0, shown: 0, differ: [] as string[], open: 0 };
    /** How many pixels are others without it. */
    const compare = () => {
      engine.render(1, 10, null);
      const there = picture();
      if (drops.get(it.id)?.visible) out.shown++;
      state.drops = all.filter((d) => d !== it);
      const gone = picture();
      state.drops = all;
      let n = 0;
      for (let i = 0; i < there.length; i += 4) if (there[i] !== gone[i] || there[i + 1] !== gone[i + 1] || there[i + 2] !== gone[i + 2]) n++;
      return n;
    };
    // The first pictures are still being put together. It begins when two in a row are the same.
    Object.assign(state.player, { x: it.x, y: it.y + 1.1, prevX: it.x, prevY: it.y + 1.1 });
    for (let i = 0; i < 20; i++) {
      engine.render(1, 10, null);
      const [a, b] = [picture(), picture()];
      if (i > 2 && a.every((v, k) => v === b[k])) break;
    }
    for (const [name, steps, open] of [['dead', {}, false], ['with power', clean, false], ['asked', { ...clean, tideAsk: t }, false], ['open', {}, true]] as const) {
      state.puzzles.tidewell = { steps: { ...steps }, seen: ['tideBox', 'tideScreen', 'tideSafe'], idle: 0, day: 0, noted: 0, open, by: null };
      for (let turn = 0; turn < 4; turn++) {
        for (const [dx, dy] of [[0, 1.1], [-1.5, 1.2], [1.5, 1.2], [0, 2.5]] as const) {
          const [x, y] = [it.x + dx, it.y + dy];
          if (area.solid[Math.floor(y) * area.w + Math.floor(x)]) continue;
          Object.assign(state.player, { x, y, prevX: x, prevY: y });
          const n = compare();
          if (open) {
            out.open = Math.max(out.open, n);
            continue;
          }
          out.pairs++;
          if (n) out.differ.push(`${name}, turn ${turn}, from ${dx},${dy}: ${n}`);
        }
        engine.rotate(1);
      }
    }
    return out;
  });
  expect(pairs).toBeGreaterThanOrEqual(36);
  expect(differ).toEqual([]);
  // The comparison can see it at all, once there is something to be seen.
  expect(open).toBeGreaterThan(40);
  expect(shown).toBeGreaterThan(0);
});

const parts = (page: Page) => page.evaluate(() => window.__game.sim.state.parts);
const put = (page: Page, x: number, y: number) => page.evaluate(([x, y]) => {
  Object.assign(window.__game.sim.state.player, { x, y, prevX: x, prevY: y, vx: 0, vy: 0, aim: null });
  window.__frames(4);
}, [x, y] as const);
const rhythm = async (page: Page) => rhythmOf({ state: { seed: await seed(page) } } as Sim);
async function ringBell(page: Page, all: readonly boolean[]): Promise<void> {
  await awake(page);
  for (const long of all) await page.locator(long ? '.knobs .dah' : '.knobs .dit').tap();
}

test('from the doorway and back to it, with one thumb', async ({ page }) => {
  await countGl(page, false);
  await holdFrames(page);
  await goInto(page, 'rootcellar', false, ['machete', 'lantern']);

  // He stands in the way, and the stick does not get past him.
  const door = (await page.evaluate(() => window.__game.sim.area.cave!.keeper))!;
  const north = async (n: number) => {
    await page.keyboard.down('w');
    await page.keyboard.down('d');
    await frames(page, n);
    await page.keyboard.up('w');
    await page.keyboard.up('d');
  };
  await put(page, door.x, door.y + 2);
  await north(90);
  expect(await page.evaluate(() => window.__game.sim.state.player.y)).toBeGreaterThan(door.y);

  await beside(page, 'rootTable', 'Look');
  await press(page);
  await expect(toast(page)).toHaveText(SAID.bell);
  await beside(page, 'rootBox', 'Flip');
  await press(page, 25);
  await expect(toast(page)).toHaveText(SAID.burns);
  expect(await heard(page)).toContain('burns');
  // The thumb is let go of for a moment after that.
  await frames(page, 40);
  await beside(page, 'rootBox', 'Look');
  await press(page);
  await expect(page.locator('.station.lid svg')).toBeVisible();
  await tapOn(page, 'back');
  await frames(page, 3);

  await beside(page, 'rootHook', 'Take');
  await press(page);
  expect(await parts(page)).toEqual({ handle: 'held' });
  await goOut(page);
  await beside(page, 'towerWinch', 'Wind');
  await thumb(page, true);
  await frames(page, 60);
  await expect(action(page)).toHaveClass(/\bworks\b/);
  await frames(page, 75);
  await thumb(page, false);
  expect(await parts(page)).toEqual({ handle: 'held', breaker: 'held' });
  await frames(page, 40);
  await goIn(page, 'rootcellar');
  await beside(page, 'rootBox', 'Fit');
  await press(page, 20);
  expect((await parts(page)).breaker).toBe('fitted');
  await frames(page, 40);
  await beside(page, 'rootBox', 'Flip');
  await press(page, 20);
  expect(await stepsOf(page, 'rootcellar')).toContain('rootLever');
  await expect(page.locator('.cues i[data-look=thin]')).toHaveCount(1);

  // What he does with his hands is heard only by somebody who has him in the picture, or it would need a mark at the edge, as for a danger.
  const taps = async () => (await heard(page)).filter((s) => s === 'tapLong' || s === 'tapShort').length;
  const chair = (await page.evaluate(() => window.__game.sim.area.stations.find((s) => s.id === 'rootSeat')))!;
  await put(page, chair.x, chair.y + 1.2);
  const before = await taps();
  await frames(page, 160);
  expect(await taps()).toBe(before);
  await put(page, door.x, door.y + 4);
  await frames(page, 160);
  expect(await taps()).toBeGreaterThanOrEqual(before + 4);
  expect(await page.evaluate(() => window.__game.sim.state.puzzles.rootcellar!.noted & 15)).toBe(15);

  await beside(page, 'rootTable', 'Ring');
  await press(page);
  await expect(page.locator('.station.bell')).toBeVisible();
  const right = await rhythm(page);
  await ringBell(page, right.map((long) => !long));
  await expect(page.locator('.station .wrong')).toContainText(SAID.nobody);
  expect(await stepsOf(page, 'rootcellar')).not.toContain('rootBell');
  // The page closes by itself.
  await ringBell(page, right);
  await expect(page.locator('.station')).toHaveCount(0);
  expect(await stepsOf(page, 'rootcellar')).toContain('rootBell');
  await frames(page, 3);
  await expect(action(page)).toHaveAttribute('aria-label', 'Nothing nearby');

  const him = () => page.evaluate(() => window.__game.sim.state.kept.find((k) => k.type === 'steward')!.mode);
  await expect.poll(async () => {
    await frames(page, 150);
    return him();
  }, { timeout: 30_000, intervals: [100] }).toBe('sits');
  await beside(page, 'rootSeat', 'Sit');
  await press(page, 20);
  await frames(page, 90);
  expect(await page.evaluate(() => window.__game.sim.state.player.act)).toMatchObject({ station: 'rootSeat', done: true });
  // Whoever walks on gets up, and there is nobody in the doorway.
  await north(10);
  expect(await page.evaluate(() => window.__game.sim.state.player.act)).toBeNull();
  await put(page, door.x, door.y + 2);
  await north(45);
  expect(await page.evaluate(() => window.__game.sim.state.player.y)).toBeLessThan(door.y);
});

test('somebody who closes the game at the table finds them there again, and the bell is for the next day', async ({ page }) => {
  await countGl(page, false);
  await holdFrames(page);
  await goInto(page, 'rootcellar', false, ['machete', 'lantern']);
  await page.evaluate(() => {
    const { state } = window.__game.sim;
    const t = state.tick;
    state.puzzles.rootcellar = { steps: { rootBurnt: t, rootHandle: t, rootWind: t, rootFit: t, rootLever: t - 900 }, seen: ['rootTable'], idle: 0, day: 0, noted: 63, open: false, by: null };
    state.parts = { handle: 'held', breaker: 'fitted' };
    window.__frames(2);
  });
  await beside(page, 'rootTable', 'Ring');
  await press(page);
  await ringBell(page, await rhythm(page));
  await expect(page.locator('.station')).toHaveCount(0);
  await frames(page, 300);

  const now = () => page.evaluate(() => ({ supper: window.__game.sim.state.supper, mode: window.__game.sim.state.kept.find((k) => k.type === 'steward')!.mode, tick: window.__game.sim.state.tick }));
  await page.evaluate(() => void window.dispatchEvent(new Event('pagehide')));
  const was = await now();
  await page.reload();
  await page.getByRole('button', { name: 'Continue', exact: true }).tap();
  await frames(page, 4);
  const then = await now();
  expect(then.supper).toEqual(was.supper);
  expect(then.tick).toBeLessThan(then.supper!.until);
  expect(then.mode).toBe(was.mode);

  await page.evaluate(() => {
    const { state } = window.__game.sim;
    state.supper!.until = state.tick;
    window.__frames(4);
  });
  await beside(page, 'rootTable', 'Look');
  await press(page);
  await expect(toast(page)).toHaveText(SAID.rung);
  await page.evaluate(() => void (window.__game.sim.state.tick += 480 * 30));
  await beside(page, 'rootTable', 'Ring');
  await press(page);
  // One press, and no page.
  await expect(page.locator('.station')).toHaveCount(0);
  expect((await now()).supper!.day).toBe(was.supper!.day + 1);
});
