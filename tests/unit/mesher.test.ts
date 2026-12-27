import { BufferGeometry, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import type { NodeKind } from '../../src/data/nodes.ts';
import { ELEVATION } from '../../src/render/direction.ts';
import { propGeometry, SHADOWLESS, VARIANTS } from '../../src/render/models/props.ts';
import { emptyMesh, meshShadow, meshVox, rangesOf, toLinear, Vox, type MeshData } from '../../src/render/voxel.ts';
import { hash2 } from '../../src/sim/world/noise.ts';

const RED = 0xcc2222;
const BLUE = 0x2222cc;
const unit = { size: 1, origin: [0, 0, 0] as [number, number, number] };
const mesh = (v: Vox, upright = false) => meshVox(emptyMesh(), v, { ...unit, upright });

const corner = (m: MeshData, i: number) => new Vector3(m.pos[i * 3]!, m.pos[i * 3 + 1]!, m.pos[i * 3 + 2]!);
function triangles(m: MeshData, idx: number[]) {
  return Array.from({ length: idx.length / 3 }, (_, t) => {
    const [a, b, c] = [0, 1, 2].map((k) => corner(m, idx[t * 3 + k]!)) as [Vector3, Vector3, Vector3];
    const cross = b.clone().sub(a).cross(c.clone().sub(a));
    const n = idx[t * 3]! * 3;
    return { area: cross.length() / 2, facing: cross.normalize(), normal: new Vector3(m.nor[n]!, m.nor[n + 1]!, m.nor[n + 2]!) };
  });
}
const area = (m: MeshData, idx = m.idx) => triangles(m, idx).reduce((a, t) => a + t.area, 0);

/** A ragged lump, to stand in for any model. */
function lump(seed: number): Vox {
  const v = new Vox(6, 7, 5);
  for (let z = 0; z < 5; z++) for (let y = 0; y < 7; y++) for (let x = 0; x < 6; x++) if (hash2(x + z * 7, y, seed) < 0.55) v.set(x, y, z, hash2(x, y + z, seed) < 0.5 ? RED : BLUE);
  return v;
}

/** Counted the slow way. */
function exposed(v: Vox): number {
  let n = 0;
  for (let z = 0; z < v.d; z++) {
    for (let y = 0; y < v.h; y++) {
      for (let x = 0; x < v.w; x++) {
        if (v.get(x, y, z) < 0) continue;
        for (const [a, b, c] of [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]] as const) if (v.get(x + a, y + b, z + c) < 0) n++;
      }
    }
  }
  return n;
}

describe('faces', () => {
  it('draws a solid box as six rectangles, whatever its size', () => {
    for (const [w, h, d] of [[1, 1, 1], [4, 3, 5]] as const) {
      const m = mesh(new Vox(w, h, d).box(0, 0, 0, w, h, d, RED));
      expect(m.idx.length / 3).toBe(12);
      expect(area(m)).toBe(2 * (w * h + h * d + w * d));
    }
  });

  it('covers every exposed face exactly once and nothing else', () => {
    for (let seed = 1; seed < 6; seed++) expect(area(mesh(lump(seed)))).toBe(exposed(lump(seed)));
  });

  it('does not merge different colours', () => {
    const m = mesh(new Vox(4, 1, 1).box(0, 0, 0, 2, 1, 1, RED).box(2, 0, 0, 2, 1, 1, BLUE));
    // Two ends, and four long sides cut in two.
    expect(m.idx.length / 3).toBe((2 + 4 * 2) * 2);
  });

  it('winds every triangle to face outward', () => {
    for (let seed = 1; seed < 6; seed++) {
      const m = meshShadow(mesh(lump(seed), true), lump(seed), unit);
      for (const idx of [m.idx, m.unseen, m.shadow]) {
        expect(idx.length).toBeGreaterThan(0);
        for (const t of triangles(m, idx)) expect(t.facing.dot(t.normal)).toBeCloseTo(1);
      }
    }
  });
});

describe('ambient occlusion', () => {
  /** Brightness of the vertex at a point on faces with a given direction. */
  const light = (m: MeshData, at: [number, number, number], normal: [number, number, number]) => {
    const full = toLinear(RED)[0];
    for (let i = 0; i < m.pos.length / 3; i++) {
      if (corner(m, i).distanceTo(new Vector3(...at)) < 1e-6 && normal.every((n, k) => n === m.nor[i * 3 + k])) return m.col[i * 3]! / full;
    }
    throw new Error('no such vertex');
  };

  it('darkens where a wall meets the floor, more in a corner, and nowhere else', () => {
    const v = new Vox(4, 2, 4).box(0, 0, 0, 4, 1, 4, RED).box(0, 1, 0, 1, 1, 4, RED).box(0, 1, 0, 4, 1, 1, RED);
    const m = mesh(v);
    const up: [number, number, number] = [0, 1, 0];
    const open = light(m, [4, 1, 4], up);
    const edge = light(m, [1, 1, 4], up);
    const inner = light(m, [1, 1, 1], up);
    expect(open).toBeCloseTo(1);
    expect(edge).toBeLessThan(0.9);
    expect(inner).toBeLessThan(edge);
    expect(light(m, [4, 2, 0], up)).toBeCloseTo(1);
  });

  it('never stretches a gradient over several voxels', () => {
    const m = mesh(new Vox(6, 2, 6).box(0, 0, 0, 6, 1, 6, RED).box(0, 1, 0, 1, 1, 6, RED).box(0, 1, 0, 6, 1, 1, RED));
    let shaded = 0;
    for (let q = 0; q < m.pos.length / 3; q += 4) {
      const p = [0, 1, 2, 3].map((k) => ({ at: corner(m, q + k), c: m.col[(q + k) * 3]! }));
      for (const [a, b] of [[0, 1], [1, 2], [2, 3], [3, 0]] as const) {
        if (Math.abs(p[a]!.c - p[b]!.c) < 1e-6) continue;
        shaded++;
        expect(p[a]!.at.distanceTo(p[b]!.at)).toBeCloseTo(1);
      }
    }
    expect(shaded).toBeGreaterThan(0);
  });
});

