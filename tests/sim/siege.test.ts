import { describe, expect, it } from 'vitest';
import { KEPT, type KeptType } from '../../src/data/enemies.ts';
import { LIGHTS, TIME } from '../../src/data/light.ts';
import { NOISE } from '../../src/data/noise.ts';
import { NODES, type NodeKind } from '../../src/data/nodes.ts';
import { FIRE, SPIKES, STRUCTURE_IDS, STRUCTURES, type StructureKind } from '../../src/data/structures.ts';
import { BREAKER, PACK, PLAYER } from '../../src/data/tuning.ts';
import { angleDiff, canStand, obstacleDepth } from '../../src/sim/move.ts';
import { newGame } from '../../src/sim/newGame.ts';
import { count } from '../../src/sim/pack.ts';
import { lineClear } from '../../src/sim/path.ts';
import { cloneState, hashState } from '../../src/sim/save.ts';
import { Rng } from '../../src/sim/rng.ts';
import { Sim } from '../../src/sim/sim.ts';
import { turnOf } from '../../src/sim/systems/attention.ts';
import { dismantle } from '../../src/sim/systems/build.ts';
import { pickTarget } from '../../src/sim/systems/context.ts';
import { hurtKept, spawnKept } from '../../src/sim/systems/kept.ts';
import { arrive, arriveTogether } from '../../src/sim/systems/keptArrive.ts';
import { circle, isWounded } from '../../src/sim/systems/keptBrain.ts';
import { bind } from '../../src/sim/systems/keptGroup.ts';
import { canHit } from '../../src/sim/systems/keptMove.ts';
import { gapTo, hurtStructure, middleOf, pieceById } from '../../src/sim/systems/structures.ts';
import type { Input, Kept, KeptMode, Structure } from '../../src/sim/types.ts';
import { heightAt } from '../../src/sim/world/area.ts';
import { bare, camp, FIELD, mark, raise, standAt, tryRaise } from '../helpers/build.ts';
import { run, scriptedInputs, until } from '../helpers/inputs.ts';
import { beside } from '../helpers/place.ts';

/** The Kept and what is built, together. */

const { x: X, y: Y } = FIELD;
const FAR = { x: 38.5, y: 24.5 };

/** Level ground with nothing on it. The player is far away unless a test puts them somewhere. */
function field(seed = 1): Sim {
  const sim = bare(newGame({ seed, peaceful: true }));
  standAt(sim, FAR.x, FAR.y);
  return sim;
}
const whole = (s: Structure) => s.hp === STRUCTURES[s.kind].hp;
const kept = (sim: Sim, type: KeptType, x: number, y: number, more: Partial<Kept> = {}): Kept => Object.assign(spawnKept(sim, type, x, y), { mode: 'circle', until: 9 }, more);
/** Dark, and at a moment when no visit is due. */
const night = (sim: Sim) => (sim.state.tick = (366 - TIME.start) * 30);
/** Closed walls around an inside of `n` by `n` tiles whose north-west corner is at x, y. */
function pen(sim: Sim, x: number, y: number, n: number, kind: StructureKind = 'wall'): Structure[] {
  const out: Structure[] = [];
  for (let i = -1; i <= n; i++) for (let j = -1; j <= n; j++) if (i < 0 || j < 0 || i === n || j === n) out.push(raise(sim, kind, x + i, y + j));
  return out;
}
/** Downs one without leaving it to chance. */
function fell(sim: Sim, k: Kept): void {
  const { chance } = sim.rng;
  sim.rng.chance = () => true;
  hurtKept(sim, k, 999, 0, -1);
  sim.rng.chance = chance;
}

