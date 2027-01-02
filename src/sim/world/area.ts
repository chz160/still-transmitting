import { NODES, type NodeKind } from '../../data/nodes.ts';
import type { DecorKind, LaterId } from '../../data/caves.ts';
import { KEPT, type KeptType } from '../../data/enemies.ts';
import type { HazardId } from '../../data/hazards.ts';
import type { Region } from '../../data/needs.ts';
import type { CaveId, PlaceId } from '../../data/places.ts';
import type { ClueId } from '../../data/clues.ts';
import type { ItemId } from '../../data/items.ts';
import type { StationId } from '../../data/puzzles.ts';
import { REGION_IDS } from '../../data/regions.ts';
import { PLAYER } from '../../data/tuning.ts';
import type { Lamp } from '../systems/light.ts';
import type { AreaId } from '../types.ts';

/** Ground types. Stored as bytes, so order matters only within one build: areas are never saved. */
export const G = {
  deep: 0, shallow: 1, sand: 2, shingle: 3, grass: 4, forest: 5, mud: 6, rock: 7, ash: 8, pale: 9, path: 10, plank: 11, cave: 12, wall: 13,
  dune: 14, sedge: 15, growth: 16, cinder: 17, roots: 18, chill: 19, pores: 20,
} as const;
export type Ground = (typeof G)[keyof typeof G];

/** The hazards of the caves are ground (`data/hazards.ts`). */
export const HAZARD_GROUND: Readonly<Record<HazardId, Ground>> = { roots: G.roots, chill: G.chill, pores: G.pores };

/** Whether whoever stands there is in water. */
export const isWater = (ground: number): boolean => ground === G.deep || canWade(ground);
/** Whether it is water that somebody can walk through. */
export const canWade = (ground: number): boolean => ground === G.shallow || ground === G.chill;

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
  /** Of a barrier: the cave whose mouth it closes, or the digits of the rooms that it keeps apart. A saved game finds an open one by this, also on a map that has changed since. */
  name?: string;
}

/** One map: the island or a cave. Immutable and shared between sims; changes live in GameState. */
export interface Area {
  id: AreaId;
  w: number;
  h: number;
  /** Half-metre steps. */
  height: Int8Array;
  ground: Uint8Array;
  /** 1 where the water can be drunk. The sea is salt. */
  fresh: Uint8Array;
  nodes: MapNode[];
  /** Tile index to node, or -1. Holds an index into `nodes`. */
  nodeAt: Int32Array;
  spawn: { x: number; y: number };
  /** What landmarks stand on: 1 for something to see over, 2 for something that hides what is behind it. Neither can be walked through. */
  solid: Uint8Array;
  /** Index into `REGION_IDS`. */
  region: Uint8Array;
  places: Place[];
  /** Where the sea puts somebody down who comes after others. In a cave there are none. */
  landings: { region: Region; x: number; y: number }[];
  /** Where people come out of a cave or out of the sea. Nothing may be built close by. */
  doors: { x: number; y: number }[];
  /** Where the puzzles of the caves are worked on. */
  stations: { id: StationId; x: number; y: number }[];
  /** What lies on the ground from the mouth of a cave to those of them that stand away from it: points from there on, and the top of what they stand on. */
  outworks: { place: PlaceId; puzzle: CaveId; cable: { x: number; y: number }[]; rock: { x: number; y: number; w: number; h: number } }[];
  /** Set under the ground, where it is always dark, no weather comes and nothing can be built. */
  cave?: Cave;
}

/** What a cave has that the island has not. Its way out is `spawn`. */
export interface Cave {
  id: CaveId;
  /** Lights that belong to the place. Nobody can put them out, and the Kept do not mind them. */
  lamps: Lamp[];
  /** For each tile the rooms that it is part of, one bit for each by the digit of the room. More than one in a doorway, none in the rock. */
  rooms: Uint16Array;
  /** Where a captive wakes, where what they carried is thrown, and where the guards stand, if there are cells. */
  wake: { x: number; y: number } | null;
  heap: { x: number; y: number } | null;
  guards: { x: number; y: number }[];
  /** Where others keep watch, who have nothing to do with captives. */
  posts: { type: KeptType; x: number; y: number }[];
  /** The middles of all tiles of its hazard, if it has one. */
  hazard: { id: HazardId; at: { x: number; y: number }[] } | null;
  /** Solid things that only make it look like itself. */
  decor: { kind: DecorKind; x: number; y: number }[];
  /** Those of them that give light and can fail: the relays of the beacon. `caveLamps` says which of them run. */
  relays: Lamp[];
  /** For whoever asks which lights are on: all of the lamps and relays, and the lamps outside of the room with the relays. */
  allOn: Lamp[];
  farOff: Lamp[];
  /** The lamps of the expedition, in the order by which saved games know them. `turn`: when each comes on, counted from 0. `dx`, `dy` is the side on which the rock is that each hangs from, and nothing for the one over a table. */
  round: { x: number; y: number; dx: number; dy: number; turn: number }[];
  /** The line on the floor that joins the stations up. */
  cable: { x: number; y: number }[];
  /** More of them, which leave it somewhere. */
  branches: { x: number; y: number }[][];
  /** The tiles of a hole in the bed of the water, which is shut until the last of it is gone (`systems/water.ts`). Null where there is none: the water of such a cave stands still. */
  pit: Set<number> | null;
  /** Where the water runs in, at the rock. Only to look at. */
  runsIn: { x: number; y: number } | null;
  /** The middles of the tiles of a long table, and where somebody stands who lets nobody through. */
  table: { x: number; y: number }[];
  keeper: { x: number; y: number; tile: number } | null;
  /** Where Vale and the Warden are, and where the way out is, which only the endings show. */
  later: Partial<Record<LaterId, { x: number; y: number }>>;
  /** What lies there from the beginning. `before`: where it did in games from before there was a puzzle around it (`sourceOf`). */
  gear: { item: ItemId; x: number; y: number; before?: { x: number; y: number } }[];
  /** What there is to be looked at and remembered. */
  clues: { id: ClueId; x: number; y: number }[];
  /** Tiles of doors. */
  doors: number[];
}

