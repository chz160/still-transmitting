import { Color, Euler, Group, InstancedMesh, Matrix4, Mesh, Quaternion, Vector3, type Camera, type Material, type MeshBasicMaterial } from 'three';
import { STANCES, type Light, type Person, type Shot, type Stance, type StanceId, type Thing, type Track, type Who } from '../../data/scenes.ts';
import type { Look } from '../../data/survivors.ts';
import { hash2 } from '../../sim/world/noise.ts';
import { applyPose, restPose } from '../anim.ts';
import { beaconAt } from '../landmarks.ts';
import { Figure } from '../models/people.ts';
import { block } from '../prepare.ts';
import { WATER_Y } from '../terrain.ts';
import { castPart, toLinear } from '../voxel.ts';
import { modelGeometry, outfitOfWho, whoGeometry } from './models.ts';
import { between, heading, isThere, numberAt, spotAt, walked } from './track.ts';

/** What a scene stands on: a made-up stage, or the map of the game around the player. */
export interface Floor {
  /** Height of the ground there, in metres, in the scene's own directions. */
  at(x: number, z: number): number;
}

export interface Paints {
  blocks: Material;
  /** A lamp with its glow. Each has a colour of its own. */
  lantern(): { lamp: Mesh; glow: Mesh };
}

const BONES = ['root', 'body', 'head', 'armL', 'armR', 'legL', 'legR'] as const;

/** Puts a figure from where it is now into what a scene says that it does. */
export function hold(f: Figure, poses: Track<StanceId>, t: number): void {
  const [a, b, k] = between(poses, t);
  const [from, to]: Stance[] = [STANCES[a], STANCES[b]];
  const root = f.bones[0]!;
  const free = root.position.y;
  root.position.y = (from!.up ?? free) + ((to!.up ?? free) - (from!.up ?? free)) * k;
  BONES.forEach((name, i) => {
    const part = i === 0 ? 'lean' : (name as Exclude<typeof name, 'root'>);
    const [x, y] = [from![part], to![part]];
    if (!x && !y) return;
    const { rotation: r } = f.bones[i]!;
    const was = [r.x, r.y, r.z];
    const at = (n: number) => (x ?? was)[n]! + ((y ?? was)[n]! - (x ?? was)[n]!) * k;
    r.set(at(0), at(1), at(2));
  });
}

interface Shown {
  group: Group;
  there(t: number): boolean;
}

/** How long a step up or down takes somebody who walks, in seconds, to each side of it. */
const STEP = 0.14;
/** How deep somebody stands in the water who walks through it. */
const WADES = 0.34;

/** Everybody and everything in one shot. All of it follows from the time alone, so a shot can begin anywhere in it and looks the same every time. */
export class Cast {
  readonly root = new Group();
  private readonly things = new Map<string, Shown & { def: Thing }>();
  private readonly people = new Map<string, Shown & { def: Person; figure: Figure; pose: ReturnType<typeof restPose>; load: Mesh | null }>();
  private readonly lamps: { def: Light; lamp: Mesh; glow: Mesh }[] = [];
  private readonly waves: InstancedMesh | null;
  /** Where the lamp is that lights up the ground, how far it reaches and how bright it is. */
  readonly light = { at: new Vector3(), radius: 0, color: new Color(), power: 0 };

