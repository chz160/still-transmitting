import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { wrongWith } from '../../src/bot/check.ts';
import { SCREEN } from '../../src/data/bot.ts';
import { LIGHTS } from '../../src/data/light.ts';
import { PUZZLE_LINES, SAID, STATION, STATIONS, STEP_IDS, type StationId } from '../../src/data/puzzles.ts';
import { PLAYER } from '../../src/data/tuning.ts';
import { canStand } from '../../src/sim/move.ts';
import { openSave, SAVE_VERSION, type Saved } from '../../src/sim/save.ts';
import { Rng } from '../../src/sim/rng.ts';
import { Sim } from '../../src/sim/sim.ts';
import { pickTarget } from '../../src/sim/systems/context.ts';
import { inSight } from '../../src/sim/systems/light.ts';
import { gateOpen, isDone, openStations, progress, puzzleLine, rightCount, roundSeen, stationJob, stationsSeen, wholeLamps } from '../../src/sim/systems/puzzles.ts';
import { idleInput } from '../../src/sim/types.ts';
import { canPlace } from '../../src/sim/systems/structures.ts';
import { goThrough } from '../../src/sim/systems/ways.ts';
import type { Point } from '../../src/sim/path.ts';
import { G, heightAt } from '../../src/sim/world/area.ts';
import { getArea, mouthOf } from '../../src/sim/world/world.ts';
import { standAt } from '../helpers/build.ts';
import { atMouth, goTo, hold, setClock, tell, wait, work } from '../helpers/puzzler.ts';
import { finishes } from '../helpers/reach.ts';
import { die, next, reload } from '../helpers/ruins.ts';

/** Where the panels of the Tidewell stand, how somebody gets there, when they can be cleaned, and the box in the cave (#235). */

const PANELS = ['tidePanel1', 'tidePanel2', 'tidePanel3'] as const;
const island = getArea('island');
const cave = getArea('tidewell');
const mouth = mouthOf('tidewell');
const panels = island.stations.filter((s) => (PANELS as readonly StationId[]).includes(s.id));
const line = island.outworks.find((o) => o.place === 'tidewell')!;
const apart = (p: Point, q: Point) => Math.hypot(p.x - q.x, p.y - q.y);

/** Whether the player has something in the picture, whichever way they have turned it. */
function inPicture(sim: Sim, at: Point): boolean {
  const [dx, dy] = [at.x - sim.state.player.x, at.y - sim.state.player.y];
  const [across, deep] = [Math.abs(dx - dy) * Math.SQRT1_2, Math.abs(dx + dy) * Math.SQRT1_2];
  return ((across < SCREEN.across && deep < SCREEN.deep) || (deep < SCREEN.across && across < SCREEN.deep)) && inSight(sim, at.x, at.y);
}
function way(sim: Sim, from: Point, to: Point, near = 0): Point[] {
  const all = sim.paths.find(sim.area, from, to, { limit: 80_000, near, who: 'player' });
  if (!all) throw new Error(`no way to ${to.x}, ${to.y}`);
  return all;
}
const long = (from: Point, all: readonly Point[]) => all.reduce((sum, p, i) => sum + apart(p, all[i - 1] ?? from), 0);

/** Places along the shore from where they come out of the sea to the cave. */
const SHORE = [[96, 178], [86, 178], [76, 176], [66, 174], [57, 172], [49, 169], [44, 166]] as const;

describe('the way from the landing into the cave', () => {
  it.each(['signal', 'shore'] as const)('by the %s, never has the panels in the picture, whichever way that is turned', (by) => {
    for (let seed = 1; seed <= 20; seed++) {
      const sim = atMouth({ seed });
      const dice = Rng.seeded(seed * 77 + 5);
      const off = (most: number) => (dice.int(0, 2000) / 1000 - 1) * most;
      const from = { x: island.spawn.x, y: island.spawn.y };
      // Nobody walks with a ruler. Every leg ends some metres beside the straight line.
      const via = by === 'shore' ? SHORE.map(([x, y]) => ({ x: x + off(3), y: y - Math.abs(off(4)) }))
        : [1, 2, 3, 4, 5, 6].map((i) => ({ x: from.x + ((mouth.x - from.x) * i) / 7 + off(9), y: from.y + ((mouth.y - from.y) * i) / 7 + off(9) }));
      let at: Point = from;
      const all = [...via, { x: mouth.x, y: mouth.y + 1 }].flatMap((to) => {
        const leg = way(sim, at, to, 3);
        at = leg.at(-1) ?? at;
        return leg;
      });
      expect(apart(at, mouth)).toBeLessThan(6);
      for (const p of all) {
        standAt(sim, p.x, p.y);
        for (const s of panels) expect(inPicture(sim, s), `seed ${seed}, at ${p.x}, ${p.y}`).toBe(false);
      }
    }
  });

  it('does not show them from before the mouth either, where somebody looks around first', () => {
    const sim = atMouth();
    for (let dx = -2; dx <= 6; dx++) for (let dy = 1; dy <= 6; dy++) {
      standAt(sim, mouth.x + dx, mouth.y + dy);
      for (const s of panels) expect(inPicture(sim, s), `${dx}, ${dy}`).toBe(false);
    }
  });
});

