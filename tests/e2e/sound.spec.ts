import { expect as strict, test, type Page } from '@playwright/test';
import type { Scape } from '../../src/audio/scape.ts';
import { loudness, type PlayOptions, type Volumes } from '../../src/audio/mixer.ts';
import type { Stage } from '../../src/data/attention.ts';
import { FIGURE_SECONDS, FIGURES, RADIO_SAID, STAGE_SOUNDS, type Figure } from '../../src/data/music.ts';
import { BUSES, VOLUME, type Bus } from '../../src/data/sounds.ts';
import type { PhoneSettings } from '../../src/platform/settings.ts';
import { OLDER } from '../../src/ui/pages.ts';
import { audit } from '../helpers/audit.ts';
import { countGl, holdFrames, type TestWindow } from '../helpers/page.ts';

/** Sound in the running game: when there is any, from which side, how loud the player wants it, and what is seen instead. How it sounds is in listen.spec.ts. */

interface Inner {
  scape: Scape;
  playAt(name: string, x: number, y: number): void;
  onTrouble(t: string): void;
  onNewVersion(): void;
  openPause(note: string, day: string): void;
  saves: { trouble: string | null };
  sound: { log: string[]; ctx: AudioContext | null; play(name: string, o?: PlayOptions): void; mixer: { counts: { effects: number; music: number; beds: number }; bus: Record<Bus, GainNode> } | null };
}
declare const window: Window & typeof globalThis & TestWindow & { __begun: number; __made: number; __hidden: boolean; __game: Inner; __settings: PhoneSettings };

const expect = strict.configure({ timeout: 20_000 });
test.describe.configure({ timeout: 180_000 });

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
/** From the pause page to the volumes. */
const openVolumes = async (page: Page) => {
  await button(page, 'Settings').tap();
  await button(page, 'Sound').tap();
};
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
  await openVolumes(page);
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
  const now = () => page.evaluate(() => ({ ...window.__settings.now.volumes }));
  const plays = async () => page.evaluate(() => window.__game.sound.log.filter((n) => n === 'pickup').length);
  expect(await now()).toEqual(VOLUME.first);
  await page.evaluate(() => window.__game.pause());
  await openVolumes(page);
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
  await openVolumes(page);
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
      return document.querySelector<HTMLElement>('.wire .trace')?.dataset.figure ?? null;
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

test('the trace is drawn in the time in which its figure sounds, stroke by stroke, and with less shaking all of it is there for as long', async ({ page }) => {
  await open(page);
  await button(page, 'Play').tap();
  for (const f of Object.keys(FIGURES) as Figure[]) {
    const seen = await page.evaluate((f) => {
      (window.__game as unknown as { wire: { show(f: string): void } }).wire.show(f);
      const line = document.querySelector('.wire .line')!;
      const [draw] = line.getAnimations() as [Animation];
      draw.pause();
      const { duration } = draw.effect!.getComputedTiming() as { duration: number };
      const shown = [0.25, 0.5, 0.75].map((part) => {
        draw.currentTime = duration * part;
        return Number.parseFloat(getComputedStyle(line).clipPath.split(' ')[1]!);
      });
      const trace = document.querySelector('.wire .trace')!;
      const [fade] = trace.getAnimations().filter((a) => (a as CSSAnimation).animationName === 'wire-fade') as [Animation];
      const { delay } = fade.effect!.getTiming();
      return { duration, shown, delay, path: line.querySelector('path')!.getAttribute('d')!, wide: line.getBoundingClientRect().width };
    }, f);
    expect(seen.duration).toBe(FIGURE_SECONDS[f] * 1000);
    expect(seen.delay).toBe(seen.duration);
    // What is cut off at the right is what has not been heard yet.
    expect(seen.shown.map(Math.round)).toEqual([75, 50, 25]);
    // Each stroke begins at the place that its moment has on the line.
    const starts = [...seen.path.matchAll(/M([\d.]+) /g)].slice(1).map((m) => Number(m[1]));
    expect(starts).toHaveLength(FIGURES[f].length);
    FIGURES[f].forEach((s, i) => expect(starts[i]).toBeCloseTo((s.at / FIGURE_SECONDS[f]) * seen.wide, 0));
  }
  await page.evaluate(() => window.__settings.set({ lessShake: true }));
  const still = await page.evaluate(() => {
    (window.__game as unknown as { wire: { show(f: string): void } }).wire.show('answer');
    return { moves: document.querySelector('.wire .line')!.getAnimations().length, there: getComputedStyle(document.querySelector('.wire .trace')!).opacity };
  });
  expect(still).toEqual({ moves: 0, there: '0.9' });
});