  constructor(readonly shot: Shot, private readonly floor: Floor, paints: Paints, player: Look) {
    const mesh = (model: Parameters<typeof modelGeometry>[0]) => {
      const m = new Mesh(modelGeometry(model), paints.blocks);
      m.castShadow = m.receiveShadow = true;
      castPart(m);
      return m;
    };
    for (const def of shot.things ?? []) {
      const group = new Group();
      const model = mesh(def.model);
      // Flat, and it may stay in play, where every shadow is one more draw call.
      if (def.level !== undefined) model.castShadow = false;
      group.add(model);
      const place = def.level === undefined ? null : this.level(def, def.level);
      if (def.level !== undefined && !place) continue;
      this.things.set(def.id, { group, def: place ? { ...def, at: place } : def, there: (t) => isThere(def, t) });
      this.root.add(group);
    }
    const lookOf = (who: Who) => (who === 'player' ? player : who);
    for (const def of shot.people ?? []) {
      const who = lookOf(def.who);
      const outfit = outfitOfWho(who);
      const figure = new Figure(whoGeometry(who, def.asleep), paints.blocks, outfit);
      const group = new Group();
      group.add(figure.mesh);
      const load = def.carries ? mesh(def.carries) : null;
      if (load) group.add(load);
      this.people.set(def.id, { group, def, figure, load, pose: { ...restPose(), kept: typeof who === 'object' && 'kept' in who }, there: (t) => isThere(def, t) });
      (def.on ? this.things.get(def.on)!.group : this.root).add(group);
    }
    for (const def of shot.lamps ?? []) {
      const { lamp, glow } = paints.lantern();
      this.lamps.push({ def, lamp, glow });
      this.root.add(lamp, glow);
    }
    this.waves = null;
    if (shot.swell) {
      this.waves = new InstancedMesh(modelGeometry('wave'), paints.blocks, WAVES);
      this.waves.frustumCulled = false;
      this.waves.receiveShadow = true;
      this.root.add(this.waves);
    }
  }

  /** The nearest place to either side of the player that is even and dry. Ahead of them and behind is where they lie themselves. */
  private level({ at }: Thing, reach: number): Thing['at'] | null {
    spotAt(at, 0, spot);
    const [far, begin] = [Math.hypot(spot[0]!, spot[2]!), Math.atan2(spot[2]!, spot[0]!)];
    for (let i = 0; i < 48; i++) {
      const a = begin + ((i % 2 ? 1 : -1) * Math.ceil((i % 16) / 2) * Math.PI) / 8;
      const out = far + (i >> 4) * 0.6;
      const [x, z] = [Math.cos(a) * out, Math.sin(a) * out];
      if (Math.abs(x) < BESIDE) continue;
      const here = this.floor.at(x, z);
      if (here > WATER_Y && [-1, 0, 1].every((dx) => [-1, 0, 1].every((dz) => this.floor.at(x + dx * reach, z + dz * reach) === here))) return [x, spot[1]!, z];
    }
    return null;
  }

  /** Puts everything where it is at `t`. `clock` runs on over the shots, for all that only breathes or sways. */
  at(t: number, clock: number, camera: Camera): void {
    for (const { group, def, there } of this.things.values()) {
      group.visible = there(t);
      if (!group.visible) continue;
      const [x, up, z] = spotAt(def.at, t, spot) as [number, number, number];
      const floats = def.floats === undefined ? null : numberAt(def.floats, t);
      const beat = hash2(def.id.length, def.id.charCodeAt(0), 7) * 6;
      const bob = floats === null ? 0 : Math.sin(clock * 1.9 + beat) * floats;
      group.position.set(x, (floats === null ? this.floor.at(x, z) : Math.max(WATER_Y - DRAUGHT, this.floor.at(x, z) - DRAUGHT)) + up + bob, z);
      const [lean, side] = def.tip ? (spotAt(def.tip, t, tip) as [number, number]) : [0, 0];
      const sway = (floats ?? 0) * 0.5;
      group.rotation.set(lean + Math.sin(clock * 1.5 + beat) * sway, def.turn === undefined ? (heading(def.at, t) ?? 0) : numberAt(def.turn, t), side + Math.sin(clock * 1.2 + beat * 2) * sway, 'YXZ');
      group.scale.setScalar(def.size === undefined ? 1 : numberAt(def.size, t));
    }
    for (const o of this.people.values()) {
      o.group.visible = o.there(t);
      if (o.group.visible) this.move(o, t, clock);
    }
    if (this.waves) this.roll(this.waves, this.shot.swell!, clock);
    this.root.updateMatrixWorld(true);
    this.light.power = 0;
    for (const { def, lamp, glow } of this.lamps) {
      const on = def.on ? (this.things.get(def.on) ?? this.people.get(def.on))! : null;
      const power = def.power === 'beacon' ? beaconAt(t) : numberAt(def.power, t);
      lamp.visible = glow.visible = isThere(def, t) && (!on || on.group.visible) && (power > 0 || def.power === 'beacon');
      if (!lamp.visible) continue;
      spotAt(def.at, t, spot);
      lamp.position.set(spot[0]!, spot[1]!, spot[2]!);
      if (on) on.group.localToWorld(lamp.position);
      else {
        lamp.position.y += Math.max(WATER_Y, this.floor.at(spot[0]!, spot[2]!));
        this.root.localToWorld(lamp.position);
      }
      if (def.lights) {
        Object.assign(this.light, { radius: def.lights, power });
        this.light.at.copy(lamp.position);
        this.light.color.setHex(def.color);
      }
      this.root.worldToLocal(lamp.position);
      // As large as the glow asks for: those of the mast are half a metre, a lantern is a hand wide.
      lamp.scale.setScalar(def.size > 3 ? 1 : 0.3);
      camera.getWorldDirection(ahead);
      glow.position.copy(lamp.position).addScaledVector(ahead.applyQuaternion(turned.copy(this.root.quaternion).invert()), -1.4);
      glow.quaternion.copy(turned.multiply(camera.quaternion));
      glow.scale.setScalar(def.size);
      // It can be asked for before the picture is drawn.
      lamp.updateMatrixWorld();
      (lamp.material as MeshBasicMaterial).color.setHex(def.color).multiplyScalar(0.35 + 0.65 * power);
      (glow.material as MeshBasicMaterial).color.setHex(def.color).multiplyScalar(power * (def.power === 'beacon' ? GLOWS.beacon : GLOWS.lamp));
    }
  }

