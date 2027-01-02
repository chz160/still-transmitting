import { Matrix4, type BufferGeometry } from 'three';
import { RUIN } from '../data/ruins.ts';
import type { Sim } from '../sim/sim.ts';
import type { Fallen } from '../sim/types.ts';
import { heightAt, isWater, solidGround } from '../sim/world/area.ts';
import { hash2 } from '../sim/world/noise.ts';
import { groundY } from './actors.ts';
import type { Outlined } from './marker.ts';
import { lostPackGeometry, openedPackGeometry } from './models/caves.ts';
import { journalGeometry, markerGeometry, shroudGeometry, sproutGeometry, SPROUTS } from './models/ruins.ts';
import { once } from './models/once.ts';
import type { Part } from './voxel.ts';
import { lieY } from './sunk.ts';

const packGeometry = () => once('lost pack', lostPackGeometry);
const openedGeometry = () => once('opened pack', openedPackGeometry);

/** Where the dead lie from the middle of their place, so that their bag is beside them and not on top: a quarter turn and an offset for each side, the free one first that is found. */
const SIDES = [[0, 0, -0.85], [0, 0, 0.85], [1, -0.85, 0], [1, 0.85, 0]] as const;
/** Things that have grown in each ruin, at most. */
const GROWN = 16;

/** Makes each of these models, one at a time. */
export const allRemainModels: readonly (() => void)[] = [
  packGeometry, openedGeometry, shroudGeometry, journalGeometry, markerGeometry, ...Array.from({ length: SPROUTS }, (_, i) => () => sproutGeometry(i)),
].map((make) => () => void make());

/**
 * Everything that lies there because somebody has died: bags, the dead themselves, their journals, grave markers, and what has grown in a ruin. Nothing of it ever moves by itself, so
 * `StructuresView` draws it in one mesh together with the pieces of the ruins and those that are damaged: five ruins cost no more draw calls than one broken wall.
 */
export class Remains {
  private bags = new Map<number, Outlined>();
  private journals = new Map<number, Outlined>();

  /** A number that changes when anything of this does. Asked in every frame, so it leaves nothing to clean up. */
  sum({ state: { fallen, packs } }: Sim): number {
    let n = packs.length * 31 + fallen.length;
    const add = (v: number) => (n = (Math.imul(n, 0x01000193) ^ Math.round(v * 64)) | 0);
    const place = (o: { x: number; y: number }) => {
      add(o.x);
      add(o.y);
    };
    for (const k of packs) {
      add(k.opened ? -k.id : k.id);
      place(k);
    }
    for (const f of fallen) {
      add(f.left === 'grave' ? -f.nth : f.nth);
      place(f);
      place(f.journal);
    }
    return n;
  }

  /** What there is to draw. `near` says whether a place can come into the picture before this is asked again. */
  parts(sim: Sim, near: (x: number, y: number) => boolean): Part[] {
    const { area, state } = sim;
    const out: Part[] = [];
    const put = (geometry: BufferGeometry, x: number, y: number, quarters: number): Outlined => {
      const at = { x, y: lieY(area, x, y), z: y };
      out.push({ geometry, ...at, quarters, casts: true });
      return { geometry, matrix: new Matrix4().makeRotationY((-quarters * Math.PI) / 2).setPosition(at.x, at.y, at.z) };
    };
    this.bags.clear();
    this.journals.clear();
    for (const k of state.packs) if (k.area === area.id && near(k.x, k.y)) this.bags.set(k.id, put(k.opened ? openedGeometry() : packGeometry(), k.x, k.y, k.id));
    for (const f of state.fallen) {
      if (f.area === area.id && near(f.x, f.y)) {
        const [quarters, dx, dy] = SIDES.find(([, dx, dy]) => this.isFree(sim, f, f.x + dx, f.y + dy)) ?? [0, 0, 0];
        put(shroudGeometry(), f.x + dx, f.y + dy, quarters);
      }
      const { journal: j } = f;
      if (j.area !== area.id || !near(j.x, j.y)) continue;
      // The marker stands behind the book, on the side away from where the camera begins.
      if (f.left === 'grave') put(markerGeometry(), j.x - 0.3, j.y - 0.6, 0);
      this.journals.set(f.nth, put(journalGeometry(), j.x, j.y, 0));
    }
    for (const f of state.fallen) if (f.left === 'ruin' && f.home?.area === area.id && near(f.home.x, f.home.y)) this.grown(sim, f, out);
    return out;
  }

  /** Level ground with nothing on it. */
  private isFree(sim: Sim, f: Fallen, x: number, y: number): boolean {
    const { area } = sim;
    const [tx, ty] = [Math.floor(x), Math.floor(y)];
    if (solidGround(area, tx, ty) || heightAt(area, tx, ty) !== heightAt(area, Math.floor(f.x), Math.floor(f.y)) || sim.base.at(area, ty * area.w + tx)) return false;
    return sim.state.fallen.every((o) => o.journal.area !== area.id || Math.hypot(o.journal.x - x, o.journal.y - y) > 0.8);
  }

  /** The same for the same ruin, except where something stands. */
  private grown(sim: Sim, f: Fallen, out: Part[]): void {
    const { area } = sim;
    const { x: mx, y: my, r } = f.home!;
    for (let i = 0; i < GROWN; i++) {
      const way = hash2(i, f.nth, 51) * Math.PI * 2;
      const far = Math.sqrt(hash2(i, f.nth, 52)) * Math.min(r + 1, 7);
      const [x, y] = [Math.floor(mx + Math.cos(way) * far) + 0.5, Math.floor(my + Math.sin(way) * far) + 0.5];
      const t = Math.floor(y) * area.w + Math.floor(x);
      if (solidGround(area, Math.floor(x), Math.floor(y)) || isWater(area.ground[t]!) || sim.base.at(area, t) || sim.nodeOn(area, t) !== null) continue;
      const lies = [...sim.state.packs, ...sim.state.fallen, ...sim.state.fallen.map((o) => o.journal)];
      if (lies.some((o) => o.area === area.id && Math.hypot(o.x - x, o.y - y) < RUIN.apart)) continue;
      out.push({ geometry: sproutGeometry(i % SPROUTS), x, y: groundY(area, x, y), z: y, quarters: i, casts: false });
    }
  }

  /** The bag as it is drawn, to put a line around it. */
  modelOf(id: number): Outlined | null {
    return this.bags.get(id) ?? null;
  }

  /** The same for the journal of the survivor with this number. */
  journalOf(nth: number): Outlined | null {
    return this.journals.get(nth) ?? null;
  }
}
