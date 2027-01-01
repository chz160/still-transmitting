import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { wrongWith } from '../../src/bot/check.ts';
import { PLAYER } from '../../src/data/tuning.ts';
import { canStand } from '../../src/sim/move.ts';
import { openSave, SAVE_VERSION, sumOf, type Saved } from '../../src/sim/save.ts';
import { Sim } from '../../src/sim/sim.ts';
import { gateOpen, isDone, puzzleLine } from '../../src/sim/systems/puzzles.ts';
import { whereabouts } from '../../src/sim/systems/required.ts';
import { keeperOf, seatsOf } from '../../src/sim/systems/supper.ts';
import { goThrough } from '../../src/sim/systems/ways.ts';
import { idleInput } from '../../src/sim/types.ts';
import { heightAt } from '../../src/sim/world/area.ts';
import { getArea } from '../../src/sim/world/world.ts';
import { standAt } from '../helpers/build.ts';
import { ring, toBell, wait } from '../helpers/puzzler.ts';
import { finishes } from '../helpers/reach.ts';
import { reload } from '../helpers/ruins.ts';

/**
 * Games that were saved by version 18, which is the one that people played before somebody stood in the doorway of the Rootcellar. In the cave before that doorway, in it where there is rock now,
 * behind it, outside again after the bag was too full for the pick, with the pick on the shore, with the pick thrown down there and the next cave cut open, and in the Tidewell without any of that.
 */
const DIR = 'tests/fixtures/before-rootcellar';
const GAMES = ['before', 'doorway', 'behind', 'told', 'pick', 'cleared', 'tidewell'] as const;
type Game = (typeof GAMES)[number];
const SHUT: readonly Game[] = ['before', 'tidewell'];
const read = (path: string) => JSON.parse(readFileSync(path, 'utf8')) as Saved;
const stored = (name: Game) => read(`${DIR}/${name}.json`);
function open(saved: Saved): Sim {
  const o = openSave(saved, 'b');
  if (!('state' in o)) throw new Error(o.problem);
  return new Sim(o.state);
}
/** The same game with something in it that is different. */
function changed(saved: Saved, change: (s: Sim['state']) => void): Sim {
  const s = JSON.parse(saved.text) as Sim['state'];
  change(s);
  const text = JSON.stringify(s);
  return open({ ...saved, text, sum: sumOf({ ...saved, text }) });
}
const shore = (s: Sim['state']) => Object.assign(s.player, { area: 'island', x: 44.5, y: 102.6, prevX: 44.5, prevY: 102.6 });
const area = getArea('rootcellar');

describe('a game from before somebody stood in that doorway', () => {
  it('is there in all of them, each of version 18', () => {
    expect(readdirSync(DIR).sort()).toEqual(GAMES.map((g) => `${g}.json`).sort());
    for (const g of GAMES) expect((JSON.parse(stored(g).text) as Sim['state']).v, g).toBe(18);
  });

  it.each(GAMES)('%s: loses nothing, and whatever was reached is still open', (g) => {
    const was = JSON.parse(stored(g).text) as Sim['state'];
    const sim = open(stored(g));
    expect(sim.state.v).toBe(SAVE_VERSION);
    const p = sim.state.player;
    expect(p.pack).toEqual(was.player.pack);
    expect(sim.state.drops.map((d) => d.item)).toEqual(was.drops.map((d) => d.item));
    expect(gateOpen(sim, 'rootcellar')).toBe(!SHUT.includes(g));
    expect(gateOpen(sim, 'tidewell')).toBe(true);
    // Those who have looked at lamps in the first cave still have.
    expect(sim.state.puzzles.tidewell!.noted).toBe((was.puzzles.tidewell as unknown as { lamps: number }).lamps);
    expect(canStand(sim, sim.area, p.x, p.y, PLAYER.radius, heightAt(sim.area, Math.floor(p.x), Math.floor(p.y)), 'player')).toBe(true);
    expect(whereabouts(sim, 'steelPick')).toHaveLength(1);
    expect(wrongWith(sim, true)).toBeNull();
    expect(finishes(sim)).toBe(true);
    expect(reload(reload(sim)).state).toEqual(sim.state);
  });

  it('doorway, behind: walks out from there, and he sits at the table', () => {
    for (const g of ['doorway', 'behind'] as const) {
      const sim = open(stored(g));
      sim.state.kept = [];
      sim.step(idleInput());
      expect(keeperOf(sim)).toMatchObject({ mode: 'sits', x: seatsOf(area).head.x });
      const out = { x: area.cave!.keeper!.x, y: area.cave!.keeper!.y + 3 };
      expect(sim.paths.find(area, sim.state.player, out, { limit: 9999, who: 'player' }), g).not.toBeNull();
      standAt(sim, area.cave!.keeper!.x, area.cave!.keeper!.y - 1);
      for (let i = 0; i < 30; i++) sim.step({ ...idleInput(), move: { x: 0, y: 1 } });
      expect(sim.state.player.y, g).toBeGreaterThan(out.y - 1);
    }
  });

  it('pick: is told nothing about a door that is open, and can still have the bell ring', () => {
    const sim = open(stored('pick'));
    goThrough(sim, 'rootcellar');
    sim.state.kept = [];
    wait(sim, 1);
    expect(puzzleLine(sim)).toBeNull();
    toBell(sim);
    ring(sim);
    expect(isDone(sim, 'rootBell')).toBe(true);
  });

  /** Each of these alone is enough, if nothing else tells. */
  const bare = (s: Sim['state']) => {
    shore(s);
    s.caves.rootcellar!.rooms = 1;
    for (const d of s.drops) delete d.left;
  };
  it('tells by any one thing that somebody has been there', () => {
    expect(gateOpen(changed(stored('behind'), bare), 'rootcellar')).toBe(false);
    const by: Record<string, (s: Sim['state']) => void> = {
      'the room has been seen': (s) => (s.caves.rootcellar!.rooms = 17),
      'the bag was too full': (s) => (s.drops.find((d) => d.item === 'steelPick')!.left = true),
      'it lies elsewhere': (s) => Object.assign(s.drops.find((d) => d.item === 'steelPick')!, { area: 'island', x: 44.5, y: 101.5 }),
      'it is in the bag': (s) => ((s.drops = s.drops.filter((d) => d.item !== 'steelPick')), s.player.pack.push({ item: 'steelPick', n: 1 })),
      'they stand there': (s) => Object.assign(s.player, { area: 'rootcellar', x: 37.5, y: 21.9, prevX: 37.5, prevY: 21.9 }),
      'the next cave is open': (s) => (s.nodes.island = { ...s.nodes.island, [getArea('island').nodes.find((n) => n.name === 'sump')!.tile]: { cleared: 'sump' } }),
    };
    for (const [why, change] of Object.entries(by)) expect(gateOpen(changed(stored('behind'), (s) => (bare(s), change(s))), 'rootcellar'), why).toBe(true);
  });

  it('is open as well if it is older than all puzzles', () => {
    const older = read('tests/fixtures/before-puzzles/cleared.json');
    const seen = (rooms: number) => changed(older, (s) => (s.caves.rootcellar = { rooms, laid: ['steelPick'] }, s.drops.push({ id: s.nextId++, area: 'rootcellar', x: 37.5, y: 19.5, item: 'steelPick', n: 1, delay: 0 })));
    expect(gateOpen(seen(1), 'rootcellar')).toBe(false);
    expect(gateOpen(seen(1 | (1 << 4)), 'rootcellar')).toBe(true);
  });
});
