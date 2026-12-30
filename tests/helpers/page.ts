import { expect, type Page } from '@playwright/test';
import type { Weather } from '../../src/data/weather.ts';
import type { Engine } from '../../src/render/engine.ts';
import type { Sim } from '../../src/sim/sim.ts';
import type { Hud } from '../../src/ui/hud.ts';

/** What preview builds put on the window. */
export interface TestWindow {
  __game: { sim: Sim; engine: Engine; hud: Hud; mode: string; play(): void; pause(): void; resume(): void; setWeather(what: Weather, soon?: boolean): void };
  __gl: GlTally;
  /** With `holdFrames`: runs the game's next frames at once, each `ms` after the last. */
  __frames(n: number, ms?: number): void;
}

/** The browser tests run on the small test map unless a file asks for the game as players get it: `test.use(ON_ISLAND)`. */
export const ON_ISLAND = { storageState: { cookies: [], origins: [] } };

/** What the page asked WebGL for, counted at the WebGL calls themselves so that it does not depend on the game's own numbers. */
export interface GlTally {
  calls: number;
  triangles: number;
  /** Set to skip real drawing, for scenes that only need counting. */
  skip: boolean;
  /** Bytes in textures and render buffers, without the canvas. */
  bytes(): number;
  /** The large ones, by size, for the log. */
  list(): string[];
}

/**
 * Lets the test decide when frames happen, so that it is as fast as the machine allows and the same every time. Drawing in software can take
 * more than a second a frame on a busy CI machine. Must run before the game does. With `wait`, opening a page also waits for the game.
 */
export async function holdFrames(page: Page, wait = true): Promise<void> {
  await page.addInitScript((wait) => {
    let waiting: FrameRequestCallback[] = [];
    let now = 0;
    // While the game is being built, the page only waits for a frame to know that a tap has its answer on the screen, and that has to come by itself.
    // The game's own first frame is held as well. It is the first that anybody asks for once the canvas is on the page.
    const real = window.requestAnimationFrame.bind(window);
    let own = false;
    window.requestAnimationFrame = (f) => {
      const first = !own && document.getElementById('view') !== null;
      own ||= first;
      return first || '__game' in window ? waiting.push(f) : real(f);
    };
    Object.assign(window, {
      __frames: (n: number, ms = 33) => {
        for (let i = 0; i < n; i++) {
          const due = waiting;
          waiting = [];
          now += ms;
          for (const f of due) f(now);
          // On another map the world, or the button on a page, waits until that is made, for as many frames as the machine needs. Here it is always one.
          const g = (window as unknown as Partial<TestWindow>).__game;
          if (wait && g && !g.engine.stocked) g.engine.finish();
        }
      },
    });
  }, wait);
  if (wait) waitForGame(page);
  // Every test in which something new is drawn checks that it was prepared, without having to know about that.
  page.on('console', (m) => expect.soft(m.text()).not.toContain('A graphics program was built in the middle of play'));
}

/**
 * Opening a page then waits until the game has been built and is ready to be played, as a player would. The title is on the screen well before that,
 * which start.spec.ts is about.
 */
export function waitForGame(page: Page): void {
  for (const how of ['goto', 'reload'] as const) {
    const real = page[how].bind(page) as (...a: unknown[]) => ReturnType<Page['goto']>;
    page[how] = async (...a: unknown[]) => {
      const answer = await real(...a);
      await gameReady(page);
      return answer;
    };
  }
}

/** For a page that the game itself has opened again: until it is ready to be played. */
export async function gameReady(page: Page): Promise<void> {
  await gameThere(page);
  // A saved game may be found only after that, and what is seen there has to be built as well. In play it comes with the frames, which a test may hold.
  await page.waitForFunction(() => !document.querySelector('.title .late'), null, { polling: 50 });
  const built = await page.evaluate(() => {
    const g = (window as unknown as Partial<TestWindow>).__game;
    return !g || g.engine.lost || (g.engine.ready && g.engine.stocked);
  });
  if (!built) await gameThere(page);
}

export async function gameThere(page: Page): Promise<void> {
  // Not once a frame, because the test may hold those. A game that cannot be loaded will not come. A page that has only just begun to open does not even have the title.
  await page.waitForFunction(() => '__game' in window || ('early' in window && window.early.failed), null, { polling: 50 });
  await page.evaluate(() => {
    const w = window as unknown as Partial<TestWindow>;
    w.__game?.engine.finish();
    // Play also waits for the first picture. Where the frames are not held, it comes by itself.
    w.__frames?.(1, 0);
  });
}

