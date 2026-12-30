import { Group, Matrix4, Quaternion, Vector3, type Material } from 'three';
import type { TraceKind } from '../data/attention.ts';
import type { Sim } from '../sim/sim.ts';
import type { Trace } from '../sim/types.ts';
import { groundY } from './actors.ts';
import { traceGeometry } from './models/traces.ts';
import { Batch, type View } from './props.ts';

const UP = new Vector3(0, 1, 0);
const pos = new Vector3();
const one = new Vector3(1, 1, 1);
const q = new Quaternion();
const m4 = new Matrix4();
/** How far outside the picture something is still drawn, in metres. */
const MARGIN = 3;
/** Just above the ground, or the two would flicker. */
const LIFT = 0.012;

/** Draws footprints, survey flags and lids. One draw call for each kind that is in the picture, and none where there is nothing. */
export class TracesView {
  readonly group = new Group();
  private batches = new Map<TraceKind, Batch>();
  private last: readonly Trace[] | null = null;
  private n = -1;
  private newest: Trace | undefined;
  private from = { x: 1e9, z: 1e9 };

  constructor(private material: Material) {}

  /** Makes each model that this game asks for, one at a time. */
  models(sim: Sim): (() => void)[] {
    return [...new Set(sim.state.traces.filter((t) => t.area === sim.area.id).map((t) => t.kind))].map((kind) => () => void this.batch(kind));
  }

  update(sim: Sim, view: View): void {
    const { traces } = sim.state;
    const newest = traces.at(-1);
    const moved = Math.abs(view.x - this.from.x) + Math.abs(view.z - this.from.z) > MARGIN / 2;
    if (!moved && traces === this.last && traces.length === this.n && newest === this.newest) return;
    Object.assign(this, { last: traces, n: traces.length, newest });
    this.from = { x: view.x, z: view.z };
    const range = Math.hypot(view.halfW, view.halfH) + MARGIN;
    for (const b of this.batches.values()) b.n = 0;
    for (const t of traces) {
      if (t.area !== sim.area.id || Math.hypot(t.x - view.x, t.y - view.z) > range) continue;
      m4.compose(pos.set(t.x, groundY(sim.area, t.x, t.y) + LIFT, t.y), q.setFromAxisAngle(UP, -t.facing), one);
      this.batch(t.kind).add(m4.elements);
    }
    for (const b of this.batches.values()) {
      b.seen = b.n;
      b.flush();
    }
  }

  private batch(kind: TraceKind): Batch {
    let b = this.batches.get(kind);
    if (!b) this.batches.set(kind, (b = new Batch(this.group, traceGeometry(kind), this.material, false, 8)));
    return b;
  }
}
