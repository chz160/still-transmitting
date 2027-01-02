import { expect as strict, test, type CDPSession, type Locator, type Page } from '@playwright/test';
import { RADIO_SAID } from '../../src/data/music.ts';
import { AFTER_SCENE, CARD_RULE, CARDS, LINES, NEED_CARDS, PROMPTS, SKIPPED, TAKE_DOWN, TEACHING, type CardId } from '../../src/data/teaching.ts';
import { TICK_RATE } from '../../src/data/tuning.ts';
import type { PhoneSettings } from '../../src/platform/settings.ts';
import { newGame } from '../../src/sim/newGame.ts';
import { cloneState } from '../../src/sim/save.ts';
import { Sim } from '../../src/sim/sim.ts';
import type { GameState } from '../../src/sim/types.ts';
import { HEARD_YOU } from '../../src/ui/loudness.ts';
import { ASLEEP } from '../../src/ui/pages.ts';
import { EASY, stored } from '../helpers/address.ts';
import { atStage } from '../helpers/attention.ts';
import { evening, untilThen } from '../helpers/night.ts';
import { NOTCH } from '../helpers/audit.ts';
import { countGl, holdFrames, type TestWindow } from '../helpers/page.ts';
import { intentOf, stepsTo, wordsIn } from '../helpers/pupil.ts';
import { AWAY, hide } from '../helpers/scenes.ts';

/** What the game explains to somebody who is new to it: the first steps by prompts, and the cards. Every other test goes without (`NO_SCENES`). When a card may come is in tests/unit/cards.test.ts. */

declare const window: Window & TestWindow & {
  __game: {
    show(sim: object): void; explain(card: CardId): void; openBag(): void; goOn(): void; restart(): void; cards: { off: boolean }; steps: { prompt: string | null; step(): void }; raidScene: { stands(sim: object): string };
    placing: { tool: string | null; start(sim: object, tool: string): void; stop(): void }; engine: { cameraYaw: number }; sayRadio(words: string): void; sound: { play(name: string, ...more: unknown[]): void }; hud: { heard(text: string): void; toast(text: string, radio?: boolean, ms?: number): void }; scenes: { at: object | null };
  };
  __settings: PhoneSettings; __said: { text: string; at: number }[];
};

const expect = strict.configure({ timeout: 20_000 });
/** Without the opening, but with everything that explains. */
test.use({ storageState: stored({ ...EASY, scenes: 'off' }) });
test.describe.configure({ timeout: 240_000 });

const frames = (page: Page, n: number, ms = 33) => page.evaluate(([n, ms]) => window.__frames(n!, ms), [n, ms]);
const mode = (page: Page) => page.evaluate(() => window.__game.mode);
const tick = (page: Page) => page.evaluate(() => window.__game.sim.state.tick);
const prompt = (page: Page) => page.locator('.prompt');
const card = (page: Page) => page.locator('.page.card');
const goOn = (page: Page) => page.getByRole('button', { name: 'Go on', exact: true });
/** A page does nothing for a moment after it has been drawn, which here takes a frame. */
const awake = async (page: Page) => {
  await frames(page, 1);
  await page.waitForTimeout(ASLEEP + 100);
};
const close = async (page: Page) => {
  await awake(page);
  await goOn(page).tap();
  await frames(page, 2);
  await expect(card(page)).toHaveCount(0);
};
const told = (page: Page) => page.evaluate(() => (JSON.parse(localStorage.getItem('still-transmitting/told') ?? '{}') as { said?: string[] }).said ?? []);

