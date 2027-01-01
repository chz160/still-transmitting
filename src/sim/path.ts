import { NODES } from '../data/nodes.ts';
import { blockedTile, passes, type Walker } from './move.ts';
import type { Sim } from './sim.ts';
import { isBarred } from './systems/puzzles.ts';
import type { AreaId } from './types.ts';
import { blindGround, solidGround, type Area } from './world/area.ts';

export interface Point {
  x: number;
  y: number;
}

export interface PathOptions {
  /** Give up after expanding this many tiles. */
  limit?: number;
  /** Accept any tile within this many tiles of the goal. */
  near?: number;
  /** Also end at a tile that will do instead of the goal, by giving the point in it to go to. Asked only for tiles that can be walked to. */
  accept?: (tx: number, ty: number) => Point | null;
  /** Extra cost for a tile, or Infinity to forbid it. */
  cost?: (tx: number, ty: number) => number;
  /** Whose way it is. Only the player's goes through gates. */
  who?: Walker;
}

/** A number for each patch of ground that hangs together, 0 where nobody can stand, and which of them is the largest. */
interface Patches {
  of: Int32Array;
  main: number;
}

/** Whose ground it is that hangs together: that of the Kept, that of the player, who goes through gates, or as it would be for both if nothing were built. */
type Ground = Walker | 'bare';

/** Marks a tile that can be walked on and belongs to no patch yet. */
const UNNUMBERED = -1;

const DIRS = [[1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1], [1, 1, 1.414], [1, -1, 1.414], [-1, 1, 1.414], [-1, -1, 1.414]] as const;

const wilds = new WeakMap<Area, { empty: Int32Array; grown: Int32Array }>();
/** Where a map can be walked on, for `openGround`: with nothing on it, and with everything that grows there. Neither ever changes. */
function wild(a: Area): { empty: Int32Array; grown: Int32Array } {
  let known = wilds.get(a);
  if (!known) {
    const empty = Int32Array.from(a.ground, (_, i) => (solidGround(a, i % a.w, Math.floor(i / a.w)) ? 0 : UNNUMBERED));
    const grown = empty.slice();
    for (const n of a.nodes) if (NODES[n.kind].radius > 0) grown[n.tile] = 0;
    wilds.set(a, (known = { empty, grown }));
  }
  return known;
}

/** Works that out, while a game is loading. */
export const prepareGround = (a: Area): void => void wild(a);

/** How far from the goal, in tiles, `accept` may still say yes. */
const ACCEPT_WITHIN = 4;

/**
 * Grid A*. The buffers that hold a number for every tile of the map are reused between calls. The heap grows anew in each search, and the way that
 * comes out is new, which is little. But a search looks at up to thousands of tiles, each of them from several sides, and asks `cost` and `accept`
 * about them. Whatever is made there or in the loop, however small, soon comes to megabytes in a single tick.
 */
export class Paths {
  private g = new Float32Array(0);
  private from = new Int32Array(0);
  private seen = new Uint32Array(0);
  private stamp = 0;
  private closest = 0;
  /** A search that was not even begun, because it could not arrive. */
  private missed: { from: Point; to: Point; opts: PathOptions } | null = null;
  private heapT: number[] = [];
  private heapF: number[] = [];
  private patches: Record<Ground, Map<AreaId, Patches>> = { kept: new Map(), player: new Map(), bare: new Map() };

  constructor(private sim: Sim) {}

  /** Must be told when something begins or stops to be in the way. What is built makes no difference to the ground under it. */
  changed(id: AreaId, built = false): void {
    this.patches.kept.delete(id);
    this.patches.player.delete(id);
    if (!built) this.patches.bare.delete(id);
  }

  /** The first numbering is by far the slowest, so it is made while a game is loading and not in the middle of a tick. */
  prepare(a: Area): void {
    this.patchesOf(a);
    this.patchesOf(a, 'bare');
    this.patchesOf(a, 'player');
  }

