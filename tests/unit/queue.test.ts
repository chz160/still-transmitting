import { MeshBasicMaterial } from 'three';
import { describe, expect, it, vi } from 'vitest';
import { ANIMAL_KINDS } from '../../src/data/animals.ts';
import { KEPT, type KeptType } from '../../src/data/enemies.ts';
import { STRUCTURE_IDS, STRUCTURES, type StructureKind } from '../../src/data/structures.ts';
import { KeptView } from '../../src/render/actors.ts';
import { landmarkGeometry } from '../../src/render/models/landmarks.ts';
import { animalGeometry } from '../../src/render/models/animals.ts';
import { ModelQueue } from '../../src/render/models/queue.ts';
import { StructuresView } from '../../src/render/structures.ts';
import { newGame } from '../../src/sim/newGame.ts';
import { materials } from '../../src/sim/systems/build.ts';
import { gateOpen } from '../../src/sim/systems/structures.ts';
import { bare, FIELD, fill, mark, raise, standAt } from '../helpers/build.ts';

// Every model is made out of blocks in there, so counting the calls tells whether one has been made.
const made = vi.hoisted(() => ({ n: 0 }));
vi.mock('../../src/render/voxel.ts', async (original) => {
  const real = await original<typeof import('../../src/render/voxel.ts')>();
  return { ...real, meshVox: (...a: Parameters<typeof real.meshVox>) => (made.n++, real.meshVox(...a)) };
});

const { x: X, y: Y } = FIELD;
const VIEW = { x: X, y: 0, z: Y, yaw: 0, halfW: 12, halfH: 6, leanX: 0, leanZ: 0 };
const { area } = newGame({ seed: 1 });

const queue = new ModelQueue();
queue.enter(area);
const steps: number[] = [];
while (!queue.done) {
  const before = made.n;
  queue.step();
  steps.push(made.n - before);
}

/** How many models are made while something is done. */
function making(what: () => void): number {
  const before = made.n;
  what();
  return made.n - before;
}

describe('once the queue is empty', () => {
  it('it has made a model or a few parts of one at each step, and none twice', () => {
    expect(steps.length).toBeGreaterThan(100);
    expect(steps.filter((n) => n === 0)).toEqual([]);
    // Another one finds everything done.
    expect(making(() => {
      const again = new ModelQueue();
      again.enter(area);
      while (!again.done) again.step();
    })).toBe(0);
  });

  it('none of the Kept has to be made in the fight, whatever they wear', () => {
    for (const type of Object.keys(KEPT) as KeptType[]) for (let id = 0; id < 12; id++) expect(making(() => new KeptView(type, new MeshBasicMaterial(), id)), `${type} ${id}`).toBe(0);
  });

  it('nor an animal or a landmark', () => {
    for (const kind of ANIMAL_KINDS) for (let id = 0; id < 12; id++) expect(making(() => animalGeometry(kind, id)), `${kind} ${id}`).toBe(0);
    for (const { id } of area.places) expect(making(() => landmarkGeometry(id)), id).toBe(0);
  });

  it('nor a piece, unfinished, whole, damaged or open', () => {
    const sim = bare(newGame({ seed: 1, peaceful: true, area: 'test' }));
    const view = new StructuresView(new MeshBasicMaterial());
    const draw = (what: string) => expect(making(() => view.update(sim, VIEW, 0)), what).toBe(0);
    const away = () => standAt(sim, X - 5, Y + 0.5);
    const alone = (kind: StructureKind, done: boolean) => {
      sim.state.structures.length = 0;
      sim.base.refresh();
      away();
      return done ? raise(sim, kind, X, Y) : mark(sim, kind, X, Y);
    };
    for (const kind of STRUCTURE_IDS) {
      for (let n = 0; n < materials(kind).length; n++) {
        fill(sim, alone(kind, false), n);
        draw(`${kind}, with ${n} of what it needs`);
      }
      const s = alone(kind, true);
      for (const part of [1, 0.8, 0.5, 0.2]) {
        s.hp = STRUCTURES[kind].hp * part;
        draw(`${kind}, ${part} of it left`);
        if (kind === 'storage') s.taken = { item: 'wood', n: 1 };
        if (kind === 'gate') standAt(sim, X + 0.5, Y - 0.4);
        if (kind === 'gate') expect(gateOpen(sim, s)).toBe(true);
        draw(`${kind}, ${part} of it left, open`);
        delete s.taken;
        away();
      }
    }
  });
});
