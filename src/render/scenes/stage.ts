import { Group, Scene, Vector3, type Camera, type Material } from 'three';
import { TIME } from '../../data/light.ts';
import type { CaveId } from '../../data/places.ts';
import { SETS, type Burst, type PlotId, type Scene as Tale, type SceneSet, type SetId, type Shot } from '../../data/scenes.ts';
import type { Look } from '../../data/survivors.ts';
import type { Burst as Bits, Particles } from '../effects.ts';
import { flashes } from '../flashes.ts';
import { heightAt, SEA, type Area } from '../../sim/world/area.ts';
import { WATER_Y } from '../terrain.ts';
import { Cast, hold, Wash, type Floor, type Paints } from './cast.ts';
import { modelGeometry, whoGeometry } from './models.ts';
import type { Plot } from './plot.ts';
import { SetView } from './set.ts';
import { numberAt, spotAt } from './track.ts';

const BITS: Record<Burst['of'], Omit<Bits, 'n'>> = {
  spray: { speed: 2.6, up: 4.6, gravity: 9, life: 1.1, size: 0.15, colors: [0xe3efe9, 0xc4dcd6, 0x9cc4c0] },
  sand: { speed: 1.4, up: 1.6, gravity: 5, life: 0.6, size: 0.1, colors: [0xc9b78a, 0xa79c7e] },
  splinters: { speed: 3, up: 4.2, gravity: 9, life: 1.5, size: 0.17, colors: [0xeae6d8, 0xf07a2e, 0xc9a56e, 0x8a673d] },
  dust: { speed: 1.1, up: 1, gravity: 1.2, life: 0.8, size: 0.16, colors: [0xc9b78a, 0xa79c7e, 0x8a7a5a] },
};

/** What a stage needs of the engine: the same materials as the game, so that nothing new has to be built for the graphics chip. */
export interface House extends Paints {
  ground: Material;
  water: Material;
  bits: Particles;
}

/** Where on the map of the game a scene is played: the player's place, and which way the sea is from there, or whatever the shot has instead (`way`), in radians as a model turns. */
export interface Anchor {
  x: number;
  y: number;
  sea: number;
  floor(x: number, z: number): number;
}

/** Shows the shots of `data/scenes.ts`, on stages of its own or on the map of the game. It knows no scene by name. */
export class Stage {
  /** For the made-up stages. The engine lends it the sun and the rain while one of them is up. */
  readonly scene = new Scene();
  private readonly sets = new Map<SetId, SetView>();
  /** Pieces of the map of the game that are there for one scene. */
  private readonly plots = new Map<PlotId, Plot>();
  private readonly made = new Set<string>();
  private readonly ground = new Group();
  private grows: (k: number) => void = () => {};
  private up: SetId | PlotId | null = null;
  private cast: Cast | null = null;
  private wash: Wash | null = null;
  private last = 0;
  /** What the last scene has left lying on the map. */
  private left: Cast | null = null;

  constructor(private readonly house: House) {
    this.scene.add(this.ground);
  }

  /** Takes in a piece of the map for a scene that is about to come, in place of whatever was there for the last one. `tale` is its name. */
  lay(tale: string, id: PlotId, plot: Plot | null): void {
    this.clearPlots();
    for (const key of this.made) if (key.startsWith(tale)) this.made.delete(key);
    if (plot) this.plots.set(id, plot);
  }

  private clearPlots(): void {
    for (const p of this.plots.values()) p.rest();
    this.plots.clear();
  }

  private setOf(id: SetId | PlotId): SetView | Plot {
    if (!(id in SETS)) return this.plots.get(id as PlotId)!;
    return this.madeUp(id as SetId);
  }

  private madeUp(id: SetId): SetView {
    let s = this.sets.get(id);
    if (!s) this.sets.set(id, (s = new SetView(id)));
    return s;
  }

  /** What a scene needs is not the same for everybody if the survivor is in it. */
  keyOf({ id, shots }: Tale, player: Look): string {
    return shots.some((o) => o.people?.some((p) => p.who === 'player')) ? `${id} ${JSON.stringify(player)}` : id;
  }

  /** All models of a scene, one short piece of work at a time. */
  pieces(tale: Tale, player: Look): (() => void)[] {
    const { shots } = tale;
    const sets = [...new Set(shots.map((o) => o.set))].filter((id) => id !== 'world');
    const models = [...new Set(shots.flatMap((o) => [...(o.things ?? []).map((t) => t.model), ...(o.people ?? []).flatMap((p) => p.carries ?? []), ...(o.swell ? ['wave' as const] : [])]))];
    return [
      ...sets.flatMap((id) => this.setOf(id).pieces()),
      ...models.map((id) => () => void modelGeometry(id)),
      ...shots.flatMap((o) => o.people ?? []).map(({ who, asleep }) => () => void whoGeometry(who === 'player' ? player : who, asleep)),
      () => void this.made.add(this.keyOf(tale, player)),
    ];
  }

  /** Whether all of a scene is made, so that it can be played without a stutter. */
  has(tale: Tale, player: Look): boolean {
    return this.made.has(this.keyOf(tale, player));
  }

  /** Sets a shot up if it is not there yet, and puts everything in it where it is at `t`. `on` is the map of the game, for a shot that is played there. */
  play(shot: Shot, t: number, clock: number, camera: Camera, player: Look, on: { group: Group; anchor: Anchor } | null): void {
    if (this.cast?.shot !== shot) {
      this.enter(shot, player, on);
      this.last = t;
    }
    const cast = this.cast!;
    this.grows(shot.growth === undefined ? 0 : numberAt(shot.growth, t));
    cast.at(t, clock, camera);
    if (shot.wash !== undefined) this.wash?.at(numberAt(shot.wash, t), clock);
    for (const b of shot.bursts ?? []) {
      if (b.at <= this.last || b.at > t) continue;
      at.set(b.from[0], b.from[1] + Math.max(WATER_Y, this.floor!.at(b.from[0], b.from[2])), b.from[2]);
      cast.root.localToWorld(at);
      this.house.bits.burst(at.x, at.y, at.z, { ...BITS[b.of], n: b.n });
    }
    this.last = t;
  }
  private floor: Floor | null = null;

