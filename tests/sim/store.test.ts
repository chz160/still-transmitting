import { describe, expect, it } from 'vitest';
import { Senses } from '../../src/bot/view.ts';
import { CAVE_DECOR, CAVES, DECOR } from '../../src/data/caves.ts';
import { PUZZLE_LINES, SAID, STATIONS } from '../../src/data/puzzles.ts';
import { PLAYER } from '../../src/data/tuning.ts';
import { canStand } from '../../src/sim/move.ts';
import { openSave, seal, sumOf } from '../../src/sim/save.ts';
import { Sim } from '../../src/sim/sim.ts';
import { leftLying, pickTarget } from '../../src/sim/systems/context.ts';
import { packSize } from '../../src/sim/pack.ts';
import { gateOpen, puzzleLine, rightCount, stationJob, wholeLamps } from '../../src/sim/systems/puzzles.ts';
import { goThrough } from '../../src/sim/systems/ways.ts';
import { G, heightAt } from '../../src/sim/world/area.ts';
import { getArea } from '../../src/sim/world/world.ts';
import { standAt } from '../helpers/build.ts';
import { atMouth, hold, openSafe, solve, tell, wait, work } from '../helpers/puzzler.ts';

/** The store of the expedition in the Tidewell, and the safe in it. */

const cave = getArea('tidewell');
const safe = cave.stations.find((s) => s.id === 'tideSafe')!;
const home = cave.cave!.gear.find((g) => g.item === 'machete')!;
/** Where somebody stands who has the safe before them. */
const FRONT = [safe.x - 0.2, safe.y + 1.1] as const;
const inFront = (seed = 1) => {
  const sim = atMouth({ seed });
  goThrough(sim, 'tidewell');
  standAt(sim, ...FRONT);
  wait(sim, 0.1);
  return sim;
};
const has = (sim: Sim) => sim.state.player.pack.some((s) => s.item === 'machete');

describe('the store', () => {
  it('has its furniture at the walls, with the rock at its back and somewhere to stand before it', () => {
    const { rows } = CAVES.tidewell;
    let n = 0;
    for (const [y, row] of rows.entries()) for (const [x, c] of [...row].entries()) {
      if (!CAVE_DECOR[c] || !DECOR[CAVE_DECOR[c]].wall) continue;
      n++;
      expect(rows[y - 1]![x], `${c} at ${x},${y}`).toBe('#');
      expect(rows[y + 1]![x], `${c} at ${x},${y}`).toBe('.');
    }
    expect(n).toBeGreaterThanOrEqual(5);
    expect(cave.ground[Math.floor(safe.y - 1) * cave.w + Math.floor(safe.x)]).toBe(G.wall);
  });

  it('asks the same as before there was furniture in it: whoever is counting does not have to begin again', () => {
    // As it was when the machete still stood behind wire.
    const was = [[2, 3, 3], [4, 2, 3], [3, 4, 4], [2, 4, 2], [1, 1, 2], [3, 3, 1], [4, 1, 4], [3, 3, 2], [2, 4, 1], [3, 3, 2], [2, 4, 1], [1, 2, 1]];
    expect(was.map((_, i) => rightCount(i + 1, 'tidewell'))).toEqual(was);
    expect(wholeLamps(1, 'tidewell').map(Number).join('')).toBe('111011001101111');
  });

  it('leaves nobody and nothing of an older game in a shelf or in the safe', () => {
    const now = atMouth();
    goThrough(now, 'tidewell');
    // Everything from the gallery to the far wall, the rock that has come in behind the screen and the safe as well.
    const inside = [...cave.solid.keys()].filter((t) => (cave.solid[t] || cave.ground[t] === G.wall) && Math.abs((t % cave.w) + 0.5 - safe.x) < 8 && Math.abs(Math.floor(t / cave.w) + 0.5 - safe.y) < 2);
    expect(inside.length).toBeGreaterThan(8);
    for (const t of inside) {
      const [x, y] = [(t % cave.w) + 0.5, Math.floor(t / cave.w) + 0.5];
      const { state } = now;
      Object.assign(state.player, { x, y, prevX: x, prevY: y });
      state.packs = [{ id: 9001, area: 'tidewell', x, y, pack: [{ item: 'wood', n: 1 }], weapon: null, quick: null }];
      state.drops = [...state.drops.filter((d) => d.id !== 9002), { id: 9002, area: 'tidewell', x: x + 0.15, y, item: 'rope', n: 1, delay: 0 } as (typeof state.drops)[number]];
      const made = seal(state, 1, 'test', 'b');
      const saved = { ...made, land: { ...made.land, tidewell: 'another' } };
      const o = openSave({ ...saved, sum: sumOf(saved) }, 'b');
      if (!('state' in o)) throw new Error(o.problem);
      const sim = new Sim(o.state);
      const free = (at: { x: number; y: number }, r: number) => canStand(sim, cave, at.x, at.y, r, heightAt(cave, Math.floor(at.x), Math.floor(at.y)), 'player');
      expect(free(sim.state.player, PLAYER.radius), `player at ${x},${y}`).toBe(true);
      expect(free(sim.state.packs[0]!, PLAYER.radius), `pack at ${x},${y}`).toBe(true);
      const rope = sim.state.drops.find((d) => d.item === 'rope')!;
      expect(cave.solid[Math.floor(rope.y) * cave.w + Math.floor(rope.x)], `rope at ${x},${y}`).toBe(0);
      // What is in the safe is still in there.
      expect(sim.state.drops.find((d) => d.item === 'machete')).toMatchObject({ x: home.x, y: home.y });
    }
  });
});

