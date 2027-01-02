import { BOT, SCREEN } from '../data/bot.ts';
import { TIME } from '../data/light.ts';
import { NODES, type NodeKind } from '../data/nodes.ts';
import type { PlaceId } from '../data/places.ts';
import { BUILD } from '../data/structures.ts';
import { HARVEST, TICK_RATE } from '../data/tuning.ts';
import { Paths, type Point } from '../sim/path.ts';
import type { Sim } from '../sim/sim.ts';
import { darkness } from '../sim/systems/time.ts';
import { gapTo, isRuin, middleOf } from '../sim/systems/structures.ts';
import type { Drop, Structure } from '../sim/types.ts';
import { groundsNow } from '../sim/systems/water.ts';
import { G, isWater, type Area } from '../sim/world/area.ts';
import { exposed, isBeast, onScreen, piecesNow, visible, type View } from './view.ts';

export interface KnownNode extends Point {
  tile: number;
  kind: NodeKind;
  /** When it was seen to be gone. */
  gone?: number;
}

/** How far it is on foot to each known tile, in steps. */
export interface Flood {
  dist: Uint16Array;
  /** The tiles that can be walked to, nearest first. */
  order: Int32Array;
  n: number;
}
export const FAR = 0xffff;
/** How many steps more it would go to keep out of some kinds of ground. */
const COSTS: Partial<Record<number, number>> = { [G.shallow]: 1.2, [G.chill]: 9, [G.pores]: 0.8 };

/** What the bot remembers of one map: the ground that was in the picture and what stood on it. Nothing gets in that was not seen. */
export class Memory {
  readonly known: Uint8Array;
  readonly nodes = new Map<number, KnownNode>();
  /** Fresh water, by tile. */
  readonly fresh = new Set<number>();
  /** The mouths of caves that it has seen. */
  readonly mouths = new Map<PlaceId, Point>();
  /** Places that turned out to be no good, and until when. */
  private bad = new Map<string, number>();
  private last = -Infinity;
  /** What was built, by id: the piece itself while it is in the picture, and after that a copy of how it was last seen. */
  private built = new Map<number, { piece: Readonly<Structure>; inView: boolean }>();
  /** Boxes in ruins that it has looked into. */
  private readonly opened = new Set<number>();
  /** Where boars were seen or heard last. `id` is 0 for one that it has only heard. */
  private beasts: (Point & { id: number; at: number })[] = [];
  /** Tiles that it has seen, for whoever asks if it still learns something. */
  seen = 0;
  /** Its own, so that asking for a way leaves no trace in the game. */
  private paths: Paths;

  constructor(private sim: Sim, readonly area: Area) {
    this.known = new Uint8Array(area.w * area.h);
    this.paths = new Paths(sim);
  }

  /** What it has put down itself. */
  readonly thrown = new Map<number, Readonly<Drop>>();

  /** After a game was loaded the same bot goes on in another `Sim`. */
  attach(sim: Sim): void {
    if (sim === this.sim) return;
    this.sim = sim;
    this.paths = new Paths(sim);
  }

  look(): void {
    const { sim, area: a } = this;
    this.lookAtPieces();
    const { tick, player: p } = sim.state;
    if (tick - this.last < BOT.look * TICK_RATE && tick >= this.last) return;
    this.last = tick;
    const r = Math.ceil(SCREEN.across + SCREEN.deep) * 0.75;
    for (const { id, mouth } of a.places) if (mouth && !this.mouths.has(id) && visible(sim, mouth.x, mouth.y)) this.mouths.set(id, mouth);
    const bright = darkness(sim) === 0 && sim.clearFor > r * 1.5;
    for (let y = Math.max(0, Math.floor(p.y - r)); y <= Math.min(a.h - 1, p.y + r); y++) {
      for (let x = Math.max(0, Math.floor(p.x - r)); x <= Math.min(a.w - 1, p.x + r); x++) {
        if (!onScreen(x + 0.5 - p.x, y + 0.5 - p.y) || !(bright || visible(sim, x + 0.5, y + 0.5))) continue;
        const tile = y * a.w + x;
        this.seen += 1 - this.known[tile]!;
        this.known[tile] = 1;
        if (a.fresh[tile]) this.fresh.add(tile);
        const i = a.nodeAt[tile]!;
        if (i < 0) continue;
        const was = this.nodes.get(tile);
        if (sim.nodeOn(a, tile)) {
          if (!was || was.gone !== undefined) this.nodes.set(tile, { tile, kind: a.nodes[i]!.kind, x: a.nodes[i]!.x, y: a.nodes[i]!.y });
        } else if (was && was.gone === undefined) was.gone = tick;
      }
    }
  }

