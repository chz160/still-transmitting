import { Group, InstancedMesh, Matrix4, Mesh, Vector3, type BufferGeometry, type Material } from 'three';
import { END, END_OF_FIRE } from '../../data/endScene.ts';
import { ITEMS } from '../../data/items.ts';
import type { Sim } from '../../sim/sim.ts';
import { middleOf } from '../../sim/systems/structures.ts';
import type { Point } from '../../sim/path.ts';
import type { Drop, Structure } from '../../sim/types.ts';
import { heightAt, type Area } from '../../sim/world/area.ts';
import { toPlace } from '../../sim/world/island.ts';
import { COVER_REACH, wayToCamera, type Bulk } from '../cover.ts';
import { ELEVATION } from '../direction.ts';
import { LANDMARK_BLOCK, landmarkGeometry, landmarkModel } from '../models/landmarks.ts';
import { sproutGeometry, SPROUTS } from '../models/ruins.ts';
import { flameGeometry, structureGeometry } from '../models/structures.ts';
import { once } from '../models/once.ts';
import { dropGeometry, dropTurn } from '../models/tools.ts';
import { allRemainModels, Remains } from '../remains.ts';
import { PropsView } from '../props.ts';
import { dressOf } from '../structures.ts';
import { CHUNK, meshChunk } from '../terrain.ts';
import { castPart, mergeUpright, type Part } from '../voxel.ts';

const { decay } = END;

/** What becomes of a piece while the days go by. */
interface Fate {
  s: Structure;
  /** The part of the days at which it begins to change. Null for what stays as it is. */
  at: number | null;
  /** Whether it comes down, or is there afterwards as a ruin. */
  falls: boolean;
}

/** When everything that will not stay as it is goes: spread evenly over the days, in an order that has nothing to do with where it stands. */
export function fatesOf(before: Sim, after: Sim, area: Area): Fate[] {
  const later = new Map(after.state.structures.map((s) => [s.id, s]));
  const here = before.state.structures.filter((s) => s.area === area.id);
  const stays = (s: Structure) => {
    const then = later.get(s.id);
    // A gate may have turned to what is left beside it.
    return then !== undefined && then.rot === s.rot && dressOf(after, then).code === dressOf(before, s).code;
  };
  const order = (s: Structure) => Math.imul(s.id ^ 0x5bd1, 0x9e3779b1) >>> 0;
  const go = here.filter((s) => !stays(s)).sort((a, b) => order(a) - order(b));
  return [
    ...here.filter(stays).map((s) => ({ s, at: null, falls: false })),
    ...go.map((s, i) => ({ s, at: decay.from + ((decay.to - decay.from) * (i + 0.5)) / go.length, falls: !later.has(s.id) })),
  ];
}

/** Where a tile of a piece, a body or a book can be covered: this far from its middle, and this high above the ground, in metres. */
const LOW = { side: 0.45, up: 0.15 };
/** So far beside the place where somebody fell lies what is left of them. */
const BODY = 0.85;
/** And a piece that stands there, above its middle. */
const HIGH = 0.9;
const lowOn = (x: number, y: number, z: number, side: number = LOW.side): Vector3[] => [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]].map(([dx, dz]) => new Vector3(x + dx! * side, y + LOW.up, z + dz! * side));

/** Ruins and graves are looked at from where the camera stands in play, unless a slope or a landmark covers more of them than this from there. */
const COVERED = 0.3;
/**
 * Where the camera has to stand so that what is within `round` metres can be seen: where it stands in play, or a quarter or a half turn from there. In play the ground opens in front of the
 * player, but in this picture there is nobody. Trees do not count, because those in the way are left out (`plant`).
 */
export function viewOf(sim: Sim, area: Area, middle: Point, round: number, turn: number): number {
  const pieces = sim.state.structures.filter((s) => s.area === area.id).map(middleOf).filter((o) => Math.hypot(o.x - middle.x, o.y - middle.y) < round);
  // Without a camp it is about what lies there: the body and the book, each beside the middle.
  const spots = pieces.length ? pieces.map(({ x, y }) => new Vector3(x, heightAt(area, Math.floor(x), Math.floor(y)) / 2 + LOW.up, y)) : lowOn(middle.x, heightAt(area, Math.floor(middle.x), Math.floor(middle.y)) / 2, middle.y, BODY);
  const bulks = area.places.filter((p) => toPlace(p, middle.x, middle.y) < COVER_REACH + round)
    .map((p): Bulk => ({ x: p.x - p.half.x, y: heightAt(area, Math.floor(p.x), Math.floor(p.y)) / 2, z: p.y - p.half.y, block: LANDMARK_BLOCK, vox: landmarkModel(p.id).vox }));
  let [best, least] = [turn, Infinity];
  for (const quarters of [0, 1, -1, 2]) {
    const to = turn + (quarters * Math.PI) / 2;
    const covered = spots.filter(({ x, y, z }) => wayToCamera(x, y, z, to).buried(area, bulks)).length / spots.length;
    if (covered <= COVERED) return to;
    if (covered < least) [best, least] = [to, covered];
  }
  return best;
}