/** Until everything is built again after the browser gave the graphics context back, and there is a picture. For a page whose frames are held. */
export async function pictureBack(page: Page): Promise<void> {
  await page.waitForFunction(() => !(window as unknown as TestWindow).__game.engine.lost, null, { polling: 50 });
  await page.evaluate(() => {
    const w = window as unknown as TestWindow;
    w.__game.engine.finish();
    // A paused game draws it only once, so this has to be a real one.
    const gl = w.__gl as GlTally | undefined;
    const skip = gl?.skip ?? false;
    if (gl) gl.skip = false;
    w.__frames(1, 0);
    if (gl) gl.skip = skip;
    // Drawn in software this takes seconds on a busy machine, and the page would only answer after that. Asking for a pixel waits for it here.
    const real = w.__game.engine.renderer.getContext();
    real.readPixels(0, 0, 1, 1, real.RGBA, real.UNSIGNED_BYTE, new Uint8Array(4));
  });
}

/** From now on what is said stays, until the style that this returns is removed. In the game it goes 1.9 s after it was first drawn, and a slow machine may take longer to look. */
export const holdMessages = (page: Page) => page.addStyleTag({ content: '.toast { animation-play-state: paused }' });

/** Wraps the WebGL calls that draw or allocate pixels. Must run before the game does. Without `draw`, frames are counted but not drawn. */
export async function countGl(page: Page, draw: boolean): Promise<void> {
  await page.addInitScript((skip) => {
    const P = WebGL2RenderingContext.prototype;
    const held = new Map<object, Map<string, { bytes: number; note: string }>>();
    const tally = {
      calls: 0,
      triangles: 0,
      skip,
      bytes: () => [...held.values()].flatMap((m) => [...m.values()]).reduce((a, b) => a + b.bytes, 0),
      list: () => [...held.values()].flatMap((m) => [...m.values()]).filter((v) => v.bytes > 65_536).map((v) => `${v.note}, ${(v.bytes / 1024).toFixed(0)} KB`),
    };
    Object.assign(window, { __gl: tally });

    // Sized and unsized formats that this game or three.js uses. An unknown one throws, so that nothing is left out quietly.
    const size: Record<number, number> = {
      [P.RGBA]: 4, [P.RGBA8]: 4, [P.SRGB8_ALPHA8]: 4, [P.RGB]: 4, [P.RGB8]: 4, [P.RED]: 1, [P.R8]: 1, [P.RG8]: 2, [P.R16F]: 2, [P.R32F]: 4, [P.RG16F]: 4, [P.RG32F]: 8,
      [P.RGBA16F]: 8, [P.RGBA32F]: 16, [P.RGB10_A2]: 4, [P.R11F_G11F_B10F]: 4, [P.R32UI]: 4, [P.RGBA32UI]: 16,
      [P.DEPTH_COMPONENT16]: 2, [P.DEPTH_COMPONENT24]: 4, [P.DEPTH_COMPONENT32F]: 4, [P.DEPTH24_STENCIL8]: 4, [P.DEPTH32F_STENCIL8]: 8,
    };
    const bytesFor = (format: number) => {
      if (!size[format]) throw new Error(`Texture budget: unknown format 0x${format.toString(16)}`);
      return size[format];
    };
    const hold = (o: object | null, key: string, bytes: number, note: string) => {
      if (!o) return;
      if (!held.has(o)) held.set(o, new Map());
      held.get(o)!.set(key, { bytes, note });
    };
    const bound = (gl: WebGL2RenderingContext, target: number) => {
      const q: Record<number, number> = { [gl.TEXTURE_2D]: gl.TEXTURE_BINDING_2D, [gl.TEXTURE_3D]: gl.TEXTURE_BINDING_3D, [gl.TEXTURE_2D_ARRAY]: gl.TEXTURE_BINDING_2D_ARRAY };
      return gl.getParameter(q[target] ?? gl.TEXTURE_BINDING_CUBE_MAP) as object | null;
    };
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const wrap = (name: keyof WebGL2RenderingContext, before: (gl: WebGL2RenderingContext, a: any[]) => void | false) => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const real = P[name] as any;
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      (P as any)[name] = function (this: WebGL2RenderingContext, ...a: any[]) {
        if (before(this, a) === false) return undefined;
        return real.apply(this, a);
      };
    };

    wrap('texStorage2D', (gl, [target, levels, format, w, h]) => {
      let texels = 0;
      for (let i = 0; i < levels; i++) texels += Math.max(1, w >> i) * Math.max(1, h >> i);
      hold(bound(gl, target), 'all', texels * bytesFor(format) * (target === gl.TEXTURE_CUBE_MAP ? 6 : 1), `texture ${w}x${h}`);
    });
    wrap('texStorage3D', (gl, [target, , format, w, h, d]) => hold(bound(gl, target), 'all', w * h * d * bytesFor(format), `texture ${w}x${h}x${d}`));
    wrap('texImage2D', (gl, a) => {
      const [target, level, format] = a;
      const [w, h] = a.length >= 9 ? [a[3], a[4]] : [a[5].width, a[5].height];
      hold(bound(gl, target), `${target}/${level}`, w * h * bytesFor(format), `texture ${w}x${h}`);
    });
    wrap('texImage3D', (gl, [target, level, format, w, h, d]) => hold(bound(gl, target), `${level}`, w * h * d * bytesFor(format), `texture ${w}x${h}x${d}`));
    wrap('renderbufferStorage', (gl, [, format, w, h]) => hold(gl.getParameter(gl.RENDERBUFFER_BINDING), 'all', w * h * bytesFor(format), `buffer ${w}x${h}`));
    wrap('renderbufferStorageMultisample', (gl, [, n, format, w, h]) => hold(gl.getParameter(gl.RENDERBUFFER_BINDING), 'all', w * h * Math.max(1, n) * bytesFor(format), `buffer ${w}x${h} x${n}`));
    wrap('deleteTexture', (_, [t]) => void held.delete(t));
    wrap('deleteRenderbuffer', (_, [t]) => void held.delete(t));

    // A lost context takes everything with it.
    window.addEventListener('webglcontextlost', () => held.clear(), true);

    const draw = (gl: WebGL2RenderingContext, mode: number, count: number, copies: number) => {
      tally.calls++;
      if (mode === gl.TRIANGLES) tally.triangles += (count / 3) * copies;
      else if (mode === gl.TRIANGLE_STRIP || mode === gl.TRIANGLE_FAN) tally.triangles += (count - 2) * copies;
      return tally.skip ? (false as const) : undefined;
    };
    wrap('drawElements', (gl, [mode, count]) => draw(gl, mode, count, 1));
    wrap('drawArrays', (gl, [mode, , count]) => draw(gl, mode, count, 1));
    wrap('drawElementsInstanced', (gl, [mode, count, , , n]) => draw(gl, mode, count, n));
    wrap('drawArraysInstanced', (gl, [mode, , count, n]) => draw(gl, mode, count, n));
    wrap('drawRangeElements', (gl, [mode, , , count]) => draw(gl, mode, count, 1));
  }, !draw);
}