/** First distance along a ray to the triangles in part of an index. */
function hit(g: BufferGeometry, range: [number, number], from: Vector3, dir: Vector3): number {
  const pos = g.getAttribute('position').array;
  const idx = g.index!.array;
  let best = Infinity;
  for (let i = range[0]; i < range[0] + range[1]; i += 3) {
    const [a, b, c] = [idx[i]! * 3, idx[i + 1]! * 3, idx[i + 2]! * 3];
    const e1 = [pos[b]! - pos[a]!, pos[b + 1]! - pos[a + 1]!, pos[b + 2]! - pos[a + 2]!] as const;
    const e2 = [pos[c]! - pos[a]!, pos[c + 1]! - pos[a + 1]!, pos[c + 2]! - pos[a + 2]!] as const;
    const px = dir.y * e2[2] - dir.z * e2[1];
    const py = dir.z * e2[0] - dir.x * e2[2];
    const pz = dir.x * e2[1] - dir.y * e2[0];
    const det = e1[0] * px + e1[1] * py + e1[2] * pz;
    if (det < 1e-9) continue;
    const tx = from.x - pos[a]!;
    const ty = from.y - pos[a + 1]!;
    const tz = from.z - pos[a + 2]!;
    const u = (tx * px + ty * py + tz * pz) / det;
    if (u < 0 || u > 1) continue;
    const qx = ty * e1[2] - tz * e1[1];
    const qy = tz * e1[0] - tx * e1[2];
    const qz = tx * e1[1] - ty * e1[0];
    const v = (dir.x * qx + dir.y * qy + dir.z * qz) / det;
    if (v < 0 || u + v > 1) continue;
    best = Math.min(best, (e2[0] * qx + e2[1] * qy + e2[2] * qz) / det);
  }
  return best;
}

describe('models', () => {
  const kinds: NodeKind[] = ['pine', 'birch', 'paleTree', 'deadTree', 'driftwood', 'boulder', 'stones', 'bush', 'fern', 'reeds', 'herb', 'crate'];

  it('leaves out only what the camera can never see', () => {
    let rays = 0;
    let wrong = 0;
    for (const kind of kinds) {
      const g = propGeometry(kind, 0);
      const { main, whole } = rangesOf(g);
      const { center, radius } = g.boundingSphere!;
      for (let turn = 0; turn < 12; turn++) {
        const yaw = Math.PI / 4 + (turn * Math.PI) / 6;
        const back = new Vector3(Math.sin(yaw) * Math.cos(ELEVATION), Math.sin(ELEVATION), Math.cos(yaw) * Math.cos(ELEVATION));
        const right = new Vector3(Math.cos(yaw), 0, -Math.sin(yaw));
        const up = back.clone().cross(right);
        for (let i = 0; i < 40; i++) {
          const from = center.clone().addScaledVector(back, radius * 2);
          from.addScaledVector(right, (hash2(i, turn, 1) - 0.5) * 2 * radius).addScaledVector(up, (hash2(i, turn, 2) - 0.5) * 2 * radius);
          const dir = back.clone().negate();
          const all = hit(g, whole, from, dir);
          if (all === Infinity) continue;
          rays++;
          if (Math.abs(hit(g, main, from, dir) - all) > 1e-4) wrong++;
        }
      }
    }
    expect(rays).toBeGreaterThan(1500);
    // Slivers between two of the directions tested by the mesher may be missed, but no more than that.
    expect(wrong / rays).toBeLessThan(0.002);
  });

  it('keeps props cheap enough for a dense forest', () => {
    const limit: Partial<Record<NodeKind, number>> = { pine: 1200, birch: 900, paleTree: 900, boulder: 450, bush: 450 };
    for (const kind of kinds) {
      for (let v = 0; v < VARIANTS; v++) {
        const { main, shadow } = rangesOf(propGeometry(kind, v));
        expect(main[1] / 3, kind).toBeLessThan(limit[kind] ?? 260);
        if (!SHADOWLESS.has(kind)) expect(shadow[1] / 3, `${kind} shadow`).toBeLessThan(260);
      }
    }
  });

  it('gives pines a tip, not a post', () => {
    for (let v = 0; v < VARIANTS; v++) {
      const g = propGeometry('pine', v);
      const p = g.getAttribute('position');
      const { whole } = rangesOf(g);
      const layers = new Map<number, number>();
      for (let i = whole[0]; i < whole[1]; i++) {
        const k = g.index!.getX(i);
        const y = Math.round(p.getY(k) / 0.2);
        layers.set(y, Math.max(layers.get(y) ?? 0, Math.abs(p.getX(k)) * 2));
      }
      const top = Math.max(...layers.keys());
      expect(layers.get(top)).toBeLessThan(0.21);
      // One block up from the last branches; the old model had a four-block pole here.
      expect(layers.get(top - 2)).toBeGreaterThan(0.5);
    }
  });
});
