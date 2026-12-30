import { expect, test, type Page } from '@playwright/test';
import type { Look } from '../../src/data/survivors.ts';
import { lookFor } from '../../src/sim/person.ts';
import { countGl, holdFrames, holdMessages, ON_ISLAND, type TestWindow } from '../helpers/page.ts';
import { MANY_LOOKS } from '../helpers/looks.ts';

/** From the end of one survivor to the first steps of the next: the page between them, the game closed at any moment of that, and what the next one looks like. */

declare const window: Window & TestWindow & { __game: { banner: { root: HTMLElement } } };
test.use(ON_ISLAND);
test.setTimeout(240_000);

const frames = (page: Page, n: number, ms?: number) => page.evaluate(([n, ms]) => window.__frames(n!, ms), [n, ms]);
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const PACK = [{ item: 'spear', n: 1 }, { item: 'machete', n: 1 }, { item: 'wood', n: 12 }];
const who = (page: Page) =>
  page.evaluate(() => {
    const { player: p, fallen, structures, tick } = window.__game.sim.state;
    return { nth: p.nth, name: p.name, look: JSON.stringify(p.look), defeated: p.defeated, captured: p.captured, hp: p.hp, x: p.x, y: p.y, mode: window.__game.mode, fallen: fallen.map((o) => o.name), pieces: structures.length, tick, cause: p.cause };
  });

/** Starts a game in which the player has been to the cell, and brings them down with the next tick. */
async function fall(page: Page, draw = false): Promise<Awaited<ReturnType<typeof who>>> {
  await countGl(page, draw);
  await holdFrames(page);
  await page.goto('/');
  await button(page, 'Play').tap();
  await frames(page, 3);
  await page.evaluate((pack) => {
    const { sim } = window.__game;
    const { state } = sim;
    Object.assign(state, { kept: [], animals: [], visits: null, tick: Math.round(3.2 * 480 * 30) });
    state.structures.push({ id: 990, kind: 'campfire', area: 'island', x: Math.floor(state.player.x) + 3, y: Math.floor(state.player.y) - 3, rot: 0, hp: 50, done: true, solid: true, put: {}, burns: 0 } as never);
    Object.assign(state.player, { hp: 0.001, captured: true, pack, weapon: 'spear' });
    state.player.needs.thirst = 0;
  }, PACK as never);
  await frames(page, 1);
  const now = await who(page);
  expect(now).toMatchObject({ nth: 1, defeated: true, captured: true });
  return now;
}
/** What a phone does to a page that is swiped away, and then the player opens the game again. */
async function close(page: Page): Promise<void> {
  await page.evaluate(() => window.dispatchEvent(new Event('pagehide')));
  await page.reload();
  await expect(button(page, 'Next survivor').or(button(page, 'Continue'))).toBeVisible();
}

