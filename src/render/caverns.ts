import { DynamicDrawUsage, Group, InstancedMesh, Matrix4, MeshLambertMaterial, Quaternion, Vector3, type BufferGeometry, type Material } from 'three';
import { DECOR, type DecorKind } from '../data/caves.ts';
import { BREATH, type HazardId } from '../data/hazards.ts';
import { SUMP } from '../data/puzzles.ts';
import type { CaveId } from '../data/places.ts';
import type { Sim } from '../sim/sim.ts';
import { isSilent } from '../sim/systems/after.ts';
import { breathAt } from '../sim/systems/hazards.ts';
import { levelAt } from '../sim/systems/water.ts';
import { G, inLastRoom, SEA, type Area } from '../sim/world/area.ts';
import { hash2 } from '../sim/world/noise.ts';
import { once } from './models/once.ts';
import { cloudGeometry, DECOR_MODELS, HAZARD_MODELS, HAZARD_VARIANTS, heart, threads, WALL_MODELS, type ScenicKind } from './models/underground.ts';
import { flashes } from './flashes.ts';
import { patch } from './lighting.ts';
import { block } from './prepare.ts';
import { floorOf } from './sunk.ts';
import { WATER_Y } from './terrain.ts';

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
/** How far the floor of a plate of ice is under the surface, in metres. */
const ICE = WATER_Y - (SEA / 2 - 0.2);

/** How far the root has swollen at a moment, 0 to 1. It draws breath slowly and lets it go at once. */
export function swollen(t: number): number {
  if (t < BREATH.swell) return (t / BREATH.swell) ** 1.6;
  return Math.max(0, 1 - (t - BREATH.swell) / 0.35);
}

const hazard = (id: HazardId, k: number) => once(`${id} ${k}`, () => HAZARD_MODELS[id](k * 17 + 3));
const decoration = (kind: ScenicKind) => once(kind, DECOR_MODELS[kind]);
/** Relays go on and off, so they are drawn with the rest of their room (`chamber.ts`). */
const scenic = (decor: readonly { kind: DecorKind; x: number; y: number }[]) => decor.filter((d): d is { kind: ScenicKind; x: number; y: number } => d.kind !== 'relay');
/** The root once the beacon is silent. */
export const deadHeart = () => once('heart, dead', () => heart(false));
/** What hangs on the walls of its room then. */
const deadThreads = () => once('wall choir, dead', () => threads(false));
const wallside = (id: CaveId) => WALL_MODELS[id] && once(`wall ${id}`, WALL_MODELS[id].make);
const cloud = () => once('cloud', cloudGeometry);

/** Makes each model that this map asks for, one at a time. */
export function cavernModels({ cave }: Area): (() => void)[] {
  if (!cave) return [];
  const { id } = cave.hazard ?? {};
  return [
    ...(id ? Array.from({ length: HAZARD_VARIANTS }, (_, k) => () => void hazard(id, k)) : []),
    ...(id === 'pores' ? [() => void cloud()] : []),
    ...[...new Set(scenic(cave.decor).map((d) => d.kind))].map((kind) => () => void decoration(kind)),
    ...(cave.decor.some((d) => d.kind === 'heart') ? [() => void deadHeart(), () => void deadThreads()] : []),
    ...(WALL_MODELS[cave.id] ? [() => void wallside(cave.id)] : []),
  ];
}

/** The same for all caves. */
export const allCavernModels: readonly (() => void)[] = [
  ...(Object.keys(HAZARD_MODELS) as HazardId[]).flatMap((id) => Array.from({ length: HAZARD_VARIANTS }, (_, k) => () => void hazard(id, k))),
  () => void cloud(),
  ...(Object.keys(DECOR_MODELS) as ScenicKind[]).map((kind) => () => void decoration(kind)),
  () => void deadHeart(),
  () => void deadThreads(),
  ...(Object.keys(WALL_MODELS) as CaveId[]).map((id) => () => void wallside(id)),
];

