import { Euler, Group, InstancedMesh, Matrix4, Mesh, Quaternion, Vector3, type BufferGeometry, type Material } from 'three';
import { TIME } from '../data/light.ts';
import { SAFE, STATIONS, SUPPER, type StationId } from '../data/puzzles.ts';
import type { Sim } from '../sim/sim.ts';
import { canDo, gateOpen, isDone, poweredAt, turnsGone, wholeLamps } from '../sim/systems/puzzles.ts';
import { isOffDuty, loadOf } from '../sim/systems/sump.ts';
import { isSeated, seatsOf } from '../sim/systems/supper.ts';
import { darkAt, dayTime } from '../sim/systems/time.ts';
import { pumpsOn } from '../sim/systems/water.ts';
import type { SimEvent } from '../sim/types.ts';
import type { Area } from '../sim/world/area.ts';
import { groundY } from './actors.ts';
import { flashes } from './flashes.ts';
import type { Outlined } from './marker.ts';
import {
  bellGeometry, boxGeometry, buttonGeometry, cableGeometry, chairGeometry, deskGeometry, fuseBoxGeometry, garlandGeometry, handleGeometry, LEVER_AT, leverGeometry, panelsGeometry, puzzleModels, SAFE_HINGE, SAFE_PLACE, safeDoorGeometry,
  safeGeometry, saltGeometry, screenGeometry, stoolGeometry, TABLE_HIGH, tableGeometry, watchLamp, WINCH, winchGeometry, type Fuse, type LampState, type Needle, type Winch,
} from './models/puzzles.ts';
import { standsOn, type Outside } from './models/outside.ts';
import { boardGeometry, CASE, caseGeometry, pumpDeskGeometry, SHAFT, shaftGeometry, wheelGeometry, type Sluice } from './models/sump.ts';
import { castPart, mergeUpright } from './voxel.ts';
import { lieY } from './sunk.ts';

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
/** A blade that lies along x stands on its handle, and shows its flat side. */
/** What lies on its back in the case, with its foot to the front. */
const LAID = new Quaternion().setFromEuler(new Euler(0, Math.PI / 2, 0));
const UPRIGHT = new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(new Vector3(0, 1, 0), new Vector3(0, 0, 1), new Vector3(1, 0, 0)));

/** Makes the models of this map, one at a time. */
export const stationModels = (a: Area): (() => void)[] => (a.cave?.round.length ? [...(puzzleModels[a.cave.id] ?? []), ...(a.cave.cable.length ? [() => void cableOf(a)] : [])] : []);

/** It follows the floor of its map, and there is only one of each, so it is kept. */
const cables = new WeakMap<Area, BufferGeometry>();
function cableOf(a: Area): BufferGeometry {
  let g = cables.get(a);
  const line = (points: readonly { x: number; y: number }[]) => cableGeometry(points, (x, y) => lieY(a, x, y));
  const { cable, branches } = a.cave!;
  if (!g) cables.set(a, (g = branches.length ? mergeUpright([cable, ...branches].map((points) => ({ geometry: line(points), x: 0, y: 0, z: 0, quarters: 0 }))) : line(cable)));
  return g;
}

/** How the wheel of the sluice leans: metres from the middle of its tile to its foot, and radians. */
const LEANS = { x: -0.05, z: -0.12, by: -0.42 };

type Thing = StationId | 'lever' | 'door' | 'cable' | 'table' | 'garland' | 'salt';
/** The lamp over a table hangs from no rock. */
const overTable = (l: { dx: number; dy: number }): boolean => l.dx === 0 && l.dy === 0;
/** How far the handle hangs from the middle of its station, towards the coats, and how high. */
const HANDLE = { x: -0.28, y: 0.55, z: 0.06 };
/** Metres by which a stool is pushed under the table as long as nobody sits on it. */
const TUCKED = 0.36;
/** Where the salt stands beside whoever sits at the head, and where somebody finds it who sits in the free chair: from the end of the table's top. */
const SALT = { from: { x: -0.12, z: 0.24 }, to: { x: -0.62, z: 0.3 } };

/** The stations of the puzzles with all that belongs to them: under the ground as things of their own, and outside as a part of the landmark that they stand at. */
export class StationsView {
  readonly group = new Group();
  private area: Area | null = null;
  private key = '';
  private things = new Map<Thing, Mesh>();
  private lamps = new Map<LampState, InstancedMesh>();
  private stools: InstancedMesh | null = null;
  /** What each of them stood like in the last frame, so that nothing is uploaded while nobody sits down or gets up. */
  private sat = '';
  /** Seconds since the lever fell back, and since the salt was passed, or a large number. */
  private fell = 99;
  private passed = 99;
  /** Seconds since the safe was unlocked before somebody's eyes, or a large number. */
  private unlocked = 99;
  private outlines = new Map<StationId, Outlined>();