test('the page says who it was, how long they lived and what ended it, and one large button leads on to somebody else in the same world', async ({ page }) => {
  const first = await fall(page);
  // It gets dark before the page is there, and not all at once.
  const dark = () => page.locator('.night').evaluate((e) => Number(getComputedStyle(e).opacity));
  await frames(page, 15);
  expect(await dark()).toBeGreaterThan(0.2);
  expect(await dark()).toBeLessThan(0.8);
  await expect(page.locator('.ended')).toBeHidden();
  await frames(page, 45);
  const card = page.locator('.ended');
  await expect(card.getByRole('heading')).toHaveText(first.name);
  await expect(card).toContainText('Lived 3 days on the island. Died of thirst.');
  await expect(card).toContainText('The bag still lies on the Wreck Coast, for whoever comes next.');
  await expect(page.locator('.hud')).toBeHidden();
  // Nothing that asks for another try, or that says that all is over, and no word for a man or a woman.
  expect(await card.innerText()).not.toMatch(/again|over|\b(he|she|him|her|his|hers|they|you)\b/i);
  const [next, title] = [(await button(page, 'Next survivor').boundingBox())!, (await button(page, 'To the title').boundingBox())!];
  expect(next.height).toBeGreaterThanOrEqual(48);
  expect(title.height).toBeGreaterThanOrEqual(48);
  expect(next.x).toBeLessThan(title.x);
  const tick = (await who(page)).tick;
  await frames(page, 60);
  expect((await who(page)).tick).toBe(tick);

  // Enough of them that some fall and some stay, whatever the dice say.
  const built = await page.evaluate(() => {
    const { state } = window.__game.sim;
    const [camp] = state.structures;
    for (let i = 0; i < 30; i++) state.structures.push({ ...structuredClone(camp!), id: 1000 + i, kind: 'standingTorch', x: camp!.x + 2 + (i % 6), y: camp!.y - Math.floor(i / 6) });
    return state.structures.map((o) => o.id);
  });
  await button(page, 'Next survivor').tap();
  await frames(page, 4);
  const second = await who(page);
  expect(second).toMatchObject({ nth: 2, defeated: false, captured: false, hp: 100, mode: 'playing', fallen: [first.name], cause: null });
  // It is the same world: what stands there is what the first one built, and is the ruin of that one now.
  const left = await page.evaluate(() => window.__game.sim.state.structures.map(({ id, ruin }) => ({ id, ruin })));
  expect(left.length).toBeGreaterThan(0);
  expect(left.length).toBeLessThan(built.length);
  for (const o of left) expect(built.includes(o.id) && o.ruin === 1).toBe(true);
  expect(second.name).not.toBe(first.name);
  expect(second.look).not.toBe(first.look);
  expect(Math.hypot(second.x - first.x, second.y - first.y)).toBeGreaterThan(40);
  // Who that is and why they are here, and then where.
  const banner = page.locator('.banner');
  await expect(banner).toContainText(second.name);
  await expect(banner).toContainText('Her beacon called');
  await frames(page, 110);
  await expect(banner).not.toContainText(second.name);
  await expect(banner).toBeVisible();
  await expect(card).toBeHidden();
  expect(await dark()).toBe(0);
});

test('the bag of the one before is theirs in every word, and what was in it shows on the next one', async ({ page }) => {
  const first = await fall(page);
  await frames(page, 60);
  await button(page, 'Next survivor').tap();
  await frames(page, 4);
  const shows = () => page.evaluate(() => (window.__game.engine as unknown as { player: { figure: { mesh: { geometry: { index: { count: number } } } } } }).player.figure.mesh.geometry.index.count);
  const bare = await shows();
  await page.evaluate(() => {
    const { sim } = window.__game;
    const { packs, player: p } = sim.state;
    const { x, y } = packs.at(-1)!;
    packs.at(-1)!.pack.push({ item: 'hideCoat', n: 1 });
    Object.assign(p, { x, y, prevX: x, prevY: y });
  });
  await frames(page, 3);
  const main = page.locator('.btn.main');
  await expect(main).toHaveAttribute('aria-label', 'Take the bag');
  await expect(page.getByText('Your bag is full')).toHaveCount(0);
  await holdMessages(page);
  const at = (await main.boundingBox())!;
  await page.touchscreen.tap(at.x + at.width / 2, at.y + at.height / 2);
  await frames(page, 6);
  await expect(page.getByText(`You have what ${first.name.split(' ')[0]} left`)).toBeVisible();
  await expect(page.getByText('You have your pack again')).toHaveCount(0);
  expect(await page.evaluate(() => window.__game.sim.state.player.pack.map((o) => o.item))).toContain('hideCoat');
  expect(await shows()).toBeGreaterThan(bare);
});

