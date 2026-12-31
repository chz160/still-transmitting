import { STRUCTURES, type StructureKind } from '../../src/data/structures.ts';
import type { Sim } from '../../src/sim/sim.ts';
import { materials, place, work } from '../../src/sim/systems/build.ts';
import type { Structure, Turn } from '../../src/sim/types.ts';

/** The only large patch of level ground on the test island. */
export const FIELD = { x: 21, y: 33 };

/** Takes everything that grows off the map. */
export function bare(sim: Sim): Sim {
  for (const n of sim.area.nodes) sim.nodeChange(sim.area.id, n.tile).back = 1e9;
  return sim;
}

export function standAt(sim: Sim, x: number, y: number, facing = 0): void {
  Object.assign(sim.state.player, { x, y, prevX: x, prevY: y, vx: 0, vy: 0, facing, act: null, aim: null, dodge: null });
  // Nor do they go on coughing there, and be driven off.
  sim.cough = null;
  sim.tried = null;
  sim.leans = 0;
}

/** Marks a piece out, wherever the player is. */
export function mark(sim: Sim, kind: StructureKind, x: number, y: number, rot: Turn = 0): Structure {
  const p = sim.state.player;
  const was = { x: p.x, y: p.y };
  Object.assign(p, { x: x - 0.5, y: y + 0.5 });
  const s = place(sim, kind, x, y, rot);
  Object.assign(p, was);
  if (!s) throw new Error(`no room for ${kind} at ${x}, ${y}`);
  return s;
}

/** Puts in this many materials, or all of them, without touching what the player carries. */
export function fill(sim: Sim, s: Structure, n = Infinity): Structure {
  const p = sim.state.player;
  const own = p.pack;
  for (const item of materials(s.kind).slice(0, n)) {
    p.pack = [{ item, n: 1 }];
    work(sim, s.id, 'build');
  }
  p.pack = own;
  return s;
}

/** A finished piece. */
export const raise = (sim: Sim, kind: StructureKind, x: number, y: number, rot: Turn = 0): Structure => fill(sim, mark(sim, kind, x, y, rot));

/** The same, or null where there is no room for it. */
export function tryRaise(sim: Sim, kind: StructureKind, x: number, y: number, rot: Turn = 0): Structure | null {
  try {
    return raise(sim, kind, x, y, rot);
  } catch {
    return null;
  }
}

/** Takes what grows within `r` metres of a point off the map, as somebody would who wants to build there. */
export function clear(sim: Sim, x: number, y: number, r: number): void {
  for (const n of sim.area.nodes) if (Math.hypot(n.x - x, n.y - y) < r) sim.nodeChange(sim.area.id, n.tile).back = 1e9;
}

/** The tiles of a site for a base: those on its shelf, and which of them are the edge of it. */
export function shelf(s: { x: number; y: number; r: number }): { x: number; y: number; edge: boolean }[] {
  const on = (x: number, y: number) => Math.hypot(x - s.x, y - s.y) <= s.r;
  const out: { x: number; y: number; edge: boolean }[] = [];
  for (let y = Math.floor(s.y - s.r); y <= s.y + s.r; y++) {
    for (let x = Math.floor(s.x - s.r); x <= s.x + s.r; x++) if (on(x, y)) out.push({ x, y, edge: !(on(x - 1, y) && on(x + 1, y) && on(x, y - 1) && on(x, y + 1)) });
  }
  return out;
}

const HOME: StructureKind[] = ['shelter', 'campfire', 'workbench', 'storage', 'storage', 'dryingRack', 'collector', 'collector', 'standingTorch'];

/** A base on a site of the island as somebody would build it: walls along the whole edge, a gate at each ramp, and inside all that one lives by. */
export function settle(sim: Sim, site: { x: number; y: number; r: number; ways: readonly (readonly [number, number])[] }): { walls: Structure[]; gates: Structure[]; home: Structure[] } {
  clear(sim, site.x + 0.5, site.y + 0.5, site.r + 1);
  const tiles = shelf(site);
  const edge = tiles.filter((t) => t.edge);
  const gates = site.ways.map(([wx, wy]) => {
    // Where the middle of the ramp meets the edge
    const l = Math.hypot(wx - site.x, wy - site.y);
    const at = { x: site.x + ((wx - site.x) / l) * site.r, y: site.y + ((wy - site.y) / l) * site.r };
    const [t] = edge.sort((p, q) => Math.hypot(p.x - at.x, p.y - at.y) - Math.hypot(q.x - at.x, q.y - at.y));
    return raise(sim, 'gate', t!.x, t!.y);
  });
  const walls = edge.filter((t) => !gates.some((g) => g.x === t.x && g.y === t.y)).map((t) => raise(sim, 'wall', t.x, t.y));
  const home: Structure[] = [];
  // Along the walls, two steps from the gates and with room to walk between.
  const inner = tiles.filter((t) => !t.edge && gates.every((g) => Math.hypot(g.x - t.x, g.y - t.y) > 2.5)).sort((p, q) => Math.hypot(q.x - site.x, q.y - site.y) - Math.hypot(p.x - site.x, p.y - site.y));
  for (const kind of HOME) {
    for (const t of inner) {
      if (home.some((o) => Math.hypot(o.x - t.x, o.y - t.y) < 2)) continue;
      const s = tryRaise(sim, kind, t.x, t.y);
      if (!s) continue;
      home.push(s);
      break;
    }
  }
  return { walls, gates, home };
}

/** A camp of about sixty pieces around a point: a ring of walls with gates and traps, and everything else inside. Leaves out what finds no room. */
export function camp(sim: Sim, cx: number, cy: number): Structure[] {
  const out: Structure[] = [];
  const put = (kind: StructureKind, x: number, y: number, rot: Turn = 0) => {
    // Where a cliff or water is in the way, there is none.
    const s = tryRaise(sim, kind, x, y, rot);
    if (s) out.push(s);
  };
  const inside: [StructureKind, number, number][] = [
    ['shelter', -4, -4], ['campfire', 0, -1], ['campfire', 3, 3], ['storage', -1, -4], ['storage', 1, -4], ['workbench', 3, -4], ['dryingRack', 4, -2], ['collector', 4, 0],
    ['collector', -4, 1], ['standingTorch', -4, 4], ['standingTorch', 4, 4], ['snare', -2, 3],
  ];
  for (const [kind, x, y] of inside) put(kind, cx + x, cy + y);
  for (let i = -6; i <= 6; i++) {
    for (const [x, y, rot] of [[i, -6, 0], [i, 6, 0], [-6, i, 1], [6, i, 1]] as const) {
      if (rot && Math.abs(i) === 6) continue;
      put(i === 0 ? 'gate' : i % 2 ? 'wall' : 'stoneWall', cx + x, cy + y, rot);
    }
  }
  for (const [x, y] of [[0, 7], [0, -7], [7, 0], [-7, 0]] as const) put('spikeTrap', cx + x, cy + y);
  return out;
}

export const NAMES = Object.keys(STRUCTURES) as StructureKind[];