/** One model in one place, and how much of it there is after a part of the days: null if none. */
interface Item {
  matrix: Matrix4;
  /** Writes how it stands into `m`. False if it is not there. */
  at(k: number, m: Matrix4): boolean;
}

const softly = (k: number) => k * k * (3 - 2 * k);
const part = (k: number, from: number, long: number) => Math.max(0, Math.min(1, (k - from) / long));
const still = (matrix: Matrix4): Item => ({ matrix, at: (_, m) => (m.copy(matrix), true) });
/** As large as `grown` says, from nothing at 0 to itself at 1. */
const sized = (matrix: Matrix4, grown: (k: number) => number): Item => ({
  matrix,
  at: (k, m) => {
    const t = softly(grown(k));
    m.copy(matrix).scale(size.setScalar(t));
    return t > 0;
  },
});
/** What was in a box is seen in this last part of its fall, when it is no higher than what lies in it. */
const COMES_OUT = 0.4;

/** The most of the picture that a phone shows of a plot, in metres at the zoom of play, to each side and up and down. The widest phones are 2.4 times as wide as high. */
const HALF = { w: 12.8, h: 5.8 };
/** No ground there is so much higher than the middle that it reaches into the picture from farther outside, in metres on the screen. */
const HIGHER = 5;

/**
 * A piece of the map of the game, wherever the player is, with what stands on it: the ground, what grows there, the landmarks, everything built, what lies loose and what the dead have left. All of it is taken
 * from the game itself, once as it is (`before`) and once as it will be when somebody else has come ashore (`after`, `ending.ts`). `grows` leads from the one to the other.
 *
 * Its places count from its middle. It is made in pieces like a made-up stage (`SetView`), and nothing of it is left after the scene.
 */
export class Plot {
  private readonly root = new Group();
  private readonly ground: ReturnType<typeof meshChunk>[] = [];
  private readonly props: PropsView;
  private readonly shown: { mesh: InstancedMesh; items: Item[] }[] = [];
  private readonly spots = new Map<string, Vector3>();
  private fires: Mesh | null = null;
  /** The loose things that lie there all the time, in one mesh: somebody may have thrown down a whole bag. */
  private lying: Mesh | null = null;
  /** What has to be seen: the places on the camp and on what the dead leave there where something could cover them. */
  private readonly wanted: Vector3[] = [];
  private gone = false;

  constructor(private readonly before: Sim, private readonly after: { pieces: readonly (() => void)[]; get(): Sim }, private readonly middle: Point, /** How far around it lies all that the picture is about. */ private readonly round: number, private readonly near: number, private readonly turn: number, private readonly blocks: Material, decor: number) {
    this.root.position.set(-middle.x, 0, -middle.y);
    this.props = new PropsView(blocks);
    this.props.density = decor;
    this.root.add(this.props.group);
    this.early = this.models().map(this.unlessGone);
    this.late = [...after.pieces, () => this.stand(), () => this.plant()].map(this.unlessGone);
  }

  private get area(): Area {
    return this.before.area;
  }

  get cave() {
    return this.area.cave?.id;
  }

  private get half() {
    return { w: HALF.w / this.near, h: HALF.h / this.near };
  }
  /** From the middle to the corner of the picture, on the ground. */
  private get reach(): number {
    return Math.hypot(this.half.w, this.half.h / Math.sin(ELEVATION));
  }

  /** The chunks of which anything is in the picture. */
  private chunks(): [number, number][] {
    const { area, half, middle, reach, turn } = this;
    const out: [number, number][] = [];
    const [s, c] = [Math.sin(turn), Math.cos(turn)];
    const slack = CHUNK * Math.SQRT1_2;
    for (let cy = Math.max(0, Math.floor((middle.y - reach) / CHUNK)); cy < Math.min(area.h, middle.y + reach) / CHUNK; cy++) {
      for (let cx = Math.max(0, Math.floor((middle.x - reach) / CHUNK)); cx < Math.min(area.w, middle.x + reach) / CHUNK; cx++) {
        const [dx, dz] = [(cx + 0.5) * CHUNK - middle.x, (cy + 0.5) * CHUNK - middle.y];
        if (Math.abs(dx * c - dz * s) < half.w + slack && Math.abs(dx * s + dz * c) * Math.sin(ELEVATION) < half.h + slack * Math.sin(ELEVATION) + HIGHER) out.push([cx, cy]);
      }
    }
    return out;
  }

