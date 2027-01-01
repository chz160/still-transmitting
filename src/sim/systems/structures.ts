import { ANIMALS } from '../../data/animals.ts';
import { KEPT } from '../../data/enemies.ts';
import type { ItemId } from '../../data/items.ts';
import { NODES } from '../../data/nodes.ts';
import { BUILD, COLLECTOR, FENCES, FIRE, RACK, SNARE, SPIKES, STRUCTURES, USES, type StructureKind } from '../../data/structures.ts';
import { RUIN } from '../../data/ruins.ts';
import { PLAYER, TICK_RATE } from '../../data/tuning.ts';
import { canStand, type Walker } from '../move.ts';
import type { Point } from '../path.ts';
import type { Sim } from '../sim.ts';
import type { AreaId, Kept, SimEvent, Stack, Structure, Turn } from '../types.ts';
import { G, heightAt, type Area, type MapNode } from '../world/area.ts';
import { spill } from './drops.ts';
import { homeFrom } from './home.ts';
import { hurtKept } from './kept.ts';
import { sees } from './light.ts';
import { raining } from './weather.ts';

/** The ground that a piece covers, in tiles. */
export function footprint(kind: StructureKind, x: number, y: number, rot: Turn): { x0: number; y0: number; x1: number; y1: number } {
  const [w, d] = STRUCTURES[kind].size;
  const [along, across] = rot % 2 ? [d, w] : [w, d];
  return { x0: x, y0: y, x1: x + along, y1: y + across };
}
const coveredBy = (s: Structure) => footprint(s.kind, s.x, s.y, s.rot);

export function middleOf(s: Structure): Point {
  const { x0, y0, x1, y1 } = coveredBy(s);
  return { x: (x0 + x1) / 2, y: (y0 + y1) / 2 };
}

/** The point of a piece that is nearest to a place. */
export function nearestPoint(s: Structure, to: Point): Point {
  const { x0, y0, x1, y1 } = coveredBy(s);
  return { x: Math.max(x0, Math.min(x1, to.x)), y: Math.max(y0, Math.min(y1, to.y)) };
}

/** The same, but a hair inside, so that it is on the ground that the piece stands on. This is where a blow against it lands. */
export function faceOf(s: Structure, from: Point): Point {
  const { x0, y0, x1, y1 } = coveredBy(s);
  return { x: Math.max(x0 + 0.01, Math.min(x1 - 0.01, from.x)), y: Math.max(y0 + 0.01, Math.min(y1 - 0.01, from.y)) };
}

/** Metres from a place to the edge of a piece. 0 inside. */
export function gapTo(s: Structure, from: Point): number {
  const at = nearestPoint(s, from);
  return Math.hypot(at.x - from.x, at.y - from.y);
}

function tilesOf(a: Area, r: { x0: number; y0: number; x1: number; y1: number }): number[] {
  const out: number[] = [];
  for (let y = r.y0; y < r.y1; y++) for (let x = r.x0; x < r.x1; x++) out.push(y * a.w + x);
  return out;
}

/** Whether a gate stands open now: for the player only, and only while they are in it or right beside it. */
export const gateOpen = (sim: Sim, s: Structure): boolean => s.area === sim.state.player.area && gapTo(s, sim.state.player) < PLAYER.radius + BUILD.ajar;

/** Whether a piece is part of a ruin. Until it is whole again it only stands in the way. */
export const isRuin = (s: Structure): boolean => s.ruin !== undefined;

/** Whether a campfire or standing torch burns. */
export const burning = (sim: Sim, s: Structure): boolean => s.done && s.burns !== undefined && s.burns > sim.state.tick;

interface Tiles {
  /** Every piece by the tiles that it covers, ghosts too. */
  at: Map<number, Structure>;
  /** The same as bits, for those that are finished. This is what paths and movement look at, thousands of times a tick. */
  solid: Uint8Array;
}

