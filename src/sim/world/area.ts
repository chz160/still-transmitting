import { NODES, type NodeKind } from '../../data/nodes.ts';
import type { AreaId } from '../types.ts';

/** Ground types. Stored as bytes, so order matters only within one build: areas are never saved. */
export const G = {
  deep: 0, shallow: 1, sand: 2, shingle: 3, grass: 4, forest: 5, mud: 6, rock: 7, ash: 8, pale: 9, path: 10, plank: 11, cave: 12, wall: 13,
} as const;
export type Ground = (typeof G)[keyof typeof G];

/** Height of the water surface, in half-metre steps. */
export const SEA = 2;

export interface MapNode {
  /** Tile index; also its id in saves. */
  tile: number;
  kind: NodeKind;
  x: number;
  y: number;
  /** 0 to 1, for look only: rotation, scale and colour. */
  vary: number;
}

/** One map: the island or a cave. Immutable and shared between sims; changes live in GameState. */
export interface Area {
  id: AreaId;
  w: number;
  h: number;
  /** Half-metre steps. */
  height: Int8Array;
  ground: Uint8Array;
  nodes: MapNode[];
  /** Tile index to node, or -1. Holds an index into `nodes`. */
  nodeAt: Int32Array;
  spawn: { x: number; y: number };
}

export function createArea(id: AreaId, w: number, h: number): Area {
  return { id, w, h, height: new Int8Array(w * h), ground: new Uint8Array(w * h), nodes: [], nodeAt: new Int32Array(w * h).fill(-1), spawn: { x: w / 2, y: h / 2 } };
}

export function addNode(a: Area, kind: NodeKind, tx: number, ty: number, jx: number, jy: number, vary: number): boolean {
  const tile = ty * a.w + tx;
  if (tx < 1 || ty < 1 || tx >= a.w - 1 || ty >= a.h - 1 || a.nodeAt[tile]! >= 0) return false;
  a.nodeAt[tile] = a.nodes.length;
  // Solid nodes stay near the middle of their tile so that gaps between them are predictable.
  const j = NODES[kind].radius > 0 ? 0.2 : 0.6;
  a.nodes.push({ tile, kind, x: tx + 0.5 + (jx - 0.5) * j, y: ty + 0.5 + (jy - 0.5) * j, vary });
  return true;
}

/** Ground that can never be stood on. */
export function solidGround(a: Area, tx: number, ty: number): boolean {
  if (tx < 0 || ty < 0 || tx >= a.w || ty >= a.h) return true;
  const g = a.ground[ty * a.w + tx]!;
  return g === G.deep || g === G.wall;
}

export function heightAt(a: Area, tx: number, ty: number): number {
  if (tx < 0 || ty < 0 || tx >= a.w || ty >= a.h) return 0;
  return a.height[ty * a.w + tx]!;
}

export function groundAt(a: Area, x: number, y: number): number {
  const tx = Math.floor(x);
  const ty = Math.floor(y);
  if (tx < 0 || ty < 0 || tx >= a.w || ty >= a.h) return G.deep;
  return a.ground[ty * a.w + tx]!;
}
