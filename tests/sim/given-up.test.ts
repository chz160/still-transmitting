import { describe, expect, it } from 'vitest';
import { AFTER } from '../../src/data/after.ts';
import { ATTENTION, type Stage } from '../../src/data/attention.ts';
import { TIME } from '../../src/data/light.ts';
import { SLEEP } from '../../src/data/sleep.ts';
import { QUIET_OUT } from '../../src/data/regions.ts';
import { PACK, TICK_RATE } from '../../src/data/tuning.ts';
import { cloneState, hashState } from '../../src/sim/save.ts';
import { Sim } from '../../src/sim/sim.ts';
import { pickTarget } from '../../src/sim/systems/context.ts';
import { hurtKept } from '../../src/sim/systems/kept.ts';
import { bind } from '../../src/sim/systems/keptGroup.ts';
import { spawnKept } from '../../src/sim/systems/keptArrive.ts';
import { giveUp, isHeldOff, isQuiet } from '../../src/sim/systems/keptLeave.ts';
import { fireAt } from '../../src/sim/systems/keptMove.ts';
import { sleep, sleepProblem } from '../../src/sim/systems/sleep.ts';
import { removePiece } from '../../src/sim/systems/structures.ts';
import { nextSurvivor } from '../../src/sim/systems/survivors.ts';
import { dayTime } from '../../src/sim/systems/time.ts';
import { catchBreath } from '../../src/sim/systems/ways.ts';
import { idleInput, type Kept, type SimEvent } from '../../src/sim/types.ts';
import { standAt } from '../helpers/build.ts';
import { evening } from '../helpers/night.ts';

/** Visitors who cannot get at somebody at home, because of a fire or closed walls, go away for the night (#216). */

type Where = { walls?: boolean; fire?: boolean };

function light(sim: Sim, on: boolean): void {
  for (const s of sim.state.structures) if (s.burns !== undefined) s.burns = on ? 1e9 : 0;
  sim.base.refresh();
}

/** Somebody at home beside their fireplace, in the evening. */
function home(stage: Stage, { walls = true, fire = true }: Where = {}, { seed = 1, from = undefined as number | undefined } = {}): Sim {
  const sim = evening(stage, { seed, site: seed % 4, fires: 1, ...(from && { from }) });
  if (!walls) sim.state.structures = sim.state.structures.filter((s) => s.kind !== 'wall' && s.kind !== 'gate');
  light(sim, fire);
  const f = sim.state.structures.find((s) => s.kind === 'campfire')!;
  const [dx, dy] = ([[1.5, 0.5], [-0.5, 0.5], [0.5, 1.5], [0.5, -0.5], [1.5, 1.5], [-0.5, -0.5]] as const).find(([x, y]) => sim.paths.open(sim.area, Math.floor(f.x + x), Math.floor(f.y + y)))!;
  standAt(sim, f.x + dx, f.y + dy);
  return sim;
}

/** Lets time pass for somebody who stands where they are and whom nothing can hurt. Stops when `done`, and returns what happened. */
function wait(sim: Sim, seconds: number, done: (sim: Sim) => boolean = () => false): { events: SimEvent[]; lost: number; left: number } {
  const p = sim.state.player;
  const { x, y } = p;
  const events: SimEvent[] = [];
  let lost = 0;
  for (let i = 0; i < seconds * TICK_RATE; i++) {
    Object.assign(p, { x, y, hp: 100, needs: { hunger: 100, thirst: 100, warmth: 100 } });
    sim.step(idleInput());
    lost += 100 - p.hp;
    events.push(...sim.events);
    if (done(sim)) return { events, lost, left: i / TICK_RATE };
  }
  return { events, lost, left: -1 };
}
const count = (events: readonly SimEvent[], type: SimEvent['type']) => events.filter((e) => e.type === type).length;
const away = (sim: Sim, k: Kept) => Math.hypot(k.x - sim.state.player.x, k.y - sim.state.player.y);
const refused = (sim: Sim) => ['enemyNear', 'enemyWaits', 'fireLow'].includes(sleepProblem(sim) ?? '');
/** Lets them come, and waits until one of them is at the edge. */
function atTheEdge(stage: Stage = 'watch', where: Where = {}, seed = 1): Sim {
  const sim = home(stage, where, { seed });
  expect(wait(sim, 150, (s) => s.state.kept.some((k) => k.mode === 'circle')).left).toBeGreaterThan(0);
  return sim;
}
/** How many raiders come on the first eight seeds if nobody tells anybody of a fire, as it was before #216. */
const SIZES = [5, 4, 4, 4, 4, 4, 4, 4];
const SEEDS = [...Array(20).keys()].map((i) => i + 1);