/** Bits of `Tiles.solid`. */
const KEPT_BIT = 1;
const PLAYER_BIT = 2;
const TALL_BIT = 4;
const SHUT_BIT = 8;

/** Knows what is built where. Rebuilt from the state whenever that changes, so it is not saved. */
export class StructureMap {
  private areas = new Map<AreaId, Tiles>();
  private last: { id: AreaId; tiles: Tiles } | null = null;
  /** The next tick at which a fire goes out. */
  due = Infinity;

  constructor(private sim: Sim) {}

  private tiles(a: Area): Tiles | null {
    if (this.last?.id === a.id) return this.last.tiles;
    const tiles = this.areas.get(a.id);
    if (!tiles) return null;
    this.last = { id: a.id, tiles };
    return tiles;
  }

  refresh(): void {
    const { sim } = this;
    // A first piece in an area makes its map. After that it is only wiped.
    for (const [id, t] of this.areas) {
      sim.paths.changed(id, true);
      for (const tile of t.at.keys()) t.solid[tile] = 0;
      t.at.clear();
    }
    sim.lamps = [];
    sim.stations = [];
    sim.breakables = [];
    // What is left of somebody else's base is nobody's home.
    sim.home = homeFrom(sim.state.structures.filter((s) => !isRuin(s)));
    this.due = Infinity;
    for (const s of sim.state.structures) {
      const a = sim.areaOf(s.area);
      let t = this.areas.get(s.area);
      if (!t) {
        this.areas.set(s.area, (t = { at: new Map(), solid: new Uint8Array(a.w * a.h) }));
        sim.paths.changed(s.area, true);
      }
      const { tall } = STRUCTURES[s.kind];
      // The door of a ruin has been hanging open for years.
      const blocks = isRuin(s) && s.kind === 'gate' ? 'none' : STRUCTURES[s.kind].blocks;
      const bits = !s.solid || blocks === 'none' ? 0 : KEPT_BIT | (blocks === 'all' ? PLAYER_BIT : 0) | (tall ? TALL_BIT : 0);
      const shut = s.done && blocks === 'all' ? SHUT_BIT : 0;
      for (const tile of tilesOf(a, coveredBy(s))) {
        t.at.set(tile, s);
        t.solid[tile] = bits | shut;
      }
      if (!s.done) continue;
      if (blocks !== 'none') sim.breakables.push(s);
      if (isRuin(s)) continue;
      const at = { id: s.id, area: s.area, ...middleOf(s) };
      if (s.kind === 'workbench' || s.kind === 'dryingRack') sim.stations.push({ kind: s.kind, ...at });
      if ((s.kind !== 'campfire' && s.kind !== 'standingTorch') || !burning(sim, s)) continue;
      sim.lamps.push({ kind: s.kind, area: s.area, x: at.x, y: at.y });
      this.due = Math.min(this.due, s.burns!);
    }
    // Here and not where they are drawn: so it holds for walls that come later and for games from before, and everything that draws a gate has only to go by its `rot`.
    for (const s of sim.state.structures) if (s.kind === 'gate') s.rot = gateTurn(gateLine(sim, sim.areaOf(s.area), s.x, s.y), s.rot);
  }

  /** What is built or marked out on a tile. */
  at(a: Area, tile: number): Structure | null {
    return this.tiles(a)?.at.get(tile) ?? null;
  }

  /** The tiles that anything is built or marked out on. */
  built(a: Area): Iterable<number> {
    return this.tiles(a)?.at.keys() ?? [];
  }

  blocks(a: Area, tile: number, who: Walker): boolean {
    return ((this.tiles(a)?.solid[tile] ?? 0) & (who === 'player' ? PLAYER_BIT : KEPT_BIT)) !== 0;
  }

