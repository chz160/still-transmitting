import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { wrongWith } from '../../src/bot/check.ts';
import type { ItemId } from '../../src/data/items.ts';
import { NODES } from '../../src/data/nodes.ts';
import type { CaveId } from '../../src/data/places.ts';
import { PLAYER } from '../../src/data/tuning.ts';
import { canStand } from '../../src/sim/move.ts';
import { newGame } from '../../src/sim/newGame.ts';
import { openSave, SAVE_VERSION, seal } from '../../src/sim/save.ts';
import { Sim } from '../../src/sim/sim.ts';
import { pickTarget } from '../../src/sim/systems/context.ts';
import { defeat } from '../../src/sim/systems/needs.ts';
import { goThrough } from '../../src/sim/systems/ways.ts';
import { heightAt } from '../../src/sim/world/area.ts';
import { mouthOf } from '../../src/sim/world/world.ts';
import { standAt } from '../helpers/build.ts';
import { untilCell } from '../helpers/captive.ts';
import { run, scriptedInputs, until } from '../helpers/inputs.ts';
import type { GameState } from '../../src/sim/types.ts';
import { finishes } from '../helpers/reach.ts';

const reload = (sim: Sim): Sim => {
  const open = openSave(JSON.parse(JSON.stringify(seal(sim.state, 1, 'a', 'b'))), 'b');
  if (!('state' in open)) throw new Error(open.problem);
  return new Sim(open.state);
};
const NEW: readonly CaveId[] = ['rootcellar', 'sump', 'choir'];
function within(id: CaveId, pack: readonly ItemId[] = ['machete', 'steelPick', 'filterMask']): Sim {
  const sim = newGame({ seed: 4, area: 'island' });
  sim.state.player.pack = pack.map((item) => ({ item, n: 1 }));
  sim.state.player.weapon = 'machete';
  goThrough(sim, id);
  return sim;
}

describe('a game in one of the other caves', () => {
  it.each(NEW)('goes on from the middle of the %s exactly as if it had never been put away', (id) => {
    const sim = within(id);
    // In the middle of it, with its guards at whatever they are doing. Then the same half minute twice.
    const go = scriptedInputs(3);
    // Without the button, which would lead out again right at the mouth.
    for (let i = 0; i < 600; i++) sim.step({ ...go(), action: false });
    expect(sim.state.player.area).toBe(id);
    const copy = reload(sim);
    expect(copy.state).toEqual(sim.state);
    const on = scriptedInputs(5);
    for (let i = 0; i < 900; i++) {
      const input = on();
      sim.step(input);
      copy.step(input);
    }
    expect(copy.state).toEqual(sim.state);
    expect(wrongWith(copy, true)).toBeNull();
  });

  it.each(NEW)('in which somebody is taken in the %s goes on in the cell of the Tidewell, with the pack there', (id) => {
    const sim = within(id);
    defeat(sim, 'kept');
    untilCell(sim);
    const { state: s } = sim;
    expect([s.player.area, s.player.captured, s.player.pack.length]).toEqual(['tidewell', true, 0]);
    expect(s.packs).toHaveLength(1);
    expect(s.packs[0]!.area).toBe('tidewell');
    expect(s.packs[0]!.pack.map((o) => o.item).sort()).toEqual(['filterMask', 'machete', 'steelPick']);
    expect(finishes(sim)).toBe(true);
    // Those who keep that cave are still there for the next visit.
    expect(s.kept.some((k) => k.area === id && k.post)).toBe(true);
  });

  it('that is from version 9 and has the machete goes on from there: into the Rootcellar', () => {
    const old = JSON.parse(readFileSync('tests/fixtures/saves/v9.island.json', 'utf8')) as GameState;
    expect(old.v).toBe(9);
    const open = openSave(seal(old, 1, 'a', 'b'), 'b');
    if (!('state' in open)) throw new Error(open.problem);
    expect(open.state.v).toBe(SAVE_VERSION);
    const sim = new Sim(open.state);
    expect(sim.state.caves.tidewell!.laid).toContain('machete');
    const p = sim.state.player;
    expect(p.area).toBe('island');
    Object.assign(sim.state, { kept: [], animals: [], visits: null });
    Object.assign(p, { hp: 100, act: null, defeated: false });
    // The stored game is one from the workshop, in which nobody holds what was laid out.
    p.pack.push({ item: 'machete', n: 1 });
    const { x, y } = mouthOf('rootcellar');
    standAt(sim, x, y + 1.1, -Math.PI / 2);
    run(sim, 0.1);
    expect(pickTarget(sim)).toMatchObject({ verb: 'cut' });
    expect(until(sim, 15, () => p.area === 'rootcellar', ({ state: { tick } }) => ({ action: tick % 20 < 14 }))).toBeGreaterThan(2);
    expect(finishes(sim)).toBe(true);
  });
});

describe('the steel pick', () => {
  it('mines in half the time of the stone one', () => {
    const time = (pick: ItemId) => {
      const sim = newGame({ seed: 1, area: 'island', peaceful: true });
      sim.state.animals = [];
      const p = sim.state.player;
      const rock = sim.area.nodes.find((n) => NODES[n.kind].harvest === 'mine' && NODES[n.kind].hp > 60 && canStand(sim, sim.area, n.x, n.y + 1.2, PLAYER.radius, heightAt(sim.area, Math.floor(n.x), Math.floor(n.y + 1.2)), 'player'))!;
      p.pack = [{ item: pick, n: 1 }];
      standAt(sim, rock.x, rock.y + 1.2, -Math.PI / 2);
      return until(sim, 40, () => sim.nodeOn(sim.area, rock.tile) === null, () => ({ action: true }));
    };
    const [stone, steel] = [time('stonePick'), time('steelPick')];
    expect(steel).toBeGreaterThan(0);
    expect(stone / steel).toBeGreaterThan(1.6);
    expect(stone / steel).toBeLessThan(2.5);
  });
});
