import { NODES } from '../data/nodes.ts';
import { blockedTile } from './move.ts';
import type { Sim } from './sim.ts';
import { blindGround, type Area } from './world/area.ts';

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
}

const DIRS = [[1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1], [1, 1, 1.414], [1, -1, 1.414], [-1, 1, 1.414], [-1, -1, 1.414]] as const;

/** Grid A*. Buffers are reused between calls, so a search allocates almost nothing. */
export class Paths {
  private g = new Float32Array(0);
  private from = new Int32Array(0);
  private seen = new Uint32Array(0);
  private stamp = 0;
  private closest = 0;
  private heapT: number[] = [];
  private heapF: number[] = [];

  constructor(private sim: Sim) {}

  open(a: Area, tx: number, ty: number): boolean {
    if (blockedTile(this.sim, a, tx, ty)) return false;
    const n = this.sim.nodeOn(a, ty * a.w + tx);
    return !n || NODES[n.kind].radius === 0;
  }

  /** Whether a step from a tile to the one beside it, or across its corner, is possible. */
  private joined(a: Area, cx: number, cy: number, dx: number, dy: number): boolean {
    const nx = cx + dx;
    const ny = cy + dy;
    const from = a.height[cy * a.w + cx]!;
    const to = a.height[ny * a.w + nx]!;
    if (Math.abs(to - from) > 1 || !this.open(a, nx, ny)) return false;
    if (!dx || !dy) return true;
    // A diagonal needs both sides clear, or bodies snag on corners.
    const h1 = a.height[cy * a.w + nx]!;
    const h2 = a.height[ny * a.w + cx]!;
    if (!this.open(a, nx, cy) || !this.open(a, cx, ny)) return false;
    return Math.abs(h1 - from) <= 1 && Math.abs(h2 - from) <= 1 && Math.abs(h1 - to) <= 1 && Math.abs(h2 - to) <= 1;
  }

  /** Whether a route can lead out of a tile. */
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
    const { limit = 4000, near = 0, accept, cost } = opts;
    const gx = Math.floor(to.x);
    const gy = Math.floor(to.y);
    const sx = Math.floor(from.x);
    const sy = Math.floor(from.y);
    if (sx < 0 || sy < 0 || sx >= a.w || sy >= a.h) return null;
    // Two stamps per search: open, then closed.
    this.stamp += 2;
    const OPEN = this.stamp;
    const CLOSED = OPEN + 1;
    this.heapT.length = 0;
    this.heapF.length = 0;
    const h = (x: number, y: number) => {
      const dx = Math.abs(x - gx);
      const dy = Math.abs(y - gy);
      return Math.max(dx, dy) + 0.414 * Math.min(dx, dy);
    };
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
      const instead = accept?.(cx, cy);
      if (instead) return [...this.trace(a, cur), instead];
      if (++expanded > limit) return null;
      const left = h(cx, cy);
      if (left < least) {
        least = left;
        this.closest = cur;
      }
      for (const [dx, dy, step] of DIRS) {
        const nx = cx + dx;
        const ny = cy + dy;
        if (nx < 0 || ny < 0 || nx >= a.w || ny >= a.h) continue;
        const ni = ny * a.w + nx;
        if (this.seen[ni] === CLOSED || !this.joined(a, cx, cy, dx, dy)) continue;
        const extra = cost ? cost(nx, ny) : 0;
        if (extra === Infinity) continue;
        const ng = this.g[cur]! + step + extra;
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

/** Whether nothing tall stands between two points. Used for sight, aiming and direct steering. */
export function lineClear(sim: Sim, a: Area, from: Point, to: Point, blocks: 'sight' | 'walk'): boolean {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const d = Math.hypot(dx, dy);
  const steps = Math.ceil(d / 0.4);
  let last = a.height[Math.floor(from.y) * a.w + Math.floor(from.x)] ?? 0;
  const eye = last + 3;
  for (let i = 1; i < steps; i++) {
    const x = from.x + (dx * i) / steps;
    const y = from.y + (dy * i) / steps;
    const tx = Math.floor(x);
    const ty = Math.floor(y);
    const tile = ty * a.w + tx;
    const h = a.height[tile] ?? 0;
    const n = sim.nodeOn(a, tile);
    const def = n ? NODES[n.kind] : null;
    const onNode = n !== null && def !== null && def.radius > 0 && Math.hypot(x - n.x, y - n.y) < def.radius + (blocks === 'walk' ? 0.32 : 0.05);
    if (blocks === 'sight') {
      if (h > eye || blindGround(a, tile) || (onNode && def!.blocksSight)) return false;
    } else {
      if (blockedTile(sim, a, tx, ty) || Math.abs(h - last) > 1 || onNode) return false;
      last = h;
    }
  }
  return true;
}