/** The side on which the rock is, by the quarters that something with its back at -z has to turn. */
const SIDES = [[0, -1], [-1, 0], [0, 1], [1, 0]] as const;
/** For what stands at a wall. In a corner it looks the way that most of the others do. */
const backed = (a: Area, { x, y }: { x: number; y: number }): number => Math.max(0, SIDES.findIndex(([dx, dy]) => a.ground[Math.floor(y + dy) * a.w + Math.floor(x + dx)] === G.wall));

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
  private dead = false;
  private patches: Patch[] = [];
  /** The pores, which stand up when the root swells, and what comes out of them. */
  private pores: InstancedMesh[] = [];
  private clouds: InstancedMesh | null = null;
  /** The ice on a water that goes down. */
  private ice: InstancedMesh[] = [];
  private cloudMat = patch(new MeshLambertMaterial({ name: 'cloud', vertexColors: true, transparent: true, depthWrite: false }));
  /** The clouds are only made in the cave that has them. This is an example for their program. */
  readonly look = new InstancedMesh(block(), this.cloudMat, 1);
  private x = NaN;
  private z = NaN;

  constructor(private material: Material) {}

  private add(geometry: BufferGeometry, all: { x: number; y: number; z: number; quarters: number }[], material = this.material, shadows = false): InstancedMesh {
    const p = new Patch(geometry, material, all, shadows);
    this.patches.push(p);
    this.group.add(p.mesh);
    return p.mesh;
  }

  /** `mid` is what the picture is about, and `t` how far the root is in its breath. */
  update(sim: Sim, mid: { x: number; y: number } = sim.state.player, t = breathAt(sim)): void {
    const { x, y } = mid;
    const dead = isSilent(sim);
    if (sim.area !== this.area || dead !== this.dead) this.build(sim.area, dead);
    if (!this.patches.length) return;
    if (!(Math.abs(x - this.x) < STEP && Math.abs(y - this.z) < STEP)) {
      [this.x, this.z] = [x, y];
      for (const o of this.patches) o.near(x, y);
    }
    if (this.ice.length) this.float(levelAt(sim));
    if (!this.clouds) return;
    for (const o of this.pores) this.raise(o, 0.8 + swollen(t) * 1.6);
    const blown = (t - BREATH.swell) / BREATH.blows;
    this.clouds.visible = blown >= 0 && blown < 1.3;
    if (!this.clouds.visible) return;
    this.raise(this.clouds, Math.min(1, blown * 5 + 0.1) + blown * 0.25);
    this.cloudMat.color.setScalar(flashes.steady ? DULL : 1);
    this.cloudMat.opacity = Math.min(1, (1.3 - blown) * 2) * 0.8;
  }

  /** Ice goes with the surface. When there is no more left than one can wade in it is gone with the cold: whoever sees ice has to go by it. */
  private float(level: number): void {
    const thick = Math.max(0, Math.min(1, level / SUMP.cold));
    for (const o of this.ice) {
      o.visible = thick > 0;
      o.scale.y = thick;
      o.position.y = Math.max(0, level - ICE) - (WATER_Y - ICE) * thick;
    }
  }

  /** All of a kind stand on one floor and move as one, so stretching them from there costs nothing. */
  private raise(mesh: InstancedMesh, by: number): void {
    mesh.scale.y = by;
    mesh.position.y = (SEA / 2) * (1 - by);
  }

  private build(a: Area, dead: boolean): void {
    this.area = a;
    this.dead = dead;
    this.x = NaN;
    for (const p of this.patches) {
      p.mesh.removeFromParent();
      p.mesh.dispose();
    }
    this.patches = [];
    this.pores = [];
    this.ice = [];
    this.clouds = null;
    if (!a.cave) return;
    const { hazard: ground, id } = a.cave;
    const decor = scenic(a.cave.decor);
    const floor = SEA / 2;
    // Over the pit there is none, or it would cover what shines in there.
    const { pit } = a.cave;
    if (ground) this.lay(ground.id, pit ? ground.at.filter(({ x, y }) => !pit.has(Math.floor(y) * a.w + Math.floor(x))) : ground.at, pit !== null);
    for (const kind of new Set(decor.map((d) => d.kind))) this.add(dead && kind === 'heart' ? deadHeart() : decoration(kind), decor.filter((d) => d.kind === kind).map((d) => ({ x: d.x, y: floor, z: d.y, quarters: DECOR[kind].faces ?? (DECOR[kind].wall ? backed(a, d) : Math.floor(hash2(d.x, d.y, 5) * 4)) })), undefined, true);
    const wall = wallside(id);
    if (!wall) return;
    const all = this.walls(a, WALL_MODELS[id]!.share);
    // Only the last room goes dark. What grows elsewhere takes longer to die.
    const isDead = (o: { x: number; z: number }) => dead && inLastRoom(a, { x: o.x, y: o.z });
    this.add(wall, all.filter((o) => !isDead(o)));
    if (all.some(isDead)) this.add(deadThreads(), all.filter(isDead));
  }

  private lay(id: HazardId, tiles: readonly { x: number; y: number }[], sinks: boolean): void {
    // Ice is only here and there, and lies on the water. The others cover all of their ground.
    const floor = id === 'chill' ? SEA / 2 - 0.2 : SEA / 2;
    const shown = tiles.filter(({ x, y }) => id !== 'chill' || hash2(x, y, 7) < 0.3);
    for (let k = 0; k < HAZARD_VARIANTS; k++) {
      const some = shown.filter(({ x, y }) => Math.floor(hash2(x, y, 6) * HAZARD_VARIANTS) === k);
      if (!some.length) continue;
      const mesh = this.add(hazard(id, k), some.map(({ x, y }) => ({ x, y: floor, z: y, quarters: Math.floor(hash2(x, y, 8) * 4) })));
      if (id === 'pores') this.pores.push(mesh);
      if (sinks) this.ice.push(mesh);
    }
    if (id === 'pores') this.clouds = this.add(cloud(), tiles.map(({ x, y }) => ({ x, y: floor, z: y, quarters: Math.floor(hash2(x, y, 9) * 4) })), this.cloudMat);
  }

  /** Every place at the foot of a wall. Where something else stands, or in a gap, there is nothing. */
  private walls(a: Area, share: number): { x: number; y: number; z: number; quarters: number }[] {
    const out = [];
    for (let tile = a.w; tile < a.ground.length - a.w; tile++) {
      if (a.ground[tile] === G.wall || a.solid[tile] || a.nodeAt[tile]! >= 0 || a.height[tile]! < SEA) continue;
      const [x, y] = [tile % a.w, Math.floor(tile / a.w)];
      const rock = (dx: number, dy: number) => a.ground[tile + dx + dy * a.w] === G.wall;
      if ((rock(1, 0) && rock(-1, 0)) || (rock(0, 1) && rock(0, -1)) || Math.hypot(x + 0.5 - a.spawn.x, y + 0.5 - a.spawn.y) < 2.5) continue;
      for (const [k, [dx, dy]] of SIDES.entries()) {
        if (!rock(dx, dy) || hash2(x * 4 + k, y, 10) > share) continue;
        const from = 0.5 - (share < 1 ? 0.17 : 0.13);
        out.push({ x: x + 0.5 + dx * from, y: floorOf(a, tile), z: y + 0.5 + dy * from, quarters: k });
      }
    }
    return out;
  }
}