async function open(page: Page): Promise<void> {
  await countGl(page, false);
  await holdFrames(page);
  await page.addInitScript(() => (Element.prototype.requestFullscreen = () => Promise.resolve()));
  await page.goto('/');
  await page.evaluate(() => (window.__game.play(), window.__frames(2)));
}
/** Goes on with a game that was made ready outside the browser. `said` is what this phone has explained in it before. */
async function goOnWith(page: Page, state: GameState, said: string[] = []): Promise<void> {
  // Where the signal has long been explained and followed, this phone knows that too.
  const known = state.story.heard ? [...said, 'signal followed 1', 'signal followed 2', `signal ${state.player.nth} 1 1`] : said;
  await page.evaluate(([s, said]) => {
    const g = window.__game;
    if (said.length) localStorage.setItem('still-transmitting/told', JSON.stringify({ seed: s.seed, said }));
    const Own = g.sim.constructor as new (s: GameState) => Sim;
    g.show(new Own(s));
    g.play();
    window.__frames(2);
  }, [state, known] as const);
}
/**
 * For `goOnWith`, where a test is about something else. That line comes by itself in the home of `afternoon`, at a quiet moment, and has a test of its own. It goes by the clock on the wall, and cards and radio
 * wait for it, as they should. A fast machine plays a minute and a half of the game in that time, so a test that counts seconds of the game would find nothing but the waiting.
 */
const TAKEN_DOWN = ['take down'];
/** The time that a message is there has gone by. Before "nothing comes", or it would only prove that whatever comes waits for the message. */
async function read(page: Page): Promise<void> {
  await page.evaluate(() => {
    for (const e of document.querySelectorAll('.toast')) for (const a of e.getAnimations()) a.finish();
  });
  await expect(page.locator('.toast')).toHaveCount(0);
}
/** Closes the browser and goes on with the game that was kept. */
async function again(page: Page): Promise<void> {
  await page.reload();
  await page.getByRole('button', { name: 'Continue' }).tap();
  await expect.poll(async () => (await frames(page, 1), mode(page))).toBe('playing');
}
/** Steps on until something is there, for at most so many seconds of the game. */
async function until(page: Page, what: Locator, seconds: number): Promise<number> {
  const from = await tick(page);
  while (!(await what.isVisible())) {
    const gone = ((await tick(page)) - from) / TICK_RATE;
    expect(gone, `${String(what)} after ${seconds} s`).toBeLessThan(seconds);
    await frames(page, 6);
  }
  return ((await tick(page)) - from) / TICK_RATE;
}

/** One finger of a thumb that can also lie still. */
class Finger {
  static down = new Map<number, { x: number; y: number }>();
  constructor(private cdp: CDPSession, private id: number) {}
  private send(type: 'touchStart' | 'touchMove' | 'touchEnd', points = Finger.down): Promise<unknown> {
    return this.cdp.send('Input.dispatchTouchEvent', { type, touchPoints: [...points].map(([id, at]) => ({ ...at, id })) });
  }
  async put(x: number, y: number): Promise<void> {
    const moved = Finger.down.has(this.id);
    Finger.down.set(this.id, { x, y });
    await this.send(moved ? 'touchMove' : 'touchStart');
  }
  async lift(): Promise<void> {
    const at = Finger.down.get(this.id);
    // Of several fingers the browser wants to hear of the one that goes.
    if (at && Finger.down.delete(this.id)) await this.send('touchEnd', Finger.down.size ? new Map([[this.id, at]]) : new Map());
  }
}
const middle = async (what: Locator) => {
  const b = (await what.boundingBox())!;
  return [b.x + b.width / 2, b.y + b.height / 2] as const;
};

