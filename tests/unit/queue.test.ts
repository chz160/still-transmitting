import { MeshBasicMaterial, type Mesh } from 'three';
import { describe, expect, it, vi } from 'vitest';
import { ANIMAL_KINDS } from '../../src/data/animals.ts';
import { CAVES } from '../../src/data/caves.ts';
import { KEPT, type KeptType } from '../../src/data/enemies.ts';
import { ITEM_IDS } from '../../src/data/items.ts';
import type { CaveId } from '../../src/data/places.ts';
import { STRUCTURE_IDS, STRUCTURES, type StructureKind } from '../../src/data/structures.ts';
import { KeptView } from '../../src/render/actors.ts';
import { CavernsView } from '../../src/render/caverns.ts';
import { FittingsView, lampGeometry } from '../../src/render/fittings.ts';
import { landmarkGeometry } from '../../src/render/models/landmarks.ts';
import { animalGeometry } from '../../src/render/models/animals.ts';
import { ModelQueue } from '../../src/render/models/queue.ts';
import { dropGeometry, tinGeometry, toolGeometry } from '../../src/render/models/tools.ts';
import { WAYS } from '../../src/render/models/ruins.ts';
import { traceGeometry } from '../../src/render/models/traces.ts';
import { PropsView } from '../../src/render/props.ts';
import { StructuresView } from '../../src/render/structures.ts';
import { newGame } from '../../src/sim/newGame.ts';
import { materials } from '../../src/sim/systems/build.ts';
import { caveLamps } from '../../src/sim/systems/light.ts';
import { gateOpen } from '../../src/sim/systems/structures.ts';
import { getArea } from '../../src/sim/world/world.ts';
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
const CAVE_IDS = Object.keys(CAVES) as CaveId[];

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

describe('what is wanted soon or later', () => {
  it('goes before or behind the rest, again and again, but nothing comes back that is made already', () => {
    const q = new ModelQueue();
    const order: string[] = [];
    const some = (name: string, n: number) => Array.from({ length: n }, (_, i) => () => void order.push(`${name}${i}`));
    (q as unknown as { todo: (() => void)[] }).todo = some('rest', 2);
    const [scene, other] = [some('scene', 4), some('other', 1)];
    q.soon(scene);
    q.later(other);
    q.step();
    // Skipped: what is left of it waits for all others.
    q.later(scene);
    q.step();
    // And wanted after all.
    q.soon(scene);
    while (!q.done) q.step();
    expect(order).toEqual(['scene0', 'rest0', 'scene1', 'scene2', 'scene3', 'rest1', 'other0']);
    q.soon(scene);
    expect(q.done).toBe(true);
  });
});

