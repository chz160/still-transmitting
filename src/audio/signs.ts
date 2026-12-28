import { BRUSHES, SIGN, SIGNS, type SignName } from '../data/cues.ts';
import { DT } from '../data/tuning.ts';
import type { Sim } from '../sim/sim.ts';
import { sees } from '../sim/systems/light.ts';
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
}

const TREES: ReadonlySet<string> = new Set(['pine', 'birch', 'paleTree']);

/**
 * Listens for what the Kept do between the things that the sim reports: they walk, brush against leaves, or stand there. Those that cannot
 * be seen are heard now and then. This is only sound and picture, so it is worked out here and never saved.
 */
export class Signs {
  private trails = new WeakMap<Kept, Trail>();
  private quiet = 0;

  /** Call once after each tick. At most one sign comes back; `brushed` is told of every plant that someone runs into. */
  step(sim: Sim, brushed: (b: Brushed) => void): { sound: SignName; x: number; y: number } | null {
    const p = sim.state.player;
    this.quiet -= DT;
    let first: { k: Kept; trail: Trail; sound: SignName } | null = null;
    for (const k of sim.state.kept) {
      if (k.area !== p.area || k.dead) continue;
      let trail = this.trails.get(k);
      if (!trail) this.trails.set(k, (trail = { hidden: 0, next: 0, tile: -1, since: 99 }));
      const d = Math.hypot(k.x - p.x, k.y - p.y);
      const moves = Math.hypot(k.x - k.prevX, k.y - k.prevY) > SIGN.moves * DT;
      trail.since += DT;
      trail.next -= DT;
      if (moves) this.touch(sim, k, trail, brushed);
      if (d > SIGNS.brush.within || sees(sim, k)) {
        trail.hidden = 0;
        continue;
      }
      trail.hidden += DT;
      const sound: SignName = !moves ? 'murmur' : trail.since < SIGN.leaves ? 'brush' : 'tread';
      // One that has stopped is not heard right away, but when it starts to move again it is.
      const wait = moves ? Math.min(trail.next, SIGNS[sound].every) : trail.next;
      trail.next = wait;
      if (trail.hidden < SIGN.after || wait > 0 || this.quiet > 0 || d > SIGNS[sound].within) continue;
      // The one that has waited longest, so that each of a group has its turn.
      if (!first || wait < first.trail.next) first = { k, trail, sound };
    }
    if (!first) return null;
    const { k, trail, sound } = first;
    // Not all at the same beat.
    trail.next = SIGNS[sound].every * (0.85 + ((k.id * 7) % 10) / 33);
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