test('the radio says once what it is, with the figure and the sign of its trace, and not again after a reload', async ({ page }) => {
  // On mute as well.
  await page.addInitScript(() => localStorage.setItem('still-transmitting/volumes', '{"effects":0,"music":0,"ambience":0}'));
  await open(page);
  /** Plays for so many seconds after the stage has changed, and says which figures and words came, and when. */
  const listen = (stage: Stage, seconds: number) => page.evaluate(([stage, seconds]) => {
    const g = window.__game as unknown as TestWindow['__game'] & { wire: { show(f: string): void }; scape: Scape };
    const { hud, wire, sim } = g;
    const out: { t: number; figure?: string; words?: string }[] = [];
    let t = 0;
    const { toast } = hud;
    const { show } = wire;
    hud.toast = (words, radio) => (radio && out.push({ t, words }), toast.call(hud, words, radio));
    wire.show = (figure) => (out.push({ t, figure }), show.call(wire, figure));
    sim.state.attention.stage = stage;
    for (let i = 0; i < seconds * 10; i++, t += 0.1) {
      Object.assign(sim.state.player, { hp: 100, needs: { hunger: 100, thirst: 100, warmth: 100 } });
      window.__frames(1, 100);
    }
    delete (hud as Partial<typeof hud>).toast;
    delete (wire as Partial<typeof wire>).show;
    return out;
  }, [stage, seconds] as const);
  await button(page, 'Play').tap();
  await page.evaluate(() => Object.assign(window.__game.sim.state, { kept: [], visits: null }));
  const first = await listen('scout', 40);
  expect(first.map(({ figure, words }) => figure ?? words)).toEqual(['ticks', RADIO_SAID.what, 'ticks', RADIO_SAID.scout]);
  // In the same moment.
  expect(first[1]!.t).toBe(first[0]!.t);
  expect(first[3]!.t - first[1]!.t).toBeGreaterThan(20);
  expect(await page.evaluate(() => [...document.querySelectorAll('.toast.radio')].map((e) => [e.textContent, e.querySelector('svg')!.innerHTML === document.querySelector('.wire svg')!.innerHTML, getComputedStyle(e).animationDuration]))).toContainEqual([RADIO_SAID.scout, true, '4.6s']);

  await page.reload();
  await button(page, 'Continue').tap();
  await page.evaluate(() => Object.assign(window.__game.sim.state, { kept: [], visits: null }));
  const again = await listen('scout', 60);
  expect(again.map(({ figure, words }) => figure ?? words)).toEqual(['ticks', RADIO_SAID.noise, 'ticks', RADIO_SAID.quiet]);
  // It is over, and that has no figure.
  expect((await listen('watch', 90)).map(({ figure, words }) => figure ?? words)).toEqual([RADIO_SAID.watch]);
  // From here on the radio is alone. It is heard when the stage turns and once more soon, as at the first time.
  expect((await listen('scout', 30)).map(({ figure, words }) => figure ?? words)).toEqual(['ticks', 'ticks']);
  // None of it is in the save.
  expect(await page.evaluate(() => JSON.stringify(window.__game.sim.state).includes('radio'))).toBe(false);
});

test('what is said about the radio waits behind the bag, and other messages do not push it out', async ({ page }) => {
  await open(page);
  await button(page, 'Play').tap();
  const at = () => page.evaluate(() => document.querySelector('.toast.radio')?.getAnimations().map((a) => [a.playState, a.currentTime] as const)[0] ?? null);
  await page.evaluate((words) => {
    const { hud } = window.__game;
    document.querySelector('.toasts')!.replaceChildren();
    hud.toast(words, true);
    // Half read, and the bag is opened in the same moment, or a slow machine would be too late.
    const [a] = document.querySelector('.toast.radio')!.getAnimations() as [Animation];
    a.currentTime = 1000;
    (window.__game as unknown as { openBag(): void }).openBag();
  }, RADIO_SAID.what);
  await expect.poll(async () => (await at())?.[0]).toBe('paused');
  const before = await at();
  await page.waitForTimeout(300);
  expect(await at()).toEqual(before);
  await page.evaluate(() => window.__game.resume());
  await expect.poll(async () => (await at())?.[0] ?? 'over').not.toBe('paused');

  const left = await page.evaluate((words) => {
    const { hud } = window.__game;
    document.querySelector('.toasts')!.replaceChildren();
    hud.toast(words, true);
    for (const t of ['+1 Wood', '+1 Stone', '+1 Fibre', '+1 Berries']) hud.toast(t);
    return [...document.querySelectorAll('.toast')].map((e) => e.textContent);
  }, RADIO_SAID.what);
  // The oldest of the others go, and the newest is always there.
  expect(left[0]).toBe(RADIO_SAID.what);
  expect(left.at(-1)).toBe('+1 Berries');
  expect(left.length).toBeLessThanOrEqual(3);
});

test('weather is heard as it is seen, and rock above with the debug hook', async ({ page }) => {
  await open(page);
  await button(page, 'Play').tap();
  await expect.poll(() => audio(page)).toBe('running');
  const beds = (set: Partial<{ weather: Scape['weather']; under: boolean | null }>) => page.evaluate((set) => {
    const { scape } = window.__game;
    if (set.weather) window.__game.setWeather(set.weather);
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
    const inset = { left: side, right: side, top: 0, bottom };
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: inset });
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
        if (name === 'volumes') await openVolumes(page);
        for (const [lefty, wide] of [[false, false], [true, false], [false, true], [true, true]]) {
          await page.evaluate(([lefty, wide]) => {
            window.__game.hud.root.classList.toggle('lefty', lefty);
            // Some phones have a wider font than this machine, and so has the machine that runs CI.
            document.body.style.cssText = wide ? 'letter-spacing: 0.12em; font-family: "DejaVu Sans"' : '';
          }, [lefty!, wide!] as const);
          const problems = await audit(page, { inset, needs: name === 'pause' ? ['h2', 'button'] : ['.volume > span', '.pull', 'button', 'p'] });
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
        (window.__game as unknown as { wire: { show(f: string): void } }).wire.show('crowd');
        const w = document.querySelector('.wire')!.getBoundingClientRect();
        const hits = [...document.querySelectorAll('.btn, .stick.hint, .vitals, .banner b, .banner span')].filter((e) => {
          const r = e.getBoundingClientRect();
          return r.width && r.left < w.right && w.left < r.right && r.top < w.bottom - 2 && w.top + 2 < r.bottom;
        });
        const line = document.querySelector('.wire .line')!.getBoundingClientRect();
        return { hits: hits.map((e) => e.outerHTML.slice(0, 80)), inside: w.bottom <= innerHeight && w.width > 100 && line.left > w.left && line.right <= w.right + 0.5 };
      }, lefty);
      expect(under, `${width}x${height} ${lefty}`).toEqual({ hits: [], inside: true });
    }
  }
});