describe('the cable', () => {
  it('leads from the dark of the mouth to the panels, and from each piece of it the next can be seen with bare eyes at night', () => {
    const { cable } = line;
    expect(apart(cable[0]!, mouth)).toBeLessThan(2);
    for (const [i, p] of cable.entries()) if (i) expect(apart(p, cable[i - 1]!), `piece ${i}`).toBeLessThan(LIGHTS.bare.radius - 1);
    expect(Math.min(...panels.map((s) => apart(s, cable.at(-1)!)))).toBeLessThan(1);
  });

  it('can be walked along, also by night, and then the panels are there', () => {
    for (const at of [0.42, 0.9]) {
      const sim = atMouth({ at });
      const seen = new Set<number>();
      let here: Point = { x: mouth.x, y: mouth.y + 1 };
      standAt(sim, here.x, here.y);
      // On to the farthest piece that is to be seen, as somebody would.
      for (let i = 0; i < 40; i++) {
        line.cable.forEach((p, k) => inPicture(sim, p) && seen.add(k));
        const to = line.cable[Math.max(...seen)]!;
        const leg = way(sim, here, to, 1);
        here = leg[Math.min(2, leg.length - 1)] ?? here;
        standAt(sim, here.x, here.y);
      }
      expect(seen.has(line.cable.length - 1)).toBe(true);
      expect(panels.every((s) => inPicture(sim, s)), `at ${at}`).toBe(true);
    }
  });

  it('is a short walk: there and back, with all of them cleaned, in well under a minute', () => {
    const sim = atMouth();
    const from = { x: mouth.x, y: mouth.y + 1 };
    const there = long(from, way(sim, from, { x: panels[1]!.x, y: panels[1]!.y + 1 }));
    expect(there).toBeGreaterThan(15);
    expect((2 * there) / PLAYER.walkSpeed + PANELS.reduce((n, id) => n + STATIONS[id].seconds, 0)).toBeLessThan(30);
  });
});

describe('what the panels stand on', () => {
  it('is in the water, where nobody could ever build and nothing has ever grown', () => {
    const { rock: r } = line;
    const sim = atMouth();
    for (let y = r.y; y < r.y + r.h; y++) for (let x = r.x; x < r.x + r.w; x++) {
      const t = y * island.w + x;
      expect([island.ground[t], island.nodeAt[t], island.solid[t]]).toEqual([G.shallow, -1, 1]);
      standAt(sim, x + 1.5, y + 1.5);
      expect(canPlace(sim, 'wall', x, y, 0)).not.toBeNull();
    }
    for (const s of panels) expect(s.x > r.x && s.x < r.x + r.w && s.y > r.y && s.y < r.y + r.h, s.id).toBe(true);
  });
});