/** Mean difference per colour channel (0 to 255) between two screenshots, and the share of pixels that clearly differ. */
export async function compare(page: Page, a: Buffer, b: Buffer): Promise<{ mean: number; changed: number }> {
  return page.evaluate(async (pair) => {
    const [x, y] = await Promise.all(pair.map(async (s) => {
      const map = await createImageBitmap(await (await fetch(`data:image/png;base64,${s}`)).blob());
      const c = new OffscreenCanvas(map.width, map.height).getContext('2d')!;
      c.drawImage(map, 0, 0);
      return c.getImageData(0, 0, map.width, map.height).data;
    }));
    let sum = 0;
    let changed = 0;
    for (let i = 0; i < x!.length; i += 4) {
      const d = [0, 1, 2].reduce((n, k) => n + Math.abs(x![i + k]! - y![i + k]!), 0);
      sum += d;
      if (d > 24) changed++;
    }
    return { mean: sum / ((x!.length / 4) * 3), changed: changed / (x!.length / 4) };
  }, [a.toString('base64'), b.toString('base64')]);
}

/** Starts a new game as a player does: Play, and then the first words. */
export async function playNew(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Play', exact: true }).tap();
  await getUp(page);
}
/** For a Play that has been tapped already, and may still be waiting for the game. Whoever reads has frames meanwhile, so a test that holds them lets go of those that are waited for. */
export async function getUp(page: Page): Promise<void> {
  await page.waitForFunction(() => {
    const w = window as unknown as Partial<TestWindow>;
    const there = document.querySelector('[data-act=go]') !== null && (w.__game as unknown as { startable: boolean }).startable;
    if (!there) w.__frames?.(1, 0);
    return there;
  }, null, { polling: 50 });
  await page.getByRole('button', { name: 'Get up', exact: true }).tap();
}