test('somebody who knows nothing gets through the first steps by the prompts alone, with two thumbs on the glass, and is told little in the first two minutes', async ({ page }) => {
  await open(page);
  await goOnWith(page, newGame({ seed: 3, area: 'island' }).state);
  const cdp = await page.context().newCDPSession(page);
  const [left, right] = [new Finger(cdp, 1), new Finger(cdp, 2)];
  await page.evaluate(() => {
    window.__said = [];
    const last = new Map<Element, string>();
    const look = () => {
      for (const e of document.querySelectorAll('.prompt, .toast, .banner, .card')) {
        const text = e.checkVisibility() ? (e as HTMLElement).innerText.replace(/\s+/g, ' ').trim() : '';
        if (text && last.get(e) !== text) window.__said.push({ text, at: window.__game.sim.state.tick / 30 });
        // What was only hidden behind the bag is the same words.
        if (text) last.set(e, text);
      }
    };
    new MutationObserver(look).observe(document.querySelector('.hud')!, { subtree: true, childList: true, attributes: true, characterData: true });
    look();
  });
  await page.addScriptTag({ content: `window.__stepsTo = ${stepsTo.toString()}` });
  const seen: string[] = [];
  let done = 0;
  let stick = false;
  let holds = false;
  const zone = await middle(page.locator('.stick'));
  for (let i = 0; i < 1500 && !done; i++) {
    const now = await page.evaluate(() => {
      const g = window.__game;
      const { state } = g.sim;
      const p = document.querySelector<HTMLElement>('.prompt')!;
      const count = (item: string) => state.player.pack.reduce((n, s) => n + (s.item === item ? s.n : 0), 0);
      return { text: p.checkVisibility() ? p.textContent! : '', t: state.tick / 30, wood: count('wood'), stone: count('stone'), verb: document.querySelector<HTMLElement>('.btn.main')!.dataset.verb, points: document.querySelector<HTMLElement>('.hud')!.dataset.points, reads: document.querySelector('.toast:is(.once, .radio, .ear)') !== null, fire: state.structures.some((s) => s.kind === 'campfire' && s.done) };
    });
    expect(now.t, seen.join(' / ')).toBeLessThan(120);
    if (now.fire && !now.text) {
      done = now.t;
      break;
    }
    if (now.text && now.text !== seen.at(-1)) seen.push(now.text);
    const what = now.text ? intentOf(now.text, (item) => now[item]) : null;
    let go: { x: number; y: number } | null = null;
    let hold = false;
    if (what?.do === 'wander') go = { x: 0.8, y: -0.6 };
    if (what?.do === 'hold') hold = expect(now.points).toBe('action') === undefined;
    if (what?.do === 'fetch' || what?.do === 'back') {
      if (what.do === 'fetch' && what.take && now.verb === 'gather') hold = true;
      else {
        // Where that is on the glass, as an eye sees it.
        go = await page.evaluate((to) => {
          const g = window.__game;
          const d = (window as unknown as { __stepsTo: (sim: object, to: unknown) => { x: number; y: number } | null }).__stepsTo(g.sim, to);
          const at = d && (g.engine as unknown as { bearing(x: number, y: number): { right: number; up: number } }).bearing(g.sim.state.player.x + d.x, g.sim.state.player.y + d.y);
          return at && { x: at.right, y: -at.up };
        }, what.do === 'back' ? ('outline' as const) : what.kinds);
      }
    }
    // The thumbs do what they do until there is something else to do.
    if (go) {
      const d = Math.hypot(go.x, go.y) || 1;
      if (!stick) await left.put(...zone);
      stick = true;
      await left.put(zone[0] + (go.x / d) * 45, zone[1] + (go.y / d) * 45);
    } else if (stick) {
      await left.lift();
      stick = false;
    }
    if (hold !== holds) await (hold ? right.put(...(await middle(page.locator('.btn.main')))) : right.lift());
    holds = hold;
    if (what?.do === 'turn' || what?.do === 'mark') {
      expect(now.points).toBe(what.do === 'turn' ? 'rotate' : 'place');
      await right.put(...(await middle(page.locator(what.do === 'turn' ? '[data-b=rotate]' : '[data-b=place]'))));
      await frames(page, 2);
      await right.lift();
    }
    if (what?.do === 'bag') {
      expect(now.points).toBe('bag');
      await page.locator('[data-b=bag]').tap();
      await frames(page, 1);
      // In there the next button has a ring as well.
      const ring = (selector: string) => page.locator(`.menu ${selector}`).evaluate((e) => getComputedStyle(e).outlineStyle);
      if ((await page.locator(`[data-tab=${what.tab}]`).getAttribute('aria-pressed')) !== 'true') {
        expect(await ring(`[data-tab=${what.tab}]`)).toBe('solid');
        await page.locator(`[data-tab=${what.tab}]`).tap();
      }
      expect(await ring(what.then)).toBe('solid');
      await page.locator(what.then).tap();
      await frames(page, 1);
      if (what.tab === 'craft') await page.locator('[data-do=close]').tap();
    }
    await frames(page, 4);
    // Messages go by the clock on the wall. The game may not run ahead of it while a prompt makes room for one.
    if (now.reads) await page.waitForTimeout(130);
  }
  await left.lift();
  await right.lift();
  console.log(`done after ${done.toFixed(0)} s: ${seen.join(' / ')}`);
  expect(done).toBeGreaterThan(0);
  expect(await told(page)).toEqual(expect.arrayContaining(['move', 'gather', 'chop', 'turn', 'craft', 'fire'].map((s) => `step ${s}`)));
  // And on to the end of the second minute, standing at the fire.
  while ((await tick(page)) < 120 * TICK_RATE) await frames(page, 30);
  const said = (await page.evaluate(() => window.__said)).filter((s) => s.at < 120);
  const words = said.reduce((n, s) => n + wordsIn(s.text), 0);
  const asks: readonly string[] = Object.values(PROMPTS).map((p) => p.text);
  const own = said.filter((s) => asks.includes(s.text)).reduce((n, s) => n + wordsIn(s.text), 0);
  console.log(`${words} words in the first two minutes, ${own} of them in prompts: ${said.map((s) => `${s.at.toFixed(0)} ${s.text}`).join(' / ')}`);
  // The number in docs/DECISIONS.md. Whoever wants to say more has to think of what to leave out.
  expect(words).toBeLessThanOrEqual(130);
  await expect(card(page)).toHaveCount(0);
});

