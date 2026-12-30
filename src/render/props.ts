import { Group, InstancedMesh, Matrix4, Mesh, Quaternion, Vector3, type BufferGeometry, type Material } from 'three';
import { NODES, type Harvest, type NodeKind } from '../data/nodes.ts';
import type { Sim } from '../sim/sim.ts';
import { G, heightAt, type Area, type MapNode } from '../sim/world/area.ts';
import { hash2 } from '../sim/world/noise.ts';
import { outlineOf, type Standing } from './cover.ts';
import { ELEVATION } from './direction.ts';
import type { Outlined } from './marker.ts';
import { brokenDoorGeometry } from './models/caves.ts';
import { once } from './models/once.ts';
import { openCrateGeometry, propGeometry, SHADOWLESS, stumpGeometry, tuftGeometry, VARIANTS } from './models/props.ts';
import { BARRIER_REMAINS } from './models/underground.ts';
import { CHUNK } from './terrain.ts';
import { rangesOf, wholeGeometry } from './voxel.ts';

const UP = new Vector3(0, 1, 0);
const m4 = new Matrix4();
const at = new Matrix4();
const q = new Quaternion();
const q2 = new Quaternion();
const pos = new Vector3();
const scl = new Vector3();
const axis = new Vector3();

/** One instanced mesh that grows when it runs out of room. */
export class Batch {
  mesh: InstancedMesh;
  n = 0;
  /** How many of them the camera sees. The rest come after and only cast shadows. */
  seen = 0;
  constructor(private group: Group, private geometry: BufferGeometry, private material: Material, readonly shadows: boolean, capacity = 64) {
    this.mesh = this.create(capacity);
  }
  private create(capacity: number): InstancedMesh {
    const mesh = new InstancedMesh(this.geometry, this.material, capacity);
    mesh.count = 0;
    mesh.frustumCulled = false;
    mesh.castShadow = this.shadows;
    mesh.receiveShadow = true;
    mesh.matrixAutoUpdate = false;
    if (this.shadows) {
      const { main, shadow } = rangesOf(this.geometry);
      mesh.onBeforeShadow = (_r, _o, _c, _s, g) => {
        mesh.count = this.n;
        g.setDrawRange(...shadow);
      };
      mesh.onAfterShadow = (_r, _o, _c, _s, g) => {
        mesh.count = this.seen;
        g.setDrawRange(...main);
      };
    }
    this.group.add(mesh);
    return mesh;
  }
  add(m: ArrayLike<number>): number {
    if (this.n >= this.mesh.instanceMatrix.count) {
      const old = this.mesh;
      this.mesh = this.create(old.instanceMatrix.count * 2);
      this.mesh.instanceMatrix.array.set(old.instanceMatrix.array);
      this.group.remove(old);
      old.dispose();
    }
    this.write(this.n, m);
    return this.n++;
  }
  write(i: number, m: ArrayLike<number>): void {
    const to = this.mesh.instanceMatrix.array;
    for (let k = 0; k < 16; k++) to[i * 16 + k] = m[k]!;
    this.mesh.instanceMatrix.needsUpdate = true;
  }
  flush(): void {
    this.mesh.count = this.seen;
    this.mesh.visible = this.n > 0;
  }
}

/** Ground that grass grows on, and its colour there. */
const TUFTS: Partial<Record<number, number>> = {
  [G.grass]: 0x7f9f52, [G.forest]: 0x55773f, [G.pale]: 0xe0ddc6, [G.mud]: 0x7a7a48, [G.dune]: 0xd6cb84, [G.sedge]: 0x9c9a4e, [G.growth]: 0x9fe6c8,
};

/** Stalks and bare branches hide nobody who stands behind them. */
const BARE: ReadonlySet<NodeKind> = new Set(['deadTree', 'reeds']);