describe('visitors who cannot get at somebody at home', () => {
  const cases = ([['a fire', { walls: false }], ['closed walls', { fire: false }], ['both', {}]] as [string, Where][]).flatMap(([name, where]) => (['watch', 'scout', 'probe'] as const).map((stage) => ({ name, where, stage })));

  it.each(cases)('go away while one waits: $name, $stage', { meta: { seconds: 60 } }, ({ where, stage }) => {
    const stretches: number[] = [];
    let knocks = 0;
    let left = 0;
    for (const seed of SEEDS) {
      // The first group that has a set time in the night.
      const sim = home(stage, where, { seed, from: 340 });
      let now = 0;
      let quiet = 0;
      const before = stretches.length;
      // What comes after that is asked for below. Here the answer is there as soon as they have been gone for a moment. Now and then one takes long to find its way to them.
      const { events, lost } = wait(sim, stage === 'watch' ? 120 : 75, (s) => {
        if (!refused(s) && now) stretches.push(now / TICK_RATE);
        now = refused(s) ? now + 1 : 0;
        quiet = stretches.length > before && !now && s.state.kept.every((k) => k.mode === 'flee') ? quiet + 1 : 0;
        return quiet > 3 * TICK_RATE;
      });
      expect(now, `seed ${seed}: somebody is still there`).toBe(0);
      expect(lost, `seed ${seed}`).toBe(0);
      if (stage === 'scout') expect(count(events, 'flagged') + count(events, 'keptSignal'), `seed ${seed}: what scouts do`).toBeGreaterThan(1);
      knocks += count(events, 'pieceHit');
      left += count(events, 'keptLeave');
      // Only a fire gives away where somebody lives, and that once.
      expect(events.flatMap((e) => (e.type === 'keptLeave' ? [e.told] : [])).filter(Boolean).length, `seed ${seed}`).toBe(where.fire === false ? 0 : Math.min(1, count(events, 'keptLeave')));
      expect(count(events, 'keptBreak'), `seed ${seed}`).toBe(0);
    }
    stretches.sort((a, b) => a - b);
    console.log(`${stage}: sleep refused for ${stretches[stretches.length >> 1]!.toFixed(0)} s in the middle, ${stretches.at(-1)!.toFixed(0)} at most`);
    expect(stretches.at(-1)).toBeLessThan(45);
    // They are told of, unless they ran from what they did. Now and then one has found no way to come near.
    if (stage !== 'probe') expect(left).toBeGreaterThanOrEqual(SEEDS.length - 2);
    // It is a wait that is felt.
    if (stage === 'watch') expect(stretches.at(-1)).toBeGreaterThan(PACK.edgeTime);
    if (stage === 'probe') expect(knocks).toBeGreaterThan(where.walls === false ? 0 : 10);
  });

  it('stay all night in the open, and hurt whoever stands there', { meta: { seconds: 60 } }, () => {
    for (const stage of ['watch', 'scout'] as const) {
      for (const seed of SEEDS.slice(0, 5)) {
        const sim = home(stage, { walls: false, fire: false }, { seed, from: 340 });
        const { events, lost } = wait(sim, 100);
        expect(count(events, 'keptLeave'), `${stage}, seed ${seed}`).toBe(0);
        expect(lost, `${stage}, seed ${seed}`).toBeGreaterThan(0);
        expect(refused(sim), `${stage}, seed ${seed}`).toBe(true);
      }
    }
  });

  it('do not come again in the same night, and others may from the next morning on', () => {
    const sim = atTheEdge();
    wait(sim, 100, (s) => s.events.some((e) => e.type === 'keptLeave') && dayTime(s) > 346);
    const old = new Set(sim.state.kept.map((k) => k.id));
    const { left } = wait(sim, TIME.day - dayTime(sim) - 1, (s) => s.state.kept.some((k) => !old.has(k.id)));
    // Only the one whose time in the night is set.
    if (left >= 0) expect(dayTime(sim)).toBeCloseTo(345, 0);
    expect(isQuiet(sim)).toBe(true);
    expect(sim.state.visits!.lull).toBe(0);
    wait(sim, 3);
    expect(isQuiet(sim)).toBe(false);
    expect(sim.state.visits!.lull).toBeGreaterThan(1);
  });

  it('walk, and are out of reach and then out of sight soon after', () => {
    const sim = atTheEdge();
    const { events } = wait(sim, 60, (s) => s.events.some((e) => e.type === 'keptLeave'));
    expect(count(events, 'keptLeave')).toBe(1);
    const [k] = sim.state.kept as [Kept];
    expect(k.mode).toBe('flee');
    let fastest = 0;
    const near = wait(sim, 10, (s) => ((fastest = Math.max(fastest, Math.hypot(k.vx, k.vy))), !refused(s))).left;
    expect(near).toBeGreaterThan(0);
    expect(fastest).toBeLessThan(3.5);
    expect(wait(sim, 12, (s) => !s.state.kept.includes(k)).left).toBeGreaterThan(0);
  });
});