test('closing the game at any moment between the last blow and the landing neither brings the dead back nor leaves out the page', async ({ page }) => {
  const first = await fall(page);
  // During the fall, before there is a page.
  for (const n of [0, 1, 20]) {
    await frames(page, n);
    await close(page);
    await expect(page.getByRole('heading', { name: first.name })).toBeVisible();
    expect(await who(page), `after ${n} frames`).toMatchObject({ nth: 1, defeated: true, captured: true, fallen: [] });
  }
  // On the page, also after time in the background, and by way of the title.
  await frames(page, 40);
  await close(page);
  await button(page, 'To the title').tap();
  await expect(button(page, 'Next survivor')).toBeHidden();
  await frames(page, 5);
  expect(await who(page)).toMatchObject({ nth: 1, defeated: true });
  // The dark belonged to the page. Behind the title is the island, as always.
  await frames(page, 40);
  expect(await page.locator('.night').evaluate((e) => Number(getComputedStyle(e).opacity))).toBe(0);
  await button(page, 'Play').tap();
  await expect(page.getByRole('heading', { name: first.name })).toBeVisible();
  await button(page, 'To the title').tap();
  await close(page);
  await expect(page.getByRole('heading', { name: first.name })).toBeVisible();

  // The moment of the tap, before another frame, and then in each of the next.
  await button(page, 'Next survivor').tap();
  const second = await who(page);
  expect(second).toMatchObject({ nth: 2, defeated: false, fallen: [first.name] });
  for (const n of [0, 1, 2, 30]) {
    await frames(page, n);
    const now = await who(page);
    await close(page);
    await expect(button(page, 'Next survivor')).toBeHidden();
    expect(await who(page), `${n} frames later`).toMatchObject({ nth: 2, name: second.name, look: second.look, defeated: false, fallen: [first.name], tick: now.tick });
    await expect(page.getByRole('heading', { name: 'Paused' })).toContainText(second.name);
    await button(page, 'Continue').tap();
    // Whoever closed it in the first moment is still told who they are.
    if (n < 3) {
      await frames(page, 2);
      await expect(page.locator('.banner')).toContainText(second.name);
    }
  }
});

test('the second survivor goes to the cell as well before it is over, with a page of their own', async ({ page }) => {
  await fall(page);
  await frames(page, 60);
  await button(page, 'Next survivor').tap();
  await frames(page, 5);
  const second = await who(page);
  const down = () => page.evaluate(() => {
    const p = window.__game.sim.state.player;
    p.hp = 0.001;
    p.needs.hunger = 0;
    window.__frames(70);
  });
  await down();
  await expect(page.getByRole('heading', { name: 'Taken alive' })).toBeVisible();
  // Not a word that all is over: somebody else would come.
  await expect(page.locator('.captured')).toContainText('Fall again, and you will not wake.');
  await button(page, 'Get up').tap();
  await frames(page, 5);
  expect(await who(page)).toMatchObject({ nth: 2, captured: true, defeated: false });
  await down();
  await expect(page.locator('.ended').getByRole('heading')).toHaveText(second.name);
  // Only half a day went by, in the cell. The three days before belong to somebody else.
  await expect(page.locator('.ended')).toContainText('Lived less than a day on the island. Died of hunger.');
});

for (const less of [true, false]) {
  test(`from the last blow to the shore the camera ${less ? 'keeps still with less shaking' : 'is shaken by the blow, and by nothing after it'}`, async ({ page }) => {
    await page.addInitScript((lessShake) => localStorage.setItem('still-transmitting/settings', JSON.stringify({ lessShake })), less);
    await fall(page);
    const { settings, fell, landed } = await page.evaluate(() => {
      const g = window.__game;
      const engine = g.engine as unknown as { settings: { shake: number }; focus: { x: number; z: number }; bump: { x: number; y: number }; shake: number; camera: { position: { x: number; z: number } } };
      const { x, y } = g.sim.state.player;
      g.engine.onEvents([{ type: 'playerHurt', x: x + 1, y, dx: -1, dy: 0, damage: 20, area: 'island' } as never]);
      const watch = (n: number) => Array.from({ length: n }, () => {
        const flat = () => ({ x: engine.camera.position.x - engine.focus.x, z: engine.camera.position.z - engine.focus.z });
        window.__frames(1);
        return flat();
      });
      const all = watch(60);
      // The last pictures before the page: whatever shook has come to rest.
      const rest = all.at(-1)!;
      const off = (at: typeof all) => Math.max(...at.map((o) => Math.hypot(o.x - rest.x, o.z - rest.z)));
      document.querySelector<HTMLElement>('[data-act=next]')!.click();
      return { settings: engine.settings.shake, fell: off(all), landed: off(watch(30)) };
    });
    expect(settings).toBe(less ? 0 : 1);
    if (less) expect(fell).toBeLessThan(1e-6);
    else expect(fell).toBeGreaterThan(0.05);
    expect(landed).toBeLessThan(1e-6);
  });
}

