import { InstancedMesh, Matrix4, MeshBasicMaterial, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { DECOR } from '../../src/data/caves.ts';
import { CavernsView } from '../../src/render/caverns.ts';
import { safeGeometry } from '../../src/render/models/puzzles.ts';
import { G } from '../../src/sim/world/area.ts';
import { getArea } from '../../src/sim/world/world.ts';
import { goThrough } from '../../src/sim/systems/ways.ts';
import { standAt } from '../helpers/build.ts';
import { atMouth } from '../helpers/puzzler.ts';

/** How the store of the expedition and its safe are put together. What they look like is for the eyes. */

describe('the store', () => {
  it('has its furniture with the back to the rock and the face to the room', () => {
    const sim = atMouth();
    goThrough(sim, 'tidewell');
    const a = getArea('tidewell');
    const pieces = a.cave!.decor.filter((d) => DECOR[d.kind].wall);
    expect(pieces.length).toBeGreaterThanOrEqual(5);
    const view = new CavernsView(new MeshBasicMaterial());
    const [m, at, back] = [new Matrix4(), new Vector3(), new Vector3()];
    for (const d of pieces) {
      standAt(sim, d.x, d.y + 1);
      view.update(sim);
      let found = 0;
      for (const o of view.group.children) {
        if (!(o instanceof InstancedMesh)) continue;
        for (let i = 0; i < o.count; i++) {
          o.getMatrixAt(i, m);
          if (Math.hypot(at.setFromMatrixPosition(m).x - d.x, at.z - d.y) > 0.01) continue;
          found++;
          // The back of such a model is at -z, where it goes as far as the rock.
          const box = (o.geometry.computeBoundingBox(), o.geometry.boundingBox!);
          expect(-box.min.z, `the back of the ${d.kind}`).toBeGreaterThan(box.max.z);
          back.set(0, 0, -1).transformDirection(m);
          expect(a.ground[Math.floor(d.y + back.z) * a.w + Math.floor(d.x + back.x)], `behind the ${d.kind} at ${d.x},${d.y}`).toBe(G.wall);
        }
      }
      expect(found, d.kind).toBe(1);
    }
  });
});

describe('the safe', () => {
  /** Corners of the model that are well inside of its body. A block has none. */
  const inside = (open: boolean, lit: boolean) => {
    const g = safeGeometry(open, lit);
    g.computeBoundingBox();
    const { min, max } = g.boundingBox!;
    const at = g.getAttribute('position');
    const [v, size] = [new Vector3(), new Vector3().subVectors(max, min)];
    return Array.from({ length: at.count }, (_, i) => v.fromBufferAttribute(at, i).sub(min).divide(size).toArray()).filter((p) => p.every((k) => k > 0.2 && k < 0.8)).length;
  };
  it('is a block for as long as it is shut, so that no picture that is cut open shows a room in it', () => {
    expect([inside(false, false), inside(false, true)]).toEqual([0, 0]);
    expect(inside(true, true)).toBeGreaterThan(0);
  });
});
