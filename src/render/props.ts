import { Group, InstancedMesh, Matrix4, Mesh, Quaternion, Vector3, type BufferGeometry, type Material } from 'three';
import { NODES } from '../data/nodes.ts';
import type { Sim } from '../sim/sim.ts';
import { G, heightAt, type Area, type MapNode } from '../sim/world/area.ts';
import { hash2 } from '../sim/world/noise.ts';
import { propGeometry, stumpGeometry, tuftGeometry, VARIANTS } from './models/props.ts';
import { CHUNK } from './terrain.ts';

const UP = new Vector3(0, 1, 0);
const m4 = new Matrix4();
const q = new Quaternion();
const q2 = new Quaternion();
const pos = new Vector3();
const scl = new Vector3();
const axis = new Vector3();

/** One instanced mesh that grows when it runs out of room. */
class Batch {
  mesh: InstancedMesh;
  n = 0;
  constructor(private group: Group, private geometry: BufferGeometry, private material: Material, private shadows: boolean, capacity = 64) {
    this.mesh = this.create(capacity);
  }
  private create(capacity: number): InstancedMesh {
    const mesh = new InstancedMesh(this.geometry, this.material, capacity);
    mesh.count = 0;
    mesh.frustumCulled = false;
    mesh.castShadow = this.shadows;
    mesh.receiveShadow = true;
    this.group.add(mesh);
    return mesh;
  }
  add(m: Matrix4): number {
    if (this.n >= this.mesh.instanceMatrix.count) {
      const old = this.mesh;
      this.mesh = this.create(old.instanceMatrix.count * 2);
      (this.mesh.instanceMatrix.array as Float32Array).set(old.instanceMatrix.array as Float32Array);
      this.group.remove(old);
      old.dispose();
    }
    this.mesh.setMatrixAt(this.n, m);
    return this.n++;
  }
  flush(): void {
    this.mesh.count = this.n;
    this.mesh.visible = this.n > 0;
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}

interface Placed {
  batch: Batch;
  i: number;
  node: MapNode;
  y: number;
}

interface Falling {
  mesh: Mesh;
  t: number;
  dx: number;
  dy: number;
  spin: number;
  size: number;
}

/** Everything that stands on the map: trees, rocks, plants, and small grass for looks. */
export class PropsView {
  readonly group = new Group();
  /** Tufts per tile, 0 to 1. Set by quality. */
  density = 1;
  private batches = new Map<string, Batch>();
  private placed = new Map<number, Placed>();
  private shakes = new Map<number, { t: number; dx: number; dy: number }>();
  private falling: Falling[] = [];
  private byChunk = new Map<number, MapNode[]>();
  private area: Area | null = null;

  constructor(private material: Material) {}

  private batch(key: string, make: () => BufferGeometry, shadows: boolean): Batch {
    let b = this.batches.get(key);
    if (!b) this.batches.set(key, (b = new Batch(this.group, make(), this.material, shadows)));
    return b;
  }

  /** Rebuilds the visible set. Called when chunks come and go, or when something is felled or grows back. */
  refill(sim: Sim, area: Area, x: number, y: number, radius: number): void {
    if (area !== this.area) {
      this.area = area;
      this.byChunk.clear();
      for (const n of area.nodes) {
        const key = Math.floor(n.y / CHUNK) * 1000 + Math.floor(n.x / CHUNK);
        const list = this.byChunk.get(key);
        if (list) list.push(n);
        else this.byChunk.set(key, [n]);
      }
    }
    for (const b of this.batches.values()) b.n = 0;
    this.placed.clear();
    const x0 = Math.floor((x - radius) / CHUNK);
    const x1 = Math.floor((x + radius) / CHUNK);
    const y0 = Math.floor((y - radius) / CHUNK);
    const y1 = Math.floor((y + radius) / CHUNK);
    for (let cy = y0; cy <= y1; cy++) {
      for (let cx = x0; cx <= x1; cx++) {
        for (const n of this.byChunk.get(cy * 1000 + cx) ?? []) this.place(sim, area, n);
        if (cx >= 0 && cy >= 0 && this.density > 0) this.tufts(area, cx, cy);
      }
    }
    for (const b of this.batches.values()) b.flush();
  }

