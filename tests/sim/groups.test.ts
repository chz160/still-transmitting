import { describe, expect, it } from 'vitest';
import { KEPT, VISIT_LULL, VISITS, type KeptType } from '../../src/data/enemies.ts';
import { LIGHTS, TIME } from '../../src/data/light.ts';
import { NOISE } from '../../src/data/noise.ts';
import { CALLER, COMBAT, HOLLOW, KEPT_AI, PACK, PLAYER } from '../../src/data/tuning.ts';
import { newGame } from '../../src/sim/newGame.ts';
import { add } from '../../src/sim/pack.ts';
import { Rng } from '../../src/sim/rng.ts';
import { cloneState, hashState } from '../../src/sim/save.ts';
import { Sim } from '../../src/sim/sim.ts';
import { hurtKept, spawnKept } from '../../src/sim/systems/kept.ts';
import { bind } from '../../src/sim/systems/keptGroup.ts';
import { offRing } from '../../src/sim/systems/keptMove.ts';
import { dismantle } from '../../src/sim/systems/build.ts';
import { gapTo, hurtStructure } from '../../src/sim/systems/structures.ts';
import type { Input, Kept, KeptMode } from '../../src/sim/types.ts';
import { raise } from '../helpers/build.ts';
import { bout, fighter } from '../helpers/fighter.ts';
import { run, scriptedInputs, until } from '../helpers/inputs.ts';

const gap = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.hypot(a.x - b.x, a.y - b.y);
/** 0 straight in front of the player, π behind their back. */
const behind = (sim: Sim, k: Kept) => {
  const p = sim.state.player;
  const a = Math.atan2(k.y - p.y, k.x - p.x) - p.facing;
  return Math.abs(Math.atan2(Math.sin(a), Math.cos(a)));
};

/** Kept on open ground around the player, in one group unless told otherwise. North is the open side. */
function meet(seed: number, who: [KeptType, number, number][], { mode = 'circle' as KeptMode | null, raid = false, together = true, weapon = 'stoneAxe' as const } = {}) {
  const sim = newGame({ seed, peaceful: true });
  const p = sim.state.player;
  add(p.pack, 14, weapon, 1);
  p.weapon = weapon;
  p.facing = -Math.PI / 2;
  const foes = who.map(([type, x, y]) => spawnKept(sim, type, p.x + x, p.y + y));
  if (mode) for (const k of foes) if (!KEPT[k.type].blind) Object.assign(k, { mode, until: 3 });
  if (together && foes.length > 1) bind(sim, foes, raid);
  return { sim, p, foes };
}
/** Dark, and at a moment when no visit is due for a while. */
const night = (sim: Sim) => (sim.state.tick = Math.round((VISITS[2]!.at + 1 - TIME.start) * 30));
const kill = (sim: Sim, k: Kept) => hurtKept(sim, k, 999, 0, -1);
/** Downs one without leaving it to chance. */
function fell(sim: Sim, k: Kept): void {
  const { chance } = sim.rng;
  sim.rng.chance = () => true;
  kill(sim, k);
  sim.rng.chance = chance;
}

describe('a group', () => {
  it('surrounds the player, attacks at most two at a time, and never lands two blows too close together to dodge both', () => {
    let charges = 0;
    let fakes = 0;
    let closest = Infinity;
    let most = 0;
    let back = 0;
    let ring = 0;
    let onRing = 0;
    let spread = 0;
    let looks = 0;
    for (let seed = 0; seed < 40; seed++) {
      const { sim, p, foes } = meet(seed, [['watcher', -2, -5], ['watcher', 0, -5], ['watcher', 2, -5], ['watcher', 0, -7]]);
      let last = -Infinity;
      for (let i = 0; i < 30 * 40; i++) {
        p.hp = 100;
        run(sim, 1 / 30);
        most = Math.max(most, foes.filter((k) => k.mode === 'charge' || k.mode === 'strike' || k.mode === 'sweep').length);
        for (const e of sim.events) {
          if (e.type === 'keptCharge') {
            charges++;
            if (foes.find((k) => k.id === e.id)!.feint) fakes++;
          }
          if (e.type !== 'keptStrike') continue;
          closest = Math.min(closest, (sim.state.tick - last) / 30);
          last = sim.state.tick;
        }
        // They start in front of the player, who does not turn.
        if (i < 30 * 8 || i % 15) continue;
        const waiting = foes.filter((k) => k.mode === 'circle' && k.t > 1.5);
        for (const k of waiting) {
          ring++;
          if (behind(sim, k) > Math.PI / 2) back++;
          if (gap(k, p) > KEPT_AI.circleMin - 0.7 && gap(k, p) < KEPT_AI.circleMax + 1) onRing++;
        }
        for (const k of waiting) for (const o of waiting) if (k.id < o.id) {
          looks++;
          if (gap(k, o) > 1.5) spread++;
        }
      }
    }
    console.log(`${charges} charges, ${((100 * fakes) / charges).toFixed(0)}% fakes; ${closest.toFixed(2)} s between blows; ${((100 * back) / ring).toFixed(0)}% of waiting behind the player, ${((100 * onRing) / ring).toFixed(0)}% on the ring, ${((100 * spread) / looks).toFixed(0)}% of pairs apart`);
    expect(most).toBe(KEPT_AI.maxAttackers);
    expect(closest).toBeGreaterThan(0.85);
    expect(charges).toBeGreaterThan(400);
    expect(fakes / charges).toBeGreaterThan(0.3);
    expect(fakes / charges).toBeLessThan(0.4);
    expect(back / ring).toBeGreaterThan(0.7);
    expect(onRing / ring).toBeGreaterThan(0.85);
    expect(spread / looks).toBeGreaterThan(0.85);
  });

  it('joins in together when one of them begins, and leaves a stranger out of it', () => {
    const { sim, foes } = meet(1, [['watcher', -2, -8], ['watcher', 2, -8]], { mode: null });
    const other = spawnKept(sim, 'watcher', sim.state.player.x + 5, sim.state.player.y - 7);
    for (const k of [...foes, other]) k.until = 99;
    foes[0]!.bold = 100;
    run(sim, 1 / 30);
    expect(foes.map((k) => k.mode)).toEqual(['circle', 'circle']);
    expect(other.mode).toBe('watch');
  });

  it.each<[string, [KeptType, number, number][], number[], boolean]>([
    ['half of them are down', [['watcher', 0, -5], ['watcher', 2, -5], ['watcher', -2, -5], ['watcher', 0, -6]], [0, 1], true],
    ['one of four is down', [['watcher', 0, -5], ['watcher', 2, -5], ['watcher', -2, -5], ['watcher', 0, -6]], [0], false],
    ['the Breaker is down', [['breaker', 0, -5], ['watcher', 2, -5], ['watcher', -2, -5], ['watcher', 0, -6]], [0], true],
    ['the Caller is down', [['caller', 0, -7], ['watcher', 2, -5], ['watcher', -2, -5], ['watcher', 0, -6]], [0], true],
  ])('loses its nerve or not when %s', (_name, who, down, runs) => {
    const { sim, foes } = meet(3, who);
    for (const i of down) kill(sim, foes[i]!);
    const broke = sim.events.some((e) => e.type === 'keptBreak');
    run(sim, 0.1);
    const left = foes.filter((_, i) => !down.includes(i));
    expect(broke).toBe(runs);
    if (runs) {
      for (const k of left) expect(['flee', 'fetch', 'drag']).toContain(k.mode);
      run(sim, 25);
      // Gone, not only out of reach.
      expect(sim.state.kept.filter((k) => left.includes(k))).toEqual([]);
      expect(sim.state.groups).toEqual({});
    } else for (const k of left) expect(k.mode).not.toBe('flee');
  });

  it('lets a wounded one fall back while the others go on', () => {
    for (const type of ['watcher', 'breaker', 'caller'] as const) {
      const { sim, foes } = meet(2, [['watcher', 2, -4], ['watcher', -2, -4], ['watcher', 0, -5], [type, 0, -4]]);
      const k = foes[3]!;
      hurtKept(sim, k, KEPT[type].hp * 0.75, 0, -1);
      expect(until(sim, 2, () => k.mode === 'flee'), type).toBeGreaterThanOrEqual(0);
      const from = gap(k, sim.state.player);
      run(sim, 2);
      expect(gap(k, sim.state.player), type).toBeGreaterThan(from + 2);
      expect(foes.slice(0, 3).some((o) => o.mode === 'flee')).toBe(false);
    }
  });

  it('goes on exactly the same after a reload in the middle of a fight', () => {
    const { sim, foes } = meet(5, [['caller', 0, -7], ['breaker', 2, -5], ['watcher', -2, -5], ['watcher', 0, -6]]);
    const play = scriptedInputs(5);
    run(sim, 6, play);
    fell(sim, foes[2]!);
    run(sim, 1);
    const copy = new Sim(cloneState(sim.state));
    for (let i = 0; i < 30 * 20; i++) {
      const input = play();
      run(sim, 1 / 30, input);
      run(copy, 1 / 30, input);
    }
    expect(hashState(copy.state)).toBe(hashState(sim.state));
  });
});

