import { expect, test } from '@playwright/test';
import { COVERED } from '../../src/data/tuning.ts';
import type { TestWindow } from '../helpers/page.ts';
import { holdFrames } from '../helpers/page.ts';

test.describe.configure({ timeout: 240_000 });

type Engine = TestWindow['__game']['engine'];
/** The engine with the parts that are private to the rest of the game. */
interface Inside extends Pick<Engine, 'renderer' | 'camera' | 'cameraYaw' | 'render' | 'setSim'> {
  swing: { jump(quarters: number): void };
  kept: Map<number, { group: { position: Point3; updateMatrixWorld(force: boolean): void; traverse(f: (o: Skin) => void): void } }>;
  player: { group: { position: Point3 } };
}
interface Point3 { x: number; y: number; z: number; clone(): Point3; project(c: object): Point3; applyMatrix4(m: object): Point3 }
interface Skin { isSkinnedMesh?: true; geometry: { attributes: { position: { count: number } } }; matrixWorld: object; getVertexPosition(i: number, at: Point3): Point3 }
/** What lies over the picture. The quick item is there as soon as somebody carries food. */
const CONTROLS = '.vitals .bar, .vitals .clock, .vitals .need, .corner .btn, .pad .btn:not([hidden]), .stick';
/** The phone that the layout was made for, and the narrowest. */
const PHONES = [{ width: 915, height: 412, least: { all: 0.74, turn: 0.7 } }, { width: 740, height: 360, least: { all: 0.63, turn: 0.57 } }];
/** Clear of the controls for the right hand, and for the left. */
interface Share { seen: number; inside: number; clear: [number, number] }

const TURNS = 4;
const GAMES = 48;
/** How far a Watcher reaches from the ground to the top of its hood, in metres. The test of `COVERED` holds this against the figure itself. */
const TALL = 2.3;

/**
 * Plays games without drawing them, and asks the real camera where the Watcher would be on the screen, at every turn. The picture itself
 * is not needed for that, and would take a slow machine an hour.
 */