test('a prompt goes for good with one tap on its cross, and there is none for the next survivor, while a new game has them again', async ({ page }) => {
  await open(page);
  expect(await until(page, prompt(page), 5)).toBeGreaterThan(TEACHING.first - 0.5);
  await expect(prompt(page)).toHaveText('Drag the ring to walk');
  await expect(page.locator('.stick.hint')).toBeVisible();
  // Danger has the player to itself.
  await page.evaluate(() => {
    const { sim } = window.__game;
    const { player: p } = sim.state;
    sim.state.animals.push({ id: 900, kind: 'boar', area: p.area, x: p.x + 5, y: p.y, prevX: p.x + 5, prevY: p.y, facing: 0, vx: 0, vy: 0, hp: 60, mode: 'hunt', t: 0, until: 1e9, angry: 20 } as never);
    window.__frames(2);
  });
  await expect(prompt(page)).toBeHidden();
  await page.evaluate(() => (window.__game.sim.state.animals = []));
  await until(page, prompt(page), 6);
  // Whoever taps the words wants to do what they say.
  await page.touchscreen.tap(...(await middle(prompt(page).locator('span'))));
  await frames(page, 2);
  await expect(prompt(page)).toBeVisible();
  await prompt(page).getByRole('button', { name: 'Skip the first steps' }).tap();
  await frames(page, 2);
  await expect(prompt(page)).toBeHidden();
  await expect(page.locator('.toast')).toHaveText(SKIPPED);
  expect(await mode(page)).toBe('playing');
  await frames(page, 300);
  await expect(prompt(page)).toBeHidden();
  await again(page);
  await frames(page, 200);
  expect(await mode(page)).toBe('playing');
  await expect(prompt(page)).toBeHidden();

  await page.evaluate(() => (window.__game.restart(), window.__frames(2)));
  await until(page, prompt(page), 5);
  // Whoever comes after the first one has seen how it is done.
  await page.evaluate(() => {
    window.__game.sim.state.player.nth = 2;
    window.__frames(200);
  });
  await expect(prompt(page)).toBeHidden();
});

test('on the lowest phones a prompt makes room for a message, with its ring, and is there again when that has gone', async ({ page }) => {
  await page.setViewportSize({ width: 568, height: 260 });
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: NOTCH });
  await open(page);
  // With the quick button there.
  await page.evaluate(() => {
    const p = window.__game.sim.state.player;
    p.pack.push({ item: 'berries', n: 3 });
    Object.assign(p, { quick: 'berries', needs: { ...p.needs, hunger: 50 } });
  });
  await until(page, prompt(page), 5);
  const hud = page.locator('.hud');
  // One about a button on two lines, and then one on three.
  for (const [id, points] of [['gather', 'action'], ['find', '']] as const) {
    // The player stands still, so that the game itself does not ask for anything else meanwhile.
    await page.evaluate((id) => {
      const g = window.__game;
      g.steps.step = () => {};
      g.steps.prompt = id;
      window.__frames(2);
    }, id);
    await expect(prompt(page)).toBeVisible();
    await expect(hud).toHaveAttribute('data-points', points);
    await page.evaluate(() => (window.__game.hud.toast('The rain put out your torch. Stone club in hand', false, 1e6), window.__frames(2)));
    await expect(page.locator('.toast')).toHaveCount(1);
    await expect(prompt(page)).toBeHidden();
    await expect(hud).toHaveAttribute('data-points', '');
    await page.evaluate(() => document.querySelector('.toast')!.getAnimations()[0]!.finish());
    await expect(page.locator('.toast')).toHaveCount(0);
    await frames(page, 2);
    await expect(prompt(page)).toHaveText(PROMPTS[id].text);
    await expect(prompt(page)).toBeVisible();
    await expect(hud).toHaveAttribute('data-points', points);
  }
});