describe('one that is down', () => {
  it('is only downed about six times in ten, and only if an ally is near', () => {
    let saved = 0;
    for (let seed = 0; seed < 300; seed++) {
      const { sim, foes } = meet(seed, [['watcher', 0, -3], ['watcher', 3, -5]]);
      kill(sim, foes[0]!);
      expect(foes[0]!.mode).toBe('down');
      if (!foes[0]!.dead) saved++;
      const alone = meet(seed, [['watcher', 0, -3], ['watcher', 0, -3 - PACK.allyRange - 2]]);
      kill(alone.sim, alone.foes[0]!);
      expect(alone.foes[0]!.dead).toBe(true);
    }
    expect(saved / 300).toBeGreaterThan(0.5);
    expect(saved / 300).toBeLessThan(0.7);
  });

  it('is dragged out of sight by an ally, a Caller rather than anyone else', () => {
    for (let seed = 0; seed < 10; seed++) {
      const { sim, p, foes } = meet(seed, [['watcher', 0, -5], ['watcher', 2, -6], ['caller', -4, -7], ['watcher', 4, -5]]);
      const [victim, , caller] = foes as [Kept, Kept, Kept];
      fell(sim, victim);
      let dragged = 0;
      let taken = -1;
      let last = { x: victim.x, y: victim.y };
      for (let i = 0; i < 30 * 40 && taken < 0; i++) {
        p.hp = 100;
        run(sim, 1 / 30);
        // One pair of hands is enough. The rest go on fighting.
        expect(foes.filter((k) => k.mode === 'fetch' || k.mode === 'drag').length).toBeLessThanOrEqual(1);
        if (caller.mode === 'drag') {
          dragged += gap(victim, last);
          expect(gap(victim, caller)).toBeLessThan(PACK.haul + 0.7);
        }
        last = { x: victim.x, y: victim.y };
        if (!sim.state.kept.includes(victim)) taken = i / 30;
      }
      expect(taken, `seed ${seed}`).toBeGreaterThan(1);
      // Pulled along the ground the whole way, not taken from where it lay.
      expect(dragged, `seed ${seed}`).toBeGreaterThan(2);
      expect(gap(last, p)).toBeGreaterThan(PACK.dragToHidden - PACK.haul - 0.5);
      expect(sim.state.kept).toContain(caller);
    }
  });

  it('lies there for ten seconds if nobody can come, because the player stands over it', () => {
    const { sim, p, foes } = meet(1, [['watcher', 0, -1.4], ['watcher', 0, -6], ['watcher', 3, -6]], { mode: 'watch' });
    const [victim] = foes as [Kept];
    for (const k of foes) k.until = 999;
    fell(sim, victim);
    let seconds = 0;
    until(sim, 20, () => {
      p.hp = 100;
      seconds += 1 / 30;
      expect(foes.slice(1).some((k) => k.mode === 'drag')).toBe(false);
      return victim.dead;
    });
    expect(seconds).toBeGreaterThan(PACK.downTime - 0.2);
    expect(seconds).toBeLessThan(PACK.downTime + 0.2);
  });

  it('is dropped when the one that drags it is hit', () => {
    const { sim, foes } = meet(4, [['watcher', 0, -5], ['watcher', 1, -6], ['watcher', 4, -5], ['watcher', -4, -5]]);
    fell(sim, foes[0]!);
    until(sim, 10, () => foes.some((k) => k.mode === 'drag'));
    const k = foes.find((o) => o.mode === 'drag')!;
    hurtKept(sim, k, 5, 0, -1);
    expect(k.mode).toBe('stagger');
    const at = { x: foes[0]!.x, y: foes[0]!.y };
    run(sim, 0.3);
    expect(gap(foes[0]!, at)).toBe(0);
  });

  it('can be finished with a new press, but not by a thumb that is still down from the fight', () => {
    const start = () => {
      const { sim, foes } = meet(1, [['watcher', 0, -1.2], ['watcher', 0, -9], ['watcher', 3, -9]], { mode: 'watch' });
      for (const k of foes) k.until = 999;
      foes[0]!.hp = 1;
      const { chance } = sim.rng;
      sim.rng.chance = () => true;
      foes[0]!.mode = 'recover';
      foes[0]!.until = 9;
      until(sim, 2, () => foes[0]!.mode === 'down', () => ({ action: true }));
      sim.rng.chance = chance;
      return { sim, k: foes[0]! };
    };
    const held = start();
    expect(held.k.dead).toBe(false);
    run(held.sim, 3, { action: true });
    expect(held.k.dead).toBe(false);
    run(held.sim, 0.1);
    expect(until(held.sim, 2, () => held.k.dead, () => ({ action: true }))).toBeGreaterThan(0);
    expect(held.sim.events.some((e) => e.type === 'keptHit' && e.dead)).toBe(true);
  });
});