describe('what a Breaker goes for', () => {
  it('is every finished piece that stands in the way, and none that is only stepped on or marked out', () => {
    for (const kind of STRUCTURE_IDS) {
      const sim = field();
      const s = raise(sim, kind, X, Y);
      const ghost = mark(sim, 'wall', X - 3, Y);
      const k = kept(sim, 'breaker', X - 1.5, Y + 0.5);
      run(sim, 6);
      expect(whole(s), kind).toBe(kind === 'spikeTrap' || kind === 'snare');
      expect([ghost.hp, ghost.done], kind).toEqual([0, false]);
      expect(k.hp, kind).toBe(KEPT.breaker.hp);
    }
  });

  it('hits a piece of two tiles from every side of it', () => {
    for (let i = 0; i < 12; i++) {
      const sim = field();
      const s = raise(sim, 'shelter', X, Y);
      const { x, y } = middleOf(s);
      const ang = (i * Math.PI) / 6;
      const k = kept(sim, 'breaker', x + Math.cos(ang) * 5, y + Math.sin(ang) * 5);
      expect(until(sim, 8, () => !whole(s)), `from ${i}`).toBeGreaterThan(0);
      expect(gapTo(s, k)).toBeLessThan(KEPT.breaker.reach);
      expect(Math.abs(angleDiff(Math.atan2(y - k.y, x - k.x), k.facing))).toBeLessThan(0.9);
    }
  });

  it('is left alone by all the others, whether they reach the player or not', () => {
    const sim = field();
    const walls = pen(sim, X, Y, 3);
    standAt(sim, X + 1.5, Y + 1.5);
    const others = (['watcher', 'caller', 'hollow', 'watcher'] as const).map((type, i) => kept(sim, type, X - 3 + i * 2, Y - 3, type === 'hollow' ? { mode: 'listen' } : {}));
    run(sim, 40, (s) => ({ action: s.state.tick % 40 < 20 }));
    expect(walls.every(whole)).toBe(true);
    expect(sim.state.player.hp).toBe(100);
    expect(others.some((k) => sim.state.kept.includes(k))).toBe(true);
  });

  it('is broken down piece by piece, by several at once, until the way to the player is open', () => {
    const sim = field();
    const walls = pen(sim, X, Y, 3);
    standAt(sim, X + 1.5, Y + 1.5);
    const foes = [kept(sim, 'breaker', X - 4, Y + 1), kept(sim, 'breaker', X - 4, Y + 3), kept(sim, 'watcher', X - 5, Y + 2)];
    bind(sim, foes, true);
    let last: Structure[] = walls;
    let doubled = 0;
    const seconds = until(sim, 60, () => {
      // Nobody strikes at what has just gone.
      const gone = sim.events.filter((e) => e.type === 'pieceGone').length;
      const blows = sim.events.filter((e) => e.type === 'keptStrike').length;
      const hits = sim.events.filter((e) => e.type === 'pieceHit').length;
      if (gone && blows > hits) doubled++;
      last = sim.state.structures;
      return sim.state.player.hp < 100;
    });
    expect(seconds).toBeGreaterThan(5);
    expect(last.length).toBeLessThan(walls.length);
    expect(doubled).toBe(0);
  });

  it('is, on a raid, what bars the way to the player: not what stands about outside, nor a corner of the walls', () => {
    for (let seed = 1; seed <= 6; seed++) {
      const sim = field(seed);
      pen(sim, X, Y, 4);
      const about = [raise(sim, 'collector', X - 4, Y + 1), raise(sim, 'storage', X - 4, Y + 3)];
      const corners = sim.state.structures.filter((s) => (s.x === X - 1 || s.x === X + 4) && (s.y === Y - 1 || s.y === Y + 4));
      standAt(sim, X + 2, Y + 2);
      const a = Math.PI + (seed - 3) * 0.25;
      bind(sim, [kept(sim, 'breaker', X + 2 + Math.cos(a) * 8, Y + 2 + Math.sin(a) * 8)], true);
      expect(until(sim, 60, () => sim.events.some((e) => e.type === 'pieceGone')), `seed ${seed}`).toBeGreaterThan(5);
      expect([...about, ...corners].every(whole), `seed ${seed}`).toBe(true);
      // One blow after another on the same piece, and then there is a way.
      expect(sim.paths.shutOff(sim.area, sim.state.kept[0]!, sim.state.player)).toBe(false);
    }
  });

  it('is rather a weak place than the nearest one, so stone and repairs send it elsewhere', () => {
    const first = (weak: (walls: Structure[]) => Structure, kind: StructureKind, hp: number) => {
      const sim = field(2);
      const walls = pen(sim, X, Y, 4, kind);
      const it = weak(walls);
      it.hp = hp;
      standAt(sim, X + 2, Y + 2);
      bind(sim, [kept(sim, 'breaker', X - 4, Y + 1.5)], true);
      const was = new Map(walls.map((s) => [s, s.hp]));
      let struck: Structure | undefined;
      until(sim, 40, () => (struck = walls.find((s) => s.hp < was.get(s)!)) !== undefined);
      return { struck, it };
    };
    const at = (x: number, y: number) => (walls: Structure[]) => walls.find((s) => s.x === x && s.y === y)!;
    // Round two corners, but there it takes two blows and not eighteen.
    const stone = first(at(X + 2, Y - 1), 'stoneWall', 40);
    expect(stone.struck).toBe(stone.it);
    // Of whole ones it is the nearest.
    const sound = first(at(X + 2, Y - 1), 'stoneWall', STRUCTURES.stoneWall.hp);
    expect(sound.struck!.x).toBe(X - 1);
    // One blow less is not worth the way round.
    const scratched = first(at(X + 4, Y + 1), 'wall', STRUCTURES.wall.hp - KEPT.breaker.damage);
    expect(scratched.struck!.x).toBe(X - 1);
  });

  it('is saved by somebody who stands behind it and repairs it, for as long as the wood lasts', () => {
    const hold = (wood: number) => {
      const sim = field(3);
      pen(sim, X, Y, 4);
      standAt(sim, X + 2, Y + 2);
      const { player: p } = sim.state;
      p.pack = Array.from({ length: Math.ceil(wood / 20) }, (_, i) => ({ item: 'wood' as const, n: Math.min(20, wood - i * 20) }));
      bind(sim, [kept(sim, 'breaker', X - 5, Y + 1.5)], true);
      const seconds = until(sim, 60, () => sim.events.some((e) => e.type === 'pieceGone'), (): Partial<Input> => {
        const hurt = sim.state.structures.find((s) => !whole(s));
        if (!hurt) return {};
        const { x, y } = middleOf(hurt);
        return pickTarget(sim)?.verb !== 'repair' ? { move: { x: Math.sign(x - p.x), y: Math.abs(y - p.y) > 0.3 ? Math.sign(y - p.y) : 0 } } : { action: true };
      });
      return { seconds, left: count(p.pack, 'wood') };
    };
    const without = hold(0);
    expect(without.seconds).toBeGreaterThan(0);
    const held = hold(40);
    expect(held.seconds).toBe(-1);
    expect(held.left).toBeLessThan(40);
    // A few pieces buy time and no more.
    const few = hold(4);
    expect(few.seconds).toBeGreaterThan(without.seconds + 5);
    expect(few.left).toBe(0);
  });

  /** The longest time in which one of two Breakers stands at a piece beside the other and does not get to strike. */
  function waits(sim: Sim, foes: Kept[], seconds: number): { longest: number; both: number } {
    const idle = foes.map(() => 0);
    const out = { longest: 0, both: 0 };
    until(sim, seconds, () => {
      sim.state.player.hp = 100;
      const [a, b] = foes as [Kept, Kept];
      if (!foes.every((k) => sim.state.kept.includes(k))) return true;
      const near = Math.hypot(a.x - b.x, a.y - b.y) < 1.6;
      foes.forEach((k, i) => {
        const prey = pieceById(sim, k.prey);
        idle[i] = near && k.mode === 'wreck' && prey && gapTo(prey, k) < 3.5 ? idle[i]! + 1 / 30 : 0;
      });
      out.longest = Math.max(out.longest, ...idle);
      out.both = Math.max(out.both, Math.min(...idle));
      return false;
    });
    return out;
  }

  it('does not make two of them push each other about where there is room for one', () => {
    for (let i = 0; i < 8; i++) {
      const sim = newGame({ seed: 8, peaceful: true });
      night(sim);
      camp(sim, X, Y);
      standAt(sim, X + 0.5, Y + 0.5);
      // Two pines leave one gap from which this stone wall can be struck.
      const wall = sim.state.structures.find((s) => s.x === X + 6 && s.y === Y - 6)!;
      expect(wall.kind).toBe('stoneWall');
      const foes = [kept(sim, 'breaker', 27.8 + (i % 3) * 0.3, 24.6 - (i % 2) * 0.4), kept(sim, 'breaker', 29.1 + (i % 4) * 0.2, 24.7)];
      if (i >= 4) foes.reverse();
      bind(sim, foes, true);
      for (const k of foes) Object.assign(k, { mode: 'wreck', t: 0, prey: wall.id });
      const { longest, both } = waits(sim, foes, 45);
      expect(longest, `start ${i}`).toBeLessThan(8);
      expect(both, `start ${i}`).toBeLessThan(2);
    }
  });

  it('is struck at without long waits in raids of six on a camp among trees', () => {
    // In 44 one that is only on its way there would take the place of one that is nearer.
    for (const seed of [8, 15, 17, 24, 26, 38, 44]) {
      const sim = newGame({ seed, peaceful: true });
      night(sim);
      camp(sim, X, Y);
      standAt(sim, X + 0.5, Y + 0.5);
      const all = arriveTogether(sim, ['breaker', 'watcher', 'watcher', 'caller', 'watcher', 'breaker'], true);
      for (const k of all) circle(sim, k, [4, 5.5]);
      const { longest } = waits(sim, all.filter((k) => k.type === 'breaker'), 90);
      expect(longest, `seed ${seed}`).toBeLessThan(6);
    }
  });

  it('stays the same piece until it breaks, however near the next one is', () => {
    const sim = field();
    const walls = [0, 1, 2, 3].map((i) => raise(sim, 'wall', X, Y + i));
    kept(sim, 'breaker', X - 4, Y + 2);
    const hurt: Structure[] = [];
    until(sim, 40, () => {
      for (const w of walls) if (!whole(w) && !hurt.includes(w)) hurt.push(w);
      return sim.state.structures.length === 2;
    });
    expect(hurt).toHaveLength(2);
  });

  it('is not what stands in the light of a fire at night, except on a raid', () => {
    const wrecked = (how: { dark: boolean; raid: boolean; burns: boolean }) => {
      const sim = field();
      const fire = raise(sim, 'campfire', X, Y);
      const lit = [fire, raise(sim, 'wall', X - 3, Y), raise(sim, 'storage', X + 2, Y + 2)];
      if (how.dark) night(sim);
      fire.burns = how.burns ? 1e9 : 0;
      sim.base.refresh();
      const foes = [kept(sim, 'breaker', X - 10.5, Y + 0.5), kept(sim, 'watcher', X - 10.5, Y - 1.5)];
      bind(sim, foes, how.raid);
      let inside = 0;
      let wants = false;
      run(sim, 25, () => {
        wants ||= foes[0]!.prey > 0;
        if (gapTo(fire, foes[0]!) < LIGHTS.campfire.radius - 1.2) inside++;
        return {};
      });
      return { hurt: !lit.every((s) => sim.state.structures.includes(s) && whole(s)), inside: inside > 0, wants };
    };
    expect(wrecked({ dark: true, raid: false, burns: true })).toEqual({ hurt: false, inside: false, wants: false });
    for (const how of [{ dark: true, raid: true, burns: true }, { dark: false, raid: false, burns: true }, { dark: true, raid: false, burns: false }]) {
      expect(wrecked(how), JSON.stringify(how)).toEqual({ hurt: true, inside: true, wants: true });
    }
  });

  it('is safe in the light also from one that could reach it out of the dark', () => {
    for (const raid of [false, true]) {
      const sim = field();
      night(sim);
      const fire = raise(sim, 'campfire', X, Y);
      fire.burns = 1e9;
      sim.base.refresh();
      const wall = raise(sim, 'wall', X - 7, Y);
      const k = kept(sim, 'breaker', X - 8, Y + 0.5);
      bind(sim, [k, kept(sim, 'watcher', X - 12, Y)], raid);
      expect(Math.hypot(k.x - middleOf(fire).x, 0)).toBeGreaterThan(LIGHTS.campfire.radius);
      expect(gapTo(wall, k)).toBeLessThan(KEPT.breaker.reach * 0.8);
      run(sim, 12);
      expect(whole(wall), String(raid)).toBe(!raid);
    }
  });

  it('is hit from the dark if it stands just outside the light', () => {
    const sim = field();
    night(sim);
    const fire = raise(sim, 'campfire', X + 4, Y);
    fire.burns = 1e9;
    sim.base.refresh();
    const s = raise(sim, 'storage', X - 5, Y);
    expect(Math.hypot(middleOf(s).x - middleOf(fire).x, 0)).toBeGreaterThan(LIGHTS.campfire.radius);
    // It comes from the side of the fire.
    const k = kept(sim, 'breaker', X - 3.2, Y + 6);
    let lit = 0;
    until(sim, 25, () => {
      if (k.mode === 'strike' && Math.hypot(k.x - middleOf(fire).x, k.y - middleOf(fire).y) < LIGHTS.campfire.radius) lit++;
      return !sim.state.structures.includes(s);
    });
    expect(sim.state.structures).not.toContain(s);
    expect(lit).toBe(0);
  });
});

