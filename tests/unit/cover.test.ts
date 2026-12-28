import { MeshBasicMaterial, type BufferGeometry } from 'three';
import { expect, it, vi } from 'vitest';
import { NODES, type NodeKind } from '../../src/data/nodes.ts';
import { STRUCTURE_IDS } from '../../src/data/structures.ts';
import { coveredFromCamera, outlineOf } from '../../src/render/cover.ts';
import { propGeometry, VARIANTS } from '../../src/render/models/props.ts';
import { structureGeometry } from '../../src/render/models/structures.ts';
import { PropsView } from '../../src/render/props.ts';
import { StructuresView } from '../../src/render/structures.ts';
import { newGame } from '../../src/sim/newGame.ts';
import { bare, FIELD, raise, standAt } from '../helpers/build.ts';

const { x, y } = FIELD;
const VIEW = { x, y: 0, z: y, yaw: 0, halfW: 12, halfH: 6, leanX: 0, leanZ: 0 };

it('has the outline of every model ready within a few seconds, so that the first Kept behind a tree does not hold up the game', () => {
  const props = new PropsView(new MeshBasicMaterial());
  const structures = new StructuresView(new MeshBasicMaterial());
  const sim = newGame({ seed: 1, peaceful: true });
  for (let frame = 0; frame < 120; frame++) {
    props.animate(1 / 60, () => {});
    structures.update(sim, VIEW, 0);
  }
  /** Whether it would still have to look at the model. */
  const late = (g: BufferGeometry, square: boolean) => {
    const read = vi.spyOn(g, 'getAttribute');
    outlineOf(g, square);
    return read.mock.calls.length > 0;
  };
  const plants = (Object.keys(NODES) as NodeKind[]).flatMap((kind) => Array.from({ length: VARIANTS }, (_, v) => propGeometry(kind, v)));
  expect(plants.filter((g) => late(g, false))).toEqual([]);
  expect(STRUCTURE_IDS.filter((kind) => late(structureGeometry({ kind, stage: 3, damage: 0, open: false }), true))).toEqual([]);
});

it('takes what is built for blocks that are turned with their piece, and never for something in its own way', () => {
  const sim = bare(newGame({ seed: 1, peaceful: true }));
  standAt(sim, x - 5, y + 0.5);
  for (const rot of [0, 1, 2, 3] as const) {
    sim.state.structures.length = 0;
    sim.base.refresh();
    const s = raise(sim, 'gate', x, y, rot);
    const view = new StructuresView(new MeshBasicMaterial());
    view.update(sim, VIEW, 0);
    // The gate stands 3 m up, so that anyone behind it is covered right down to the ground, and the camera looks from the south.
    const covered = (px: number, py: number) => coveredFromCamera(sim.area, [...view.tall(px, py, 14)].map((t) => ({ ...t, h: t.h * 3 })), px, py, sim.area.height[y * sim.area.w + x]! / 2, 0);
    // It is 1 m wide but only 0.4 m deep, which is less than a body.
    for (const px of [x + 0.5, x + 0.75]) expect(covered(px, y - 0.6), `turned ${rot} times, at ${px}`).toBe(rot % 2 === 0);
    expect(covered(x + 0.5, y + 1.5), 'in front of it').toBe(false);
    expect([...view.tall(x + 0.5, y + 0.5, 14)]).toEqual([]);
    expect(sim.state.structures).toEqual([s]);
  }
});
