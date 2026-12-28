import { expect as strict, test, type Page } from '@playwright/test';
import type { Scape } from '../../src/audio/scape.ts';
import { loudness, type PlayOptions, type Volumes } from '../../src/audio/mixer.ts';
import type { Stage } from '../../src/data/attention.ts';
import { STAGE_SOUNDS } from '../../src/data/music.ts';
import { BUSES, VOLUME, type Bus } from '../../src/data/sounds.ts';
import { OLDER } from '../../src/ui/pages.ts';
import { countGl, holdFrames, type TestWindow } from '../helpers/page.ts';

/** Sound in the running game: when there is any, from which side, how loud the player wants it, and what is seen instead. How it sounds is in listen.spec.ts. */

interface Inner {
  scape: Scape;
  volumes: Volumes;
  playAt(name: string, x: number, y: number): void;
  onTrouble(t: string): void;
  onNewVersion(): void;
  openPause(note: string, day: string): void;
  saves: { trouble: string | null };
  sound: { log: string[]; ctx: AudioContext | null; play(name: string, o?: PlayOptions): void; mixer: { counts: { effects: number; music: number; beds: number }; bus: Record<Bus, GainNode> } | null };
}
declare const window: Window & typeof globalThis & TestWindow & { __begun: number; __made: number; __hidden: boolean; __game: Inner };

const expect = strict.configure({ timeout: 20_000 });
test.describe.configure({ timeout: 180_000 });

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const frames = (page: Page, n: number, ms = 33) => page.evaluate(([n, ms]) => window.__frames(n, ms), [n, ms] as const);
const audio = (page: Page) => page.evaluate(() => window.__game.sound.ctx?.state ?? null);
const begun = (page: Page) => page.evaluate(() => window.__begun);

/** Opens the game without drawing, and counts what the browser is asked to play. */
async function open(page: Page): Promise<string[]> {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await countGl(page, false);
  await holdFrames(page);
  await page.addInitScript(() => {
    window.__begun = window.__made = 0;
    // The browser under test cannot resize a page that is in full screen.
    Element.prototype.requestFullscreen = () => Promise.reject(new TypeError('no'));
    const { start } = AudioBufferSourceNode.prototype;
    AudioBufferSourceNode.prototype.start = function (...a: [number?, number?, number?]) {
      // What is made ahead of time is no sound yet.
      if (this.context instanceof AudioContext) window.__begun++;
      return start.apply(this, a);
    };
    const own = window.AudioContext;
    window.AudioContext = class extends own {
      constructor(o?: AudioContextOptions) {
        super(o);
        window.__made++;
      }
    };
  });
  await page.goto('/');
  return errors;
}
async function hide(page: Page, hidden: boolean): Promise<void> {
  await page.evaluate((hidden) => {
    window.__hidden = hidden;
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => window.__hidden });
    document.dispatchEvent(new Event('visibilitychange'));
  }, hidden);
}

test('there is no sound before a tap, none while nobody looks, and nothing that was missed comes later', async ({ page }) => {
  const errors = await open(page);
  await frames(page, 30);
  expect(await page.evaluate(() => window.__made)).toBe(0);
  await button(page, 'Play').tap();
  await expect.poll(() => audio(page)).toBe('running');
  expect(await page.evaluate(() => window.__made)).toBe(1);
  // The sounds are made while the game already runs.
  await frames(page, 5);
  await page.evaluate(() => window.__game.sound.play('chop'));
  await expect.poll(() => begun(page)).toBeGreaterThan(0);

  await hide(page, true);
  await expect.poll(() => audio(page)).toBe('suspended');
  const before = await begun(page);
  await page.evaluate(() => {
    for (let i = 0; i < 40; i++) window.__game.sound.play('hit');
  });
  await frames(page, 30);
  await hide(page, false);
  await frames(page, 5);
  expect(await begun(page)).toBe(before);
  await button(page, 'Resume').tap();
  await expect.poll(() => audio(page)).toBe('running');
  const now = await page.evaluate(() => {
    const at = window.__begun;
    window.__frames(2);
    return window.__begun - at;
  });
  // At most what begins now: the music and the surroundings.
  expect(now).toBeLessThan(8);
  expect(errors).toEqual([]);
});