  /**
   * Whether the way of the player is shut there for good, also by a piece that does not stand in the way yet because somebody is inside it (`settlePiece`). For whoever asks who will get to a place
   * later on, and not who can walk there now.
   */
  shuts(a: Area, tile: number): boolean {
    return ((this.tiles(a)?.solid[tile] ?? 0) & SHUT_BIT) !== 0;
  }

  /** Whether something stands there that hides what is behind it and stops blows and arrows. */
  tall(a: Area, tile: number): boolean {
    const t = this.tiles(a);
    if (!t || !(t.solid[tile]! & TALL_BIT)) return false;
    const s = t.at.get(tile)!;
    return s.kind !== 'gate' || !gateOpen(this.sim, s);
  }

  /** Whether a short step leads from one tile across its corner to another, between two tall pieces that touch there. Nothing gets through such a gap. */
  pinched(a: Area, fromX: number, fromY: number, toX: number, toY: number): boolean {
    const [x0, y0, x1, y1] = [Math.floor(fromX), Math.floor(fromY), Math.floor(toX), Math.floor(toY)];
    return x0 !== x1 && y0 !== y1 && this.tall(a, y0 * a.w + x1) && this.tall(a, y1 * a.w + x0);
  }
}

/** Whether nobody walks on from a tile to the one beside it, because of the map itself: a cliff up or down, rock, a landmark or deep water. What grows or can be broken does not count, or a gate would turn when it is gone. */
function closedByLand(a: Area, x: number, y: number, dx: number, dy: number): boolean {
  const t = (y + dy) * a.w + x + dx;
  return a.ground[t] === G.wall || a.ground[t] === G.deep || a.solid[t] !== 0 || Math.abs(heightAt(a, x + dx, y + dy) - heightAt(a, x, y)) > 1;
}

/** What decides along which axis a gate stands, and which: 0 for x, 1 for y, as in `rot % 2`. */
export interface GateLine {
  axis: 0 | 1;
  by: 'walls' | 'land';
}

/**
 * How a gate on this tile has to stand so that it is in line with what is beside it. Null if that decides nothing, as at a corner or in the open.
 * The axis with more walls and gates has it, be they ruined or only marked out. If both have as many, it is the one on which the gate closes a gap.
 */
export function gateLine(sim: Sim, a: Area, x: number, y: number): GateLine | null {
  const wall = (dx: number, dy: number): boolean => {
    const s = sim.base.at(a, (y + dy) * a.w + x + dx);
    return s !== null && FENCES.has(s.kind);
  };
  const shut = (dx: number, dy: number): boolean => wall(dx, dy) || closedByLand(a, x, y, dx, dy);
  const walls = Number(wall(-1, 0)) + Number(wall(1, 0)) - Number(wall(0, -1)) - Number(wall(0, 1));
  const more = walls || Number(shut(-1, 0) && shut(1, 0)) - Number(shut(0, -1) && shut(0, 1));
  return more ? { axis: more > 0 ? 0 : 1, by: walls ? 'walls' : 'land' } : null;
}

/** How a gate stands that was turned like this: in line with what is beside it, and otherwise as it was turned. */
export const gateTurn = (line: GateLine | null, rot: Turn): Turn => (line ? (((rot & 2) | line.axis) as Turn) : rot);

/**
 * Whether the player sees what happens at a place, be it to somebody or to something built. Whatever is tall hides its own middle, so any side of
 * it will do.
 */
export function seesPlace(sim: Sim, at: Point): boolean {
  const a = sim.area;
  const tile = Math.floor(at.y) * a.w + Math.floor(at.x);
  if (!sim.base.tall(a, tile)) return sees(sim, at);
  const { x0, y0, x1, y1 } = coveredBy(sim.base.at(a, tile)!);
  const p = sim.state.player;
  const beside = p.x < x0 ? x0 - SKIN : p.x > x1 ? x1 + SKIN : null;
  const before = p.y < y0 ? y0 - SKIN : p.y > y1 ? y1 + SKIN : null;
  for (let x = x0; before !== null && x < x1; x++) if (sees(sim, { x: x + 0.5, y: before })) return true;
  for (let y = y0; beside !== null && y < y1; y++) if (sees(sim, { x: beside, y: y + 0.5 })) return true;
  // The corner of a closed ring shows none of its sides to those inside, only the edge where its neighbours meet.
  return beside !== null && before !== null && sees(sim, { x: beside, y: before });
}
/** Just outside the side of a piece, in metres. */
const SKIN = 0.05;