describe('a Breaker that cannot have what it wants', () => {
  it('goes to a piece round by a way that leads farther off than it notices one, without turning back', () => {
    const sim = newGame({ seed: 1, peaceful: true });
    standAt(sim, 40.5, 24.5);
    const s = raise(sim, 'storage', 6, 24);
    const k = kept(sim, 'breaker', 21.5, 19.5);
    expect(gapTo(s, k)).toBeLessThan(BREAKER.notices);
    let far = 0;
    let modes = 0;
    let last: KeptMode = k.mode;
    const seconds = until(sim, 30, () => {
      far = Math.max(far, gapTo(s, k));
      if (k.mode !== last) modes++;
      last = k.mode;
      return !whole(s);
    });
    expect(seconds).toBeGreaterThan(0);
    expect(far).toBeGreaterThan(BREAKER.notices + 3);
    // To the piece, the arm up, the blow.
    expect(modes).toBeLessThanOrEqual(3);
  });

  it('takes the next one if there is no way to the nearest, and the player if there is no way to any', () => {
    for (const other of [true, false]) {
      const sim = newGame({ seed: 1, peaceful: true });
      // On a ledge that nothing but a fall leads to.
      const high = raise(sim, 'storage', 34, 8);
      const low = other ? raise(sim, 'storage', 28, 7) : null;
      standAt(sim, 20.5, 9.5);
      const k = kept(sim, 'breaker', 31.5, 6.5);
      const seconds = until(sim, 20, () => ((sim.state.player.hp = 100), k.mode === 'strike'));
      expect(seconds, String(other)).toBeGreaterThan(0);
      expect(k.prey).toBe(low?.id ?? 0);
      expect(whole(high)).toBe(true);
    }
  });

  it('gives up on one that something keeps it from for good, and leaves it alone for a while', () => {
    const sim = field();
    const s = raise(sim, 'wall', X, Y);
    const k = kept(sim, 'breaker', X - 6, Y + 0.5);
    // Held fast, wherever it tries to go.
    const held = until(sim, BREAKER.patience + 5, () => {
      Object.assign(k, { x: X - 6, y: Y + 0.5 });
      return k.mode !== 'wreck' && k.t > 0.5;
    });
    expect(held).toBeGreaterThan(BREAKER.patience - 1);
    standAt(sim, X - 12.5, Y + 0.5);
    Object.assign(k, { mode: 'circle', t: 0, until: 1 });
    expect(until(sim, 15, () => k.mode === 'strike' || k.mode === 'sweep')).toBeGreaterThan(0);
    expect(k.prey).toBe(0);
    // The player stays near enough for the fight to go on, but out of its way.
    run(sim, 2, () => ((sim.state.player.hp = 100), {}));
    standAt(sim, X - 6.5, Y - 8.5);
    expect(until(sim, BREAKER.tryAgain + 20, () => !whole(s), () => ((sim.state.player.hp = 100), {}))).toBeGreaterThan(0);
  });

  it('is not held off by a player behind the wall, but by one who is out there with it', () => {
    // The player stands a step behind the wall that it is after.
    const sim = field();
    const walls = pen(sim, X, Y, 3, 'stoneWall');
    standAt(sim, X + 0.4, Y + 1.5);
    const k = kept(sim, 'breaker', X - 1.5, Y + 1.5);
    expect(Math.hypot(k.x - sim.state.player.x, k.y - sim.state.player.y)).toBeLessThan(BREAKER.inTheWay);
    // At once, from where it stands.
    expect(until(sim, 4, () => !walls.every(whole))).toBeGreaterThan(0);
    expect(Math.hypot(k.x - (X - 1.5), k.y - (Y + 1.5))).toBeLessThan(0.5);
    run(sim, 11);
    expect(k.grudge).toBe(0);
    expect(walls.filter((w) => !whole(w)).map((w) => [w.x, w.y])).toEqual([[X - 1, Y + 1]]);
    expect(walls.find((w) => !whole(w))!.hp).toBeLessThan(380 - 4 * KEPT.breaker.damage);
    // Out in the open they are in its way.
    standAt(sim, k.x, k.y + 1.6);
    run(sim, 0.1);
    until(sim, 3, () => k.mode === 'circle');
    expect(k.grudge).toBeGreaterThan(0);
  });

  it('goes on exactly the same after a reload in the middle of it', () => {
    const sim = field();
    camp(sim, X + 2, Y);
    standAt(sim, X + 2.5, Y + 1.5);
    const foes = arriveTogether(sim, ['breaker', 'breaker', 'watcher', 'caller'], true);
    expect(foes.length).toBeGreaterThan(2);
    for (const k of foes) if (k.type !== 'caller') Object.assign(k, { mode: 'circle' });
    until(sim, 60, () => foes[0]!.mode === 'strike' && foes[0]!.prey > 0);
    foes[0]!.spared = [{ id: sim.state.structures[3]!.id, until: sim.state.tick + 100 }];
    const again = new Sim(cloneState(sim.state));
    for (const o of [sim, again]) run(o, 20);
    expect(hashState(again.state)).toBe(hashState(sim.state));
    expect(sim.state.structures.some((s) => s.done && !whole(s))).toBe(true);
  });
});

describe('a trap under a Kept', () => {
  const MODES: KeptMode[] = ['watch', 'circle', 'charge', 'strike', 'recover', 'flee', 'wreck'];

  it('costs it the same 30 whatever it is doing, and does not stop an arm that is up', () => {
    expect(SPIKES.damage).toBe(30);
    for (const mode of MODES) {
      const sim = field();
      raise(sim, 'spikeTrap', X, Y);
      const k = kept(sim, 'breaker', X + 0.5, Y + 0.5, { mode, until: 9, t: 0 });
      run(sim, 1 / 30);
      expect(k.hp, mode).toBe(KEPT.breaker.hp - 30);
      expect(sim.events.find((e) => e.type === 'keptHit'), mode).toMatchObject({ damage: 30, trap: true });
      if (mode === 'strike') expect(k.mode).toBe('strike');
    }
    // The same blow from the player goes by what it is doing.
    const sim = field();
    const k = kept(sim, 'breaker', X + 0.5, Y + 0.5, { mode: 'recover' });
    hurtKept(sim, k, 20, 0, -1);
    expect(k.hp).toBe(KEPT.breaker.hp - 30);
  });

  it('brings nobody down and sends no fighter off with a single step, or one that a Caller takes would end a raid', () => {
    for (const type of ['watcher', 'caller', 'breaker'] as const) {
      const sim = field();
      raise(sim, 'spikeTrap', X, Y);
      const k = kept(sim, type, X + 0.5, Y + 0.5, { mode: 'circle' });
      bind(sim, [k, kept(sim, 'watcher', X + 8, Y), kept(sim, 'watcher', X + 8, Y + 1), kept(sim, 'watcher', X + 8, Y + 2)]);
      run(sim, 1 / 30);
      expect(k.hp, type).toBe(KEPT[type].hp - SPIKES.damage);
      expect([k.mode === 'down', sim.state.groups[k.group]!.broken], type).toEqual([false, false]);
      // A Caller stays out of the fight anyway. The others go on with it.
      if (type !== 'caller') expect(isWounded(k), type).toBe(false);
    }
  });

  it('does not set a Breaker on the player, nor tell a Hollow where they are', () => {
    const sim = field();
    const wall = raise(sim, 'wall', X + 4, Y);
    raise(sim, 'spikeTrap', X, Y);
    const k = kept(sim, 'breaker', X - 1.5, Y + 0.5);
    expect(until(sim, 12, () => !whole(wall))).toBeGreaterThan(0);
    expect([k.hp, k.grudge]).toEqual([KEPT.breaker.hp - 30, 0]);

    const dark = field();
    raise(dark, 'spikeTrap', X, Y);
    const hollow = spawnKept(dark, 'hollow', X + 0.5, Y + 0.5);
    run(dark, 0.5);
    expect(hollow.hp).toBe(KEPT.hollow.hp - 30);
    // It does not go after its own wound either.
    expect(hollow.heard).toBeNull();
  });

  it('is heard by a Hollow nearby', () => {
    for (const [d, hears] of [[NOISE.trap - 1, true], [NOISE.trap + 1.5, false]] as const) {
      const sim = field();
      raise(sim, 'spikeTrap', X, Y);
      const hollow = spawnKept(sim, 'hollow', X + 0.5, Y + 0.5 - d);
      hollow.until = 999;
      kept(sim, 'watcher', X + 0.5, Y + 0.5, { mode: 'recover' });
      run(sim, 0.2);
      expect(hollow.heard !== null, String(d)).toBe(hears);
    }
  });

  it('counts for the nerve of its group, and can leave one lying to be dragged off', () => {
    let lying = 0;
    for (let seed = 1; seed <= 12; seed++) {
      const sim = field(seed);
      raise(sim, 'spikeTrap', X, Y);
      const foes = [0, 1, 2, 3].map((i) => kept(sim, 'watcher', X + 0.5 - (i ? 4 : 0), Y + 0.5 + i, { mode: 'recover', until: 1, hp: i ? 45 : 30 }));
      bind(sim, foes);
      run(sim, 1 / 30);
      const [first] = foes as [Kept];
      const g = sim.state.groups[first.group]!;
      expect([first.mode, g.down, g.broken]).toEqual(['down', 1, false]);
      if (first.dead) continue;
      lying++;
      const { hp } = first;
      // A body that is pulled over the spikes, or lies on them, sets nothing off. Whoever pulls it does.
      expect(until(sim, 8, () => foes.some((k) => k.mode === 'drag'))).toBeGreaterThan(0);
      until(sim, 10, () => !sim.state.kept.includes(first) || first.dead);
      expect(first.hp).toBe(hp);
    }
    expect(lying).toBeGreaterThan(2);
  });

  it('makes one that drags another let go', () => {
    const sim = field();
    const [helper, body] = [kept(sim, 'watcher', X + 0.5, Y - 1), kept(sim, 'watcher', X + 0.5, Y)];
    bind(sim, [helper, body, kept(sim, 'watcher', X + 6, Y - 6), kept(sim, 'watcher', X + 7, Y - 6)]);
    fell(sim, body);
    Object.assign(helper, { mode: 'drag', ward: body.id });
    const trap = raise(sim, 'spikeTrap', X, Y - 3);
    standAt(sim, X + 0.5, Y + 6.5);
    expect(until(sim, 3, () => helper.hp < KEPT.watcher.hp, () => ((helper.route = [{ x: trap.x + 0.5, y: trap.y + 0.5 }]), {}))).toBeGreaterThan(0);
    expect([helper.mode, helper.ward]).toEqual(['stagger', 0]);
  });
});

