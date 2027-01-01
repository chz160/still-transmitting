import { describe, expect, it } from 'vitest';
import { reachOf } from '../../src/bot/reach.ts';
import type { KeptType } from '../../src/data/enemies.ts';
import { TIME } from '../../src/data/light.ts';
import { PLACES } from '../../src/data/places.ts';
import { PLACING, type StructureKind } from '../../src/data/structures.ts';
import { PLAYER, TICK_RATE } from '../../src/data/tuning.ts';
import { newGame } from '../../src/sim/newGame.ts';
import { Rng } from '../../src/sim/rng.ts';
import type { Sim } from '../../src/sim/sim.ts';
import { awayFor, hardPressed, isHit, raidOn, shutIn } from '../../src/sim/systems/danger.ts';
import { incoming } from '../../src/sim/systems/foes.ts';
import { spawnKept } from '../../src/sim/systems/kept.ts';
import { bind } from '../../src/sim/systems/keptGroup.ts';
import { sleep } from '../../src/sim/systems/sleep.ts';
import { removePiece } from '../../src/sim/systems/structures.ts';
import { type Kept, type Structure } from '../../src/sim/types.ts';
import { solidGround } from '../../src/sim/world/area.ts';
import { Placing } from '../../src/ui/placing.ts';
import { bare, FIELD, mark, raise, standAt } from '../helpers/build.ts';
import { run, until } from '../helpers/inputs.ts';

/** Somebody whom only what is built keeps from walking away can always take it down (#221), whoever stands outside. */

const { x: X, y: Y } = FIELD;
const [MX, MY] = [X + 0.5, Y + 0.5];

function field(seed = 1): Sim {
  const sim = bare(newGame({ seed, area: 'test', peaceful: true }));
  standAt(sim, MX, MY);
  return sim;
}
/** Closed on all sides, `r` tiles from the one that the player stands on. */
function pen(sim: Sim, r = 1, kind: StructureKind = 'wall'): Structure[] {
  const out: Structure[] = [];
  for (let dx = -r; dx <= r; dx++) for (let dy = -r; dy <= r; dy++) if (Math.max(Math.abs(dx), Math.abs(dy)) === r) out.push(raise(sim, kind, X + dx, Y + dy));
  return out;
}
/** They come from the east, all of one group. */
function come(sim: Sim, types: readonly KeptType[], raid = false): Kept[] {
  const all = types.map((type, i) => Object.assign(spawnKept(sim, type, MX + 5, MY + (i - (types.length - 1) / 2) * 1.2), { mode: 'circle', until: 1 } as Partial<Kept>));
  bind(sim, all, raid);
  return all;
}
/** With "Take down" in hand and the thumb on the button whenever it is there. Returns how many seconds it takes until there is a way out, or -1. */
function takeDown(sim: Sim, max: number): number {
  const placing = new Placing();
  placing.start(sim, 'clear');
  let was = false;
  return until(sim, max, (s) => {
    placing.onEvents(s.events);
    placing.aim(s);
    return !shutIn(s);
  }, (s) => {
    const held = placing.on && placing.settled;
    const c = placing.step(s, { pressed: held && !was, held });
    was = held;
    return { commands: c ? [c] : [] };
  });
}
/** Whether those outside would keep the button away for all of this time if being near were enough, as it is for everybody else. */
function besieged(sim: Sim, seconds: number): boolean {
  let calm = 0;
  let most = 0;
  run(sim, seconds, () => {
    calm = hardPressed(sim) ? 0 : calm + 1 / TICK_RATE;
    most = Math.max(most, calm);
    return {};
  });
  return most < PLACING.calm;
}
/** Walks off to the east. */
const walksOut = (sim: Sim) => until(sim, 3, (s) => s.state.player.x > X + 2.5, () => ({ move: { x: 1, y: 0 } })) >= 0;