describe('the panels', () => {
  const offers = (sim: Sim) => PANELS.map((id) => stationJob(sim, id)?.label ?? null);

  it('can only be looked at by whoever has met no reason for more, and nothing comes of that', () => {
    const sim = atMouth();
    goTo(sim, 'tidePanel2');
    expect(pickTarget(sim)).toMatchObject({ verb: 'station', station: 'tidePanel2' });
    expect(offers(sim)).toEqual(['Look', 'Look', 'Look']);
    // However long the thumb stays down, and however often it comes.
    const all = [hold(sim, 8), hold(sim, 8)].flatMap((one) => {
      // One look for each press. In every tick the line on the screen would begin anew, and nobody would see it before they let go.
      expect(one.filter((e) => e.type === 'station').length).toBe(1);
      return one;
    });
    expect(all.filter((e) => ['solved', 'rubs', 'hum'].includes(e.type))).toEqual([]);
    expect(progress(sim, 'tidewell')).toBeUndefined();
    expect(puzzleLine(sim)).toBeNull();
    expect(stationsSeen(sim)).toEqual([]);
    expect(SAID.panels).not.toMatch(/clean|wipe|later|yet|power|sun/i);
  });

  it.each<[string, (sim: Sim) => void]>([
    ['has flipped the breaker in vain', (sim) => void work(sim, 'tideBox')],
    ['has looked at the dead lock', (sim) => void work(sim, 'tideScreen')],
    // The journal tells them of the lock then, whether they have touched it or not.
    ['has stood before the machete behind its wire', (sim) => {
      goThrough(sim, 'tidewell');
      const at = cave.cave!.gear.find((g) => g.item === 'machete')!;
      standAt(sim, at.x - 2, at.y + 2);
      wait(sim, 0.2);
      expect(puzzleLine(sim)).toBe(PUZZLE_LINES.tideWire[0]);
      goThrough(sim, 'tidewell');
    }],
  ])('can be cleaned by whoever %s, and by all who come after them', (_, meet) => {
    const sim = atMouth();
    expect(offers(sim)).toEqual(['Look', 'Look', 'Look']);
    meet(sim);
    expect(offers(sim)).toEqual(['Wipe', 'Wipe', 'Wipe']);
    die(sim);
    next(sim);
    expect(offers(reload(sim))).toEqual(['Wipe', 'Wipe', 'Wipe']);
    setClock(sim, 6.42);
    for (const id of PANELS) work(sim, id);
    expect(isDone(sim, 'tideSun')).toBe(true);
  });

  it('are not touched by a thumb that was down already when they came there, and under one that went down for them all three get clean', () => {
    const sim = atMouth();
    work(sim, 'tideBox');
    goTo(sim, 'tidePanel2');
    const { x, y } = sim.state.player;
    // Here is nothing that the thumb could be for.
    standAt(sim, x, y + 6);
    const down = (seconds: number) => {
      for (let i = 0; i < seconds * 30; i++) sim.step({ ...idleInput(), action: true });
    };
    down(0.2);
    standAt(sim, x, y);
    down(4);
    expect(sim.state.player.act?.kind).not.toBe('station');
    expect(progress(sim, 'tidewell')!.steps).toEqual({});
    sim.step(idleInput());
    hold(sim, 11);
    expect(PANELS.every((id) => isDone(sim, STATIONS[id].step!))).toBe(true);
  });

  it('are no reason for somebody who has only been through the door', () => {
    const sim = atMouth();
    goThrough(sim, 'tidewell');
    wait(sim, 1);
    goThrough(sim, 'tidewell');
    expect(offers(sim)).toEqual(['Look', 'Look', 'Look']);
  });
});

describe('the box in the cave', () => {
  const box = cave.stations.find((s) => s.id === 'tideBox')!;
  const room = (p: Point) => cave.cave!.rooms[Math.floor(p.y) * cave.w + Math.floor(p.x)]!;

  it('is not in the room behind the mouth, but on the way of the cable to the wire', () => {
    const sim = atMouth();
    goThrough(sim, 'tidewell');
    expect(room({ x: box.x, y: box.y + 1 }) & room(cave.spawn)).toBe(0);
    expect(long(cave.spawn, way(sim, cave.spawn, { x: box.x, y: box.y + 1 }))).toBeGreaterThan(7);
    wait(sim, 1);
    expect(openStations(sim).some((s) => s.id === 'tideBox' && apart(s, sim.state.player) < STATION.reach)).toBe(false);
    // The cable passes right before it, and the lock is at its one end and the way out at the other.
    expect(Math.min(...cave.cave!.cable.map((p) => apart(p, box)))).toBeLessThan(1);
    expect(apart(cave.cave!.cable[0]!, cave.stations.find((s) => s.id === 'tideScreen')!)).toBeLessThan(2);
    expect(apart(cave.cave!.cable.at(-1)!, cave.spawn)).toBeLessThan(2);
  });

  it('leaves each lamp what it was: whole or broken, and known by the same number', () => {
    const was: Record<number, string> = { 1: '111011001101111', 2: '111101111011101', 7: '111111011010111', 12345: '111101111110101' };
    for (const [seed, lamps] of Object.entries(was)) expect(wholeLamps(Number(seed), 'tidewell').map(Number).join(''), seed).toBe(lamps);
    expect(cave.cave!.round.map((l) => l.turn).sort((a, b) => a - b)).toEqual(cave.cave!.round.map((_, i) => i));
  });
});

/**
 * Games that were saved by the version in which the panels stood beside the mouth and the box behind it: after the breaker had been flipped in vain, with one, two and all panels clean (the last by night and by
 * day), with the lamps on, the question read, and all done. In `camp` somebody lives on the shore right where the panels are now, stands in the water there, and has lost things in it. In `passage`
 * they stand where the box is now. In `early` one panel was cleaned on the way in, and nothing in the cave has been touched.
 */