  /**
   * Without this, every search for someone behind closed walls would look at the whole island before it gave up. Steps to the side need both
   * neighbours clear, so whatever is joined at all is joined by straight steps. The whole island is numbered anew whenever a wall stands or a tree
   * falls, in the middle of a tick, so this looks at every tile only once and calls nothing for it.
   */
  private patchesOf(a: Area, as: Ground = 'kept'): Patches {
    const known = this.patches[as].get(a.id);
    if (known) return known;
    const { w, height } = a;
    const last = w * (a.h - 1);
    const of = this.openGround(a, as);
    const todo = new Int32Array(of.length);
    let n = 0;
    let most = 0;
    let main = 0;
    for (let i = 0; i < of.length; i++) {
      if (of[i] !== UNNUMBERED) continue;
      of[i] = ++n;
      todo[0] = i;
      let size = 1;
      for (let k = 0; k < size; k++) {
        const cur = todo[k]!;
        const x = cur % w;
        const h = height[cur]!;
        for (let d = 0; d < 4; d++) {
          if (d === 0 ? x === 0 : d === 1 ? x === w - 1 : d === 2 ? cur < w : cur >= last) continue;
          const o = d === 0 ? cur - 1 : d === 1 ? cur + 1 : d === 2 ? cur - w : cur + w;
          if (of[o] !== UNNUMBERED || height[o]! - h > 1 || h - height[o]! > 1) continue;
          of[o] = n;
          todo[size++] = o;
        }
      }
      if (size > most) [most, main] = [size, n];
    }
    const all = { of, main };
    this.patches[as].set(a.id, all);
    return all;
  }

  /** `UNNUMBERED` for every tile that can be walked on, else 0. The same answers as `open` and `ground` give, for all tiles at once. */
  private openGround(a: Area, as: Ground): Int32Array {
    const { sim } = this;
    const { empty, grown } = wild(a);
    const out = grown.slice();
    for (const tile of Object.keys(sim.state.nodes[a.id] ?? {})) if (!sim.nodeOn(a, Number(tile))) out[Number(tile)] = empty[Number(tile)]!;
    if (as !== 'bare') for (const tile of sim.base.built(a)) if (sim.base.blocks(a, tile, as)) out[tile] = 0;
    const keeper = a.cave?.keeper;
    if (keeper && as === 'kept' && isBarred(sim, a, keeper.tile)) out[keeper.tile] = 0;
    return out;
  }

  /**
   * Whether a Kept might get from one place to within `near` tiles of another, or to a tile that `accept` takes, going by the ground alone. Costs
   * next to nothing. If the answer is no, that is certain.
   */
  mayReach(a: Area, from: Point, to: Point, { near = 0, accept }: Pick<PathOptions, 'near'> & { accept?: (tx: number, ty: number) => unknown }): boolean {
    const { of } = this.patchesOf(a);
    const own = of[Math.floor(from.y) * a.w + Math.floor(from.x)];
    // Someone who stands where nobody can walk may still step out to any side.
    if (!own) return true;
    const gx = Math.floor(to.x);
    const gy = Math.floor(to.y);
    const far = accept ? Math.max(near, ACCEPT_WITHIN) : near;
    for (let y = Math.max(0, gy - far); y <= Math.min(a.h - 1, gy + far); y++) {
      for (let x = Math.max(0, gx - far); x <= Math.min(a.w - 1, gx + far); x++) {
        if (of[y * a.w + x] === own && (Math.max(Math.abs(x - gx), Math.abs(y - gy)) <= near || accept?.(x, y))) return true;
      }
    }
    return false;
  }

  /**
   * The tile whose number counts for somebody who stands at a point. That is their own, but one can also stand beside a trunk or a rock, on its tile,
   * which has no number. Then it is the free tile on the side of it that they stand on. One that is walled up will do only if there is no other.
   */
  private footing(a: Area, at: Point, who: Walker = 'kept'): number {
    const x = Math.floor(at.x);
    const y = Math.floor(at.y);
    const own = y * a.w + x;
    const bare = this.patchesOf(a, 'bare').of;
    if (bare[own]) return own;
    const now = this.patchesOf(a, who).of;
    let best = own;
    let least = Infinity;
    for (let ty = Math.max(0, y - 1); ty <= Math.min(a.h - 1, y + 1); ty++) {
      for (let tx = Math.max(0, x - 1); tx <= Math.min(a.w - 1, x + 1); tx++) {
        const tile = ty * a.w + tx;
        if (!bare[tile] || Math.abs(a.height[tile]! - a.height[own]!) > 1) continue;
        const d = Math.hypot(Math.max(tx - at.x, 0, at.x - tx - 1), Math.max(ty - at.y, 0, at.y - ty - 1)) + (now[tile] ? 0 : 2);
        if (d >= least) continue;
        least = d;
        best = tile;
      }
    }
    return best;
  }