/** What stays on the ground afterwards. Everything else is carried off whole. */
const REMAINS: Partial<Record<Harvest, () => BufferGeometry>> = { chop: stumpGeometry, open: openCrateGeometry, force: brokenDoorGeometry };
const remainsOf = (kind: NodeKind) => BARRIER_REMAINS[kind] ?? REMAINS[NODES[kind].harvest];
/** What is left of a barrier fits its gap. Of the rest, all that are cut or opened the same way leave the same. One that is carried off whole is given a stump, which is never drawn. */
const goneKey = (kind: NodeKind) => `gone ${BARRIER_REMAINS[kind] ? kind : remainsOf(kind) ? NODES[kind].harvest : 'chop'}`;
const remains = (kind: NodeKind) => once(goneKey(kind), remainsOf(kind) ?? stumpGeometry);
const tuftOn = (ground: number) => once(`tuft${ground}`, () => tuftGeometry(TUFTS[ground]!));
/** Makes each model of what is left when something has gone, and of the grass, one at a time. */
export const leftovers: readonly (() => void)[] = [
  ...new Map((Object.keys(NODES) as NodeKind[]).filter(remainsOf).map((kind) => [goneKey(kind), () => void outlineOf(remains(kind))])).values(),
  ...Object.keys(TUFTS).map((ground) => () => void tuftOn(Number(ground))),
];

const variantOf = (n: MapNode) => Math.floor(n.vary * 997) % VARIANTS;
/** The name of the batch that draws a node, or what it left behind. */
const keyOf = (n: MapNode, standing: boolean) => (standing ? `${n.kind}${variantOf(n)}` : goneKey(n.kind));

/** The chunks around a point, from the first to the last in x, and then in y. */
const around = (x: number, y: number, radius: number) =>
  [Math.max(0, Math.floor((x - radius) / CHUNK)), Math.floor((x + radius) / CHUNK), Math.max(0, Math.floor((y - radius) / CHUNK)), Math.floor((y + radius) / CHUNK)] as const;

/** One thing on the map, with everything worked out that does not change from frame to frame. */
interface Item {
  batch: Batch;
  /** Column-major transform. */
  m: Float32Array;
  x: number;
  y: number;
  z: number;
  /** Half its width, and its height, in metres. */
  r: number;
  h: number;
  /** Place in the batch, or -1 when it is not drawn. */
  i: number;
  /** Grass appears when this is below the density setting. */
  rank: number;
  /** null for grass. */
  node: MapNode | null;
  standing: boolean;
}

const isTall = (it: Item) => it.node !== null && it.h > 0.5 && !(it.standing && BARE.has(it.node.kind));
const standingOf = (it: Item): Standing => ({ x: it.x, y: it.y, z: it.z, h: it.h, size: Math.hypot(it.m[0]!, it.m[2]!), model: it.batch.mesh.geometry });

/** What the camera sees, for leaving out what it does not. */
export interface View {
  x: number;
  y: number;
  z: number;
  yaw: number;
  /** Half the size of the view in metres. */
  halfW: number;
  halfH: number;
  /** How far a shadow falls for each metre of height. */
  leanX: number;
  leanZ: number;
}

/** Slack around the view, so that small camera movements need no new culling. */
const MARGIN = 1.1;
const REACH = 0.7;
const SIN = Math.sin(ELEVATION);
const COS = Math.cos(ELEVATION);

