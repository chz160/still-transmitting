import { Group, InstancedMesh, Matrix4, Mesh, Quaternion, Vector3, type BufferGeometry, type Material } from 'three';
import { STATIONS, type StationId } from '../data/puzzles.ts';
import type { Sim } from '../sim/sim.ts';
import { gateOpen, isDone, poweredAt, turnsGone, wholeLamps } from '../sim/systems/puzzles.ts';
import type { SimEvent } from '../sim/types.ts';
import type { Area } from '../sim/world/area.ts';
import { groundY } from './actors.ts';
import { flashes } from './flashes.ts';
import type { Outlined } from './marker.ts';
import { allPuzzleModels, boxGeometry, buttonGeometry, cableGeometry, cageGeometry, LEVER_AT, leverGeometry, panelsGeometry, screenGeometry, watchLamp, type LampState, type Needle } from './models/puzzles.ts';
import { RACK, type Outside } from './models/outside.ts';
import { castPart } from './voxel.ts';

/** Radians that the lever leans forward: down, and thrown. */
const LEVER = { down: 2.35, up: 0.12 };
/** Seconds in which it falls back, and how far it jumps up again from its stop, as a part of the way. */
const FALLS = 0.32;
const BOUNCE = 0.09;
/** How often in a second the needle trembles that has power and is not wanted yet. Slower than anything that could be taken for a flash, and small. */
const TREMBLE = 2.5;

const UP = new Vector3(0, 1, 0);
const one = new Vector3(1, 1, 1);
const q = new Quaternion();
const at = new Vector3();
const m = new Matrix4();

/** Makes the models of this map, one at a time. */
export const stationModels = (a: Area): (() => void)[] => (a.cave?.round.length ? [...allPuzzleModels, ...(a.cave.cable.length ? [() => void cableOf(a)] : [])] : []);

/** It follows the floor of its map, and there is only one of each, so it is kept. */
const cables = new WeakMap<Area, BufferGeometry>();
function cableOf(a: Area): BufferGeometry {
  let g = cables.get(a);
  if (!g) cables.set(a, (g = cableGeometry(a.cave!.cable, (x, y) => groundY(a, x, y))));
  return g;
}

/** The stations of the puzzles with all that belongs to them: under the ground as things of their own, and outside as a part of the landmark that they stand at. */
export class StationsView {
  readonly group = new Group();
  private area: Area | null = null;
  private key = '';
  private things = new Map<StationId | 'lever' | 'cage' | 'cable', Mesh>();
  private lamps = new Map<LampState, InstancedMesh>();
  /** Seconds since the lever fell back, or a large number. */
  private fell = 99;
  private outlines = new Map<StationId, Outlined>();

  constructor(private readonly material: Material) {}

  /** What stands outside at the mouth of the Tidewell. */
  outside(sim: Sim, time: number): Outside {
    const clean = (['tideWipe1', 'tideWipe2', 'tideWipe3'] as const).map((s) => isDone(sim, s)) as [boolean, boolean, boolean];
    return { clean, needle: this.needle(sim, time) };
  }

  private needle(sim: Sim, time: number): Needle {
    if (!isDone(sim, 'tideSun')) return 0;
    return !isDone(sim, 'tideLever') && !flashes.steady && Math.floor(time * TREMBLE * 2) % 3 === 1 ? 2 : 1;
  }

  private stand(id: StationId | 'lever' | 'cage' | 'cable', geometry: BufferGeometry, x: number, y: number, z: number, shadow = true): Mesh {
    const mesh = new Mesh(geometry, this.material);
    mesh.position.set(x, y, z);
    mesh.updateMatrix();
    mesh.matrixAutoUpdate = false;
    mesh.castShadow = shadow;
    mesh.receiveShadow = true;
    if (shadow) castPart(mesh);
    this.things.set(id, mesh);
    this.group.add(mesh);
    return mesh;
  }

  private build(a: Area): void {
    this.area = a;
    this.key = '';
    this.fell = 99;
    this.outlines.clear();
    for (const o of this.things.values()) o.removeFromParent();
    this.things.clear();
    for (const o of this.lamps.values()) {
      o.removeFromParent();
      o.dispose();
    }
    this.lamps.clear();
    const { cave } = a;
    if (!cave?.round.length) return;
    for (const { id, x, y } of a.stations) {
      const floor = groundY(a, x, y);
      if (id === 'tideBox') {
        this.stand(id, boxGeometry(0), x, floor, y);
        this.stand('lever', leverGeometry(), x + LEVER_AT.x, floor + LEVER_AT.y, y + LEVER_AT.z);
      } else if (id === 'tideScreen') this.stand(id, screenGeometry(false), x, floor, y);
      else if (id === 'cellButton') this.stand(id, buttonGeometry(false), x + 0.2, floor, y);
    }
    const guarded = cave.gear.find((g) => g.item === 'machete');
    if (guarded) this.stand('cage', cageGeometry(false), guarded.x, groundY(a, guarded.x, guarded.y), guarded.y);
    if (cave.cable.length) this.stand('cable', cableOf(a), 0, 0, 0, false);
    for (const state of ['dark', 'lit', 'broken'] as const) {
      const mesh = new InstancedMesh(watchLamp(state), this.material, cave.round.length);
      mesh.frustumCulled = false;
      mesh.castShadow = mesh.receiveShadow = true;
      castPart(mesh);
      this.lamps.set(state, mesh);
      this.group.add(mesh);
    }
  }

