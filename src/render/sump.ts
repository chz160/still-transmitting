import { AdditiveBlending, Group, InstancedMesh, Matrix4, Mesh, MeshBasicMaterial, Quaternion, Vector3, type BufferGeometry, type Material } from 'three';
import { LEVER_IDS, SUMP } from '../data/puzzles.ts';
import type { Sim } from '../sim/sim.ts';
import { gateOpen, isDone, safeMoves } from '../sim/systems/puzzles.ts';
import { isUp, mastBack, shiftAt, type Shift } from '../sim/systems/sump.ts';
import { levelAt } from '../sim/systems/water.ts';
import type { SimEvent } from '../sim/types.ts';
import type { Area } from '../sim/world/area.ts';
import { groundY } from './actors.ts';
import { applyPose, restPose } from './anim.ts';
import { flashes } from './flashes.ts';
import { haloGeometry } from './landmarks.ts';
import { boardLeverGeometry, CASE, caseLidGeometry, GUSH, gushGeometry, heaterBarsGeometry, judithGeometry, judithOutfit, LEVERS_AT, pumpWheelGeometry } from './models/sump.ts';
import { Figure } from './models/people.ts';
import { castPart } from './voxel.ts';
import { WATER_Y } from './terrain.ts';

/** Radians that a lever of the board leans out of the upright, and how fast it is thrown, in parts of the way a second. */
const LEVER = { up: 0.25, down: 2.55, speed: 7 };
/** In the last seconds the lever of the mast trembles, so far and so often a second. Too small and too slow to be a flash. */
const TREMBLES = { by: 0.16, often: 6 };
/** Radians a second of a pump that runs, and seconds until it has come up to that, or has stood still. */
const PUMP = { turns: 5.5, takes: 1.6, high: 11 / 12 };
/** What shines under the water: a pale green, as in her hair. It swells and fades slowly, and the less water there is over it, the smaller and brighter it gets. */
const GLOW = { color: 0x7df0c8, every: 5.2, wide: [1.5, 0.75], bright: [0.34, 0.62], over: 0.02, steady: 0.8 } as const;
/** How often a second the stream from the pipe moves on, and how high over the bed the surface is when its mouth comes free. Most of a block of it is in the bed, so that it lies flat. */
const STREAM = { often: 7, free: 0.62, sunk: 0.085 };
/** How far she is out of the water before any of her is drawn, as a height of its surface. Her head begins there. */
const HEAD = 0.24;
/** How quickly she turns, and the longest way round of her head. */
const TURNS = { body: 2.2, head: 1 };

const q = new Quaternion();
const X = new Vector3(1, 0, 0);
const Y = new Vector3(0, 1, 0);
const one = new Vector3(1, 1, 1);
const at = new Vector3();
const m = new Matrix4();
const flat = new Quaternion().setFromAxisAngle(X, -Math.PI / 2);

/** What moves in the Sump besides its water (`terrain.ts`), one cave at a time: levers, wheels, a stream, a lid, and whoever is on shift. What stands there for good is with the other stations (`stations.ts`). */
export class SumpView {
  readonly group = new Group();
  private area: Area | null = null;
  private levers: { mesh: InstancedMesh; x: number; y: number; z: number; up: number[] } | null = null;
  private pumps: { mesh: InstancedMesh; at: { x: number; y: number; z: number }[]; speed: number[]; turn: number[] } | null = null;
  private bars: Mesh | null = null;
  private gush: Mesh | null = null;
  private lid: Mesh | null = null;
  private judith: { figure: Figure; group: Group; yaw: number; awake: boolean } | null = null;
  private readonly pose = restPose();
  private readonly shift: Shift = { x: 0, y: 0, facing: null, speed: 0 };
  /** Seconds since the case was unlocked before somebody's eyes, or a large number. */
  private unlocked = 99;
  private readonly glow: Mesh<BufferGeometry, MeshBasicMaterial>;

  constructor(private readonly material: Material, private readonly people: Material) {
    this.glow = new Mesh(haloGeometry(), new MeshBasicMaterial({ name: 'beacon glow', vertexColors: true, transparent: true, blending: AdditiveBlending, depthWrite: false, color: GLOW.color }));
    this.glow.quaternion.copy(flat);
    // After the water that it shines through.
    this.glow.renderOrder = 2;
    this.glow.visible = false;
    this.group.add(this.glow);
  }

  private stand(geometry: BufferGeometry, x: number, y: number, z: number, shadow = true): Mesh {
    const mesh = new Mesh(geometry, this.material);
    mesh.position.set(x, y, z);
    mesh.updateMatrix();
    mesh.matrixAutoUpdate = false;
    mesh.castShadow = shadow;
    mesh.receiveShadow = true;
    if (shadow) castPart(mesh);
    this.group.add(mesh);
    return mesh;
  }
  private many(geometry: BufferGeometry, n: number): InstancedMesh {
    const mesh = new InstancedMesh(geometry, this.material, n);
    mesh.frustumCulled = false;
    mesh.receiveShadow = true;
    this.group.add(mesh);
    return mesh;
  }

