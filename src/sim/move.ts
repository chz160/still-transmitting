import { NODES } from '../data/nodes.ts';
import type { Sim } from './sim.ts';
import type { Body } from './types.ts';
import { heightAt, solidGround, type Area } from './world/area.ts';

/** Whether a tile is closed to walking, ignoring height. Structures will join this check. */
export function blockedTile(sim: Sim, a: Area, tx: number, ty: number): boolean {
  void sim;
  return solidGround(a, tx, ty);
}

/**
 * Whether a body may stand at a point. A step of one is walkable. Taller rises stop the whole body so that it does not clip into the
 * cliff; drops only stop its centre, so it can stand right at an edge.
 */
export function canStand(sim: Sim, a: Area, x: number, y: number, r: number, fromHeight: number): boolean {
  const tx = Math.floor(x);
  const ty = Math.floor(y);
  if (blockedTile(sim, a, tx, ty)) return false;
  const h = heightAt(a, tx, ty);
  if (Math.abs(h - fromHeight) > 1) return false;
  const x0 = Math.floor(x - r);
  const x1 = Math.floor(x + r);
  const y0 = Math.floor(y - r);
  const y1 = Math.floor(y + r);
  for (let cy = y0; cy <= y1; cy++) {
    for (let cx = x0; cx <= x1; cx++) {
      if (cx === tx && cy === ty) continue;
      if (blockedTile(sim, a, cx, cy) || heightAt(a, cx, cy) - h > 1) return false;
    }
  }
  return true;
}

/** Pushes a point out of round obstacles (trees, rocks, crates). */
function pushFromNodes(sim: Sim, a: Area, b: Body, r: number): void {
  const tx = Math.floor(b.x);
  const ty = Math.floor(b.y);
  for (let cy = ty - 1; cy <= ty + 1; cy++) {
    for (let cx = tx - 1; cx <= tx + 1; cx++) {
      if (cx < 0 || cy < 0 || cx >= a.w || cy >= a.h) continue;
      const n = sim.nodeOn(a, cy * a.w + cx);
      if (!n) continue;
      const nr = NODES[n.kind].radius;
      if (!nr) continue;
      const dx = b.x - n.x;
      const dy = b.y - n.y;
      const d = Math.hypot(dx, dy);
      const min = nr + r;
      if (d >= min) continue;
      const ux = d > 1e-4 ? dx / d : 1;
      const uy = d > 1e-4 ? dy / d : 0;
      const nx = n.x + ux * min;
      const ny = n.y + uy * min;
      if (canStand(sim, a, nx, ny, r, heightAt(a, tx, ty))) {
        b.x = nx;
        b.y = ny;
      }
    }
  }
}

/** Moves a body, sliding along whatever it meets. Returns the distance actually covered. */
export function moveBody(sim: Sim, a: Area, b: Body, dx: number, dy: number, r: number): number {
  const sx = b.x;
  const sy = b.y;
  // Short steps so that a dodge cannot jump over a thin wall.
  const steps = Math.max(1, Math.ceil(Math.hypot(dx, dy) / 0.2));
  const ix = dx / steps;
  const iy = dy / steps;
  for (let i = 0; i < steps; i++) {
    const h = heightAt(a, Math.floor(b.x), Math.floor(b.y));
    const px = b.x;
    const py = b.y;
    if (canStand(sim, a, px + ix, py + iy, r, h)) {
      b.x += ix;
      b.y += iy;
    } else if (ix !== 0 && canStand(sim, a, px + ix, py, r, h)) {
      b.x += ix;
    } else if (iy !== 0 && canStand(sim, a, px, py + iy, r, h)) {
      b.y += iy;
    }
    pushFromNodes(sim, a, b, r);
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