describe('the Caller', () => {
  it('stays out of the fight while the others are in it, and in the picture', () => {
    let near = 0;
    let n = 0;
    const far: number[] = [];
    for (let seed = 0; seed < 10; seed++) {
      const { sim, p, foes } = meet(seed, [['caller', 0, -8], ['watcher', 2, -5], ['watcher', -2, -5]]);
      run(sim, 30, () => {
        p.hp = 100;
        if (sim.state.tick > 90) {
          n++;
          const d = gap(foes[0]!, p);
          far.push(d);
          if (d < CALLER.backOff - 0.3) near++;
        }
        return {};
      });
      expect(foes[1]!.mode).not.toBe('watch');
    }
    far.sort((a, b) => a - b);
    expect(near / n).toBeLessThan(0.05);
    expect(far[Math.floor(n * 0.9)]).toBeLessThan(CALLER.far + 1);
  });

  it('calls the ones who only watch into the fight, and somebody new from out of sight, twice at most', () => {
    for (let seed = 0; seed < 6; seed++) {
      const { sim, p, foes } = meet(seed, [['caller', 0, -8]]);
      const bystander = spawnKept(sim, 'watcher', p.x + 6, p.y - 5);
      bystander.until = 999;
      const called = until(sim, 20, (s) => s.events.some((e) => e.type === 'keptCall'));
      expect(called).toBeGreaterThan(2);
      expect(bystander.mode).toBe('watch');
      expect(until(sim, 3, () => sim.state.kept.length === 3)).toBeGreaterThan(CALLER.time - 0.2);
      expect(bystander.mode).toBe('circle');
      const fresh = sim.state.kept[2]!;
      expect(gap(fresh, p)).toBeGreaterThan(KEPT_AI.sightRange - 1);
      expect(fresh.group).toBe(foes[0]!.group);
      let calls = 1;
      run(sim, 70, () => {
        p.hp = 100;
        calls += sim.events.filter((e) => e.type === 'keptCall').length;
        return {};
      });
      expect(calls).toBe(KEPT.caller.calls);
      expect(sim.state.kept.length).toBeLessThanOrEqual(4);
    }
  });

  it('brings nobody if it is hit in the middle of the call', () => {
    const { sim, foes } = meet(1, [['caller', 0, -7], ['watcher', 3, -6]]);
    until(sim, 20, (s) => s.events.some((e) => e.type === 'keptCall'));
    run(sim, 0.8);
    hurtKept(sim, foes[0]!, 5, 0, -1);
    run(sim, 4);
    expect(sim.state.kept).toHaveLength(2);
    expect(foes[0]!.calls).toBe(KEPT.caller.calls);
  });

  it('backs away from the player, and hits out when they get hold of it', () => {
    const { sim, p, foes } = meet(1, [['caller', 0, -7], ['watcher', 5, -5]]);
    const k = foes[0]!;
    k.callIn = 99;
    const from = { x: k.x, y: k.y };
    run(sim, 1.5, () => ({ move: { x: 0, y: -0.8 } }));
    expect(gap(k, from)).toBeGreaterThan(2);
    Object.assign(k, { x: p.x, y: p.y - 1.4, mode: 'lead' });
    expect(until(sim, 1, () => k.mode === 'strike')).toBeGreaterThanOrEqual(0);
  });

  it('leaves when it has nobody left to call or direct', () => {
    const { sim, foes } = meet(1, [['caller', 0, -8]]);
    foes[0]!.calls = 0;
    expect(until(sim, 2, () => foes[0]!.mode === 'flee')).toBeGreaterThanOrEqual(0);
  });
});

