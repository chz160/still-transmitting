import { describe, expect, it } from 'vitest';
import { DODGE, DT, PLAYER, STAMINA } from '../../src/data/tuning.ts';
import { FixedClock } from '../../src/sim/clock.ts';
import { canStand, obstacleDepth } from '../../src/sim/move.ts';
import { newGame } from '../../src/sim/newGame.ts';
import { cloneState, hashState } from '../../src/sim/save.ts';
import { hurtPlayer } from '../../src/sim/systems/player.ts';
import { Sim } from '../../src/sim/sim.ts';
import { G, groundAt, heightAt } from '../../src/sim/world/area.ts';
import type { Input } from '../../src/sim/types.ts';
import { run, scriptedInputs } from '../helpers/inputs.ts';

function play(seed: number, ticks: number): Sim {
  const sim = newGame({ seed });
  const next = scriptedInputs(seed + 1);
  for (let i = 0; i < ticks; i++) sim.step(next());
  return sim;
}

describe('determinism', () => {
  it('gives the same state for the same seed and inputs', () => {
    expect(hashState(play(5, 3000).state)).toBe(hashState(play(5, 3000).state));
    expect(hashState(play(5, 3000).state)).not.toBe(hashState(play(6, 3000).state));
  });

  it('continues identically after a JSON round trip', () => {
    const a = newGame({ seed: 9 });
    const next = scriptedInputs(3);
    for (let i = 0; i < 1200; i++) a.step(next());
    const b = new Sim(cloneState(a.state));
    const rest = Array.from({ length: 1500 }, next);
    for (const i of rest) {
      a.step(i);
      b.step(i);
    }
    expect(hashState(b.state)).toBe(hashState(a.state));
  });

  it('does not depend on the display rate', () => {
    // The clock alone decides how many ticks run in 40 s of frames.
    const runs = [30, 60, 90, 120].map((fps) => {
      const sim = newGame({ seed: 4 });
      const next = scriptedInputs(8);
      const clock = new FixedClock();
      for (let f = 0; f < 40 * fps; f++) for (let n = clock.advance(1 / fps); n > 0; n--) sim.step(next());
      return { tick: sim.state.tick, hash: hashState(sim.state) };
    });
    expect(runs[0]!.tick).toBe(1200);
    for (const r of runs) expect(r).toEqual(runs[0]);
  });

  it('is not changed by reading the map', () => {
    const a = newGame({ seed: 1 });
    const tile = a.area.nodes[0]!.tile;
    a.nodeChange('test', tile).back = 3;
    a.state.tick = 5;
    const before = hashState(a.state);
    expect(a.nodeOn(a.area, tile)).toBeNull();
    expect(hashState(a.state)).toBe(before);
  });

  it('drops time after a stall instead of racing to catch up', () => {
    const clock = new FixedClock();
    expect(clock.advance(10)).toBe(5);
    expect(clock.advance(DT)).toBe(1);
  });
});