describe('visitors who have been there since the day', () => {
  it.each(['watch', 'scout', 'probe'] as const)('wait once, and not again from the beginning: a fire without walls, %s', { meta: { seconds: 60 } }, (stage) => {
    let longest = 0;
    let said = 0;
    let met = 0;
    for (const seed of SEEDS) {
      const sim = home(stage, { walls: false }, { seed, from: 258 });
      sim.state.visits!.lull = 1e6;
      let now = 0;
      let stay = 0;
      const { left } = wait(sim, 110, (s) => {
        now = refused(s) ? now + 1 : 0;
        stay = sleepProblem(s) === 'enemyWaits' ? stay + 1 : 0;
        longest = Math.max(longest, now / TICK_RATE);
        said = Math.max(said, stay / TICK_RATE);
        return s.events.some((e) => e.type === 'keptLeave') || (dayTime(s) > 325 && !s.state.kept.length);
      });
      expect(left, `seed ${seed}`).toBeGreaterThan(0);
      if (sim.state.kept.length) met++;
    }
    expect(met).toBeGreaterThan(14);
    // From dusk on a bed can be used, but for the first 22 s of it no fire is brighter than the sky, and nobody is held off by one.
    expect(longest).toBeLessThan(60);
    expect(said).toBeLessThan(PACK.edgeTime + 17);
  });

  it('nor after a moment without light', () => {
    for (const seed of SEEDS.slice(0, 5)) {
      const sim = atTheEdge('watch', { walls: false }, seed);
      wait(sim, 8);
      light(sim, false);
      wait(sim, 0.1);
      light(sim, true);
      expect(wait(sim, 60, (s) => s.events.some((e) => e.type === 'keptLeave')).left, `seed ${seed}`).toBeLessThan(PACK.edgeTime + 3);
    }
  });
});

describe('what holds them off', () => {
  const leaves = (sim: Sim, seconds: number) => wait(sim, seconds, (s) => s.events.some((e) => e.type === 'keptLeave')).left;

  it('has to do so without a break: a moment in the light gets rid of nobody', () => {
    const sim = atTheEdge('watch', { walls: false });
    const burn = (on: boolean) => light(sim, on);
    const k = sim.state.kept[0]!;
    expect(leaves(sim, PACK.edgeTime - 8)).toBe(-1);
    // It goes out, by rain or for want of wood, and they come.
    burn(false);
    expect(wait(sim, 15, (s) => s.state.player.hp < 100).left).toBeGreaterThan(0);
    for (let i = 0; i < 4; i++) {
      burn(true);
      expect(leaves(sim, 12), `light number ${i}`).toBe(-1);
      burn(false);
      wait(sim, 1.5);
    }
    expect(k.mode).not.toBe('flee');
    burn(true);
    expect(leaves(sim, PACK.edgeTime + 5)).toBeGreaterThan(PACK.edgeTime - 4);
  });

  it('is no longer there when the gate opens or a wall falls', () => {
    const sim = atTheEdge('watch', { fire: false });
    expect(leaves(sim, PACK.edgeTime - 8)).toBe(-1);
    for (const s of sim.state.structures.filter((o) => o.kind === 'gate')) removePiece(sim, s, true);
    expect(wait(sim, 20, (s) => s.state.player.hp < 100).left).toBeGreaterThan(0);
  });

  it('does not stop raiders, and nobody of a raid gives up', () => {
    for (const seed of [1, 2, 3]) {
      const sim = home('raid', {}, { seed });
      const { events } = wait(sim, 120);
      expect(count(events, 'raid'), `seed ${seed}`).toBe(1);
      expect(count(events, 'keptLeave'), `seed ${seed}`).toBe(0);
      expect(count(events, 'pieceGone') + count(events, 'playerHurt'), `seed ${seed}`).toBeGreaterThan(0);
    }
  });

  it('does not count for those who stand about by day', () => {
    const sim = evening('watch', { fires: 1, from: 100 });
    const { events } = wait(sim, 150);
    expect(sim.state.kept.length).toBeGreaterThan(0);
    expect(count(events, 'keptLeave')).toBe(0);
  });
});