  onEvent(e: SimEvent): void {
    if (e.type === 'lever' && !e.holds) this.fell = 0;
  }

  update(sim: Sim, time: number, dt: number): void {
    const a = sim.area;
    if (a !== this.area) this.build(a);
    const { cave } = a;
    if (!cave?.round.length) return;
    const n = turnsGone(sim, cave.id);
    const powered = poweredAt(sim, cave.id) !== undefined;
    const open = gateOpen(sim, cave.id);
    const needle = this.needle(sim, time);
    const key = `${n} ${powered} ${open} ${needle}`;
    if (key !== this.key) {
      this.key = key;
      this.hang(sim, n);
      const change = (id: StationId | 'cage', geometry: BufferGeometry) => {
        const mesh = this.things.get(id);
        if (mesh) mesh.geometry = geometry;
      };
      change('tideBox', boxGeometry(needle));
      change('tideScreen', screenGeometry(powered));
      change('cellButton', buttonGeometry(powered));
      change('cage', cageGeometry(open));
    }
    this.throwLever(sim, powered, dt);
  }

  /** Those whose turn has come burn, and the broken ones never do. */
  private hang(sim: Sim, n: number): void {
    const { cave } = this.area!;
    const whole = wholeLamps(sim.state.seed, cave!.id);
    for (const mesh of this.lamps.values()) mesh.count = 0;
    cave!.round.forEach((l, k) => {
      const mesh = this.lamps.get(whole[k] ? (k < n ? 'lit' : 'dark') : 'broken')!;
      // The model has the rock at its back, on the side away from the viewer.
      const turn = Math.atan2(-l.dx, -l.dy);
      mesh.setMatrixAt(mesh.count++, m.compose(at.set(l.x, groundY(this.area!, l.x, l.y), l.y), q.setFromAxisAngle(UP, turn), one));
    });
    for (const mesh of this.lamps.values()) {
      mesh.visible = mesh.count > 0;
      mesh.instanceMatrix.needsUpdate = true;
    }
  }

  /** It goes up with the arm of whoever throws it, and stays there, or falls back on its stop. */
  private throwLever(sim: Sim, powered: boolean, dt: number): void {
    const lever = this.things.get('lever');
    if (!lever) return;
    this.fell += dt;
    const { act } = sim.state.player;
    const up = powered ? 1 : act?.kind === 'station' && act.station === 'tideBox' && !act.done ? Math.min(1, act.t / act.dur) ** 0.7
      : this.fell < FALLS ? 1 - (this.fell / FALLS) ** 2 : this.fell < FALLS * 2 ? Math.sin(((this.fell - FALLS) / FALLS) * Math.PI) * BOUNCE : 0;
    const lean = LEVER.down + (LEVER.up - LEVER.down) * up;
    if (Math.abs(lever.rotation.x - lean) < 1e-4) return;
    lever.rotation.x = lean;
    lever.updateMatrix();
  }

  /** A station as it is drawn, to put a line around it. Those outside are a part of something larger, so the line goes around a copy of what is meant. */
  stationAt(id: StationId, sim: Sim): Outlined | null {
    const mesh = this.things.get(id);
    if (mesh) return mesh;
    const { outside } = STATIONS[id];
    const p = outside && sim.area.places.find((o) => o.id === outside.place);
    if (!p) return null;
    let o = this.outlines.get(id);
    if (!o) this.outlines.set(id, (o = { geometry: panelsGeometry([false], null), matrix: new Matrix4().makeTranslation(p.x + outside.dx, groundY(sim.area, p.x, p.y) + RACK.y, p.y + RACK.z) }));
    return o;
  }

  /** How many things are drawn now. For tests. */
  get shown(): { things: number; lamps: Record<LampState, number> } {
    const count = (s: LampState) => this.lamps.get(s)?.count ?? 0;
    return { things: this.things.size, lamps: { dark: count('dark'), lit: count('lit'), broken: count('broken') } };
  }
}
