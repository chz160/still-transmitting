import { DynamicDrawUsage, Group, InstancedMesh, Matrix4, MeshLambertMaterial, Quaternion, Vector3, type BufferGeometry, type Material } from 'three';
import { BREATH, type HazardId } from '../data/hazards.ts';
import type { Sim } from '../sim/sim.ts';
import { breathAt } from '../sim/systems/hazards.ts';
import { G, SEA, type Area } from '../sim/world/area.ts';
import { hash2 } from '../sim/world/noise.ts';
import { cloudGeometry, DECOR_MODELS, HAZARD_MODELS, HAZARD_VARIANTS, WALL_MODELS } from './models/underground.ts';
import { flashes } from './flashes.ts';
import { patch } from './lighting.ts';

const UP = new Vector3(0, 1, 0);
const m = new Matrix4();
const q = new Quaternion();
const at = new Vector3();
const one = new Vector3(1, 1, 1);

/** More than the widest phone shows, and how far the player goes before what is near is picked anew, in metres. */
const REACH = 17;
const STEP = 1.5;
/** How bright the spores are that the root blows, for those who want less flashing. They fill a third of a dark picture at once, and their shape says enough. */
const DULL = 0.22;

/** How far the root has swollen at a moment, 0 to 1. It draws breath slowly and lets it go at once. */
export function swollen(t: number): number {
  if (t < BREATH.swell) return (t / BREATH.swell) ** 1.6;
  return Math.max(0, 1 - (t - BREATH.swell) / 0.35);
}

/** Many of one model. Only those near the player are drawn. */
class Patch {
  readonly mesh: InstancedMesh;
  constructor(geometry: BufferGeometry, material: Material, private all: { x: number; y: number; z: number; quarters: number }[], shadows = false) {
    this.mesh = new InstancedMesh(geometry, material, all.length);
    this.mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = shadows;
    this.mesh.receiveShadow = true;
  }

  near(x: number, z: number): void {
    let n = 0;
    for (const o of this.all) {
      if (Math.abs(o.x - x) > REACH || Math.abs(o.z - z) > REACH) continue;
      this.mesh.setMatrixAt(n++, m.compose(at.set(o.x, o.y, o.z), q.setFromAxisAngle(UP, (o.quarters * Math.PI) / 2), one));
    }
    this.mesh.count = n;
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}

/** What makes a cave look like itself: its hazard, what is on its walls and what stands in it. */
export class CavernsView {
  readonly group = new Group();
  private area: Area | null = null;
  private patches: Patch[] = [];
  /** The pores, which stand up when the root swells, and what comes out of them. */
  private pores: InstancedMesh[] = [];
  private clouds: InstancedMesh | null = null;
  private cloudMat = patch(new MeshLambertMaterial({ vertexColors: true, transparent: true, depthWrite: false }));
  private x = NaN;
  private z = NaN;

  constructor(private material: Material) {}

  private add(geometry: BufferGeometry, all: { x: number; y: number; z: number; quarters: number }[], material = this.material, shadows = false): InstancedMesh {
    const p = new Patch(geometry, material, all, shadows);
    this.patches.push(p);
    this.group.add(p.mesh);
    return p.mesh;
  }

  /** `swell` is how full of light the root is, for the lamps. */
  update(sim: Sim): void {
    if (sim.area !== this.area) this.build(sim.area);
    if (!this.patches.length) return;
    const p = sim.state.player;
    if (!(Math.abs(p.x - this.x) < STEP && Math.abs(p.y - this.z) < STEP)) {
      [this.x, this.z] = [p.x, p.y];
      for (const o of this.patches) o.near(p.x, p.y);
    }
    if (!this.clouds) return;
    const t = breathAt(sim);
    for (const o of this.pores) this.raise(o, 0.8 + swollen(t) * 1.6);
    const blown = (t - BREATH.swell) / BREATH.blows;
    this.clouds.visible = blown >= 0 && blown < 1.3;
    if (!this.clouds.visible) return;
    this.raise(this.clouds, Math.min(1, blown * 5 + 0.1) + blown * 0.25);
    this.cloudMat.color.setScalar(flashes.steady ? DULL : 1);
    this.cloudMat.opacity = Math.min(1, (1.3 - blown) * 2) * 0.8;
  }