describe('being shut in', () => {
  it('is having no way out on foot because of what is built', () => {
    for (const [says, build, shut] of [
      ['nothing', () => {}, false],
      ['a ring of walls', (s: Sim) => pen(s), true],
      ['a ring of low boxes', (s: Sim) => pen(s, 1, 'storage'), true],
      ['a large yard', (s: Sim) => pen(s, 4), true],
      ['four walls that touch only at their corners', (s: Sim) => ([[1, 0], [-1, 0], [0, 1], [0, -1]] as const).forEach(([x, y]) => raise(s, 'wall', X + x, Y + y)), true],
      ['traps', (s: Sim) => pen(s, 1, 'spikeTrap'), false],
      ['a ring whose last wall is only marked out', (s: Sim) => (removePiece(s, pen(s)[3]!, false), mark(s, 'wall', X, Y - 1)), false],
      ['a ring with a gate', (s: Sim) => (removePiece(s, pen(s)[3]!, false), raise(s, 'gate', X, Y - 1)), false],
    ] as [string, (s: Sim) => unknown, boolean][]) {
      const sim = field();
      build(sim);
      sim.base.refresh();
      expect(shutIn(sim), says).toBe(shut);
    }
  });

  it('is over as soon as a piece has gone, and is nothing to somebody outside', () => {
    const sim = field();
    const [wall] = pen(sim);
    expect(shutIn(sim)).toBe(true);
    standAt(sim, MX + 4, MY);
    expect(shutIn(sim)).toBe(false);
    standAt(sim, MX, MY);
    // A corner, which leads nowhere by itself, and then a side.
    removePiece(sim, wall!, false);
    sim.base.refresh();
    expect(shutIn(sim)).toBe(true);
    removePiece(sim, sim.state.structures.find((s) => s.x === X + 1 && s.y === Y)!, false);
    sim.base.refresh();
    expect(shutIn(sim)).toBe(false);
  });

  it('goes by the side on which one stands beside a trunk, whose tile nobody walks on', () => {
    for (const [side, shut] of [['gate', false], ['wall', true]] as const) {
      const sim = newGame({ seed: 1, area: 'test', peaceful: true });
      const { w, height, nodes } = sim.area;
      const around = (t: number) => [-w - 1, -w, -w + 1, -1, 1, w - 1, w, w + 1].map((d) => t + d);
      const tree = nodes.find((n) => n.kind === 'pine' && around(n.tile).every((t) => height[t] === height[n.tile] && !solidGround(sim.area, t % w, Math.floor(t / w))))!;
      for (const n of nodes) if (n !== tree) sim.nodeChange(sim.area.id, n.tile).back = 1e9;
      const [x, y] = [tree.tile % w, Math.floor(tree.tile / w)];
      for (const t of around(tree.tile)) raise(sim, t === tree.tile + 1 ? side : 'wall', t % w, Math.floor(t / w));
      // With a wall at their back, and the gate to one side.
      standAt(sim, x + 0.5, y + 0.1);
      expect(shutIn(sim), side).toBe(shut);
    }
  });

  it('agrees with a search for a way, whatever stands about', () => {
    const r = Rng.seeded(4);
    const seen = { true: 0, false: 0 };
    for (let n = 0; n < 120; n++) {
      const sim = field();
      for (let dx = -3; dx <= 3; dx++) {
        for (let dy = -3; dy <= 3; dy++) if ((dx || dy) && r.chance(0.55)) raise(sim, r.chance(0.1) ? 'gate' : r.chance(0.5) ? 'wall' : 'storage', X + dx, Y + dy);
      }
      const all = reachOf(sim, sim.area, sim.state.player, new Set(), 'all');
      const out = all[(Y + 5) * sim.area.w + X] === 1;
      expect(shutIn(sim), `${n}`).toBe(!out);
      seen[`${out}`]++;
    }
    expect(Math.min(seen.true, seen.false)).toBeGreaterThan(10);
  });

  it('is nothing that happens on the island by itself, nor in a cave', () => {
    const sim = newGame({ seed: 1, area: 'island', peaceful: true });
    for (const { x, y } of Object.values(PLACES)) {
      standAt(sim, x + 0.5, y + 0.5);
      expect(shutIn(sim), `${x}, ${y}`).toBe(false);
    }
    sim.state.player.area = 'tidewell';
    standAt(sim, sim.area.spawn.x, sim.area.spawn.y);
    expect(shutIn(sim)).toBe(false);
  });
});

describe('the tools for building', () => {
  /** Nobody in it moves but by hand. */
  const ask = (sim: Sim, seconds: number, was: number | null): number | null => {
    let away = was;
    for (let i = 0; i < seconds * TICK_RATE; i++) away = awayFor(sim, away);
    return away;
  };
  const stand = (sim: Sim, far: number, mode: Kept['mode']) => Object.assign(spawnKept(sim, 'watcher', MX + far, MY), { mode } as Partial<Kept>);

  it('make room for anybody near as long as one can walk away', () => {
    const sim = field();
    stand(sim, 4, 'circle');
    expect(awayFor(sim, null)).toBe(0);
    expect(ask(sim, 30, null)).toBe(0);
    sim.state.kept = [];
    expect(ask(sim, PLACING.calm - 0.1, 0)).toBeGreaterThan(PLACING.calm - 0.2);
    expect(ask(sim, PLACING.calm + 0.1, 0)).toBeNull();
  });

  it('make room only for a blow around somebody who is shut in, and are back between two of them', () => {
    const sim = field();
    pen(sim, 1, 'storage');
    const k = stand(sim, 1.9, 'circle');
    expect([hardPressed(sim), awayFor(sim, null), ask(sim, 30, null)]).toEqual([true, null, null]);
    k.mode = 'strike';
    expect(awayFor(sim, null)).toBe(0);
    // For as long as the arm is up, whatever the time.
    expect(ask(sim, PLACING.calm * 2, 0)).not.toBeNull();
    k.mode = 'circle';
    expect(ask(sim, PLACING.calm - 0.1, 0)).not.toBeNull();
    expect(ask(sim, PLACING.calm + 0.1, 0)).toBeNull();
    // One after the other, closer together than that time.
    let away = awayFor(sim, null);
    let back = 0;
    for (let i = 0; i < 10 * TICK_RATE; i++) {
      k.mode = i % TICK_RATE < 6 ? 'strike' : 'circle';
      away = awayFor(sim, away);
      if (away === null) back++;
    }
    expect(back).toBeGreaterThan(TICK_RATE);
    // And one that has landed, from wherever.
    k.mode = 'circle';
    sim.emit({ type: 'playerHurt', x: MX, y: MY, dx: 1, dy: 0, damage: 5 });
    expect(awayFor(sim, null)).toBe(0);
  });
});