test('any touch brings back the sound that the phone has taken away in play, in the bag and beside the volumes', async ({ page }) => {
  await open(page);
  await button(page, 'Play').tap();
  await expect.poll(() => audio(page)).toBe('running');
  /** As with a call: it stops, asking for it is refused, and when the call is over nobody says so. */
  const call = async () => {
    await page.evaluate(async () => {
      const ctx = window.__game.sound.ctx!;
      ctx.resume = () => Promise.reject(new DOMException('a call', 'InvalidStateError'));
      await ctx.suspend();
      // The browser reports the change by itself, and the game has tried by then.
      await new Promise((done) => setTimeout(done, 50));
      delete (ctx as Partial<AudioContext>).resume;
    });
    await frames(page, 30);
    expect(await audio(page)).toBe('suspended');
  };
  /** Not on any button. */
  const touch = () => page.touchscreen.tap(400, 6);
  await call();
  await touch();
  await expect.poll(() => audio(page)).toBe('running');

  await page.evaluate(() => (window.__game as unknown as { openBag(): void }).openBag());
  await call();
  await touch();
  await expect.poll(() => audio(page)).toBe('running');

  await page.evaluate(() => (window.__game.resume(), window.__game.pause()));
  await call();
  // The pause page is silent anyway.
  await touch();
  await frames(page, 5);
  expect(await audio(page)).toBe('suspended');
  await button(page, 'Sound').tap();
  await expect.poll(() => audio(page)).toBe('running');
  await call();
  await touch();
  await expect.poll(() => audio(page)).toBe('running');
});

test('after some noise all voices are gone again', async ({ page }) => {
  await open(page);
  await button(page, 'Play').tap();
  await expect.poll(() => audio(page)).toBe('running');
  await page.evaluate(() => {
    for (let i = 0; i < 60; i++) window.__game.sound.play((['hit', 'step', 'windup', 'tread', 'crack', 'chop'] as const)[i % 6]!, { gain: 0.5 });
  });
  const most = await page.evaluate(() => window.__game.sound.mixer!.counts.effects);
  expect(most).toBeGreaterThan(4);
  expect(most).toBeLessThanOrEqual(14);
  await expect.poll(() => page.evaluate(() => window.__game.sound.mixer!.counts.effects)).toBe(0);
});

test('what is on the left of the picture is heard on the left, whichever way the camera looks', async ({ page }) => {
  await open(page);
  await button(page, 'Play').tap();
  const heard = await page.evaluate(async () => {
    const g = window.__game;
    const { sound, engine, sim } = g;
    const pans: number[] = [];
    sound.play = (_n, o) => void pans.push(o?.pan ?? 0);
    const camera = (engine as unknown as { camera: { updateMatrixWorld(): void } }).camera;
    const out: { screen: number; pan: number; gain?: number }[] = [];
    for (let turn = 0; turn < 4; turn++) {
      (engine as unknown as { swing: { jump(q: number): void } }).swing.jump(turn);
      window.__frames(2);
      const p = sim.state.player;
      for (const [dx, dy] of [[5, 0], [0, 5], [-5, 0], [0, -5]] as const) {
        // Where the picture itself shows that place, by the camera's own matrices.
        const { Vector3 } = { Vector3: engine.renderer.constructor && (camera as unknown as { position: { constructor: new (x: number, y: number, z: number) => { project(c: object): { x: number } } } }).position.constructor };
        camera.updateMatrixWorld();
        const [a, b] = [new Vector3(p.x + dx, 0, p.y + dy).project(camera).x, new Vector3(p.x, 0, p.y).project(camera).x];
        pans.length = 0;
        g.playAt('thud', p.x + dx, p.y + dy);
        out.push({ screen: a - b, pan: pans.at(-1)! });
      }
    }
    return out;
  });
  expect(heard).toHaveLength(16);
  for (const { screen, pan } of heard) {
    expect(Math.abs(screen)).toBeGreaterThan(0.05);
    expect(Math.abs(pan)).toBeGreaterThan(0.3);
    expect(Math.sign(pan)).toBe(Math.sign(screen));
  }
});