  private build(sim: Sim): void {
    const a = sim.area;
    this.area = a;
    this.unlocked = 99;
    for (const o of [this.levers?.mesh, this.pumps?.mesh]) {
      o?.removeFromParent();
      o?.dispose();
    }
    for (const o of [this.bars, this.gush, this.lid, this.judith?.group]) o?.removeFromParent();
    this.judith?.figure.dispose();
    this.levers = this.pumps = this.bars = this.gush = this.lid = this.judith = null;
    this.glow.visible = false;
    const { cave } = a;
    if (!cave?.pit) return;
    const where = (id: string) => a.stations.find((s) => s.id === id)!;
    const board = where('sumpBoard');
    this.levers = { mesh: this.many(boardLeverGeometry(), LEVER_IDS.length), x: board.x + LEVERS_AT.x, y: groundY(a, board.x, board.y) + LEVERS_AT.y, z: board.y + LEVERS_AT.z, up: LEVER_IDS.map((id) => Number(isUp(sim, id))) };
    const pumps = cave.decor.filter((d) => d.kind === 'pump');
    this.pumps = { mesh: this.many(pumpWheelGeometry(), pumps.length), at: pumps.map((d) => ({ x: d.x, y: groundY(a, d.x, d.y) + PUMP.high, z: d.y })), speed: pumps.map(() => 0), turn: pumps.map((_, i) => i) };
    const heater = cave.decor.find((d) => d.kind === 'heater')!;
    this.bars = this.stand(heaterBarsGeometry(), heater.x, groundY(a, heater.x, heater.y), heater.y, false);
    this.gush = this.stand(gushGeometry(null), cave.runsIn!.x, -STREAM.sunk, cave.runsIn!.y, false);
    const box = where('sumpCase');
    this.lid = this.stand(caseLidGeometry(), box.x + CASE.hinge.z, groundY(a, box.x, box.y) + CASE.hinge.y, box.y);
    this.lid.rotation.y = Math.PI / 2;
    this.lid.rotation.order = 'YXZ';
    this.lid.updateMatrix();
    const figure = new Figure(judithGeometry(false), this.people, judithOutfit(false));
    const group = new Group();
    group.add(figure.mesh);
    group.visible = false;
    this.group.add(group);
    this.judith = { figure, group, yaw: NaN, awake: false };
    this.draw(sim);
  }

  onEvent(e: SimEvent): void {
    if (e.type === 'gate' && e.puzzle === 'sump' && !e.before) this.unlocked = 0;
  }

  /** `time` is that of the picture. In a scene and in the pause the world stands still, and so does all of this but the light in the water. */
  update(sim: Sim, time: number, dt: number): void {
    if (sim.area !== this.area) this.build(sim);
    this.group.visible = this.levers !== null;
    if (!this.levers) return;
    const level = levelAt(sim);
    this.throwLevers(sim, time, dt);
    this.turnWheels(sim, dt);
    const hot = isUp(sim, 'heater');
    if (this.bars!.visible !== hot) this.bars!.visible = hot;
    this.run(sim, level, time);
    this.swing(sim, dt);
    this.onShift(sim, level, dt);
    this.shine(sim, level, time);
  }

  private throwLevers(sim: Sim, time: number, dt: number): void {
    const { up } = this.levers!;
    const left = mastBack(sim);
    let moved = left !== null && left < SUMP.ticks;
    LEVER_IDS.forEach((id, i) => {
      const to = Number(isUp(sim, id));
      if (up[i] === to) return;
      moved = true;
      up[i] = up[i]! < to ? Math.min(to, up[i]! + dt * LEVER.speed) : Math.max(to, up[i]! - dt * LEVER.speed);
    });
    if (moved) this.draw(sim, left !== null && left < SUMP.ticks && !flashes.steady ? Math.sin(time * TREMBLES.often * 2 * Math.PI) * TREMBLES.by : 0);
  }
  private draw(sim: Sim, trembles = 0): void {
    const { mesh, x, y, z, up } = this.levers!;
    LEVER_IDS.forEach((id, i) => {
      const k = up[i]!;
      const lean = LEVER.down + (LEVER.up - LEVER.down) * k + (id === 'mast' && !isUp(sim, id) ? trembles : 0);
      mesh.setMatrixAt(i, m.compose(at.set(x + i * LEVERS_AT.apart, y, z), q.setFromAxisAngle(X, lean), one));
    });
    mesh.instanceMatrix.needsUpdate = true;
  }

