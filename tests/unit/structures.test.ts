import { InstancedMesh, Matrix4, Mesh, MeshBasicMaterial, Quaternion, Vector3, type BufferGeometry } from 'three';
import { describe, expect, it } from 'vitest';
import { STRUCTURE_IDS, STRUCTURES, type StructureKind } from '../../src/data/structures.ts';
import { ELEVATION } from '../../src/render/direction.ts';
import { structureGeometry } from '../../src/render/models/structures.ts';
import type { View } from '../../src/render/props.ts';
import { StructuresView } from '../../src/render/structures.ts';
import { rangesOf } from '../../src/render/voxel.ts';
import { newGame } from '../../src/sim/newGame.ts';
import type { Sim } from '../../src/sim/sim.ts';
import { materials } from '../../src/sim/systems/build.ts';
import { buildStage, damageState } from '../../src/sim/systems/structures.ts';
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

/** How near to the camera the surface is at each point of a picture of the piece, seen as in the game. -10 where it is not. */
function silhouette(g: BufferGeometry, yaw: number): number[] {
  const N = 48;
  const out = new Array<number>(N * N).fill(-10);
  const p = g.getAttribute('position');
  const look = new Matrix4().makeRotationX(ELEVATION).multiply(new Matrix4().makeRotationY(yaw));
  const at = Array.from({ length: p.count }, (_, i) => new Vector3().fromBufferAttribute(p, i).applyMatrix4(look));
  const [from, to] = rangesOf(g).main;
  const to2 = (v: Vector3) => [((v.x + 1.6) / 3.2) * N, ((v.y + 0.9) / 3.2) * N] as const;
  for (let i = from; i < from + to; i += 3) {
    const [a, b, c] = [0, 1, 2].map((k) => at[g.index!.array[i + k]!]!) as [Vector3, Vector3, Vector3];
    const [[ax, ay], [bx, by], [cx, cy]] = [to2(a), to2(b), to2(c)];
    const area = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
    if (area <= 1e-9) continue;
    for (let y = Math.max(0, Math.floor(Math.min(ay, by, cy))); y < Math.min(N, Math.max(ay, by, cy)); y++) {
      for (let x = Math.max(0, Math.floor(Math.min(ax, bx, cx))); x < Math.min(N, Math.max(ax, bx, cx)); x++) {
        const [px, py] = [x + 0.5, y + 0.5];
        const u = ((bx - ax) * (py - ay) - (by - ay) * (px - ax)) / area;
        const v = ((cx - bx) * (py - by) - (cy - by) * (px - bx)) / area;
        const w = 1 - u - v;
        if (u < 0 || v < 0 || w < 0) continue;
        // v belongs to a, w to b and u to c.
        out[y * N + x] = Math.max(out[y * N + x]!, a.z * v + b.z * w + c.z * u);
      }
    }
  }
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

  it.each(STRUCTURE_IDS)('%s looks different in each of its three build stages and three states of damage, from every side', (kind) => {
    const n = materials(kind).length;
    const some = (k: number) => materials(kind).slice(0, k).reduce<Structure['put']>((put, item) => ({ ...put, [item]: (put[item] ?? 0) + 1 }), {});
    const built = (k: number) => (s: Structure) => void Object.assign(s, { done: false, solid: false, put: some(k) });
    const hurt = (left: number) => (s: Structure) => void (s.hp = STRUCTURES[kind].hp * left);
    // Only marked out, begun, nearly there and finished; then lightly, badly and almost broken.
    const states = [built(0), built(1), built(n - 1), () => {}, hurt(0.75), hurt(0.45), hurt(0.1)];
    const { sim } = field();
    const s = raise(sim, kind, X, Y);
    const seen = states.map((change) => {
      Object.assign(s, { done: true, solid: true, hp: STRUCTURES[kind].hp });
      change(s);
      return structureGeometry({ kind, stage: buildStage(s), damage: damageState(s), open: false });
    });
    expect(new Set(seen).size).toBe(7);
    // What of the piece shows against the ground behind it: by how much two states differ in the shape itself, not only in a colour.
    for (const yaw of [0, 1, 2, 3]) {
      const shapes = seen.map((g) => silhouette(g, (yaw * Math.PI) / 2 + Math.PI / 4));
      for (let i = 1; i < shapes.length; i++) {
        for (const j of i < 4 ? Array.from({ length: i }, (_, k) => k) : Array.from({ length: i - 3 }, (_, k) => k + 3)) {
          const [a, b] = [shapes[i]!, shapes[j]!];
          const differ = a.reduce((sum, v, k) => sum + (Math.abs(v - b[k]!) > 0.04 ? 1 : 0), 0);
          const covered = Math.max(a.filter((v) => v > -9).length, b.filter((v) => v > -9).length);
          expect(differ / covered, `${kind}: ${j} and ${i} from side ${yaw}`).toBeGreaterThan(0.06);
        }
      }
    }
  });

  it('a gate is drawn in line with its walls in every state, and turns as soon as walls come or go', () => {
    /** How far what is drawn of the gate reaches along x and along y, above the pegs that mark a piece out. Without the edge of its tile, where the walls begin. */
    const spread = (view: StructuresView): [number, number] => {
      const reach = [Infinity, -Infinity, Infinity, -Infinity] as [number, number, number, number];
      for (const mesh of drawn(view)) {
        const all = mesh instanceof InstancedMesh ? Array.from({ length: mesh.count }, (_, i) => (mesh.getMatrixAt(i, new Matrix4()), new Matrix4().fromArray(mesh.instanceMatrix.array, i * 16))) : [new Matrix4()];
        for (const c of all.flatMap((m) => corners(mesh.geometry, m, { x: X, y: sim.area.height[Y * sim.area.w + X]! / 2, z: Y }))) {
          const [x, y, z] = c.split(',').map(Number) as [number, number, number];
          if (y < 50 || x <= 0 || x >= 100 || z <= 0 || z >= 100) continue;
          [reach[0], reach[1], reach[2], reach[3]] = [Math.min(reach[0], x), Math.max(reach[1], x), Math.min(reach[2], z), Math.max(reach[3], z)];
        }
      }
      return [reach[1] - reach[0], reach[3] - reach[2]];
    };
    const { sim, view } = field();
    const gate = raise(sim, 'gate', X, Y, 0);
    const states: [string, () => void][] = [
      ['closed', () => {}],
      ['open', () => standAt(sim, X + 0.5, Y + 0.5)],
      ['damaged', () => (standAt(sim, X - 3, Y + 0.5), (gate.hp = STRUCTURES.gate.hp / 2))],
      ['half built', () => Object.assign(gate, { done: false, solid: false, put: { wood: 4 } })],
      ['ruined', () => Object.assign(gate, { done: true, ruin: 1 })],
    ];
    for (const [name, change] of states) {
      change();
      for (const axis of [0, 1]) {
        const walls = [-1, 1].map((side) => raise(sim, 'wall', X + (axis ? 0 : side), Y + (axis ? side : 0)));
        view.update(sim, VIEW, 0);
        const [x, y] = spread(view);
        expect(axis ? y - x : x - y, `${name}, walls along ${axis ? 'y' : 'x'}: ${x} by ${y}`).toBeGreaterThan(5);
        expect([...view.tall(X + 0.5, Y - 3, 14)].find((t) => t.x === X + 0.5 && t.z === Y + 0.5)!.rot! % 2, `${name}, what it covers`).toBe(axis);
        sim.state.structures = sim.state.structures.filter((s) => !walls.includes(s));
        sim.base.refresh();
      }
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