test('the volumes are set with a thumb, heard at once, and kept on this phone', async ({ page }) => {
  await open(page);
  await button(page, 'Play').tap();
  await expect.poll(() => audio(page)).toBe('running');
  const now = () => page.evaluate(() => ({ ...window.__game.volumes }));
  const plays = async () => page.evaluate(() => window.__game.sound.log.filter((n) => n === 'pickup').length);
  expect(await now()).toEqual(VOLUME.first);
  await page.evaluate(() => window.__game.pause());
  await button(page, 'Sound').tap();
  const slider = (name: string) => page.getByRole('slider', { name, exact: true });
  await expect(slider('Effects')).toHaveAttribute('aria-valuenow', `${VOLUME.first.effects}`);
  /** All three where the sound itself passes, so this also says that the other two are left alone. */
  const passes = async (v: Partial<Volumes>) => {
    const want = { ...VOLUME.first, ...v };
    await expect.poll(async () => {
      const got = await page.evaluate(() => {
        const { bus } = window.__game.sound.mixer!;
        return { effects: bus.effects.gain.value, music: bus.music.gain.value, ambience: bus.ambience.gain.value };
      });
      return BUSES.filter((b) => Math.abs(got[b] - loudness(want[b])) > 0.005);
    }, JSON.stringify(want)).toEqual([]);
  };
  await passes({});

  const heard = await plays();
  await button(page, 'Effects louder').tap();
  expect((await now()).effects).toBe(VOLUME.first.effects + 1);
  expect(await plays()).toBe(heard + 1);
  await passes({ effects: VOLUME.first.effects + 1 });
  // It stops at the ends.
  for (let i = 0; i < 12; i++) await button(page, 'Music quieter').tap();
  await expect(slider('Music')).toHaveAttribute('aria-valuetext', 'off');
  await passes({ effects: VOLUME.first.effects + 1, music: 0 });
  // A finger pulls along the bar, also past its ends.
  const box = (await slider('Ambience').boundingBox())!;
  const y = box.y + box.height / 2;
  await page.mouse.move(box.x + box.width * 0.45, y);
  await page.mouse.down();
  expect((await now()).ambience).toBe(5);
  await page.mouse.move(box.x + box.width * 0.25, y + 30);
  expect((await now()).ambience).toBe(3);
  await passes({ effects: VOLUME.first.effects + 1, music: 0, ambience: 3 });
  await page.mouse.move(box.x + box.width + 60, y);
  expect((await now()).ambience).toBe(10);
  await page.mouse.up();
  await page.mouse.move(box.x + 5, y);
  const set = { effects: VOLUME.first.effects + 1, music: 0, ambience: 10 };
  expect(await now()).toEqual(set);
  await passes(set);
  await button(page, 'Back').tap();
  await expect(page.getByRole('heading', { name: 'Paused' })).toBeVisible();

  // The phone's own way back leads to the pause page as well, not out of it.
  await button(page, 'Sound').tap();
  await expect(slider('Effects')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('heading', { name: 'Paused' })).toBeVisible();

  await page.reload();
  expect(await now()).toEqual(set);
  await button(page, 'Continue').tap();
  await expect.poll(() => audio(page)).toBe('running');
  await passes(set);
  // They are not in the save, and a new game leaves them alone.
  expect(await page.evaluate(() => JSON.stringify(window.__game.sim.state).includes('ambience'))).toBe(false);
});

test('without any sound the game goes on, with a mark for what cannot be seen and a trace for each stage', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('still-transmitting/volumes', '{"effects":0,"music":0,"ambience":0}'));
  const errors = await open(page);
  await button(page, 'Play').tap();
  await expect(page.getByRole('meter', { name: 'Health' })).toBeVisible();
  const stages: Record<Stage, string | null> = { watch: null, scout: null, probe: null, raid: null };
  for (const stage of Object.keys(stages) as Stage[]) {
    stages[stage] = await page.evaluate((stage) => {
      const g = window.__game;
      g.sim.state.attention.stage = stage;
      document.querySelector('.wire')!.replaceChildren();
      window.__frames(70);
      return document.querySelector<SVGElement>('.wire svg')?.dataset.figure ?? null;
    }, stage);
  }
  expect(stages).toEqual(Object.fromEntries(Object.entries(STAGE_SOUNDS).map(([k, s]) => [k, s.figure])));
  const marks = await page.evaluate(() => {
    const { x, y } = window.__game.sim.state.player;
    document.querySelector('.cues')!.replaceChildren();
    window.__game.playAt('crack', x + 12, y);
    return document.querySelectorAll('.cues i').length;
  });
  expect(marks).toBe(1);
  expect(await begun(page)).toBe(0);
  // And the phone does not even keep its speaker awake.
  expect(await audio(page)).toBe('suspended');
  expect(errors).toEqual([]);
});

test('weather and rock above are heard with the debug hook, which is all there is of them yet', async ({ page }) => {
  await open(page);
  await button(page, 'Play').tap();
  await expect.poll(() => audio(page)).toBe('running');
  const beds = (set: Partial<{ weather: Scape['weather']; under: boolean | null }>) => page.evaluate((set) => {
    const { scape } = window.__game;
    if (set.weather) scape.weather = set.weather;
    if (set.under !== undefined) scape.pretend.under = set.under;
    window.__frames(6);
    return { on: Object.entries(scape.levels).filter(([, l]) => l.gain > 0).map(([n]) => n), mood: scape.mood };
  }, set);
  expect((await beds({})).on).not.toContain('rain');
  expect((await beds({ weather: 'rain' })).on).toContain('rain');
  expect((await beds({ weather: 'fog' })).on).toContain('fog');
  const cave = await beds({ under: true });
  expect(cave.mood).toBe('cave');
  expect(cave.on).toEqual(['cave']);
  expect((await beds({ under: null, weather: 'clear' })).on).not.toContain('cave');
});