describe('once the queue is empty', () => {
  it('it has made a model or a few parts of one at each step, and none twice', () => {
    expect(steps.length).toBeGreaterThan(100);
    // But for the maps of the caves, which come from the simulation.
    expect(steps.filter((n) => n === 0).length).toBe(CAVE_IDS.length);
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

  it('nor anything that belongs to a cave, or a pack that was lost there', () => {
    const sim = newGame({ seed: 1, peaceful: true });
    const material = new MeshBasicMaterial();
    const [caverns, fittings, structures] = [new CavernsView(material), new FittingsView(material), new StructuresView(material)];
    for (const id of CAVE_IDS) {
      const { x, y } = getArea(id).spawn;
      Object.assign(sim.state.player, { area: id, x, y });
      sim.state.packs = [{ id: 1, area: id, x, y, pack: [], weapon: null, quick: null }];
      expect(making(() => {
        caverns.update(sim);
        fittings.update(sim);
        structures.update(sim, { ...VIEW, x, z: y }, 0);
      }), id).toBe(0);
      expect(fittings.shown, id).toBeGreaterThan(3);
      expect(structures.remains.modelOf(1), id).not.toBeNull();
    }
    expect(caverns.group.children.length).toBeGreaterThan(0);
    // The last room again, as it is once the root is dead, whichever of the rooms was shown before.
    Object.assign(sim.state.player, { area: 'choir', ...getArea('choir').spawn });
    const { lamps, relays } = getArea('choir').cave!;
    const glowing = () => fittings.group.children.map((o) => (o as Mesh).geometry).filter((g) => g === lampGeometry('rootLight')).length;
    const all = lamps.filter((l) => l.kind === 'rootLight').length;
    caverns.update(sim);
    fittings.update(sim);
    expect(glowing()).toBe(all);
    const alive = caverns.group.children.length;
    sim.state.finale.end = { choice: 'silence', at: 'back', told: 1, tick: 0, by: { nth: 1, name: '' } };
    expect(making(() => {
      caverns.update(sim);
      fittings.update(sim);
    })).toBe(0);
    // Its knots and what hangs on its walls shine no more, and those of the other rooms do: as many as still give light.
    expect(relays.length).toBe(4);
    expect(glowing()).toBe(caveLamps(sim).filter((l) => l.kind === 'rootLight').length);
    expect(glowing()).toBeLessThan(all);
    expect(caverns.group.children.length).toBe(alive + 1);
  });

  it('nor what stays behind when something is felled, opened or broken, on any map', () => {
    for (const map of [area, ...CAVE_IDS.map(getArea)]) {
      const sim = newGame({ seed: 1, peaceful: true });
      const { x, y } = map.spawn;
      Object.assign(sim.state.player, { area: map.id, x, y });
      const props = new PropsView(new MeshBasicMaterial());
      const all = (what: string) => expect(making(() => props.refill(sim, map, map.w / 2, map.h / 2, map.w)), `${map.id}, ${what}`).toBe(0);
      all('standing');
      sim.state.nodes[map.id] = Object.fromEntries(map.nodes.map((n) => [n.tile, { back: 1e9 }]));
      all('gone');
    }
  });

  it('nor what is held, thrown, dropped or left on the ground', () => {
    for (const item of ITEM_IDS) expect(making(() => [toolGeometry(item), dropGeometry(item)]), item).toBe(0);
    expect(making(() => [tinGeometry(), ...(['print', 'flag', 'lid'] as const).map(traceGeometry)])).toBe(0);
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

  it('nor a piece of a ruin, in any way that it can have gone, or what lies in one', () => {
    const sim = bare(newGame({ seed: 1, peaceful: true, area: 'test' }));
    const view = new StructuresView(new MeshBasicMaterial());
    for (const kind of STRUCTURE_IDS) for (let way = 0; way < WAYS; way++) for (const box of kind === 'storage' ? [[], [{ item: 'wood' as const, n: 1 }]] : [undefined]) {
      sim.state.structures.length = 0;
      sim.base.refresh();
      standAt(sim, X - 5, Y + 0.5);
      Object.assign(raise(sim, kind, X, Y), { id: 900 + way, ruin: 1, hp: STRUCTURES[kind].hp * 0.4, ...(box && { box }) });
      expect(making(() => view.update(sim, VIEW, 0)), `${kind}, ${way}, ${box?.length}`).toBe(0);
    }
    sim.state.structures.length = 0;
    const places = [[X - 3, Y], [X + 3, Y]] as const;
    sim.state.fallen = places.map(([x, y], i) => ({
      nth: i + 1, name: 'Ada', area: sim.area.id, x, y, bags: [], journal: { area: sim.area.id, x: x + 1, y: y + 2 }, left: i ? 'ruin' : 'grave', home: { area: sim.area.id, x: X, y: Y, r: 6 },
    })) as never;
    expect(making(() => view.update(sim, VIEW, 0))).toBe(0);
    expect(view.remains.journalOf(1)).not.toBeNull();
    expect(view.remains.parts(sim, () => true).length).toBeGreaterThan(6);
  });
});