test('what is done before anybody has asked is never asked for, and a game that is older than this phone knows has no first steps', async ({ page }) => {
  await open(page);
  await page.evaluate(() => {
    const g = window.__game;
    // The arrow has been found.
    document.querySelector<HTMLElement>('[data-b=rotate]')!.click();
    window.__frames(1);
    g.sim.state.player.pack.push({ item: 'wood', n: 9 }, { item: 'stone', n: 9 });
  });
  expect(await told(page)).toEqual(expect.arrayContaining(['step turn']));
  const state = await page.evaluate(() => JSON.parse(JSON.stringify(window.__game.sim.state)) as GameState);
  // A copy of it on another phone.
  await page.evaluate(() => localStorage.removeItem('still-transmitting/told'));
  await goOnWith(page, { ...state, seed: state.seed + 1, tick: (TEACHING.fresh + 5) * TICK_RATE });
  await frames(page, 300);
  await expect(prompt(page)).toBeHidden();
});

/** An afternoon at home with nobody about. */
function afternoon(change: (sim: Sim) => void = () => {}): GameState {
  const sim = evening('watch', { from: 170 });
  Object.assign(sim.state, { visits: null, kept: [], animals: [], groups: {} });
  // On the fourth day the signal has long been explained.
  sim.state.story.heard = true;
  Object.assign(sim.state.player, { sinceHurt: 100, needs: { thirst: 90, warmth: 90, hunger: 90 } });
  change(sim);
  return cloneState(sim.state);
}

test('the first need that weakens stops the game for one card instead of a message, one tap goes on, and it does not come again', async ({ page }) => {
  await open(page);
  await goOnWith(page, afternoon((s) => (s.state.player.needs.thirst = 25.05)), TAKEN_DOWN);
  await until(page, card(page), 40);
  await expect(card(page)).toContainText(NEED_CARDS.thirst.title);
  await expect(card(page)).toContainText(NEED_CARDS.thirst.text);
  await expect(page.locator('.toast')).toHaveCount(0);
  // The world stands still behind it.
  const at = await tick(page);
  await frames(page, 30);
  expect(await tick(page)).toBe(at);
  expect(await told(page)).not.toContain('card need');
  // It is still there after a call and after the phone was turned, and has not been answered by that.
  for (const how of ['a call', 'the phone turned upright']) {
    await AWAY[how]![0](page);
    await frames(page, 2);
    await AWAY[how]![1](page);
    await frames(page, 2);
    await expect(card(page), how).toBeVisible();
  }
  await close(page);
  expect(await mode(page)).toBe('playing');
  await expect(card(page)).toHaveCount(0);
  expect(await told(page)).toContain('card need');
  // The next one is told in passing.
  await page.evaluate(() => {
    window.__game.sim.state.player.needs.hunger = 25.01;
    window.__frames(60);
  });
  await expect(page.locator('.toast')).toContainText(['Hungry: you tire sooner']);
  await read(page);
  await frames(page, (CARD_RULE.apart + 5) * 30);
  await expect(card(page)).toHaveCount(0);
});