describe('who does not give up', () => {
  it('is whoever keeps a place', () => {
    const sim = atTheEdge();
    const k = sim.state.kept[0]!;
    expect(isHeldOff(sim, k)).toBe(true);
    k.post = { x: k.x, y: k.y };
    expect(isHeldOff(sim, k)).toBe(false);
  });

  it('is whoever belongs to a raid, also without a Breaker, and whoever breaks walls, also without a raid', () => {
    const sim = atTheEdge('watch', { fire: false });
    const k = sim.state.kept[0]!;
    expect(isHeldOff(sim, k)).toBe(true);
    const friend = spawnKept(sim, 'watcher', k.x + 1, k.y);
    bind(sim, [k, friend], true);
    expect(isHeldOff(sim, k)).toBe(false);
    bind(sim, [k, friend]);
    expect(isHeldOff(sim, k)).toBe(true);
    const breaker = spawnKept(sim, 'breaker', k.x + 1, k.y);
    bind(sim, [k, friend, breaker]);
    expect([k, friend, breaker].map((o) => isHeldOff(sim, o))).toEqual([false, false, false]);
    // A fire keeps them off all the same.
    light(sim, true);
    wait(sim, 0.1);
    expect(isHeldOff(sim, friend)).toBe(true);
  });
});

describe('the quiet after that', () => {
  const quietAt = (where: Where = { walls: false }): Sim => {
    const sim = atTheEdge('watch', where);
    wait(sim, 60, (s) => s.events.some((e) => e.type === 'keptLeave'));
    wait(sim, 20, (s) => !s.state.kept.length);
    expect(isQuiet(sim)).toBe(true);
    return sim;
  };
  /** A free place in the dark, so many metres from where the player is. */
  function outside(sim: Sim, metres: number): { x: number; y: number } {
    const p = sim.state.player;
    const all = [...Array(72).keys()].map((i) => ({ x: Math.floor(p.x + Math.cos(i * 0.0873) * metres) + 0.5, y: Math.floor(p.y + Math.sin(i * 0.0873) * metres) + 0.5 }));
    return all.find((o) => sim.paths.open(sim.area, Math.floor(o.x), Math.floor(o.y)) && sim.paths.mayReach(sim.area, sim.area.spawn, o, {}) && !fireAt(sim, o))!;
  }

  it('ends for somebody who goes out into the dark, and others come', () => {
    const sim = quietAt();
    const home = { x: sim.state.player.x, y: sim.state.player.y };
    const [near, far] = [outside(sim, PACK.quietWithin - 4), outside(sim, PACK.quietWithin + 4)];
    standAt(sim, near.x, near.y);
    wait(sim, 2);
    expect(isQuiet(sim)).toBe(true);
    standAt(sim, far.x, far.y);
    wait(sim, 0.1);
    expect(isQuiet(sim)).toBe(false);
    expect(sim.state.kept.length).toBeGreaterThan(0);
    // It is not bought back by going home, and they do not tell of the fire twice.
    standAt(sim, home.x, home.y);
    wait(sim, 2);
    expect(isQuiet(sim)).toBe(false);
    const { events } = wait(sim, 90, (s) => s.events.some((e) => e.type === 'keptLeave'));
    expect(events.flatMap((e) => (e.type === 'keptLeave' ? [e.told] : []))).toEqual([false]);
  });

  it.each([
    ['on the evening of a raid', (sim: Sim) => void (sim.state.attention.raid = { since: 0, at: sim.state.tick, from: 0, group: 0, over: true }), (sim: Sim) => void (sim.state.attention.raid = null)],
    ['in the safe zone', (sim: Sim) => {
      sim.state.finale.end = { choice: 'transmit', at: 'back', by: { nth: 1, name: 'Somebody' }, tick: 0, told: 1 };
      const mast = sim.area.places.find((o) => o.id === 'mast')!;
      standAt(sim, mast.x, mast.y + 2);
    }, (sim: Sim) => void (sim.state.finale.end = null)],
    ['for a minute after a cave', (sim: Sim) => void (sim.state.quiet = sim.state.tick + QUIET_OUT * TICK_RATE), (sim: Sim) => void (sim.state.quiet = sim.state.tick)],
  ] as [string, (sim: Sim) => void, (sim: Sim) => void][])('does not bring others at once %s', (_, begin, end) => {
    const sim = quietAt();
    const far = outside(sim, PACK.quietWithin + 4);
    standAt(sim, far.x, far.y);
    begin(sim);
    wait(sim, 2);
    expect(sim.state.kept).toEqual([]);
    // It is that alone which keeps them away.
    end(sim);
    wait(sim, 0.1);
    expect(sim.state.kept.length).toBeGreaterThan(0);
  });

  it('is not for the next survivor', () => {
    const sim = quietAt();
    nextSurvivor(sim);
    expect(sim.state.visits).toEqual({ lull: 0, gaveUp: null });
  });

  it('goes on in the light of another fire, or behind walls', () => {
    const sim = quietAt();
    const far = outside(sim, PACK.quietWithin + 4);
    const fire = sim.state.structures.find((s) => s.kind === 'campfire')!;
    Object.assign(fire, { x: Math.floor(far.x) + 1, y: Math.floor(far.y) });
    sim.base.refresh();
    standAt(sim, far.x, far.y);
    wait(sim, 2);
    expect(isQuiet(sim)).toBe(true);

    const walls = quietAt({ fire: false });
    // As if they had given up somewhere else.
    walls.state.visits!.gaveUp!.x += PACK.quietWithin + 10;
    wait(walls, 2);
    expect(isQuiet(walls)).toBe(true);
  });

  it('lasts for somebody who is woken in the night, and for nobody beyond dawn', () => {
    const sim = quietAt();
    const bed = sim.state.structures.find((s) => s.kind === 'shelter')!;
    Object.assign(sim.state.player, { hp: 40, needs: { hunger: 100, thirst: 0, warmth: 100 } });
    sleep(sim, bed, 'watch');
    expect(sim.events.find((e) => e.type === 'woke')).toMatchObject({ by: 'need' });
    expect(isQuiet(sim)).toBe(true);

    // In and out of a cave, and in again until the next morning.
    const late = quietAt();
    catchBreath(late);
    late.state.tick += 60 * TICK_RATE;
    catchBreath(late);
    late.state.tick += Math.round((TIME.day - dayTime(late) + 55) * TICK_RATE);
    catchBreath(late);
    expect(isQuiet(late)).toBe(false);
    wait(late, 3);
    expect(late.state.visits!.lull).toBeGreaterThan(2);
  });
});