describe('bodies and what is built', () => {
  const inside = (sim: Sim, k: Kept) => !canStand(sim, sim.area, k.x, k.y, k.mode === 'down' ? 0.05 : KEPT[k.type].radius, heightAt(sim.area, Math.floor(k.x), Math.floor(k.y)));

  it('are never left inside a piece: pushed, hit, downed, dragged or called in, while a base goes up and down around them', () => {
    let drags = 0;
    let downs = 0;
    let arrived = 0;
    let built = 0;
    let broken = 0;
    for (let seed = 1; seed <= 8; seed++) {
      const sim = field(seed);
      const p = sim.state.player;
      const next = scriptedInputs(seed);
      standAt(sim, X + 2.5, Y + 0.5);
      for (let i = 0; i < 2400; i++) {
        p.hp = 100;
        const up = sim.state.kept.filter((k) => k.mode !== 'down');
        if (up.length < 3 && i % 30 === 0) {
          const come = arriveTogether(sim, ['breaker', 'caller', 'watcher', 'watcher'], seed % 2 === 0);
          arrived += come.length;
          for (const k of come) Object.assign(k, { mode: 'circle' });
          if (come[0]) sim.state.groups[come[0].group]!.size = 12;
        }
        if (i % 10 === 0) {
          const near = sim.rng.pick([p, ...sim.state.kept]);
          const kind = sim.rng.pick(['wall', 'wall', 'gate', 'storage', 'shelter', 'spikeTrap', 'campfire'] as const);
          try {
            // Weak enough for a Breaker to get through while it lasts.
            raise(sim, kind, Math.floor(near.x + sim.rng.range(-2, 2)), Math.floor(near.y + sim.rng.range(-2, 2))).hp = 20;
            built++;
          } catch {
            // No room there.
          }
        }
        if (sim.state.structures.length > 45) sim.state.structures.shift();
        sim.base.refresh();
        if (i % 40 === 0 && up.length) {
          const k = sim.rng.pick(up);
          fell(sim, k);
          if (!k.dead) downs++;
        }
        sim.step(next());
        for (const e of sim.events) {
          if (e.type === 'keptDrag') drags++;
          if (e.type === 'pieceGone' && e.broken) broken++;
        }
        for (const k of sim.state.kept) if (inside(sim, k)) throw new Error(`${k.type} ${k.mode} at ${k.x}, ${k.y} in game ${seed}, tick ${i}`);
        expect(canStand(sim, sim.area, p.x, p.y, PLAYER.radius, heightAt(sim.area, Math.floor(p.x), Math.floor(p.y)), 'player')).toBe(true);
      }
    }
    expect(built).toBeGreaterThan(500);
    expect(downs).toBeGreaterThan(50);
    expect(drags).toBeGreaterThan(20);
    expect(arrived).toBeGreaterThan(50);
    expect(broken).toBeGreaterThan(5);
  });

  it('are not lifted into a wall when the one that drags them goes round it', () => {
    const sim = field();
    for (let i = 0; i < 4; i++) raise(sim, 'wall', X, Y + i);
    const [helper, body] = [kept(sim, 'watcher', X + 1.6, Y + 1.5), kept(sim, 'watcher', X - 0.5, Y + 1.5)];
    fell(sim, body);
    Object.assign(helper, { mode: 'drag', ward: body.id });
    run(sim, 1 / 30);
    expect(inside(sim, body)).toBe(false);
    expect(Math.hypot(body.x - helper.x, body.y - helper.y)).toBeLessThan(PACK.haul + 0.1);
    expect(canHit(sim, sim.area, helper, body)).toBe(true);
  });

  it('keep a piece that is finished on top of one from shutting until it is gone', () => {
    const sim = field();
    const [k, friend] = [kept(sim, 'watcher', X + 0.5, Y + 0.5), kept(sim, 'watcher', X + 0.5, Y - 5)];
    fell(sim, k);
    expect(k.dead).toBe(false);
    const wall = raise(sim, 'wall', X, Y);
    run(sim, 0.2);
    expect([wall.done, wall.solid]).toEqual([true, false]);
    // It is carried off from there like from anywhere else, and then the wall shuts.
    expect(until(sim, 9, () => friend.mode === 'drag')).toBeGreaterThan(0);
    expect(until(sim, 9, () => wall.solid)).toBeGreaterThan(0);
    expect(gapTo(wall, k)).toBeGreaterThan(0);
  });
});

describe('those who come', () => {
  it('come although the player has shut themselves in, to the outside of the walls, and never onto anything built', () => {
    const sim = field();
    pen(sim, X, Y, 4);
    // A second yard, empty and shut, and snares on every second tile around.
    pen(sim, X + 14, Y - 14, 3);
    standAt(sim, X + 1.5, Y + 1.5);
    for (let y = Y - 24; y < Y + 24; y++) for (let x = X - 24; x < X + 24; x++) if ((x + y) % 2 && gapTo(sim.state.structures[0]!, { x, y }) > 8) tryRaise(sim, 'snare', x, y);
    let came = 0;
    for (let i = 0; i < 120; i++) {
      const k = arrive(sim, i % 3 ? 'watcher' : 'breaker');
      if (!k) continue;
      came++;
      expect(sim.base.at(sim.area, Math.floor(k.y) * sim.area.w + Math.floor(k.x))).toBeNull();
      expect(sim.paths.find(sim.area, k, { x: X - 3.5, y: Y + 1.5 }), `${k.x}, ${k.y}`).not.toBeNull();
      expect(sim.paths.find(sim.area, k, sim.state.player)).toBeNull();
    }
    expect(came).toBe(120);
  });

  it('tell a player behind walls from one on a ledge that nobody can climb', () => {
    const sim = newGame({ seed: 1, peaceful: true });
    const from = { x: 14.5, y: 21.5 };
    const ledge = { x: 34.5, y: 8.5 };
    expect(sim.paths.find(sim.area, from, ledge)).toBeNull();
    expect(sim.paths.shutOff(sim.area, from, ledge)).toBe(false);
    const open = bare(sim);
    const inside = { x: X + 1.5, y: Y + 1.5 };
    expect(open.paths.shutOff(open.area, from, inside)).toBe(false);
    pen(open, X, Y, 3);
    expect(open.paths.shutOff(open.area, from, inside)).toBe(true);
    // Somebody in there with the player is not kept from them.
    expect(open.paths.shutOff(open.area, { x: X + 0.5, y: Y + 0.5 }, inside)).toBe(false);
  });

  it('come just the same when the player stands beside a trunk, a rock or a crate in there', () => {
    const kinds = new Map<NodeKind, number>();
    const home = newGame({ seed: 1, peaceful: true });
    for (const n of home.area.nodes) {
      const { radius } = NODES[n.kind];
      if (!radius || (kinds.get(n.kind) ?? 0) >= 2) continue;
      const sim = newGame({ seed: 1, peaceful: true });
      const [x, y] = [Math.floor(n.x), Math.floor(n.y)];
      for (const o of sim.area.nodes) if (o !== n && Math.hypot(o.x - n.x, o.y - n.y) < 5) sim.nodeChange('test', o.tile).back = 1e9;
      const out = { x: X - 8.5, y: Y - 2.5 };
      const at = [0.8, 2.4, 3.9, 5.5].map((a) => ({ x: n.x + Math.cos(a) * (radius + PLAYER.radius + 0.01), y: n.y + Math.sin(a) * (radius + PLAYER.radius + 0.01) })).filter((p) => Math.floor(p.x) === x && Math.floor(p.y) === y);
      // One on a ledge may be out of reach anyway.
      const level = [0, 1, 2, 3, 4, 5, 6, 7, 8].every((i) => heightAt(sim.area, x - 1 + (i % 3), y - 1 + Math.floor(i / 3)) === heightAt(sim.area, x, y));
      if (!at.length || !level || !sim.paths.find(sim.area, out, { x: x - 0.5, y: y + 0.5 })) continue;
      for (const p of at) expect(sim.paths.shutOff(sim.area, out, p), `${n.kind} in the open`).toBe(false);
      const ring = [-2, -1, 0, 1, 2].flatMap((i) => [-2, -1, 0, 1, 2].filter((j) => Math.max(Math.abs(i), Math.abs(j)) === 2).map((j) => tryRaise(sim, 'wall', x + i, y + j)));
      if (ring.includes(null)) continue;
      kinds.set(n.kind, (kinds.get(n.kind) ?? 0) + 1);
      for (const p of at) {
        expect(sim.paths.shutOff(sim.area, out, p), `${n.kind} behind walls`).toBe(true);
        standAt(sim, p.x, p.y);
        for (let i = 0; i < 4; i++) expect(arrive(sim, 'watcher'), `${n.kind} at ${p.x}, ${p.y}`).not.toBeNull();
      }
    }
    expect([...kinds.keys()]).toEqual(expect.arrayContaining(['pine', 'birch', 'boulder', 'bush']));
  });

  it('break in, if a Breaker is with them', () => {
    const sim = field(3);
    pen(sim, X, Y, 3);
    standAt(sim, X + 1.5, Y + 1.5);
    const foes = arriveTogether(sim, ['breaker', 'watcher', 'watcher'], true);
    expect(foes).toHaveLength(3);
    for (const k of foes) k.bold = 99;
    expect(until(sim, 90, () => sim.state.player.hp < 100)).toBeGreaterThan(5);
    expect(sim.state.structures.length).toBeLessThan(16);
  });
});

