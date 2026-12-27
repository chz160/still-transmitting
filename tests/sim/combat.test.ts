import { describe, expect, it } from 'vitest';
import { KEPT } from '../../src/data/enemies.ts';
import { KEPT_AI } from '../../src/data/tuning.ts';
import { newGame } from '../../src/sim/newGame.ts';
import { add } from '../../src/sim/pack.ts';
import type { Sim } from '../../src/sim/sim.ts';
import { spawnKept } from '../../src/sim/systems/kept.ts';
import { run, until } from '../helpers/inputs.ts';

const away = (sim: Sim) => Math.hypot(sim.state.kept[0]!.x - sim.state.player.x, sim.state.kept[0]!.y - sim.state.player.y);

/** A Watcher mid-strike right next to the player. */
function duel(seed = 1): Sim {
  const sim = newGame({ seed, peaceful: true });
  const p = sim.state.player;
  const k = spawnKept(sim, 'watcher', p.x + 1.2, p.y);
  k.mode = 'charge';
  k.until = 5;
  return sim;
}

describe('the first Watcher', () => {
  it('gives every attack a wind-up of at least 0.45 s', () => {
    for (const def of Object.values(KEPT)) expect(def.windup).toBeGreaterThanOrEqual(0.45);
    const sim = duel();
    until(sim, 2, (s) => s.events.some((e) => e.type === 'keptWindup'));
    expect(until(sim, 2, (s) => s.events.some((e) => e.type === 'keptStrike'))).toBeGreaterThanOrEqual(0.45);
  });

  it('hits a player who stands still, and misses one who dodges the strike', () => {
    const still = duel();
    until(still, 2, (s) => s.events.some((e) => e.type === 'keptStrike'));
    expect(still.state.player.hp).toBeLessThan(100);

    const dodger = duel();
    const k = dodger.state.kept[0]!;
    until(dodger, 2, (s) => s.events.some((e) => e.type === 'keptStrike'), () => ({ dodge: k.mode === 'strike' && k.t > 0.4, move: { x: 0, y: 1 } }));
    expect(dodger.state.player.hp).toBe(100);
  });

  it('watches from a distance, then keeps away when approached', () => {
    const sim = newGame({ seed: 3 });
    until(sim, 30, (s) => away(s) < KEPT_AI.watchMax + 1);
    run(sim, 2);
    expect(sim.state.kept[0]!.mode).toBe('watch');
    expect(away(sim)).toBeGreaterThan(KEPT_AI.retreatAt);
    const s = until(sim, 20, (x) => x.state.kept[0]!.mode === 'retreat', (x) => {
      const k = x.state.kept[0]!;
      const p = x.state.player;
      const d = Math.hypot(k.x - p.x, k.y - p.y);
      return { move: { x: ((k.x - p.x) / d) * 0.8, y: ((k.y - p.y) / d) * 0.8 } };
    });
    expect(s).toBeGreaterThanOrEqual(0);
  });

  it('starts a fight if ignored, circles, and mixes real charges with feints', () => {
    let feints = 0;
    let strikes = 0;
    for (let seed = 0; seed < 10; seed++) {
      const sim = newGame({ seed });
      let was = '';
      for (let i = 0; i < 30 * 60; i++) {
        sim.state.player.hp = 100;
        run(sim, 1 / 30);
        const k = sim.state.kept[0]!;
        if (was === 'charge' && k.mode === 'circle' && k.feint) feints++;
        if (was === 'charge' && k.mode === 'strike') strikes++;
        was = k.mode;
      }
    }
    expect(strikes).toBeGreaterThan(20);
    expect(feints / (feints + strikes)).toBeGreaterThan(0.2);
    expect(feints / (feints + strikes)).toBeLessThan(0.5);
  });

  it('flees when badly hurt', () => {
    const sim = duel();
    const k = sim.state.kept[0]!;
    k.hp = 14;
    add(sim.state.player.pack, 14, 'club', 1);
    until(sim, 4, () => k.mode === 'flee', () => ({ action: k.hp > 12 }));
    expect(k.mode).toBe('flee');
  });

  it('can be beaten with a club, and can beat a player who does nothing', () => {
    const fight = duel();
    add(fight.state.player.pack, 14, 'club', 1);
    fight.state.player.weapon = 'club';
    expect(until(fight, 40, (s) => s.state.kept.length === 0 || ['down', 'flee'].includes(s.state.kept[0]!.mode), () => ({ action: true }))).toBeGreaterThan(0);
    const idle = newGame({ seed: 2 });
    expect(until(idle, 240, (s) => s.state.player.defeated)).toBeGreaterThan(20);
  });
});
