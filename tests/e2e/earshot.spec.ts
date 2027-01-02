import { readFileSync } from 'node:fs';
import { expect, test, type CDPSession, type Page } from '@playwright/test';
import type { Settings } from '../../src/platform/settings.ts';
import { DIFFICULTIES, SHOWN } from '../../src/data/difficulty.ts';
import { NOISE } from '../../src/data/noise.ts';
import { PLAYER } from '../../src/data/tuning.ts';
import type { CaveId } from '../../src/data/places.ts';
import type { EarshotView } from '../../src/render/earshot.ts';
import type { Loudness } from '../../src/ui/loudness.ts';
import { countGl, holdFrames, holdMessages, ON_ISLAND, type TestWindow } from '../helpers/page.ts';
import { CAVE_IDS, goInto } from '../helpers/underground.ts';

/** While one of the blind is near: the ring on the ground, how far the stick may go, and the words when it has heard the player. The numbers behind them are in tests/unit/loudness.test.ts. */

interface Inner {
  loudness: Loudness;
}
declare const window: Window & TestWindow & { __game: Inner; __settings: { set(s: Partial<Settings>): void } };

const budgets = JSON.parse(readFileSync('docs/budgets.json', 'utf8')) as Record<'drawCalls' | 'triangles', number>;

test.use(ON_ISLAND);
test.setTimeout(180_000);

const frames = (page: Page, n: number) => page.evaluate((n) => window.__frames(n), n);

/** Into this cave, and near the first of the blind in it, who stays where it is and hears nothing unless `ears`. */
async function beside(page: Page, id: CaveId, { away = 5, ears = false } = {}): Promise<void> {
  // It fades by the clock on the wall, which the frames of a test know nothing about.
  await page.addStyleTag({ content: '.stick { transition: none !important }' });
  await page.evaluate(([away, ears]) => {
    const { sim } = window.__game;
    const { state } = sim;
    const a = sim.area;
    const k = state.kept.find((o) => o.type === 'hollow');
    if (!k) throw new Error(`none of them here: ${JSON.stringify(state.kept.map((o) => o.type))}`);
    const home = { x: k.x, y: k.y };
    state.kept = [k];
    state.caves[a.id as 'tidewell']!.rooms = 0xffff;
    Object.assign(state.player, { hp: 100, grace: 1e9 });
    const free = (x: number, y: number) => {
      const t = Math.floor(y) * a.w + Math.floor(x);
      return !a.solid[t] && a.cave!.rooms[t]! > 0 && !sim.nodeOn(a, t) && a.height[t] === a.height[Math.floor(home.y) * a.w + Math.floor(home.x)];
    };
    // Where there is a straight way of some metres, so that nothing stops the player. The Hollow stands beside it.
    let best = { n: 0, x: 0, y: 0 };
    for (let y = 1; y < a.h - 1; y++) for (let x = 1; x < a.w - 1; x++) {
      if (Math.hypot(x + 0.5 - k.x, y + 0.5 - k.y) > away + 3 || Math.hypot(x + 0.5 - k.x, y + 0.5 - k.y) < away - 2) continue;
      let n = 0;
      while (n < 12 && free(x + n + 0.5, y + 0.5) && free(x + n + 0.5, y - 0.5) && free(x + n + 0.5, y + 1.5)) n++;
      if (n > best.n) best = { n, x: x + 0.5, y: y + 0.5 };
    }
    if (best.n < 4) throw new Error(`no room beside it: ${JSON.stringify(best)}`);
    Object.assign(window, { __beside: () => {
      Object.assign(state.player, { x: best.x, y: best.y, prevX: best.x, prevY: best.y, vx: 0, vy: 0 });
      Object.assign(k, { ...home, mode: ears ? 'listen' : 'guard', until: 1e9, heard: null, quiet: 99 });
    } });
    (window as unknown as { __beside(): void }).__beside();
    window.__frames(20);
  }, [away, ears] as const);
  expect(await page.evaluate(() => window.__game.sim.state.player.area)).toBe(id);
}
const again = (page: Page) => page.evaluate(() => (window as unknown as { __beside(): void }).__beside());