describe('the Breaker', () => {
  it('walks through hits, and is only stopped after its own blow', () => {
    const { sim, foes } = meet(1, [['breaker', 0, -4]]);
    const k = foes[0]!;
    for (const mode of ['circle', 'charge'] as const) {
      Object.assign(k, { mode, hp: 130 });
      hurtKept(sim, k, 16, 0, -1);
      expect(k.mode, mode).toBe(mode);
      expect(k.hp).toBe(114);
    }
    Object.assign(k, { mode: 'recover', until: 1 });
    hurtKept(sim, k, 16, 0, -1);
    expect(k.mode).toBe('stagger');
    expect(k.hp).toBeCloseTo(114 - 16 * COMBAT.openBonus);
  });

  it('takes its time over a blow that hurts, and steps aside begun in time are enough to avoid it', () => {
    const strike = (move: Partial<Input>, after = 0.3) => {
      const { sim, p, foes } = meet(1, [['breaker', 0, -2]]);
      Object.assign(foes[0]!, { mode: 'charge', until: 5, next: 'charge' });
      // Somebody who could not roll never gets the blow that has to be dodged, only this one.
      p.dodgeCd = 9;
      until(sim, 3, (s) => s.events.some((e) => e.type === 'keptWindup'));
      expect(foes[0]!.mode).toBe('strike');
      const seconds = until(sim, 3, (s) => s.events.some((e) => e.type === 'keptStrike'), () => (foes[0]!.t > after ? move : {}));
      return { seconds, lost: 100 - p.hp };
    };
    expect(strike({}).seconds).toBeGreaterThan(0.75);
    expect(strike({}).lost).toBe(KEPT.breaker.damage);
    expect(strike({ move: { x: 0.8, y: 0 } }).lost).toBe(0);
    expect(strike({ move: { x: 1, y: 0 } }, 0.4).lost).toBe(0);
    // Too late is too late.
    expect(strike({ move: { x: 1, y: 0 } }, 0.7).lost).toBe(KEPT.breaker.damage);
  });

  it('goes for a structure when there is one, and for the player only if they hit it or stand in the way', () => {
    const { sim, p, foes } = meet(1, [['breaker', 4, -8]]);
    const k = foes[0]!;
    const wall = raise(sim, 'stoneWall', Math.floor(p.x) - 3, Math.floor(p.y) - 7);
    p.x += 6;
    run(sim, 12);
    expect(wall.hp).toBeLessThan(380 - KEPT.breaker.damage);
    expect(gapTo(wall, k)).toBeLessThan(KEPT.breaker.reach);
    expect(p.hp).toBe(100);
    hurtKept(sim, k, 5, 0, -1);
    expect(until(sim, 3, () => k.mode === 'circle' || k.mode === 'charge')).toBeGreaterThanOrEqual(0);
    // It has cooled down again.
    expect(until(sim, 20, () => k.mode === 'wreck', () => ((p.hp = 100), {}))).toBeGreaterThan(0);
    // Without anything to break it is after the player like the rest.
    hurtStructure(sim, wall, 999);
    expect(until(sim, 20, () => p.hp < 100)).toBeGreaterThan(0);
  });
});

describe('a blow of the Breaker at a structure that is gone before it lands', () => {
  it('never falls, so it cannot hit a player who stands where it would have come down', () => {
    for (const [late, gone] of [[0.1, 'broken'], [0.8, 'broken'], [0.8, 'taken down']] as const) {
      const { sim, p, foes } = meet(1, [['breaker', 0, -2]]);
      const k = foes[0]!;
      const wall = raise(sim, 'wall', Math.floor(p.x), Math.floor(p.y) - 1);
      Object.assign(p, { x: wall.x + 0.5, y: wall.y + 1.31 });
      Object.assign(k, { x: wall.x + 0.5, y: wall.y - 0.6, mode: 'strike', t: 0, prey: wall.id, facing: Math.PI / 2 });
      run(sim, late);
      expect([k.mode, wall.hp]).toEqual(['strike', 160]);
      if (gone === 'broken') hurtStructure(sim, wall, 999);
      else dismantle(sim, wall.id);
      let blows = 0;
      run(sim, 0.7, () => {
        blows += sim.events.filter((e) => e.type === 'keptStrike').length;
        return {};
      });
      expect([blows, p.hp], `${gone} after ${late}`).toEqual([0, 100]);
      // It goes for the player now, with an arm raised anew.
      expect(until(sim, 20, () => p.hp < 100)).toBeGreaterThan(0.5);
    }
  });
});

