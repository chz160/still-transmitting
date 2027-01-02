import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { wrongWith } from '../../src/bot/check.ts';
import { PLAYER } from '../../src/data/tuning.ts';
import { canStand } from '../../src/sim/move.ts';
import { openSave, SAVE_VERSION, sumOf, type Saved } from '../../src/sim/save.ts';
import { Sim } from '../../src/sim/sim.ts';
import { gateOpen, puzzleLine, stationJob } from '../../src/sim/systems/puzzles.ts';
import { backToSource, sourceOf, whereabouts } from '../../src/sim/systems/required.ts';
import { heardFrom, leadOf } from '../../src/sim/systems/signal.ts';
import { goThrough } from '../../src/sim/systems/ways.ts';
import { heightAt } from '../../src/sim/world/area.ts';
import { getArea } from '../../src/sim/world/world.ts';
import { relieve, toPit, wait, work } from '../helpers/puzzler.ts';
import { finishes } from '../helpers/reach.ts';
import { reload } from '../helpers/ruins.ts';

/**
 * Games that were saved by version 21, from before the mask lay at the bottom of the basin of the Sump. With nobody near it yet; with the mask in the bag; outside again after somebody had been in the pump house and left it
 * there; with the mask put down on the shore; wading right where the pit is now; standing where a shelf is now; killed in there, with the bag in the basin; and with the Watcher of the workshop lying there for good.
 */
const DIR = 'tests/fixtures/before-sump';
const GAMES = ['laid', 'bag', 'pumps', 'down', 'basin', 'shelf', 'killed', 'watcher'] as const;
type Game = (typeof GAMES)[number];
/** Those in which somebody has been near it. */
const OPEN: readonly Game[] = ['bag', 'pumps', 'down'];
const stored = (name: Game) => JSON.parse(readFileSync(`${DIR}/${name}.json`, 'utf8')) as Saved;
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
const area = getArea('sump');
const source = area.cave!.gear.find((g) => g.item === 'filterMask')!;
const maskOf = (sim: Sim) => sim.state.drops.find((d) => d.item === 'filterMask');