  /** All of a kind stand on one floor and move as one, so stretching them from there costs nothing. */
  private raise(mesh: InstancedMesh, by: number): void {
    mesh.scale.y = by;
    mesh.position.y = (SEA / 2) * (1 - by);
  }

  private build(a: Area): void {
    this.area = a;
    this.x = NaN;
    for (const p of this.patches) {
      p.mesh.removeFromParent();
      p.mesh.dispose();
    }
    this.patches = [];
    this.pores = [];
    this.clouds = null;
    if (!a.cave) return;
    const { hazard, decor, id } = a.cave;
    const floor = SEA / 2;
    if (hazard) this.lay(hazard.id, hazard.at);
    for (const kind of new Set(decor.map((d) => d.kind))) this.add(once(kind, DECOR_MODELS[kind]), decor.filter((d) => d.kind === kind).map((d) => ({ x: d.x, y: floor, z: d.y, quarters: Math.floor(hash2(d.x, d.y, 5) * 4) })), undefined, true);
    const wall = WALL_MODELS[id];
    if (wall) this.add(once(`wall ${id}`, wall.make), this.walls(a, wall.share));
  }

  private lay(id: HazardId, tiles: readonly { x: number; y: number }[]): void {
    // Ice is only here and there, and lies on the water. The others cover all of their ground.
    const floor = id === 'chill' ? SEA / 2 - 0.2 : SEA / 2;
    const shown = tiles.filter(({ x, y }) => id !== 'chill' || hash2(x, y, 7) < 0.3);
    for (let k = 0; k < HAZARD_VARIANTS; k++) {
      const some = shown.filter(({ x, y }) => Math.floor(hash2(x, y, 6) * HAZARD_VARIANTS) === k);
      if (!some.length) continue;
      const mesh = this.add(once(`${id} ${k}`, () => HAZARD_MODELS[id](k * 17 + 3)), some.map(({ x, y }) => ({ x, y: floor, z: y, quarters: Math.floor(hash2(x, y, 8) * 4) })));
      if (id === 'pores') this.pores.push(mesh);
    }
    if (id === 'pores') this.clouds = this.add(once('cloud', cloudGeometry), tiles.map(({ x, y }) => ({ x, y: floor, z: y, quarters: Math.floor(hash2(x, y, 9) * 4) })), this.cloudMat);
  }

  /** Every place at the foot of a wall. Where something else stands, or in a gap, there is nothing. */
  private walls(a: Area, share: number): { x: number; y: number; z: number; quarters: number }[] {
    const out = [];
    for (let tile = a.w; tile < a.ground.length - a.w; tile++) {
      if (a.ground[tile] === G.wall || a.solid[tile] || a.nodeAt[tile]! >= 0 || a.height[tile]! < SEA) continue;
      const [x, y] = [tile % a.w, Math.floor(tile / a.w)];
      const rock = (dx: number, dy: number) => a.ground[tile + dx + dy * a.w] === G.wall;
      if ((rock(1, 0) && rock(-1, 0)) || (rock(0, 1) && rock(0, -1)) || Math.hypot(x + 0.5 - a.spawn.x, y + 0.5 - a.spawn.y) < 2.5) continue;
      for (const [k, [dx, dy]] of ([[0, -1], [-1, 0], [0, 1], [1, 0]] as const).entries()) {
        if (!rock(dx, dy) || hash2(x * 4 + k, y, 10) > share) continue;
        const from = 0.5 - (share < 1 ? 0.17 : 0.13);
        out.push({ x: x + 0.5 + dx * from, y: SEA / 2, z: y + 0.5 + dy * from, quarters: k });
      }
    }
    return out;
  }
}

const made = new Map<string, BufferGeometry>();
const once = (name: string, make: () => BufferGeometry) => made.get(name) ?? made.set(name, make()).get(name)!;

