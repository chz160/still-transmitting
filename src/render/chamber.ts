import { Color, Group, InstancedMesh, Matrix4, Mesh, Vector3, type Material } from 'three';
import { tells } from '../data/difficulty.ts';
import type { Shot } from '../data/scenes.ts';
import type { Sim } from '../sim/sim.ts';
import { isSilent } from '../sim/systems/after.ts';
import { relayRuns } from '../sim/systems/light.ts';
import { isUp, wardenOf } from '../sim/systems/warden.ts';
import type { SimEvent } from '../sim/types.ts';
import type { Area } from '../sim/world/area.ts';
import { groundY } from './actors.ts';
import { applyPose, restPose } from './anim.ts';
import { BlowMark } from './blows.ts';
import { Rings } from './decoys.ts';
import { flashes } from './flashes.ts';
import type { Outlined } from './marker.ts';
import { relayGeometry, tetherGeometry, valeGeometry, valeRootGeometry, VALE_OUTFIT } from './models/chamber.ts';
import { Figure } from './models/people.ts';
import { castPart } from './voxel.ts';

/** Everything that only this room has, one at a time. */
export const chamberModels = ({ cave }: Area): (() => void)[] => (cave?.relays.length ? allChamberModels.slice() : []);
export const allChamberModels: readonly (() => void)[] = [() => void relayGeometry(true), () => void relayGeometry(false), () => void valeGeometry(), () => void valeRootGeometry(), () => void tetherGeometry()];

/** The ring that goes out from every footfall of his in the dark, and a larger one from a relay that starts up. In metres and seconds. */
const RING = { from: 0.7, step: 2.4, relay: 5, lasts: 0.75, bright: 0.85, color: new Color(0xbfe9ff), most: 12 };
/** From where on the root he is held, in metres from its middle, and how high at both ends. */
const TETHER = { from: 1.1, up: 1.1, back: 2.1 };
const from = new Vector3();
const to = new Vector3();

/** The last room of the Choir: Vale, the four relays, what holds the Warden to the root, and the marks on the ground of what he does. He himself is one of the Kept (`warden.ts`). */
export class ChamberView {
  readonly group = new Group();
  readonly marks = new BlowMark();
  readonly rings = new Rings(RING.color);
  private readonly relays = new Map<boolean, InstancedMesh>();
  private relayAts: Matrix4[] = [];
  private vale: { figure: Figure; group: Group; root: Mesh; yaw: number } | null = null;
  private readonly pose = restPose();
  private tether: Mesh | null = null;
  private area: Area | null = null;
  private waves: { x: number; y: number; to: number; age: number }[] = [];
  private running = '';

  constructor(private readonly material: Material, private readonly people: Material) {
    this.rings.start(1);
    this.rings.flush();
    this.group.add(this.marks.mesh, this.rings.mesh);
  }

  private build(a: Area): void {
    this.area = a;
    for (const o of this.relays.values()) {
      o.removeFromParent();
      o.dispose();
    }
    this.relays.clear();
    this.vale?.group.removeFromParent();
    this.vale?.figure.dispose();
    this.vale = null;
    this.tether?.removeFromParent();
    this.tether = null;
    this.running = '';
    const { relays = [], later } = a.cave ?? {};
    if (!relays.length || !later?.vale) return;
    this.relayAts = relays.map((r) => new Matrix4().makeTranslation(r.x, groundY(a, r.x, r.y), r.y));
    for (const on of [true, false]) {
      const mesh = new InstancedMesh(relayGeometry(on), this.material, relays.length);
      mesh.castShadow = mesh.receiveShadow = true;
      mesh.frustumCulled = false;
      castPart(mesh);
      this.relays.set(on, mesh);
      this.group.add(mesh);
    }
    const figure = new Figure(valeGeometry(), this.people, VALE_OUTFIT);
    const root = new Mesh(valeRootGeometry(), this.material);
    root.castShadow = root.receiveShadow = true;
    castPart(root);
    const group = new Group();
    group.position.set(later.vale.x, groundY(a, later.vale.x, later.vale.y), later.vale.y);
    group.add(figure.mesh, root);
    this.group.add(group);
    this.vale = { figure, group, root, yaw: 0 };
    this.tether = new Mesh(tetherGeometry(), this.material);
    this.tether.castShadow = this.tether.receiveShadow = true;
    castPart(this.tether);
    this.group.add(this.tether);
  }

