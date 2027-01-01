import { BRUSHES, IN_FOG, LOOMS, SIGN, SIGNS, type SignName } from '../data/cues.ts';
import { DT } from '../data/tuning.ts';
import { FOG } from '../data/weather.ts';
import type { Sim } from '../sim/sim.ts';
import { isPeaceful } from '../sim/systems/foes.ts';
import { sees } from '../sim/systems/light.ts';
import { lostInFog } from '../sim/systems/weather.ts';
import type { Kept } from '../sim/types.ts';

/** Someone went through leaves, seen or not. */
export interface Brushed {
  tile: number;
  tree: boolean;
  dx: number;
  dy: number;
}

/** What one of them is known by. */
interface Trail {
  /** Seconds out of sight. */
  hidden: number;
  /** Seconds until it is heard again. */
  next: number;
  /** The plant that it touches, or -1, and the seconds since it last touched one. */
  tile: number;
  since: number;
  /** The fog has hidden it, and seconds until it may be announced again when it comes out. */
  lost: boolean;
  loomed: number;
}

const TREES: ReadonlySet<string> = new Set(['pine', 'birch', 'paleTree']);

/**
 * Listens for what the Kept do between the things that the sim reports: they walk, brush against leaves, or stand there. Those that cannot
 * be seen are heard now and then. In fog those who are too far off to be seen in any light are heard as well, and whoever comes
 * out of it is at once. That the first have no mark and come from no side is for `Game.playAt` to see to. This is only sound and picture, so it is worked out here and never saved.
 */
export class Signs {
  private trails = new WeakMap<Kept, Trail>();
  private quiet = 0;

  /** Call once after each tick. At most one sign comes back; `brushed` is told of every plant that someone runs into. */
  step(sim: Sim, brushed: (b: Brushed) => void): { sound: SignName | 'snap'; x: number; y: number } | null {
    const p = sim.state.player;
    this.quiet -= DT;
    let first: { k: Kept; trail: Trail; sound: SignName; lost: boolean; every: number } | null = null;
    let looms: { k: Kept; trail: Trail; d: number } | null = null;
    for (const k of sim.state.kept) {
      // Nobody has to be warned of whoever comes to a table, or stands in a doorway with a spoon.
      if (k.area !== p.area || k.dead || isPeaceful(k)) continue;
      let trail = this.trails.get(k);
      if (!trail) this.trails.set(k, (trail = { hidden: 0, next: 0, tile: -1, since: 99, lost: false, loomed: 0 }));
      const d = Math.hypot(k.x - p.x, k.y - p.y);
      const moves = Math.hypot(k.x - k.prevX, k.y - k.prevY) > SIGN.moves * DT;
      trail.since += DT;
      trail.next -= DT;
      if (moves) this.touch(sim, k, trail, brushed);
      trail.loomed -= DT;
      const lost = lostInFog(sim, k);
      if (lost) trail.lost = true;
      // Farther off than that the fog has lifted, and nobody has come.
      else if (!trail.lost || trail.loomed > 0 || d > FOG.sight || k.mode === 'down') trail.lost = false;
      else if (!looms || d < looms.d) looms = { k, trail, d };
      if (d > (lost ? IN_FOG : SIGNS.brush).within || sees(sim, k)) {
        trail.hidden = 0;
        continue;
      }
      trail.hidden += DT;
      // The hiss of leaves is too high to come through fog (`DULLED`).
      const sound: SignName = !moves ? 'murmur' : trail.since < SIGN.leaves && !lost ? 'brush' : 'tread';
      // One that has stopped is not heard right away, but when it starts to move again it is.
      const every = Math.max(SIGNS[sound].every, lost ? IN_FOG.every : 0);
      const wait = moves ? Math.min(trail.next, every) : trail.next;
      trail.next = wait;
      if (trail.hidden < SIGN.after || wait > 0 || this.quiet > 0 || (!lost && d > SIGNS[sound].within)) continue;
      // The one that has waited longest, so that each of a group has its turn. Whoever is near enough to be marked comes before those in the fog.
      if (!first || (lost === first.lost ? wait < first.trail.next : first.lost)) first = { k, trail, sound, lost, every };
    }
    // This cannot wait for its turn.
    if (looms) {
      const { k, trail } = looms;
      Object.assign(trail, { lost: false, loomed: LOOMS.every });
      this.quiet = SIGN.apart;
      return { sound: 'snap', x: k.x, y: k.y };
    }
    if (!first) return null;
    const { k, trail, sound, every } = first;
    // Not all at the same beat.
    trail.next = every * (0.85 + ((k.id * 7) % 10) / 33);
    this.quiet = SIGN.apart;
    return { sound, x: k.x, y: k.y };
  }

  private touch(sim: Sim, k: Kept, trail: Trail, brushed: (b: Brushed) => void): void {
    const a = sim.area;
    const tx = Math.floor(k.x);
    const ty = Math.floor(k.y);
    let near = -1;
    for (let y = Math.max(0, ty - 1); y <= Math.min(a.h - 1, ty + 1); y++) {
      for (let x = Math.max(0, tx - 1); x <= Math.min(a.w - 1, tx + 1); x++) {
        const n = sim.nodeOn(a, y * a.w + x);
        const reach = n && BRUSHES[n.kind];
        if (!reach || Math.hypot(n.x - k.x, n.y - k.y) > reach) continue;
        trail.since = 0;
        // Once on the way past each plant, also between two that stand close together.
        if (n.tile === trail.tile) near = -2;
        else if (near === -1) near = n.tile;
      }
    }
    if (near === -2) return;
    trail.tile = near;
    if (near < 0) return;
    const len = Math.hypot(k.x - k.prevX, k.y - k.prevY);
    brushed({ tile: near, tree: TREES.has(a.nodes[a.nodeAt[near]!]!.kind), dx: (k.x - k.prevX) / len, dy: (k.y - k.prevY) / len });
  }
}