/** Draws somebody at this place, and gives back the part around them as numbers, and how many of these are of the coat. */
const portraits = (page: Page, looks: readonly Look[]) =>
  page.evaluate((looks) => {
    const g = window.__game;
    const { engine, sim } = g;
    g.mode = 'held';
    const gl = engine.renderer.getContext();
    const k = gl.drawingBufferWidth / window.innerWidth;
    const [w, h] = [Math.round(64 * k), Math.round(80 * k)];
    const p = sim.state.player;
    p.facing = Math.PI * 0.25;
    const read = () => {
      for (let i = 0; i < 12; i++) engine.render(1, 0.1, null);
      const out = new Uint8Array(w * h * 4);
      gl.readPixels((gl.drawingBufferWidth - w) / 2, (gl.drawingBufferHeight - h) / 2, w, h, gl.RGBA, gl.UNSIGNED_BYTE, out);
      return out;
    };
    const view = engine as unknown as { become(look: object): void; player: { group: { visible: boolean } } };
    return looks.map((look) => {
      view.become(look);
      view.player.group.visible = true;
      const there = read();
      view.player.group.visible = false;
      const gone = read();
      // What is different without them is them.
      const [who, colors]: [number[], number[]] = [[], []];
      for (let i = 0; i < there.length; i += 4) {
        const is = Math.abs(there[i]! - gone[i]!) + Math.abs(there[i + 1]! - gone[i + 1]!) + Math.abs(there[i + 2]! - gone[i + 2]!) > 24;
        who.push(Number(is));
        colors.push(there[i]!, there[i + 1]!, there[i + 2]!);
      }
      return { who, colors };
    });
  }, looks);

test('two survivors in a row are plainly two people in the picture of the game itself', async ({ page }) => {
  await page.setViewportSize({ width: 740, height: 360 });
  await countGl(page, true);
  await holdFrames(page);
  await page.goto('/');
  await button(page, 'Play').tap();
  await frames(page, 3);
  await page.evaluate(() => Object.assign(window.__game.sim.state, { kept: [], animals: [], visits: null, tick: 100 * 30 }));
  const looks: Look[] = [MANY_LOOKS[0]!];
  for (let nth = 2; nth <= 13; nth++) looks.push(lookFor(4, nth, looks.at(-1)!));
  const seen = await portraits(page, [...looks, looks[0]!]);
  const unlike = (a: (typeof seen)[number], b: (typeof seen)[number]) => {
    let [other, all] = [0, 0];
    for (let i = 0; i < a.who.length; i++) {
      if (!a.who[i] && !b.who[i]) continue;
      all++;
      if (a.who[i] !== b.who[i] || Math.hypot(...[0, 1, 2].map((c) => a.colors[i * 3 + c]! - b.colors[i * 3 + c]!)) > 50) other++;
    }
    return other / all;
  };
  const steps = looks.slice(1).map((_, i) => unlike(seen[i]!, seen[i + 1]!));
  console.log(`unlike the one before: ${steps.map((s) => `${Math.round(s * 100)} %`).join(', ')}`);
  expect(Math.min(...steps)).toBeGreaterThan(0.3);
  // The same one twice is the same picture, so it is not the wind or the light that makes the difference.
  expect(unlike(seen[0]!, seen.at(-1)!)).toBeLessThan(0.02);
});