  private turnWheels(sim: Sim, dt: number): void {
    const { mesh, at: places, speed, turn } = this.pumps!;
    (['pumpA', 'pumpB'] as const).forEach((id, i) => {
      const to = isUp(sim, id) ? 1 : 0;
      speed[i] = speed[i]! < to ? Math.min(to, speed[i]! + dt / PUMP.takes) : Math.max(to, speed[i]! - dt / PUMP.takes);
      turn[i] = turn[i]! + speed[i]! * PUMP.turns * dt;
      const p = places[i]!;
      mesh.setMatrixAt(i, m.compose(at.set(p.x, p.y, p.z), q.setFromAxisAngle(Y, -turn[i]!), one));
    });
    mesh.instanceMatrix.needsUpdate = true;
  }

  /** It runs for as long as the sluice is open. Before the water is below its mouth there is nothing to be seen of it. */
  private run(sim: Sim, level: number, time: number): void {
    const runs = !isDone(sim, 'sumpShut') && level < STREAM.free;
    const now = gushGeometry(runs ? (flashes.steady ? 0 : Math.floor(time * STREAM.often) % GUSH.frames) : null);
    if (this.gush!.geometry !== now) this.gush!.geometry = now;
  }

  /** The lid of the case comes up once she has gone, slowly at first and slowly at last. */
  private swing(sim: Sim, dt: number): void {
    const lid = this.lid!;
    this.unlocked += dt;
    const open = gateOpen(sim, 'sump');
    // Somebody may come back to it, or load the game, while it is still shut.
    const k = !open ? 0 : safeMoves(sim, 'sump') && this.unlocked > SUMP.shift.lid + SUMP.shift.opens ? 0 : Math.min(1, Math.max(0, (this.unlocked - SUMP.shift.lid) / SUMP.shift.opens));
    const turn = -k * k * (3 - 2 * k) * CASE.opens;
    if (Math.abs(lid.rotation.x - turn) < 1e-4) return;
    lid.rotation.x = turn;
    lid.updateMatrix();
  }

  /** Where she is follows from the simulation (`shiftAt`). As long as the water is over her head there is nothing of her but the light. */
  private onShift(sim: Sim, level: number, dt: number): void {
    const her = this.judith!;
    const { figure, group } = her;
    const here = shiftAt(sim, this.shift);
    group.visible = here !== null && level < HEAD;
    if (!here || !group.visible) return;
    const p = sim.state.player;
    const awake = isDone(sim, 'sumpShift');
    if (awake !== her.awake) {
      her.awake = awake;
      figure.mesh.geometry = judithGeometry(awake);
    }
    const near = Math.atan2(p.y - here.y, p.x - here.x);
    const want = Math.PI / 2 - (here.facing ?? near);
    if (Number.isNaN(her.yaw)) her.yaw = want;
    const off = Math.atan2(Math.sin(want - her.yaw), Math.cos(want - her.yaw));
    her.yaw += off * Math.min(1, dt * TURNS.body * (here.speed ? 3 : 1));
    const o = this.pose;
    o.look += (Math.max(-TURNS.head, Math.min(TURNS.head, here.facing === null ? off : 0)) - o.look) * Math.min(1, dt * 4);
    o.kept = !awake;
    o.speed += (here.speed - o.speed) * Math.min(1, dt * 8);
    o.stride += here.speed * dt * 2.9;
    o.time += dt;
    const floor = groundY(sim.area, here.x, here.y);
    const y = group.position.y;
    group.position.set(here.x, here.speed && Math.abs(floor - y) < 1 ? y + (floor - y) * Math.min(1, dt * 10) : floor, here.y);
    group.rotation.y = her.yaw;
    applyPose(figure, o);
  }

  private shine(sim: Sim, level: number, time: number): void {
    const { glow } = this;
    glow.visible = level >= HEAD;
    if (!glow.visible) return;
    // From nothing over her head to all of it.
    const deep = Math.min(1, (level - HEAD) / (WATER_Y - HEAD));
    const mix = ([a, b]: readonly [number, number]) => b + (a - b) * deep;
    const swell = flashes.steady ? GLOW.steady : 0.8 + 0.2 * Math.sin((time / GLOW.every) * 2 * Math.PI);
    shiftAt(sim, this.shift);
    glow.position.set(this.shift.x, level + GLOW.over, this.shift.y);
    glow.scale.setScalar(mix(GLOW.wide));
    glow.material.color.setHex(GLOW.color).multiplyScalar(mix(GLOW.bright) * swell);
  }

  /** How many pumps turn, and whether she is to be seen. For tests. */
  get shown(): { turning: number; judith: boolean; glow: boolean } {
    return { turning: this.pumps?.speed.filter((s) => s > 0).length ?? 0, judith: this.judith?.group.visible === true, glow: this.glow.visible };
  }

  reset(): void {
    this.area = null;
  }
}