export const pieceById = (sim: Sim, id: number): Structure | null => sim.state.structures.find((s) => s.id === id) ?? null;

/** Everything here that can be attacked: finished pieces, whether they block or not. `sim.breakables` has those of them that a Breaker goes for. */
export const breakable = (sim: Sim, area: AreaId = sim.state.player.area): Structure[] => sim.state.structures.filter((s) => s.done && s.area === area);

/** The tiles that a piece stands on. */
export const tilesUnder = (sim: Sim, s: Structure): number[] => tilesOf(sim.areaOf(s.area), coveredBy(s));

/**
 * The tiles along the sides of a piece from which it is one step away. One that only touches a corner can lie outside of the walls that the piece
 * stands against, and one at the foot or the top of a cliff is no way to it either.
 */
export function tilesAround(sim: Sim, s: Structure): number[] {
  const a = sim.areaOf(s.area);
  const { x0, y0, x1, y1 } = coveredBy(s);
  const h = heightAt(a, x0, y0);
  const under = new Set(tilesUnder(sim, s));
  return [{ x0: x0 - 1, y0, x1: x1 + 1, y1 }, { x0, y0: y0 - 1, x1, y1: y1 + 1 }].flatMap((r) => tilesOf(a, r)).filter((t) => !under.has(t) && Math.abs(a.height[t]! - h) <= 1);
}

/** A finished shelter this near to the player, or null. */
export function shelterNear({ state: { structures, player } }: Sim, within: number = BUILD.reach): Structure | null {
  // In the rain every picture asks this, so like `has` nothing is made for it but to measure how far a shelter is.
  for (const s of structures) if (s.kind === 'shelter' && s.done && !isRuin(s) && s.area === player.area && gapTo(s, player) <= within) return s;
  return null;
}

/** Why something cannot be put down. */
export type PlaceProblem = 'offMap' | 'far' | 'water' | 'rock' | 'uneven' | 'overgrown' | 'taken' | 'player' | 'landmark' | 'keepFree' | 'grave' | 'underground';

/**
 * Whether a ghost may be put down with its north-west corner on this tile: null for yes, or what is wrong. Only reads the state, so the screens,
 * the automated player and the command all get the same answer. A Kept in the way does not matter, because a ghost stops nobody. `but` is a piece
 * that is about to leave its place, and so is in nobody's way.
 */
export function canPlace(sim: Sim, kind: StructureKind, x: number, y: number, rot: Turn, but: Structure | null = null): PlaceProblem | null {
  const a = sim.area;
  const p = sim.state.player;
  const r = footprint(kind, x, y, rot);
  // Whoever shut a passage behind them would shut in those who are taken there.
  if (a.cave) return 'underground';
  // The outermost tiles are the edge of the world.
  if (r.x0 < 1 || r.y0 < 1 || r.x1 > a.w - 1 || r.y1 > a.h - 1) return 'offMap';
  const near = { x: Math.max(r.x0, Math.min(r.x1, p.x)), y: Math.max(r.y0, Math.min(r.y1, p.y)) };
  if (Math.hypot(near.x - p.x, near.y - p.y) > BUILD.placeReach) return 'far';
  const tiles = tilesOf(a, r);
  const some = (is: (tile: number) => boolean) => tiles.some(is);
  if (some((t) => a.ground[t] === G.deep || a.ground[t] === G.shallow)) return 'water';
  if (some((t) => a.ground[t] === G.wall)) return 'rock';
  if (some((t) => a.solid[t] !== 0)) return 'landmark';
  if (some((t) => a.height[t] !== a.height[tiles[0]!])) return 'uneven';
  if (some((t) => ![null, but].includes(sim.base.at(a, t)))) return 'taken';
  if (some((t) => sim.nodeOn(a, t) !== null)) return 'overgrown';
  if (some((t) => t === Math.floor(p.y) * a.w + Math.floor(p.x))) return 'player';
  if ([...a.doors, ...a.stations].some((d) => Math.hypot(Math.max(r.x0 - d.x, 0, d.x - r.x1), Math.max(r.y0 - d.y, 0, d.y - r.y1)) < BUILD.keepFree)) return 'keepFree';
  if (restingAt(sim, a.id).some((o) => Math.hypot(Math.max(r.x0 - o.x, 0, o.x - r.x1), Math.max(r.y0 - o.y, 0, o.y - r.y1)) < RUIN.keepFree)) return 'grave';
  return null;
}