  /** All that has to be made for it, one short piece of work at a time. Always the same ones, so that the queue knows which are done. Those that nobody wants any more do nothing. */
  pieces(): (() => void)[] {
    return [...this.early, ...this.late];
  }

  /** Those that are short enough to be made while the game is still to be seen. The others take longer than a picture may, and wait for the dark in which the scene begins. */
  readonly early: (() => void)[];
  private readonly late: (() => void)[];

  private unlessGone = (make: () => void) => () => {
    if (!this.gone) make();
  };

  private models(): (() => void)[] {
    const { area, before, middle, reach } = this;
    const near = before.state.structures.filter((s) => s.area === area.id);
    const looks = new Map<number, () => void>();
    for (const s of near) {
      // As it is, and as the ruin that it may be. Which of them come down is not known yet.
      for (const o of [s, ...(s.done && s.ruin === undefined ? [{ ...s, ruin: 1 }, ...(s.box ? [{ ...s, ruin: 1, box: [] }] : [])] : [])]) {
        const { code, look } = dressOf(before, o);
        looks.set(code, () => void structureGeometry(look));
      }
    }
    return [
      ...this.chunks().map(([cx, cy]) => () => void this.ground.push(meshChunk(area, cx, cy))),
      ...this.props.models(before, area, middle.x, middle.y, reach),
      ...this.places.map((p) => () => void landmarkGeometry(p.id)),
      ...looks.values(),
      ...allRemainModels,
      // What it takes to finish may fall out of a box.
      ...[...new Set([...before.state.drops.filter((d) => d.area === area.id), ...near.flatMap((s) => s.box ?? []).filter((o) => ITEMS[o.item].required)].map((o) => o.item))].map((item) => () => void dropGeometry(item)),
    ];
  }

  private get places() {
    return this.area.places.filter((p) => toPlace(p, this.middle.x, this.middle.y) < this.reach);
  }

  /** The ground at a place, counted from the middle, in metres. */
  floor(x: number, z: number): number {
    const { area, middle } = this;
    return heightAt(area, Math.floor(middle.x + x), Math.floor(middle.y + z)) / 2;
  }

