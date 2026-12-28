import { InstancedMesh, Matrix4, Mesh, MeshBasicMaterial, Quaternion, Vector3, type BufferGeometry } from 'three';
import { describe, expect, it } from 'vitest';
import { STRUCTURE_IDS, STRUCTURES, type StructureKind } from '../../src/data/structures.ts';
import type { View } from '../../src/render/props.ts';
import { StructuresView } from '../../src/render/structures.ts';
import { rangesOf } from '../../src/render/voxel.ts';
import { newGame } from '../../src/sim/newGame.ts';
import type { Sim } from '../../src/sim/sim.ts';
import type { Structure, Turn } from '../../src/sim/types.ts';
import { bare, FIELD, mark, raise, standAt } from '../helpers/build.ts';

const { x: X, y: Y } = FIELD;
const VIEW: View = { x: X, y: 0, z: Y, yaw: 0, halfW: 12, halfH: 6, leanX: 0, leanZ: 0 };

/** Level ground, with the player too far away to open a gate. */
function field(): { sim: Sim; view: StructuresView } {
  const sim = bare(newGame({ seed: 1, peaceful: true }));
  standAt(sim, X - 3, Y + 0.5);
  return { sim, view: new StructuresView(new MeshBasicMaterial()) };
}

/** Meshes that are in the picture. */
const drawn = (view: StructuresView) => view.group.children.filter((o): o is Mesh => o instanceof Mesh && o.visible && !(o instanceof InstancedMesh && !o.count));

/** Every corner in the picture with the way that its face looks, `at` seen from a place on the ground. */
function corners(geometry: BufferGeometry, matrix: Matrix4, at = { x: 0, y: 0, z: 0 }): string[] {
  const p = geometry.getAttribute('position');
  const n = geometry.getAttribute('normal');
  const turn = new Quaternion().setFromRotationMatrix(matrix);
  const seen = new Set(geometry.index!.array.slice(0, rangesOf(geometry).main[1]));
  return [...seen].map((i) => {
    const a = new Vector3().fromBufferAttribute(p, i).applyMatrix4(matrix).sub(at);
    const b = new Vector3().fromBufferAttribute(n, i).applyQuaternion(turn);
    return [...a.toArray().map((v) => Math.round(v * 100)), ...b.toArray().map(Math.round)].map((v) => v + 0).join();
  }).sort();
}

/** What is really drawn when only this piece is there, seen from the middle of its foot. */
function picture(kind: StructureKind, rot: Turn, change: (s: Structure) => void, begun = true): string[] {
  const { sim, view } = field();
  const s = begun ? raise(sim, kind, X, Y, rot) : mark(sim, kind, X, Y, rot);
  delete s.burns;
  change(s);
  view.update(sim, VIEW, 0);
  const [mesh, ...others] = drawn(view);
  expect(others).toEqual([]);
  const matrix = new Matrix4();
  if (mesh instanceof InstancedMesh) mesh.getMatrixAt(0, matrix);
  const middle = X + STRUCTURES[kind].size[0] / 2;
  const height = sim.area.height[Y * sim.area.w + X]! / 2;
  const out = corners(mesh!.geometry, matrix, { x: middle, y: height, z: middle - X + Y });
  // The ring around the target follows this one.
  const known = view.modelOf(s.id)!;
  expect(corners(known.geometry, known.matrix, { x: middle, y: height, z: middle - X + Y })).toEqual(out);
  return out;
}

/** A quarter turn clockwise on the map: what looked south looks west. */
const quarter = (of: string[]): string[] => of.map((c) => {
  const [x, y, z, nx, ny, nz] = c.split(',').map(Number) as [number, number, number, number, number, number];
  return [-z, y, x, -nz, ny, nx].map((v) => v + 0).join();
}).sort();

describe('pieces in the picture', () => {
  it.each(STRUCTURE_IDS)('%s is drawn turned, whole, damaged and only marked out alike', (kind) => {
    const states: [string, (s: Structure) => void, boolean][] = [
      ['whole', () => {}, true],
      ['damaged', (s) => (s.hp = STRUCTURES[kind].hp / 2), true],
      ['half built', (s) => Object.assign(s, { done: false, solid: false, put: { wood: 1 } }), true],
      ['marked out', () => {}, false],
    ];
    for (const [name, change, begun] of states) {
      const turns = ([0, 1, 2, 3] as const).map((rot) => picture(kind, rot, change, begun));
      let want = turns[0]!;
      for (const rot of [1, 2, 3]) {
        want = quarter(want);
        expect(turns[rot]!.join(' ') === want.join(' '), `${name}, turned ${rot} times`).toBe(true);
      }
      // A pole looks the same from everywhere, and a rack from behind. Everything else shows which way it was turned.
      if (name === 'whole') expect(new Set(turns.map((t) => t.join(' '))).size).toBe({ standingTorch: 1, dryingRack: 2 }[kind as string] ?? 4);
    }
  });

  it('a flame stands on whatever burns, and goes when it is out', () => {
    for (const kind of ['campfire', 'standingTorch'] as const) {
      const { sim, view } = field();
      const s = raise(sim, kind, X, Y);
      view.update(sim, VIEW, 0);
      const flames = drawn(view).filter((m) => m.geometry !== view.modelOf(s.id)!.geometry) as InstancedMesh[];
      expect(flames.map((f) => f.count), kind).toEqual([1]);
      const matrix = new Matrix4();
      flames[0]!.getMatrixAt(0, matrix);
      const at = new Vector3().setFromMatrixPosition(matrix);
      expect([at.x, at.z]).toEqual([X + 0.5, Y + 0.5]);
      s.burns = sim.state.tick;
      view.update(sim, VIEW, 0);
      expect(drawn(view).map((m) => m.geometry)).toEqual([view.modelOf(s.id)!.geometry]);
    }
  });
});