  onEvent(e: SimEvent, sim: Sim): void {
    this.marks.onEvent(e);
    if (e.type === 'wardenStep' && sim.state.finale.stage === 3) this.waves.push({ x: e.x, y: e.y, to: RING.step, age: 0 });
    if (e.type === 'relay' && e.on) this.waves.push({ x: e.x, y: e.y, to: RING.relay, age: 0 });
    if (this.waves.length > RING.most) this.waves.shift();
  }

  /** `without` is whom a scene shows itself. `pixel` is one CSS px in metres. */
  update(sim: Sim, dt: number, without: Shot['without'], pixel: number): void {
    const a = sim.area;
    if (a !== this.area) this.build(a);
    this.group.visible = this.vale !== null;
    if (!this.vale) return;
    const k = wardenOf(sim);
    this.marks.update(sim, tells(sim.state.difficulty, 'ground') ? k : undefined, dt, pixel);
    this.light(sim);
    this.talks(sim, dt);
    // With the root she is gone too.
    this.vale.group.visible = !isSilent(sim);
    this.vale.figure.mesh.visible = without !== 'vale';
    this.hold(sim);
    this.waves = this.waves.filter((w) => (w.age += dt) < RING.lasts);
    if (!tells(sim.state.difficulty, 'footfall')) this.waves = [];
    this.rings.start(this.waves.length);
    for (const w of this.waves) {
      const t = w.age / RING.lasts;
      const { steady } = flashes;
      this.rings.add(w.x, groundY(a, w.x, w.y) + 0.06, w.y, steady ? w.to * 0.6 : RING.from + (w.to - RING.from) * Math.sqrt(t), RING.bright * (steady ? 0.7 : 1 - t));
    }
    this.rings.flush();
  }

  private light(sim: Sim): void {
    const on = this.relayAts.map((_, i) => relayRuns(sim, i));
    if (on.join() === this.running) return;
    this.running = on.join();
    for (const [which, mesh] of this.relays) {
      mesh.count = 0;
      on.forEach((runs, i) => runs === which && mesh.setMatrixAt(mesh.count++, this.relayAts[i]!));
      mesh.visible = mesh.count > 0;
      mesh.instanceMatrix.needsUpdate = true;
    }
  }

  /** She breathes, and turns her head and then the rest of her after whoever is near. While he is up she looks at him. */
  private talks(sim: Sim, dt: number): void {
    const { figure, group, yaw } = this.vale!;
    const k = wardenOf(sim);
    const at = isUp(k) ? k : sim.state.player;
    const [dx, dy] = [at.x - group.position.x, at.y - group.position.z];
    const near = Math.hypot(dx, dy) < 9;
    const want = near ? Math.atan2(dx, dy) : 0;
    const off = Math.atan2(Math.sin(want - yaw), Math.cos(want - yaw));
    this.vale!.yaw = yaw + off * Math.min(1, dt * 1.6);
    figure.mesh.rotation.y = this.vale!.yaw;
    this.pose.look = Math.max(-0.8, Math.min(0.8, off));
    this.pose.time += dt * 0.6;
    applyPose(figure, this.pose);
  }

  /** What he hangs on, until he tears himself loose. */
  private hold(sim: Sim): void {
    const mesh = this.tether!;
    const k = wardenOf(sim);
    const { stage } = sim.state.finale;
    const holds = stage < 2;
    const heart = this.area!.cave!.decor.find((d) => d.kind === 'heart')!;
    mesh.visible = holds && k !== undefined;
    if (!mesh.visible) return;
    const floor = groundY(this.area!, heart.x, heart.y);
    const [dx, dy] = [k!.x - heart.x, k!.y - heart.y];
    const d = Math.hypot(dx, dy) || 1;
    from.set(heart.x + (dx / d) * TETHER.from, floor + TETHER.up, heart.y + (dy / d) * TETHER.from);
    to.set(k!.x, floor + TETHER.back, k!.y);
    mesh.position.copy(from);
    mesh.lookAt(to);
    mesh.scale.set(0.9, 0.9, from.distanceTo(to));
  }

  /** A relay as it is drawn, to put a line around it. */
  relayAt(index: number, sim: Sim): Outlined | null {
    const at = this.relayAts[index];
    return at ? { geometry: relayGeometry(relayRuns(sim, index)), matrix: at } : null;
  }

  reset(): void {
    this.marks.reset();
    this.waves = [];
  }
}