  private enter(shot: Shot, player: Look, on: { group: Group; anchor: Anchor } | null): void {
    this.leave();
    if (shot.set === 'world') {
      const { x, y, sea, floor } = on!.anchor;
      const [s, c] = [Math.sin(sea), Math.cos(sea)];
      this.floor = { at: (lx, lz) => floor(x + lx * c + lz * s, y - lx * s + lz * c) };
      this.cast = new Cast(shot, this.floor, this.house, player);
      this.cast.root.position.set(x, 0, y);
      this.cast.root.rotation.y = sea;
      if (shot.wash !== undefined) {
        this.wash = new Wash(this.floor, this.house.blocks);
        this.cast.root.add(this.wash.mesh);
      }
      on!.group.add(this.cast.root);
      return;
    }
    const set = this.setOf(shot.set);
    this.floor = { at: (x, z) => set.floor(x, z) };
    if (this.up !== shot.set) {
      this.clear();
      this.up = shot.set;
      this.grows = set.build(this.ground, this.house.ground, this.house.water, this.house.blocks).grows;
    }
    this.cast = new Cast(shot, this.floor, this.house, player);
    this.scene.add(this.cast.root);
  }

  /** The hour, the weather and how bright it is. Days do not go by for those who want less flashing, nor does a cloud come over them. */
  sky({ time = TIME.start, still, bright = 1, clouds = 0, rain = 0 }: Shot, t: number): { time: number; bright: number; clouds: number; rain: number } {
    const stands = still !== undefined && flashes.steady;
    const hour = stands ? still : numberAt(time, t);
    return { time: hour % TIME.day, bright: numberAt(bright, stands ? 0 : t), clouds: numberAt(clouds, stands ? 0 : t), rain: numberAt(rain, t) };
  }

  /** The cave that a shot is in, which has a light of its own at every hour. */
  caveOf({ set }: Shot): CaveId | undefined {
    if (set === 'world') return undefined;
    return set in SETS ? (SETS[set as SetId] as SceneSet).cave?.id : this.plots.get(set as PlotId)?.cave;
  }

  /** Where the camera looks, in the world. */
  aim({ camera }: Shot, t: number, out: Vector3): Vector3 {
    spotAt(camera.at, t, spot);
    out.set(spot[0]!, spot[1]!, spot[2]!);
    return out;
  }

  get light() {
    return this.cast!.light;
  }

  /** Puts the survivor of the game into what the shot says that they do. */
  readonly pose = hold;

  /** Where whatever is heard in the shot is to be seen. */
  spotOf(id: string, out: Vector3): Vector3 | null {
    const plot = this.up !== null && this.plots.get(this.up as PlotId);
    return this.cast?.spotOf(id, out) ?? (plot ? plot.spotOf(id, out) : null);
  }

  private clear(): void {
    for (const o of [...this.ground.children]) {
      o.removeFromParent();
      if ('isInstancedMesh' in o) (o as unknown as { dispose(): void }).dispose();
    }
    this.grows = () => {};
    this.up = null;
  }

  private leave(stays: readonly string[] = []): void {
    this.cast?.strike(stays);
    if (stays.length) {
      this.forget();
      this.left = this.cast;
    }
    this.cast = null;
    this.wash?.mesh.removeFromParent();
    // The plate is made for each wash, and does not go with it by itself.
    this.wash?.mesh.geometry.dispose();
    this.wash?.mesh.dispose();
    this.wash = null;
  }

  /** The scene is over. Everything it took of the graphics memory is given back, but for what it leaves on the map. */
  end(stays: readonly string[] = []): void {
    this.leave(stays);
    this.clear();
    this.house.bits.clear();
    for (const s of this.sets.values()) s.rest();
    this.clearPlots();
  }

  /** What is left on the map goes once nobody can see it. */
  tidy(x: number, y: number): void {
    const o = this.left?.root.position;
    if (o && Math.hypot(o.x - x, o.z - y) > GONE) this.forget();
  }

  /** Another game, or another survivor. */
  forget(): void {
    this.left?.root.removeFromParent();
    this.left = null;
  }

  /** Nothing of a scene that has not begun is wanted any more. */
  drop(): void {
    this.clearPlots();
  }
}

/** Which way the nearest water is, in radians as a model turns. South if there is none. */
export function seaward(a: Area, x: number, y: number): number {
  let [near, turn] = [Infinity, 0];
  const [tx, ty] = [Math.floor(x), Math.floor(y)];
  for (let dy = -SHORE; dy <= SHORE; dy++) {
    for (let dx = -SHORE; dx <= SHORE; dx++) {
      if (heightAt(a, tx + dx, ty + dy) >= SEA) continue;
      const far = Math.hypot(tx + dx + 0.5 - x, ty + dy + 0.5 - y);
      if (far < near) [near, turn] = [far, Math.atan2(tx + dx + 0.5 - x, ty + dy + 0.5 - y)];
    }
  }
  return turn;
}
/** No survivor comes ashore farther from the sea than this, in metres. */
const SHORE = 12;

/** Well outside the picture, in metres. */
const GONE = 24;
const spot: number[] = [0, 0, 0];
const at = new Vector3();
