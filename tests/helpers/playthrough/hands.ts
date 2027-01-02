import { mkdirSync } from 'node:fs';
import { expect, type CDPSession, type Page, type TestInfo } from '@playwright/test';
import { build } from 'vite';
import type { EndId } from '../../../src/data/after.ts';
import type { ItemId } from '../../../src/data/items.ts';
import { TICK_RATE } from '../../../src/data/tuning.ts';
import type { PhoneSettings } from '../../../src/platform/settings.ts';
import type { Saved } from '../../../src/sim/save.ts';
import type { Point } from '../../../src/sim/path.ts';
import type { Command } from '../../../src/sim/types.ts';
import { ASLEEP, type PageName } from '../../../src/ui/pages.ts';
import { countGl, holdFrames, type TestWindow } from '../page.ts';
import type { Agent, Ask, Button, Fingers, Line, Look } from './agent.ts';
import type { Wish } from './person.ts';

/**
 * Two thumbs that play the game in the browser. What they do is decided in the page (`agent.ts`), and comes back here as real touches of several fingers on the stick, on the buttons and on the
 * pages, so that the page itself has to make the input out of them. Nothing here or there calls the game, sends it a command or writes to its state.
 *
 * What is not as on a phone: the test decides when a frame comes (`holdFrames`), one for each tick, and drawing is left out but for the pictures (`countGl`). So hours of play fit into minutes, on any
 * machine, and the game does not wait while a thumb moves. Pages that do nothing for a moment after they have come up are waited for in real time.
 */

declare const window: Window & Omit<TestWindow, '__game'> & {
  __game: TestWindow['__game'] & { pages: { name: PageName | '' } };
  __agent: Agent;
  __begin(who: object): void;
  __at(selector: string): Point;
  __stickAt(): Point;
  __settings: PhoneSettings;
};

export interface Player {
  seed: number;
  end?: EndId;
  /** Stays up at night. */
  awake?: boolean;
  /** Where they live, for somebody who goes on with a game. */
  camp?: Point | null;
  /** Somebody who has never seen the island. */
  fresh?: boolean;
}

/** Phones for the pictures. The first is the one that is played on. */
export const PHONES = [{ width: 915, height: 412 }, { width: 740, height: 360 }, { width: 568, height: 260 }] as const;
/** Pictures are only taken if somebody wants to look at them: a frame that is drawn takes seconds on a slow machine. */
const PICTURES = process.env.PICTURES;

let script: Promise<string> | null = null;
/** `agent.ts` with all that it imports, as one script. */
const agent = () =>
  (script ??= build({
    configFile: false, logLevel: 'warn',
    define: { __PREVIEW__: 'true' },
    build: { write: false, minify: false, target: 'es2022', rolldownOptions: { input: 'tests/helpers/playthrough/agent.ts', output: { format: 'iife' } } },
  }).then((out) => ('output' in out ? out : (out as { output: { code: string }[] }[])[0]!).output[0]!.code as string));

/** What the game has written on a phone. */
export interface Phone {
  saved: Saved;
  more: Record<string, string>;
}

/** So often in a row something is made, dropped or taken in hand in the bag and nothing is different afterwards, before somebody gives up. */
const IN_VAIN = 10;

/** What stops the hands and is left to the test. */
type Stop = { pages?: readonly PageName[]; scenes?: boolean };

export class Hands {
  private fingers: Fingers = { stick: null, action: false };
  /** Where each finger is on the glass. */
  private down = new Map<'stick' | 'action', Point>();
  private home: Point = { x: 0, y: 0 };
  private touched = false;
  /** The thumbs have not been anywhere since the last look at where the buttons are. */
  private places = new Map<Button, Point>();
  /** Every page and scene that came up by itself, in this order. */
  readonly opened: string[] = [];
  /** How often each thing was touched. */
  readonly count = { stick: 0, buttons: 0, taps: 0 };
  private until = 0;
  /** Times in a row that the bag did not open. */
  private misses = 0;
  /** Times in a row that nothing came of the bag. */
  private vain = 0;

  private constructor(readonly page: Page, private cdp: CDPSession, private info: TestInfo) {}