const now = (page: Page) =>
  page.evaluate(() => {
    const { loudness, engine, sim, hud } = window.__game;
    const { earshot: { mesh } } = engine as unknown as { earshot: EarshotView };
    const knob = hud.stick.querySelector('i')!.getBoundingClientRect();
    const quiet = hud.stick.querySelector('b')!.getBoundingClientRect();
    const mid = (r: DOMRect) => [r.x + r.width / 2, r.y + r.height / 2] as const;
    return {
      on: loudness.on, radius: loudness.radius, drawn: mesh.visible ? (mesh.material.uniforms.uRadius!.value as number) : 0, whole: mesh.material.uniforms.uLoud!.value as number,
      said: Math.max(0, ...sim.state.noises.filter((n) => n.of === sim.state.player.id).map((n) => n.radius)),
      hush: hud.stick.classList.contains('hush'), seen: Number(getComputedStyle(hud.stick).opacity), line: quiet.width / 2,
      /** By how much the knob reaches over the broken line, in CSS px. */
      over: quiet.width ? Math.hypot(mid(knob)[0] - mid(quiet)[0], mid(knob)[1] - mid(quiet)[1]) + knob.width / 2 - quiet.width / 2 : 0,
    };
  });

/** Puts a thumb down in the zone of the stick and pushes it this far to the lower right, which is along the map. */
async function push(page: Page, cdp: CDPSession, px: number): Promise<void> {
  const zone = (await page.locator('.stick-zone').boundingBox())!;
  const at = { x: zone.x + zone.width / 2, y: zone.y + zone.height * 0.6 };
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [at] });
  const k = px / Math.hypot(1, 0.61);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: at.x + k, y: at.y + k * 0.61 }] });
}
const lift = (cdp: CDPSession) => cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });

for (const id of CAVE_IDS) {
  test(`in the ${id} the ring on the ground is as wide as the player is heard, whatever the thumb does, and it is gone where none of the blind is near`, async ({ page }) => {
    await countGl(page, false);
    await holdFrames(page);
    await goInto(page, id, true);
    // Nobody at all.
    await page.evaluate(() => {
      const w = window as unknown as { __all: unknown };
      w.__all = window.__game.sim.state.kept;
      window.__game.sim.state.kept = [];
      window.__frames(90);
    });
    expect(await now(page), id).toMatchObject({ on: false, drawn: 0, hush: false });
    await page.evaluate(() => (window.__game.sim.state.kept = (window as unknown as { __all: never[] }).__all));
    await beside(page, id);
    const still = await now(page);
    expect(still, id).toMatchObject({ on: true, hush: true, said: 0, whole: 0 });
    expect(still.drawn).toBeGreaterThan(0.3);
    expect(still.drawn).toBeLessThan(0.6);
    // The stick shows its quiet part before anybody has touched it, and after.
    expect(still.seen).toBeGreaterThan(0.7);
    const cdp = await page.context().newCDPSession(page);
    const got: number[] = [still.drawn];
    for (const [px, noise] of [[20, PLAYER.noise.quiet], [40, PLAYER.noise.walk], [54, PLAYER.noise.run]] as const) {
      await again(page);
      await push(page, cdp, px);
      await frames(page, 14);
      const s = await now(page);
      await lift(cdp);
      // On roots a walk is louder than elsewhere, and so is the ring.
      expect(s.said, `${id}, ${px} px`).toBeGreaterThanOrEqual(noise);
      expect(Math.abs(s.radius / s.said - 1), `${id}, ${px} px: ${s.radius} for ${s.said}`).toBeLessThan(0.1);
      expect(s.whole).toBe(noise === PLAYER.noise.quiet ? 0 : 1);
      expect(s.over > 0, `${id}, ${px} px: ${s.over} over the line`).toBe(noise !== PLAYER.noise.quiet);
      got.push(s.drawn);
      await frames(page, 30);
    }
    expect([...got].sort((a, b) => a - b), id).toEqual(got);
    // What it costs, in the picture in which it is.
    const cost = await page.evaluate(() => {
      const g = window.__game;
      const was = g.mode;
      g.mode = 'held';
      const draw = (share: number) => {
        g.engine.loud = { radius: 8, share };
        window.__gl.calls = window.__gl.triangles = 0;
        g.engine.render(1, 0, null);
        return { calls: window.__gl.calls, triangles: window.__gl.triangles };
      };
      const [without, withIt] = [draw(0), draw(1)];
      g.engine.loud = g.loudness;
      g.mode = was;
      return { without, withIt };
    });
    console.log(`${id}: ${cost.withIt.calls} draw calls and ${cost.withIt.triangles} triangles with the ring, ${cost.without.calls} and ${cost.without.triangles} without`);
    expect(cost.withIt.calls - cost.without.calls).toBe(1);
    expect(cost.withIt.triangles - cost.without.triangles).toBeLessThanOrEqual(200);
    expect(cost.withIt.calls).toBeLessThan(budgets.drawCalls);
    expect(cost.withIt.triangles).toBeLessThan(budgets.triangles);
    await page.evaluate(() => {
      window.__game.sim.state.kept = [];
      window.__frames(90);
    });
    expect(await now(page), id).toMatchObject({ on: false, drawn: 0, hush: false, seen: 0 });
  });
}