for (const { width, height, least } of PHONES) test(`a Watcher that is watching is in the picture and clear of the controls most of the time at ${width}x${height}, whichever way the camera is turned and whichever hand plays`, async ({ page }) => {
  await page.setViewportSize({ width, height });
  await holdFrames(page);
  // The same first game every time, so that what is measured is the code and not the luck.
  await page.addInitScript(() => {
    crypto.getRandomValues = (a) => new Uint8Array(a!.buffer).fill(7) && a;
  });
  await page.goto('/');
  await page.getByRole('button', { name: 'Play' }).tap();
  const seen = await page.evaluate(([turns, games, controls, tall]) => {
    const g = (window as unknown as TestWindow).__game;
    const e = g.engine as unknown as Inside;
    const state = structuredClone(g.sim.state);
    const Sim = g.sim.constructor as new (s: typeof state) => typeof g.sim;
    e.renderer.render = () => {};
    e.renderer.info.reset = () => {};
    const W = window.innerWidth;
    const H = window.innerHeight;
    g.hud.root.querySelector('.quick')!.removeAttribute('hidden');
    const hands = [false, true].map((lefty) => {
      g.hud.root.classList.toggle('lefty', lefty);
      return [...document.querySelectorAll(controls)].map((el) => el.getBoundingClientRect());
    });
    const result = Array.from({ length: turns }, (): Share => ({ seen: 0, inside: 0, clear: [0, 0] }));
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
      // Half of the games of every turn, or one way to look would only ever be played by those who walk.
      const wanders = Math.floor(game / turns) % 2 === 1;
      let move = { x: 0, y: 0 };
      let left = 0;
      // Each game is played with the picture turned one way, which the Watcher is told of like in a player's game.
      const turn = game % turns;
      e.swing.jump(turn);
      for (let tick = 0; tick < 90 * 30; tick++) {
        if (left-- <= 0) {
          const ang = chance() * Math.PI * 2;
          const walks = wanders && !move.x;
          move = walks ? { x: Math.cos(ang) * 0.8, y: Math.sin(ang) * 0.8 } : { x: 0, y: 0 };
          if (!wanders) p.facing = ang;
          left = walks ? 15 + chance() * 45 : 60 + chance() * 180;
        }
        sim.step({ move, action: false, dodge: false, quick: false, commands: [], view: e.cameraYaw });
        if (k.mode === 'circle') {
          fights++;
          break;
        }
        if (tick % 10) continue;
        // Lets the camera follow for the time that has passed.
        e.render(1, 1 / 3, null);
        if (k.mode !== 'watch') continue;
        gaps.push(Math.hypot(k.x - p.x, k.y - p.y));
        const at = e.kept.get(k.id)!.group.position.clone();
        const head = at.clone();
        head.y += tall;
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
        hands.forEach((boxes, hand) => {
          if (!boxes.some((b) => x + half > b.left && x - half < b.right && y1 > b.top && y0 < b.bottom)) r.clear[hand]!++;
        });
      }
    }
    gaps.sort((x, y) => x - y);
    return { result, boxes: hands.map((b) => b.length), fights, gaps: [0.05, 0.5, 0.95].map((q) => gaps[Math.floor(q * gaps.length)]!) };
  }, [TURNS, GAMES, CONTROLS, TALL] as const);

  const share = (list: Share[], of: (r: Share) => number) => list.reduce((n, r) => n + of(r), 0) / list.reduce((n, r) => n + r.seen, 0);
  const percent = (v: number) => `${(v * 100).toFixed(0)}%`;
  const clear = (hand: 0 | 1) => ({ all: share(seen.result, (r) => r.clear[hand]), turns: seen.result.map((t) => share([t], (r) => r.clear[hand])) });
  const hands = [clear(0), clear(1)];
  console.log(`watching at ${width}x${height}: in the picture ${percent(share(seen.result, (r) => r.inside))} of the time, and clear of the controls ${hands.map((h, i) => `${percent(h.all)} for the ${i ? 'left' : 'right'} hand (by turn ${h.turns.map(percent).join(', ')})`).join(', ')}; ${seen.gaps.map((d) => d.toFixed(1)).join(' / ')} m away (5%, half, 95%)`);
  for (const n of seen.boxes) expect(n).toBeGreaterThanOrEqual(13);
  expect(seen.result[0]!.seen).toBeGreaterThan(500);
  // The time that it takes to come from out of sight counts against it here.
  for (const { all, turns } of hands) {
    expect(all).toBeGreaterThan(least.all);
    for (const t of turns) expect(t).toBeGreaterThan(least.turn);
  }
  // It watches, it does not press: the fight's ring ends at 6 m.
  expect(seen.gaps[0]).toBeGreaterThan(6);
  expect(seen.fights).toBe(GAMES);
});

