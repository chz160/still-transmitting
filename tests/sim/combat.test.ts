import { describe, expect, it } from 'vitest';
import { KEPT } from '../../src/data/enemies.ts';
import { ITEMS, type ItemId } from '../../src/data/items.ts';
import { COMBAT, KEPT_AI } from '../../src/data/tuning.ts';
import { newGame } from '../../src/sim/newGame.ts';
import { add } from '../../src/sim/pack.ts';
import { Sim } from '../../src/sim/sim.ts';
import { hurtKept, spawnKept } from '../../src/sim/systems/kept.ts';
import { canDodge } from '../../src/sim/systems/player.ts';
import type { Input, Kept } from '../../src/sim/types.ts';
import { G, groundAt, heightAt } from '../../src/sim/world/area.ts';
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
      // By day it watches for up to 70 s first.
      expect(until(sim, 75, (s) => s.state.kept[0]!.mode === 'circle')).toBeGreaterThan(0);
      for (let i = 0; i < 30 * 40; i++) {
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

/** Watchers around a player on level ground: the spawn is clear for 3 m around. */
function arena(seed: number, weapon: ItemId | null, ...at: [number, number][]): { sim: Sim; foes: Kept[] } {
  const sim = newGame({ seed, peaceful: true });
  const p = sim.state.player;
  if (weapon) add(p.pack, 14, weapon, 1);
  p.weapon = weapon;
  return { sim, foes: at.map(([x, y]) => spawnKept(sim, 'watcher', p.x + x, p.y + y)) };
}

type Player = (sim: Sim, k: Kept, d: number) => Partial<Input>;

const holdsAttack: Player = () => ({ action: true });

/** Waits, sidesteps a quarter of a second after the arm goes up, then steps in and hits back. */
const readsTheArm: Player = (sim, k, d) => {
  const p = sim.state.player;
  const ux = (k.x - p.x) / d;
  const uy = (k.y - p.y) / d;
  if (k.mode === 'strike' && k.t > 0.25 && p.dodgeCd === 0) return { dodge: true, move: { x: -uy, y: ux } };
  if (k.mode === 'recover' && k.t > 0.1) return { move: { x: ux * 0.9, y: uy * 0.9 }, action: d < 2.6 };
  return {};
};

/** Plays the first fight on the test island, from the moment it starts to a win or a loss. */
function firstFight(seed: number, weapon: ItemId | null, play: Player) {
  const sim = newGame({ seed });
  const p = sim.state.player;
  if (weapon) add(p.pack, 14, weapon, 1);
  p.weapon = weapon;
  const k = sim.state.kept[0]!;
  until(sim, 60, () => k.mode === 'circle');
  const seconds = until(sim, 120, (s) => k.mode === 'flee' || k.mode === 'down' || s.state.player.defeated, () => play(sim, k, Math.hypot(k.x - p.x, k.y - p.y)));
  return { won: !p.defeated && seconds >= 0, seconds, lost: 100 - p.hp };
}

const mean = (v: number[]) => v.reduce((a, b) => a + b, 0) / v.length;
const SEEDS = Array.from({ length: 12 }, (_, i) => i + 1);

describe('the duel', () => {
  it.each(['stoneAxe', 'club'] as const)('rewards reading the raised arm and makes mashing costly, with a %s', (weapon) => {
    const read = SEEDS.map((s) => firstFight(s, weapon, readsTheArm));
    const mash = SEEDS.map((s) => firstFight(s, weapon, holdsAttack));
    expect(read.every((f) => f.won)).toBe(true);
    expect(mean(read.map((f) => f.lost))).toBeLessThan(5);
    expect(mean(mash.map((f) => f.lost))).toBeGreaterThan(25);
    // Long enough to be a duel, short enough not to drag.
    for (const list of [read, mash]) {
      expect(mean(list.map((f) => f.seconds))).toBeGreaterThan(11);
      expect(mean(list.map((f) => f.seconds))).toBeLessThan(40);
    }
  });

  it('costs a masher with bare hands most of their health', () => {
    const fights = SEEDS.map((s) => firstFight(s, null, holdsAttack));
    expect(mean(fights.map((f) => f.lost))).toBeGreaterThan(60);
  });

  it.each<[string, [number, number], [number, number][]]>([
    ['the nearer of two when neither is much more in front', [-1.3, 0], [[0, 1.9]]],
    ['one much nearer rather than one a little more in front', [-1, -0.4], [[0, 1.9]]],
    ['one in front rather than a nearer one behind', [0, 1.9], [[0, -1]]],
    ['one behind when nobody else is in reach', [0, -1], []],
  ])('aims at %s', (_name, target, others) => {
    const { sim, foes } = arena(1, 'club', target, ...others);
    sim.state.player.facing = Math.PI / 2 + (target[0] ? 0.6 : 0);
    for (const k of foes) Object.assign(k, { mode: 'recover', until: 9 });
    until(sim, 1, (s) => s.events.some((e) => e.type === 'keptHit'), () => ({ action: true }));
    expect(foes[0]!.hp).toBeLessThan(45);
    for (const k of foes.slice(1)) expect(k.hp).toBe(45);
  });

  // A bow without arrows is held, but the blow comes from the fists.
  it.each(['club', 'bow'] as const)('hops back from most swings, takes no damage, and punishes the miss at once, with a %s in the hand', (weapon) => {
    let hops = 0;
    for (let seed = 1; seed <= 60; seed++) {
      const { sim, foes } = arena(seed, weapon, [weapon === 'bow' ? 1.6 : 2.6, 0]);
      const k = foes[0]!;
      k.mode = 'charge';
      k.until = 9;
      run(sim, 1 / 30, { action: true });
      if ((k as Kept).mode !== 'evade') continue;
      hops++;
      expect(until(sim, 0.8, () => k.mode === 'strike')).toBeGreaterThan(0);
      expect(k.hp).toBe(45);
    }
    expect(hops).toBeGreaterThan(60 * 0.7);
    expect(hops).toBeLessThan(60);
  });

  it('is not stopped by hits once its arm is up, but is open afterwards', () => {
    const hit = (mode: Kept['mode']) => {
      const { sim, foes } = arena(1, null, [1.5, 0]);
      const k = foes[0]!;
      k.mode = mode;
      const x = k.x;
      hurtKept(sim, k, 10, 1, 0);
      return { dealt: 45 - k.hp, mode: k.mode, pushed: k.x - x };
    };
    expect(hit('circle')).toMatchObject({ dealt: 10, mode: 'stagger' });
    expect(hit('circle').pushed).toBeCloseTo(KEPT.watcher.knock, 1);
    expect(hit('strike')).toMatchObject({ dealt: 10 * COMBAT.graze, mode: 'strike' });
    expect(hit('recover')).toMatchObject({ dealt: 10 * COMBAT.openBonus, mode: 'stagger' });
  });

  it('hurts more when it catches the player in the middle of a swing, and knocks them back', () => {
    const struck = (swinging: boolean) => {
      const { sim, foes } = arena(1, 'club', [1.4, 0]);
      const k = foes[0]!;
      k.mode = 'strike';
      k.facing = Math.PI;
      const x = sim.state.player.x;
      until(sim, 1, (s) => s.events.some((e) => e.type === 'playerHurt'), () => ({ action: swinging && k.t > 0.3 }));
      return { lost: 100 - sim.state.player.hp, pushed: x - sim.state.player.x };
    };
    expect(struck(false).lost).toBe(9);
    expect(struck(false).pushed).toBeGreaterThan(0.3);
    expect(struck(true).lost).toBe(9 * COMBAT.openBonus);
  });

  it('breaks away after being hit, so neither side can be stunned for ever', () => {
    let blows = 0;
    for (const seed of SEEDS) {
      const { sim, foes } = arena(seed, 'machete', [1.5, 0]);
      const k = foes[0]!;
      k.hp = 9999;
      const stuns: number[] = [];
      const hurts: number[] = [];
      for (let i = 0; i < 30 * 30; i++) {
        sim.state.player.hp = 100;
        run(sim, 1 / 30, { action: true });
        if (k.mode === 'stagger' && k.t === 0) stuns.push(i / 30);
        if (sim.events.some((e) => e.type === 'playerHurt')) hurts.push(i / 30);
      }
      for (let i = 1; i < stuns.length; i++) expect(stuns[i]! - stuns[i - 1]!).toBeGreaterThan(0.8);
      for (let i = 1; i < hurts.length; i++) expect(hurts[i]! - hurts[i - 1]!).toBeGreaterThan(0.8);
      expect(hurts.length).toBeGreaterThan(1);
      blows += hurts.length;
    }
    // Even against the fastest weapon it gets a blow in at least every ten seconds.
    expect(blows / SEEDS.length).toBeGreaterThan(3);
  });

  it.each([['to the left', 0, -1], ['to the right', 0, 1], ['straight back', -1, 0], ['with no direction held', 0, 0]])('lets a dodge %s avoid the blow at any moment of the wind-up after a quick reaction', (_name, x, y) => {
    for (const at of [0.15, 0.25, 0.35, 0.45]) {
      const { sim, foes } = arena(2, null, [1.9, 0]);
      const k = foes[0]!;
      k.mode = 'strike';
      k.facing = Math.PI;
      until(sim, 1, (s) => s.events.some((e) => e.type === 'keptStrike'), () => ({ dodge: k.mode === 'strike' && k.t > at, move: { x, y } }));
      expect(sim.state.player.hp, `dodge at ${at}`).toBe(100);
    }
  });

  it('lets a walk to the side avoid the blow, because it stops turning halfway through the wind-up', () => {
    for (const d of [1.6, 1.9]) {
      for (const at of [0.2, 0.25, 0.3]) {
        for (const y of [-0.8, 0.8]) {
          const { sim, foes } = arena(2, null, [d, 0]);
          const k = foes[0]!;
          k.mode = 'strike';
          k.facing = Math.PI;
          until(sim, 1, (s) => s.events.some((e) => e.type === 'keptStrike'), () => (k.t >= at ? { move: { x: 0, y } } : {}));
          expect(sim.state.player.hp, `from ${d} m, walking at ${at} s`).toBe(100);
        }
      }
    }
  });

  it('knows beforehand whether a dodge would start, all through a fight', () => {
    const seen = { ready: 0, not: 0 };
    for (const seed of SEEDS) {
      const { sim, foes } = arena(seed, null, [2, 0]);
      const p = sim.state.player;
      foes[0]!.mode = 'charge';
      for (let i = 0; i < 30 * 20 && !p.defeated; i++) {
        // Dodges now and then as well as mashing, so that both the cooldown and empty stamina come up.
        run(sim, 1 / 30, { action: true, dodge: i % 70 === 0 });
        const ready = canDodge(p);
        const copy = new Sim(structuredClone(sim.state));
        run(copy, 1 / 30, { dodge: true });
        const started = copy.events.some((e) => e.type === 'dodge');
        if (ready) expect(started || p.defeated).toBe(true);
        // One tick of rest may be all that was missing.
        else if (p.dodge || p.dodgeCd > 0.04 || p.stamina < 0.4) expect(started).toBe(false);
        seen[ready ? 'ready' : 'not']++;
      }
    }
    expect(seen.ready).toBeGreaterThan(100);
    expect(seen.not).toBeGreaterThan(100);
  });

  it('never lets more than two attack at once', () => {
    const { sim, foes } = arena(4, null, [0, -9], [3, -9], [-3, -9], [0, -11], [5, -8]);
    for (const k of foes) k.bold = 99;
    let most = 0;
    for (let i = 0; i < 30 * 40; i++) {
      sim.state.player.hp = 100;
      run(sim, 1 / 30);
      most = Math.max(most, foes.filter((k) => k.mode === 'charge' || k.mode === 'strike').length);
    }
    expect(most).toBe(2);
  });
});

describe('where blows cannot reach', () => {
  /** Puts the two either side of something and lets each strike the other. */
  const exchange = (sim: Sim, px: number, py: number, kx: number, ky: number) => {
    const p = sim.state.player;
    Object.assign(p, { x: px, y: py, weapon: 'spear', facing: Math.atan2(ky - py, kx - px) });
    add(p.pack, 14, 'spear', 1);
    const k = spawnKept(sim, 'watcher', kx, ky);
    k.mode = 'strike';
    k.facing = p.facing + Math.PI;
    k.until = 9;
    until(sim, 1.5, (s) => s.events.some((e) => e.type === 'keptStrike'));
    const lost = 100 - p.hp;
    Object.assign(p, { x: px, y: py, facing: Math.atan2(ky - py, kx - px), act: { kind: 'attack', t: 0, dur: 0.6, done: false, weapon: 'spear' } });
    Object.assign(k, { x: kx, y: ky, mode: 'recover', t: 0, until: 9 });
    run(sim, 0.5);
    return { lost, dealt: 45 - k.hp };
  };

  it('lands on open ground', () => {
    const sim = newGame({ seed: 1, peaceful: true });
    const { x, y } = sim.state.player;
    const r = exchange(sim, x, y, x + 1.6, y);
    expect(r.lost).toBeGreaterThan(0);
    expect(r.dealt).toBeGreaterThan(0);
  });

  it('is stopped by a cliff', () => {
    const sim = newGame({ seed: 1, peaceful: true });
    // The west face of the terrace.
    expect(heightAt(sim.area, 21, 12) - heightAt(sim.area, 20, 12)).toBeGreaterThan(2);
    expect(exchange(sim, 20.3, 12.5, 21.7, 12.5)).toEqual({ lost: 0, dealt: 0 });
  });

  it('is stopped by a tree trunk', () => {
    const sim = newGame({ seed: 1, peaceful: true });
    const a = sim.area;
    const flat = (n: { x: number; y: number }) => [-1, 1].every((o) => sim.paths.open(a, Math.floor(n.x) + o, Math.floor(n.y)) && heightAt(a, Math.floor(n.x) + o, Math.floor(n.y)) === heightAt(a, Math.floor(n.x), Math.floor(n.y)));
    const tree = a.nodes.find((n) => n.kind === 'pine' && flat(n))!;
    expect(exchange(sim, tree.x - 0.8, tree.y, tree.x + 0.8, tree.y)).toEqual({ lost: 0, dealt: 0 });
  });
});

describe('how the Watcher moves', () => {
  it('leaves for good after being chased for about six seconds', () => {
    for (const seed of [1, 2, 3]) {
      const sim = newGame({ seed });
      const k = sim.state.kept[0]!;
      const p = sim.state.player;
      let chased = 0;
      let left = false;
      until(sim, 90, (s) => !s.state.kept.includes(k), () => {
        left ||= k.mode === 'flee';
        if (left) return {};
        if (k.mode === 'retreat') chased += 1 / 30;
        const way = sim.paths.find(sim.area, p, k, { near: 1 });
        const to = way?.[1] ?? way?.[0] ?? k;
        const d = Math.hypot(to.x - p.x, to.y - p.y) || 1;
        return { move: { x: ((to.x - p.x) / d) * 0.8, y: ((to.y - p.y) / d) * 0.8 } };
      });
      expect(chased).toBeGreaterThan(5.5);
      expect(chased).toBeLessThan(9);
      expect(sim.state.kept).not.toContain(k);
      expect(p.hp).toBe(100);
      // Whoever comes next starts out of sight.
      for (const o of sim.state.kept) expect(Math.hypot(o.x - p.x, o.y - p.y)).toBeGreaterThan(KEPT_AI.watchMax);
    }
  });

  it('holds still while stared at, and shifts when the player looks away', () => {
    const moved = (facing: number) => {
      const { sim, foes } = arena(3, null, [0, -(KEPT_AI.watchMin + KEPT_AI.watchMax) / 2]);
      const k = foes[0]!;
      k.until = 99;
      let sum = 0;
      for (let i = 0; i < 30 * 12; i++) {
        sim.state.player.facing = facing;
        run(sim, 1 / 30);
        sum += Math.hypot(k.x - k.prevX, k.y - k.prevY);
      }
      return sum;
    };
    expect(moved(-Math.PI / 2)).toBeLessThan(0.5);
    expect(moved(Math.PI / 2)).toBeGreaterThan(2);
  });

  it('turns and fights when it is wounded with nowhere to run', () => {
    const { sim, foes } = arena(1, null, [2, 0]);
    const k = foes[0]!;
    k.mode = 'flee';
    sim.paths.find = () => null;
    until(sim, 3, () => k.mode === 'charge');
    expect(k.mode).toBe('charge');
  });

  it('never watches for ever, dithers, wades beside dry land, or searches for a route every tick', () => {
    let ticks = 0;
    let wet = 0;
    let turns = 0;
    let searches = 0;
    let blows = 0;
    // Many, because how often it steps into the water is up to chance: over 12 games it is anything from 4 to 6%.
    for (let seed = 1; seed <= 60; seed++) {
      const sim = newGame({ seed });
      const p = sim.state.player;
      const k = sim.state.kept[0]!;
      const find = sim.paths.find.bind(sim.paths);
      sim.paths.find = (...a) => (searches++, find(...a));
      const started = until(sim, 75, () => k.mode === 'circle');
      expect(started).toBeGreaterThan(10);
      let was: number | null = null;
      for (let i = 0; i < 30 * 40; i++, ticks++) {
        p.hp = 100;
        // Wanders in a slow circle through grass, trees and beach.
        run(sim, 1 / 30, { move: { x: Math.cos(i / 90) * 0.7, y: Math.sin(i / 90) * 0.7 } });
        if (groundAt(sim.area, k.x, k.y) === G.shallow && groundAt(sim.area, p.x, p.y) !== G.shallow) wet++;
        if (sim.events.some((e) => e.type === 'keptStrike')) blows++;
        const step = Math.hypot(k.x - k.prevX, k.y - k.prevY);
        // A new mode may turn it round, after a moment to change its stride. Within one it should keep going.
        if (k.t < 0.7) was = null;
        if (step < 0.02 || k.t < 0.7) continue;
        const dir = Math.atan2(k.y - k.prevY, k.x - k.prevX);
        if (was !== null && Math.cos(dir - was) < -0.3) turns++;
        was = dir;
      }
    }
    const minutes = ticks / 1800;
    expect(turns / minutes).toBeLessThan(2.5);
    expect(wet / ticks).toBeLessThan(0.05);
    // The time before the fight adds searches too, so this is on the strict side.
    expect(searches / (minutes * 60)).toBeLessThan(2);
    expect(blows / minutes).toBeGreaterThan(5);
  });

  it('comes round by the ramp to a player on top of the cliff', () => {
    for (const seed of SEEDS) {
      const sim = newGame({ seed, peaceful: true });
      Object.assign(sim.state.player, { x: 24.5, y: 17.5 });
      const k = spawnKept(sim, 'watcher', 24.5, 25);
      k.bold = 99;
      expect(until(sim, 40, (s) => s.state.player.hp < 100), `seed ${seed}`).toBeGreaterThan(0);
    }
  });
});

describe('the bow', () => {
  it('leads a Watcher that is circling', () => {
    let shots = 0;
    let hits = 0;
    for (const seed of SEEDS) {
      const { sim, foes } = arena(seed, 'bow', [5, 0]);
      add(sim.state.player.pack, 14, 'arrow', 10);
      const k = foes[0]!;
      k.mode = 'circle';
      k.until = 99;
      for (let i = 0; i < 30 * 5; i++) {
        k.hp = 45;
        run(sim, 1 / 30, { action: true });
        shots += sim.events.filter((e) => e.type === 'shoot').length;
        hits += sim.events.filter((e) => e.type === 'keptHit').length;
      }
    }
    expect(shots).toBeGreaterThan(30);
    expect(hits / shots).toBeGreaterThan(0.75);
    expect(ITEMS.bow.tool!.ranged).toBe(true);
  });
});