test('of two needs that get low one after the other the first has its card and the second a message, each with its sound', async ({ page }) => {
  await open(page);
  await goOnWith(page, afternoon((s) => Object.assign(s.state.player.needs, { thirst: 25.05, hunger: 25.1 })));
  await page.evaluate(() => {
    const g = window.__game;
    window.__said = [];
    const note = (text: string) => window.__said.push({ text, at: g.sim.state.tick / 30 });
    const { toast } = g.hud;
    g.hud.toast = function (text, ...more) {
      note(text);
      toast.call(this, text, ...more);
    };
    const { play } = g.sound;
    g.sound.play = function (name, ...more) {
      if (name === 'warn') note(name);
      play.call(this, name, ...more);
    };
  });
  const said = () => page.evaluate(() => window.__said.map((s) => s.text));
  await frames(page, 2 * TICK_RATE);
  expect(await said()).toEqual(['Hungry: you tire sooner', 'warn']);
  // The card waits for the message, which goes by the clock on the wall.
  await expect(page.locator('.toast')).toHaveCount(0);
  await until(page, card(page), CARD_RULE.owed);
  await expect(card(page)).toContainText(NEED_CARDS.thirst.title);
  await close(page);
  await frames(page, 5 * 30);
  expect(await said()).toEqual(['Hungry: you tire sooner', 'warn', 'warn']);
});

/** A survey flag right beside the player. Unlike a need its card has all the time there is. */
const flagged = (sim: Sim): void => {
  const { player: p, tick } = sim.state;
  sim.state.traces = [{ kind: 'flag', area: p.area, x: p.x + 1, y: p.y, facing: 0, until: tick + 9000 }];
};

test('two cards that are due at once never come one right after the other', async ({ page }) => {
  await open(page);
  await goOnWith(page, afternoon((s) => (flagged(s), (s.state.player.needs.hunger = 20))));
  await until(page, card(page), 15);
  await expect(card(page)).toContainText(NEED_CARDS.hunger.title);
  await close(page);
  await frames(page, (CARD_RULE.apart - 1) * 30);
  await expect(card(page)).toHaveCount(0);
  await until(page, card(page), 10);
  await expect(card(page)).toContainText(CARDS.flag.title);
});

test('no card comes with something in hand to build, with a thumb on a button or under a message, but right after that', async ({ page }) => {
  await open(page);
  await goOnWith(page, afternoon(flagged));
  const cdp = await page.context().newCDPSession(page);
  const thumb = new Finger(cdp, 1);
  const outline = (there: boolean) => page.evaluate((there) => {
    const { placing, sim } = window.__game;
    if (there) placing.start(sim, 'wall');
    else placing.stop();
  }, there);
  // For twice as long as it takes otherwise. Each begins before the last one ends.
  const nothing = async (why: string, seconds: number) => {
    await frames(page, seconds * 2 * TICK_RATE);
    expect(await mode(page), why).toBe('playing');
    await expect(card(page), why).toHaveCount(0);
  };
  await outline(true);
  await nothing('an outline in hand', CARD_RULE.settled + CARD_RULE.hands);
  // This button does something only when the thumb goes up, so the game itself knows nothing of it until then.
  await thumb.put(...(await middle(page.locator('[data-b=rotate]'))));
  await frames(page, 1);
  await outline(false);
  await nothing('a thumb on a button', CARD_RULE.hands);
  // An ordinary one, which would go by the clock on the wall.
  await page.evaluate(() => (window.__game.hud.toast('It is raining'), document.querySelector('.toast')!.getAnimations()[0]!.pause()));
  await thumb.lift();
  await nothing('a message', CARD_RULE.hands);
  await page.evaluate(() => document.querySelector('.toast')!.remove());
  await until(page, card(page), 1);
  await expect(card(page)).toContainText(CARDS.flag.title);
});

test('a game that was closed on a card shows it again, and one that was read on a key or the back gesture is read', async ({ page }) => {
  await open(page);
  await goOnWith(page, afternoon((s) => (s.state.player.needs.hunger = 15)));
  await until(page, card(page), 15);
  await again(page);
  await until(page, card(page), 15);
  await expect(card(page)).toContainText(NEED_CARDS.hunger.title);
  await awake(page);
  await page.keyboard.press('Escape');
  await frames(page, 3);
  await expect(card(page)).toHaveCount(0);
  expect(await told(page)).toContain('card need');
});