/**
 * Whether something keeps a plant from coming back: anything built on the same spot, and for a tree also what stands near, unless that is a ruin. Where the dead and their journals lie
 * nothing grows either, or the next one could not get to them any more.
 */
export function inTheWayOf(sim: Sim, area: AreaId, n: MapNode): boolean {
  const { structures } = sim.state;
  const tree = NODES[n.kind].harvest === 'chop';
  return structures.some((s) => s.area === area && (gapTo(s, { x: Math.floor(n.x) + 0.5, y: Math.floor(n.y) + 0.5 }) === 0 || (tree && s.done && !isRuin(s) && gapTo(s, n) < BUILD.clearing)))
    || restingAt(sim, area).some((at) => Math.hypot(at.x - n.x, at.y - n.y) < NODES[n.kind].radius + RUIN.keepFree);
}

/** Where the remains of somebody lie on a map, and the journals, and the grave markers. */
export const restingAt = (sim: Sim, area: AreaId): Point[] => sim.state.fallen.flatMap((o) => [o, o.journal]).filter((o) => o.area === area);

/** How far it has come: 0 only marked out, 1 begun, 2 at least half done, 3 finished. */
export function buildStage(s: Structure): 0 | 1 | 2 | 3 {
  if (s.done) return 3;
  const sum = (of: Partial<Record<ItemId, number>>) => Object.values(of).reduce((a, b) => a + b, 0);
  const n = sum(s.put);
  return n === 0 ? 0 : n * 2 < sum(STRUCTURES[s.kind].cost) ? 1 : 2;
}

/** How badly a finished piece is hurt: 0 not at all, then three states. In the last one it is about to fall, or it is a trap that is not good for another use. */
export function damageState(s: Structure): 0 | 1 | 2 | 3 {
  const part = s.done ? s.hp / STRUCTURES[s.kind].hp : 1;
  const uses = USES[s.kind];
  if (uses && part <= 1 / 3) return s.hp * uses >= STRUCTURES[s.kind].hp ? 2 : 3;
  return part >= 1 ? 0 : part > 2 / 3 ? 1 : part > 1 / 3 ? 2 : 3;
}

const seconds = (n: number) => Math.round(n * TICK_RATE);

/** Pieces of wood that are still whole in a fire, the one that burns now not counted. */
const woodLeft = (sim: Sim, s: Structure) => Math.floor(Math.max(0, (s.burns ?? 0) - sim.state.tick) / seconds(FIRE.burns));

/** Whole waters in a collector. A little slack, because it fills in tiny steps. */
export const waterIn = (s: Structure): number => Math.floor((s.water ?? 0) + 1e-6);

/** How many pieces of meat on a rack are dry. */
export const dryOn = (sim: Sim, s: Structure): number => (s.hung ?? []).filter((t) => t <= sim.state.tick).length;