/** How a plant moves: how far it leans in radians, for how long, and how often it goes to and fro. Half a beat is one bow. */
export interface Sway {
  lean: number;
  time: number;
  beats: number;
}
/** Under a blow or a hand. */
const JOLT: Sway = { lean: 0.09, time: 0.35, beats: 2.1 };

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
  /** How many were drawn after the last cull, for tests and tuning. */
  readonly drawn = { seen: 0, casting: 0 };
  private batches = new Map<string, Batch>();
  private chunks = new Map<number, Item[]>();
  private items: Item[] = [];
  private byTile = new Map<number, Item>();
  private shakes = new Map<number, { t: number; dx: number; dy: number; how: Sway }>();
  private falling: Falling[] = [];
  private byChunk = new Map<number, MapNode[]>();
  private area: Area | null = null;
  private last: View = { x: 1e9, y: 0, z: 0, yaw: 0, halfW: 0, halfH: 0, leanX: 0, leanZ: 0 };
  private stale = true;

  constructor(private material: Material) {}

  private batch(key: string, make: () => BufferGeometry, shadows: boolean): Batch {
    let b = this.batches.get(key);
    if (!b) this.batches.set(key, (b = new Batch(this.group, make(), this.material, shadows)));
    return b;
  }

  private enter(area: Area): void {
    if (area === this.area) return;
    this.area = area;
    this.byChunk.clear();
    this.chunks.clear();
    for (const n of area.nodes) {
      const key = Math.floor(n.y / CHUNK) * 1000 + Math.floor(n.x / CHUNK);
      const list = this.byChunk.get(key);
      if (list) list.push(n);
      else this.byChunk.set(key, [n]);
    }
  }

  /** Makes each model that `refill` will ask for there, one at a time. */
  models(sim: Sim, area: Area, x: number, y: number, radius: number): (() => void)[] {
    this.enter(area);
    const [x0, x1, y0, y1] = around(x, y, radius);
    const out = new Map<string, () => void>();
    for (let cy = y0; cy <= y1; cy++) {
      for (let cx = x0; cx <= x1; cx++) {
        for (const n of this.byChunk.get(cy * 1000 + cx) ?? []) {
          // It is given its own model first, and what it left behind after that.
          for (const standing of sim.nodeOn(area, n.tile) ? [true] : [true, false]) out.set(keyOf(n, standing), () => this.batchOf(n, standing));
        }
        for (let ty = cy * CHUNK; ty < Math.min(area.h, (cy + 1) * CHUNK); ty++) {
          for (let tx = cx * CHUNK; tx < Math.min(area.w, (cx + 1) * CHUNK); tx++) {
            const g = area.ground[ty * area.w + tx]!;
            if (TUFTS[g] !== undefined) out.set(`tuft${g}`, () => this.tuft(g));
          }
        }
      }
    }
    return [...out.values()];
  }

  /** Updates the set of things near the player. Called when chunks come and go, or when something is felled or grows back. */
  refill(sim: Sim, area: Area, x: number, y: number, radius: number): void {
    this.enter(area);
    const [x0, x1, y0, y1] = around(x, y, radius);
    for (const key of this.chunks.keys()) {
      const cx = key % 1000;
      const cy = Math.floor(key / 1000);
      if (cx < x0 || cx > x1 || cy < y0 || cy > y1) this.chunks.delete(key);
    }
    this.items.length = 0;
    this.byTile.clear();
    for (let cy = y0; cy <= y1; cy++) {
      for (let cx = x0; cx <= x1; cx++) {
        const key = cy * 1000 + cx;
        let list = this.chunks.get(key);
        if (!list) {
          list = (this.byChunk.get(key) ?? []).map((n) => this.item(area, n));
          this.tufts(area, cx, cy, list);
          this.chunks.set(key, list);
        }
        for (const it of list) {
          if (it.node) {
            this.byTile.set(it.node.tile, it);
            const standing = sim.nodeOn(area, it.node.tile) !== null;
            if (standing !== it.standing) this.dress(it, standing);
            if (!standing && (!remainsOf(it.node.kind) || sim.base.at(area, it.node.tile))) continue;
          } else if (it.rank >= this.density || sim.base.at(area, Math.floor(it.z) * area.w + Math.floor(it.x))) continue;
          this.items.push(it);
        }
      }
    }
    this.stale = true;
  }

  /** Works out which things the camera sees and which only throw a shadow into view. Cheap when little has moved. */
  cull(v: View): void {
    const l = this.last;
    if (
      !this.stale && Math.abs(v.x - l.x) + Math.abs(v.z - l.z) + Math.abs(v.y - l.y) < REACH && Math.abs(v.yaw - l.yaw) < 0.015 &&
      v.halfW === l.halfW && v.halfH === l.halfH && Math.abs(v.leanX - l.leanX) + Math.abs(v.leanZ - l.leanZ) < 0.05
    ) return;
    this.stale = false;
    Object.assign(l, v);
    for (const b of this.batches.values()) b.n = 0;
    const s = Math.sin(v.yaw);
    const c = Math.cos(v.yaw);
    const w = v.halfW + MARGIN;
    const h = v.halfH + MARGIN;
    const shiftR = v.leanX * c - v.leanZ * s;
    const shiftU = (-v.leanX * s - v.leanZ * c) * SIN;
    let later = 0;
    for (const it of this.items) {
      it.i = -1;
      const dx = it.x - v.x;
      const dz = it.z - v.z;
      const right = dx * c - dz * s;
      const up = (-dx * s - dz * c) * SIN + (it.y - v.y) * COS;
      const flat = it.r * SIN;
      if (Math.abs(right) < w + it.r && up - flat < h && up + flat + it.h * COS > -h) {
        it.i = it.batch.add(it.m);
        continue;
      }
      if (!it.batch.shadows) continue;
      const r2 = right + shiftR * it.h;
      const u2 = up + shiftU * it.h;
      if (Math.max(right, r2) + it.r > -w && Math.min(right, r2) - it.r < w && Math.max(up, u2) + flat > -h && Math.min(up, u2) - flat < h) this.casting[later++] = it;
    }
    this.drawn.seen = 0;
    for (const b of this.batches.values()) this.drawn.seen += b.seen = b.n;
    for (let k = 0; k < later; k++) this.casting[k]!.i = this.casting[k]!.batch.add(this.casting[k]!.m);
    this.drawn.casting = later;
    for (const b of this.batches.values()) b.flush();
  }
  /** Reused between culls. */
  private casting: Item[] = [];

  private item(area: Area, n: MapNode): Item {
    const y = heightAt(area, Math.floor(n.x), Math.floor(n.y)) / 2;
    const it: Item = { batch: null!, m: new Float32Array(16), x: n.x, y, z: n.y, r: 0, h: 0, i: -1, rank: 0, node: n, standing: true };
    this.dress(it, true);
    return it;
  }

  /** Gives a node its model: itself, or what it left behind. */
  private dress(it: Item, standing: boolean): void {
    const n = it.node!;
    it.standing = standing;
    it.batch = this.batchOf(n, standing);
    if (standing) this.matrix(n, it.y, 0, 0, 0).toArray(it.m);
    else m4.compose(pos.set(n.x, it.y, n.y), q.setFromAxisAngle(UP, (Math.floor(n.vary * 4) * Math.PI) / 2), scl.setScalar(1)).toArray(it.m);
    this.measure(it);
  }

  /** What draws a node: itself, or what it left behind. */
  private batchOf(n: MapNode, standing: boolean): Batch {
    const key = keyOf(n, standing);
    return standing ? this.batch(key, () => propGeometry(n.kind, variantOf(n)), !SHADOWLESS.has(n.kind)) : this.batch(key, () => remains(n.kind), true);
  }

  private tuft(ground: number): Batch {
    return this.batch(`tuft${ground}`, () => tuftOn(ground), false);
  }

  private measure(it: Item): void {
    const g = it.batch.mesh.geometry;
    if (!g.boundingBox) g.computeBoundingBox();
    const b = g.boundingBox!;
    const s = Math.hypot(it.m[0]!, it.m[2]!);
    it.r = Math.max(-b.min.x, b.max.x, -b.min.z, b.max.z) * s;
    it.h = b.max.y * s;
  }

  private matrix(n: MapNode, y: number, lean: number, dx: number, dy: number): Matrix4 {
    // Quarter turns keep the blocks lined up with the ground.
    q.setFromAxisAngle(UP, (Math.floor(n.vary * 4) * Math.PI) / 2);
    if (lean) q.premultiply(q2.setFromAxisAngle(axis.set(dy, 0, -dx), lean));
    // A door fits its gap, and so does a barrier. Everything else grew as it liked.
    const s = NODES[n.kind].harvest === 'force' || NODES[n.kind].barrier ? 1 : 0.88 + ((n.vary * 37) % 1) * 0.28;
    return m4.compose(pos.set(n.x, y, n.y), q, scl.setScalar(s));
  }

  private tufts(area: Area, cx: number, cy: number, list: Item[]): void {
    for (let ty = cy * CHUNK; ty < Math.min(area.h, (cy + 1) * CHUNK); ty++) {
      for (let tx = cx * CHUNK; tx < Math.min(area.w, (cx + 1) * CHUNK); tx++) {
        const i = ty * area.w + tx;
        const g = area.ground[i]!;
        if (TUFTS[g] === undefined) continue;
        const r = hash2(tx, ty, 201);
        if (r > 0.42) continue;
        const x = tx + hash2(tx, ty, 202);
        const z = ty + hash2(tx, ty, 203);
        const y = area.height[i]! / 2;
        const it: Item = { batch: this.tuft(g), m: new Float32Array(16), x, y, z, r: 0, h: 0, i: -1, rank: r / 0.42, node: null, standing: true };
        m4.compose(pos.set(x, y, z), q.setFromAxisAngle(UP, Math.floor(r * 40) * 1.57), scl.setScalar(0.8 + hash2(tx, ty, 204) * 0.5)).toArray(it.m);
        this.measure(it);
        list.push(it);
      }
    }
  }

  /** Everything around a point that is tall enough to cover somebody. */
  *tall(x: number, y: number, within: number): Generator<Standing> {
    for (const it of this.items) if (isTall(it) && Math.hypot(it.x - x, it.z - y) < within) yield standingOf(it);
  }

  /** Leaves out what of that is in the way, until the next `refill`. For a picture that is not cut open. */
  leaveOut(inTheWay: (t: Standing) => boolean): void {
    this.items = this.items.filter((it) => !isTall(it) || !inTheWay(standingOf(it)));
    this.stale = true;
  }

  /** The model that stands on a tile, as it is drawn right now. */
  modelOf(tile: number): Outlined | null {
    const it = this.byTile.get(tile);
    return it?.standing && it.i >= 0 ? { geometry: it.batch.mesh.geometry, matrix: at.fromArray(it.m) } : null;
  }

  shake(tile: number, dx: number, dy: number): void {
    this.shakes.set(tile, { t: 0, dx, dy, how: JOLT });
  }

  /** Somebody goes through its leaves. */
  brush(tile: number, dx: number, dy: number, how: Sway): void {
    // It goes on from where it is, or a second one passing would make it jump.
    if (!this.shakes.has(tile)) this.shakes.set(tile, { t: 0, dx, dy, how });
  }

  fell(tile: number, dx: number, dy: number): void {
    const it = this.byTile.get(tile);
    if (!it?.node || !it.standing) return;
    const n = it.node;
    const mesh = new Mesh(this.whole(n), this.material);
    this.matrix(n, it.y, 0, 0, 0).decompose(mesh.position, mesh.quaternion, mesh.scale);
    mesh.castShadow = true;
    this.group.add(mesh);
    this.falling.push({ mesh, t: 0, dx, dy, spin: Math.floor(n.vary * 4) * (Math.PI / 2), size: mesh.scale.x });
  }

  /** A falling tree shows its underside, which the standing ones leave out. */
  private whole(n: MapNode): BufferGeometry {
    const variant = Math.floor(n.vary * 997) % VARIANTS;
    const key = `${n.kind}${variant}`;
    let g = this.wholes.get(key);
    if (!g) this.wholes.set(key, (g = wholeGeometry(propGeometry(n.kind, variant))));
    return g;
  }
  private wholes = new Map<string, BufferGeometry>();

  /** Moves shaken and falling trees. `landed` is called when a trunk hits the ground, with its foot and the way that it lies. */
  animate(dt: number, landed: (x: number, y: number, z: number, dx: number, dz: number) => void): void {
    for (const [tile, s] of this.shakes) {
      s.t += dt;
      const it = this.byTile.get(tile);
      const { lean: most, time, beats } = s.how;
      const done = s.t > time;
      if (it?.node && it.standing) {
        const lean = done ? 0 : Math.sin((s.t / time) * beats * 2 * Math.PI) * most * (1 - s.t / time);
        this.matrix(it.node, it.y, lean, s.dx, s.dy).toArray(it.m);
        if (it.i >= 0) it.batch.write(it.i, it.m);
      }
      if (done || !it) this.shakes.delete(tile);
    }
    for (let k = this.falling.length - 1; k >= 0; k--) {
      const f = this.falling[k]!;
      const before = f.t;
      f.t += dt;
      // Slow at first, then all at once, like a real trunk.
      const t = Math.min(1, (f.t / 0.75) ** 2.6);
      f.mesh.quaternion.setFromAxisAngle(UP, f.spin).premultiply(q2.setFromAxisAngle(axis.set(f.dy, 0, -f.dx), t * 1.45));
      if (before < 0.75 && f.t >= 0.75) landed(f.mesh.position.x, f.mesh.position.y, f.mesh.position.z, f.dx, f.dy);
      if (f.t > 0.95) f.mesh.scale.setScalar(Math.max(0.01, f.size * (1 - (f.t - 0.95) / 0.3)));
      if (f.t < 1.25) continue;
      this.group.remove(f.mesh);
      this.falling.splice(k, 1);
    }
  }
}