  /** Whether nothing but what is built keeps someone out in the open from getting to a place: the player behind closed walls, for one. */
  shutOff(a: Area, from: Point, to: Point): boolean {
    const now = this.patchesOf(a);
    const bare = this.patchesOf(a, 'bare');
    const [here, there] = [this.footing(a, from), this.footing(a, to)];
    return now.of[here] === now.main && now.of[there] !== now.main && bare.of[here] === bare.main && bare.of[there] === bare.main;
  }

  /** Whether a way from one place to another would open if something that stands between these tiles were gone. */
  joins(a: Area, tiles: readonly number[], from: Point, to: Point): boolean {
    const { of } = this.patchesOf(a);
    const [here, there] = [of[this.footing(a, from)], of[this.footing(a, to)]];
    return here !== there && tiles.some((t) => of[t] === here) && tiles.some((t) => of[t] === there);
  }

  /** Whether something built keeps everyone in the open away from all of these tiles. */
  closedIn(a: Area, tiles: readonly number[]): boolean {
    const now = this.patchesOf(a);
    const bare = this.patchesOf(a, 'bare');
    const free = tiles.filter((t) => bare.of[t] === bare.main);
    return free.length > 0 && free.every((t) => now.of[t] !== now.main);
  }

  /**
   * Whether nothing but what is built keeps the player from walking away from a place. Their own gate lets them through, and a trunk in a gap is as good as a wall, as it is for the Kept. The island is
   * numbered for this only when something has been built or has gone and somebody asks. After that it is a look at one tile.
   */
  shutIn(a: Area, at: Point): boolean {
    const now = this.patchesOf(a, 'player');
    const bare = this.patchesOf(a, 'bare');
    const here = this.footing(a, at, 'player');
    return now.of[here] !== now.main && bare.of[here] === bare.main;
  }

  /**
   * Whether the ground itself keeps somebody at a place away from most of the map, as in a hollow between cliffs. Nothing that is built counts, because that can be taken down. In a cave it says nothing: a barrier
   * divides the ground there, and is no reason to be anywhere else.
   */
  marooned(a: Area, at: Point): boolean {
    const { of, main } = this.patchesOf(a, 'bare');
    return !a.cave && of[this.footing(a, at)] !== main;
  }

  /** The tile that can be walked to which is nearest to a goal that cannot. */
  private nextTo(a: Area, from: Point, to: Point): Point {
    const { of } = this.patchesOf(a);
    const gx = Math.floor(to.x);
    const gy = Math.floor(to.y);
    const sx = Math.floor(from.x);
    const sy = Math.floor(from.y);
    const own = of[sy * a.w + sx];
    let best = { x: sx, y: sy };
    let least = Infinity;
    // Squares around the goal, from the inside out. Nothing on a larger one can be nearer than its size.
    for (let r = 0; r <= least && r < a.w + a.h; r++) {
      for (let y = Math.max(0, gy - r); y <= Math.min(a.h - 1, gy + r); y++) {
        for (let x = gx - r; x <= gx + r; x += Math.abs(y - gy) === r ? 1 : 2 * r) {
          if (x < 0 || x >= a.w || of[y * a.w + x] !== own) continue;
          // Of those equally near to the goal, the one nearest to the start.
          const d = octile(x - gx, y - gy) + octile(x - sx, y - sy) * 1e-4;
          if (d >= least) continue;
          least = d;
          best = { x, y };
        }
      }
    }
    return best;
  }