describe('walls', () => {
  /** Two walls that touch at a corner, and places on either side of that. */
  const corner = () => {
    const sim = field();
    raise(sim, 'wall', X, Y);
    raise(sim, 'wall', X + 1, Y + 1);
    return sim;
  };
  // Straight across the corner, and as near to it as a line can be drawn.
  const lines = [0, 0.03, -0.03, 0.08, -0.08].flatMap((o) => [0.4, 0.55, 0.7, 1.1].map((d) => ({ a: { x: X + 1 + d + o, y: Y + 1 - d }, b: { x: X + 1 - d + o, y: Y + 1 + d } })));

  it('that touch at a corner let neither sight nor blows nor arrows nor a hand through', () => {
    const sim = corner();
    for (const { a, b } of lines) {
      expect(lineClear(sim, sim.area, a, b, 'sight'), JSON.stringify([a, b])).toBe(false);
      expect(canHit(sim, sim.area, b, a)).toBe(false);
      const v = Math.hypot(b.x - a.x, b.y - a.y);
      sim.state.arrows = [{ id: 900, area: 'test', x: a.x, y: a.y, prevX: a.x, prevY: a.y, vx: ((b.x - a.x) / v) * 18, vy: ((b.y - a.y) / v) * 18, left: 9, damage: 5 }];
      standAt(sim, a.x, a.y);
      until(sim, 1, () => {
        // It never gets to the other side.
        expect(sim.state.arrows.every((o) => o.x > X + 1 || o.y < Y + 1)).toBe(true);
        return !sim.state.arrows.length;
      });
      sim.state.drops = [{ id: 901, area: 'test', x: b.x, y: b.y, item: 'wood', n: 1, delay: 0, shed: true }];
      if (v < 1.8) expect(pickTarget(sim)).toBeNull();
      sim.state.drops = [];
    }
    // One of them alone hides nothing beside it.
    hurtStructure(sim, sim.state.structures[0]!, 999);
    expect(lineClear(sim, sim.area, { x: X + 1.4, y: Y + 0.6 }, { x: X + 0.6, y: Y + 1.4 }, 'sight')).toBe(true);
  });

  it('stop a dodge from every side and at every angle, and so does a gate a Kept', () => {
    for (let i = 0; i < 48; i++) {
      const sim = field();
      const s = raise(sim, i % 2 ? 'wall' : 'stoneWall', X, Y);
      const ang = (i * Math.PI) / 24;
      const p = sim.state.player;
      standAt(sim, X + 0.5 - Math.cos(ang) * 1.6, Y + 0.5 - Math.sin(ang) * 1.6);
      sim.step({ move: { x: Math.cos(ang), y: Math.sin(ang) }, action: false, dodge: true, quick: false, commands: [] });
      run(sim, 0.4, () => {
        expect(gapTo(s, p)).toBeGreaterThan(PLAYER.radius * 0.7);
        return { move: { x: Math.cos(ang), y: Math.sin(ang) } };
      });
    }
    // The lunge of a blow and the hop back are quick moves as well.
    const sim = field();
    const gate = raise(sim, 'gate', X, Y);
    standAt(sim, X + 1.35, Y + 0.5);
    const k = kept(sim, 'watcher', X - 0.4, Y + 0.5, { mode: 'strike', t: 0, facing: 0 });
    run(sim, 1);
    expect(gapTo(gate, k)).toBeGreaterThan(0.3);
    expect(sim.state.player.hp).toBe(100);
  });
});

describe('what is heard of building', () => {
  it.each<[string, number, (sim: Sim) => Partial<Input>]>([
    ['build', NOISE.build, (sim) => {
      mark(sim, 'wall', X, Y);
      sim.state.player.pack = [{ item: 'wood', n: 1 }];
      return { action: true };
    }],
    ['build', NOISE.build, (sim) => ({ commands: [{ type: 'dismantle', id: raise(sim, 'wall', X, Y).id }] })],
    ['wreck', NOISE.wreck, (sim) => blowAt(sim, 160)],
    ['collapse', NOISE.collapse, (sim) => blowAt(sim, 1)],
  ])('a %s carries %i m, and brings a Hollow', (kind, radius, begin) => {
    for (const [d, hears] of [[radius - 0.7, true], [radius + 0.7, false]] as const) {
      const sim = field();
      standAt(sim, X - 0.5, Y + 0.5);
      const hollow = spawnKept(sim, 'hollow', X + 0.5, Y + 0.5 - d);
      hollow.until = 999;
      const input = begin(sim);
      expect(until(sim, 1, () => sim.state.noises.some((n) => n.kind === kind && n.radius === radius), () => input)).toBeGreaterThanOrEqual(0);
      run(sim, 0.1);
      expect(hollow.heard !== null, `${d} m`).toBe(hears);
    }
  });

  /** A Breaker whose blow at a wall is about to land. */
  function blowAt(sim: Sim, hp: number): Partial<Input> {
    standAt(sim, FAR.x, FAR.y);
    const wall = raise(sim, 'wall', X, Y);
    wall.hp = hp;
    kept(sim, 'breaker', X - 0.9, Y + 0.5, { mode: 'strike', t: KEPT.breaker.windup - 0.1, facing: 0, prey: wall.id });
    return {};
  }
});