describe('the Hollow', () => {
  /** Whether a lone Hollow sets out within a time, for a player who does this. */
  const noticed = (d: number, input: Partial<Input> | ((sim: Sim) => Partial<Input>), seconds = 4) => {
    const { sim, foes } = meet(1, [['hollow', 0, -d]]);
    Object.assign(foes[0]!, { until: 999 });
    return until(sim, seconds, () => foes[0]!.mode === 'hunt', typeof input === 'function' ? input : () => input) >= 0;
  };
  /** Up and down on the spot, so that only the noise differs. */
  const pace = (tilt: number) => (sim: Sim) => ({ move: { x: Math.sin(sim.state.tick / 9) > 0 ? tilt : -tilt, y: 0 } });

  it('takes no notice of anyone who is silent, however near and well lit', () => {
    const { sim, p, foes } = meet(1, [['hollow', 0, -2]]);
    run(sim, 60);
    expect(p.hp).toBe(100);
    expect(foes[0]!.heard).toBeNull();
    // A Watcher in its place sees the player and attacks.
    const seen = meet(1, [['watcher', 0, -2]]);
    run(seen.sim, 60);
    expect(seen.p.hp).toBeLessThan(100);
  });

  it.each([
    ['a quiet walk', 0.4, PLAYER.noise.quiet], ['a walk', 0.8, PLAYER.noise.walk], ['a run', 1, PLAYER.noise.run],
  ])('hears %s as far as it carries, and no farther', (_name, tilt, radius) => {
    expect(noticed(radius + 1.2, pace(tilt))).toBe(false);
    expect(noticed(Math.max(0.8, radius - 0.6), pace(tilt))).toBe(true);
  });

  it('hears chopping, blows and falling trees from farther off than steps, each as loud as the data says', () => {
    const { sim } = meet(1, []);
    const heard = new Map<string, number>();
    const a = sim.area;
    const p = sim.state.player;
    const tree = a.nodes.find((n) => n.kind === 'pine' && sim.paths.open(a, Math.floor(n.x), Math.floor(n.y) + 1) && a.height[(Math.floor(n.y) + 1) * a.w + Math.floor(n.x)] === a.height[n.tile])!;
    Object.assign(p, { x: tree.x, y: tree.y + 0.95 });
    run(sim, 6, () => {
      for (const n of sim.state.noises) heard.set(n.kind, n.radius);
      return { action: true };
    });
    expect(Object.fromEntries(heard)).toMatchObject({ swing: NOISE.swing, chop: NOISE.chop, treeFall: NOISE.treeFall });
    expect(NOISE.chop).toBeGreaterThan(PLAYER.noise.run);
    expect(NOISE.treeFall).toBeGreaterThan(NOISE.chop);
    // Nothing goes on sounding.
    run(sim, 1);
    expect(sim.state.noises).toEqual([]);
  });

  it.each<[string, KeptType, (sim: Sim, other: Kept) => void]>([
    ['a blow that hits a silent player', 'watcher', (_, k) => Object.assign(k, { mode: 'strike', t: 0, facing: Math.PI / 2 })],
    ['a blow of the player that lands', 'watcher', (sim, k) => {
      Object.assign(k, { mode: 'recover', until: 9 });
      sim.state.player.act = { kind: 'attack', t: 0, dur: 0.5, done: false, weapon: 'stoneAxe' };
    }],
    ['an arrow that lands', 'watcher', (sim, k) => {
      Object.assign(k, { mode: 'recover', until: 9 });
      const p = sim.state.player;
      sim.state.arrows.push({ id: 800, area: 'test', x: p.x, y: p.y - 0.4, prevX: p.x, prevY: p.y - 0.4, vx: 0, vy: -COMBAT.arrowSpeed, left: 1, damage: 5 });
    }],
  ])('hears %s, as far as a fight carries and no farther', (_name, type, begin) => {
    const hears = (d: number) => {
      const { sim, p, foes } = meet(1, [[type, 0, -1.3], ['hollow', 0, -1.3]], { together: false });
      const [other, hollow] = foes as [Kept, Kept];
      // Off to the other side, where nothing else than this sound can reach it.
      Object.assign(hollow, { x: p.x, y: p.y + d, until: 999 });
      begin(sim, other);
      const loud = new Set<string>();
      const after = until(sim, 1, () => {
        for (const n of sim.state.noises) if (n.kind === 'fight') loud.add(`${n.kind} ${n.radius}`);
        return hollow.mode === 'hunt';
      });
      expect([...loud]).toEqual([`fight ${NOISE.fight}`]);
      return after >= 0;
    };
    expect(hears(NOISE.fight - 2)).toBe(true);
    expect(hears(NOISE.fight + 1.5)).toBe(false);
  });

  it('hears a dodge as well as it hears a walk', () => {
    let first = true;
    const dodge = () => ({ dodge: first, ...((first = false), {}) });
    expect(noticed(PLAYER.noise.walk - 1, dodge, 1)).toBe(true);
    first = true;
    expect(noticed(PLAYER.noise.walk + 3.5, dodge, 1)).toBe(false);
  });

  it('is not drawn to the sound of its own wounds', () => {
    const { sim, p, foes } = meet(1, [['hollow', 0, -1.4]]);
    const k = foes[0]!;
    Object.assign(k, { mode: 'strike', t: 0, facing: Math.PI / 2, heard: { x: p.x, y: p.y } });
    p.act = { kind: 'attack', t: 0.1, dur: 0.5, done: false, weapon: 'stoneAxe' };
    run(sim, 0.3);
    expect(k.hp).toBeLessThan(KEPT.hollow.hp);
    expect(k.mode).toBe('strike');
    expect(Math.abs(k.facing - Math.PI / 2)).toBeLessThan(0.1);
  });

  it('turns on the player when it is cornered only if it can hear them', () => {
    const turns = (input: Partial<Input>) => {
      const { sim, foes } = meet(1, [['hollow', 0, -3]]);
      const k = foes[0]!;
      Object.assign(k, { mode: 'flee' });
      return until(sim, 0.5, () => {
        k.stuck = KEPT_AI.stuckFor - 0.01;
        k.route = [];
        k.plan = 9;
        return k.mode === 'hunt';
      }, () => input) >= 0;
    };
    expect(turns({})).toBe(false);
    expect(turns({ move: { x: 1, y: 0 } })).toBe(true);
  });

  it('hears the same after a reload at the very moment of the sound', () => {
    const { sim, foes } = meet(1, [['hollow', 0, -5]]);
    until(sim, 1, () => sim.state.noises.some((n) => n.radius > 5), () => ({ move: { x: 1, y: 0 } }));
    expect(foes[0]!.mode).toBe('listen');
    const copy = new Sim(cloneState(sim.state));
    for (const s of [sim, copy]) run(s, 0.1);
    expect(copy.state.kept[0]!.mode).toBe('hunt');
    expect(hashState(copy.state)).toBe(hashState(sim.state));
  });

  it('hits out at the place that it heard: whoever stays there is hit, and whoever has crept away is not', () => {
    const after = (then: (sim: Sim) => Partial<Input>) => {
      const { sim, p, foes } = meet(1, [['hollow', 0, -5]]);
      Object.assign(foes[0]!, { until: 999 });
      // One loud step or two, then this.
      run(sim, 0.3, { move: { x: 1, y: 0 } });
      expect(foes[0]!.mode).toBe('hunt');
      const at = { ...foes[0]!.heard! };
      let where = NaN;
      until(sim, 5, (s) => {
        if (s.events.some((e) => e.type === 'keptWindup')) where = gap(foes[0]!, at);
        return s.events.some((e) => e.type === 'keptStrike');
      }, then);
      return { lost: 100 - p.hp, where };
    };
    const stays = after(() => ({}));
    expect(stays.lost).toBe(KEPT.hollow.damage);
    const creeps = after(() => ({ move: { x: 0.4, y: 0.3 } }));
    expect(creeps.lost).toBe(0);
    // It did come, and struck where the sound had been.
    expect(creeps.where).toBeLessThan(2);
  });

  it('swings at the sound even with somebody standing silent within its reach', () => {
    const { sim, p, foes } = meet(1, [['hollow', 0, -1.3]]);
    const k = foes[0]!;
    // It heard something on its other side.
    Object.assign(k, { mode: 'hunt', heard: { x: k.x, y: k.y - 0.8 }, quiet: 0, facing: -Math.PI / 2 });
    expect(until(sim, 2, (s) => s.events.some((e) => e.type === 'keptStrike'))).toBeGreaterThan(0.4);
    expect(p.hp).toBe(100);
    expect(Math.abs(k.facing + Math.PI / 2)).toBeLessThan(0.3);
  });

  it('loses interest when it hears no more, and follows someone who runs', () => {
    const { sim, foes } = meet(1, [['hollow', 0, -5]]);
    Object.assign(foes[0]!, { until: 999 });
    run(sim, 0.3, { move: { x: 1, y: 0 } });
    expect(until(sim, 12, () => foes[0]!.mode === 'listen', () => ({ move: { x: 0.4, y: 0.3 } }))).toBeGreaterThan(0);

    // Up and down in front of it: the feet are fast enough to get out from under its blows, but it never loses them.
    const chased = meet(1, [['hollow', 0, -4]]);
    let windups = 0;
    run(chased.sim, 6, (s) => {
      windups += s.events.filter((e) => e.type === 'keptWindup').length;
      if (s.state.tick > 60) expect(gap(chased.foes[0]!, chased.p)).toBeLessThan(6);
      return pace(1)(s);
    });
    expect(windups).toBeGreaterThanOrEqual(3);
  });
});

