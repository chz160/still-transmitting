import { describe, expect, it } from 'vitest';
import { KEPT, type KeptType } from '../../src/data/enemies.ts';
import { KEPT_AI, PLAYER } from '../../src/data/tuning.ts';
import { canStand, obstacleDepth } from '../../src/sim/move.ts';
import { newGame } from '../../src/sim/newGame.ts';
import type { Point } from '../../src/sim/path.ts';
import { Rng } from '../../src/sim/rng.ts';
import type { Sim } from '../../src/sim/sim.ts';
import { spawnKept } from '../../src/sim/systems/kept.ts';
import { canHit, fits, offRing, planLookout, strikeRange } from '../../src/sim/systems/keptMove.ts';
import type { Kept, KeptMode } from '../../src/sim/types.ts';
import { G, groundAt, heightAt } from '../../src/sim/world/area.ts';
import { run, scriptedInputs, until } from '../helpers/inputs.ts';

const gap = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);

/** Anywhere on the map that a body of this width fits. */
function anywhere(sim: Sim, r: Rng, radius: number): Point {
  const a = sim.area;
  for (;;) {
    const at = { x: r.range(1, a.w - 1), y: r.range(1, a.h - 1) };
    if (fits(sim, a, at, radius)) return at;
  }
}

/**
 * Whether it could walk to a place to hit the player from, and how many square metres it can walk about in otherwise. Floods the map in quarter-metre steps with the rules for bodies alone, so that
 * it does not depend on the route search that is being tested, and finds gaps that a search by tiles cannot.
 */
function explore(sim: Sim, k: Kept, to: Point): { reaches: boolean; room: number } {
  const a = sim.area;
  const { radius } = KEPT[k.type];
  const w = a.w * 4;
  const seen = new Uint8Array(w * a.h * 4);
  const queue: number[] = [];
  const visit = (i: number, j: number, h: number) => {
    const x = i / 4 + 0.125;
    const y = j / 4 + 0.125;
    if (seen[j * w + i] || !canStand(sim, a, x, y, radius, h) || obstacleDepth(sim, a, x, y, radius) > 0.01) return;
    seen[j * w + i] = 1;
    queue.push(j * w + i);
  };
  const h0 = heightAt(a, Math.floor(k.x), Math.floor(k.y));
  for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) visit(Math.floor(k.x * 4) + i, Math.floor(k.y * 4) + j, h0);
  for (const at of queue) {
    const i = at % w;
    const j = (at - i) / w;
    const here = { x: i / 4 + 0.125, y: j / 4 + 0.125 };
    // A crack that only one exact spot can see through does not count.
    const spots = [[0, 0], [0.12, 0], [-0.12, 0], [0, 0.12], [0, -0.12]].map(([x, y]) => ({ x: here.x + x!, y: here.y + y! }));
    if (gap(here, to) < strikeRange(k) - 0.1 && spots.every((s) => canHit(sim, a, s, to))) return { reaches: true, room: queue.length / 16 };
    const h = heightAt(a, Math.floor(here.x), Math.floor(here.y));
    visit(i + 1, j, h);
    visit(i - 1, j, h);
    visit(i, j + 1, h);
    visit(i, j - 1, h);
  }
  return { reaches: false, room: queue.length / 16 };
}

const MOVING: ReadonlySet<KeptMode> = new Set(['circle', 'charge', 'retreat', 'flee']);

/** Measures the longest that any Kept stays within a distance of one place while it wants to move. Call `look` after every step. */
function standing(sim: Sim, within = 0.25): { longest: number; where: string; look: () => void } {
  const from = new Map<number, Point & { t: number }>();
  const found = {
    longest: 0,
    where: '',
    look() {
      const p = sim.state.player;
      const t = sim.state.tick / 30;
      for (const k of sim.state.kept) {
        const wants = MOVING.has(k.mode) || (k.mode === 'watch' && offRing(p, k) > KEPT_AI.watchSlack);
        const at = from.get(k.id);
        if (!at || !wants || gap(k, at) > within) from.set(k.id, { x: k.x, y: k.y, t });
        else if (t - at.t > found.longest) {
          found.longest = t - at.t;
          found.where = `${k.mode} at ${k.x.toFixed(2)}, ${k.y.toFixed(2)}, ${t.toFixed(0)} s`;
        }
      }
    },
  };
  return found;
}