  constructor(private readonly material: Material) {}

  /** What stands outside at the landmarks. */
  outside(sim: Sim, time: number): Outside {
    const clean = (['tideWipe1', 'tideWipe2', 'tideWipe3'] as const).map((s) => isDone(sim, s)) as [boolean, boolean, boolean];
    return { clean, needle: this.needle(sim, time), winch: winchNow(sim), sluice: sluiceNow(sim), rests: isOffDuty(sim) && darkAt(dayTime(sim)) < TIME.litUntil };
  }

  private needle(sim: Sim, time: number): Needle {
    if (!isDone(sim, 'tideSun')) return 0;
    return !isDone(sim, 'tideLever') && !flashes.steady && Math.floor(time * TREMBLE * 2) % 3 === 1 ? 2 : 1;
  }

  private stand(id: Thing, geometry: BufferGeometry, x: number, y: number, z: number, shadow = true): Mesh {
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
  private lean(mesh: Mesh, by: number): void {
    mesh.rotation.x = by;
    mesh.updateMatrix();
  }
  private turn(mesh: Mesh, by: number): void {
    mesh.rotation.y = by;
    mesh.updateMatrix();
  }
  private many(geometry: BufferGeometry, n: number): InstancedMesh {
    const mesh = new InstancedMesh(geometry, this.material, n);
    mesh.frustumCulled = false;
    mesh.castShadow = mesh.receiveShadow = true;
    castPart(mesh);
    this.group.add(mesh);
    return mesh;
  }

  private build(a: Area): void {
    this.area = a;
    this.key = this.sat = '';
    this.fell = this.passed = this.unlocked = 99;
    this.outlines.clear();
    for (const o of this.things.values()) o.removeFromParent();
    this.things.clear();
    for (const o of [...this.lamps.values(), ...(this.stools ? [this.stools] : [])]) {
      o.removeFromParent();
      o.dispose();
    }
    this.lamps.clear();
    this.stools = null;
    const { cave } = a;
    if (!cave?.round.length) return;
    for (const { id, x, y } of a.stations) {
      const floor = groundY(a, x, y);
      switch (id) {
        case 'tideBox':
        case 'rootBox':
          this.stand(id, boxGeometry(0), x, floor, y);
          this.stand('lever', leverGeometry(), x + LEVER_AT.x, floor + LEVER_AT.y, y + LEVER_AT.z);
          break;
        case 'tideScreen':
          this.stand(id, screenGeometry(false), x, floor, y);
          break;
        case 'tideSafe':
          this.stand(id, safeGeometry(false, false), x, floor, y);
          this.stand('door', safeDoorGeometry(), x + SAFE_HINGE.x, floor + SAFE_HINGE.y, y + SAFE_HINGE.z);
          break;
        case 'cellButton':
          this.stand(id, buttonGeometry(false), x + 0.2, floor, y);
          break;
        case 'rootTable':
          this.stand(id, bellGeometry(false), x, floor, y);
          break;
        case 'rootHook':
          this.stand(id, handleGeometry(), x + HANDLE.x, floor + HANDLE.y, y + HANDLE.z);
          break;
        case 'rootDesk':
          this.stand(id, deskGeometry(), x, floor, y);
          break;
        case 'rootSeat':
          this.stand(id, chairGeometry(), x, floor, y);
          break;
        case 'sumpBoard':
          this.stand(id, boardGeometry(0, false), x, floor, y);
          break;
        case 'sumpDesk':
          this.stand(id, pumpDeskGeometry(false, 0), x, floor, y);
          break;
        case 'sumpScreen':
          this.stand(id, screenGeometry(false), x, floor, y);
          break;
        // It leans on the bed, on the first step of the pit.
        case 'sumpWheel':
          this.lean(this.stand(id, wheelGeometry(), x + LEANS.x, floor, y + LEANS.z), LEANS.by);
          break;
        // Its back is to the rock on the west side.
        case 'sumpCase':
          this.turn(this.stand(id, caseGeometry(), x, floor, y), Math.PI / 2);
          break;
        default:
      }
    }
    if (cave.cable.length) this.stand('cable', cableOf(a), 0, 0, 0, false);
    if (cave.table.length) {
      const [first, last] = [cave.table[0]!, cave.table.at(-1)!];
      const [x, y] = [(first.x + last.x) / 2, first.y];
      const floor = groundY(a, x, y);
      this.stand('table', tableGeometry(cave.table.length), x, floor, y);
      this.stand('garland', garlandGeometry(cave.table.length, false), x, floor, y);
      this.stand('salt', saltGeometry(), last.x + 0.5 + SALT.from.x, floor + TABLE_HIGH, y + SALT.from.z, false);
      const { sides } = seatsOf(a);
      this.stools = this.many(stoolGeometry(), sides.length + 1);
    }
    for (const state of ['dark', 'lit', 'broken'] as const) if (cave.id === 'tidewell' || state !== 'broken') this.lamps.set(state, this.many(watchLamp(state), cave.round.length));
  }

  onEvent(e: SimEvent): void {
    if (e.type === 'lever' && !e.holds) this.fell = 0;
    if (e.type === 'salt') this.passed = 0;
    if (e.type === 'gate' && !e.before && this.things.has('door')) this.unlocked = 0;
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
    const fuse: Fuse = powered ? 'on' : isDone(sim, 'rootFit') ? 'spare' : isDone(sim, 'rootBurnt') ? 'burnt' : 'shut';
    const hung = !isDone(sim, 'rootHandle') && !isDone(sim, 'rootFit');
    const sump = cave.pit === null ? null : { load: loadOf(sim), wire: !isDone(sim, 'sumpWire'), had: isDone(sim, 'sumpPump'), pumps: pumpsOn(sim), lies: !isDone(sim, 'sumpWheel'), dry: isDone(sim, 'sumpDry') };
    const key = `${n} ${powered} ${open} ${needle} ${fuse} ${hung} ${sump ? Object.values(sump).join() : ''}`;
    if (key !== this.key) {
      this.key = key;
      this.hang(sim, n);
      const change = (id: Thing, geometry: () => BufferGeometry) => {
        const mesh = this.things.get(id);
        if (mesh) mesh.geometry = geometry();
      };
      change('tideBox', () => boxGeometry(needle));
      change('tideScreen', () => screenGeometry(powered));
      change('cellButton', () => buttonGeometry(powered));
      change('tideSafe', () => safeGeometry(open, powered));
      change('rootBox', () => fuseBoxGeometry(fuse));
      change('rootTable', () => bellGeometry(powered));
      change('garland', () => garlandGeometry(cave.table.length, cave.round.some((l) => overTable(l) && l.turn < n)));
      const handle = this.things.get('rootHook');
      if (handle) handle.visible = hung;
      if (sump) {
        change('sumpBoard', () => boardGeometry(sump.load, sump.wire));
        change('sumpDesk', () => pumpDeskGeometry(sump.had, sump.pumps));
        change('sumpScreen', () => screenGeometry(sump.dry));
        this.things.get('sumpWheel')!.visible = sump.lies;
      }
    }
    this.throwLever(sim, powered, dt);
    this.swing(open, dt);
    if (this.stools) this.seat(sim, dt);
  }

  /** Those whose turn has come burn, and the broken ones never do. */
  private hang(sim: Sim, n: number): void {
    const { cave } = this.area!;
    const whole = wholeLamps(sim.state.seed, cave!.id);
    for (const mesh of this.lamps.values()) mesh.count = 0;
    cave!.round.forEach((l, k) => {
      if (overTable(l)) return;
      const mesh = this.lamps.get(whole[k] ? (l.turn < n ? 'lit' : 'dark') : 'broken')!;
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
    // What takes a while there is not always the lever (`stationJob`).
    const thrown = act?.kind === 'station' && !act.done && (act.station === 'tideBox' || (act.station === 'rootBox' && !canDo(sim, 'rootFit')));
    const up = powered ? 1 : thrown ? Math.min(1, act.t / act.dur) ** 0.7
      : this.fell < FALLS ? 1 - (this.fell / FALLS) ** 2 : this.fell < FALLS * 2 ? Math.sin(((this.fell - FALLS) / FALLS) * Math.PI) * BOUNCE : 0;
    const lean = LEVER.down + (LEVER.up - LEVER.down) * up;
    if (Math.abs(lever.rotation.x - lean) < 1e-4) return;
    lever.rotation.x = lean;
    lever.updateMatrix();
  }

  /** The bolt first, then the door, which is slow to start and slow to stop, as anything so heavy is. */
  private swing(open: boolean, dt: number): void {
    const door = this.things.get('door');
    if (!door) return;
    this.unlocked += dt;
    const k = open ? Math.min(1, Math.max(0, (this.unlocked - SAFE.bolt) / SAFE.swings)) : 0;
    const turn = k * k * (3 - 2 * k) * SAFE.to * (Math.PI / 180);
    if (Math.abs(door.rotation.y - turn) < 1e-4) return;
    door.rotation.y = turn;
    door.updateMatrix();
  }

  /** Puts something where it stands in the safe of a map. */
  place(a: Area, o: { position: Vector3; quaternion: Quaternion }, x: number, y: number): void {
    if (a.cave?.pit) {
      o.position.set(x + CASE.place.z, groundY(a, x, y) + CASE.place.y, y + CASE.place.x);
      o.quaternion.copy(LAID);
      return;
    }
    o.position.set(x + SAFE_PLACE.x, groundY(a, x, y) + SAFE_PLACE.y, y + SAFE_PLACE.z);
    o.quaternion.copy(UPRIGHT);
  }

  /** A stool stands under whoever sits on it, and under the table otherwise, where nobody walks through it. The salt goes across the table once. */
  private seat(sim: Sim, dt: number): void {
    const a = this.area!;
    const { head, sides } = seatsOf(a);
    const here = (x: number, y: number) => sim.state.kept.some((k) => k.area === a.id && k.mode === 'sits' && Math.hypot(k.x - x, k.y - y) < 0.1);
    const taken = sides.map((s) => here(s.x, s.y));
    const sat = taken.map(Number).join('');
    if (sat !== this.sat) {
      this.sat = sat;
      [...sides, head].forEach((s, i) => {
        const back = s === head || taken[i] ? 0 : TUCKED;
        const [x, y] = [s.x + Math.cos(s.facing) * back, s.y + Math.sin(s.facing) * back];
        this.stools!.setMatrixAt(i, m.compose(at.set(x, groundY(a, x, y), y), q.identity(), one));
      });
      this.stools!.instanceMatrix.needsUpdate = true;
    }
    const salt = this.things.get('salt')!;
    this.passed += dt;
    const k = isSeated(sim) ? Math.min(1, this.passed / SUPPER.passes) : 0;
    const way = k * k * (3 - 2 * k);
    const x = a.cave!.table.at(-1)!.x + 0.5 + SALT.from.x + (SALT.to.x - SALT.from.x) * way;
    if (Math.abs(salt.position.x - x) < 1e-4) return;
    salt.position.x = x;
    salt.position.z = head.y + SALT.from.z + (SALT.to.z - SALT.from.z) * way;
    salt.updateMatrix();
  }

  /** A station as it is drawn, to put a line around it. Those outside are a part of something larger, so the line goes around a copy of what is meant. */
  stationAt(id: StationId, sim: Sim): Outlined | null {
    const mesh = this.things.get(id);
    if (mesh) return mesh;
    const { outside } = STATIONS[id];
    const p = outside && sim.area.places.find((o) => o.id === outside.place);
    if (!p) return null;
    let o = this.outlines.get(id);
    if (!o) {
      const [winch, sluice] = [id === 'towerWinch', id === 'sumpSluice'];
      const [x, y] = [p.x + outside.dx, p.y + outside.dy];
      const floor = winch || sluice ? groundY(sim.area, p.x, p.y) : standsOn(sim.area, x, y);
      this.outlines.set(id, (o = { geometry: winch ? winchGeometry() : sluice ? shaftGeometry({ fitted: false, turn: 0 }) : panelsGeometry([false], null), matrix: new Matrix4().makeTranslation(x + (sluice ? SHAFT.out : 0), floor, y + (winch ? WINCH.wire.z : 0)) }));
    }
    return o;
  }

  /** How many things are drawn now. For tests. */
  get shown(): { things: number; lamps: Record<LampState, number> } {
    const count = (s: LampState) => this.lamps.get(s)?.count ?? 0;
    return { things: this.things.size, lamps: { dark: count('dark'), lit: count('lit'), broken: count('broken') } };
  }
}

/** The box at the tower comes down with the crank of whoever winds it, and stays there for as long as anybody has what was in it. */
function winchNow(sim: Sim): Winch {
  if (isDone(sim, 'rootWind')) return { down: WINCH.steps, turn: 0 };
  const { act } = sim.state.player;
  const k = act?.kind === 'station' && act.station === 'towerWinch' && !act.done && act.dur > 0 ? Math.min(1, act.t / act.dur) : null;
  return k === null ? { down: 0, turn: null } : { down: Math.floor(k * (WINCH.steps - 1)), turn: (Math.floor(k * WINCH.turns * 4) % 4) as 0 | 1 | 2 | 3 };
}

/** The wheel of the sluice turns with the hands of whoever turns it, and stays where it is after that. */
function sluiceNow(sim: Sim): Sluice {
  const fitted = isDone(sim, 'sumpFit');
  const { act } = sim.state.player;
  const turns = act?.kind === 'station' && act.station === 'sumpSluice' && !act.done && act.dur > 0 && fitted && !isDone(sim, 'sumpShut');
  return { fitted, turn: turns ? Math.floor(Math.min(1, act.t / act.dur) * SHAFT.turns * 8) % 8 : 0 };
}