for (const { width, height } of PHONES) test(`the Kept know which places the controls cover at ${width}x${height}, for either hand`, async ({ page }) => {
  await page.setViewportSize({ width, height });
  await holdFrames(page);
  await page.goto('/');
  await page.getByRole('button', { name: 'Play' }).tap();
  const { places, tall } = await page.evaluate(([controls, height]) => {
    const g = (window as unknown as TestWindow).__game;
    const e = g.engine as unknown as Inside;
    e.renderer.render = () => {};
    e.renderer.info.reset = () => {};
    // The camera comes to rest on a player who stands still.
    e.render(1, 10, null);
    const p = g.sim.state.player;
    const feet = e.player.group.position;
    g.hud.root.querySelector('.quick')!.removeAttribute('hidden');
    const hands = [false, true].map((lefty) => {
      g.hud.root.classList.toggle('lefty', lefty);
      return [...document.querySelectorAll(controls)].map((el) => el.getBoundingClientRect());
    });
    const [s, c] = [Math.sin(e.cameraYaw), Math.cos(e.cameraYaw)];
    // The figure as it stands there now, bent by its bones.
    const kept = e.kept.get(g.sim.state.kept[0]!.id)!.group;
    kept.updateMatrixWorld(true);
    let tall = 0;
    kept.traverse((o) => {
      if (!o.isSkinnedMesh) return;
      const { position } = o.geometry.attributes;
      for (let i = 0; i < position.count; i++) tall = Math.max(tall, o.getVertexPosition(i, feet.clone()).applyMatrix4(o.matrixWorld).y - kept.position.y);
    });
    const out: { right: number; up: number; free: boolean }[] = [];
    // On flat ground, as far as the ring reaches.
    for (let right = -9.6; right <= 9.6; right += 0.4) {
      for (let up = -6.6; up <= 6.6; up += 0.4) {
        const foot = feet.clone();
        foot.x = p.x + right * c - up * s;
        foot.z = p.y - right * s - up * c;
        const head = foot.clone();
        head.y += height;
        const [low, high] = [foot, head].map((v) => v.project(e.camera));
        const x = ((low!.x + 1) / 2) * window.innerWidth;
        const [y0, y1] = [high!, low!].map((v) => ((1 - v.y) / 2) * window.innerHeight);
        const inside = x > 13 && x < window.innerWidth - 13 && y0! > 0 && y1! < window.innerHeight;
        out.push({ right, up, free: inside && !hands.flat().some((b) => x + 13 > b.left && x - 13 < b.right && y1! > b.top && y0! < b.bottom) });
      }
    }
    return { places: out, tall };
  }, [CONTROLS, TALL] as const);
  expect(Math.abs(tall - TALL)).toBeLessThan(0.06);
  const known = (at: { right: number; up: number }) => COVERED.some((c) => at.right > c.from && at.right < c.to && at.up > c.low && at.up < c.high);
  expect(places.filter((at) => !at.free && !known(at))).toEqual([]);
  // And they are not kept out of much that is free. The narrowest screen has the least room, and sets the limits.
  const free = places.filter((at) => at.free);
  const wasted = free.filter(known).length / free.length;
  console.log(`${width}x${height}: ${free.length} of ${places.length} places are free, ${(wasted * 100).toFixed(0)}% of them are avoided`);
  expect(wasted).toBeLessThan(width > 800 ? 0.3 : 0.15);
});

/** The other tests hand `view` in themselves. Without it the Kept would watch every player from the old, narrow ring, and nothing else would show it. */
for (const { width, height, wide } of [...PHONES.map((p) => ({ ...p, wide: true })), { width: 800, height: 412, wide: false }]) test(`the game ${wide ? 'tells the Kept how the picture is turned' : 'does not send them wide'} at ${width}x${height}`, async ({ page }) => {
  // Before the game starts, because it goes full screen then.
  await page.setViewportSize({ width, height });
  await holdFrames(page);
  await page.goto('/');
  await page.getByRole('button', { name: 'Play' }).tap();
  const look = () => page.evaluate(() => {
    const w = window as unknown as TestWindow;
    const g = w.__game;
    const e = g.engine as unknown as Inside;
    e.renderer.render = () => {};
    e.renderer.info.reset = () => {};
    const from = g.sim.state.tick;
    // Long enough for the picture to come to rest.
    w.__frames(30);
    return { ticks: g.sim.state.tick - from, view: g.sim.view, yaw: e.cameraYaw };
  });
  const seen = [await look()];
  for (let i = 0; i < 2; i++) {
    await page.getByRole('button', { name: 'Turn camera' }).tap();
    seen.push(await look());
  }
  for (const [i, { ticks, view, yaw }] of seen.entries()) {
    expect(ticks).toBeGreaterThan(5);
    if (i) expect(Math.abs(yaw - seen[i - 1]!.yaw)).toBeCloseTo(Math.PI / 2, 5);
    if (wide) expect(view).toBeCloseTo(yaw, 5);
    else expect(view).toBeNull();
  }
});
