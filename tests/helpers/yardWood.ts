/*
 * The wood of the yardstick (`yardstick.ts`), and how one looks through it. All of this is a copy of how the game did it when the yardstick was made (#114): the same steps,
 * the same look-ups, spread over files in the same way. It must stay as it is, also when the game goes on, because limits are counted in it.
 */

export interface Spot { x: number; y: number }
export type Kind = 'trunk' | 'stone' | 'fern';
export interface Thing extends Spot { tile: number; kind: Kind }
export interface Land { id: string; w: number; h: number; height: Uint8Array; ground: Uint8Array; solid: Uint8Array; at: Int32Array; things: Thing[]; cave?: { rooms: Uint8Array } }
interface Built { at: Map<number, { kind: string }>; solid: Uint8Array }

export const KINDS: Record<Kind, { name: string; radius: number; hides: boolean }> = {
  trunk: { name: 'Trunk', radius: 0.36, hides: true },
  stone: { name: 'Stone', radius: 0.4, hides: false },
  fern: { name: 'Fern', radius: 0, hides: false },
};
export const REACH: Partial<Record<Kind, number>> = { trunk: 0.9, fern: 0.7 };
export const LOOK = { shoulder: 0.3, lean: 0.15, day: 24, moves: 0.3, litUntil: 0.35 };
export const DAY = { length: 480, dawnEnds: 40, duskStarts: 300, nightStarts: 340 };
export const LAMPS: Record<string, { radius: number }> = { bare: { radius: 4 }, torch: { radius: 7 }, lantern: { radius: 11 } };

const W = 64;
const lands = new Map<string, Land>();

export function getLand(id: string): Land {
  let land = lands.get(id);
  if (!land) lands.set(id, (land = grow(id)));
  return land;
}

function grow(id: string): Land {
  let seed = 7;
  const rnd = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  const land: Land = { id, w: W, h: W, height: new Uint8Array(W * W), ground: new Uint8Array(W * W), solid: new Uint8Array(W * W), at: new Int32Array(W * W).fill(-1), things: [] };
  for (let tile = 0; tile < W * W; tile++) {
    land.height[tile] = 4 + Math.floor(rnd() * 2);
    if (rnd() > 0.16) continue;
    const pick = rnd();
    land.at[tile] = land.things.length;
    land.things.push({ tile, x: (tile % W) + 0.2 + rnd() * 0.6, y: Math.floor(tile / W) + 0.2 + rnd() * 0.6, kind: pick < 0.45 ? 'trunk' : pick < 0.6 ? 'stone' : 'fern' });
  }
  return land;
}

export function heightOn(a: Land, tx: number, ty: number): number {
  if (tx < 0 || ty < 0 || tx >= a.w || ty >= a.h) return 0;
  return a.height[ty * a.w + tx]!;
}

export function blind(a: Land, tile: number): boolean {
  return a.ground[tile] === 9 || a.solid[tile] === 2;
}

/** What is built in the wood: a few walls. */
export class Walls {
  private areas = new Map<string, Built>();
  private last: { id: string; tiles: Built } | null = null;

  constructor(a: Land) {
    const built: Built = { at: new Map(), solid: new Uint8Array(a.w * a.h) };
    for (let i = 0; i < 12; i++) {
      const tile = (20 + i) * a.w + 20;
      built.at.set(tile, { kind: 'wall' });
      built.solid[tile] = 7;
    }
    this.areas.set(a.id, built);
  }

  private tiles(a: Land): Built | null {
    if (this.last?.id === a.id) return this.last.tiles;
    const tiles = this.areas.get(a.id);
    if (!tiles) return null;
    this.last = { id: a.id, tiles };
    return tiles;
  }

  tall(a: Land, tile: number): boolean {
    const t = this.tiles(a);
    if (!t || !(t.solid[tile]! & 4)) return false;
    return t.at.get(tile)!.kind !== 'gate';
  }

  pinched(a: Land, fromX: number, fromY: number, toX: number, toY: number): boolean {
    const [x0, y0, x1, y1] = [Math.floor(fromX), Math.floor(fromY), Math.floor(toX), Math.floor(toY)];
    return x0 !== x1 && y0 !== y1 && this.tall(a, y0 * a.w + x1) && this.tall(a, y1 * a.w + x0);
  }
}

export class Wood {
  state = {
    tick: 4500,
    player: { x: W / 2 + 0.7, y: W / 2 + 0.7, area: 'wood', weapon: 'none', pack: [{ item: 'wood', n: 3 }, { item: 'stone', n: 2 }] },
    gone: { wood: {} } as Record<string, Record<number, { back?: number }>>,
    lamps: [] as (Spot & { kind: string })[],
  };
  walls = new Walls(this.area);
  clearFor = LOOK.day;

  get area(): Land {
    return getLand(this.state.player.area);
  }

  thingOn(a: Land, tile: number): Thing | null {
    const i = a.at[tile];
    if (i === undefined || i < 0) return null;
    return this.state.gone[a.id]?.[tile]?.back === undefined ? a.things[i]! : null;
  }
}

export function lineOpen(wood: Wood, a: Land, from: Spot, to: Spot, blocks: 'sight' | 'walk'): boolean {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const d = Math.hypot(dx, dy);
  const steps = Math.ceil(d / 0.4);
  let last = a.height[Math.floor(from.y) * a.w + Math.floor(from.x)] ?? 0;
  const eye = last + 3;
  for (let i = 1; i <= steps; i++) {
    const x = from.x + (dx * i) / steps;
    const y = from.y + (dy * i) / steps;
    if (blocks === 'sight' && wood.walls.pinched(a, x - dx / steps, y - dy / steps, x, y)) return false;
    if (i === steps) break;
    const tile = Math.floor(y) * a.w + Math.floor(x);
    const h = a.height[tile] ?? 0;
    const n = wood.thingOn(a, tile);
    const def = n ? KINDS[n.kind] : null;
    const onThing = n !== null && def !== null && def.radius > 0 && Math.hypot(x - n.x, y - n.y) < def.radius + (blocks === 'walk' ? 0.32 : 0.05);
    if (blocks === 'sight') {
      if (h > eye || blind(a, tile) || wood.walls.tall(a, tile) || (onThing && def!.hides)) return false;
    } else {
      if (Math.abs(h - last) > 1 || onThing) return false;
      last = h;
    }
  }
  return true;
}