test('without these marks neither the ring nor the line on the stick is there beside one of the blind, and with them both come back at once', async ({ page }) => {
  await countGl(page, false);
  await holdFrames(page);
  await goInto(page, 'tidewell', true);
  await beside(page, 'tidewell');
  for (const d of DIFFICULTIES) {
    await page.evaluate((d) => {
      (window.__game as unknown as { setDifficulty(to: string): void }).setDifficulty(d);
      window.__frames(40);
    }, d);
    const s = await now(page);
    // The game itself goes on knowing how far the player is heard.
    expect(s, d).toMatchObject({ on: true, hush: SHOWN.earshot[d] });
    expect(s.drawn > 0, d).toBe(SHOWN.earshot[d]);
    expect(s.seen > 0.5, d).toBe(SHOWN.earshot[d]);
  }
});

test('the ring can be seen in the dark of a cave, all around the player', async ({ page }) => {
  await countGl(page, true);
  await holdFrames(page);
  await goInto(page, 'tidewell', true);
  await beside(page, 'tidewell');
  for (const radius of [0.45, 1, 4, 8]) {
    const seen = await page.evaluate((radius) => {
      const g = window.__game;
      const { engine } = g;
      g.mode = 'held';
      const loud = (share: number) => (engine.loud = { radius, share });
      const gl = engine.renderer.getContext();
      const [w, h] = [gl.drawingBufferWidth, gl.drawingBufferHeight];
      const shot = (share: number) => {
        loud(share);
        engine.render(1, 0, null);
        const px = new Uint8Array(w * h * 4);
        gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, px);
        return px;
      };
      const [a, b] = [shot(0), shot(1)];
      // In which of twelve directions around the player the picture has become much lighter.
      const sides = new Set<number>();
      let far = 0;
      const mid = [w / 2, h / 2];
      const px = (engine.camera.top - engine.camera.bottom) / h;
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        const i = (y * w + x) * 4;
        if (b[i]! + b[i + 1]! + b[i + 2]! - a[i]! - a[i + 1]! - a[i + 2]! < 240) continue;
        far = Math.max(far, Math.abs(x - mid[0]!) * px);
        sides.add(Math.floor(((Math.atan2(y - mid[1]! + 0.5, x - mid[0]! + 0.5) + Math.PI) / (Math.PI * 2)) * 12));
      }
      return { sides: sides.size, far };
    }, radius);
    // The widest runs over the upper and lower edge of the picture.
    expect(seen.sides, `${radius} m`).toBeGreaterThanOrEqual(radius < 1 ? 5 : 8);
    expect(Math.abs(seen.far - radius), `${radius} m: ${seen.far}`).toBeLessThan(0.25);
  }
});