  /** A boar is remembered for a while where it was last seen or heard, unless the place turns out to be empty. */
  lookForBoars({ animals, heard, tick }: View): void {
    const { sim } = this;
    const now = animals.filter((an) => isBeast(an.kind));
    // The same one, as far as one can tell.
    const same = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y) < BOT.berth;
    this.beasts = this.beasts.filter((b) => tick - b.at < BOT.minds * TICK_RATE && !now.some((an) => an.id === b.id || (!b.id && same(an, b))) && !exposed(sim, b));
    for (const { id, x, y } of now) this.beasts.push({ id, x, y, at: tick });
    for (const h of heard) {
      if (h.at !== tick || (h.what !== 'grunt' && h.what !== 'snort') || now.some((an) => same(an, h))) continue;
      this.beasts = [...this.beasts.filter((b) => !same(b, h)), { id: 0, x: h.x, y: h.y, at: tick }];
    }
  }
  /** Whoever has put something down knows where it is, until they come by and it is gone. */
  lookForThrown({ drops }: View): void {
    for (const [id, d] of this.thrown) if (visible(this.sim, d.x, d.y)) this.thrown.delete(id);
    for (const d of drops) if (d.shed) this.thrown.set(d.id, { ...d });
  }

  /** Where a boar may be, as far as the bot knows. */
  get boars(): readonly Point[] {
    return this.beasts;
  }

  /** In every tick, because what is in view may be used in the same one. */
  private lookAtPieces(): void {
    const { sim, built } = this;
    const now = new Map(piecesNow(sim).map((s) => [s.id, s]));
    for (const [id, s] of now) {
      const { x, y } = middleOf(s as Structure);
      if (visible(sim, x, y)) built.set(id, { piece: s, inView: true });
      else if (built.get(id)?.inView) built.set(id, { piece: structuredClone(s), inView: false });
      if (s.box && isRuin(s) && gapTo(s as Structure, sim.state.player) < BUILD.reach) this.opened.add(id);
    }
    for (const [id, was] of built) {
      if (now.has(id)) continue;
      const { x, y } = middleOf(was.piece as Structure);
      // That it is gone shows only to somebody who looks at the place.
      if (visible(sim, x, y)) built.delete(id);
      else was.inView = false;
    }
  }

  /** What stands about, as far as the bot knows, ruins too. What happens to a piece out of its sight, it learns when it comes back. */
  everything(): Readonly<Structure>[] {
    return [...this.built.values()].map((b) => b.piece);
  }
  /** What the one who is there has built, which is all that is of any use. */
  pieces(): Readonly<Structure>[] {
    return this.everything().filter((s) => !isRuin(s));
  }
  /** Boxes of which it knows what is in them. */
  boxes(): Readonly<Structure>[] {
    return this.everything().filter((s) => s.box && (!isRuin(s) || this.opened.has(s.id)));
  }

  /** What should be standing now, as far as the bot can tell. Everybody learns that things grow back. */
  *standing(): Generator<KnownNode> {
    const { tick } = this.sim.state;
    for (const n of this.nodes.values()) if (n.gone === undefined || tick - n.gone > NODES[n.kind].regrowDays * TIME.day * TICK_RATE) yield n;
  }

  avoid(what: string, seconds: number = BOT.avoid): void {
    this.bad.set(what, this.sim.state.tick + seconds * TICK_RATE);
  }
  avoided(what: string): boolean {
    return (this.bad.get(what) ?? -1) > this.sim.state.tick;
  }

  /** Takes nothing here for seen any more, but still knows what it has marked: plants, doors, mouths. */
  lookAgain(): void {
    this.known.fill(0);
    this.last = -Infinity;
  }
  isKnown(x: number, y: number): boolean {
    return this.known[Math.floor(y) * this.area.w + Math.floor(x)] === 1;
  }

  /** Known ground that can be walked on. */
  open(x: number, y: number): boolean {
    return this.isKnown(x, y) && this.paths.open(this.area, x, y, 'player');
  }

  isWater(tile: number): boolean {
    return isWater(this.area.ground[tile]!);
  }

  /** A way over known ground, or null. Wading is slow and cold, and a wide berth is made around `shun`, and a wider one around boars. */
  route(from: Point, to: Point, near: number, shun: readonly Point[] = [], boars: readonly Point[] = []): Point[] | null {
    if (near === 1) {
      // Beside it, but not on a bank that is too high to reach down from.
      const beside = [...this.beside(to.x, to.y)].map((t) => ({ x: (t % this.area.w) + 0.5, y: Math.floor(t / this.area.w) + 0.5 }));
      const d = (p: Point) => Math.hypot(p.x - from.x, p.y - from.y);
      for (const at of beside.sort((a, b) => d(a) - d(b)).slice(0, 2)) {
        const way = this.route(from, at, 0, shun, boars);
        if (way) return way;
      }
    }
    const { area: a, known } = this;
    const ground = groundsNow(this.sim, a);
    return this.paths.find(a, from, to, {
      near, who: 'player', limit: 14000,
      cost: (x, y) => {
        const tile = y * a.w + x;
        if (!known[tile]) return Infinity;
        let c = COSTS[ground(tile)] ?? 0;
        for (const s of shun) if (Math.hypot(s.x - x - 0.5, s.y - y - 0.5) < 4) c += 6;
        for (const b of boars) if (Math.hypot(b.x - x - 0.5, b.y - y - 0.5) < BOT.berth) c += 10;
        return c;
      },
    });
  }

  flood(from: Point, most: number = BOT.farthest): Flood {
    const { area: a } = this;
    const { w, h, height } = a;
    const dist = new Uint16Array(w * h).fill(FAR);
    const order = new Int32Array(w * h);
    const start = Math.floor(from.y) * w + Math.floor(from.x);
    // Black water is for those who fall into it. There is always a dry way as well.
    const ground = groundsNow(this.sim, a);
    const dry = ground(start) !== G.chill;
    dist[start] = 0;
    order[0] = start;
    let n = 1;
    for (let k = 0; k < n; k++) {
      const cur = order[k]!;
      const d = dist[cur]!;
      if (d >= most) break;
      const x = cur % w;
      const y = (cur - x) / w;
      for (let i = 0; i < 4; i++) {
        const nx = i === 0 ? x + 1 : i === 1 ? x - 1 : x;
        const ny = i === 2 ? y + 1 : i === 3 ? y - 1 : y;
        if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
        const o = ny * w + nx;
        if (dist[o] !== FAR || Math.abs(height[o]! - height[cur]!) > 1 || (dry && ground(o) === G.chill) || !this.open(nx, ny)) continue;
        dist[o] = d + 1;
        order[n++] = o;
      }
    }
    return { dist, order, n };
  }

  /** Steps to where one could put a hand on something. */
  stepsTo(f: Flood, x: number, y: number): number {
    let best = FAR;
    for (const tile of this.beside(x, y)) best = Math.min(best, f.dist[tile]!);
    return best;
  }

  /** The open tiles at a place and around it from which a hand reaches that high or low. */
  private *beside(x: number, y: number): Generator<number> {
    const { w, h, height } = this.area;
    const [cx, cy] = [Math.floor(x), Math.floor(y)];
    for (let ty = Math.max(0, cy - 1); ty <= Math.min(h - 1, cy + 1); ty++) {
      for (let tx = Math.max(0, cx - 1); tx <= Math.min(w - 1, cx + 1); tx++) {
        if (Math.abs(height[ty * w + tx]! - height[cy * w + cx]!) <= HARVEST.rise && this.open(tx, ty)) yield ty * w + tx;
      }
    }
  }
}