describe('whoever goes after them', () => {
  const gone = (sim: Sim) => wait(sim, 60, (s) => s.events.some((e) => e.type === 'keptLeave'));

  it('makes them run, and does not turn them round', () => {
    const sim = atTheEdge('watch', { walls: false });
    gone(sim);
    const k = sim.state.kept[0]!;
    light(sim, false);
    // Out in the dark, a few steps behind it.
    const at = [...Array(24).keys()].map((i) => ({ x: k.x + Math.cos(i) * 4, y: k.y + Math.sin(i) * 4 })).find((o) => sim.paths.open(sim.area, Math.floor(o.x), Math.floor(o.y)) && sim.paths.find(sim.area, k, o, { near: 1 }))!;
    standAt(sim, at.x, at.y);
    let fastest = 0;
    const { lost } = wait(sim, 6, (s) => ((fastest = Math.max(fastest, Math.hypot(k.vx, k.vy))), !s.state.kept.includes(k)));
    expect(fastest).toBeGreaterThan(4);
    expect(lost).toBe(0);
    expect(away(sim, k)).toBeGreaterThan(SLEEP.enemyWithin);
  });

  it('with an arrow does not bring them back', () => {
    const sim = atTheEdge();
    gone(sim);
    const k = sim.state.kept[0]!;
    hurtKept(sim, k, 5, 0, 0);
    expect(k.mode).toBe('stagger');
    wait(sim, 1);
    expect(k.mode).toBe('flee');
    expect(wait(sim, 15, (s) => !s.state.kept.includes(k)).left).toBeGreaterThan(0);
  });
});

