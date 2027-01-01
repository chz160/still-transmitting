import { describe, expect, it } from 'vitest';
import { AFTER } from '../../src/data/after.ts';
import { ATTENTION, type Stage } from '../../src/data/attention.ts';
import { TIME } from '../../src/data/light.ts';
import { SLEEP } from '../../src/data/sleep.ts';
import { PACK, TICK_RATE } from '../../src/data/tuning.ts';
import { cloneState, hashState } from '../../src/sim/save.ts';
import { Sim } from '../../src/sim/sim.ts';
import { pickTarget } from '../../src/sim/systems/context.ts';
import { hurtKept } from '../../src/sim/systems/kept.ts';
import { spawnKept } from '../../src/sim/systems/keptArrive.ts';
import { giveUp, quietLeft } from '../../src/sim/systems/keptLeave.ts';
import { fireAt } from '../../src/sim/systems/keptMove.ts';
import { sleepProblem } from '../../src/sim/systems/sleep.ts';
import { removePiece } from '../../src/sim/systems/structures.ts';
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
const refused = (sim: Sim) => ['enemyNear', 'enemyWaits'].includes(sleepProblem(sim) ?? '');
/** Lets them come, and waits until one of them is at the edge. */
function atTheEdge(stage: Stage = 'watch', where: Where = {}, seed = 1): Sim {
  const sim = home(stage, where, { seed });
  expect(wait(sim, 150, (s) => s.state.kept.some((k) => k.mode === 'circle')).left).toBeGreaterThan(0);
  return sim;
}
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
    expect(sim.state.visits!.lull).toBeLessThan(0);
    wait(sim, 3);
    expect(sim.state.visits!.lull).toBeGreaterThanOrEqual(0);
    expect(sim.state.visits!.lull).toBeLessThan(4);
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
    return { by: sim.state.attention.value - before, said: sim.events.flatMap((e) => (e.type === 'keptLeave' ? [e.told] : [])) };
  }
  const nothing = { by: 0, said: [false] };

  it('is where the fire of a home is, once in a night', () => {
    const sim = atTheEdge();
    const k = sim.state.kept[0]!;
    expect(told(sim)).toEqual({ by: ATTENTION.told, said: [true] });
    // Another visit in the same night, also for somebody who has been in a cave or asleep meanwhile.
    catchBreath(sim);
    k.mode = 'circle';
    expect(told(sim)).toEqual(nothing);
    // By the next evening it is a new night.
    const visits = sim.state.visits!;
    sim.state.tick += Math.ceil((TIME.day - dayTime(sim) + 1) * TICK_RATE);
    expect(quietLeft(sim, visits.lull)).toBe(0);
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

  it('is the same after a reload, tick for tick', () => {
    const sim = atTheEdge();
    wait(sim, 10);
    const again = new Sim(cloneState(sim.state));
    const [a, b] = [sim, again].map((s) => (wait(s, 40), hashState(s.state)));
    expect(a).toBe(b);
    expect(pickTarget(sim)).toEqual(pickTarget(again));
  });
});
