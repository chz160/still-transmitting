import { expect as strict, test, type Page } from '@playwright/test';
import { MARKS } from '../../src/data/cues.ts';
import type { ItemId } from '../../src/data/items.ts';
import { STRUCTURE_IDS, type StructureKind } from '../../src/data/structures.ts';
import type { Kept, Structure } from '../../src/sim/types.ts';
import type { Placing } from '../../src/ui/placing.ts';
import { audit } from '../helpers/audit.ts';
import { compare, holdFrames, type TestWindow } from '../helpers/page.ts';

declare const window: Window & TestWindow & {
  __game: { sound: { log: string[] }; placing: Placing; outline(): void; react(e: object[]): void };
  blind(on: boolean): void;
  shaken: unknown[];
};

const expect = strict.configure({ timeout: 20_000 });
const AT = { x: 21, y: 33 };

/** Level ground with nothing on it, in which time passes only through `__frames`. The player looks at tile 21, 33. */
async function start(page: Page): Promise<void> {
  await holdFrames(page);
  // The window of a browser that is really in full screen cannot be resized.
  await page.addInitScript(() => (Element.prototype.requestFullscreen = () => Promise.resolve()));
  await page.goto('/');
  await page.evaluate(({ x, y }) => {
    const g = window.__game;
    const real = g.engine.renderer.render.bind(g.engine.renderer);
    window.blind = (on) => void (g.engine.renderer.render = on ? () => {} : real);
    window.blind(true);
    window.shaken = [];
    navigator.vibrate = (how) => window.shaken.push(how) > 0;
    g.play();
    const { sim } = g;
    sim.state.kept.length = 0;
    // Nobody comes by.
    sim.state.visits = null;
    for (const n of sim.area.nodes) if (Math.hypot(n.x - x, n.y - y) < 12) sim.nodeChange('test', n.tile).back = 1e9;
    Object.assign(sim.state.player, { x: x - 0.5, y: y + 0.5, prevX: x - 0.5, prevY: y + 0.5, facing: 0 });
    window.__frames(60);
  }, AT);
}
const frames = (page: Page, n: number) => page.evaluate((n) => window.__frames(n), n);
const button = (page: Page, name: string) => page.locator(`[data-b=${name}]`);
const does = (page: Page, what: string) => page.locator(`[data-do=${what}]`);
const carry = (page: Page, ...pack: [ItemId, number][]) => page.evaluate((pack) => void window.__game.sim.state.player.pack.splice(0, 99, ...pack.map(([item, n]) => ({ item, n }))), pack);
const built = (page: Page) => page.evaluate(() => structuredClone(window.__game.sim.state.structures)) as Promise<Structure[]>;
const heard = (page: Page) => page.evaluate(() => window.__game.sound.log.splice(0));
const face = (page: Page, facing: number) => page.evaluate((facing) => {
  window.__game.sim.state.player.facing = facing;
  window.__frames(2);
}, facing);
const small = (page: Page) => page.evaluate(() => [...document.querySelectorAll<HTMLElement>('.pad .btn.small')].filter((b) => b.checkVisibility()).map((b) => b.dataset.b).sort());

/** Puts a finished piece there. */
const raise = (page: Page, kind: StructureKind, more: Partial<Structure> = {}) => page.evaluate(({ kind, more, at }) => {
  const { sim } = window.__game;
  sim.state.structures.push({ id: 700 + sim.state.structures.length, area: sim.area.id, kind, ...at, rot: 1, put: { wood: 8 }, done: true, solid: true, hp: 100, ...more });
  sim.base.refresh();
  window.__frames(3);
}, { kind, more, at: AT });

/** A Kept that far away, which stands and watches, or comes. */
const visit = (page: Page, far: number, mode: Kept['mode']) => page.evaluate(({ far, mode }) => {
  const { sim } = window.__game;
  const { x, y } = sim.state.player;
  sim.state.kept = [{
    id: 77, area: sim.area.id, x: x + far, y, prevX: x + far, prevY: y, facing: Math.PI, vx: 0, vy: 0, type: 'watcher', hp: 60, mode, t: 0, until: 99, next: 'circle',
    spin: 1, feint: false, bold: 0, chased: 0, route: [], plan: 0, stuck: 0, group: 0, dead: false, ward: 0, prey: 0, heard: null, quiet: 99, calls: 0, callIn: 0, grudge: 0,
  }];
}, { far, mode });

async function choose(page: Page, kind: StructureKind): Promise<void> {
  await button(page, 'bag').tap();
  await page.locator('[data-tab=build]').tap();
  await page.locator(`[data-plan=${kind}]`).tap();
  await frames(page, 20);
}

