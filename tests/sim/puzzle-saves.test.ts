import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { wrongWith } from '../../src/bot/check.ts';
import { TIME } from '../../src/data/light.ts';
import { PLAYER } from '../../src/data/tuning.ts';
import { pack, unpack } from '../../src/platform/backupBody.ts';
import { canStand } from '../../src/sim/move.ts';
import { openSave, SAVE_VERSION, sumOf, type Saved } from '../../src/sim/save.ts';
import { idleInput } from '../../src/sim/types.ts';
import { Sim } from '../../src/sim/sim.ts';
import { pickTarget } from '../../src/sim/systems/context.ts';
import { gateOpen, puzzleLine } from '../../src/sim/systems/puzzles.ts';
import { whereabouts } from '../../src/sim/systems/required.ts';
import { heightAt } from '../../src/sim/world/area.ts';
import { standAt } from '../helpers/build.ts';
import { breakOut } from '../helpers/captive.ts';
import { finishes } from '../helpers/reach.ts';
import { goTo, hold, solve, tell, wait, work } from '../helpers/puzzler.ts';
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
    // Whoever has had the machete, or stands at it, finds the safe open. For all others it has to be opened.
    expect(gateOpen(sim, 'tidewell')).toBe(g !== 'before');
    // They stand on something, also those who stood where there is something now.
    expect(canStand(sim, sim.area, p.x, p.y, PLAYER.radius, heightAt(sim.area, Math.floor(p.x), Math.floor(p.y)), 'player')).toBe(true);
    expect(whereabouts(sim, 'machete')).toHaveLength(1);
    expect(wrongWith(sim, true)).toBeNull();
    expect(finishes(sim)).toBe(true);
    // And it can be put away and taken up again, any number of times.
    expect(reload(reload(sim)).state).toEqual(sim.state);
  });

  it('machete, cleared, cell: has the machete in its safe again, open, if it is ever brought back there', () => {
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

  it('store: has the machete that they stood at from the first page that they open', () => {
    const sim = open(stored('store'));
    // There is a screen now where they stood, so they are one step aside. The button is for the safe as soon as it is in reach, and not for what is new.
    standAt(sim, 50.9, 20.8);
    wait(sim, 0.2);
    expect(pickTarget(sim)).toMatchObject({ verb: 'station', station: 'tideSafe' });
    expect(hold(sim, 0.5)).toContainEqual(expect.objectContaining({ type: 'station', station: 'tideSafe' }));
    sim.step({ ...idleInput(), commands: [{ type: 'takeOut' }] });
    expect(sim.state.player.pack.some((s) => s.item === 'machete')).toBe(true);
  });

  /** The same game with something in it that is different. */
  function changed(name: Game, change: (s: Sim['state']) => void): Sim {
    const saved = stored(name);
    const s = JSON.parse(saved.text) as Sim['state'];
    change(s);
    const text = JSON.stringify(s);
    return open({ ...saved, text, sum: sumOf({ ...saved, text }) });
  }
  const hanging = (s: Sim['state']) => s.drops.find((d) => d.item === 'machete' && d.area === 'tidewell')!;
  /** To the other end of the same room, where nobody gets at it. */
  const stepBack = (s: Sim['state']) => Object.assign(s.player, { x: 48.5, prevX: 48.5, y: 21.5, prevY: 21.5 });

  it('store: is shut for somebody who has only seen the machete, and they get it by the puzzle', () => {
    const sim = changed('store', stepBack);
    expect(gateOpen(sim, 'tidewell')).toBe(false);
    solve(sim);
    expect(gateOpen(sim, 'tidewell')).toBe(true);
  });

  it('store: is open for somebody whose bag was too full for the machete, wherever they are now', () => {
    const sim = changed('store', (s) => {
      stepBack(s);
      hanging(s).left = true;
    });
    expect(gateOpen(sim, 'tidewell')).toBe(true);
  });

  it('store: is open for somebody in whose game the machete was put back after it had been carried off', () => {
    // It gets a new number when it is put back, and the lantern still has that of the first day.
    const byLantern = changed('store', (s) => (stepBack(s), (hanging(s).id = s.nextId++)));
    expect(gateOpen(byLantern, 'tidewell')).toBe(true);
    // The lantern is gone, but the guards that came after both of them are there.
    const byGuards = changed('cell', (s) => {
      s.player.lost = null;
      s.packs = [];
      s.drops = [{ id: s.nextId++, area: 'tidewell', x: 51.5, y: 19.5, item: 'machete', n: 1, delay: 0 }];
    });
    expect(gateOpen(byGuards, 'tidewell')).toBe(true);
    // Or somebody is known to have died with it.
    const byBag = changed('cell', (s) => {
      s.kept = [];
      const old = s.packs.find((k) => k.pack.some((o) => o.item === 'machete'));
      const take = (all: { item: string }[]) => void all.splice(0, all.length, ...all.filter((o) => o.item !== 'machete'));
      if (old) take(old.pack);
      s.drops = [{ id: 2, area: 'tidewell', x: 51.5, y: 19.5, item: 'machete', n: 1, delay: 0 }];
      expect(s.player.lost!.carried.some((o) => o.item === 'machete')).toBe(true);
    });
    expect(gateOpen(byBag, 'tidewell')).toBe(true);
  });

  it('cleared: is open because the next cave is, also if nothing else tells that they had the machete', () => {
    const back = (s: Sim['state']) => Object.assign(s.drops.find((d) => d.item === 'machete')!, { id: 2, area: 'tidewell', x: 51.5, y: 19.5, prevX: 51.5, prevY: 19.5 });
    expect(gateOpen(changed('cleared', back), 'tidewell')).toBe(true);
    expect(gateOpen(changed('cleared', (s) => (back(s), (s.nodes = {}))), 'tidewell')).toBe(false);
  });

  it('before: sees the machete behind the wire', () => {
    const sim = changed('store', stepBack);
    Object.assign(sim.state.player, { x: 50.32, y: 19.4, prevX: 50.32, prevY: 19.4 });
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
  for (const id of ['tideScreen', 'tidePanel1', 'tidePanel2'] as const) work(sim, id);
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