  /** Opens the game as somebody finds it who has never played, or with this game on the phone. `seed` decides what the island is like in a new one. */
  static async open(page: Page, info: TestInfo, { seed = 1, saved = null as Saved | null, more = {} as Record<string, string> } = {}): Promise<Hands> {
    await countGl(page, false);
    await holdFrames(page);
    await page.addInitScript(([seed, saved, more]) => {
      // The first number that the game asks for is the seed of a new one. All others are as they come.
      const real = crypto.getRandomValues.bind(crypto);
      let first = true;
      crypto.getRandomValues = ((into: Uint32Array<ArrayBuffer>) => {
        real(into);
        if (first && into instanceof Uint32Array) into[0] = seed as number;
        first = false;
        return into;
      }) as typeof crypto.getRandomValues;
      Element.prototype.requestFullscreen = () => Promise.resolve();
      // Only the first time: after that the phone has what the game has written.
      if (localStorage.getItem('chapter')) return;
      localStorage.setItem('chapter', 'begun');
      for (const [k, v] of Object.entries(more as Record<string, string>)) localStorage.setItem(k, v);
      if (!saved) return;
      const { text, ...head } = saved as Saved;
      localStorage.setItem('still-transmitting/save/0', `${JSON.stringify(head)}\n${text}`);
      localStorage.setItem('still-transmitting/open', '1');
    }, [seed, saved, more] as const);
    await page.addInitScript({ content: await agent() });
    await page.goto('/');
    return new Hands(page, await page.context().newCDPSession(page), info);
  }

  /* Fingers */