describe('the button among Kept, loose items and pieces', () => {
  /** A place beside a pine with room for something on every other side. The pine is to the east. */
  function clearing() {
    for (const { tile, kind, x, y } of newGame({ seed: 1, peaceful: true }).area.nodes) {
      if (kind !== 'pine') continue;
      const sim = newGame({ seed: 1, peaceful: true });
      for (const n of sim.area.nodes) if (n.tile !== tile) sim.nodeChange('test', n.tile).back = 1e9;
      const [cx, cy] = [Math.floor(x) - 1, Math.floor(y)];
      const h = sim.area.height[tile];
      if ([-2, -1, 0, 1].some((i) => [-1, 0, 1].some((j) => sim.area.height[(cy + j) * sim.area.w + cx + i] !== h))) continue;
      standAt(sim, cx + 0.5, cy + 0.5);
      if (pickTarget(sim)?.verb === 'chop') return { sim, cx, cy };
    }
    throw new Error('no such pine');
  }

  /** One that is down and stays there, beside the player, with a friend who only looks on. Alone it would have died. */
  function lying(sim: Sim, dx: number, dy: number): Kept {
    const { x, y } = sim.state.player;
    const k = kept(sim, 'watcher', x + dx, y + dy);
    kept(sim, 'watcher', x - 7, y, { mode: 'recover', until: 99 });
    fell(sim, k);
    expect(k.dead).toBe(false);
    k.until = 99;
    return k;
  }

  it('goes from the most pressing to what can wait, with everything within reach at once', () => {
    const { sim, cx, cy } = clearing();
    const { state } = sim;
    const p = state.player;
    const collector = raise(sim, 'collector', cx, cy - 1);
    collector.water = 3;
    const wall = mark(sim, 'wall', cx, cy + 1);
    const fire = raise(sim, 'campfire', cx - 1, cy - 1);
    // It burns well, but there is room for more.
    fire.burns = state.tick + FIRE.burns * 2 * 30;
    const other = mark(sim, 'stoneWall', cx - 1, cy + 1);
    // It lacks what is not in the bag.
    other.put = { wood: STRUCTURES.stoneWall.cost.wood! };
    const body = lying(sim, -0.9, -0.1);
    kept(sim, 'watcher', p.x - 1.2, p.y + 0.1, { mode: 'recover', until: 99 });
    const drop = { area: 'test' as const, x: p.x, y: p.y + 0.3, item: 'leaves' as const, n: 1 };
    state.drops = [{ ...drop, id: 901, delay: 9, wanted: true }, { ...drop, id: 902, delay: 9 }, { ...drop, id: 903, delay: 0 }];
    p.pack = [{ item: 'wood', n: 5 }];

    const seen: string[] = [];
    const next = (name: string, gone: () => void) => {
      const t = pickTarget(sim);
      seen.push(`${t?.verb}${t?.obstacle ? ' cannot' : ''}${t?.noted ? ' noted' : ''}`);
      expect(seen.at(-1), name).toBe(name);
      gone();
      sim.base.refresh();
    };
    next('attack', () => state.kept.pop());
    next('pickup', () => state.drops.pop());
    expect((pickTarget(sim) as { drop: { id: number } }).drop.id).toBe(902);
    next('pickup', () => state.drops.pop());
    next('pickup noted', () => state.drops.pop());
    // One that is down comes after what lies about, and before everything that will still be there later.
    expect(pickTarget(sim)).toMatchObject({ verb: 'attack', foe: body });
    next('attack', () => (state.kept = []));
    next('take', () => (collector.water = 0));
    expect(pickTarget(sim)).toMatchObject({ piece: wall });
    next('build', () => dismantle(sim, wall.id));
    next('chop', () => (sim.nodeChange('test', cy * sim.area.w + cx + 1).back = 1e9));
    expect(pickTarget(sim)).toMatchObject({ piece: fire });
    next('feed', () => (state.structures = state.structures.filter((s) => s !== fire)));
    expect(pickTarget(sim)).toMatchObject({ piece: other });
    next('build cannot', () => dismantle(sim, other.id));
    expect(pickTarget(sim)).toBeNull();
  });

  it('never finishes off a Kept under a thumb that went down for something else', () => {
    const cases: [string, (sim: Sim, cx: number, cy: number) => void][] = [
      ['the tree', () => {}],
      ['a wall', (sim, cx, cy) => {
        mark(sim, 'wall', cx, cy + 1);
        sim.state.player.pack = [{ item: 'wood', n: 1 }];
      }],
      ['a wall without wood', (sim, cx, cy) => {
        sim.nodeChange('test', cy * sim.area.w + cx + 1).back = 1e9;
        mark(sim, 'wall', cx, cy + 1);
      }],
      ['nothing', (sim, cx, cy) => void (sim.nodeChange('test', cy * sim.area.w + cx + 1).back = 1e9)],
      ['a loose item', (sim) => {
        const p = sim.state.player;
        sim.state.drops.push({ id: 900, area: 'test', x: p.x, y: p.y + 1.2, item: 'stone', n: 1, delay: 0 });
      }],
    ];
    for (const [name, prepare] of cases) {
      const { sim, cx, cy } = clearing();
      prepare(sim, cx, cy);
      run(sim, 0.2, { action: true });
      const k = lying(sim, -1, 0);
      // Nearly as long as it would live.
      run(sim, PACK.downTime - 1, { action: true });
      expect([k.dead, sim.state.kept.includes(k)], name).toEqual([false, true]);
      run(sim, 0.1);
      sim.state.structures = [];
      sim.state.drops = [];
      sim.base.refresh();
      // A press of its own does.
      expect(until(sim, 2, () => k.dead, () => ({ action: true })), name).toBeGreaterThanOrEqual(0);
    }
  });

  /** Beside something on the map, with nothing else near, and somebody lying within reach. */
  function lyingBeside(kind: NodeKind): { sim: Sim; k: Kept } {
    const sim = newGame({ seed: 1, peaceful: true });
    const tile = beside(sim, kind);
    for (const n of sim.area.nodes) if (n.tile !== tile) sim.nodeChange('test', n.tile).back = 1e9;
    // Nearly on the same spot, so that no step in the ground comes between them.
    return { sim, k: lying(sim, 0.2, 0.2) };
  }
  const finish = (sim: Sim, k: Kept) => {
    // Offered as soon as the thumb comes up, so nothing but the press kept the player from it.
    run(sim, 1 / 30);
    expect(pickTarget(sim)).toMatchObject({ verb: 'attack', foe: k });
    expect(until(sim, 2, () => k.dead, () => ({ action: true }))).toBeGreaterThanOrEqual(0);
  };

  it.each(['reeds', 'crate', 'driftwood'] as const)('nor under one that went down for %s, though it goes on to gather what falls out', (kind) => {
    const { sim, k } = lyingBeside(kind);
    // It goes before the reeds, so it falls just after the thumb went down for them.
    const all = sim.state.kept;
    sim.state.kept = [];
    run(sim, 0.2, { action: true });
    sim.state.kept = all;
    let got = 0;
    run(sim, PACK.downTime - 1, () => {
      got += sim.events.filter((e) => e.type === 'pickup').length;
      return { action: true };
    });
    expect(k.dead).toBe(false);
    expect(got).toBeGreaterThan(0);
    finish(sim, k);
  });

  it('nor under one that went down for a loose item, also in the middle of a dodge, a meal or a stroke', () => {
    const busy: [string, Partial<Input>][] = [['standing', {}], ['a dodge', { dodge: true }], ['a meal', { quick: true }], ['a stroke', { action: true }]];
    for (const [name, input] of busy) {
      const { sim, k } = lyingBeside('pine');
      const p = sim.state.player;
      p.pack = [{ item: 'berries', n: 3 }];
      p.needs.hunger = 30;
      const all = sim.state.kept;
      sim.state.kept = [];
      run(sim, 1 / 30, input);
      run(sim, 1 / 30);
      expect([name, p.act !== null || p.dodge !== null]).toEqual([name, name !== 'standing']);
      sim.state.nodes.test = Object.fromEntries(sim.area.nodes.map((n) => [n.tile, { back: 1e9 }]));
      const stone = () => sim.state.drops.push({ id: sim.id(), area: 'test', x: p.x, y: p.y, item: 'stone', n: 1, delay: 0 });
      stone();
      run(sim, 2 / 30, { action: true });
      expect([name, count(p.pack, 'stone')]).toEqual([name, 1]);
      // They end up right beside it.
      Object.assign(k, { x: p.x + 0.2, y: p.y });
      sim.state.kept = all;
      run(sim, 2, { action: true });
      stone();
      run(sim, 2, { action: true });
      expect([name, k.dead, count(p.pack, 'stone')]).toEqual([name, false, 2]);
      finish(sim, k);
    }
  });

  it('nor under a second press that came in the middle of the blow that brought it down', () => {
    const { sim, k } = lyingBeside('pine');
    Object.assign(k, { mode: 'recover', hp: 1, t: 0 });
    run(sim, 1 / 30, { action: true });
    run(sim, 1 / 30);
    expect(sim.state.player.act?.kind).toBe('attack');
    const { chance } = sim.rng;
    sim.rng.chance = () => true;
    run(sim, 0.4, { action: true });
    sim.rng.chance = chance;
    expect([k.mode, k.dead]).toEqual(['down', false]);
    run(sim, 3, { action: true });
    expect(k.dead).toBe(false);
    finish(sim, k);
  });

  /** Beside a storage box, in the middle of a dodge or a meal. `by` moves the player without breaking that off. */
  function boxWhile(input: Partial<Input>): { sim: Sim; box: Structure; by: (dx: number) => void; opened: () => number } {
    const sim = field();
    const p = sim.state.player;
    p.pack = [{ item: 'berries', n: 3 }];
    p.needs.hunger = 30;
    const box = raise(sim, 'storage', X, Y);
    const by = (dx: number) => Object.assign(p, { x: X + dx, y: Y + 0.5, vx: 0, vy: 0 });
    by(-0.6);
    run(sim, 2 / 30, input);
    by(-0.6);
    expect(p.act !== null || p.dodge !== null).toBe(true);
    expect(pickTarget(sim)).toMatchObject({ verb: 'store', piece: box });
    return { sim, box, by, opened: () => sim.events.filter((e) => e.type === 'openBox').length };
  }

  it.each([['a dodge', { dodge: true }], ['a meal', { quick: true }]] as const)('nor under one that went down for a storage box in the middle of %s', (_, input) => {
    const { sim, by, opened } = boxWhile(input);
    run(sim, 1 / 30, { action: true });
    // The box is out of reach before the hands are free, and somebody lies there instead.
    by(-6);
    const k = lying(sim, 0.8, 0);
    let n = 0;
    run(sim, 4, () => {
      if (sim.state.player.dodge) by(-6);
      n += opened();
      return { action: true };
    });
    expect([k.dead, n]).toEqual([false, 0]);
    finish(sim, k);
  });

  it.each([['a dodge', { dodge: true }], ['a meal', { quick: true }]] as const)('but the box opens after such a press, once, if it is in reach when the hands are free', (_, input) => {
    const { sim, by, opened } = boxWhile(input);
    let n = 0;
    run(sim, 4, () => {
      by(-0.6);
      n += opened();
      return { action: true };
    });
    expect(n).toBe(1);
  });

  it('but a press on it in the middle of a dodge or a meal is carried out afterwards', () => {
    for (const input of [{ dodge: true }, { quick: true }]) {
      const { sim, k } = lyingBeside('reeds');
      const p = sim.state.player;
      p.pack = [{ item: 'berries', n: 3 }];
      p.needs.hunger = 30;
      run(sim, 2 / 30, input);
      run(sim, 3, () => (Object.assign(k, k.mode === 'down' && { x: p.x + 0.2, y: p.y }), { action: true }));
      expect([Object.keys(input), k.dead]).toEqual([Object.keys(input), true]);
    }
  });

  it('throws no wood into a fire that a held thumb comes to with nothing in reach', () => {
    const sim = field();
    const fire = raise(sim, 'campfire', X, Y);
    fire.burns = 0;
    sim.base.refresh();
    const p = sim.state.player;
    p.pack = [{ item: 'wood', n: 5 }];
    standAt(sim, X - 6.5, Y + 0.5);
    run(sim, 3, () => ({ move: { x: 1, y: 0 }, action: true }));
    expect(pickTarget(sim)).toBeNull();
    expect([p.pack[0]!.n, fire.burns]).toEqual([5, 0]);
    run(sim, 0.1);
    expect(until(sim, 2, () => fire.burns! > 0, () => ({ action: true }))).toBeGreaterThanOrEqual(0);
    expect(p.pack[0]!.n).toBe(4);
  });

  it('is not taken by a piece in the middle of a fight, though the Kept hops out of reach', () => {
    const { sim, cx, cy } = clearing();
    const p = sim.state.player;
    p.pack = [{ item: 'wood', n: 9 }];
    const wall = mark(sim, 'wall', cx, cy + 1);
    const k = kept(sim, 'watcher', p.x - 1.2, p.y, { mode: 'recover', until: 99, hp: 999 });
    let gone = 0;
    run(sim, 6, (s) => {
      // In and out of reach, a second each.
      const away = Math.floor(s.state.tick / 30) % 2 === 1;
      if (away) gone++;
      Object.assign(k, { x: p.x - (away ? 4 : 1.2), y: p.y, mode: 'recover', until: 99, t: 0 });
      return { action: true };
    });
    expect(gone).toBeGreaterThan(60);
    expect(k.hp).toBeLessThan(999);
    expect([wall.put, p.pack[0]!.n]).toEqual([{}, 9]);
    run(sim, 0.1);
    k.x = p.x - 6;
    run(sim, 0.6, { action: true });
    expect(wall.put.wood).toBeGreaterThan(0);
  });
});