  /** Whether a tile can be walked on, whatever is built there. */
  private ground(a: Area, tx: number, ty: number, who: Walker): boolean {
    if (solidGround(a, tx, ty)) return false;
    const n = this.sim.nodeOn(a, ty * a.w + tx);
    return !n || NODES[n.kind].radius === 0 || passes(this.sim, n, who);
  }

  open(a: Area, tx: number, ty: number, who: Walker = 'kept'): boolean {
    return this.ground(a, tx, ty, who) && !this.sim.blocks(a, ty * a.w + tx, who);
  }

  /** Whether a step from a tile to the one beside it, or across its corner, is possible. */
  private joined(a: Area, cx: number, cy: number, dx: number, dy: number, who?: Walker): boolean {
    const nx = cx + dx;
    const ny = cy + dy;
    const from = a.height[cy * a.w + cx]!;
    const to = a.height[ny * a.w + nx]!;
    if (Math.abs(to - from) > 1 || !this.open(a, nx, ny, who)) return false;
    if (!dx || !dy) return true;
    // A diagonal needs both sides clear, or bodies snag on corners.
    const h1 = a.height[cy * a.w + nx]!;
    const h2 = a.height[ny * a.w + cx]!;
    if (!this.open(a, nx, cy, who) || !this.open(a, cx, ny, who)) return false;
    return Math.abs(h1 - from) <= 1 && Math.abs(h2 - from) <= 1 && Math.abs(h1 - to) <= 1 && Math.abs(h2 - to) <= 1;
  }

  /** Whether a route of the Kept can lead out of a tile. */
  canLeave(a: Area, tx: number, ty: number): boolean {
    return this.open(a, tx, ty) && DIRS.some(([dx, dy]) => tx + dx >= 0 && ty + dy >= 0 && tx + dx < a.w && ty + dy < a.h && this.joined(a, tx, ty, dx, dy));
  }

  /** Tile centres from just after the start to the goal, or null. */
  find(a: Area, from: Point, to: Point, opts: PathOptions = {}): Point[] | null {
    const size = a.w * a.h;
    if (this.g.length < size) {
      this.g = new Float32Array(size);
      this.from = new Int32Array(size);
      this.seen = new Uint32Array(size);
      this.stamp = 0;
    }
    const { limit = 4000, near = 0, accept, cost, who } = opts;
    const gx = Math.floor(to.x);
    const gy = Math.floor(to.y);
    const sx = Math.floor(from.x);
    const sy = Math.floor(from.y);
    if (sx < 0 || sy < 0 || sx >= a.w || sy >= a.h) return null;
    this.missed = who === 'player' || this.mayReach(a, from, to, { near, ...(accept && { accept }) }) ? null : { from: { x: from.x, y: from.y }, to: { x: gx, y: gy }, opts: { limit, ...(cost && { cost }) } };
    if (this.missed) return null;
    // Two stamps per search: open, then closed.
    this.stamp += 2;
    const OPEN = this.stamp;
    const CLOSED = OPEN + 1;
    this.heapT.length = 0;
    this.heapF.length = 0;
    const h = (x: number, y: number) => octile(x - gx, y - gy);
    const start = sy * a.w + sx;
    this.g[start] = 0;
    this.from[start] = -1;
    this.seen[start] = OPEN;
    this.push(start, h(sx, sy));
    let expanded = 0;
    let least = Infinity;
    this.closest = start;
    while (this.heapT.length) {
      const cur = this.pop();
      if (this.seen[cur] === CLOSED) continue;
      this.seen[cur] = CLOSED;
      const cx = cur % a.w;
      const cy = (cur - cx) / a.w;
      if (Math.max(Math.abs(cx - gx), Math.abs(cy - gy)) <= near) return this.trace(a, cur);
      const spot = accept?.(cx, cy);
      if (spot) return [...this.trace(a, cur), spot];
      if (++expanded > limit) return null;
      const left = h(cx, cy);
      if (left < least) {
        least = left;
        this.closest = cur;
      }
      // By index and not taken apart in the loop, because that makes an iterator for every direction.
      for (let d = 0; d < DIRS.length; d++) {
        const dir = DIRS[d]!;
        const dx = dir[0];
        const dy = dir[1];
        const nx = cx + dx;
        const ny = cy + dy;
        if (nx < 0 || ny < 0 || nx >= a.w || ny >= a.h) continue;
        const ni = ny * a.w + nx;
        if (this.seen[ni] === CLOSED || !this.joined(a, cx, cy, dx, dy, who)) continue;
        const extra = cost ? cost(nx, ny) : 0;
        if (extra === Infinity) continue;
        const ng = this.g[cur]! + dir[2] + extra;
        if (this.seen[ni] === OPEN && ng >= this.g[ni]!) continue;
        this.g[ni] = ng;
        this.from[ni] = cur;
        this.seen[ni] = OPEN;
        this.push(ni, ng + h(nx, ny));
      }
    }
    return null;
  }

