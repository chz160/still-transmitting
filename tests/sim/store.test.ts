import { describe, expect, it } from 'vitest';
import { Senses } from '../../src/bot/view.ts';
import { CAVE_DECOR, CAVES, DECOR } from '../../src/data/caves.ts';
import { NOTED, PUZZLE_LINES, SAFE, SAID, STATIONS } from '../../src/data/puzzles.ts';
import { PLAYER } from '../../src/data/tuning.ts';
import { canStand } from '../../src/sim/move.ts';
import { openSave, seal, sumOf } from '../../src/sim/save.ts';
import { idleInput } from '../../src/sim/types.ts';
import { Sim } from '../../src/sim/sim.ts';
import { leftLying, pickTarget } from '../../src/sim/systems/context.ts';
import { packSize } from '../../src/sim/pack.ts';
import { gateOpen, puzzleLine, rightCount, stationJob, wholeLamps, inOpenSafe, openStations, safeMoves } from '../../src/sim/systems/puzzles.ts';
import { hurtPlayer } from '../../src/sim/systems/player.ts';
import { goThrough } from '../../src/sim/systems/ways.ts';
import { G, heightAt } from '../../src/sim/world/area.ts';
import { getArea } from '../../src/sim/world/world.ts';
import { standAt } from '../helpers/build.ts';
import { die, next, reload } from '../helpers/ruins.ts';
import { atMouth, hold, openSafe, solve, tell, wait, work, takeOut } from '../helpers/puzzler.ts';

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
    const before = [...Object.entries(SAID).filter(([k]) => k !== 'safeFull' && k !== 'safeLeft'), ...Object.entries(PUZZLE_LINES)].map(([k, v]) => `${k}: ${[v].flat().join(' ')}`);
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
    // Nobody has it in their bag before they have seen it, by standing there. The button is for the safe and not for the blade in it.
    wait(sim, 2);
    expect(has(sim)).toBe(false);
    expect(pickTarget(sim)).toMatchObject({ verb: 'station', station: 'tideSafe' });
    expect(stationJob(sim, 'tideSafe')).toMatchObject({ label: 'Take', idle: false });
    // One press has it, and a thumb that stays down does no more than that.
    const all = hold(sim, 2);
    expect(all.filter((e) => e.type === 'station')).toEqual([expect.objectContaining({ station: 'tideSafe', job: 'Take' })]);
    expect(all.filter((e) => e.type === 'pickup')).toEqual([expect.objectContaining({ item: 'machete', n: 1 })]);
    expect(has(sim)).toBe(true);
    wait(sim, 0.5);
    expect(pickTarget(sim)).toMatchObject({ verb: 'station', station: 'tideSafe' });
    // There is still something to be seen in it, which nobody waits for, and nothing more to take.
    expect(stationJob(sim, 'tideSafe')).toMatchObject({ label: 'Look', idle: true });
    expect(hold(sim, 0.3)).toContainEqual(expect.objectContaining({ type: 'station', station: 'tideSafe', job: 'Look' }));
    expect(sim.state.player.pack.filter((s) => s.item === 'machete')).toHaveLength(1);
    // Whoever puts it down has it on the ground like everything else.
    sim.step({ ...idleInput(), commands: [{ type: 'drop', item: 'machete', count: 1 }] });
    wait(sim, 1);
    expect(inOpenSafe(sim, 'tidewell')).toBeUndefined();
    expect(sim.state.drops.find((d) => d.item === 'machete')).toMatchObject({ shed: true });
  });

  it('has nothing to offer until its door has gone round, however fast somebody taps, and a game that is loaded in the middle waits for the rest of it', () => {
    const sim = atMouth();
    for (const id of ['tideBox', 'tidePanel1', 'tidePanel2', 'tidePanel3', 'tideBox', 'tideScreen'] as const) work(sim, id);
    const ticks = Math.round((SAFE.bolt + SAFE.swings) * 30);
    tell(sim);
    standAt(sim, home.x, home.y + 0.95);
    for (let i = 1; i < ticks; i++) {
      const s = i === 20 ? reload(sim) : sim;
      expect(s.state.tick, `tick ${i}`).toBe(sim.state.tick);
      expect(stationJob(s, 'tideSafe')).toBeNull();
      // Nor does the screen beside it, whose page would hide the door.
      expect(stationJob(s, 'tideScreen')).toBeNull();
      expect(s.area.stations.some((o) => o.id === 'tideSafe' && openStations(s).some((j) => j.id === o.id))).toBe(false);
      expect(pickTarget(s)).not.toMatchObject({ verb: 'pickup' });
      sim.step({ ...idleInput(), action: i % 6 < 3 });
      expect(has(sim), `tick ${i}`).toBe(false);
    }
    wait(sim, 0.2);
    expect(stationJob(sim, 'tideSafe')).toMatchObject({ idle: false });
    expect(stationJob(sim, 'tideScreen')).toMatchObject({ label: 'Look' });
    takeOut(sim);
    expect(has(sim)).toBe(true);
  });

  it('leaves the line about the rest to be read: the screen beside it offers nothing for so long, and then what it did', () => {
    const sim = atMouth();
    solve(sim);
    const screen = cave.stations.find((s) => s.id === 'tideScreen')!;
    // Where somebody stands who has just answered: nearer to the screen than to the safe.
    standAt(sim, screen.x, screen.y + 1);
    wait(sim, SAFE.bolt + SAFE.swings);
    // Nobody has taken anything yet, so it can be read.
    expect(stationJob(sim, 'tideScreen')).toMatchObject({ label: 'Look' });
    expect(hold(sim, 0.1)).toContainEqual(expect.objectContaining({ type: 'station', station: 'tideSafe', job: 'Take' }));
    const after: (string | undefined)[] = [];
    for (let i = 0; i < (SAFE.reads / 1000) * 30 - 10; i++) {
      sim.step({ ...idleInput(), action: i % 6 < 3 });
      for (const e of sim.events) if (e.type === 'station') after.push(e.station);
    }
    expect(new Set(after)).toEqual(new Set(['tideSafe']));
    // A game that is opened has no such line on the screen.
    expect(stationJob(reload(sim), 'tideScreen')).toMatchObject({ label: 'Look' });
    expect(stationJob(sim, 'tideScreen')).toBeNull();
    wait(sim, 0.5);
    expect(stationJob(sim, 'tideScreen')).toMatchObject({ label: 'Look', idle: true });
    // All that tapping has turned them to the safe.
    standAt(sim, screen.x, screen.y + 1);
    sim.state.player.facing = -Math.PI / 2;
    expect(hold(sim, 0.1)).toContainEqual(expect.objectContaining({ type: 'station', station: 'tideScreen' }));
  });

  it('is as solid as it looks, shut and open', () => {
    const sim = inFront();
    const free = () => canStand(sim, cave, safe.x, safe.y, PLAYER.radius, heightAt(cave, Math.floor(safe.x), Math.floor(safe.y)), 'player');
    const push = () => {
      standAt(sim, safe.x, safe.y + 1.2);
      for (let i = 0; i < 45; i++) sim.step({ ...idleInput(), move: { x: 0, y: -1 } });
      return sim.state.player.y;
    };
    expect(free()).toBe(false);
    // Whoever walks at it stays before it.
    expect(push()).toBeGreaterThan(safe.y + 0.5);
    openSafe(sim);
    expect(free()).toBe(false);
    expect(push()).toBeGreaterThan(safe.y + 0.5);
  });

  const answered = () => {
    const sim = atMouth();
    for (const id of ['tideBox', 'tidePanel1', 'tidePanel2', 'tidePanel3', 'tideBox', 'tideScreen'] as const) work(sim, id);
    tell(sim);
    standAt(sim, home.x, home.y + 0.95);
    wait(sim, 0.5);
    expect(safeMoves(sim, 'tidewell')).toBe(true);
    return sim;
  };
  it('goes on opening while somebody is hit in front of it', () => {
    const sim = answered();
    const { hp } = sim.state.player;
    expect(hurtPlayer(sim, 20, 0, 1)).toBe(true);
    expect(sim.state.player.hp).toBeLessThan(hp);
    wait(sim, SAFE.bolt + SAFE.swings - 0.5);
    expect(safeMoves(sim, 'tidewell')).toBe(false);
    expect(inOpenSafe(sim, 'tidewell')?.item).toBe('machete');
    standAt(sim, home.x, home.y + 0.95);
    takeOut(sim);
    expect(has(sim)).toBe(true);
  });
  it('stands open with everything in it for the next survivor if somebody dies while its door moves', () => {
    const sim = answered();
    die(sim);
    expect(has(sim)).toBe(false);
    next(sim);
    goThrough(sim, 'tidewell');
    // The way from the beach takes far longer than the door.
    wait(sim, SAFE.bolt + SAFE.swings);
    standAt(sim, home.x, home.y + 0.95);
    wait(sim, 0.1);
    expect(stationJob(sim, 'tideSafe')).toMatchObject({ label: 'Take', idle: false });
    takeOut(sim);
    expect(has(sim)).toBe(true);
  });

  it('is something that the automated player comes back to from the moment in which its door begins to move, and not after that is empty', () => {
    const wants = (sim: Sim) => new Senses([]).look(sim).stations.find((s) => s.id === 'tideSafe')!.wants;
    expect(wants(inFront())).toBe(false);
    // Whoever is driven off now has seen that it opens (#250).
    const sim = answered();
    expect(wants(sim)).toBe(true);
    wait(sim, SAFE.bolt + SAFE.swings);
    expect(wants(sim)).toBe(true);
    takeOut(sim);
    expect(wants(sim)).toBe(false);
  });
  it('gives nothing to a thumb that went down before its door had gone round, for as long as that stays there', () => {
    const sim = answered();
    for (let i = 0; i < 90; i++) {
      sim.step({ ...idleInput(), action: true });
      expect(has(sim), `tick ${i}`).toBe(false);
      expect(sim.events.some((e) => e.type === 'station')).toBe(false);
    }
    expect(safeMoves(sim, 'tidewell')).toBe(false);
    wait(sim, 0.1);
    hold(sim, 0.1);
    expect(has(sim)).toBe(true);
  });
  it('keeps what is in it from a full bag and says why, and tells once what that is', () => {
    const sim = answered();
    wait(sim, 2);
    const { player: p } = sim.state;
    p.pack = Array.from({ length: packSize(p) }, () => ({ item: 'stoneAxe' as const, n: 1 }));
    expect(pickTarget(sim)).toMatchObject({ verb: 'station', station: 'tideSafe', obstacle: 'bagFull' });
    const all = hold(sim, 1);
    expect(all.filter((e) => e.type === 'refused')).toEqual([{ type: 'refused', why: 'bagFull' }]);
    expect(all.filter((e) => e.type === 'station')).toEqual([expect.objectContaining({ station: 'tideSafe', job: 'Take' })]);
    wait(sim, 0.1);
    const again = hold(sim, 1);
    expect(again.filter((e) => e.type === 'refused')).toHaveLength(1);
    expect(again.some((e) => e.type === 'station')).toBe(false);
    // That is kept beside the lamps that somebody has looked at, and is none of them.
    expect(NOTED.safe).toBeGreaterThan(1 << (cave.cave!.round.length - 1));
    expect(inOpenSafe(sim, 'tidewell')).toMatchObject({ x: home.x, y: home.y });
    p.pack.pop();
    wait(sim, 0.1);
    expect(hold(sim, 0.1)).toContainEqual(expect.objectContaining({ type: 'station', job: 'Take' }));
    expect(has(sim)).toBe(true);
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