/** Sends one after a player who stands still. Returns the seconds until it raises its arm, or -1, the longest that it stood when it wanted to move, and the farthest that it got from where it began. */
function hunt(sim: Sim, k: Kept): { arrives: number; stood: number; where: string; far: number } {
  const still = standing(sim);
  const start = { x: k.x, y: k.y };
  let far = 0;
  const arrives = until(sim, 90, (s) => {
    s.state.player.hp = 100;
    still.look();
    far = Math.max(far, gap(k, start));
    return k.mode === 'strike' || k.mode === 'sweep';
  });
  return { arrives, stood: still.longest, where: still.where, far };
}

describe('getting to the player', () => {
  it.each<[KeptType, KeptMode]>([['watcher', 'circle'], ['watcher', 'watch'], ['breaker', 'circle']])('a %s starting to %s arrives from all over the map, and never stands about', (type, mode) => {
    const r = Rng.seeded(56);
    let arrived = 0;
    let noWay = 0;
    for (let n = 0; n < 450; n++) {
      const sim = newGame({ seed: n, peaceful: true });
      const p = sim.state.player;
      Object.assign(p, anywhere(sim, r, PLAYER.radius));
      let at = anywhere(sim, r, KEPT[type].radius);
      while (gap(at, p) < 6 || gap(at, p) > 24) at = anywhere(sim, r, KEPT[type].radius);
      const k = spawnKept(sim, type, at.x, at.y);
      Object.assign(k, { mode, until: 0, bold: 99 });
      const from = `chase ${n}, from ${at.x.toFixed(2)}, ${at.y.toFixed(2)} to ${p.x.toFixed(2)}, ${p.y.toFixed(2)}`;
      const { reaches, room } = explore(sim, k, p);
      const { arrives, stood, where } = hunt(sim, k);
      if (arrives >= 0) arrived++;
      else {
        expect(reaches, from).toBe(false);
        noWay++;
      }
      // One that starts in a pocket of a few square metres has nowhere to go. Any other keeps moving, whether there is a way or not.
      if (reaches || room > 10) expect(stood, `${from}: ${where}`).toBeLessThanOrEqual(2);
    }
    console.log(`${type}, ${mode}: ${arrived} arrived, ${noWay} had no way`);
    expect(arrived).toBeGreaterThanOrEqual(200);
  });

  it.each([
    ['in a nook between trees that a route cannot enter', 20.35, 43.15, 20.67, 26.36],
    ['between the trees and the cliff edge', 39.17, 17.87, 38.16, 29.1],
  ])('hits a player %s', (_name, px, py, kx, ky) => {
    const sim = newGame({ seed: 1, peaceful: true });
    Object.assign(sim.state.player, { x: px, y: py });
    const k = spawnKept(sim, 'watcher', kx, ky);
    k.mode = 'circle';
    // A real enclosed place, or this would show nothing.
    expect(sim.paths.find(sim.area, k, sim.state.player)).toBeNull();
    expect(until(sim, 40, (s) => s.events.some((e) => e.type === 'keptStrike'))).toBeGreaterThan(0);
  });

  it('comes as near as it can to a player whom it cannot reach', () => {
    const sim = newGame({ seed: 1, peaceful: true });
    // On a shelf below the terrace, shut in by trees.
    const p = Object.assign(sim.state.player, { x: 39.5, y: 16.5 });
    const k = spawnKept(sim, 'watcher', 30, 26);
    k.mode = 'circle';
    expect(explore(sim, k, p).reaches).toBe(false);
    run(sim, 8);
    expect(gap(k, p)).toBeLessThan(6);
  });

  it('keeps moving below a ledge that it cannot climb, where its ring is all cliff and shallows', () => {
    for (let seed = 0; seed < 10; seed++) {
      const sim = newGame({ seed, peaceful: true });
      const p = Object.assign(sim.state.player, { x: 38.3, y: 14.01 });
      const start = { x: 36.14, y: 9.27 };
      const k = spawnKept(sim, 'watcher', start.x, start.y);
      Object.assign(k, { mode: 'circle', until: 0, bold: 99 });
      expect(explore(sim, k, p).reaches).toBe(false);
      const { arrives, stood, where, far } = hunt(sim, k);
      expect(arrives).toBe(-1);
      expect(stood, `seed ${seed}: ${where}`).toBeLessThanOrEqual(2);
      // It goes up and down there all the time. Where it happens to be at the end says nothing.
      expect(far, `seed ${seed}`).toBeGreaterThan(8);
    }
  });

  it('comes in to the ring without going to and fro at the edge of it', () => {
    for (let seed = 0; seed < 20; seed++) {
      const sim = newGame({ seed, peaceful: true });
      Object.assign(sim.state.player, { x: 8.44, y: 15.69 });
      const k = spawnKept(sim, 'hollow', 22.93, 34.63);
      Object.assign(k, { mode: 'circle', until: 0, bold: 99 });
      const about = standing(sim, 1);
      expect(until(sim, 60, () => {
        about.look();
        return k.mode === 'strike';
      })).toBeGreaterThan(0);
      expect(about.longest, `seed ${seed}: ${about.where}`).toBeLessThan(3);
    }
  });

  it.each([
    [17.685, 16.515, 21.12, 29.531],
    [19.428, 43.271, 22.566, 28.974],
    [30.88, 20.75, 37.296, 18.084],
    [24.167, 21.554, 21.047, 15.966],
  ])('a Breaker at the edge of its tile, %f, %f, steps round the corner beside it without a halt', (x, y, px, py) => {
    const sim = newGame({ seed: 1, peaceful: true });
    Object.assign(sim.state.player, { x: px, y: py });
    const k = spawnKept(sim, 'breaker', x, y);
    Object.assign(k, { mode: 'circle', until: 0, bold: 99 });
    const { arrives, stood, where } = hunt(sim, k);
    expect(arrives).toBeGreaterThan(0);
    expect(stood, where).toBeLessThan(0.6);
  });

  it('finds a new way when it has been pushed off its route and a cliff is now between', () => {
    const sim = newGame({ seed: 1, peaceful: true });
    Object.assign(sim.state.player, { x: 36, y: 15 });
    // At the foot of a slope, on the wrong side of its edge.
    const at = { x: 31.05, y: 19.94 };
    const k = spawnKept(sim, 'watcher', at.x, at.y);
    Object.assign(k, { mode: 'flee', route: [{ x: 30.5, y: 20.5 }, { x: 31.5, y: 20.5 }, { x: 32.5, y: 21.5 }] });
    run(sim, 2);
    expect(gap(k, at)).toBeGreaterThan(2);
  });
});