  /** Puts up everything that is built and everything that lies there, as it is and as it will be. */
  private stand(): void {
    const { area, before, middle, reach } = this;
    const after = this.after.get();
    const all = new Map<BufferGeometry, Item[]>();
    const put = (g: BufferGeometry, item: Item) => void (all.get(g) ?? all.set(g, []).get(g)!).push(item);
    const near = (x: number, y: number) => Math.hypot(x - middle.x, y - middle.y) < reach;
    const inside = (x: number, y: number) => Math.hypot(x - middle.x, y - middle.y) < this.round;
    const later = new Map(after.state.structures.map((s) => [s.id, s]));
    const freed = new Map<number, number>();
    const flames: Matrix4[] = [];

    for (const { s, at, falls } of fatesOf(before, after, area)) {
      const { x, y } = middleOf(s);
      if (!near(x, y)) continue;
      for (const t of inside(x, y) ? tilesOf(before, area, s) : []) {
        const [tx, tz] = [(t % area.w) + 0.5, Math.floor(t / area.w) + 0.5];
        const floor = heightAt(area, s.x, s.y) / 2;
        this.wanted.push(...lowOn(tx, floor, tz), new Vector3(tx, floor + HIGH, tz));
      }
      const now = dressOf(before, s);
      const matrix = standing(area, s, now.lean);
      if (now.burns) flames.push(new Matrix4().makeScale(1.05, 1.05, 1.05).setPosition(x, heightAt(area, s.x, s.y) / 2 + (s.kind === 'standingTorch' ? 1.6 : 0.2), y));
      this.spots.set(`piece ${s.id}`, new Vector3(x - middle.x, heightAt(area, s.x, s.y) / 2 + 0.5, y - middle.y));
      if (at === null) {
        put(structureGeometry(now.look), still(matrix));
        continue;
      }
      const end = at + (falls ? decay.falls : decay.overgrows);
      for (const t of tilesOf(before, area, s)) freed.set(t, end);
      if (falls) {
        // It leans, gives way and is gone, and the ground closes over it.
        const [lx, lz] = [Math.cos(s.id * 2.4) * 0.6, Math.sin(s.id * 2.4) * 0.6];
        put(structureGeometry(now.look), {
          matrix,
          at: (k, m) => {
            const t = part(k, at, decay.falls);
            if (t >= 1) return false;
            m.copy(matrix);
            m.elements[4]! += lx * t;
            m.elements[6]! += lz * t;
            m.elements[5]! *= 1 - Math.max(0, t - 0.3) / 0.7;
            return true;
          },
        });
        continue;
      }
      const left = later.get(s.id)!;
      const then = dressOf(after, left);
      const ruin = standing(area, left, then.lean);
      // The green climbs up in it from the ground, while it bends to where it will stay. What it does not reach breaks off at the end.
      put(structureGeometry(now.look), {
        matrix,
        at: (k, m) => {
          const t = part(k, at, decay.overgrows);
          if (t >= 1) return false;
          m.copy(matrix);
          m.elements[4]! += (then.lean[0] - now.lean[0]) * t;
          m.elements[6]! += (then.lean[1] - now.lean[1]) * t;
          m.elements[5]! *= 1 - Math.max(0, t - 0.75) / 0.25;
          return true;
        },
      });
      put(structureGeometry(then.look), {
        matrix: ruin,
        at: (k, m) => {
          const t = softly(part(k, at, decay.overgrows * 0.8));
          if (t <= 0) return false;
          m.copy(ruin);
          m.elements[5]! *= t;
          // A hair wider than what it takes the place of, or the two would flicker in each other.
          for (const i of t < 1 ? [0, 2, 8, 10] : []) m.elements[i]! *= 1.02;
          return true;
        },
      });
    }

    const was = new Set(new Remains().parts(before, near).map(nameOf));
    const green = new Set(Array.from({ length: SPROUTS }, (_, i) => sproutGeometry(i)));
    // On another map than the one that the next one comes to nothing can be said about it.
    for (const p of after.area === area ? new Remains().parts(after, near) : []) {
      const matrix = new Matrix4().makeRotationY((-p.quarters * Math.PI) / 2).setPosition(p.x, p.y, p.z);
      if (!green.has(p.geometry) && inside(p.x, p.z)) this.wanted.push(...lowOn(p.x, p.y, p.z));
      if (was.has(nameOf(p))) {
        put(p.geometry, still(matrix));
        continue;
      }
      // Nothing lies or grows in what still stands there.
      const free = freed.get(Math.floor(p.z) * area.w + Math.floor(p.x)) ?? 0;
      if (!green.has(p.geometry)) {
        put(p.geometry, { matrix, at: (k, m) => (m.copy(matrix), k >= free) });
        continue;
      }
      const from = Math.max(free, decay.from + ((Math.abs(p.x * 7.3 + p.z * 3.1) % 1) * (decay.to - decay.from)));
      put(p.geometry, sized(matrix, (k) => part(k, from, Math.min(decay.sprouts, 1 - from))));
    }

    const loose = (o: Sim) => o.state.drops.filter((d) => d.area === area.id && near(d.x, d.y));
    const wereThere = new Map(loose(before).map((d) => [d.id, d]));
    const lie: Part[] = [];
    for (const d of loose(after)) {
      const at = { x: d.x, y: heightAt(area, Math.floor(d.x), Math.floor(d.y)) / 2, z: d.y };
      if (inside(d.x, d.y)) this.wanted.push(...lowOn(at.x, at.y, at.z));
      if (wereThere.delete(d.id)) {
        lie.push({ geometry: dropGeometry(d.item), ...at, quarters: 0, turn: dropTurn(d.id), casts: true });
        continue;
      }
      // It comes out from under the box that it was in, while that gives way.
      const end = Math.max(freed.get(Math.floor(d.y) * area.w + Math.floor(d.x)) ?? 0, decay.from + decay.falls);
      put(dropGeometry(d.item), sized(layAt(area, d), (k) => part(k, end - decay.falls * COMES_OUT, decay.falls * COMES_OUT)));
    }
    // And whatever nobody could get at any more is back in its cave.
    for (const d of wereThere.values()) put(dropGeometry(d.item), sized(layAt(area, d), (k) => 1 - part(k, decay.to - decay.falls, decay.falls)));
    if (lie.length) {
      this.lying = new Mesh(mergeUpright(lie), this.blocks);
      this.lying.name = 'loose';
      this.lying.castShadow = this.lying.receiveShadow = true;
      castPart(this.lying);
      this.root.add(this.lying);
    }

    for (const [g, items] of all) {
      const mesh = this.instances(g, items.length);
      castPart(mesh);
      this.shown.push({ mesh, items });
    }
    if (flames.length) {
      const mesh = this.instances(once('scene flame', flameGeometry), flames.length);
      flames.forEach((o, i) => mesh.setMatrixAt(i, o));
      this.fires = mesh;
    }
    for (const p of this.places) {
      const mesh = new Mesh(landmarkGeometry(p.id), this.blocks);
      mesh.position.set(p.x, heightAt(area, Math.floor(p.x), Math.floor(p.y)) / 2, p.y);
      mesh.castShadow = mesh.receiveShadow = true;
      castPart(mesh);
      this.root.add(mesh);
    }
  }