describe('a game from before the mask lay in the pit', () => {
  it('is there in all of them, each of version 21', () => {
    expect(readdirSync(DIR).sort()).toEqual(GAMES.map((g) => `${g}.json`).sort());
    for (const g of GAMES) expect((JSON.parse(stored(g).text) as Sim['state']).v, g).toBe(21);
  });

  it.each(GAMES)('%s: loses nothing, and whatever was reached stays reached', (g) => {
    const was = JSON.parse(stored(g).text) as Sim['state'];
    const sim = open(stored(g));
    expect(sim.state.v).toBe(SAVE_VERSION);
    const p = sim.state.player;
    expect(p.pack).toEqual(was.player.pack);
    expect(sim.state.drops.map((d) => d.item)).toEqual(was.drops.map((d) => d.item));
    expect(sim.state.packs.map((k) => k.pack)).toEqual(was.packs.map((k) => k.pack));
    expect(gateOpen(sim, 'sump')).toBe(OPEN.includes(g));
    expect(canStand(sim, sim.area, p.x, p.y, PLAYER.radius, heightAt(sim.area, Math.floor(p.x), Math.floor(p.y)), 'player')).toBe(true);
    expect(whereabouts(sim, 'filterMask')).toHaveLength(1);
    expect(wrongWith(sim, true)).toBeNull();
    expect(finishes(sim)).toBe(true);
    expect(reload(reload(sim)).state).toEqual(sim.state);
  });

  it('laid, basin, shelf, killed, watcher: the mask has moved into the case, and can be had there', () => {
    for (const g of GAMES) {
      if (OPEN.includes(g)) continue;
      const sim = open(stored(g));
      expect(maskOf(sim), g).toMatchObject({ area: 'sump', x: source.x, y: source.y });
      expect(whereabouts(sim, 'filterMask')[0]!.in, g).toBe('source');
      sim.state.kept = [];
      sim.state.visits = null;
      toPit(sim);
      work(sim, 'sumpScreen');
      relieve(sim);
      wait(sim, 6.5);
      // What lay about in the bag of somebody who was killed is taken first, or there is no room.
      sim.state.player.pack = [];
      work(sim, 'sumpCase');
      expect(sim.state.player.pack.some((o) => o.item === 'filterMask'), g).toBe(true);
    }
  });

  it('pumps: it lies on in the pump house, the signal leads there, and it goes back there', () => {
    const sim = open(stored('pumps'));
    const old = { x: source.before!.x, y: source.before!.y };
    expect(maskOf(sim)).toMatchObject({ area: 'sump', ...old });
    expect(sourceOf(sim, 'filterMask')).toEqual({ area: 'sump', ...old });
    expect(whereabouts(sim, 'filterMask')[0]!.in).toBe('source');
    goThrough(sim, 'sump');
    expect(leadOf(sim)).toMatchObject({ area: 'sump', item: 'filterMask', held: false, at: old });
    expect(heardFrom(sim)).toEqual(old);
    sim.state.drops = sim.state.drops.filter((d) => d.item !== 'filterMask');
    backToSource(sim, 'filterMask');
    expect(maskOf(sim)).toMatchObject(old);
    // Nothing is asked of them, and everything can still be played. The case is empty then.
    expect(puzzleLine(sim)).toBeNull();
    sim.state.kept = [];
    toPit(sim);
    expect(stationJob(sim, 'sumpCase')).toMatchObject({ label: 'Look', idle: true });
    work(sim, 'sumpScreen');
    relieve(sim);
    wait(sim, 7);
    expect(stationJob(sim, 'sumpCase')).toMatchObject({ label: 'Look' });
  });

  it('basin, shelf: they stand beside it, and nobody is in the water of the pit or in the shelf', () => {
    const pit = area.cave!.pit!;
    for (const g of ['basin', 'shelf'] as const) {
      const was = (JSON.parse(stored(g).text) as Sim['state']).player;
      const p = open(stored(g)).state.player;
      const tile = (o: { x: number; y: number }) => Math.floor(o.y) * area.w + Math.floor(o.x);
      expect(pit.has(tile(was)) || area.solid[tile(was)]! > 0, g).toBe(true);
      expect(pit.has(tile(p)), g).toBe(false);
      expect(Math.hypot(p.x - was.x, p.y - was.y), g).toBeLessThan(3);
    }
  });

  it('the Watcher of the workshop keeps watch at his new post, and one that is dead stays dead', () => {
    const post = { x: 20.5, y: 28.5 };
    for (const g of GAMES) {
      const was = (JSON.parse(stored(g).text) as Sim['state']).kept.filter((k) => k.area === 'sump');
      const all = open(stored(g)).state.kept.filter((k) => k.area === 'sump');
      expect(all, g).toHaveLength(was.length);
      const k = all.find((o) => o.post?.x === post.x && o.post.y === post.y)!;
      expect(k, g).toBeDefined();
      // Where that one lay, a shelf is in the way now: he lies at the post.
      expect(k, g).toMatchObject({ x: post.x, y: post.y, ...(g === 'watcher' ? { mode: 'down', dead: true } : { mode: 'guard' }) });
    }
  });

  it('tells by any one thing that somebody has been near it', () => {
    expect(gateOpen(changed(stored('laid'), () => {}), 'sump')).toBe(false);
    const by: Record<string, (s: Sim['state']) => void> = {
      'the pump house has been seen': (s) => (s.caves.sump!.rooms |= 1 << 3),
      'the bag was too full': (s) => (s.drops.find((d) => d.item === 'filterMask')!.left = true),
      'it lies elsewhere': (s) => Object.assign(s.drops.find((d) => d.item === 'filterMask')!, { area: 'island', x: 170.5, y: 97.5 }),
      'it is in the bag': (s) => ((s.drops = s.drops.filter((d) => d.item !== 'filterMask')), s.player.pack.push({ item: 'filterMask', n: 1 })),
      'they stand there': (s) => Object.assign(s.player, { area: 'sump', x: 60.5, y: 32.5, prevX: 60.5, prevY: 32.5 }),
      'somebody has been behind the spores': (s) => (s.nodes.sump = { ...s.nodes.sump, [area.nodes.find((n) => n.name === '3-4')!.tile]: { cleared: '3-4' } }),
      'the next cave has been entered': (s) => (s.caves.choir = { rooms: 1, laid: [] }),
    };
    for (const [why, change] of Object.entries(by)) expect(gateOpen(changed(stored('laid'), change), 'sump'), why).toBe(true);
  });
});