describe('a Caller at the edge', () => {
  it('goes as well, with those whom it has called', { meta: { seconds: 60 } }, () => {
    let called = 0;
    for (const seed of [1, 2, 3, 4, 5]) {
      const sim = home('scout', {}, { seed, from: 417 });
      const { events, left } = wait(sim, 58, (s) => dayTime(s) > 425 && !refused(s) && s.state.kept.every((k) => k.mode === 'flee'));
      called += count(events, 'keptCall');
      expect(left, `seed ${seed}`).toBeGreaterThan(PACK.edgeTime);
    }
    expect(called).toBeGreaterThan(2);
  });
});

describe('what they tell the others', () => {
  /** What somebody who gives up now adds to their interest, and whether the player is told. */
  function told(sim: Sim): { by: number; said: boolean[] } {
    const k = sim.state.kept.find((o) => o.mode === 'circle')!;
    const before = sim.state.attention.value;
    sim.events.length = 0;
    giveUp(sim, k);
    return { by: Number((sim.state.attention.value - before).toFixed(6)), said: sim.events.flatMap((e) => (e.type === 'keptLeave' ? [e.told] : [])) };
  }
  const nothing = { by: 0, said: [false] };

  it('is where the fire of a home is, once in a night', () => {
    const sim = atTheEdge();
    const k = sim.state.kept[0]!;
    expect(told(sim)).toEqual({ by: ATTENTION.told, said: [true] });
    // Another visit in the same night, also for somebody who has been in a cave or asleep meanwhile.
    catchBreath(sim);
    for (let i = 0; i < 2; i++) {
      k.mode = 'circle';
      expect(told(sim), `visit ${i + 2}`).toEqual(nothing);
    }
    // The next night is a new one.
    sim.state.tick += TIME.day * TICK_RATE;
    k.mode = 'circle';
    expect(told(sim)).toEqual({ by: ATTENTION.told, said: [true] });
  });

  it('comes later in the night if the first had only met walls in the dark', () => {
    const sim = atTheEdge('watch', { fire: false });
    expect(told(sim)).toEqual(nothing);
    light(sim, true);
    wait(sim, 0.1);
    sim.state.kept[0]!.mode = 'circle';
    expect(told(sim)).toEqual({ by: ATTENTION.told, said: [true] });
  });

  it('does not make the raid of that evening any larger, also if scouts are there at dusk', { meta: { seconds: 60 } }, () => {
    const sizes: number[] = [];
    let gaveUp = 0;
    for (const seed of SEEDS.slice(0, 8)) {
      const sim = home('raid', { walls: false }, { seed, from: 255 });
      sim.state.visits!.lull = 1e6;
      const { events } = wait(sim, 130, (s) => s.events.some((e) => e.type === 'raid'));
      const left = events.flatMap((e) => (e.type === 'keptLeave' ? [e.told] : []));
      expect(left, `seed ${seed}`).not.toContain(true);
      gaveUp += left.length;
      const { raid } = sim.state.attention;
      sizes.push(sim.state.kept.filter((k) => k.group === raid!.group).length);
    }
    expect(gaveUp).toBeGreaterThan(3);
    // As many as came before they told anybody anything.
    expect(sizes).toEqual(SIZES);
  });

  it('is nothing for somebody who is dark and quiet behind their walls, or puts the fire out in time', () => {
    expect(told(atTheEdge('watch', { fire: false }))).toEqual(nothing);
    const sim = atTheEdge();
    light(sim, false);
    wait(sim, 0.1);
    expect(told(sim)).toEqual(nothing);
  });

  it('is nothing where nobody lives: a fire on the way, or a light in the hand', () => {
    const sim = atTheEdge('watch', { walls: false });
    const all = sim.state.structures;
    sim.state.structures = all.filter((s) => s.kind === 'campfire').slice(0, 1);
    sim.base.refresh();
    wait(sim, 0.1);
    expect(sim.home).toBeNull();
    expect(told(sim)).toEqual(nothing);

    const other = atTheEdge();
    light(other, false);
    Object.assign(other.state.player, { pack: [{ item: 'torch', n: 1 }], weapon: 'torch' });
    wait(other, 0.1);
    expect(told(other)).toEqual(nothing);
  });

  it('is nothing in the safe zone, and half of it once the beacon is silent', () => {
    for (const [choice, by] of [['silence', ATTENTION.told * AFTER.silence.gains], ['transmit', 0]] as const) {
      const sim = atTheEdge();
      sim.state.finale.end = { choice, at: 'back', by: { nth: 1, name: 'Somebody' }, tick: 0, told: 1 } as never;
      const mast = sim.area.places.find((o) => o.id === 'mast')!;
      if (choice === 'transmit') for (const o of [sim.state.player, ...sim.state.structures]) Object.assign(o, { x: o.x - sim.state.player.x + mast.x, y: o.y - sim.state.player.y + mast.y });
      expect(told(sim).by, choice).toBeCloseTo(by);
    }
  });

  it('is never more than there can be on that day, and then nothing is said', () => {
    const sim = evening('watch', { site: 1, seed: 1, fires: 1, day: 1 });
    Object.assign(sim.state.attention, { value: ATTENTION.caps[0] });
    spawnKept(sim, 'watcher', sim.state.player.x + 7, sim.state.player.y);
    sim.state.kept[0]!.mode = 'circle';
    expect(told(sim)).toEqual(nothing);
  });
});