describe('light', () => {
  const fire = (sim: Sim, x: number, y: number) => sim.lamps.push({ kind: 'campfire', area: 'test', x, y });

  it('keeps them at the edge of a fire at night, but not on a raid, and not by day', () => {
    const inLight = (raid: boolean, dark: boolean) => {
      let inside = 0;
      let deepest = 0;
      let blows = 0;
      let edge = 0;
      let n = 0;
      for (let seed = 0; seed < 5; seed++) {
        const { sim, p } = meet(seed, [['watcher', 0, -10], ['watcher', 2, -10], ['breaker', -2, -10]], { raid });
        if (dark) night(sim);
        fire(sim, p.x + 1, p.y);
        run(sim, 20, () => {
          p.hp = 100;
          for (const k of sim.state.kept) {
            const d = gap(k, sim.lamps[0]!);
            n++;
            deepest = Math.max(deepest, LIGHTS.campfire.radius - d);
            if (d < LIGHTS.campfire.radius) inside++;
            else if (d < LIGHTS.campfire.radius + 3.5) edge++;
          }
          blows += sim.events.filter((e) => e.type === 'keptStrike').length;
          return {};
        });
      }
      return { inside: inside / n, edge: edge / n, blows, deepest };
    };
    const calm = inLight(false, true);
    expect(calm.blows).toBe(0);
    // Somebody on the way round may put a foot in it, no more.
    expect(calm.deepest).toBeLessThan(0.6);
    expect(calm.inside).toBeLessThan(0.05);
    // They wait there, they do not leave.
    expect(calm.edge).toBeGreaterThan(0.8);
    for (const bold of [inLight(true, true), inLight(false, false)]) {
      expect(bold.blows).toBeGreaterThan(5);
      expect(bold.inside).toBeGreaterThan(0.5);
    }
  });

  it('keeps a Caller out of it as well, wherever the player stands in it, and it calls the others from the edge', () => {
    const inLight = (raid: boolean, off: number, type: KeptType = 'caller') => {
      let inside = 0;
      let nearest = Infinity;
      let calls = 0;
      let n = 0;
      for (let seed = 0; seed < 6; seed++) {
        const { sim, p, foes } = meet(seed, [[type, 0, -10], ['watcher', 2, -10]], { raid });
        night(sim);
        fire(sim, p.x + off, p.y);
        run(sim, 30, () => {
          p.hp = 100;
          const d = gap(foes[0]!, sim.lamps[0]!);
          n++;
          nearest = Math.min(nearest, d);
          if (d < LIGHTS.campfire.radius - 0.3) inside++;
          for (const e of sim.events) if (e.type === 'keptCall') {
            calls++;
            if (!raid) expect(d).toBeGreaterThan(LIGHTS.campfire.radius - 0.3);
          }
          return {};
        });
      }
      return { inside: inside / n, nearest, calls };
    };
    for (const off of [0, 2, 4, 6, 7]) {
      const calm = inLight(false, off);
      expect(calm.inside, `${off} m from the fire`).toBeLessThan(0.02);
      expect(calm.nearest, `${off} m from the fire`).toBeGreaterThan(LIGHTS.campfire.radius - 1.5);
      expect(calm.calls, `${off} m from the fire`).toBe(6 * KEPT.caller.calls!);
    }
    expect(inLight(true, 2).inside).toBeGreaterThan(0.2);
  });

  it('makes a Caller wait with its call until it is out of the light, and leave whoever stands in it alone', () => {
    const { sim, p, foes } = meet(1, [['caller', 0, -7], ['watcher', 3, -9]]);
    night(sim);
    const k = foes[0]!;
    fire(sim, k.x, k.y - 1);
    k.callIn = 0;
    expect(until(sim, 15, (s) => s.events.some((e) => e.type === 'keptCall'), () => ((p.hp = 100), {}))).toBeGreaterThan(0.5);
    expect(gap(k, sim.lamps[0]!)).toBeGreaterThan(LIGHTS.campfire.radius);

    for (const lit of [true, false]) {
      const near = meet(1, [['caller', 0, -1.4], ['watcher', 3, -9]], { mode: 'lead' });
      night(near.sim);
      if (lit) fire(near.sim, near.p.x, near.p.y + 7);
      const struck = until(near.sim, 1, () => near.foes[0]!.mode === 'strike') >= 0;
      expect(struck, lit ? 'at a fire' : 'in the dark').toBe(!lit);
    }
  });

  it('does not draw a Caller past a player who comes at it from the side of the fire', () => {
    const { sim, p, foes } = meet(1, [['caller', 0, -5.2], ['watcher', 5, -9]], { mode: 'lead' });
    night(sim);
    fire(sim, p.x, p.y + 6);
    const [k] = foes as [Kept];
    // It was on its way to pace along the edge of the light.
    k.route = [{ x: p.x, y: p.y + 6 }];
    k.callIn = 99;
    run(sim, 1, () => {
      expect(gap(k, p)).toBeGreaterThan(5);
      return {};
    });
    expect(gap(k, p)).toBeGreaterThan(5.4);
  });

  it('makes them get out of the light of a fire that is lit beside them, wherever that is', () => {
    const r = Rng.seeded(17);
    for (let seed = 0; seed < 30; seed++) {
      const { sim, p, foes } = meet(seed, [['caller', -3, -7], ['watcher', 0, -7], ['breaker', 3, -7]]);
      night(sim);
      run(sim, 2);
      fire(sim, p.x + r.range(-8, 8), p.y + r.range(-10, 8));
      run(sim, 4);
      const inside = foes.map(() => 0);
      run(sim, 15, () => {
        p.hp = 100;
        foes.forEach((k, i) => {
          if (gap(k, sim.lamps[0]!) < LIGHTS.campfire.radius - 0.3) inside[i]! += 1 / 450;
        });
        return {};
      });
      // As above, a foot in it on the way round.
      inside.forEach((part, i) => expect(part, `${foes[i]!.type}, seed ${seed}`).toBeLessThan(0.1));
    }
  });

  it('makes one that has begun to charge break off when the player reaches a fire, and lets nobody watch from inside its light', () => {
    const { sim, p, foes } = meet(1, [['watcher', 0, -6]]);
    night(sim);
    Object.assign(foes[0]!, { mode: 'charge', until: 5 });
    run(sim, 0.2);
    expect(foes[0]!.mode).toBe('charge');
    fire(sim, p.x, p.y + 4);
    run(sim, 0.1);
    expect(foes[0]!.mode).toBe('circle');
    Object.assign(foes[0]!, { mode: 'watch', until: 999, bold: 0 });
    run(sim, 6);
    expect(gap(foes[0]!, sim.lamps[0]!)).toBeGreaterThan(LIGHTS.campfire.radius);
  });

  it('makes them stand off and wait longer from a torch in the hand, which is no safe place all the same', () => {
    const waits = (torch: boolean) => {
      let far = 0;
      let n = 0;
      let blows = 0;
      for (let seed = 0; seed < 8; seed++) {
        const { sim, p, foes } = meet(seed, [['watcher', 0, -6], ['watcher', 3, -6]]);
        night(sim);
        if (torch) {
          add(p.pack, 14, 'torch', 1);
          p.weapon = 'torch';
        }
        run(sim, 40, () => {
          p.hp = 100;
          for (const k of foes) if (k.mode === 'circle' && k.t > 2) {
            n++;
            far += gap(k, p);
          }
          blows += sim.events.filter((e) => e.type === 'keptStrike').length;
          return {};
        });
      }
      return { far: far / n, blows };
    };
    const [dark, lit] = [waits(false), waits(true)];
    expect(lit.far).toBeGreaterThan(dark.far + 1.5);
    expect(lit.blows).toBeLessThan(dark.blows * 0.85);
    expect(lit.blows).toBeGreaterThan(10);
  });
});

