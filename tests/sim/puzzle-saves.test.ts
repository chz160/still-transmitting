import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { wrongWith } from '../../src/bot/check.ts';
import { TIME } from '../../src/data/light.ts';
import { PLAYER } from '../../src/data/tuning.ts';
import { pack, unpack } from '../../src/platform/backupBody.ts';
import { canStand } from '../../src/sim/move.ts';
import { openSave, SAVE_VERSION, type Saved } from '../../src/sim/save.ts';
import { Sim } from '../../src/sim/sim.ts';
import { pickTarget } from '../../src/sim/systems/context.ts';
import { gateOpen, puzzleLine } from '../../src/sim/systems/puzzles.ts';
import { whereabouts } from '../../src/sim/systems/required.ts';
import { heightAt } from '../../src/sim/world/area.ts';
import { breakOut } from '../helpers/captive.ts';
import { finishes } from '../helpers/reach.ts';
import { goTo, solve, tell, wait, work } from '../helpers/puzzler.ts';
import { die, next, reload } from '../helpers/ruins.ts';

/**
 * Games that were saved by the last version without puzzles, as it wrote them: before the Tidewell, in its store beside the machete, with the machete in the bag, with the Rootcellar cut open and the
 * machete lying on the shore, and in the cell with the machete on the heap.
 */
const DIR = 'tests/fixtures/before-puzzles';
const GAMES = ['before', 'store', 'machete', 'cleared', 'cell'] as const;
type Game = (typeof GAMES)[number];
const stored = (name: Game) => JSON.parse(readFileSync(`${DIR}/${name}.json`, 'utf8')) as Saved;
function open(saved: Saved): Sim {
  const o = openSave(saved, 'b');
  if (!('state' in o)) throw new Error(o.problem);
  return new Sim(o.state);
}
const old = (name: Game) => JSON.parse(stored(name).text) as Sim['state'];

describe('a game from before the puzzles', () => {
  it('is there in all five, each of version 17', () => {
    expect(readdirSync(DIR).sort()).toEqual(GAMES.map((g) => `${g}.json`).sort());
    for (const g of GAMES) expect(old(g).v, g).toBe(17);
    expect(old('store').player.area).toBe('tidewell');
    expect(old('cell').player.captured).toBe(true);
  });

  it.each(GAMES)('%s: loses nothing, and whatever was reached is still open', (g) => {
    const was = old(g);
    const sim = open(stored(g));
    expect(sim.state.v).toBe(SAVE_VERSION);
    const p = sim.state.player;
    expect(p.pack).toEqual(was.player.pack);
    expect(sim.state.packs.map((k) => k.pack)).toEqual(was.packs.map((k) => k.pack));
    expect(sim.state.drops.map((d) => d.item)).toEqual(was.drops.map((d) => d.item));
    // Whoever has had the machete finds the cage open. For all others it has to be opened.
    expect(gateOpen(sim, 'tidewell')).toBe(g !== 'before' && g !== 'store');
    // They stand on something, also those who stood where there is something now.
    expect(canStand(sim, sim.area, p.x, p.y, PLAYER.radius, heightAt(sim.area, Math.floor(p.x), Math.floor(p.y)), 'player')).toBe(true);
    expect(whereabouts(sim, 'machete')).toHaveLength(1);
    expect(wrongWith(sim, true)).toBeNull();
    expect(finishes(sim)).toBe(true);
    // And it can be put away and taken up again, any number of times.
    expect(reload(reload(sim)).state).toEqual(sim.state);
  });

  it('machete, cleared, cell: has the machete in its cage again, open, if it is ever brought back there', () => {
    for (const g of ['machete', 'cleared', 'cell'] as const) {
      const sim = open(stored(g));
      expect(puzzleLine(sim), g).toBeNull();
      // All that there is to it can still be played.
      if (g === 'cell') continue;
      sim.state.tick = Math.round(3.4 * TIME.day * 30);
      solve(sim);
      expect(sim.state.puzzles.tidewell!.by, g).toBe(sim.state.player.name);
    }
  });

  it('store: sees the machete behind the wire, and gets it by the puzzle', () => {
    const sim = open(stored('store'));
    wait(sim, 0.2);
    expect(pickTarget(sim)?.verb).toBe('station');
    expect(sim.state.player.pack.some((s) => s.item === 'machete')).toBe(false);
    solve(sim);
    expect(gateOpen(sim, 'tidewell')).toBe(true);
  });

  it('cell: gets out as before', () => {
    const sim = open(stored('cell'));
    expect(breakOut(sim, 3).seconds).toBeGreaterThan(0);
  });

  it.each(GAMES)('%s: comes out of a backup in the same way', async (g) => {
    // On its way there and back it is packed text, and nothing else.
    const back = JSON.parse((await unpack(await pack(JSON.stringify(stored(g)))))!) as Saved;
    expect(open(back).state).toEqual(open(stored(g)).state);
  });
});

it('a game that is put away in the middle of the puzzle goes on there, whoever plays it by then', () => {
  let sim = open(stored('before'));
  for (const id of ['tidePanel1', 'tidePanel2'] as const) work(sim, id);
  sim = reload(sim);
  work(sim, 'tidePanel3');
  work(sim, 'tideBox');
  // While the lamps are coming on and the note is thin.
  wait(sim, 2);
  const copy = reload(sim);
  wait(sim, 10);
  wait(copy, 10);
  expect(copy.state).toEqual(sim.state);
  die(copy);
  next(copy);
  copy.state.tick = Math.round(4.4 * TIME.day * 30);
  goTo(copy, 'tideScreen');
  work(copy, 'tideScreen');
  tell(copy);
  expect(gateOpen(copy, 'tidewell')).toBe(true);
});