/** Puts the thumb on a button and leaves it there. */
async function press(page: Page, name: string): Promise<void> {
  const box = (await button(page, name).boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
}

test('a blueprint from the bag: the outline goes ahead of the player, turns, and becomes the ghost', async ({ page }) => {
  await start(page);
  expect(await small(page)).toEqual(['bag', 'dodge']);
  await carry(page, ['wood', 2], ['berries', 3]);
  await page.evaluate(() => void (window.__game.sim.state.player.needs.hunger = 40));
  await frames(page, 2);
  expect(await small(page)).toEqual(['bag', 'dodge', 'quick']);
  await button(page, 'bag').tap();
  await page.locator('[data-tab=build]').tap();
  // All twelve, each with its picture, size, materials and what it is for.
  const tiles = page.locator('[data-plan]');
  await expect(tiles).toHaveCount(12);
  expect(await tiles.evaluateAll((all) => all.map((e) => (e as HTMLElement).dataset.plan))).toEqual(STRUCTURE_IDS);
  expect(await tiles.locator('img').evaluateAll((all) => new Set((all as HTMLImageElement[]).map((i) => i.src)).size)).toBe(12);
  const shelter = page.locator('[data-plan=shelter]');
  await expect(shelter).toContainText('2×2');
  await expect(shelter).toContainText('A dry place to sleep');
  await expect(shelter.locator('.needs-row span')).toHaveText(['2/10', '0/6', '0/2']);
  await expect(shelter.locator('.short')).toHaveCount(3);
  // Without the materials it can be marked out all the same.
  await shelter.tap();
  await frames(page, 20);
  await expect(page.locator('.menu')).toHaveCount(0);
  expect(await small(page)).toEqual(['cancel', 'place', 'turn']);
  await expect(page.locator('.tag')).toContainText('Shelter');
  const spot = () => page.evaluate(() => window.__game.placing.spot);
  const from = (await spot())!;
  await page.keyboard.down('KeyD');
  await frames(page, 20);
  await page.keyboard.up('KeyD');
  await frames(page, 15);
  const to = (await spot())!;
  expect(Math.hypot(to.x - from.x, to.y - from.y)).toBeGreaterThan(1.5);
  await button(page, 'turn').tap();
  await frames(page, 2);
  const turned = (await spot())!;
  expect(turned.rot).toBe((to.rot + 1) % 4);
  // What the engine draws is what the press will do.
  expect(await page.evaluate(() => window.__game.engine.outline!.look)).toMatchObject({ kind: 'shelter', x: turned.x, y: turned.y, rot: turned.rot, ok: true });
  await heard(page);
  await button(page, 'place').tap();
  await frames(page, 4);
  expect(await built(page)).toMatchObject([{ kind: 'shelter', x: turned.x, y: turned.y, rot: turned.rot, done: false, put: {} }]);
  expect(await small(page)).toEqual(['bag', 'dodge', 'quick']);
  expect(await page.evaluate(() => window.__game.engine.outline)).toBeNull();
  expect(await heard(page)).toContain('rustle');
  expect(await page.evaluate(() => window.shaken.length)).toBeGreaterThan(0);
  // The ghost says what it still needs, and so does the bag.
  await expect(page.locator('.tag')).toContainText('2/10');
  // The bag has only just come back under the thumb.
  await frames(page, 20);
  await button(page, 'bag').tap();
  await page.locator('[data-tab=build]').tap();
  await expect(page.locator('.about')).toContainText('One piece is marked out. Still needed:');
  await expect(page.locator('.about .needs-row')).toContainText('2/10');
});

for (const [width, height] of [[915, 412], [568, 260]] as const) {
  test(`a gate goes by the walls beside it: Turn is dimmed and says so, and is back at once in the open, at ${width}x${height}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await start(page);
    await page.evaluate(({ x, y }) => {
      const { sim } = window.__game;
      for (const dy of [-2, -1, 1, 2]) sim.state.structures.push({ id: 700 + dy, area: sim.area.id, kind: 'wall', x, y: y + dy, rot: 0, put: { wood: 4 }, done: true, solid: true, hp: 160 });
      sim.base.refresh();
    }, AT);
    const spot = () => page.evaluate(() => window.__game.placing.spot);
    const turn = button(page, 'turn');
    for (const lefty of [false, true]) {
      const how = lefty ? 'left-handed' : 'right-handed';
      await page.evaluate((lefty) => void document.querySelector('.hud')!.classList.toggle('lefty', lefty), lefty);
      await choose(page, 'gate');
      // They look at the gap between two walls.
      const { rot, by } = (await spot())!;
      expect([rot % 2, by], how).toEqual([1, 'walls']);
      await expect(turn).toHaveClass(/\boff\b/);
      await expect(page.locator('.tag')).toContainText('Gate');
      await heard(page);
      await turn.tap();
      await frames(page, 2);
      await expect(page.locator('.tag')).toHaveText('Walls decide how it stands');
      // One sound, that of a press that does nothing.
      expect(await heard(page), how).toEqual(['tap']);
      expect((await spot())!.rot, how).toBe(rot);
      const box = (await turn.boundingBox())!;
      expect(Math.min(box.width, box.height), how).toBeGreaterThanOrEqual(48);
      expect(await audit(page, { root: '.hud' }), how).toEqual([]);

      await face(page, Math.PI);
      expect((await spot())!.by, how).toBeUndefined();
      await expect(turn).not.toHaveClass(/\boff\b/);
      await expect(turn).toHaveAttribute('aria-label', 'Turn the piece');
      await expect(page.locator('.tag')).toContainText('Gate');
      const was = (await spot())!.rot;
      await turn.tap();
      await frames(page, 2);
      expect((await spot())!.rot, how).toBe((was + 1) % 4);
      await button(page, 'cancel').tap();
      await frames(page, 20);
      await face(page, 0);
    }
  });
}

test('walls follow one another, and cancel gives the buttons back without placing', async ({ page }) => {
  await start(page);
  await choose(page, 'wall');
  await press(page, 'place');
  await frames(page, 3);
  await page.keyboard.down('KeyD');
  await frames(page, 30);
  await page.keyboard.up('KeyD');
  await page.mouse.up();
  await frames(page, 3);
  const walls = await built(page);
  expect(walls.length).toBeGreaterThan(2);
  expect(new Set(walls.map((s) => s.kind))).toEqual(new Set(['wall']));
  expect(await small(page)).toEqual(['cancel', 'place', 'turn']);
  await button(page, 'cancel').tap();
  await frames(page, 3);
  expect(await small(page)).toEqual(['bag', 'dodge']);
  expect(await built(page)).toHaveLength(walls.length);
});

/** What is drawn at the outline. Everything else holds still. */
async function picture(page: Page): Promise<Buffer> {
  await page.evaluate(() => {
    window.blind(false);
    window.__game.engine.render(1, 0, null);
    window.blind(true);
  });
  return page.screenshot({ clip: { x: 357, y: 106, width: 200, height: 200 } });
}

test('where it cannot go is seen without colour, by day and by night, at every turn of the camera', async ({ page }) => {
  test.slow();
  await start(page);
  await choose(page, 'wall');
  await expect(page.locator('.tag')).not.toHaveClass(/bad/);
  await expect(button(page, 'place')).not.toHaveClass(/off/);
  await page.evaluate(() => (document.querySelector<HTMLElement>('.hud')!.style.visibility = 'hidden'));
  const grey = await page.addStyleTag({ content: 'canvas { filter: grayscale(1) }' });
  for (const night of [false, true]) {
    for (let turn = 0; turn < 4; turn++) {
      const looks: Buffer[] = [];
      for (const ok of [true, false, null]) {
        await page.evaluate(({ ok, night }) => {
          const g = window.__game;
          g.sim.state.tick = (night ? 420 : 150) * 30;
          // From what is known about the place to the picture, the way the game does it.
          g.placing.spot!.problem = ok ? null : 'taken';
          g.outline();
          if (ok === null) g.engine.outline = null;
        }, { ok, night });
        looks.push(await picture(page));
      }
      const says = `${night ? 'night' : 'day'}, turn ${turn}`;
      const [good, bad, none] = looks as [Buffer, Buffer, Buffer];
      expect((await compare(page, good, none)).changed, `${says}: there`).toBeGreaterThan(0.02);
      expect((await compare(page, bad, none)).changed, `${says}: there, crossed out`).toBeGreaterThan(0.02);
      expect((await compare(page, good, bad)).changed, `${says}: told apart`).toBeGreaterThan(0.02);
      await page.evaluate(() => {
        window.__game.engine.rotate(1);
        window.__game.engine.render(1, 10, null);
      });
    }
  }
  // The same with something that really is in the way, and with nothing of this set by the test.
  await raise(page, 'storage');
  await frames(page, 2);
  expect(await page.evaluate(() => window.__game.engine.outline!.look)).toMatchObject({ kind: 'wall', ...AT, ok: false });
  const real = await picture(page);
  await page.evaluate(() => (window.__game.engine.outline!.look.ok = true));
  expect((await compare(page, real, await picture(page))).changed, 'a storage box in the way').toBeGreaterThan(0.02);
  await grey.evaluate((e) => (e as Element).remove());
  await page.evaluate(() => (document.querySelector<HTMLElement>('.hud')!.style.visibility = ''));
  // The button and the words say it as well: a cross, a broken edge and the reason.
  await frames(page, 1);
  await expect(page.locator('.tag')).toHaveText('Something is here');
  await expect(page.locator('.tag')).toHaveClass(/bad/);
  await expect(button(page, 'place').locator('u')).toBeVisible();
  await expect(button(page, 'place')).toHaveAttribute('aria-label', 'Cannot be placed here');
  await heard(page);
  await page.evaluate(() => (window.shaken = []));
  await button(page, 'place').tap();
  await frames(page, 3);
  expect(await built(page)).toHaveLength(1);
  expect([await heard(page), await page.evaluate(() => window.shaken.length)]).toEqual([['tap'], 1]);
});

test('a Kept that comes close gives the dodge button back at once, and the outline returns when it is gone', async ({ page }) => {
  await start(page);
  await choose(page, 'gate');
  await visit(page, 4, 'charge');
  // Read at once, because messages go by the real clock.
  expect(await page.evaluate(() => (window.__frames(1), document.querySelector('.toasts')!.textContent))).toContain('Placing waits');
  expect(await small(page)).toEqual(['bag', 'dodge']);
  await expect(page.locator('.tag')).toBeHidden();
  expect(await page.evaluate(() => window.__game.engine.outline)).toBeNull();
  // A thumb that was on its way to Place.
  await button(page, 'dodge').tap();
  await frames(page, 1);
  expect(await page.evaluate(() => window.__game.sim.state.player.dodge)).not.toBeNull();
  await page.evaluate(() => void (window.__game.sim.state.kept = []));
  await frames(page, 90);
  expect(await small(page)).toEqual(['cancel', 'place', 'turn']);
  expect(await page.evaluate(() => window.__game.placing.tool)).toBe('gate');
  expect(await built(page)).toEqual([]);
});

test('a call, the pause page or a turned phone puts nothing down and keeps the piece in hand', async ({ page }) => {
  await start(page);
  await choose(page, 'gate');
  const goOn = async () => {
    await page.getByRole('button', { name: 'Resume' }).tap();
    await frames(page, 3);
    expect(await small(page)).toEqual(['cancel', 'place', 'turn']);
    expect(await built(page)).toEqual([]);
  };
  await button(page, 'pause').tap();
  await goOn();
  await page.evaluate(() => {
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => true });
    document.dispatchEvent(new Event('visibilitychange'));
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => false });
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await goOn();
  await page.setViewportSize({ width: 412, height: 915 });
  await expect(page.locator('.turn')).toBeVisible();
  await page.setViewportSize({ width: 915, height: 412 });
  await expect(page.locator('.turn')).toBeHidden();
  await goOn();
  await page.evaluate(() => {
    window.__game.sim.state.player.hp = 1;
    window.__game.react([{ type: 'defeat' }]);
  });
  expect(await page.evaluate(() => window.__game.placing.tool)).toBeNull();
});

test('taking down a full box says in one line each what has come into the bag and that the rest is on the ground, clear of the words at the player', async ({ page }, info) => {
  await start(page);
  await page.setViewportSize({ width: 740, height: 360 });
  const items = ['wood', 'stone', 'fibre', 'berries', 'rawMeat', 'cookedMeat', 'torch', 'dirtyWater', 'cleanWater', 'spear', 'stoneAxe', 'bandage', 'herbs', 'arrow', 'stew', 'ration'] as const;
  for (const [wide, bag] of [[false, 'nearly full'], [true, 'nearly full'], [false, 'full'], [true, 'full'], [false, 'large']] as const) {
    await page.evaluate((wide) => {
      // Some phones have a wider font than this machine.
      document.body.style.cssText = wide ? 'letter-spacing: 0.12em; font-family: "DejaVu Sans"' : '';
      document.querySelector('.toasts')!.replaceChildren();
      window.__game.sim.state.structures = [];
      window.__game.sim.state.drops = [];
    }, wide);
    // Room for most of it, for nothing, or for all of it.
    await carry(page, ...Array.from({ length: bag === 'full' ? 14 : 1 }, (): [ItemId, number] => [bag === 'large' ? 'satchel' : 'club', 1]));
    await raise(page, 'storage', { rot: 0, box: items.map((item) => ({ item, n: 1 })) });
    await button(page, 'bag').tap();
    await page.locator('[data-tab=build]').tap();
    await does(page, 'clear').tap();
    await frames(page, 20);
    await expect(page.locator('.tag')).toContainText('and 16 stacks');
    await heard(page);
    await press(page, 'place');
    const said = await page.evaluate(() => {
      for (let i = 0; i < 90 && window.__game.sim.state.structures.length; i++) window.__frames(1);
      window.__frames(2);
      // All that can be read at once, also the words at the player.
      return [...document.querySelectorAll<HTMLElement>('.toast, .tag')].filter((e) => e.checkVisibility()).map((e) => {
        const { offsetHeight: h } = e;
        const r = e.getBoundingClientRect();
        // Where it comes to rest after it has slid in.
        return { text: e.textContent!, lines: Math.round((h - 10) / 20), top: e.matches('.tag') ? r.top : e.offsetParent!.getBoundingClientRect().top + e.offsetTop };
      }).sort((a, b) => a.top - b.top);
    });
    await page.mouse.up();
    // The words about the rest have no sound of their own: the box that comes apart is heard, and whatever does get into the bag.
    const sounds = await heard(page);
    expect(sounds, bag).toContain('crack');
    expect(sounds.includes('pickup'), bag).toBe(bag !== 'full');
    // Said once more for the picture, because the first may be over before a slow machine has drawn the world.
    await page.evaluate((texts) => {
      window.blind(false);
      window.__frames(1);
      window.blind(true);
      document.querySelector('.toasts')!.replaceChildren();
      for (const text of texts) window.__game.hud.toast(text);
      for (const el of document.querySelectorAll('.toast')) for (const a of el.getAnimations()) Object.assign(a, { currentTime: 600 }).pause();
    }, said.slice(0, -1).map((s) => s.text));
    await page.screenshot({ path: info.outputPath(`taken-down-${bag.replace(' ', '-')}${wide ? '-wide' : ''}.png`) });
    expect(await built(page)).toHaveLength(0);
    const got = expect.stringMatching(/^\+5 Wood and \d+ other things$/) as unknown;
    const words = { 'nearly full': [got, 'The rest is on the ground'], full: ['No room: it is all on the ground'], large: [got] }[bag];
    expect(said.map((s) => s.text), bag).toEqual([...words, 'Walk up to a piece']);
    // What stands alone may take a second line.
    if (words.length > 1) expect(said.slice(0, 2).map((s) => s.lines)).toEqual([1, 1]);
    said.slice(1).forEach((s, i) => expect(said[i]!.top + 10 + said[i]!.lines * 20).toBeLessThan(s.top));
    expect(await page.evaluate(() => window.__game.sim.state.drops.length > 0)).toBe(bag !== 'large');
    await button(page, 'cancel').tap();
    await frames(page, 20);
  }
  // Up to two things are still said one by one, and those of a kind together.
  const each = await page.evaluate(() => {
    document.querySelector('.toasts')!.replaceChildren();
    window.__game.hud.onEvents([['wood', 2], ['stone', 1], ['wood', 3]].map(([item, n]) => ({ type: 'pickup', item, n, x: 0, y: 0 })) as never);
    return [...document.querySelectorAll('.toast')].map((e) => e.textContent);
  });
  expect(each).toEqual(['+5 Wood', '+1 Stone']);
});

test('taking down: through the bag, and only while the button is held', async ({ page }) => {
  await start(page);
  await button(page, 'bag').tap();
  await page.locator('[data-tab=build]').tap();
  await expect(does(page, 'clear')).toHaveCount(0);
  await does(page, 'close').or(page.locator('.rail .close')).first().tap();
  await raise(page, 'wall', { put: { wood: 4 }, hp: 160 });
  await button(page, 'bag').tap();
  await does(page, 'clear').tap();
  await frames(page, 20);
  expect(await small(page)).toEqual(['cancel', 'place']);
  await expect(page.locator('.tag')).toHaveText('Wall gives back2');
  // Crossed out, like all that will not be there.
  expect(await page.evaluate(() => window.__game.engine.outline)).toMatchObject({ look: { kind: 'wall', ...AT, ok: false }, id: 700 });
  await button(page, 'place').tap();
  await frames(page, 3);
  expect(await built(page)).toHaveLength(1);
  await press(page, 'place');
  await frames(page, 15);
  const held = await button(page, 'place').evaluate((b) => Number((b as HTMLElement).style.getPropertyValue('--held')));
  expect(held).toBeGreaterThan(0.3);
  expect(held).toBeLessThan(0.7);
  await page.mouse.up();
  await frames(page, 3);
  expect(await built(page)).toHaveLength(1);
  await expect(page.locator('.tag')).toHaveText('Hold the button');
  await heard(page);
  await page.evaluate(() => (window.shaken = []));
  await press(page, 'place');
  // Read at once, because messages go by the real clock.
  expect(await page.evaluate(() => (window.__frames(40), document.querySelector('.toasts')!.textContent))).toBe('+2 Wood');
  await page.mouse.up();
  expect(await built(page)).toEqual([]);
  expect(await page.evaluate(() => window.__game.sim.state.player.pack)).toEqual([{ item: 'wood', n: 2 }]);
  // Heard and felt, and it needs no mark, because the player does it.
  const marks = () => page.locator('.cues i').count();
  expect([await heard(page), await page.evaluate(() => window.shaken), await marks()]).toEqual([['crack', 'pickup'], [20], 0]);
  // One that a Kept breaks is not the player's work: in the dark it is heard and marked, and the phone keeps still.
  await page.evaluate(() => {
    window.shaken = [];
    window.__game.sim.state.tick = 400 * 30;
    const { x, y } = window.__game.sim.state.player;
    window.__game.react([{ type: 'pieceGone', id: 700, kind: 'wall', x: x + 7, y, broken: true }]);
  });
  expect([await heard(page), await page.evaluate(() => window.shaken), await marks()]).toEqual([['crack'], [], 1]);
});

/** A fire behind the player, which makes a base of the place. */
const hearth = (page: Page) => raise(page, 'campfire', { id: 799, x: AT.x - 3, y: AT.y + 3, hp: 40, put: {} });
/** The box, whatever else stands there. */
const box = async (page: Page) => (await built(page)).filter((s) => s.kind === 'storage');
async function takeUp(page: Page): Promise<void> {
  await button(page, 'bag').tap();
  await page.locator('[data-tab=build]').tap();
  await does(page, 'move').tap();
  await frames(page, 20);
  await button(page, 'place').tap();
  await frames(page, 20);
}
/** One step to the north, looking east as before, where there is nothing. */
const goNorth = (page: Page) => page.evaluate(({ x, y }) => {
  Object.assign(window.__game.sim.state.player, { x: x - 0.5, y: y - 1.5, prevX: x - 0.5, prevY: y - 1.5, vx: 0, vy: 0, facing: 0 });
  window.__frames(3);
}, AT);

test('moving: through the bag, one tap at the box and one at its new place, and all that is in it comes along', async ({ page }) => {
  await start(page);
  await raise(page, 'wall', { hp: 160 });
  await button(page, 'bag').tap();
  await page.locator('[data-tab=build]').tap();
  // Nothing here could be moved, so it is not offered.
  await expect(does(page, 'clear')).toBeVisible();
  await expect(does(page, 'move')).toHaveCount(0);
  await page.locator('.rail .close').tap();
  await page.evaluate(() => void (window.__game.sim.state.structures = []));
  await hearth(page);
  const things = [{ item: 'wood' as const, n: 30 }, { item: 'torch' as const, n: 1, wear: 60 }];
  await raise(page, 'storage', { hp: 41, box: things });
  await button(page, 'bag').tap();
  await does(page, 'move').tap();
  await frames(page, 20);
  expect(await small(page)).toEqual(['cancel', 'place']);
  await expect(page.locator('.tag')).toHaveText('Storage box Tap to move');
  await expect(button(page, 'place')).toHaveAttribute('aria-label', 'Pick up the storage box to move it');
  const outline = () => page.evaluate(() => window.__game.engine.outline);
  expect(await outline()).toMatchObject({ look: { kind: 'storage', ...AT, ok: true }, id: 701 });
  await button(page, 'place').tap();
  await frames(page, 20);
  expect(await small(page)).toEqual(['cancel', 'place', 'turn']);
  await expect(page.locator('.tag')).toHaveText('Walk to its new place');
  expect(await outline()).toMatchObject({ look: { ...AT, ok: true }, id: 701 });
  // Not yet: it would come down where it stands.
  await button(page, 'place').tap();
  await frames(page, 3);
  await goNorth(page);
  await expect(page.locator('.tag')).toHaveText('Storage box goes here');
  expect(await outline()).toMatchObject({ look: { x: AT.x, y: AT.y - 2, rot: 1, ok: true }, like: 701 });
  await button(page, 'turn').tap();
  await frames(page, 2);
  expect(await box(page)).toMatchObject([{ ...AT, rot: 1, hp: 41 }]);
  await heard(page);
  await page.evaluate(() => (window.shaken = []));
  await button(page, 'place').tap();
  await frames(page, 4);
  expect(await box(page)).toMatchObject([{ id: 701, x: AT.x, y: AT.y - 2, rot: 2, hp: 41, solid: true, box: things }]);
  expect([await heard(page), await page.evaluate(() => window.shaken), await page.locator('.cues i').count()]).toEqual([['thud'], [12], 0]);
  await expect(page.locator('.tag')).toHaveText('It stands here now');
  expect(await page.evaluate(() => window.__game.sim.state.player.pack)).toEqual([]);
  // It is drawn there and nowhere else.
  const drawn = await page.evaluate(() => [...window.__game.engine.structures.modelOf(701)!.matrix.elements].slice(12));
  expect([drawn[0], drawn[2]]).toEqual([AT.x + 0.5, AT.y - 1.5]);
  // One tap puts the tool away, and the button opens the box where it is now.
  await frames(page, 20);
  await button(page, 'cancel').tap();
  await frames(page, 20);
  expect(await small(page)).toEqual(['bag', 'dodge']);
  await press(page, 'action');
  await frames(page, 30);
  await page.mouse.up();
  await expect(page.locator('[data-side=box] header b')).toHaveText('2/16');
});

test('moving: a call, the pause page, a turned phone, a Kept, cancel and a reload leave the box where it was, whole', async ({ page }) => {
  await start(page);
  await hearth(page);
  const things = [{ item: 'stone' as const, n: 9 }];
  await raise(page, 'storage', { box: things });
  const whole = async (how: string) => expect(await box(page), how).toMatchObject([{ ...AT, rot: 1, hp: 100, box: things }]);
  const inHand = () => page.evaluate(() => window.__game.placing.lifted);
  await takeUp(page);
  await goNorth(page);
  expect(await inHand()).toBe(701);
  const goOn = async (how: string) => {
    await whole(how);
    await page.getByRole('button', { name: 'Resume' }).tap();
    await frames(page, 3);
    await whole(how);
    expect([await inHand(), await small(page)], how).toEqual([701, ['cancel', 'place', 'turn']]);
  };
  // The thumb is on the button when the page comes up.
  await press(page, 'pause');
  await page.mouse.up();
  await goOn('pause');
  await page.evaluate(() => {
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => true });
    document.dispatchEvent(new Event('visibilitychange'));
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => false });
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await goOn('a call');
  await page.setViewportSize({ width: 412, height: 915 });
  await expect(page.locator('.turn')).toBeVisible();
  await page.setViewportSize({ width: 915, height: 412 });
  await expect(page.locator('.turn')).toBeHidden();
  await goOn('turned');
  await visit(page, 4, 'charge');
  expect(await page.evaluate(() => (window.__frames(1), document.querySelector('.toasts')!.textContent))).toContain('Placing waits');
  expect(await small(page)).toEqual(['bag', 'dodge']);
  await whole('a Kept');
  await page.evaluate(() => void (window.__game.sim.state.kept = []));
  await frames(page, 100);
  expect(await inHand()).toBe(701);
  // Cancel first leaves the box alone, and then puts the tool away.
  await button(page, 'cancel').tap();
  await frames(page, 20);
  expect([await inHand(), await small(page)]).toEqual([null, ['cancel', 'place']]);
  await button(page, 'cancel').tap();
  await frames(page, 20);
  expect(await small(page)).toEqual(['bag', 'dodge']);
  await whole('cancel');
  await page.evaluate(({ x, y }) => {
    Object.assign(window.__game.sim.state.player, { x: x - 0.5, y: y + 0.5, facing: 0 });
    window.__frames(3);
  }, AT);
  await takeUp(page);
  await goNorth(page);
  expect(await inHand()).toBe(701);
  await button(page, 'pause').tap();
  // What a reload would find.
  const kept = await page.evaluate(() => JSON.parse(JSON.stringify(window.__game.sim.state.structures)) as Structure[]);
  expect(kept.filter((s) => s.kind === 'storage')).toMatchObject([{ ...AT, rot: 1, hp: 100, box: things }]);
  await page.reload();
  await page.evaluate(() => window.__frames(5));
  await page.getByRole('button', { name: /Resume|Continue/ }).first().tap();
  await frames(page, 5);
  await whole('a reload');
  expect(await inHand()).toBeNull();
});

test('moving: on the lowest phone both tools leave room for what is said about building', async ({ page }) => {
  await start(page);
  await page.setViewportSize({ width: 568, height: 260 });
  await raise(page, 'storage');
  await button(page, 'bag').tap();
  await page.locator('[data-tab=build]').tap();
  await expect(does(page, 'move')).toBeVisible();
  await expect(does(page, 'clear')).toBeVisible();
  // Whole, without having to scroll for it.
  const room = await page.evaluate(() => {
    const words = document.querySelector('.about p')!.getBoundingClientRect();
    const tools = document.querySelector('.tools')!.getBoundingClientRect();
    return tools.top - words.bottom;
  });
  expect(room).toBeGreaterThanOrEqual(0);
});

test('moving: says what stays where it is, and that it has to wait for a raid', async ({ page }) => {
  await start(page);
  await hearth(page);
  await raise(page, 'gate');
  await raise(page, 'snare', { y: AT.y + 8, solid: false, put: {} });
  await button(page, 'bag').tap();
  await page.locator('[data-tab=build]').tap();
  await does(page, 'move').tap();
  await frames(page, 20);
  await expect(page.locator('.tag')).toHaveText('Gate cannot be moved');
  await expect(page.locator('.tag')).toHaveClass(/bad/);
  await expect(button(page, 'place')).toHaveClass(/off/);
  await expect(button(page, 'place').locator('u')).toBeVisible();
  await heard(page);
  await page.evaluate(() => (window.shaken = []));
  await button(page, 'place').tap();
  await frames(page, 3);
  expect([await heard(page), await page.evaluate(() => window.shaken.length), await small(page)]).toEqual([['tap'], 1, ['cancel', 'place']]);
  // Those who have come for a raid are farther off than any that would be a reason to stop building.
  await visit(page, 12, 'watch');
  await page.evaluate(() => {
    const { sim } = window.__game;
    Object.assign(sim.state.structures[1]!, { kind: 'storage', box: [] });
    sim.state.kept[0]!.group = 5;
    sim.state.groups[5] = { raid: true, broken: false } as never;
    sim.base.refresh();
    window.__game.placing.aim(sim);
    // Only the words. No time passes.
    window.__frames(1, 0);
  });
  await expect(page.locator('.tag')).toHaveText('Not during a raid');
  expect(await page.evaluate(() => window.__game.placing.fixed)).toBe('raid');
});

test('storage: one tap moves a stack, each side says what happened and when it is full', async ({ page }) => {
  await start(page);
  await carry(page, ['wood', 20], ['stone', 14], ['spear', 1]);
  await raise(page, 'storage', { box: [{ item: 'wood', n: 25 }, { item: 'leaves', n: 3 }] });
  await expect(button(page, 'action')).toHaveAttribute('aria-label', /open/i);
  await press(page, 'action');
  await frames(page, 30);
  await page.mouse.up();
  await expect(page.locator('.menu.chest')).toBeVisible();
  const side = (name: 'bag' | 'box') => page.locator(`[data-side=${name}]`);
  const pack = () => page.evaluate(() => window.__game.sim.state.player.pack.map((s) => [s.item, s.n]));
  const box = async () => (await built(page))[0]!.box!.map((s) => [s.item, s.n]);
  await expect(side('bag').locator('h2')).toHaveText('Your bag');
  await expect(side('box').locator('header b')).toHaveText('2/16');
  expect(await heard(page)).toContain('open');
  await side('bag').locator('[data-item=stone]').tap();
  expect([await pack(), await box()]).toEqual([[['wood', 20], ['spear', 1]], [['wood', 25], ['leaves', 3], ['stone', 14]]]);
  await expect(side('box').locator('p')).toHaveText('Put in 14 stone');
  await expect(side('box').locator('.fresh')).toHaveAttribute('data-item', 'stone');
  expect(await heard(page)).toEqual(['rustle']);
  await side('box').locator('[data-item=leaves]').tap();
  expect([await pack(), await box()]).toEqual([[['wood', 20], ['spear', 1], ['leaves', 3]], [['wood', 25], ['stone', 14]]]);
  await expect(side('bag').locator('p')).toHaveText('Took 3 leaves');
  // The time stands still meanwhile.
  const { tick } = await page.evaluate(() => ({ tick: window.__game.sim.state.tick }));
  await frames(page, 10);
  expect(await page.evaluate(() => window.__game.sim.state.tick)).toBe(tick);

  await page.evaluate(() => {
    const b = window.__game.sim.state.structures[0]!.box!;
    while (b.length < 16) b.push({ item: 'fibre', n: 30 });
  });
  await side('bag').locator('[data-item=wood]').tap();
  await expect(side('box').locator('p')).toHaveText('Full. Only 5 wood fitted');
  await expect(side('box').locator('header b')).toHaveText('Full');
  await heard(page);
  await page.evaluate(() => (window.shaken = []));
  await side('bag').locator('[data-item=wood]').tap();
  await expect(side('box').locator('p')).toHaveText('The box is full');
  expect((await pack())[0]).toEqual(['wood', 15]);
  expect([await heard(page), await page.evaluate(() => window.shaken)]).toEqual([['tap'], [25]]);
  await page.evaluate(() => {
    const p = window.__game.sim.state.player.pack;
    while (p.length < 14) p.push({ item: 'stone', n: 30 });
  });
  await side('box').locator('[data-item=fibre]').first().tap();
  await expect(side('bag').locator('p')).toHaveText('Your bag is full');
  expect(await box()).toHaveLength(16);
  await does(page, 'close').tap();
  await frames(page, 3);
  await expect(page.locator('.menu')).toHaveCount(0);
  expect(await page.evaluate(() => window.__game.sim.state.tick)).toBeGreaterThan(tick);
});

test('storage: the satchel stays in the bag while more is carried than fits without it', async ({ page }) => {
  await start(page);
  await carry(page, ['satchel', 1], ['wood', 30], ['wood', 30], ...Array.from({ length: 13 }, (): [ItemId, number] => ['stone', 30]));
  await raise(page, 'storage', { box: [] });
  await press(page, 'action');
  await frames(page, 30);
  await page.mouse.up();
  await expect(page.locator('.menu.chest')).toBeVisible();
  const side = (name: 'bag' | 'box') => page.locator(`[data-side=${name}]`);
  const all = () => page.evaluate(() => {
    const { player, structures, drops } = window.__game.sim.state;
    return [player.pack.length, structures[0]!.box!.length, drops.length];
  });
  expect(await all()).toEqual([16, 0, 0]);
  await heard(page);
  await side('bag').locator('[data-item=satchel]').tap();
  await expect(side('bag').locator('p')).toHaveText('1 would fall out without it');
  await expect(side('bag').locator('p')).toHaveClass('why');
  expect([await all(), await heard(page)]).toEqual([[16, 0, 0], ['tap']]);
  // One less, and it goes.
  await side('bag').locator('[data-item=wood]').first().tap();
  await side('bag').locator('[data-item=satchel]').tap();
  await expect(side('box').locator('p')).toHaveText('Put in satchel');
  await expect(side('bag').locator('p')).toHaveText('Tap to put in the box');
  await expect(side('bag').locator('header b')).toHaveText('Full');
  expect(await all()).toEqual([14, 2, 0]);
});

test('storage: a damaged box opens for a player who carries wood, and is repaired on its page', async ({ page }) => {
  await start(page);
  await carry(page, ['wood', 5]);
  await raise(page, 'storage', { box: [], hp: 75 });
  await press(page, 'action');
  await frames(page, 30);
  await page.mouse.up();
  await expect(page.locator('.menu.chest')).toBeVisible();
  expect((await built(page))[0]!.hp).toBe(75);
  await expect(does(page, 'mend')).toContainText('5/2');
  await does(page, 'mend').tap();
  await does(page, 'mend').tap();
  expect((await built(page))[0]!.hp).toBe(100);
  await expect(page.locator('[data-side=box] p')).toHaveText('As good as new');
  await expect(does(page, 'mend')).toBeHidden();
  await expect(page.locator('[data-side=bag] [data-item=wood]')).toContainText('3');
});

test('a Kept behind a wall does not end placing, and is marked all the same', async ({ page }) => {
  await start(page);
  await page.evaluate(({ x, y }) => {
    const { sim } = window.__game;
    sim.state.structures = [-2, -1, 0, 1, 2].map((i) => ({ id: 800 + i, area: sim.area.id, kind: 'stoneWall', x: x + 1, y: y + i, rot: 0, put: {}, done: true, solid: true, hp: 1e6 }));
    sim.base.refresh();
  }, AT);
  await choose(page, 'campfire');
  await visit(page, 4, 'watch');
  const seen = await page.evaluate(() => {
    const g = window.__game;
    const k = g.sim.state.kept[0]!;
    const { x, y } = k;
    let marks = 0;
    let gone = 0;
    // Held where it is. It stands still, so it is heard to murmur.
    for (let i = 0; i < 90; i++) {
      Object.assign(k, { x, y, prevX: x, prevY: y, mode: 'watch' });
      window.__frames(1);
      if (document.querySelector('.cues i')) marks++;
      if (!g.placing.on) gone++;
    }
    return { marks, gone, shown: g.engine.shows(77), log: g.sound.log.splice(0), said: document.querySelector('.toasts')!.textContent };
  });
  expect(seen).toMatchObject({ gone: 0, shown: false, said: '' });
  expect(seen.marks).toBeGreaterThan(0);
  expect(seen.log).toContain('murmur');
  await expect(page.locator('.tag')).toContainText('Campfire');
  // The wall goes, and with it the outline.
  await page.evaluate(() => {
    const { sim } = window.__game;
    sim.state.structures = [];
    sim.base.refresh();
    window.__frames(2);
  });
  expect(await small(page)).toEqual(['bag', 'dodge']);
});

for (const lefty of [false, true]) {
  test(`marks cover neither the buttons for placing nor the words at the outline, ${lefty ? 'left' : 'right'}-handed`, async ({ page }) => {
    test.slow();
    const inset = { left: 47, right: 47, top: 0, bottom: 21 };
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: inset });
    await page.setViewportSize({ width: 740, height: 360 });
    await start(page);
    await carry(page, ['berries', 9], ['wood', 30], ['rope', 30], ['leaves', 30]);
    const found = await page.evaluate(([lefty, looks, inset, at]) => {
      const { hud, sim, placing } = window.__game;
      const p = sim.state.player;
      hud.root.classList.toggle('lefty', lefty);
      // Marks go by the real clock, and this takes longer than one lives on a slow machine.
      const now = performance.now();
      performance.now = () => now;
      const clear = () => (hud.marks as unknown as { live: { el: HTMLElement }[] }).live.splice(0).forEach((m) => m.el.remove());
      const rack = { id: 700, area: sim.area.id, kind: 'dryingRack' as const, ...at, rot: 1 as const, put: { wood: 6, rope: 2 }, done: true, solid: true, hp: 100, hung: [-1e6, 1e6] };
      const lines = { id: 701, area: sim.area.id, kind: 'shelter' as const, ...at, rot: 1 as const, put: {}, done: false, solid: false, hp: 0 };
      const box = { ...rack, kind: 'storage' as const, box: [] };
      const fire = { ...rack, id: 702, x: at.x - 3, y: at.y + 3, kind: 'campfire' as const };
      /** What the player has in hand before and after, what stands there, and the words that belong to the state after. */
      const steps = [
        { from: null, to: 'shelter', there: [], says: 'Shelter' },
        { from: null, to: 'wall', there: [rack], says: 'Something is here' },
        { from: null, to: 'clear', there: [rack], says: 'Gives back' },
        { from: null, to: 'move', there: [box, fire], says: 'Tap to move' },
        { from: 'shelter', to: null, there: [], says: '' },
        { from: 'wall', to: null, there: [lines], says: 'Shelter' },
      ] as const;
      const problems = new Set<string>();
      let n = 0;
      let aside = 0;
      let pushed = 0;
      for (const wide of [false, true]) {
        document.body.style.cssText = wide ? 'letter-spacing: 0.06em; font-family: "DejaVu Sans"' : '';
        for (const step of steps) for (const facing of step.there.length ? [0] : [0, Math.PI / 2, Math.PI, -Math.PI / 2]) {
          sim.state.structures = step.there.map((s) => structuredClone(s) as Structure);
          sim.base.refresh();
          p.facing = facing;
          const take = (tool: typeof step.from | typeof step.to) => (tool ? placing.start(sim, tool) : placing.stop());
          for (const look of looks) for (let i = 0; i < 48; i++) {
            const turn = (i / 48) * Math.PI * 2;
            const where = `${wide ? 'wide, ' : ''}${step.from} to ${step.to}, facing ${facing.toFixed(1)}: ${look} at ${Math.round((turn * 180) / Math.PI)} degrees`;
            clear();
            document.querySelector('.toasts')!.replaceChildren();
            // Half of the marks are there first and have to make room for what comes, in the very frame in which it comes.
            if (i % 2) {
              take(step.from);
              window.__frames(1, 1);
              hud.cue(Math.cos(turn), Math.sin(turn), look);
              take(step.to);
              window.__frames(1, 1);
            } else {
              take(step.to);
              window.__frames(1, 1);
              hud.cue(Math.cos(turn), Math.sin(turn), look);
              window.__frames(1, 1);
            }
            const tag = document.querySelector<HTMLElement>('.tag')!;
            if (!tag.textContent!.includes(step.says) || tag.hidden === !!step.says) problems.add(`${where}: the words are "${tag.textContent}"`);
            // Half way through a mark's life, with everything else grown to its size.
            for (const a of document.getAnimations()) {
              const of = (a.effect as KeyframeEffect).target!;
              if (of.closest('.cues')) {
                a.pause();
                a.currentTime = 400;
              } else if (a.effect!.getComputedTiming().endTime !== Infinity) a.finish();
            }
            const all = document.querySelectorAll<HTMLElement>('.cues i');
            if (all.length !== 1) problems.add(`${where}: ${all.length} marks`);
            const mark = all[0]!;
            if (getComputedStyle(mark).opacity !== '1') problems.add(`${where} is faint`);
            const box = mark.getBoundingClientRect();
            const [cx, cy, half] = [box.left + box.width / 2, box.top + box.height / 2, mark.offsetWidth / 2];
            const angle = Number.parseFloat(mark.style.getPropertyValue('--turn'));
            const [px, py] = [cx + Math.cos(angle) * half * Math.SQRT2, cy + Math.sin(angle) * half * Math.SQRT2];
            const r = { left: Math.min(cx - half, px), right: Math.max(cx + half, px), top: Math.min(cy - half, py), bottom: Math.max(cy + half, py) };
            if (r.left < inset.left || r.top < inset.top || r.right > innerWidth - inset.right || r.bottom > innerHeight - inset.bottom) problems.add(`${where} leaves the safe area`);
            if (r.left < innerWidth / 2 + 14 && r.right > innerWidth / 2 - 14 && r.top < innerHeight / 2 + 20 && r.bottom > innerHeight / 2 - 46) problems.add(`${where} covers the player`);
            for (const el of document.querySelectorAll('.bar, .clock, .need, .tag, .btn, .btn b')) {
              const b = el.getBoundingClientRect();
              if (b.width && r.left < b.right && b.left < r.right && r.top < b.bottom && b.top < r.bottom) problems.add(`${where} covers ${el.getAttribute('data-b') ?? el.className}`);
            }
            const [dx, dy] = [cx - innerWidth / 2, cy - innerHeight / 2];
            aside = Math.max(aside, Math.abs(Math.atan2(dx * Math.sin(angle) - dy * Math.cos(angle), dx * Math.cos(angle) + dy * Math.sin(angle))));
            if (Math.abs(dx) < innerWidth / 2 - 110 && Math.abs(dy) < innerHeight / 2 - 60) pushed++;
            n++;
          }
        }
      }
      return { problems: [...problems], n, aside, pushed };
    }, [lefty, Object.keys(MARKS) as (keyof typeof MARKS)[], inset, AT] as const);
    console.log(`${found.n} marks, ${found.pushed} of them well inside the picture, farthest aside ${found.aside.toFixed(2)} radians`);
    expect(found.problems).toEqual([]);
    expect(found.n).toBe(2 * 12 * Object.keys(MARKS).length * 48);
    expect(found.pushed).toBeGreaterThan(0);
    // It still points the right way when it goes round something.
    expect(found.aside).toBeLessThan(1.31);
  });
}

for (const [width, height] of [[740, 360], [915, 412]] as const) {
  for (const inset of [{ left: 0, right: 0, top: 0, bottom: 0 }, { left: 47, right: 47, top: 0, bottom: 21 }]) {
    test(`placing, blueprints and storage fit ${width}x${height} with ${inset.left ? 'a notch and home bar' : 'no insets'}`, async ({ page }) => {
      test.slow();
      const cdp = await page.context().newCDPSession(page);
      await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: inset });
      await page.setViewportSize({ width, height });
      await start(page);
      for (const [lefty, wide] of [[false, false], [true, false], [false, true], [true, true]]) {
        await page.evaluate(([lefty, wide]) => {
          document.querySelector('.hud')!.classList.toggle('lefty', lefty);
          document.body.style.cssText = wide ? 'letter-spacing: 0.06em; font-family: "DejaVu Sans"' : '';
          window.__game.sim.state.structures = [];
          window.__game.sim.base.refresh();
        }, [lefty, wide] as const);
        const how = `${lefty ? 'left' : 'right'}-handed${wide ? ', wide font' : ''}`;
        await carry(page, ['wood', 30], ['stone', 30], ['leaves', 30], ['rope', 30], ['satchel', 1], ['spear', 1], ...Array.from({ length: 14 }, (): [ItemId, number] => ['fibre', 30]));

        await button(page, 'bag').tap();
        await page.locator('[data-tab=build]').tap();
        const scroll = page.locator('.plans .scroll, .scroll').first();
        for (let at = 0; at < 1200; at += 200) {
          await scroll.evaluate((e, at) => void (e.scrollTop = at), at);
          expect(await audit(page, { inset, root: '.menu' }), `${how}, blueprints at ${at}`).toEqual([]);
        }
        await page.locator('[data-plan=shelter]').tap();
        await frames(page, 20);
        for (const facing of [0, Math.PI / 2, Math.PI, -Math.PI / 2]) {
          await face(page, facing);
          await expect(page.locator('.tag')).toContainText('30/10');
          expect(await audit(page, { inset, root: '.hud' }), `${how}, placing towards ${facing}`).toEqual([]);
        }
        await button(page, 'cancel').tap();
        await face(page, 0);

        // Full to the last place, with the largest bag, and damaged.
        await raise(page, 'storage', { hp: 5, box: Array.from({ length: 16 }, () => ({ item: 'wood', n: 30 })) });
        await frames(page, 10);
        await press(page, 'action');
        await frames(page, 30);
        await page.mouse.up();
        await expect(page.locator('[data-side=bag] button')).toHaveCount(20);
        expect(await audit(page, { inset, root: '.menu' }), `${how}, storage`).toEqual([]);
        await page.locator('[data-side=bag] button').first().tap();
        await expect(page.locator('[data-side=box] p')).toHaveText('The box is full');
        expect(await audit(page, { inset, root: '.menu' }), `${how}, storage says that it is full`).toEqual([]);
        await page.evaluate(() => void window.__game.sim.state.structures[0]!.box!.pop());
        await page.locator('[data-side=bag] [data-item=satchel]').tap();
        await expect(page.locator('[data-side=bag] p')).toHaveText('5 would fall out without it');
        expect(await audit(page, { inset, root: '.menu' }), `${how}, storage keeps the satchel out`).toEqual([]);
        await does(page, 'close').tap();
        await frames(page, 20);

        await button(page, 'bag').tap();
        await page.locator('[data-tab=build]').tap();
        await does(page, 'move').tap();
        await frames(page, 20);
        // A box by itself is no base.
        await expect(page.locator('.tag')).toHaveText('Only within the base');
        expect(await audit(page, { inset, root: '.hud' }), `${how}, moving a box that has to stay`).toEqual([]);
        await hearth(page);
        await expect(page.locator('.tag')).toHaveText('Storage box Tap to move');
        expect(await audit(page, { inset, root: '.hud' }), `${how}, moving, before`).toEqual([]);
        await button(page, 'place').tap();
        await frames(page, 20);
        for (const facing of [0, Math.PI / 2, Math.PI, -Math.PI / 2]) {
          await face(page, facing);
          await expect(page.locator('.tag')).toHaveText(facing ? 'Storage box goes here' : 'Walk to its new place');
          expect(await audit(page, { inset, root: '.hud' }), `${how}, moving towards ${facing}`).toEqual([]);
        }
        await face(page, 0);
        for (let i = 0; i < 2; i++) {
          await button(page, 'cancel').tap();
          await frames(page, 20);
        }
        await page.evaluate(() => {
          const { sim } = window.__game;
          sim.state.structures = sim.state.structures.filter((s) => s.kind === 'storage');
          sim.base.refresh();
        });

        await button(page, 'bag').tap();
        await page.locator('[data-tab=build]').tap();
        await does(page, 'clear').tap();
        await frames(page, 20);
        await expect(page.locator('.tag')).toHaveText('Gives back4 and 15 stacks');
        expect(await audit(page, { inset, root: '.hud' }), `${how}, taking down`).toEqual([]);
        // The most different things that one piece can give back.
        await page.evaluate(() => {
          const { sim } = window.__game;
          sim.state.structures = [];
          sim.base.refresh();
        });
        await raise(page, 'dryingRack', { hung: [-1e6, 1e6] });
        await expect(page.locator('.tag span')).toHaveCount(3);
        expect(await audit(page, { inset, root: '.hud' }), `${how}, taking down a full rack`).toEqual([]);
        await button(page, 'cancel').tap();
        await frames(page, 20);
      }
    });
  }
}

test.describe('shut in by what is built', () => {
  /** Walls on all sides of the player, and one who goes round outside. */
  const shutIn = (page: Page, kind: StructureKind = 'wall') => page.evaluate(({ kind, x, y }) => {
    const { sim } = window.__game;
    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) if (dx || dy) sim.state.structures.push({ id: 750 + dx * 3 + dy, area: sim.area.id, kind, x: x - 1 + dx, y: y + dy, rot: 0, put: { wood: 2 }, done: true, solid: true, hp: 100, ...(kind === 'storage' && { box: [] }) });
    }
    sim.base.refresh();
  }, { kind, ...AT });
  const said = (page: Page) => page.evaluate(() => (window.__frames(2), document.querySelector('.toasts')!.textContent));
  const east = (page: Page) => page.evaluate(({ x, y }) => window.__game.sim.state.structures.some((s) => s.x === x && s.y === y), AT);

  test('a player is told of Take down, and gets out with it while a Watcher goes round outside', async ({ page }) => {
    await start(page);
    await visit(page, 4, 'circle');
    await shutIn(page);
    expect(await said(page)).toBe('Shut in? Take down a piece: bag, Build');
    await page.evaluate(() => document.querySelector('.toasts')!.replaceChildren());
    // They go round for as long as they like.
    await frames(page, 600);
    expect(await page.evaluate(() => window.__game.sim.state.kept[0]!.mode)).not.toMatch(/watch|flee|down/);
    await button(page, 'bag').tap();
    await page.locator('[data-tab=build]').tap();
    await does(page, 'clear').tap();
    await frames(page, 20);
    // Said once, and nothing about danger.
    expect(await said(page)).toBe('');
    expect(await small(page)).toEqual(['cancel', 'place']);
    await face(page, 0);
    await press(page, 'place');
    await frames(page, 40);
    await page.mouse.up();
    expect(await east(page)).toBe(false);
    // With a way out it is as for everybody else: the dodge button is there again.
    await visit(page, 4, 'circle');
    await frames(page, 2);
    expect(await small(page)).toEqual(['bag', 'dodge']);
    await page.evaluate(() => void (window.__game.sim.state.kept = []));
    await page.keyboard.down('KeyD');
    await frames(page, 60);
    await page.keyboard.up('KeyD');
    expect(await page.evaluate(({ x }) => window.__game.sim.state.player.x - x, AT)).toBeGreaterThan(1.5);
  });

  test('the dodge button is back for as long as an arm is up, and then Take down', async ({ page }) => {
    await start(page);
    await shutIn(page, 'storage');
    await frames(page, 2);
    await page.evaluate(() => document.querySelector('.toasts')!.replaceChildren());
    await page.evaluate(() => window.__game.placing.start(window.__game.sim, 'clear'));
    await visit(page, 2, 'circle');
    await frames(page, 2);
    expect(await small(page)).toEqual(['cancel', 'place']);
    await visit(page, 2, 'strike');
    await frames(page, 2);
    expect(await small(page)).toEqual(['bag', 'dodge']);
    await expect(button(page, 'dodge')).toHaveClass(/now/);
    expect(await said(page)).toBe('');
    // The arm stays up until the page says otherwise, and after that somebody still goes round.
    await page.evaluate(() => {
      const { sim } = window.__game;
      for (let i = 0; i < 100; i++) {
        const { x, y } = sim.state.player;
        Object.assign(sim.state.kept[0]!, { mode: i < 10 ? 'strike' : 'circle', t: 0, until: 99, x: x + 2, y });
        window.__frames(1);
      }
    });
    expect(await small(page)).toEqual(['cancel', 'place']);
  });
});