test('neither a thumb that was down before a card nor the tap that closes it does anything in the game', async ({ page }) => {
  await open(page);
  await goOnWith(page, afternoon((s) => (s.state.player.needs.hunger = 15)));
  const cdp = await page.context().newCDPSession(page);
  const [left, right] = [new Finger(cdp, 1), new Finger(cdp, 2)];
  // Somebody who walks to and fro all the time gets it as well.
  const zone = await middle(page.locator('.stick'));
  await left.put(...zone);
  let side = 1;
  while (!(await card(page).isVisible())) {
    await left.put(zone[0] + 30 * (side = -side), zone[1]);
    await frames(page, 12);
  }
  // The large button is not there, and the tap on its place, which was on its way, closes nothing.
  await expect(page.locator('.btn.main')).toBeHidden();
  const place = await page.evaluate(() => {
    const r = document.querySelector('.btn.main')!.getBoundingClientRect();
    const o = document.querySelector('.card .go')!.getBoundingClientRect();
    return { at: [r.x + r.width / 2, r.y + r.height / 2] as [number, number], apart: Math.max(r.x - o.right, o.x - r.right, r.y - o.bottom, o.y - r.bottom) };
  });
  expect(place.apart).toBeGreaterThan(20);
  await right.put(...place.at);
  await right.lift();
  await frames(page, 2);
  await expect(card(page)).toBeVisible();
  await awake(page);
  await right.put(...(await middle(goOn(page))));
  await right.lift();
  await frames(page, 2);
  expect(await mode(page)).toBe('playing');
  const where = () => page.evaluate(() => { const { player: p } = window.__game.sim.state; return [p.x.toFixed(3), p.y.toFixed(3), p.act, p.dodge]; });
  // They were walking, and come to rest.
  await frames(page, 15);
  const stood = await where();
  await left.put(zone[0] + 40, zone[1] + 10);
  await frames(page, 20);
  expect(await where()).toEqual(stood);
  // Put down anew, it walks.
  await left.lift();
  await left.put(...zone);
  await left.put(zone[0] - 45, zone[1]);
  await frames(page, 20);
  expect(await where()).not.toEqual(stood);
  await left.lift();
});

test('the first clicks of the radio bring the card about them, once they have been heard, and no words beside it', async ({ page }) => {
  await open(page);
  await goOnWith(page, afternoon((s) => atStage(s, 'scout')), TAKEN_DOWN);
  await page.evaluate(() => {
    window.__said = [];
    const { toast } = window.__game.hud;
    window.__game.hud.toast = function (text, ...more) {
      window.__said.push({ text, at: 0 });
      toast.call(this, text, ...more);
    };
  });
  await until(page, card(page), 90);
  await expect(card(page)).toContainText(CARDS.scout.title);
  const radio: readonly string[] = Object.values(RADIO_SAID);
  expect((await page.evaluate(() => window.__said)).filter((s) => radio.includes(s.text))).toEqual([]);
  await close(page);
  // Then the rest of what there is to say about the radio, and none of what the card has said.
  await frames(page, (CARD_RULE.apart + 5) * TICK_RATE);
  await expect(card(page)).toHaveCount(0);
  // One more would come only now: after the minute between two, and not while a line of the radio is there or was a moment ago.
  await read(page);
  await frames(page, (LINES.apart + 5) * TICK_RATE);
  await expect(card(page)).toHaveCount(0);
  const said = (await page.evaluate(() => window.__said)).map((s) => s.text);
  for (const word of ['what', 'scout', 'quiet'] as const) expect(said).not.toContain(RADIO_SAID[word]);
});

test('that pieces come down again is said once at home, and tips that are turned off say nothing at all', async ({ page }) => {
  await open(page);
  const state = afternoon();
  await goOnWith(page, state);
  const line = page.locator('.toast.once', { hasText: TAKE_DOWN.text });
  await until(page, line, 20);
  expect(await told(page)).toContain('take down');

  await page.evaluate(() => {
    localStorage.removeItem('still-transmitting/told');
    window.__settings.set({ tips: false });
  });
  state.seed++;
  state.player.needs.thirst = 25.05;
  await goOnWith(page, state);
  // The need is told as it was before there were cards.
  await frames(page, 2 * TICK_RATE);
  expect(await page.evaluate(() => window.__game.sim.state.player.warned.thirst)).toBe(1);
  await read(page);
  await frames(page, 40 * 30);
  await expect(card(page)).toHaveCount(0);
  await expect(line).toHaveCount(0);
  expect((await told(page)).filter((s) => /^(card|step|take)/.test(s))).toEqual([]);
  // It counts at once, also for what is there now.
  await page.evaluate(() => (window.__settings.set({ tips: true }), window.__game.restart(), window.__frames(2)));
  await until(page, prompt(page), 5);
  await page.evaluate(() => (window.__settings.set({ tips: false }), window.__frames(2)));
  await expect(prompt(page)).toBeHidden();
});