/** What comes out of a piece when it is taken down or broken. Never less than what was put in and not used up. */
export function contents(sim: Sim, s: Structure): Stack[] {
  const dry = dryOn(sim, s);
  const out: Stack[] = [
    ...(s.box ?? []),
    { item: RACK.to, n: dry },
    { item: RACK.from, n: (s.hung?.length ?? 0) - dry },
    { item: COLLECTOR.item, n: waterIn(s) },
    { item: SNARE.item, n: s.caught ? SNARE.n : 0 },
    { item: FIRE.fuel, n: s.kind === 'campfire' ? woodLeft(sim, s) : 0 },
  ];
  return out.filter((o) => o.n > 0);
}

/** What happens to a piece is only told on the map that the player is on: under the ground nobody hears what goes on above. */
const tell = (sim: Sim, s: Structure, e: SimEvent): void => void (s.area === sim.state.player.area && sim.emit(e));

/** Takes a piece off the map. What was in it is up to the caller. */
export function removePiece(sim: Sim, s: Structure, broken: boolean): void {
  sim.state.structures.splice(sim.state.structures.indexOf(s), 1);
  sim.base.refresh();
  tell(sim, s, { type: 'pieceGone', id: s.id, kind: s.kind, ...middleOf(s), broken });
}

/** Damage from any source. `dx`, `dy` is the way that the blow goes, and `knock` says that it is only to try the walls. A ghost cannot be hurt. Returns true if that broke it. */
export function hurtStructure(sim: Sim, s: Structure, damage: number, dx = 0, dy = 0, knock = false): boolean {
  if (!s.done || s.hp <= 0) return false;
  const was = damageState(s);
  s.hp -= damage;
  tell(sim, s, { type: 'pieceHit', id: s.id, kind: s.kind, ...middleOf(s), dx, dy, damage, ...(knock && { knock }) });
  if (s.hp > 0) {
    // Those who only try the walls have a sound of their own, and never bring one down.
    if (!knock && was < 3 && damageState(s) === 3) tell(sim, s, { type: 'pieceGives', id: s.id, kind: s.kind, ...middleOf(s) });
    return false;
  }
  s.hp = 0;
  const at = middleOf(s);
  const inside = contents(sim, s);
  removePiece(sim, s, true);
  for (const { item, n, wear } of inside) spill(sim, s.area, at.x, at.y, item, n, undefined, wear);
  return true;
}

/** Whether nobody that it would stop is inside it, nor anyone who has been beaten: those are gone after a moment. Uses the same square as `canStand`, or a body at the edge could not move any more. */
function empty(sim: Sim, s: Structure): boolean {
  const { x0, y0, x1, y1 } = coveredBy(s);
  const outside = (b: Point, r: number) => b.x + r < x0 - 0.01 || b.x - r > x1 + 0.01 || b.y + r < y0 - 0.01 || b.y - r > y1 + 0.01;
  const { player: p, kept, animals } = sim.state;
  return (p.area !== s.area || STRUCTURES[s.kind].blocks !== 'all' || outside(p, PLAYER.radius)) && kept.every((k) => k.area !== s.area || outside(k, KEPT[k.type].radius)) && animals.every((k) => k.area !== s.area || outside(k, ANIMALS[k.kind].radius));
}

/** Makes a finished piece stand in the way, as soon as nobody is inside it. Whoever is there is neither pushed nor shut in: they walk out first. */
export function settlePiece(sim: Sim, s: Structure): void {
  if (s.solid || !s.done || STRUCTURES[s.kind].blocks === 'none' || !empty(sim, s)) return;
  s.solid = true;
  sim.base.refresh();
  const a = sim.areaOf(s.area);
  const tiles = new Set(tilesOf(a, coveredBy(s)));
  const inside = (at: Point) => tiles.has(Math.floor(at.y) * a.w + Math.floor(at.x));
  // Nobody goes on walking toward a way that is shut now.
  for (const k of sim.state.kept) {
    if (k.area !== s.area || !k.route.some(inside)) continue;
    k.route = [];
    k.plan = 0;
  }
  if (STRUCTURES[s.kind].blocks === 'all') for (const d of sim.state.drops) if (d.area === s.area && inside(d)) Object.assign(d, beside(sim, a, s));
}

