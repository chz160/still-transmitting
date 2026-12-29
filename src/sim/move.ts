import { NODES } from '../data/nodes.ts';
import { keyTo } from './pack.ts';
import type { Sim } from './sim.ts';
import type { Body } from './types.ts';
import { heightAt, solidGround, type Area, type MapNode } from './world/area.ts';

/** Who is asking. A gate is a wall to everyone but the player. */
export type Walker = 'player' | 'kept';

/** Whether a tile is closed to walking, ignoring height: by the ground itself or by something built there. */
export function blockedTile(sim: Sim, a: Area, tx: number, ty: number, who: Walker = 'kept'): boolean {
  return solidGround(a, tx, ty) || sim.base.blocks(a, ty * a.w + tx, who);
}

/**
 * Whether a body may stand at a point. A step of one is walkable. Taller rises stop the whole body so that it does not clip into the
 * cliff; drops only stop its centre, so it can stand right at an edge.
 */
export function canStand(sim: Sim, a: Area, x: number, y: number, r: number, fromHeight: number, who: Walker = 'kept'): boolean {
  const tx = Math.floor(x);
  const ty = Math.floor(y);
  if (blockedTile(sim, a, tx, ty, who)) return false;
  const h = heightAt(a, tx, ty);
  if (Math.abs(h - fromHeight) > 1) return false;
  const x0 = Math.floor(x - r);
  const x1 = Math.floor(x + r);
  const y0 = Math.floor(y - r);
  const y1 = Math.floor(y + r);
  for (let cy = y0; cy <= y1; cy++) {
    for (let cx = x0; cx <= x1; cx++) {
      if (cx === tx && cy === ty) continue;
      if (blockedTile(sim, a, cx, cy, who) || heightAt(a, cx, cy) - h > 1) return false;
    }
  }
  return true;
}

/** Spores are in nobody's way who has the mask. The Kept keep out of them. */
export const passes = (sim: Sim, n: MapNode, who: Walker): boolean => who === 'player' && NODES[n.kind].harvest === 'pass' && keyTo(sim.state.player.pack, 'spores') !== null;

/** Calls back for every standing round obstacle (tree, rock, crate) that a circle overlaps. */
function overlaps(sim: Sim, a: Area, x: number, y: number, r: number, who: Walker, hit: (nx: number, ny: number, min: number, d: number) => void): void {
  const tx = Math.floor(x);
  const ty = Math.floor(y);
  for (let cy = ty - 1; cy <= ty + 1; cy++) {
    for (let cx = tx - 1; cx <= tx + 1; cx++) {
      if (cx < 0 || cy < 0 || cx >= a.w || cy >= a.h) continue;
      const n = sim.nodeOn(a, cy * a.w + cx);
      const nr = n ? NODES[n.kind].radius : 0;
      if (!n || !nr || passes(sim, n, who)) continue;
      const d = Math.hypot(x - n.x, y - n.y);
      if (d < nr + r) hit(n.x, n.y, nr + r, d);
    }
  }
}

/** How deep a circle is inside the obstacle that it overlaps most. 0 when clear. */
export function obstacleDepth(sim: Sim, a: Area, x: number, y: number, r: number, who: Walker = 'kept'): number {
  let depth = 0;
  overlaps(sim, a, x, y, r, who, (_nx, _ny, min, d) => (depth = Math.max(depth, min - d)));
  return depth;
}

/**
 * Moves a body, sliding along whatever it meets. Returns the distance actually covered.
 *
 * Every candidate position is pushed out of obstacles and then checked again. It is only taken if it is standable and no deeper inside
 * an obstacle than before, so a cliff or shoreline behind the body can never squeeze it through a tree.
 */
export function moveBody(sim: Sim, a: Area, b: Body, dx: number, dy: number, r: number): number {
  const sx = b.x;
  const sy = b.y;
  // Short steps so that a dodge cannot jump over a thin wall.
  const steps = Math.max(1, Math.ceil(Math.hypot(dx, dy) / 0.2));
  const ix = dx / steps;
  const iy = dy / steps;
  const who = b.id === sim.state.player.id ? 'player' : 'kept';
  for (let i = 0; i < steps; i++) {
    const h = heightAt(a, Math.floor(b.x), Math.floor(b.y));
    const depth = obstacleDepth(sim, a, b.x, b.y, r, who);
    const attempt = (mx: number, my: number): boolean => {
      let x = b.x + mx;
      let y = b.y + my;
      for (let k = 0; k < 2; k++) {
        overlaps(sim, a, x, y, r, who, (nx, ny, min) => {
          const ox = x - nx;
          const oy = y - ny;
          const d = Math.hypot(ox, oy);
          if (d >= min) return;
          // A body already deep inside (a tree grew back on it) is eased out, not thrown.
          const push = Math.min(min - d, 0.2);
          x += (d > 1e-4 ? ox / d : 1) * push;
          y += (d > 1e-4 ? oy / d : 0) * push;
        });
      }
      // Being pushed back past the starting point means a dead end. Stopping there keeps the body from shaking in a narrow gap.
      if (depth < 0.002 && (x - b.x) * dx + (y - b.y) * dy < 0) return false;
      if (!canStand(sim, a, x, y, r, h, who) || obstacleDepth(sim, a, x, y, r, who) > Math.max(depth - 1e-6, 0.002)) return false;
      b.x = x;
      b.y = y;
      return true;
    };
    if (!(attempt(ix, iy) || (ix !== 0 && attempt(ix, 0)) || (iy !== 0 && attempt(0, iy)))) break;
  }
  return Math.hypot(b.x - sx, b.y - sy);
}

export const dist = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.hypot(a.x - b.x, a.y - b.y);

/** Smallest signed difference between two angles. */
export function angleDiff(a: number, b: number): number {
  let d = (a - b) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return d;
}

export function turnToward(from: number, to: number, max: number): number {
  const d = angleDiff(to, from);
  return from + Math.max(-max, Math.min(max, d));
}