test('a blow that lands is heard from much farther away than the swing, and the ring shows it to a second one that comes for it', async ({ page }) => {
  await countGl(page, false);
  await holdFrames(page);
  await goInto(page, 'tidewell', true);
  await beside(page, 'tidewell');
  await page.evaluate(() => {
    const { sim } = window.__game;
    const { player: p, kept } = sim.state;
    // In the large room, one at arm's length and one 7 m away.
    Object.assign(p, { x: 24.5, y: 22.5, prevX: 24.5, prevY: 22.5, weapon: 'spear', pack: [{ item: 'spear', n: 1 }] });
    const there = (id: number, x: number) => ({ ...kept[0]!, id, x, y: 22.5, prevX: x, prevY: 22.5, mode: 'listen' as const, until: 1e9, heard: null });
    sim.state.kept = [there(9001, 25.8), there(9002, 31.5)];
    window.__frames(3);
  });
  const button = (await page.locator('[data-b="action"]').boundingBox())!;
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: button.x + button.width / 2, y: button.y + button.height / 2 }] });
  const got = await page.evaluate(() => {
    const { sim, loudness, engine } = window.__game;
    const { uniforms } = (engine as unknown as { earshot: EarshotView }).earshot.mesh.material;
    const other = () => sim.state.kept.find((k) => k.id === 9002)!;
    const out = { before: 0, after: 0, wide: 0, comes: false, away: Math.hypot(other().x - sim.state.player.x, other().y - sim.state.player.y) };
    let hit = false;
    for (let i = 0; i < 60 && !hit; i++) {
      out.before = Math.max(out.before, loudness.radius);
      window.__frames(1);
      hit = sim.events.some((e) => e.type === 'keptHit');
    }
    for (let i = 0; i < 10; i++) {
      window.__frames(1);
      out.after = Math.max(out.after, loudness.radius);
      out.wide = Math.max(out.wide, uniforms.uWide!.value as number);
      out.comes ||= other().mode === 'hunt';
    }
    return out;
  });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  expect(got.comes).toBe(true);
  expect(got.before).toBeLessThan(got.away);
  expect(got.after).toBeGreaterThan(got.away);
  expect(Math.abs(got.after / NOISE.fight - 1)).toBeLessThan(0.1);
  // Wider than the picture, so it says so by getting thicker.
  expect(got.wide).toBeGreaterThan(4);
});

test('the first time that one of them hears the player it says what to do, in time, once, and with less flashing just the same', async ({ page }) => {
  await countGl(page, false);
  await holdFrames(page);
  await goInto(page, 'tidewell', true);
  await holdMessages(page);
  await page.evaluate(() => window.__settings.set({ lessFlash: true }));
  await beside(page, 'tidewell', { away: 6, ears: true });
  const cdp = await page.context().newCDPSession(page);
  const words = page.locator('.toast.ear');
  await expect(words).toHaveCount(0);
  await push(page, cdp, 54);
  let away = 0;
  for (let i = 0; i < 60 && !(await words.count()); i++) {
    await frames(page, 1);
    away = await page.evaluate(() => {
      const { kept, player: p } = window.__game.sim.state;
      return Math.hypot(kept[0]!.x - p.x, kept[0]!.y - p.y);
    });
  }
  await expect(words).toHaveText('It heard you. Creep aside, then stand still');
  // Not on it yet.
  expect(away).toBeGreaterThan(3);
  await lift(cdp);
  await page.evaluate(() => document.querySelectorAll('.toast').forEach((e) => e.remove()));
  await again(page);
  await frames(page, 5);
  await push(page, cdp, 54);
  await page.waitForFunction(() => (window.__frames(1), window.__game.sim.state.kept[0]!.mode === 'hunt'));
  await frames(page, 5);
  await lift(cdp);
  await expect(words).toHaveCount(0);
});

test('up to where the stick is quiet is shown for either hand and with every size of the buttons, and what it shows is true', async ({ page }) => {
  await countGl(page, false);
  await holdFrames(page);
  await goInto(page, 'tidewell', true);
  await beside(page, 'tidewell');
  const cdp = await page.context().newCDPSession(page);
  for (const left of [false, true]) {
    for (const buttons of ['small', 'normal', 'large'] as const) {
      await page.evaluate((s) => (window.__settings.set(s), window.__frames(2)), { left, buttons });
      const rest = await now(page);
      expect(rest).toMatchObject({ hush: true });
      // To the px where it stops being quiet.
      for (const px of [PLAYER.quietTilt * 50 - 2, PLAYER.quietTilt * 50 + 2]) {
        await again(page);
        await push(page, cdp, px);
        await frames(page, 12);
        const s = await now(page);
        await lift(cdp);
        const how = `${left ? 'left' : 'right'}, ${buttons}, ${px} px: ${s.over} over the line, heard at ${s.said} m`;
        expect(s.seen, how).toBe(1);
        expect(s.over > 0, how).toBe(px > PLAYER.quietTilt * 50);
        expect(s.said > PLAYER.noise.quiet, how).toBe(px > PLAYER.quietTilt * 50);
        await frames(page, 20);
      }
    }
  }
});