describe('somebody who is shut in', () => {
  it('gets out while a Watcher of a ruin goes round outside, which it does for ever', () => {
    const sim = field();
    const east = pen(sim).find((s) => s.x === X + 1 && s.y === Y)!;
    removePiece(sim, east, false);
    sim.base.refresh();
    const k = spawnKept(sim, 'watcher', MX + 6, MY);
    Object.assign(k, { mode: 'guard', post: { x: k.x, y: k.y }, ruin: 1, facing: Math.PI });
    expect(until(sim, 30, () => k.mode === 'circle')).toBeGreaterThan(0);
    raise(sim, 'wall', X + 1, Y);
    standAt(sim, MX, MY);
    expect(shutIn(sim)).toBe(true);
    expect(besieged(sim, 240)).toBe(true);
    expect(takeDown(sim, 10)).toBeGreaterThan(0);
    expect(walksOut(sim)).toBe(true);
  });

  it('gets out with ordinary visitors outside, one or three', () => {
    for (const types of [['watcher'], ['caller', 'watcher', 'watcher']] as KeptType[][]) {
      const sim = field();
      pen(sim);
      come(sim, types);
      run(sim, 2);
      expect(besieged(sim, 30), types.join()).toBe(true);
      expect(takeDown(sim, 10), types.join()).toBeGreaterThan(0);
      expect(walksOut(sim), types.join()).toBe(true);
    }
  });

  it('gets out during a raid, also from behind low pieces over which several of them strike', () => {
    for (const kind of ['wall', 'storage'] as const) {
      for (let seed = 1; seed <= 6; seed++) {
        const says = `${kind}, seed ${seed}`;
        const sim = field(seed);
        pen(sim, 1, kind);
        // Not in the middle, where no arm gets to.
        standAt(sim, MX + 0.2, MY);
        come(sim, ['watcher', 'watcher', 'watcher'], true);
        expect(raidOn(sim), says).toBe(true);
        let blows = 0;
        until(sim, 20, () => {
          if (incoming(sim) !== null || isHit(sim.events)) blows++;
          return kind === 'storage' && isHit(sim.events);
        });
        expect(blows > 0, says).toBe(kind === 'storage');
        sim.state.player.hp = PLAYER.maxHealth;
        expect(takeDown(sim, 30), says).toBeGreaterThan(0);
        expect(sim.state.player.defeated, says).toBe(false);
      }
    }
  });

  it('gets out after they have slept inside, and been woken by those who came', () => {
    for (let seed = 1, nights = 0; nights < 3; seed++) {
      const sim = field(seed);
      sim.state.tick = Math.round((TIME.day + TIME.nightStarts + 5 - TIME.start) * TICK_RATE);
      pen(sim, 3);
      const shelter = raise(sim, 'shelter', X, Y);
      standAt(sim, X - 0.6, MY, Math.PI);
      sleep(sim, shelter, 'probe');
      if (!sim.events.some((e) => e.type === 'woke' && e.by === 'kept')) continue;
      nights++;
      expect([sim.state.kept.length > 0, shutIn(sim)], `seed ${seed}`).toEqual([true, true]);
      // They go up to the wall, and those who came stand behind it.
      until(sim, 2, (s) => s.state.player.x < X - 1.6, () => ({ move: { x: -1, y: 0 } }));
      expect(until(sim, 60, hardPressed), `seed ${seed}`).toBeGreaterThan(0);
      expect(besieged(sim, 20), `seed ${seed}`).toBe(true);
      expect(takeDown(sim, 10), `seed ${seed}`).toBeGreaterThan(0);
      expect(until(sim, 3, (s) => s.state.player.x < X - 3.5, () => ({ move: { x: -1, y: 0 } })), `seed ${seed}`).toBeGreaterThan(0);
    }
  });
});