/** The free place around a piece that is nearest to the player, for what would otherwise lie under it. */
function beside(sim: Sim, a: Area, s: Structure): Point {
  const p = sim.state.player;
  const { x0, y0, x1, y1 } = coveredBy(s);
  const h = heightAt(a, x0, y0);
  let best = { x: p.x, y: p.y };
  let least = Infinity;
  for (let y = y0 - 1; y <= y1; y++) {
    for (let x = x0 - 1; x <= x1; x++) {
      const at = { x: x + 0.5, y: y + 0.5 };
      const d = Math.hypot(at.x - p.x, at.y - p.y);
      if (d >= least || !canStand(sim, a, at.x, at.y, 0.15, h)) continue;
      least = d;
      best = at;
    }
  }
  return best;
}

/** Whether a trap would still work. Its last bit of health is what is left to repair. */
export const armed = (s: Structure): boolean => s.hp > 1;

/** One use of a trap. */
const wear = (s: Structure): void => void (s.hp = Math.max(1, s.hp - STRUCTURES[s.kind].hp / USES[s.kind]!));

function spring(sim: Sim, s: Structure, k: Kept): void {
  const at = middleOf(s);
  const v = Math.hypot(k.vx, k.vy);
  // Back the way it came, or off the spikes if it stood still.
  const out = v > 0.2 ? { x: -k.vx / v, y: -k.vy / v } : { x: k.x - at.x, y: k.y - at.y };
  const d = Math.hypot(out.x, out.y) || 1;
  wear(s);
  s.ready = sim.state.tick + seconds(SPIKES.rearm);
  sim.emit({ type: 'sprung', id: s.id, ...at });
  hurtKept(sim, k, SPIKES.damage, out.x / d, out.y / d, 'trap');
}

/** Lets a collector fill up to this tick, at the rate of the weather that there is now. */
function fill(sim: Sim, s: Structure, until: number): void {
  const passed = Math.max(0, until - s.since!) / TICK_RATE;
  s.water = Math.min(COLLECTOR.holds, s.water! + passed / (raining(sim, s.area) ? COLLECTOR.inRain : COLLECTOR.every));
  s.since = until;
}

/** The same for all of them, right before the weather changes: how fast they fill depends on it. */
export function fillCollectors(sim: Sim, until: number): void {
  for (const s of sim.state.structures) if (s.done && !isRuin(s) && s.kind === 'collector' && s.since! < until) fill(sim, s, until);
}

/** Everything that structures do by themselves. Works from the clock alone, so it comes to the same after time was skipped. */
export function stepStructures(sim: Sim): void {
  const { tick, structures, player, kept } = sim.state;
  for (const s of structures) {
    if (!s.done) continue;
    const here = s.area === player.area;
    if (here && !s.solid) settlePiece(sim, s);
    if (isRuin(s)) continue;
    if (s.kind === 'collector') {
      fill(sim, s, tick);
    } else if (s.kind === 'snare') {
      while (!s.caught && tick >= s.next!) {
        if (armed(s) && sim.rng.chance(SNARE.chance)) {
          s.caught = true;
          wear(s);
        } else s.next! += seconds(SNARE.every);
      }
    } else if (s.kind === 'spikeTrap' && here && armed(s) && tick >= (s.ready ?? 0)) {
      const k = kept.find((o) => o.area === s.area && o.mode !== 'down' && gapTo(s, o) === 0);
      if (k) spring(sim, s, k);
    }
  }
  if (tick >= sim.base.due) sim.base.refresh();
}