describe('those that take the place of one that left', () => {
  it('arrive where they have room, and set off at once', () => {
    const r = Rng.seeded(61);
    let n = 0;
    for (let seed = 0; seed < 400; seed++) {
      const sim = newGame({ seed });
      const p = Object.assign(sim.state.player, anywhere(sim, r, PLAYER.radius));
      const [old] = sim.state.kept;
      // Out of sight at the other end of the island, so that it is gone in the next step and the game sends another.
      Object.assign(old!, { mode: 'flee', x: p.x < 28 ? 55.5 : 0.5, y: p.y < 28 ? 55.5 : 0.5 });
      run(sim, 1 / 30);
      const [k] = sim.state.kept;
      expect(sim.state.kept.length, `player at ${p.x.toFixed(2)}, ${p.y.toFixed(2)}`).toBe(1);
      expect(k!.id).not.toBe(old!.id);
      const at = { x: k!.x, y: k!.y };
      const from = `seed ${seed}, at ${at.x.toFixed(2)}, ${at.y.toFixed(2)}`;
      expect(fits(sim, sim.area, at, KEPT[k!.type].radius), from).toBe(true);
      expect(gap(at, p), from).toBeGreaterThan(KEPT_AI.sightRange - 1);
      run(sim, 2);
      expect(gap(k!, at), from).toBeGreaterThan(1);
      n++;
    }
    expect(n).toBe(400);
  });

  it('never stand about in play', () => {
    let kept = 0;
    for (let seed = 0; seed < 25; seed++) {
      const sim = newGame({ seed });
      const p = sim.state.player;
      const still = standing(sim);
      const input = scriptedInputs(seed);
      const seen = new Set<number>();
      run(sim, 150, () => {
        still.look();
        for (const k of sim.state.kept) seen.add(k.id);
        p.hp = 100;
        // Goes after it half of the time, so that many of them leave and others come.
        const [k] = sim.state.kept;
        const d = k ? gap(k, p) || 1 : 0;
        return k && sim.state.tick % 600 < 300 ? { ...input(), move: { x: (k.x - p.x) / d, y: (k.y - p.y) / d } } : input();
      });
      kept += seen.size;
      expect(still.longest, `seed ${seed}: ${still.where}`).toBeLessThanOrEqual(2);
    }
    console.log(`${kept} Kept came in 25 games`);
    expect(kept).toBeGreaterThan(50);
  });
});