describe('the safe', () => {
  it('is not said to have anything in it until it is open', () => {
    const before = [...Object.entries(SAID).filter(([k]) => k !== 'safeOpens' && k !== 'safeOpen'), ...Object.entries(PUZZLE_LINES)].map(([k, v]) => `${k}: ${[v].flat().join(' ')}`);
    for (const line of before) expect(line.replace(/gun safe/g, 'safe')).not.toMatch(/machete|blade|knife|rifle|gun|weapon|rust/i);
    // Nor by whatever the button says.
    expect(STATIONS.tideSafe.label).toBe('Look');
  });

  it('can be looked at from the beginning, tells nobody what is missing in it, and gives nothing away', () => {
    const sim = inFront();
    expect(pickTarget(sim)).toMatchObject({ verb: 'station', station: 'tideSafe' });
    const all = hold(sim, 0.5);
    expect(all).toContainEqual(expect.objectContaining({ type: 'station', station: 'tideSafe', job: 'Look' }));
    expect(has(sim)).toBe(false);
    sim.state.player.pack = Array.from({ length: packSize(sim.state.player) }, () => ({ item: 'stoneAxe' as const, n: 1 }));
    expect(leftLying(sim)).toEqual([]);
    // The bot sees a lock, and no machete.
    const view = new Senses([]).look(sim);
    expect(view.locked).toBe(true);
    expect(view.drops.map((d) => d.item)).not.toContain('machete');
    // Whoever has stood before it has a reason to look for its power.
    expect(puzzleLine(sim)).toBe(PUZZLE_LINES.tideLock[0]);
  });

  it('opens with the right number, keeps what is in it until somebody takes it, and goes on showing the rest', () => {
    const sim = atMouth();
    solve(sim);
    expect(gateOpen(sim, 'tidewell')).toBe(true);
    standAt(sim, home.x, home.y + 0.95);
    // Nobody has it in their bag before they have seen it.
    wait(sim, 2);
    expect(has(sim)).toBe(false);
    expect(pickTarget(sim)).toMatchObject({ verb: 'pickup', drop: { item: 'machete' } });
    hold(sim, 0.4);
    expect(has(sim)).toBe(true);
    wait(sim, 0.5);
    expect(pickTarget(sim)).toMatchObject({ verb: 'station', station: 'tideSafe' });
    expect(stationJob(sim, 'tideSafe')?.label).toBe('Look');
  });

  it('opens before somebody\'s eyes only once: not for whoever found it open', () => {
    const first = atMouth();
    for (const id of ['tideBox', 'tidePanel1', 'tidePanel2', 'tidePanel3', 'tideBox', 'tideScreen'] as const) work(first, id);
    expect(tell(first).find((e) => e.type === 'gate')).not.toHaveProperty('before');
    const again = atMouth();
    openSafe(again);
    for (const id of ['tideBox', 'tidePanel1', 'tidePanel2', 'tidePanel3', 'tideBox', 'tideScreen'] as const) work(again, id);
    expect(tell(again).find((e) => e.type === 'gate')).toMatchObject({ before: true });
  });
});