  private place(sim: Sim, area: Area, n: MapNode): void {
    const y = heightAt(area, Math.floor(n.x), Math.floor(n.y)) / 2;
    if (!sim.nodeOn(area, n.tile)) {
      if (NODES[n.kind].harvest === 'chop') {
        const b = this.batch('stump', stumpGeometry, true);
        b.add(m4.compose(pos.set(n.x, y, n.y), q.setFromAxisAngle(UP, n.vary * 6.28), scl.setScalar(1)));
      }
      return;
    }
    const variant = Math.floor(n.vary * 997) % VARIANTS;
    const b = this.batch(`${n.kind}${variant}`, () => propGeometry(n.kind, variant), true);
    this.matrix(n, y, 0, 0, 0);
    this.placed.set(n.tile, { batch: b, i: b.add(m4), node: n, y });
  }

  private matrix(n: MapNode, y: number, lean: number, dx: number, dy: number): Matrix4 {
    // Quarter turns keep the blocks lined up with the ground.
    q.setFromAxisAngle(UP, (Math.floor(n.vary * 4) * Math.PI) / 2);
    if (lean) q.premultiply(q2.setFromAxisAngle(axis.set(dy, 0, -dx), lean));
    const s = 0.88 + ((n.vary * 37) % 1) * 0.28;
    return m4.compose(pos.set(n.x, y, n.y), q, scl.setScalar(s));
  }

  private tufts(area: Area, cx: number, cy: number): void {
    for (let ty = cy * CHUNK; ty < Math.min(area.h, (cy + 1) * CHUNK); ty++) {
      for (let tx = cx * CHUNK; tx < Math.min(area.w, (cx + 1) * CHUNK); tx++) {
        const i = ty * area.w + tx;
        const g = area.ground[i]!;
        const kind = g === G.grass ? 0 : g === G.forest ? 1 : g === G.pale ? 2 : g === G.mud ? 3 : -1;
        if (kind < 0) continue;
        const r = hash2(tx, ty, 201);
        if (r > 0.42 * this.density) continue;
        const color = [0x7f9f52, 0x55773f, 0xc4c3a0, 0x7a7a48][kind]!;
        const b = this.batch(`tuft${kind}`, () => tuftGeometry(color), false);
        const h = area.height[i]! / 2;
        b.add(m4.compose(pos.set(tx + hash2(tx, ty, 202), h, ty + hash2(tx, ty, 203)), q.setFromAxisAngle(UP, Math.floor(r * 40) * 1.57), scl.setScalar(0.8 + hash2(tx, ty, 204) * 0.5)));
      }
    }
  }

  shake(tile: number, dx: number, dy: number): void {
    this.shakes.set(tile, { t: 0, dx, dy });
  }

  fell(tile: number, dx: number, dy: number): void {
    const p = this.placed.get(tile);
    if (!p) return;
    const variant = Math.floor(p.node.vary * 997) % VARIANTS;
    const mesh = new Mesh(propGeometry(p.node.kind, variant), this.material);
    this.matrix(p.node, p.y, 0, 0, 0).decompose(mesh.position, mesh.quaternion, mesh.scale);
    mesh.castShadow = true;
    this.group.add(mesh);
    this.falling.push({ mesh, t: 0, dx, dy, spin: Math.floor(p.node.vary * 4) * (Math.PI / 2), size: mesh.scale.x });
  }

  /** Returns points where a falling tree just hit the ground, for dust and sound. */
  animate(dt: number): { x: number; y: number; z: number }[] {
    const landed: { x: number; y: number; z: number }[] = [];
    for (const [tile, s] of this.shakes) {
      s.t += dt;
      const p = this.placed.get(tile);
      const done = s.t > 0.35;
      if (p) {
        const lean = done ? 0 : Math.sin(s.t * 38) * 0.09 * (1 - s.t / 0.35);
        p.batch.mesh.setMatrixAt(p.i, this.matrix(p.node, p.y, lean, s.dx, s.dy));
        p.batch.mesh.instanceMatrix.needsUpdate = true;
      }
      if (done || !p) this.shakes.delete(tile);
    }
    this.falling = this.falling.filter((f) => {
      const before = f.t;
      f.t += dt;
      // Slow at first, then all at once, like a real trunk.
      const k = Math.min(1, (f.t / 0.75) ** 2.6);
      f.mesh.quaternion.setFromAxisAngle(UP, f.spin).premultiply(q2.setFromAxisAngle(axis.set(f.dy, 0, -f.dx), k * 1.45));
      if (before < 0.75 && f.t >= 0.75) for (let i = 1; i < 4; i++) landed.push({ x: f.mesh.position.x + f.dx * i, y: f.mesh.position.y + 0.2, z: f.mesh.position.z + f.dy * i });
      if (f.t > 0.95) f.mesh.scale.setScalar(Math.max(0.01, f.size * (1 - (f.t - 0.95) / 0.3)));
      if (f.t < 1.25) return true;
      this.group.remove(f.mesh);
      return false;
    });
    return landed;
  }
}