  private move({ group, def, figure, pose, load }: { group: Group; def: Person; figure: Figure; pose: ReturnType<typeof restPose>; load: Mesh | null }, t: number, clock: number): void {
    spotAt(def.path, t, spot);
    const [x, z] = [spot[0]!, spot[1]!];
    let floor = 0;
    if (!def.on) {
      const { afloat }: Stance = STANCES[between(def.pose ?? 'free', t)[0]];
      const here = (at: number) => {
        spotAt(def.path, at, spot);
        return Math.max(this.floor.at(spot[0]!, spot[1]!), afloat ? WATER_Y : WATER_Y - WADES);
      };
      floor = (here(t - STEP) + here(t) + here(t + STEP)) / 3;
    }
    group.position.set(x, floor + (def.up === undefined ? 0 : numberAt(def.up, t)), z);
    const goes = heading(def.path, t);
    const speed = (walked(def.path, t + 0.05) - walked(def.path, t - 0.05)) / 0.1;
    // Whoever looks somewhere turns the way that they walk as soon as they do.
    group.rotation.y = def.face !== undefined && (def.faces || speed < 0.2 || goes === null) ? numberAt(def.face, t) : (goes ?? 0);
    pose.speed = def.on ? 0 : speed;
    pose.stride = walked(def.path, t) * 2.9;
    pose.time = clock + hash2(def.id.length, 3, 9) * 5;
    applyPose(figure, pose);
    hold(figure, def.pose ?? 'free', t);
    if (!load) return;
    const [a, b, k] = between(def.pose ?? 'free', t);
    const there = (a === 'carries' ? 1 - k : 0) + (b === 'carries' ? k : 0);
    load.visible = there > 0.5;
    load.position.set(0, figure.bones[0]!.position.y + 0.12, 0.62);
  }

  /** Rollers come from the south, one after the other, and flatten out before the shore. */
  private roll(waves: InstancedMesh, { high, from, to, across }: NonNullable<Shot['swell']>, clock: number): void {
    const way = from - to;
    for (let i = 0; i < WAVES; i++) {
      const row = Math.floor(i / 3);
      const k = (row / (WAVES / 3) + clock * (3.4 / way)) % 1;
      const grown = Math.sin(Math.min(1, k * 3) * (Math.PI / 2)) * Math.min(1, (1 - k) * 4);
      const x = across + ((i % 3) - 1) * 9.5 + (hash2(row, i, 11) - 0.5) * 4;
      waves.setMatrixAt(i, m.compose(p.set(x, WATER_Y - 0.12, from - k * way), q.setFromEuler(e.set(0, Math.PI + (hash2(i, 5, 11) - 0.5) * 0.3, 0)), s.set(1, Math.max(0.01, high * grown), 1)));
    }
    waves.instanceMatrix.needsUpdate = true;
  }