  private send(type: 'touchStart' | 'touchMove' | 'touchEnd', points: readonly (readonly [string, Point])[]): Promise<unknown> {
    const ids: Record<string, number> = { stick: 1, action: 2, tap: 3 };
    return this.cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points.map(([name, at]) => ({ x: at.x, y: at.y, id: ids[name]! })) });
  }

  private async lift(name: 'stick' | 'action'): Promise<void> {
    const at = this.down.get(name);
    if (!at) return;
    this.down.delete(name);
    // Of several fingers the browser wants to hear of the one that goes.
    await this.send('touchEnd', this.down.size ? [[name, at]] : []);
  }

  /** Both thumbs off the glass. */
  async rest(): Promise<void> {
    await this.lift('action');
    await this.lift('stick');
    this.fingers = { stick: null, action: false };
  }

  private async tapAt(at: Point): Promise<void> {
    this.count.taps++;
    // Without waiting in between. A busy machine may take half a second to answer, and a thumb that lies on "make" for so long makes another one.
    await Promise.all([this.send('touchStart', [...this.down, ['tap', at]]), this.send('touchEnd', this.down.size ? [['tap', at]] : [])]);
  }

  private async at(button: Button): Promise<Point> {
    let at = this.places.get(button);
    if (!at) {
      at = await this.page.evaluate((b) => window.__at(`[data-b="${b}"]`), button);
      // They come and go with the outline, but they do not move.
      this.places.set(button, at);
    }
    return at;
  }

  private async thumbs({ fingers, taps }: Extract<Ask, { kind: 'thumbs' }>): Promise<void> {
    const { stick, action } = fingers;
    if (!stick) await this.lift('stick');
    else {
      this.count.stick++;
      if (!this.down.has('stick')) {
        this.home = await this.page.evaluate(() => window.__stickAt());
        this.down.set('stick', this.home);
        await this.send('touchStart', [...this.down]);
      }
      this.down.set('stick', { x: this.home.x + stick.x, y: this.home.y + stick.y });
      await this.send('touchMove', [...this.down]);
    }
    if (!action) await this.lift('action');
    else if (!this.down.has('action')) {
      this.count.buttons++;
      this.down.set('action', await this.at('action'));
      await this.send('touchStart', [...this.down]);
    }
    for (const b of taps) await this.tapAt(await this.at(b));
    this.fingers = fingers;
  }

  /** Taps the middle of something on a page. Throws if it cannot be seen there or something lies over it. In a list the finger pushes it into view first. */
  async tap(selector: string): Promise<void> {
    for (let i = 0; ; i++) {
      const found = await this.page.evaluate((s) => {
        try {
          return { at: window.__at(s) };
        } catch (e) {
          const el = [...document.querySelectorAll<HTMLElement>(s)].find((o) => o.getClientRects().length);
          const box = el?.closest('.scroll')?.getBoundingClientRect();
          if (!el || !box) return { why: String(e) };
          const r = el.getBoundingClientRect();
          return { why: String(e), push: { x: box.left + box.width / 2, y: box.top + box.height / 2, by: Math.max(-box.height * 0.4, Math.min(box.height * 0.4, box.top + box.height / 2 - (r.top + r.height / 2))) } };
        }
      }, selector);
      if (found.at) return this.tapAt(found.at);
      if (!found.push || i > 12) throw new Error(found.why);
      await this.push(selector, found.push, found.push.by);
    }
  }

  /** Pushes a list and waits until it stands still. While it glides, whatever was seen under the finger is the row beside it a moment later. */
  private async push(selector: string, from: Point, by: number): Promise<void> {
    await this.send('touchStart', [['tap', from]]);
    for (let i = 1; i <= 5; i++) await this.send('touchMove', [['tap', { x: from.x, y: from.y + (by * i) / 5 }]]);
    // The finger rests before it goes, so that the list is not thrown.
    await this.page.waitForTimeout(120);
    await this.send('touchEnd', []);
    const y = () => this.page.evaluate((s) => [...document.querySelectorAll<HTMLElement>(s)].find((o) => o.getClientRects().length)?.getBoundingClientRect().top ?? 0, selector);
    for (let last = NaN, still = 0; still < 4; ) {
      await this.page.waitForTimeout(40);
      const now = await y();
      still = now === last ? still + 1 : 0;
      last = now;
    }
  }

  /* The game */

  /** Lets the page show so many frames without anybody thinking. */
  frames(n: number, ms = 1000 / TICK_RATE): Promise<void> {
    return this.page.evaluate(([n, ms]) => window.__frames(n!, ms), [n, ms]);
  }

  /** The one who plays sits down. From now on `play` can be used. Has to be done again after the page was opened anew. */
  async sit(who: Player): Promise<void> {
    await this.page.evaluate((who) => window.__begin(who), who);
    this.places.clear();
  }

  wish(to: Wish): Promise<void> {
    return this.page.evaluate((to) => void (window.__agent.wish = to), to);
  }

  /** Whether they stay up at night. */
  awakeAtNight(on: boolean): Promise<void> {
    return this.page.evaluate((on) => void (window.__agent.person.awake = on), on);
  }

  see<T, A>(what: (look: Look, more: A) => T, more?: A): Promise<T> {
    return this.page.evaluate(([f, more]) => (0, eval)(`(${f as string})`)(window.__agent.look(), more), [what.toString(), more] as const) as Promise<T>;
  }

  /** Where the one who plays lives. */
  camp(): Promise<Point | null> {
    return this.page.evaluate(() => window.__agent.person.bot.mind.camp);
  }

  diary(): Promise<Line[]> {
    return this.see(({ diary }) => diary);
  }

  opens(): Promise<{ mode: string; page: PageName | '' }> {
    return this.page.evaluate(() => ({ mode: window.__game.mode, page: window.__game.pages.name }));
  }

  /**
   * Plays on until that is so. Pages that come up by themselves are read and left by their button, unless the test wants to have them (`stop`): then their name is given back.
   * Fails if it does not come to pass within so many seconds of the game.
   */
  async play(what: string, until: (look: Look) => boolean, seconds: number, { pages = [], scenes = false }: Stop = {}): Promise<string> {
    const name = `until ${++this.until}`;
    await this.page.evaluate(([name, f]) => void (window.__agent.until[name!] = (0, eval)(`(${f})`)), [name, until.toString()]);
    const tick = () => this.page.evaluate(() => window.__game.sim.state.tick);
    const from = await tick();
    let left = seconds * TICK_RATE;
    while (left > 0) {
      const { ask, ticks } = await this.page.evaluate(([fingers, name, touched, ticks]) => {
        const before = window.__game.sim.state.tick;
        const ask = window.__agent.run(fingers, { ticks, until: name, touched });
        // A night that is slept through does not count.
        return { ask, ticks: Math.min(window.__game.sim.state.tick - before, 2 * ticks) };
      }, [this.fingers, name, this.touched, Math.min(600, left)] as const);
      left -= ticks;
      this.touched = false;
      if (ask.kind === 'done') return 'done';
      if (ask.kind === 'thumbs') {
        await this.thumbs(ask);
        this.touched = true;
      } else if (ask.kind === 'command' || ask.kind === 'inside') {
        await this.rest();
        await (ask.kind === 'command' ? this.command(ask.command) : this.inside(ask.command, ask.item));
      } else if (ask.kind === 'page' || ask.kind === 'scene') {
        await this.rest();
        const what = ask.kind === 'page' ? ask.name : `scene ${ask.scene}`;
        this.opened.push(what);
        if (ask.kind === 'page' ? pages.includes(ask.name as PageName) : scenes) return what;
        await (ask.kind === 'page' ? this.leave(ask.name as PageName) : this.watch());
      }
    }
    const now = await this.see(({ day, time, sim, diary }) => {
      const { player: p, area } = { player: sim.state.player, area: sim.area.id };
      const { layer, why } = window.__agent.person.doing;
      return `day ${day}, ${time.toFixed(0)} s, ${area} at ${p.x.toFixed(1)}, ${p.y.toFixed(1)}, hp ${p.hp.toFixed(0)}, ${layer}: ${why}; last: ${diary.slice(-12).map((l) => l.type).join(', ')}`;
    });
    throw new Error(`Not in ${seconds} s of the game, from tick ${from}: ${what}. Now ${now}`);
  }

  /** Does with the bag what the bot would do by a command. */
  private async command(c: Command): Promise<void> {
    await this.tap('[data-b="bag"]');
    // Not while an outline has only just gone. Then the player tries again, and so does the bot.
    if ((await this.opens()).page !== 'bag') {
      if (++this.misses > 40) throw new Error('The bag does not open');
      this.touched = true;
      return;
    }
    this.misses = 0;
    const tab = c.type === 'craft' ? 'craft' : c.type === 'place' ? 'build' : 'bag';
    await this.tap(`[data-tab="${tab}"]`);
    const before = await this.has();
    if (c.type === 'craft') {
      await this.tap(`[data-recipe="${c.recipe}"]`);
      await this.tap('[data-do="make"]');
    } else if (c.type === 'place') return this.tap(`[data-plan="${c.kind}"]`);
    else if (c.type === 'use' || c.type === 'equip' || c.type === 'drop') {
      await this.tap(`.menu [data-tile][data-item="${c.item!}"]`);
      await this.tap(`[data-do="${c.type}"]`);
      if (c.type === 'use') return;
    } else throw new Error(`Nobody has said how "${c.type}" is done by touch`);
    // The clock hardly moves meanwhile, so somebody whose taps come to nothing would go on until the test runs out of time.
    this.vain = (await this.has()) === before ? this.vain + 1 : 0;
    if (this.vain >= IN_VAIN) throw new Error(`${IN_VAIN} times in the bag, and nothing comes of it: ${JSON.stringify(c)}`);
    await this.tap('[data-do="close"]');
  }

  /** What they carry, what is in their hand and what hangs on their racks. */
  private has(): Promise<string> {
    return this.page.evaluate(() => {
      const { player: p, structures } = window.__game.sim.state;
      return JSON.stringify([p.pack, p.weapon, structures.map((s) => s.hung)]);
    });
  }

  /** At a box or a fire, whose page has just come up under the thumb. */
  private async inside(c: Command, item: ItemId | null): Promise<void> {
    await this.awake();
    if (c.type === 'feed') await this.tap('[data-do="feed"]');
    else await this.tap(`[data-side="${c.type === 'stash' ? 'bag' : 'box'}"] [data-tile][data-item="${item!}"]`);
    await this.tap('[data-do="close"]');
  }

  /** A page does nothing for a moment after it has been drawn. */
  async awake(): Promise<void> {
    await this.rest();
    await this.frames(1);
    await this.page.waitForTimeout(ASLEEP + 50);
  }

  /** The button that leads on from a page, and once more if it had just come up. */
  async leave(name: PageName, act?: string): Promise<void> {
    const on: Partial<Record<PageName, string>> = {
      card: 'on', woke: 'up', captured: 'up', clue: 'back', journal: 'up', credits: 'on', after: 'back', defeat: 'next', pause: 'resume', title: 'play', choice: 'not', surely: 'not',
    };
    for (let i = 0; ; i++) {
      const now = await this.opens();
      if (now.page !== name) return;
      if (i > 8) throw new Error(`The page "${name}" does not go away`);
      await this.awake();
      if (name === 'bag' || name === 'box') await this.tap('[data-do="close"]');
      // Somebody talks for some pages.
      else if (name === 'talk') await this.tap((await this.page.locator('.talk [data-act="on"]').count()) ? '.talk [data-act="on"]' : '.talk [data-act="leave"]');
      else if (name === 'station' && !act) await this.answer();
      else if (act || on[name]) await this.tap(`[data-act="${act ?? on[name]!}"]`);
      else throw new Error(`Nobody has said how to leave the page "${name}"`);
      // What was tapped may wait until the world is ready.
      await this.frames(1);
    }
  }

  /** One page further at a screen or at the safe: reads on, takes what is in there, turns the dials if they have counted, and goes away otherwise. */
  private async answer(): Promise<void> {
    for (const act of ['on', 'take']) {
      const button = `.station [data-act="${act}"]`;
      if (await this.page.locator(button).count()) return this.tap(button);
    }
    const count = (await this.page.locator('.station.count').count()) ? await this.page.evaluate(() => window.__agent.counted()) : null;
    if (!count) return this.tap('.station [data-act="back"]');
    for (const [i, n] of count.entries()) {
      const shows = () => this.page.evaluate((i) => Number(document.querySelectorAll('.dial output')[i]!.textContent), i);
      for (let now = await shows(); now !== n; now = await shows()) await this.tap(`.dial [data-room="${i}"][data-turn="${n > now ? 1 : -1}"]`);
    }
    await this.tap('.station [data-act="report"]');
  }

  /** To the end of a scene, or by its button once it has gone on for so long. */
  async watch(seconds = Infinity): Promise<number> {
    // A thumb that stays on the stick meanwhile would have to be put down anew after it.
    await this.rest();
    let t = 0;
    while ((await this.opens()).mode === 'scene') {
      if (t > 240) throw new Error('The scene does not end');
      if (t >= seconds) {
        await this.tap('.scene [data-act="skip"]');
        await this.frames(1);
        continue;
      }
      // Not one frame more than the scene has, or play would begin a little later in one run than in the next.
      await this.page.evaluate(() => {
        for (let i = 0; i < 10 && window.__game.mode === 'scene'; i++) window.__frames(1, 100);
      });
      t += 1;
    }
    return t;
  }

  /** All that the game has written on this phone, for `open` on another one: the newest save, and the rest as it is. */
  async phone(): Promise<Phone> {
    return this.page.evaluate(async () => {
      const db = await new Promise<IDBDatabase>((done, fail) => {
        const r = indexedDB.open('still-transmitting');
        r.onsuccess = () => done(r.result);
        r.onerror = () => fail(r.error);
      });
      const all = await new Promise<Saved[]>((done, fail) => {
        const r = db.transaction('saves').objectStore('saves').getAll() as IDBRequest<Saved[]>;
        r.onsuccess = () => done(r.result);
        r.onerror = () => fail(r.error);
      });
      db.close();
      const more: Record<string, string> = {};
      for (const [k, v] of Object.entries(localStorage) as [string, string][]) {
        if (!k.startsWith('still-transmitting/save/')) more[k] = v;
        else all.push({ ...(JSON.parse(v.slice(0, v.indexOf('\n'))) as Omit<Saved, 'text'>), text: v.slice(v.indexOf('\n') + 1) });
      }
      delete more.chapter;
      return { saved: all.sort((a, b) => b.n - a.n)[0]!, more };
    });
  }

  /**
   * Takes what is on the screen now on phones of all sizes, right- and left-handed, if `PICTURES` says where to. For that the picture is drawn, and nothing else happens.
   */
  async picture(name: string, { lefty = true } = {}): Promise<void> {
    if (!PICTURES) return;
    await this.rest();
    mkdirSync(PICTURES, { recursive: true });
    const was = await this.page.evaluate(() => window.__settings.now.left);
    for (const [i, size] of PHONES.entries()) {
      await this.page.setViewportSize(size);
      for (const left of i === 0 || lefty ? [false, true] : [false]) {
        // All sizes with the right hand, and the smallest also with the left.
        if (left && i !== 2) continue;
        await this.page.evaluate((left) => {
          window.__settings.set({ left });
          window.__gl.skip = false;
          window.__frames(2, 0);
          window.__gl.skip = true;
        }, left);
        await this.page.screenshot({ path: `${PICTURES}/${name}-${size.width}${left ? '-left' : ''}.png` });
      }
    }
    await this.page.setViewportSize(PHONES[0]);
    await this.page.evaluate((left) => (window.__settings.set({ left }), window.__frames(1, 0)), was);
    this.places.clear();
  }

  /** What was done, for the log, and that the page has understood it. */
  async report(): Promise<void> {
    const { wrong, all, such } = await this.page.evaluate(() => window.__agent.heard);
    console.log(`${this.info.title}: ${all} ticks, ${this.count.stick} times the stick, ${this.count.buttons} the large button, ${this.count.taps} taps, ${wrong} ticks in which the game did not get what the thumbs did. Pages: ${this.opened.join(', ')}`);
    if (wrong) console.log(such.join('\n'));
    expect(wrong / Math.max(1, all), 'part of the ticks in which the game did not get what the thumbs did').toBeLessThan(0.02);
  }
}
