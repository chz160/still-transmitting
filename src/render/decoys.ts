import { Group, Mesh, MeshBasicMaterial, RingGeometry, type Material } from 'three';
import { DECOY } from '../data/gear.ts';
import { DT } from '../data/tuning.ts';
import type { Sim } from '../sim/sim.ts';
import { sees } from '../sim/systems/light.ts';
import { groundY } from './actors.ts';
import { flashes } from './flashes.ts';
import { tinGeometry } from './models/tools.ts';

/** How high it flies, in metres. */
const ARC = 1.6;
/** The part of each beat in which it shakes, how far it leans then, and how often. */
const SHAKE = { of: 0.55, lean: 0.4, times: 5, hop: 0.12 };
/** The ring on the ground that goes out from it with every beat, or stands still for those who want less flashing. Radii in metres. */
const RING = { from: 0.45, to: 2.1, still: 1.1, wide: 0.14, bright: 0.75 };

interface One {
  tin: Mesh;
  ring: Mesh<RingGeometry, MeshBasicMaterial>;
}

/** Tins that fly, rattle and shake. What is heard is seen at the same moment: the ring starts with the sound. */
export class DecoysView {
  readonly group = new Group();
  private readonly all = new Map<number, One>();
  private readonly circle = new RingGeometry(1 - RING.wide, 1, 24).rotateX(-Math.PI / 2);

  constructor(private readonly material: Material) {}

  /** `calm` is for whoever asked for less motion: then it leans over once a beat instead of shaking. */
  update(sim: Sim, alpha: number, calm: boolean): void {
    const a = sim.area;
    for (const [id, { tin, ring }] of this.all) {
      if (sim.state.decoys.some((d) => d.id === id && d.area === a.id)) continue;
      tin.removeFromParent();
      ring.removeFromParent();
      ring.material.dispose();
      this.all.delete(id);
    }
    for (const d of sim.state.decoys) {
      if (d.area !== a.id) continue;
      let one = this.all.get(d.id);
      if (!one) {
        const tin = new Mesh(tinGeometry(), this.material);
        tin.castShadow = true;
        tin.rotation.y = d.id * 1.7;
        const ring = new Mesh(this.circle, new MeshBasicMaterial({ color: 0xffe2a0, transparent: true, depthWrite: false }));
        ring.renderOrder = 2;
        this.all.set(d.id, (one = { tin, ring }));
        this.group.add(tin, ring);
      }
      const { tin, ring } = one;
      const y = groundY(a, d.x, d.y);
      const far = Math.hypot(d.x - d.from.x, d.y - d.from.y) / DECOY.throws;
      const flight = DECOY.flight * Math.max(DECOY.shortest, far);
      const gone = Math.max(0, Math.min(1, 1 - (d.air - alpha * DT) / flight));
      if (d.air > 0) {
        const y0 = groundY(a, d.from.x, d.from.y) + 1;
        tin.position.set(d.from.x + (d.x - d.from.x) * gone, y0 + (y - y0) * gone + Math.sin(gone * Math.PI) * ARC * far, d.from.y + (d.y - d.from.y) * gone);
        tin.rotation.z = gone * Math.PI * 2 * Math.ceil(far);
        ring.visible = false;
        continue;
      }
      const beat = (((DECOY.rattles - d.left + alpha * DT) / DECOY.beat) % 1 + 1) % 1;
      const k = Math.max(0, 1 - beat / SHAKE.of);
      tin.rotation.z = Math.sin((beat / SHAKE.of) * Math.PI * (calm ? 1 : SHAKE.times * 2)) * SHAKE.lean * (calm ? 0.5 : 1) * k;
      tin.position.set(d.x, y + (calm ? 0 : Math.abs(Math.sin((beat / SHAKE.of) * Math.PI * SHAKE.times)) * SHAKE.hop * k), d.y);
      // Out of the player's sight it would shine through the dark. There a mark at the edge says it.
      ring.visible = sees(sim, d);
      const steady = flashes.steady;
      ring.scale.setScalar(steady ? RING.still : RING.from + (RING.to - RING.from) * Math.sqrt(beat));
      ring.material.opacity = RING.bright * (steady ? 0.7 : 1 - beat);
      ring.position.set(d.x, y + 0.05, d.y);
    }
  }

  reset(): void {
    for (const { tin, ring } of this.all.values()) {
      tin.removeFromParent();
      ring.removeFromParent();
      ring.material.dispose();
    }
    this.all.clear();
  }
}
