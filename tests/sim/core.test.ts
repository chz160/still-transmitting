import { describe, expect, it } from 'vitest';
import { DODGE, DT, PLAYER, STAMINA } from '../../src/data/tuning.ts';
import { FixedClock } from '../../src/sim/clock.ts';
import { canStand } from '../../src/sim/move.ts';
import { newGame } from '../../src/sim/newGame.ts';
import { cloneState, hashState } from '../../src/sim/save.ts';
import { Sim } from '../../src/sim/sim.ts';
import { G, groundAt, heightAt } from '../../src/sim/world/area.ts';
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
    const hashes = [30, 60, 120].map((fps) => {
      const sim = newGame({ seed: 4 });
      const next = scriptedInputs(8);
      const clock = new FixedClock();
      let ticks = 0;
      for (let f = 0; ticks < 900; f++) for (let n = clock.advance(1 / fps); n > 0 && ticks < 900; n--, ticks++) sim.step(next());
      return hashState(sim.state);
    });
    expect(new Set(hashes).size).toBe(1);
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
    for (let seed = 0; seed < 12; seed++) {
      const sim = newGame({ seed, peaceful: true });
      const next = scriptedInputs(seed);
      const p = sim.state.player;
      let from = heightAt(sim.area, Math.floor(p.x), Math.floor(p.y));
      for (let i = 0; i < 4000; i++) {
        sim.step(next());
        const h = heightAt(sim.area, Math.floor(p.x), Math.floor(p.y));
        expect(Math.abs(h - from)).toBeLessThanOrEqual(2);
        expect(groundAt(sim.area, p.x, p.y)).not.toBe(G.deep);
        expect(canStand(sim, sim.area, p.x, p.y, 0.1, h)).toBe(true);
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

  it('dodges the set distance, costs stamina and has a cooldown', () => {
    const sim = newGame({ seed: 1, peaceful: true });
    const p = sim.state.player;
    const x = p.x;
    sim.step({ move: { x: 1, y: 0 }, action: false, dodge: true, quick: false, commands: [] });
    expect(p.dodge).not.toBeNull();
    expect(p.stamina).toBeCloseTo(PLAYER.maxStamina - STAMINA.dodge, 5);
    for (let i = 0; p.dodge && i < 30; i++) run(sim, DT);
    expect(p.x - x).toBeGreaterThan(DODGE.distance * 0.9);
    expect(p.x - x).toBeLessThan(DODGE.distance * 1.15);
    run(sim, DT, { dodge: true });
    expect(p.dodge).toBeNull();
    run(sim, DODGE.cooldown);
    run(sim, DT, { dodge: true });
    expect(p.dodge).not.toBeNull();
  });
});