/** A landmark where it stands. `x`, `y` is its middle and `half` how far it reaches from there, in metres. */
export interface Place {
  id: PlaceId;
  x: number;
  y: number;
  half: { x: number; y: number };
  /** Where one goes in, for caves. */
  mouth?: { x: number; y: number };
  /** The tile of what fills that mouth, if anything does. */
  shut?: number;
}

export function createArea(id: AreaId, w: number, h: number): Area {
  const bytes = () => new Uint8Array(w * h);
  return {
    id, w, h, height: new Int8Array(w * h), ground: bytes(), fresh: bytes(), nodes: [], nodeAt: new Int32Array(w * h).fill(-1), spawn: { x: w / 2, y: h / 2 },
    solid: bytes(), region: bytes(), places: [], landings: [], doors: [], stations: [], outworks: [],
  };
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

/**
 * Gaps that the player fits through and a Kept built like a person does not, with a little to spare. A body moves in steps of up to 0.2 m, which
 * is enough to skip across a gap a centimetre or two too narrow for it.
 */
const CRACK = [PLAYER.radius * 2 - 0.04, Math.max(KEPT.watcher.radius, KEPT.caller.radius, KEPT.hollow.radius) * 2 + 0.01] as const;

/**
 * Shuts such gaps by moving the two things a few centimetres together. Behind one, the player would be out of reach for good. Call when the
 * map is complete. Only things in tiles that touch at a corner can be that close: side by side they leave no gap, farther apart a wide one.
 */
export function shutCracks(a: Area): void {
  for (let pass = 0, found = true; found && pass < 20; pass++) {
    found = false;
    for (const n of a.nodes) {
      for (const beside of [a.w - 1, a.w + 1]) {
        const o = a.nodes[a.nodeAt[n.tile + beside] ?? -1];
        if (!o || !NODES[n.kind].radius || !NODES[o.kind].radius) continue;
        const d = Math.hypot(o.x - n.x, o.y - n.y);
        const gap = d - NODES[n.kind].radius - NODES[o.kind].radius;
        if (gap <= CRACK[0] || gap >= CRACK[1]) continue;
        found = true;
        const by = (gap - CRACK[0] + 0.001) / 2 / d;
        const [dx, dy] = [(o.x - n.x) * by, (o.y - n.y) * by];
        n.x += dx;
        n.y += dy;
        o.x -= dx;
        o.y -= dy;
      }
    }
  }
}

/** Ground that can never be stood on. */
export function solidGround(a: Area, tx: number, ty: number): boolean {
  if (tx < 0 || ty < 0 || tx >= a.w || ty >= a.h) return true;
  const i = ty * a.w + tx;
  const g = a.ground[i]!;
  return g === G.deep || g === G.wall || a.solid[i]! > 0;
}

/** Ground that cannot be seen or shot over from the same height. */
export function blindGround(a: Area, tile: number): boolean {
  return a.ground[tile] === G.wall || a.solid[tile] === 2;
}

/** Whether a point lies in the room with the relays, which goes dark as one. */
export function inLastRoom(a: Area, at: { x: number; y: number }): boolean {
  const room = (o: { x: number; y: number }) => a.cave!.rooms[Math.floor(o.y) * a.w + Math.floor(o.x)];
  return a.cave?.relays.some((r) => room(r) === room(at)) ?? false;
}

export function regionAt(a: Area, x: number, y: number): Region {
  const tx = Math.max(0, Math.min(a.w - 1, Math.floor(x)));
  const ty = Math.max(0, Math.min(a.h - 1, Math.floor(y)));
  return REGION_IDS[a.region[ty * a.w + tx]!]!;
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