describe('several at once in narrow places', () => {
  // Before #17, the Watcher stood in a gap at 27.7, 16.1 with another behind it for 3.6 s in game 13. It takes live play to get there.
  it('never hold each other up for long', () => {
    let longest = 0;
    let where = '';
    for (let seed = 0; seed < 45; seed++) {
      const sim = newGame({ seed });
      const p = sim.state.player;
      if (seed % 2) Object.assign(p, { x: 28.5, y: 13.5 });
      for (const [type, x, y] of [['breaker', 24.5, 30.5], ['watcher', 30.5, 28.5], ['watcher', 20.5, 34.5], ['breaker', 26.5, 25.5], ['watcher', 33.5, 31.5]] as const) spawnKept(sim, type, x, y);
      const input = scriptedInputs(seed);
      const from = new Map<number, { x: number; y: number; t: number }>();
      run(sim, 160, () => {
        p.hp = 100;
        const t = sim.state.tick / 30;
        for (const k of sim.state.kept) {
          const wants = ['circle', 'charge', 'retreat', 'flee'].includes(k.mode) || (k.mode === 'watch' && offRing(p, k) > KEPT_AI.watchSlack);
          const at = from.get(k.id);
          if (!at || !wants || gap(k, at) > 0.25) from.set(k.id, { x: k.x, y: k.y, t });
          else if (t - at.t > longest) {
            longest = t - at.t;
            where = `seed ${seed}: ${k.type} ${k.mode} at ${k.x.toFixed(1)}, ${k.y.toFixed(1)}`;
          }
        }
        return input();
      });
    }
    console.log(`longest halt ${longest.toFixed(1)} s, ${where}`);
    expect(longest, where).toBeLessThan(2);
  });
});