// The smallest that is played on, with a notch and a home bar; an old iPhone; and the least that a browser with its bars leaves.
for (const [width, height, side, bottom] of [[740, 360, 47, 21], [667, 375, 0, 0], [568, 260, 0, 0]] as const) {
  test(`the pause page and the volumes fit ${width}x${height} in both hands, with every note`, async ({ page }, info) => {
    await open(page);
    await page.setViewportSize({ width, height });
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: { left: side, right: side, bottom } });
    await button(page, 'Play').tap();
    await frames(page, 3);
    // The last one is what a player sees who comes back: the day and the longest button, and that something may be missing.
    const notes: (string | null)[] = [null, 'news', 'full', 'blocked', 'newer', 'older'];
    for (const note of notes) {
      await page.evaluate(([note, older]) => {
        const g = window.__game;
        g.resume();
        g.saves.trouble = note === 'news' || note === 'older' ? null : note!;
        if (note === 'news') g.onNewVersion();
        if (note === 'older') g.openPause(older, 'Day 12, night');
        else g.pause();
      }, [note, OLDER] as const);
      for (const name of ['pause', 'volumes'] as const) {
        if (name === 'volumes') await page.evaluate(() => document.querySelector<HTMLElement>('[data-act=sound]')!.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })));
        if (name === 'volumes' && !(await page.locator('.volumes').count())) await button(page, 'Sound').tap();
        for (const [lefty, wide] of [[false, false], [true, false], [false, true], [true, true]]) {
          const problems = await page.evaluate(([lefty, wide, side, bottom]) => {
            window.__game.hud.root.classList.toggle('lefty', lefty);
            // Some phones have a wider font than this machine, and so has the machine that runs CI.
            document.body.style.cssText = wide ? 'letter-spacing: 0.12em; font-family: "DejaVu Sans"' : '';
            const out: string[] = [];
            const all = [...document.querySelectorAll<HTMLElement>('.page')].filter((p) => p.checkVisibility()).flatMap((p) => [...p.querySelectorAll<HTMLElement>('h2, p, button, .volume > span, .pull')]).filter((e) => e.checkVisibility() && e.getBoundingClientRect().height);
            const rects = all.map((e) => ({ e, r: e.getBoundingClientRect(), what: (e.getAttribute('aria-label') ?? e.textContent!).trim().slice(0, 40) }));
            for (const { e, r, what } of rects) {
              if (r.left < side || r.right > innerWidth - side || r.top < 0 || r.bottom > innerHeight - bottom) out.push(`${what} leaves the screen: ${[r.left, r.top, r.right, r.bottom].map(Math.round)}`);
              if (e.matches('button, .pull') && (r.width < 48 || r.height < 48)) out.push(`${what} is small: ${Math.round(r.width)} by ${Math.round(r.height)}`);
              if (parseFloat(getComputedStyle(e).fontSize) < 16) out.push(`${what} is hard to read`);
              if (e.scrollWidth > e.clientWidth + 1) out.push(`${what} is cut off`);
            }
            rects.forEach((a, i) => {
              for (const b of rects.slice(i + 1)) if (a.r.left < b.r.right - 0.5 && b.r.left < a.r.right - 0.5 && a.r.top < b.r.bottom - 0.5 && b.r.top < a.r.bottom - 0.5) out.push(`${a.what} overlaps ${b.what}`);
            });
            return out.concat(rects.length < 4 ? ['nothing there'] : []);
          }, [lefty!, wide!, side, bottom] as const);
          await page.screenshot({ path: info.outputPath(`${name}-${note}${lefty ? '-left' : ''}${wide ? '-wide' : ''}.png`) });
          expect.soft(problems, `${name} with ${note}, ${lefty ? 'left' : 'right'}-handed${wide ? ', wide font' : ''}`).toEqual([]);
        }
      }
      await button(page, 'Back').tap();
    }
  });
}

test('the trace keeps clear of all buttons and of the name of a place', async ({ page }) => {
  await open(page);
  await button(page, 'Play').tap();
  for (const [width, height, side, bottom] of [[740, 360, 47, 21], [667, 375, 0, 0], [568, 260, 0, 0]] as const) {
    await page.setViewportSize({ width, height });
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: { left: side, right: side, bottom } });
    await frames(page, 2);
    for (const lefty of [false, true]) {
      const under = await page.evaluate((lefty) => {
        window.__game.hud.root.classList.toggle('lefty', lefty);
        const w = document.querySelector('.wire')!.getBoundingClientRect();
        const hits = [...document.querySelectorAll('.btn, .stick.hint, .vitals, .banner b, .banner span')].filter((e) => {
          const r = e.getBoundingClientRect();
          return r.width && r.left < w.right && w.left < r.right && r.top < w.bottom - 2 && w.top + 2 < r.bottom;
        });
        return { hits: hits.map((e) => e.outerHTML.slice(0, 80)), inside: w.bottom <= innerHeight && w.width > 100 };
      }, lefty);
      expect(under, `${width}x${height} ${lefty}`).toEqual({ hits: [], inside: true });
    }
  }
});