  /** After a search that failed: the way to the nearest place to the goal that it did reach. */
  nearest(a: Area): Point[] {
    const m = this.missed;
    // Which place that is takes a look at the whole area, and most of those who fail to find a way never ask.
    if (m) return this.find(a, m.from, this.nextTo(a, m.from, m.to), m.opts) ?? this.nearest(a);
    return this.trace(a, this.closest);
  }

  private trace(a: Area, end: number): Point[] {
    const out: Point[] = [];
    for (let i = end; i >= 0 && this.from[i]! >= 0; i = this.from[i]!) out.push({ x: (i % a.w) + 0.5, y: Math.floor(i / a.w) + 0.5 });
    return out.reverse();
  }

  private push(tile: number, f: number): void {
    const T = this.heapT;
    const F = this.heapF;
    let i = T.length;
    T.push(tile);
    F.push(f);
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (F[p]! <= f) break;
      T[i] = T[p]!;
      F[i] = F[p]!;
      i = p;
    }
    T[i] = tile;
    F[i] = f;
  }

  private pop(): number {
    const T = this.heapT;
    const F = this.heapF;
    const top = T[0]!;
    const tile = T.pop()!;
    const f = F.pop()!;
    const n = T.length;
    if (n) {
      let i = 0;
      for (;;) {
        let c = i * 2 + 1;
        if (c >= n) break;
        if (c + 1 < n && F[c + 1]! < F[c]!) c++;
        if (F[c]! >= f) break;
        T[i] = T[c]!;
        F[i] = F[c]!;
        i = c;
      }
      T[i] = tile;
      F[i] = f;
    }
    return top;
  }
}

/** Length of the shortest way in steps to the eight neighbours, if nothing is in between. */
function octile(x: number, y: number): number {
  const dx = Math.abs(x);
  const dy = Math.abs(y);
  return Math.max(dx, dy) + 0.414 * Math.min(dx, dy);
}

/** Whether nothing tall stands between two points. Used for sight, aiming and direct steering. */
export function lineClear(sim: Sim, a: Area, from: Point, to: Point, blocks: 'sight' | 'walk'): boolean {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const d = Math.hypot(dx, dy);
  const steps = Math.ceil(d / 0.4);
  let last = a.height[Math.floor(from.y) * a.w + Math.floor(from.x)] ?? 0;
  const eye = last + 3;
  for (let i = 1; i <= steps; i++) {
    const x = from.x + (dx * i) / steps;
    const y = from.y + (dy * i) / steps;
    if (blocks === 'sight' && sim.base.pinched(a, x - dx / steps, y - dy / steps, x, y)) return false;
    // Where the line ends does not matter: whoever is there is what it is about.
    if (i === steps) break;
    const tx = Math.floor(x);
    const ty = Math.floor(y);
    const tile = ty * a.w + tx;
    const h = a.height[tile] ?? 0;
    const n = sim.nodeOn(a, tile);
    const def = n ? NODES[n.kind] : null;
    const onNode = n !== null && def !== null && def.radius > 0 && Math.hypot(x - n.x, y - n.y) < def.radius + (blocks === 'walk' ? 0.32 : 0.05);
    if (blocks === 'sight') {
      if (h > eye || blindGround(a, tile) || sim.base.tall(a, tile) || (onNode && def!.blocksSight)) return false;
    } else {
      if (blockedTile(sim, a, tx, ty) || Math.abs(h - last) > 1 || onNode) return false;
      last = h;
    }
  }
  return true;
}