for (const [name, say, look] of [
  ['It heard you', (page: Page) => page.evaluate((t) => window.__game.hud.heard(t), HEARD_YOU), '.toast.ear'],
  ['the first words of the radio', (page: Page) => page.evaluate((t) => window.__game.sayRadio(t), RADIO_SAID.what), '.toast.radio'],
  ['what is explained once', (page: Page) => page.evaluate((t) => window.__game.hud.toast(t, false, 5000), AFTER_SCENE), '.toast.once'],
] as const) {
  test(`${name} waits while the game stands still, whatever the reason, and is there afterwards`, async ({ page }) => {
    await open(page);
    await goOnWith(page, afternoon());
    const still: Record<string, [() => Promise<unknown>, () => Promise<unknown>]> = {
      'the pause page': [() => page.locator('[data-b=pause]').tap(), () => page.getByRole('button', { name: 'Resume' }).tap()],
      'the bag': [() => page.locator('[data-b=bag]').tap(), () => page.locator('[data-do=close]').tap()],
      'a call': [() => hide(page, true), async () => (await hide(page, false), await page.getByRole('button', { name: 'Resume' }).tap())],
      'the phone upright': [() => AWAY['the phone turned upright']![0](page), async () => (await AWAY['the phone turned upright']![1](page), await page.getByRole('button', { name: 'Resume' }).tap())],
      'a card': [() => page.evaluate(() => window.__game.explain('flag')), () => close(page)],
    };
    const words = page.locator(look);
    /** How far the message is, in ms of its own time. */
    const far = () => words.evaluate((e) => Number(e.getAnimations()[0]!.currentTime));
    for (const [why, [stop, on]] of Object.entries(still)) {
      await page.evaluate(() => document.querySelector('.toasts')!.replaceChildren());
      await say(page);
      await frames(page, 1);
      await stop();
      await frames(page, 1);
      expect(await mode(page), why).toBe('paused');
      const at = await far();
      // Longer than any of them is there in play.
      await page.waitForTimeout(why === 'the pause page' ? 5600 : 400);
      await expect(words, why).toHaveCount(1);
      expect(await far(), why).toBe(at);
      await expect(words, why).toBeHidden();
      await on();
      await frames(page, 2);
      expect(await mode(page), why).toBe('playing');
      await expect(words, why).toBeVisible();
      await expect.poll(far, why).toBeGreaterThan(at);
    }
  });
}

test.describe('with the scenes', () => {
  test.use({ storageState: stored(EASY) });

  test('the scene before the first raid is followed by what to do, and by no card', async ({ page }) => {
    await open(page);
    // Whoever opens the game anew has seen the scene of the beginning.
    const sim = untilThen(evening('raid', { value: 92, fires: 1, seed: 5 }), (s) => s.state.attention.raid !== null);
    Object.assign(sim.state, { visits: null, kept: [], animals: [], groups: {} });
    sim.state.player.sinceHurt = 100;
    await goOnWith(page, cloneState(sim.state));
    await page.evaluate(() => {
      for (let i = 0; i < 4000 && !window.__game.scenes.at; i++) window.__frames(1, 50);
      for (let i = 0; i < 4000 && window.__game.scenes.at; i++) window.__frames(1, 50);
    });
    expect(await page.evaluate(() => window.__game.raidScene.stands(window.__game.sim))).toBe('seen');
    await expect(page.locator('.toast.once')).toHaveText(AFTER_SCENE);
    await read(page);
    await frames(page, 15 * 30);
    await expect(card(page)).toHaveCount(0);
  });
});