describe('visits to the test island', () => {
  it('leave the first minutes to one Watcher, then bring every type, and end with the night', () => {
    for (const seed of [1, 2, 3]) {
      const sim = newGame({ seed });
      const p = sim.state.player;
      const seen = new Set<KeptType>();
      let most = 0;
      const time = () => sim.state.tick / 30 + TIME.start;
      run(sim, TIME.day - TIME.start - 1, () => {
        p.hp = 100;
        for (const k of sim.state.kept) seen.add(k.type);
        if (time() < VISITS[0]!.at - 1) expect(sim.state.kept).toHaveLength(1);
        most = Math.max(most, sim.state.kept.filter((k) => k.mode !== 'down').length);
        return {};
      });
      expect([...seen].sort(), `seed ${seed}`).toEqual(['breaker', 'caller', 'hollow', 'watcher']);
      expect(most).toBeLessThanOrEqual(PACK.most);
      run(sim, 60, () => ((p.hp = 100), {}));
      expect(sim.state.kept.map((k) => k.type)).toEqual(['watcher']);
    }
  });

  it('go on for whoever fights them off: there is always somebody, and every type comes each night', () => {
    for (const weapon of ['stoneAxe', null] as const) {
      for (let seed = 0; seed < 5; seed++) {
        const sim = newGame({ seed });
        const p = sim.state.player;
        if (weapon) add(p.pack, 14, weapon, 1);
        p.weapon = weapon;
        const play = fighter(seed);
        for (let day = 1; day <= 2; day++) {
          const name = `${weapon ?? 'fists'}, seed ${seed}, day ${day}`;
          const met = new Set<KeptType>();
          let driven = 0;
          let alone = 0;
          let longest = 0;
          run(sim, TIME.day - (day === 1 ? TIME.start : 0), () => {
            p.hp = 100;
            driven += sim.events.filter((e) => e.type === 'keptFlee' || e.type === 'keptDown' || (e.type === 'keptHit' && e.dead)).length;
            for (const k of sim.state.kept) if (gap(k, p) < KEPT_AI.watchMax + 1) met.add(k.type);
            alone = sim.state.kept.some((k) => k.mode !== 'down') ? 0 : alone + 1 / 30;
            longest = Math.max(longest, alone);
            return play(sim);
          });
          expect(driven, name).toBeGreaterThan(3);
          expect(longest, name).toBeLessThan(VISIT_LULL + 1);
          expect([...met].sort(), name).toEqual(['breaker', 'caller', 'hollow', 'watcher']);
        }
      }
    }
  });

  it('do not end when the lone Watcher dies while others are there, or goes in some other way', () => {
    for (let seed = 0; seed < 6; seed++) {
      const sim = newGame({ seed });
      const p = sim.state.player;
      const idle = () => ((p.hp = 100), {});
      run(sim, 312 - TIME.start, idle);
      kill(sim, sim.state.kept.find((k) => k.type === 'watcher' && !k.group)!);
      run(sim, TIME.day - 312 + 60, idle);
      expect(sim.state.kept.map((k) => k.type), `seed ${seed}`).toEqual(['watcher']);
      // As when it is dragged off, or finds no room to come back at once.
      sim.state.kept = [];
      run(sim, VISIT_LULL - 1, idle);
      expect(sim.state.kept).toEqual([]);
      run(sim, 2, idle);
      expect(sim.state.kept.map((k) => k.type), `seed ${seed}`).toEqual(['watcher']);
    }
  });

  it('bring a Hollow that comes near but does not know where a silent player is, and finds one who moves', () => {
    const visit = VISITS.find((v) => v.types.includes('hollow'))!;
    const meets = (seed: number, input: () => Partial<Input>) => {
      const sim = newGame({ seed });
      const p = sim.state.player;
      sim.state.tick = (visit.at - 1 - TIME.start) * 30;
      let nearest = Infinity;
      let hunted = false;
      run(sim, 60, () => {
        for (const k of sim.state.kept) {
          if (k.type === 'watcher') Object.assign(k, { mode: 'watch', bold: 0 });
          if (k.type !== 'hollow') continue;
          nearest = Math.min(nearest, gap(k, p));
          hunted ||= k.mode === 'hunt';
        }
        return input();
      });
      return { nearest, hunted, lost: 100 - p.hp };
    };
    let found = 0;
    for (let seed = 0; seed < 20; seed++) {
      const silent = meets(seed, () => ({}));
      expect(silent.nearest, `seed ${seed}`).toBeLessThan(HOLLOW.comesTo[1] + 0.5);
      expect(silent.hunted, `seed ${seed}`).toBe(false);
      expect(silent.lost, `seed ${seed}`).toBe(0);
      if (meets(seed, scriptedInputs(seed)).hunted) found++;
    }
    expect(found).toBeGreaterThan(14);
  });

  it('do not come to a game that began with nobody about', () => {
    const sim = newGame({ seed: 1, peaceful: true });
    run(sim, TIME.day);
    expect(sim.state.kept).toEqual([]);
  });
});

/**
 * Not whether it is fun, which a script cannot tell, but whether somebody who does the right thing in time gets away with it, and whether
 * doing nothing or only one thing is punished.
 */
describe('fairness, in 40 fights with each group', () => {
  const GROUPS: [string, KeptType[], boolean][] = [
    ['two Watchers', ['watcher', 'watcher'], false],
    ['Breaker and Watcher', ['breaker', 'watcher'], false],
    ['Caller and Watcher', ['caller', 'watcher'], false],
    ['Caller, Breaker, Watcher', ['caller', 'breaker', 'watcher'], false],
    ['four Watchers', ['watcher', 'watcher', 'watcher', 'watcher'], false],
    ['a raid of seven', ['breaker', 'breaker', 'caller', 'watcher', 'watcher', 'watcher', 'watcher'], true],
  ];
  const SEEDS = Array.from({ length: 40 }, (_, i) => i);
  const mean = (v: number[]) => v.reduce((a, b) => a + b, 0) / v.length;

  it.each(GROUPS)('%s', (name, types, raid) => {
    const sum = (play: (s: number) => (sim: Sim) => Partial<Input>) => {
      const all = SEEDS.map((s) => bout(s, types, play(s), { raid }));
      const blows = all.flatMap((b) => b.blows);
      const gaps = all.flatMap((b) => b.blows.slice(1).map((x, i) => (x.tick - b.blows[i]!.tick) / 30));
      return {
        won: all.filter((b) => b.won).length, lost: mean(all.map((b) => b.lost)), seconds: mean(all.map((b) => b.seconds)),
        hit: blows.filter((b) => b.hit).length / blows.length, windup: Math.min(...blows.map((b) => b.windup)), gap: Math.min(...gaps), most: Math.max(...all.map((b) => b.attackers)),
      };
    };
    const sharp = sum((s) => fighter(s, { react: 0.25, slips: 0 }));
    const human = sum((s) => fighter(s));
    const mash = sum(() => () => ({ action: true }));
    const line = (r: typeof sharp) => `won ${r.won}/40, lost ${r.lost.toFixed(0)} health in ${r.seconds.toFixed(0)} s, ${(100 * r.hit).toFixed(0)}% of blows hit`;
    console.log(`${name}\n  reads every arm: ${line(sharp)}\n  misses one in ten: ${line(human)}\n  only mashes: ${line(mash)}\n  shortest wind-up ${sharp.windup.toFixed(2)} s, blows at least ${sharp.gap.toFixed(2)} s apart, at most ${sharp.most} at once`);
    for (const r of [sharp, human, mash]) {
      expect(r.windup).toBeGreaterThanOrEqual(0.45);
      expect(r.gap).toBeGreaterThan(0.85);
      expect(r.most).toBeLessThanOrEqual(KEPT_AI.maxAttackers);
    }
    expect(mash.lost).toBeGreaterThan(human.lost * 1.4);
    if (raid) {
      // In the open, without walls or a fire. It can be survived, but nobody walks away from it whole.
      expect(human.won).toBeGreaterThan(15);
      expect(mash.won).toBe(0);
      return;
    }
    expect(sharp.won).toBeGreaterThanOrEqual(38);
    expect(human.won).toBeGreaterThanOrEqual(38);
    expect(sharp.hit).toBeLessThan(0.12);
    expect(human.lost).toBeLessThan(40);
  });
});