describe('stalking', () => {
  /** Games from all over the island, each up to the moment that the watching ends. */
  function watching(games: number, each: (sim: Sim, k: Kept) => void): void {
    const r = Rng.seeded(7);
    for (let seed = 0; seed < games; seed++) {
      const sim = newGame({ seed });
      const p = sim.state.player;
      const k = sim.state.kept[0]!;
      let at: Point;
      do at = anywhere(sim, r, PLAYER.radius);
      while (groundAt(sim.area, at.x, at.y) === G.shallow || !sim.paths.find(sim.area, k, at));
      Object.assign(p, at, { facing: r.range(-Math.PI, Math.PI) });
      until(sim, 60, (s) => {
        if (k.mode === 'watch') each(s, k);
        return k.mode === 'circle';
      });
    }
  }

  it('stands on the ring, and leaves a player who stands still their distance', () => {
    let ticks = 0;
    let on = 0;
    let nearest = Infinity;
    watching(40, (sim, k) => {
      const p = sim.state.player;
      ticks++;
      if (offRing(p, k) <= KEPT_AI.watchSlack) on++;
      // Those that start close by have to walk away first.
      if (k.t > 4) nearest = Math.min(nearest, gap(k, p));
    });
    expect(on / ticks).toBeGreaterThan(0.75);
    // It backs off the moment that it comes nearer than this.
    expect(nearest).toBeGreaterThan(KEPT_AI.retreatAt - 0.2);
    // The fight's own ring is well inside.
    expect(KEPT_AI.watchMin).toBeGreaterThan(KEPT_AI.circleMax + 0.5);
  });

  it('stands beside a tree more often than not, but seldom where one would hide it from a side that the picture is taken from', () => {
    const r = Rng.seeded(11);
    const sim = newGame({ seed: 11, peaceful: true });
    const a = sim.area;
    const p = sim.state.player;
    const trees = a.nodes.filter((n) => n.kind === 'pine' || n.kind === 'birch');
    const beside = (at: Point) => trees.some((n) => gap(n, at) < KEPT_AI.coverNear);
    // The picture is taken from one of the four corners of the map. A tree within three metres on that line covers most of a figure.
    const behind = (at: Point) => [[1, 1], [1, -1], [-1, 1], [-1, -1]].filter(([sx, sy]) => trees.some((n) => {
      const toward = ((n.x - at.x) * sx! + (n.y - at.y) * sy!) / Math.SQRT2;
      return toward > 0 && toward < 3 && Math.abs((n.x - at.x) * sy! - (n.y - at.y) * sx!) / Math.SQRT2 < 0.7;
    })).length / 4;
    const picked = { n: 0, beside: 0, behind: 0 };
    const ring = { n: 0, beside: 0, behind: 0 };
    const count = (c: typeof ring, at: Point) => {
      c.n++;
      if (beside(at)) c.beside++;
      c.behind += behind(at);
    };
    const spot = (): Point | null => {
      const at = { x: Math.floor(p.x + r.range(-9, 9)) + 0.5, y: Math.floor(p.y + r.range(-9, 9)) + 0.5 };
      return offRing(p, at) || gap(p, at) < KEPT_AI.watchMin || !sim.paths.open(a, Math.floor(at.x), Math.floor(at.y)) || groundAt(a, at.x, at.y) === G.shallow ? null : at;
    };
    for (let n = 0; n < 6000; n++) {
      Object.assign(p, anywhere(sim, r, PLAYER.radius));
      const at = spot();
      if (!at) continue;
      count(ring, at);
      const k = spawnKept(sim, 'watcher', at.x, at.y);
      if (planLookout(sim, k)) count(picked, k.route.at(-1)!);
    }
    console.log(`beside a tree: ${picked.beside} of ${picked.n} lookouts, ${ring.beside} of ${ring.n} places; hidden from ${((100 * picked.behind) / picked.n).toFixed(0)}% of sides, ${((100 * ring.behind) / ring.n).toFixed(0)}% elsewhere`);
    expect(picked.n).toBeGreaterThan(150);
    expect(picked.beside / picked.n).toBeGreaterThan(0.5);
    expect(picked.behind / picked.n).toBeLessThan((ring.behind / ring.n) * 0.85);
  });

  it('keeps up with a player who walks away, at once', () => {
    for (let seed = 1; seed <= 8; seed++) {
      const sim = newGame({ seed, peaceful: true });
      const p = sim.state.player;
      Object.assign(p, { x: 20.5, y: 37.5, facing: 0 });
      const k = spawnKept(sim, 'watcher', 14.5, 34.5);
      k.until = 99;
      run(sim, 6);
      // It has just taken up a lookout, and would stay there for a while.
      Object.assign(k, { route: [], plan: KEPT_AI.shiftAfter[1] });
      let behind = 0;
      const start = p.x;
      run(sim, 4, () => {
        behind = Math.max(behind, offRing(p, k));
        return { move: { x: 0.8, y: 0 } };
      });
      expect(p.x - start).toBeGreaterThan(10);
      expect(behind, `seed ${seed}`).toBeLessThan(8);
      expect(until(sim, 6, () => k.mode === 'watch' && offRing(p, k) <= KEPT_AI.watchSlack), `seed ${seed}`).toBeGreaterThanOrEqual(0);
    }
  });

  it('backs away from a player who walks up to it, and comes back when they stop', () => {
    for (const seed of [1, 2, 3, 4]) {
      const sim = newGame({ seed });
      const p = sim.state.player;
      const k = sim.state.kept[0]!;
      until(sim, 30, () => k.mode === 'watch' && offRing(p, k) <= KEPT_AI.watchSlack);
      k.until = 99;
      const toward = () => ({ move: { x: ((k.x - p.x) / gap(k, p)) * 0.8, y: ((k.y - p.y) / gap(k, p)) * 0.8 } });
      expect(until(sim, 4, () => k.mode === 'retreat', toward)).toBeGreaterThanOrEqual(0);
      expect(gap(k, p)).toBeGreaterThan(KEPT_AI.retreatAt - 0.3);
      const from = { x: k.x, y: k.y };
      run(sim, 1.5, toward);
      expect(gap(k, from), `seed ${seed}`).toBeGreaterThan(3);
      expect(gap(k, p), `seed ${seed}`).toBeGreaterThan(KEPT_AI.circleMin);
      expect(until(sim, 10, () => k.mode === 'watch' && offRing(p, k) <= KEPT_AI.watchSlack), `seed ${seed}`).toBeGreaterThan(0);
      expect(p.hp).toBe(100);
    }
  });
});
