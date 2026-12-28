import { expect, test, type Page } from '@playwright/test';
import { countGl, holdFrames, type TestWindow } from '../helpers/page.ts';
import type { Kept, SimEvent } from '../../src/sim/types.ts';

declare const window: Window & TestWindow;

/** Starts a game in which nobody is about, with the frames in the hands of the test. */
async function start(page: Page): Promise<void> {
  await countGl(page, false);
  await holdFrames(page);
  await page.goto('/');
  await page.getByRole('button', { name: 'Play' }).tap();
  await page.evaluate(() => {
    const { sim } = window.__game;
    const p = sim.state.player;
    window.__model = structuredClone(sim.state.kept[0]!);
    sim.state.kept = [];
    // The middle of the first clearing, away from the edges of the map.
    p.prevX = p.x;
    p.prevY = p.y;
    window.__frames(30);
  });
}

declare global {
  interface Window {
    __model: Kept;
  }
}

/**
 * Puts one Kept at a distance to the right or up on the screen, lets it do something, and looks for the mark at the edge. Returns the
 * direction of the mark from the middle of the screen in degrees, 0 to the right and 90 up, or null if there is none.
 */
const announce = (page: Page, type: Kept['type'], event: SimEvent['type'], right: number, up: number, night = false) =>
  page.evaluate(([type, event, right, up, night]) => {
    const g = window.__game;
    const { sim, engine } = g;
    const p = sim.state.player;
    sim.state.tick = (night ? 380 - 40 : 60) * 30;
    document.querySelectorAll('.cues > *').forEach((el) => el.remove());
    // Screen directions on the map, found by asking rather than by assuming the camera.
    const unit = (dx: number, dy: number) => engine.bearing(p.x + dx, p.y + dy);
    const [ex, ey] = [unit(1, 0), unit(0, 1)];
    const det = ex.right * ey.up - ey.right * ex.up;
    const dx = (right * ey.up - ey.right * up) / det;
    const dy = (ex.right * up - right * ex.up) / det;
    const len = Math.hypot(right, up) / Math.hypot(dx, dy);
    const x = p.x + dx * len;
    const y = p.y + dy * len;
    const k = { ...structuredClone(window.__model), id: 900, type, mode: 'recover' as const, t: 0, until: 99, x, y, prevX: x, prevY: y };
    sim.state.kept = [k];
    const step = sim.step.bind(sim);
    sim.step = (input) => {
      step(input);
      sim.emit({ type: event, id: 900, x, y, seconds: 1, hit: false } as never);
      sim.step = step;
    };
    window.__frames(3);
    const mark = document.querySelector<HTMLElement>('.cues > *');
    const box = mark?.getBoundingClientRect();
    return {
      mark: box ? (Math.atan2(window.innerHeight / 2 - (box.top + box.height / 2), box.left + box.width / 2 - window.innerWidth / 2) * 180) / Math.PI : null,
    };
  }, [type, event, right, up, night] as const);

test('everything that a Kept announces from outside the picture or out of the dark is marked at the edge, and nothing else is', async ({ page }) => {
  await start(page);
  const all: [Kept['type'], SimEvent['type']][] = [
    ['watcher', 'keptCharge'], ['watcher', 'keptWindup'], ['breaker', 'keptWindup'], ['hollow', 'keptWindup'], ['hollow', 'keptHear'], ['caller', 'keptCall'], ['watcher', 'keptDrag'], ['watcher', 'keptSpot'], ['watcher', 'keptFlee'],
  ];
  for (const [type, event] of all) {
    // Above the top edge, which is the nearest one, by day.
    const above = await announce(page, type, event, 0, 11);
    expect(above.mark, `${type} ${event} above`).not.toBeNull();
    expect(Math.abs(above.mark! - 90), `${type} ${event} above`).toBeLessThan(25);
    // In plain sight three metres away.
    const near = await announce(page, type, event, 3, 0);
    expect(near.mark, `${type} ${event} near`).toBeNull();
    // In the picture, but in the dark: the eyes reach four metres without a light.
    const dark = await announce(page, type, event, 4.8, 0, true);
    expect(dark.mark, `${type} ${event} in the dark`).not.toBeNull();
    expect(Math.abs(dark.mark!), `${type} ${event} in the dark`).toBeLessThan(25);
  }
  // A charge begins often, so it is only marked when it cannot be seen.
  expect((await announce(page, 'watcher', 'keptCharge', 6, 0)).mark).toBeNull();
});

test('each type has a sound of its own for a raised arm', async ({ page }) => {
  await start(page);
  const played = await page.evaluate(() => {
    const g = window.__game as unknown as { playAt(name: string, x: number, y: number): void; sim: typeof window.__game.sim };
    const heard: Record<string, string> = {};
    let now = '';
    g.playAt = (name) => void (heard[now] = name);
    const p = g.sim.state.player;
    // The last of them is the blow that has to be dodged.
    for (const [n, type] of (['watcher', 'caller', 'breaker', 'hollow', 'breaker'] as const).entries()) {
      now = n < 4 ? type : `${type}, sweep`;
      g.sim.state.kept = [{ ...structuredClone(window.__model), id: 900, type, mode: 'recover', t: 0, until: 99, x: p.x + 2, y: p.y, prevX: p.x + 2, prevY: p.y }];
      const step = g.sim.step.bind(g.sim);
      g.sim.step = (input) => {
        step(input);
        g.sim.emit({ type: 'keptWindup', id: 900, x: p.x + 2, y: p.y, seconds: 1, ...(n === 4 && { sweep: true }) });
        g.sim.step = step;
      };
      window.__frames(2);
    }
    return heard;
  });
  expect(played).toEqual({ watcher: 'windup', caller: 'windup', breaker: 'heave', hollow: 'gasp', 'breaker, sweep': 'sweep' });
});