const DIR = 'tests/fixtures/before-panels';
const GAMES = ['lever', 'one', 'two', 'night', 'hum', 'lit', 'asked', 'done', 'camp', 'passage', 'early'] as const;
type Game = (typeof GAMES)[number];
const stored = (name: Game) => JSON.parse(readFileSync(`${DIR}/${name}.json`, 'utf8')) as Saved;
const old = (name: Game) => JSON.parse(stored(name).text) as Sim['state'];
function open(name: Game): Sim {
  const o = openSave(stored(name), 'b');
  if (!('state' in o)) throw new Error(o.problem);
  return new Sim(o.state);
}

describe('a game from before the panels were moved', () => {
  it('is there in all of them', () => {
    expect(readdirSync(DIR).sort()).toEqual(GAMES.map((g) => `${g}.json`).sort());
  });

  it.each(GAMES)('%s: has lost nothing, and goes on where it was', (g) => {
    const was = old(g);
    const sim = open(g);
    const { state } = sim;
    expect(state.v).toBe(SAVE_VERSION);
    expect(state.puzzles).toEqual(was.puzzles);
    expect(state.player.pack).toEqual(was.player.pack);
    expect(state.structures).toEqual(was.structures);
    expect(state.drops.map((d) => [d.item, d.n])).toEqual(was.drops.map((d) => [d.item, d.n]));
    expect(state.packs.map((k) => k.pack)).toEqual(was.packs.map((k) => k.pack));
    const free = ({ x, y }: Point, r: number) => canStand(sim, sim.area, x, y, r, heightAt(sim.area, Math.floor(x), Math.floor(y)), 'player');
    expect(free(state.player, PLAYER.radius)).toBe(true);
    // They are where they were, or one step aside.
    expect(apart(state.player, was.player)).toBeLessThan(2);
    for (const o of [...state.drops, ...state.packs]) if (o.area === state.player.area && o.area === 'island') expect(free(o, 0.15)).toBe(true);
    expect(wrongWith(sim, true)).toBeNull();
    expect(finishes(sim)).toBe(true);
    expect(reload(reload(sim)).state).toEqual(state);
  });

  it.each(GAMES)('%s: nothing has to be done again, and the rest can be done', (g) => {
    const sim = open(g);
    sim.state.kept = [];
    const before = { ...sim.state.puzzles.tidewell!.steps };
    if (!isDone(sim, 'tideSun')) setClock(sim, Math.floor(sim.state.tick / (480 * 30)) + 1.42);
    for (const id of PANELS) {
      const step = STATIONS[id].step!;
      expect(stationJob(sim, id)?.label ?? null, id).toBe(before[step] === undefined ? 'Wipe' : null);
      if (!isDone(sim, step)) work(sim, id);
    }
    wait(sim, 0.1);
    if (!isDone(sim, 'tideLever')) work(sim, 'tideBox');
    wait(sim, 10);
    work(sim, 'tideScreen');
    tell(sim);
    expect(gateOpen(sim, 'tidewell')).toBe(true);
    const { steps } = progress(sim, 'tidewell')!;
    for (const id of STEP_IDS) if (before[id] !== undefined) expect(steps[id], id).toBe(before[id]);
  });

  it('early: whoever has cleaned one of them already is not sent away from the rest, and the journal tells of no wire that nobody has seen', () => {
    const sim = open('early');
    expect(progress(sim, 'tidewell')).toMatchObject({ steps: { tideWipe1: expect.any(Number) }, seen: ['tidePanel2'] });
    expect(puzzleLine(sim)).toBeNull();
    goThrough(sim, 'tidewell');
    goTo(sim, 'tidePanel2');
    expect(pickTarget(sim)).toMatchObject({ verb: 'station', station: 'tidePanel2', once: false });
    hold(sim, 3.2);
    expect(isDone(sim, 'tideWipe2')).toBe(true);
    // They have still not seen it. As soon as they have, it is there.
    expect(puzzleLine(sim)).toBeNull();
    work(sim, 'tideScreen');
    expect(puzzleLine(sim)).toBe(PUZZLE_LINES.tideWire[0]);
  });

  it('asked: still has in the journal what somebody had looked at, and the answer is the same', () => {
    const sim = open('asked');
    expect(roundSeen(sim, 'tidewell')).toEqual([[true, null, null, true], [false, false, false, true], [null, true, null, null]]);
    expect(rightCount(sim.state.seed, 'tidewell')).toEqual([4, 1, 4]);
  });
});