describe('movement', () => {
  const speedAt = (tilt: number) => {
    const sim = newGame({ seed: 1, peaceful: true });
    const p = sim.state.player;
    // The beach row by the spawn is flat and clear.
    run(sim, 0.4, { move: { x: tilt, y: 0 } });
    const x = p.x;
    run(sim, 0.4, { move: { x: tilt, y: 0 } });
    return { v: (p.x - x) / 0.4, noise: p.noise };
  };

  it('has three speeds with matching noise', () => {
    expect(speedAt(0.4).v).toBeCloseTo(PLAYER.quietSpeed, 1);
    expect(speedAt(0.8).v).toBeCloseTo(PLAYER.walkSpeed, 1);
    expect(speedAt(1).v).toBeCloseTo(PLAYER.runSpeed, 1);
    expect([speedAt(0.4).noise, speedAt(0.8).noise, speedAt(1).noise]).toEqual([1, 4, 8]);
  });

  it('never ends up inside something solid, up a cliff or in deep water', () => {
    for (let seed = 0; seed < 40; seed++) {
      const sim = newGame({ seed, peaceful: true });
      const next = scriptedInputs(seed);
      const p = sim.state.player;
      let from = heightAt(sim.area, Math.floor(p.x), Math.floor(p.y));
      for (let i = 0; i < 3000; i++) {
        // Nothing is gathered, so every obstacle stays where it is.
        sim.step({ ...next(), action: false });
        const h = heightAt(sim.area, Math.floor(p.x), Math.floor(p.y));
        expect(Math.abs(h - from)).toBeLessThanOrEqual(2);
        expect(groundAt(sim.area, p.x, p.y)).not.toBe(G.deep);
        expect(canStand(sim, sim.area, p.x, p.y, PLAYER.radius, h)).toBe(true);
        expect(obstacleDepth(sim, sim.area, p.x, p.y, PLAYER.radius)).toBeLessThan(0.01);
        expect(Math.hypot(p.x - p.prevX, p.y - p.prevY)).toBeLessThan(0.6);
        from = h;
      }
    }
  });

  it('can always walk away from wherever it stops', () => {
    for (let seed = 0; seed < 25; seed++) {
      const sim = newGame({ seed, peaceful: true });
      const next = scriptedInputs(seed * 7);
      const p = sim.state.player;
      for (let i = 0; i < 900; i++) sim.step(next());
      const x = p.x;
      const y = p.y;
      let best = 0;
      for (let k = 0; k < 8; k++) {
        const copy = new Sim(cloneState(sim.state));
        run(copy, 1.2, { move: { x: Math.cos((k * Math.PI) / 4), y: Math.sin((k * Math.PI) / 4) } });
        best = Math.max(best, Math.hypot(copy.state.player.x - x, copy.state.player.y - y));
      }
      expect(best).toBeGreaterThan(1);
    }
  });

  it('cannot climb the cliff but can use the ramp', () => {
    const climb = (x: number, y: number) => {
      const sim = newGame({ seed: 1, peaceful: true });
      const p = sim.state.player;
      p.x = x;
      p.y = y;
      run(sim, 4, { move: { x: 0, y: -0.8 } });
      return heightAt(sim.area, Math.floor(p.x), Math.floor(p.y));
    };
    const start = heightAt(newGame({ seed: 1 }).area, 23, 21);
    expect(climb(23.5, 21.5)).toBeLessThanOrEqual(start + 1);
    expect(climb(29.5, 22.5)).toBeGreaterThanOrEqual(8);
  });

  it('slides along a tree and along a cliff instead of stopping', () => {
    const sim = newGame({ seed: 1, peaceful: true });
    const p = sim.state.player;
    const tree = sim.area.nodes.find((n) => n.kind === 'pine' && [-1, 0, 1].every((x) => [0, 1, 2].every((y) => sim.paths.open(sim.area, Math.floor(n.x) + x, Math.floor(n.y) + y) || (x === 0 && y === 0))))!;
    p.x = tree.x - 0.15;
    p.y = tree.y + 1.5;
    const y = p.y;
    run(sim, 1.6, { move: { x: 0, y: -0.8 } });
    expect(p.x).toBeLessThan(tree.x - 0.4);
    expect(p.y).toBeLessThan(y - 1);

    // West face of the terrace, pushed diagonally into it.
    p.x = 20.5;
    p.y = 12.5;
    const from = p.y;
    run(sim, 0.6, { move: { x: 0.56, y: 0.56 } });
    expect(p.x).toBeLessThan(20.75);
    expect(p.y - from).toBeGreaterThan(0.8);
  });

  it('comes to rest when pushed into a gap instead of shaking', () => {
    const reversals = (sim: Sim, ticks: number, next: () => Partial<Input>) => {
      const p = sim.state.player;
      let n = 0;
      let dx = 0;
      let dy = 0;
      for (let i = 0; i < ticks; i++) {
        run(sim, DT, next());
        const mx = p.x - p.prevX;
        const my = p.y - p.prevY;
        if (mx * dx + my * dy < -1e-5) n++;
        dx = mx;
        dy = my;
      }
      return n;
    };
    const sim = newGame({ seed: 1, peaceful: true });
    Object.assign(sim.state.player, { x: 37.2, y: 24.88 });
    expect(reversals(sim, 150, () => ({ move: { x: -0.8845, y: 0.4666 } }))).toBeLessThan(3);

    // Every pair of close trees on the map, pushed into from eight sides.
    const { area } = sim;
    const solid = area.nodes.filter((n) => ['pine', 'birch', 'boulder', 'crate'].includes(n.kind));
    let tried = 0;
    for (const a of solid) {
      for (const b of solid) {
        const gap = Math.hypot(a.x - b.x, a.y - b.y);
        if (a.tile >= b.tile || gap > 1.4) continue;
        for (let k = 0; k < 8; k++) {
          const ang = (k * Math.PI) / 4;
          const at = { x: (a.x + b.x) / 2 - Math.cos(ang) * 1.3, y: (a.y + b.y) / 2 - Math.sin(ang) * 1.3 };
          const h = heightAt(area, Math.floor(at.x), Math.floor(at.y));
          if (!canStand(sim, area, at.x, at.y, PLAYER.radius, h) || obstacleDepth(sim, area, at.x, at.y, PLAYER.radius) > 0) continue;
          Object.assign(sim.state.player, { ...at, vx: 0, vy: 0 });
          tried++;
          expect(reversals(sim, 45, () => ({ move: { x: Math.cos(ang + 0.2) * 0.8, y: Math.sin(ang + 0.2) * 0.8 } }))).toBeLessThan(4);
        }
      }
    }
    expect(tried).toBeGreaterThan(50);
  });

  it('never lets a tree or boulder grow back around someone', () => {
    const sim = newGame({ seed: 1, peaceful: true });
    const p = sim.state.player;
    for (const n of sim.area.nodes.filter((x) => x.kind === 'boulder' || x.kind === 'pine').slice(0, 40)) {
      sim.nodeChange('test', n.tile).back = sim.state.tick;
      Object.assign(p, { x: n.x, y: n.y, vx: 0, vy: 0 });
      run(sim, 2.5);
      expect(sim.nodeOn(sim.area, n.tile)).toBeNull();
      Object.assign(p, sim.area.spawn);
      run(sim, 1.1);
      expect(sim.nodeOn(sim.area, n.tile)).not.toBeNull();
    }
  });

  it('wades slower than it walks', () => {
    const sim = newGame({ seed: 1, peaceful: true });
    const p = sim.state.player;
    const { area } = sim;
    let at = -1;
    for (let i = 0; i < area.ground.length && at < 0; i++) if ([0, 1, 2, 3, 4].every((k) => area.ground[i + k] === G.shallow && area.nodeAt[i + k]! < 0 && area.ground[i + k - area.w] !== G.deep && area.ground[i + k + area.w] !== G.deep)) at = i;
    p.x = (at % area.w) + 0.5;
    p.y = Math.floor(at / area.w) + 0.5;
    run(sim, 0.4, { move: { x: 0.8, y: 0 } });
    const x = p.x;
    run(sim, 0.3, { move: { x: 0.8, y: 0 } });
    expect((p.x - x) / 0.3).toBeCloseTo(PLAYER.walkSpeed * PLAYER.wadeFactor, 1);
  });

  it('dodges the set distance, costs stamina and has a cooldown', () => {
    const sim = newGame({ seed: 1, peaceful: true });
    const p = sim.state.player;
    const x = p.x;
    sim.step({ move: { x: 1, y: 0 }, action: false, dodge: true, quick: false, commands: [] });
    expect(p.dodge).not.toBeNull();
    expect(p.stamina).toBeCloseTo(PLAYER.maxStamina - STAMINA.dodge, 5);
    let ticks = 1;
    for (; p.dodge && ticks < 30; ticks++) run(sim, DT);
    expect(ticks).toBe(Math.ceil(DODGE.time / DT));
    expect(p.x - x).toBeCloseTo(DODGE.distance, 1);
    run(sim, DT, { dodge: true });
    expect(p.dodge).toBeNull();
    run(sim, DODGE.cooldown);
    run(sim, DT, { dodge: true });
    expect(p.dodge).not.toBeNull();
  });

  it('cannot be hurt in the first part of a dodge, and can after it', () => {
    const hitAt = (t: number) => {
      const sim = newGame({ seed: 1, peaceful: true });
      run(sim, DT, { dodge: true, move: { x: 1, y: 0 } });
      sim.state.player.dodge!.t = t;
      return hurtPlayer(sim, 10, 1, 0);
    };
    expect(hitAt(0.02)).toBe(false);
    expect(hitAt(DODGE.invulnerable - 0.01)).toBe(false);
    expect(hitAt(DODGE.invulnerable + 0.01)).toBe(true);
  });
});