describe('the button at the bed', () => {
  it('says that they will go only if they will', () => {
    const sim = atTheEdge('watch', { walls: false });
    wait(sim, 15, (s) => refused(s));
    expect(sleepProblem(sim)).toBe('enemyWaits');
    expect(fireAt(sim, sim.state.player)).not.toBeNull();
    light(sim, false);
    wait(sim, 0.1);
    expect(sleepProblem(sim)).toBe('enemyNear');
  });

  it('does not promise it if the fire will not last that long', () => {
    const sim = atTheEdge('watch', { walls: false });
    const last = (seconds: number) => {
      for (const s of sim.state.structures) if (s.burns !== undefined) s.burns = sim.state.tick + seconds * TICK_RATE;
      sim.base.refresh();
    };
    last(12);
    expect(sleepProblem(sim)).toBe('fireLow');
    last(90);
    expect(sleepProblem(sim)).toBe('enemyWaits');
    // A standing torch takes no wood.
    last(12);
    sim.state.structures = sim.state.structures.filter((s) => s.kind !== 'campfire');
    const { x, y } = sim.state.player;
    Object.assign(sim.state.structures.find((s) => s.kind === 'standingTorch')!, { x: Math.floor(x) + 1, y: Math.floor(y) });
    sim.base.refresh();
    expect(fireAt(sim, sim.state.player)?.kind).toBe('standingTorch');
    expect(sleepProblem(sim)).toBe('enemyNear');
    last(90);
    expect(sleepProblem(sim)).toBe('enemyWaits');
    // Walls do not burn down.
    const walls = atTheEdge();
    for (const s of walls.state.structures) if (s.burns !== undefined) s.burns = walls.state.tick + 12 * TICK_RATE;
    walls.base.refresh();
    expect(sleepProblem(walls)).toBe('enemyWaits');
  });

  it('keeps its word: nobody who stays is hurt before they go, whenever the fire goes out', { meta: { seconds: 60 } }, () => {
    let kept = 0;
    let warned = 0;
    for (const stage of ['watch', 'scout', 'probe'] as const) {
      for (const seed of SEEDS.slice(0, 8)) {
        const sim = home(stage, { walls: false }, { seed, from: 340 });
        for (const s of sim.state.structures) if (s.burns !== undefined) s.burns = sim.state.tick + (20 + seed * 5) * TICK_RATE;
        sim.base.refresh();
        let promised = false;
        wait(sim, 70, (s) => {
          const gone = s.events.some((e) => e.type === 'keptLeave' || e.type === 'keptFlee');
          if (promised && gone) kept++;
          const why = sleepProblem(s);
          if (why === 'fireLow') warned++;
          const was = promised;
          promised = !gone && (why === 'enemyWaits' || (was && why !== 'fireLow'));
          if (was) expect(s.events.some((e) => e.type === 'playerHurt'), `${stage}, seed ${seed}, at ${dayTime(s).toFixed(1)}`).toBe(false);
          return gone;
        });
      }
    }
    expect(kept).toBeGreaterThan(3);
    expect(warned).toBeGreaterThan(0);
  });

  it('is the same after a reload, tick for tick', () => {
    const sim = atTheEdge();
    wait(sim, 10);
    const again = new Sim(cloneState(sim.state));
    const [a, b] = [sim, again].map((s) => (wait(s, 40), hashState(s.state)));
    expect(a).toBe(b);
    expect(pickTarget(sim)).toEqual(pickTarget(again));
  });
});