  private instances(g: BufferGeometry, n: number): InstancedMesh {
    const mesh = new InstancedMesh(g, this.blocks, n);
    mesh.frustumCulled = false;
    mesh.castShadow = mesh.receiveShadow = true;
    this.root.add(mesh);
    return mesh;
  }

  /**
   * What grows there, all of it at once: the camera hardly moves. Trees between the camera and the camp are left out. In play they open in front of the player, but a hole as large as a camp
   * would cut its own walls open too, and in a wood nothing would be seen of a grave or a single fire.
   */
  private plant(): void {
    const { area, before, half, middle, reach, turn } = this;
    this.props.refill(before, area, middle.x, middle.y, reach);
    const ways = this.wanted.map(({ x, y, z }) => wayToCamera(x, y, z, turn));
    this.props.leaveOut((tree) => ways.some((o) => o.crosses(tree)));
    this.props.cull({ x: middle.x, y: this.floor(0, 0), z: middle.y, yaw: turn, halfW: half.w + 3, halfH: half.h + 3, leanX: 0, leanZ: 0 });
  }

  /** Puts it all into `group`. What `grows` returns takes how much of the days has gone by, 0 to 1. */
  build(group: Group, ground: Material, water: Material): { grows(k: number): void } {
    for (const c of this.ground) {
      const land = new Mesh(c.ground, ground);
      land.castShadow = land.receiveShadow = true;
      castPart(land);
      this.root.add(land);
      if (!c.water) continue;
      const sea = new Mesh(c.water, water);
      sea.renderOrder = 1;
      this.root.add(sea);
    }
    group.add(this.root);
    let last = -1;
    return {
      grows: (k) => {
        if (k === last) return;
        last = k;
        this.show(k);
      },
    };
  }

  private show(k: number): void {
    for (const { mesh, items } of this.shown) {
      let n = 0;
      for (const o of items) if (o.at(k, m4)) mesh.setMatrixAt(n++, m4);
      mesh.count = n;
      mesh.visible = n > 0;
      mesh.instanceMatrix.needsUpdate = true;
    }
    if (this.fires) this.fires.visible = k < END_OF_FIRE;
  }

  /** Where a piece stands or stood that can be heard, counted from the middle. */
  spotOf(id: string, out: Vector3): Vector3 | null {
    const at = this.spots.get(id);
    return at ? out.copy(at) : null;
  }

  /** The scene is over. Its room in the graphics memory is given back, and whatever is still to be made is not made any more. */
  rest(): void {
    this.gone = true;
    this.root.traverse((o) => o instanceof InstancedMesh && o.dispose());
    this.lying?.geometry.dispose();
    for (const c of this.ground) for (const g of [c.ground, c.water]) g?.dispose();
    this.root.removeFromParent();
    this.root.clear();
  }
}

const nameOf = (p: Part) => `${p.geometry.id} ${p.x} ${p.z}`;

const layAt = (area: Area, { id, x, y }: Drop): Matrix4 => new Matrix4().makeRotationY(dropTurn(id)).setPosition(x, heightAt(area, Math.floor(x), Math.floor(y)) / 2, y);

function standing(area: Area, s: Structure, lean: readonly [number, number]): Matrix4 {
  const { x, y } = middleOf(s);
  const m = new Matrix4().makeRotationY((-s.rot * Math.PI) / 2).setPosition(x, heightAt(area, s.x, s.y) / 2, y);
  m.elements[4] = lean[0];
  m.elements[6] = lean[1];
  return m;
}

function* tilesOf(sim: Sim, area: Area, s: Structure): Generator<number> {
  for (let y = s.y; y < s.y + 3; y++) for (let x = s.x; x < s.x + 3; x++) if (sim.base.at(area, y * area.w + x)?.id === s.id) yield y * area.w + x;
}

const m4 = new Matrix4();
const size = new Vector3();
