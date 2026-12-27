import { expect, test } from '@playwright/test';
import type { TestWindow } from '../helpers/page.ts';
import { holdFrames } from '../helpers/page.ts';

test.describe.configure({ timeout: 240_000 });

type Engine = TestWindow['__game']['engine'];
/** The engine with the parts that are private to the rest of the game. */
interface Inside extends Pick<Engine, 'renderer' | 'camera' | 'render' | 'setSim'> {
  swing: { jump(quarters: number): void };
  kept: Map<number, { group: { position: Point3 } }>;
}
interface Point3 { x: number; y: number; z: number; clone(): Point3; project(c: object): Point3 }
interface Share { seen: number; inside: number; clear: number }

const TURNS = 4;
const GAMES = 24;

/**
 * Plays games without drawing them, and asks the real camera where the Watcher would be on the screen, at every turn. The picture itself
 * is not needed for that, and would take a slow machine an hour.
 */
test('a Watcher that is watching is in the picture and clear of the controls most of the time, whichever way the camera is turned', async ({ page }) => {
  await holdFrames(page);
  await page.goto('/');
  await page.getByRole('button', { name: 'Play' }).tap();
  const seen = await page.evaluate(([turns, games]) => {
    const g = (window as unknown as TestWindow).__game;
    const e = g.engine as unknown as Inside;
    const state = structuredClone(g.sim.state);
    const Sim = g.sim.constructor as new (s: typeof state) => typeof g.sim;
    e.renderer.render = () => {};
    e.renderer.info.reset = () => {};
    const W = window.innerWidth;
    const H = window.innerHeight;
    const boxes = [...document.querySelectorAll('.vitals .bar, .corner .btn, .pad .btn:not([hidden]), .stick')].map((el) => el.getBoundingClientRect());
    const result = Array.from({ length: turns }, () => ({ seen: 0, inside: 0, clear: 0 }));
    const gaps: number[] = [];
    let fights = 0;
    // A person's habits: stands and looks about, or walks a little and then works for a while.
    let n = 1;
    const chance = () => (n = (n * 16807) % 2147483647) / 2147483647;
    for (let game = 0; game < games; game++) {
      const s = structuredClone(state);
      s.rng = [game * 7919 + 1, game * 104729 + 3, 0x243f6a88, 1];
      const sim = new Sim(s);
      const p = sim.state.player;
      const k = sim.state.kept[0]!;
      const a = sim.area;
      while (game % 3) {
        const x = Math.floor(8 + chance() * 40);
        const y = Math.floor(8 + chance() * 40);
        // Not in the water, and somewhere that it can walk to.
        if (a.height[y * a.w + x]! < 2 || !sim.paths.open(a, x, y) || !sim.paths.find(a, k, { x: x + 0.5, y: y + 0.5 })) continue;
        Object.assign(p, { x: x + 0.5, y: y + 0.5, prevX: x + 0.5, prevY: y + 0.5 });
        break;
      }
      e.setSim(sim);
      const wanders = game % 2 === 1;
      let move = { x: 0, y: 0 };
      let left = 0;
      for (let tick = 0; tick < 60 * 30; tick++) {
        if (left-- <= 0) {
          const ang = chance() * Math.PI * 2;
          const walks = wanders && !move.x;
          move = walks ? { x: Math.cos(ang) * 0.8, y: Math.sin(ang) * 0.8 } : { x: 0, y: 0 };
          if (!wanders) p.facing = ang;
          left = walks ? 15 + chance() * 45 : 60 + chance() * 180;
        }
        sim.step({ move, action: false, dodge: false, quick: false, commands: [] });
        if (k.mode === 'circle') {
          fights++;
          break;
        }
        if (tick % 10) continue;
        // Lets the camera follow for the time that has passed, then looks from each side at that same moment.
        e.render(1, 1 / 3, null);
        if (k.mode !== 'watch') continue;
        gaps.push(Math.hypot(k.x - p.x, k.y - p.y));
        for (let turn = 0; turn < turns; turn++) {
          e.swing.jump(turn);
          e.render(1, 0, null);
          const at = e.kept.get(k.id)!.group.position.clone();
          const head = at.clone();
          head.y += 1.8;
          const [top, foot] = [head, at].map((v) => v.project(e.camera));
          const x = ((foot!.x + 1) / 2) * W;
          const y0 = ((1 - top!.y) / 2) * H;
          const y1 = ((1 - foot!.y) / 2) * H;
          // Half as wide as a figure is.
          const half = 13;
          const r = result[turn]!;
          r.seen++;
          if (x < half || x > W - half || y0 < 0 || y1 > H) continue;
          r.inside++;
          if (!boxes.some((b) => x + half > b.left && x - half < b.right && y1 > b.top && y0 < b.bottom)) r.clear++;
        }
      }
    }
    gaps.sort((x, y) => x - y);
    return { result, boxes: boxes.length, fights, gaps: [0.05, 0.5, 0.95].map((q) => gaps[Math.floor(q * gaps.length)]!) };
  }, [TURNS, GAMES] as const);

  const share = (list: Share[], what: 'inside' | 'clear') => list.reduce((n, r) => n + r[what], 0) / list.reduce((n, r) => n + r.seen, 0);
  const percent = (v: number) => `${(v * 100).toFixed(0)}%`;
  console.log(`watching: in the picture ${percent(share(seen.result, 'inside'))} of the time, and clear of the controls ${percent(share(seen.result, 'clear'))} (by turn ${seen.result.map((r) => percent(share([r], 'clear'))).join(', ')}); ${seen.gaps.map((d) => d.toFixed(1)).join(' / ')} m away (5%, half, 95%)`);
  expect(seen.boxes).toBeGreaterThanOrEqual(8);
  expect(seen.result[0]!.seen).toBeGreaterThan(500);
  // The time that it takes to come from out of sight counts against it here.
  expect(share(seen.result, 'clear')).toBeGreaterThan(0.65);
  for (const r of seen.result) expect(share([r], 'clear')).toBeGreaterThan(0.55);
  // It watches, it does not press: the fight's ring ends at 6 m.
  expect(seen.gaps[0]).toBeGreaterThan(6.4);
  expect(seen.fights).toBe(GAMES);
});