  /** Where somebody, a thing or a lamp is that can be heard. Null if it is not there. */
  spotOf(id: string, out: Vector3): Vector3 | null {
    const o = this.people.get(id) ?? this.things.get(id);
    if (o) return o.group.visible ? out.setFromMatrixPosition(o.group.matrixWorld) : null;
    const lamp = this.lamps.find((l) => l.def.id === id)?.lamp;
    return lamp?.visible ? out.setFromMatrixPosition(lamp.matrixWorld) : null;
  }

  /** Takes everything away but these things. */
  strike(but: readonly string[] = []): void {
    for (const { figure, group } of this.people.values()) {
      group.removeFromParent();
      figure.dispose();
    }
    for (const [id, { group }] of this.things) if (!but.includes(id)) group.removeFromParent();
    for (const { lamp, glow } of this.lamps) {
      for (const o of [lamp, glow]) {
        o.removeFromParent();
        (o.material as Material).dispose();
      }
    }
    this.waves?.dispose();
    this.waves?.removeFromParent();
    if (!but.length) this.root.removeFromParent();
  }
}

const WAVES = 15;
/** So far to the side nothing touches somebody who lies there, in metres. */
const BESIDE = 1.35;
/** How deep a hull lies in the water, in metres. */
const DRAUGHT = 0.2;
const GLOWS = { beacon: 0.8, lamp: 0.55 };

/** The sheet of water that has brought somebody ashore, as it runs back: a plate on each half metre of ground, foam where it ends. */
export class Wash {
  readonly mesh: InstancedMesh;
  private readonly cells: { x: number; y: number; z: number; late: number }[] = [];

  constructor(floor: Floor, blocks: Material) {
    const here = floor.at(0, 0);
    for (let z = -REACH; z < REACH; z += CELL) {
      for (let x = -REACH; x < REACH; x += CELL) {
        const y = floor.at(x, z);
        // Not up a ledge, and the sea is there already.
        if (y > WATER_Y && y <= here && Math.hypot(x, z) < REACH) this.cells.push({ x, y, z, late: noiseOf(x, z) });
      }
    }
    this.mesh = new InstancedMesh(block(), blocks, Math.max(1, this.cells.length));
    this.mesh.frustumCulled = false;
    this.mesh.receiveShadow = true;
    this.mesh.setColorAt(0, tint.setHex(0xffffff));
  }

  at(edge: number, clock: number): void {
    let n = 0;
    for (const c of this.cells) {
      // How far it is behind the edge.
      const deep = c.z - edge - c.late;
      if (deep < 0) continue;
      const foam = deep < 0.4 || hash2(Math.round(c.x * 4), Math.round(c.z * 4) + Math.floor(clock * 1.5), 13) > 0.965;
      this.mesh.setMatrixAt(n, m.compose(p.set(c.x, c.y + 0.02, c.z), q.identity(), s.set(CELL + 0.01, 0.03, CELL + 0.01)));
      const [r, g, b] = toLinear(foam ? 0xdfeee8 : 0x6f9a92);
      this.mesh.setColorAt(n++, tint.setRGB(r, g, b));
    }
    this.mesh.count = n;
    this.mesh.visible = n > 0;
    this.mesh.instanceMatrix.needsUpdate = true;
    this.mesh.instanceColor!.needsUpdate = true;
  }
}
const REACH = 5.5;
const CELL = 0.25;
const noiseOf = (x: number, z: number) => Math.sin(x * 0.9 + 1.3 * Math.sin(z * 0.4)) * 0.45 + (hash2(Math.round(x * 4), Math.round(z * 4), 12) - 0.5) * 0.35;

const spot: number[] = [0, 0, 0];
const tip: number[] = [0, 0];
const ahead = new Vector3();
const turned = new Quaternion();
const m = new Matrix4();
const p = new Vector3();
const q = new Quaternion();
const s = new Vector3();
const e = new Euler();
const tint = new Color();