describe('the button for somebody who runs to a damaged wall', () => {
  /** A damaged wall straight ahead that is half a metre out of reach, and a pine at arm's length beside the player. Raiders are about, but not near. */
  function besidePine(raid = true) {
    for (const n of newGame({ seed: 1, peaceful: true }).area.nodes) {
      if (n.kind !== 'pine') continue;
      const sim = field();
      const [x, y] = [Math.floor(n.x), Math.floor(n.y)];
      const wall = tryRaise(sim, 'wall', x + 2, y + 1);
      if (!wall || ![0, 1].every((i) => heightAt(sim.area, x + i, y + 1) === heightAt(sim.area, x, y))) continue;
      delete sim.state.nodes.test![n.tile];
      sim.paths.changed('test');
      wall.hp = 20;
      const k = kept(sim, 'watcher', x + 12.5, y + 1.5, { mode: 'recover', until: 1e9 });
      if (raid) bind(sim, [k], true);
      const p = sim.state.player;
      p.pack = [{ item: 'wood', n: 9 }, { item: 'stoneAxe', n: 1 }];
      const face = (at: { x: number; y: number }) => (p.facing = Math.atan2(at.y - p.y, at.x - p.x));
      standAt(sim, x + 0.4, y + 1.5);
      face(middleOf(wall));
      return { sim, p, wall, k, tree: n, face };
    }
    throw new Error('no pine with level ground beside it');
  }
  const verb = (sim: Sim) => pickTarget(sim)?.verb ?? null;

  it('waits for the wall in a raid instead of turning to a tree beside them', () => {
    const calm = besidePine(false);
    expect(verb(calm.sim)).toBe('chop');
    const { sim, p, wall, k, tree, face } = besidePine();
    expect(gapTo(wall, p)).toBeGreaterThan(1.15);
    expect(verb(sim)).toBeNull();
    // It is for whatever they look at. A few steps on it is for the wall.
    face(tree);
    expect(verb(sim)).toBe('chop');
    // And for the tree as well if they look at neither.
    p.facing = 1;
    expect(verb(sim)).toBe('chop');
    face(middleOf(wall));
    p.x += 0.6;
    expect(verb(sim)).toBe('repair');
    p.x -= 0.6;
    // It does not wait for a wall that is whole, that they could do nothing about, or that nobody is after any more.
    for (const change of [() => (wall.hp = STRUCTURES.wall.hp), () => (p.pack = p.pack.filter((o) => o.item !== 'wood')), () => (sim.state.groups[k.group]!.broken = true)]) {
      const was = structuredClone(sim.state);
      change();
      expect(verb(sim), String(change)).toBe('chop');
      wall.hp = 20;
      p.pack = was.player.pack;
      Object.assign(sim.state.groups, was.groups);
      expect(verb(sim)).toBeNull();
    }
  });

  it('still takes what is urgent, in the same place', () => {
    const { sim, p, k } = besidePine();
    sim.state.drops.push({ id: sim.id(), area: 'test', x: p.x, y: p.y + 1.2, item: 'wood', n: 1, delay: 0 });
    expect(verb(sim)).toBe('pickup');
    Object.assign(k, { x: p.x + 0.9, y: p.y, prevX: p.x + 0.9, prevY: p.y });
    expect(verb(sim)).toBe('attack');
  });

  it('with the thumb down on the way repairs as soon as they are there, and fells nothing', () => {
    const seconds = (raid: boolean) => {
      const { sim, wall, tree } = besidePine(raid);
      const t = until(sim, 9, () => wall.hp > 20, () => ({ move: { x: gapTo(wall, sim.state.player) > 0.5 ? 1 : 0, y: 0 }, action: true }));
      return { t, tree: sim.state.nodes.test?.[tree.tile] };
    };
    const { t, tree } = seconds(true);
    expect(t).toBeGreaterThan(0);
    expect(t).toBeLessThan(1);
    expect(tree).toBeUndefined();
    // Otherwise the tree comes first, as at any other time of work.
    expect(seconds(false).t).toBeGreaterThan(t + 0.5);
  });

  it('does not open the box that stands in front of the wall, unless there is no raid or they look at the box', () => {
    const verbs = [true, false].map((raid) => {
      const { sim, p, wall, face } = besidePine(raid);
      const box = raise(sim, 'storage', wall.x - 1, wall.y + 1);
      p.x += 0.5;
      p.y += 0.2;
      face(middleOf(wall));
      expect(gapTo(box, p)).toBeLessThan(1);
      const ahead = verb(sim);
      face(middleOf(box));
      return [ahead, verb(sim)];
    });
    expect(verbs).toEqual([['repair', 'store'], ['store', 'store']]);
  });

  it('does not offer to cook at the fire beside them before the wall has been seen to', () => {
    const verbs = [true, false].map((raid) => {
      const { sim, p, wall, tree, face } = besidePine(raid);
      // The pine is felled, and they have something for the pot.
      sim.nodeChange('test', tree.tile).back = 1e9;
      sim.paths.changed('test');
      const fire = raise(sim, 'campfire', wall.x - 1, wall.y + 1);
      fire.burns = sim.state.tick + 30 * (FIRE.low + 60);
      sim.base.refresh();
      p.pack.push({ item: 'rawMeat', n: 2 });
      p.x += 0.5;
      p.y -= 0.1;
      face(middleOf(wall));
      wall.hp = STRUCTURES.wall.hp;
      const whole = verb(sim);
      wall.hp = 20;
      p.x -= 0.2;
      return [whole, verb(sim)];
    });
    expect(verbs).toEqual([['cook', null], ['cook', 'cook']]);
  });

  it('waits as well while raiders whom they have slipped away from are on their way back, but not once those have given up', () => {
    const { sim, k } = besidePine(false);
    sim.state.kept.splice(sim.state.kept.indexOf(k), 1);
    const { attention } = sim.state;
    const raid = { since: 0, at: sim.state.tick + 600, from: 0, group: 0, over: false };
    for (const [now, wants] of [[raid, 'chop'], [{ ...raid, left: ['breaker'] }, null], [{ ...raid, left: ['breaker'], over: true }, 'chop'], [null, 'chop']] as const) {
      attention.raid = now && structuredClone(now) as typeof raid;
      expect(verb(sim), JSON.stringify(now)).toBe(wants);
    }
  });

  /** The same with something right between them and the wall, or `off` metres to the side of the line, and the wall still out of reach. */
  function behind(what: 'pine' | 'boulder' | 'storage', off = 0) {
    const kind = what === 'storage' ? 'pine' : what;
    // A pine is so thin that a wall right behind it is in reach.
    const next = what === 'pine' ? 2 : 1;
    for (const n of newGame({ seed: 1, peaceful: true }).area.nodes) {
      if (n.kind !== kind) continue;
      const sim = field();
      const [x, y] = [Math.floor(n.x), Math.floor(n.y)];
      const level = [-2, -1, 0, 1].every((i) => [-1, 0, 1].every((j) => heightAt(sim.area, x + i, y + j) === heightAt(sim.area, x, y) && canStand(sim, sim.area, x + i + 0.5, y + j + 0.5, 0.3, heightAt(sim.area, x, y), 'player')));
      const wall = level ? tryRaise(sim, 'wall', x + next, y) : null;
      if (!wall) continue;
      if (what === 'storage') raise(sim, 'storage', x, y);
      else delete sim.state.nodes.test![n.tile];
      sim.paths.changed('test');
      wall.hp = 20;
      bind(sim, [kept(sim, 'watcher', x + 12.5, y + 0.5, { mode: 'recover', until: 1e9 })], true);
      const p = sim.state.player;
      p.pack = [{ item: 'wood', n: 9 }, { item: 'stoneAxe', n: 1 }, { item: 'stonePick', n: 1 }];
      const [cx, cy] = what === 'storage' ? [x + 0.5, y + 0.5] : [n.x, n.y];
      const m = middleOf(wall);
      const way = Math.atan2(m.y - cy, m.x - cx);
      // As near to it as one can get.
      const far = PLAYER.radius + (what === 'storage' ? 0.51 : Math.sqrt((NODES[n.kind].radius + PLAYER.radius) ** 2 - off * off) - PLAYER.radius + 0.01);
      standAt(sim, cx - Math.cos(way) * far - Math.sin(way) * off, cy - Math.sin(way) * far + Math.cos(way) * off, way);
      return { sim, p, wall, tile: n.tile };
    }
    throw new Error(`no ${what} with level ground around it`);
  }

  it.each([['pine', 'chop'], ['boulder', 'mine'], ['storage', 'store']] as const)('still offers what stands right in the way there (%s)', (what, wants) => {
    const { sim, p, wall } = behind(what);
    expect(gapTo(wall, p)).toBeGreaterThan(1.15);
    expect(verb(sim)).toBe(wants);
    // Without it the raid would change nothing, and with the wall in reach that goes first.
    for (const g of Object.values(sim.state.groups)) g.broken = true;
    expect(verb(sim)).toBe(wants);
    for (const g of Object.values(sim.state.groups)) g.broken = false;
    p.x = wall.x - 1.1;
    expect(verb(sim)).toBe('repair');
  });

  it('with the thumb down gets one who pushes on against the middle of a tree or a boulder through to the wall, without a stop on the way', () => {
    for (const what of ['pine', 'boulder'] as const) {
      const { sim, p, wall, tile } = behind(what);
      let idle = 0;
      let longest = 0;
      const t = until(sim, 9, () => {
        idle = p.act || Math.hypot(p.x - p.prevX, p.y - p.prevY) > 0.01 ? 0 : idle + 1 / 30;
        longest = Math.max(longest, idle);
        return wall.hp > 20;
      }, () => {
        const m = middleOf(wall);
        const d = Math.hypot(m.x - p.x, m.y - p.y);
        return { move: gapTo(wall, p) > 0.5 ? { x: (m.x - p.x) / d, y: (m.y - p.y) / d } : { x: 0, y: 0 }, action: true };
      });
      expect(t, what).toBeGreaterThan(0);
      expect(longest, what).toBeLessThan(0.3);
      expect(sim.state.nodes.test?.[tile]?.back, what).toBeDefined();
    }
  });

  it('does not fell a tree that they only meet with their shoulder: they are round it at once', () => {
    const { sim, p, wall, tile } = behind('pine', 0.3);
    expect(verb(sim)).toBeNull();
    const t = until(sim, 9, () => wall.hp > 20, () => {
      const m = middleOf(wall);
      const d = Math.hypot(m.x - p.x, m.y - p.y);
      return { move: gapTo(wall, p) > 0.5 ? { x: (m.x - p.x) / d, y: (m.y - p.y) / d } : { x: 0, y: 0 }, action: true };
    });
    expect(t).toBeGreaterThan(0);
    expect(t).toBeLessThan(1.5);
    expect(sim.state.nodes.test?.[tile]).toBeUndefined();
  });

  /** The test map with all that grows on it, a damaged wall, and somebody with a bag full of wood who looks at it while raiders are on their way back. */
  function amongTrees(wx: number, wy: number, x: number, y: number) {
    const sim = newGame({ seed: 1, peaceful: true });
    night(sim);
    const wall = tryRaise(sim, 'wall', wx, wy);
    if (!wall) return null;
    wall.hp = 20;
    const m = middleOf(wall);
    standAt(sim, x, y, Math.atan2(m.y - y, m.x - x));
    sim.state.player.pack = [{ item: 'wood', n: 20 }, { item: 'stoneAxe', n: 1 }, { item: 'stonePick', n: 1 }];
    Object.assign(sim.state.attention, { turned: turnOf(sim), raid: { since: 0, at: 1e9, from: 0, group: 0, over: false, left: ['breaker'] } });
    return { sim, wall };
  }
  /** Pushes on toward the wall until it is mended. `each` is called whenever the hands are free. */
  function pushOn({ sim, wall }: { sim: Sim; wall: Structure }, action: boolean, each: (moved: number) => void = () => {}, seconds = 9): number {
    const p = sim.state.player;
    const m = middleOf(wall);
    return until(sim, seconds, () => {
      if (!p.act) each(Math.hypot(p.x - p.prevX, p.y - p.prevY));
      return wall.hp > 20;
    }, () => {
      const d = Math.hypot(m.x - p.x, m.y - p.y);
      return { move: gapTo(wall, p) > 0.5 ? { x: (m.x - p.x) / d, y: (m.y - p.y) / d } : { x: 0, y: 0 }, action };
    });
  }

  it('offers one of the two trunks that they are wedged between with the wall just out of reach, also before the thumb is down', () => {
    const { sim, wall } = amongTrees(21, 29, 19.7, 28.54)!;
    const p = sim.state.player;
    expect(pushOn({ sim, wall }, false, undefined, 3)).toBe(-1);
    expect(Math.hypot(p.x - p.prevX, p.y - p.prevY)).toBe(0);
    expect(gapTo(wall, p)).toBeGreaterThan(1.15);
    expect(pickTarget(sim)).toMatchObject({ verb: 'chop' });
    // Nor is it empty for whoever lets go of the stick to press.
    run(sim, 0.5);
    expect(pickTarget(sim)).not.toBeNull();
    expect(pushOn({ sim, wall }, true)).toBeGreaterThan(0);
  });

  it('is never empty for whoever is held up on the way, from 500 places beside a trunk or a boulder, and is for no tree where the wall can be reached', () => {
    const { area } = newGame({ seed: 1, peaceful: true });
    const empty = newGame({ seed: 1, peaceful: true });
    const solid = area.nodes.filter((n) => NODES[n.kind].radius > 0);
    const rng = Rng.seeded(1);
    let offered = 0;
    let starts = 0;
    while (starts < 500) {
      // The wall is somewhere behind it.
      const n = rng.pick(solid);
      const a = rng.range(-Math.PI, Math.PI);
      const off = NODES[n.kind].radius + PLAYER.radius + rng.range(0.02, 0.5);
      const [x, y] = [n.x - Math.cos(a) * off, n.y - Math.sin(a) * off];
      const [b, far] = [a + rng.range(-0.8, 0.8), rng.range(0.6, 1.6)];
      const [wx, wy] = [Math.floor(n.x + Math.cos(b) * far), Math.floor(n.y + Math.sin(b) * far)];
      const h = heightAt(area, Math.floor(x), Math.floor(y));
      if (Math.abs(heightAt(area, wx, wy) - h) > 1 || !canStand(empty, area, x, y, PLAYER.radius, h, 'player') || obstacleDepth(empty, area, x, y, PLAYER.radius) > 0) continue;
      const start = amongTrees(wx, wy, x, y);
      if (!start) continue;
      starts++;
      const { sim, wall } = start;
      const where = `from ${x.toFixed(2)}, ${y.toFixed(2)} to the wall at ${wx}, ${wy}`;
      let idle = 0;
      const look = (moved: number) => {
        const target = pickTarget(sim);
        idle = moved < 0.01 && !target ? idle + 1 : 0;
        expect(idle, where).toBeLessThan(5);
        if (!target || !('node' in target)) return;
        offered++;
        // Were the wall in reach, it would be offered if only the tree were gone.
        sim.nodeChange('test', target.node).back = 1e9;
        expect(pickTarget(sim)?.verb, where).not.toBe('repair');
        delete sim.state.nodes.test![target.node];
      };
      pushOn(start, false, look, 1.5);
      expect(pushOn(start, true, look), where).toBeGreaterThan(-1);
      expect(wall.hp).toBeGreaterThan(20);
    }
    expect(offered).toBeGreaterThan(50);
  });
});
