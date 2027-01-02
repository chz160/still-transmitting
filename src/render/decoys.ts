import { BufferAttribute, BufferGeometry, Color, DynamicDrawUsage, Euler, Group, Matrix4, Mesh, MeshBasicMaterial, Quaternion, Vector3, type Material } from 'three';
import { tells } from '../data/difficulty.ts';
import { DECOY } from '../data/gear.ts';
import { DT } from '../data/tuning.ts';
import type { Sim } from '../sim/sim.ts';
import { sees } from '../sim/systems/light.ts';
import { groundY } from './actors.ts';
import { flashes } from './flashes.ts';
import { tinGeometry } from './models/tools.ts';
import { Batch } from './props.ts';

/** How high it flies, in metres. */
const ARC = 1.6;
/** The part of each beat in which it shakes, how far it leans then, and how often. */
const SHAKE = { of: 0.55, lean: 0.4, times: 5, hop: 0.12 };
/** The ring on the ground that goes out from it with every beat, or stands still for those who want less flashing. Radii in metres. */
const RING = { from: 0.45, to: 2.1, still: 1.1, wide: 0.14, bright: 0.75, parts: 24, color: new Color(0xffe2a0) };

const pos = new Vector3();
const one = new Vector3(1, 1, 1);
const turn = new Euler();
const q = new Quaternion();
const m4 = new Matrix4();

/** All rings in one mesh, each as bright as its own beat says. */
export class Rings {
  readonly mesh = new Mesh(new BufferGeometry(), new MeshBasicMaterial({ name: 'decoy ring', vertexColors: true, transparent: true, depthWrite: false }));
  private room = 0;
  private n = 0;

  constructor(private readonly tint = RING.color) {
    this.mesh.renderOrder = 2;
    this.mesh.frustumCulled = false;
  }

  /** Forgets the last frame, and has room for this many. */
  start(most: number): void {
    this.n = 0;
    if (most <= this.room) return;
    this.room = most * 2;
    const index: number[] = [];
    for (let r = 0; r < this.room; r++) {
      for (let i = 0; i < RING.parts; i++) {
        const [a, b] = [i, (i + 1) % RING.parts].map((k) => (r * RING.parts + k) * 2) as [number, number];
        index.push(a, a + 1, b, b, a + 1, b + 1);
      }
    }
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(new Float32Array(this.room * RING.parts * 6), 3).setUsage(DynamicDrawUsage));
    g.setAttribute('color', new BufferAttribute(new Float32Array(this.room * RING.parts * 8), 4).setUsage(DynamicDrawUsage));
    g.setIndex(index);
    this.mesh.geometry.dispose();
    this.mesh.geometry = g;
  }

  add(x: number, y: number, z: number, radius: number, bright: number): void {
    const { position, color } = this.mesh.geometry.attributes as { position: BufferAttribute; color: BufferAttribute };
    const { r, g, b } = this.tint;
    for (let i = 0; i < RING.parts; i++) {
      const a = (i / RING.parts) * Math.PI * 2;
      for (const [k, far] of [radius * (1 - RING.wide), radius].entries()) {
        const v = (this.n * RING.parts + i) * 2 + k;
        position.setXYZ(v, x + Math.cos(a) * far, y, z - Math.sin(a) * far);
        color.setXYZW(v, r, g, b, bright);
      }
    }
    this.n++;
  }

  flush(): void {
    this.mesh.visible = this.n > 0;
    if (!this.n) return;
    const { position, color } = this.mesh.geometry.attributes as { position: BufferAttribute; color: BufferAttribute };
    position.needsUpdate = color.needsUpdate = true;
    this.mesh.geometry.setDrawRange(0, this.n * RING.parts * 6);
  }
}

/**
 * Tins that fly, rattle and shake. What is heard is seen at the same moment: the ring starts with the sound.
 * However many lie about, they are three draw calls: tins, shadows and rings.
 */
export class DecoysView {
  readonly group = new Group();
  readonly tins: Batch;
  readonly rings = new Rings();

  constructor(material: Material) {
    this.tins = new Batch(this.group, tinGeometry(), material, true, 8);
    this.tins.flush();
    // Its program is built ahead of time, and depends on what the rings have: colours that can be seen through.
    this.rings.start(1);
    this.rings.flush();
    this.group.add(this.rings.mesh);
  }

  /** `calm` is for whoever asked for less motion: then it leans over once a beat instead of shaking. */
  update(sim: Sim, alpha: number, calm: boolean): void {
    const a = sim.area;
    const here = sim.state.decoys.filter((d) => d.area === a.id);
    this.tins.n = 0;
    this.rings.start(here.length);
    for (const d of here) {
      const y = groundY(a, d.x, d.y);
      const far = Math.hypot(d.x - d.from.x, d.y - d.from.y) / DECOY.throws;
      let lean: number;
      if (d.air > 0) {
        const flight = DECOY.flight * Math.max(DECOY.shortest, far);
        const gone = Math.max(0, Math.min(1, 1 - (d.air - alpha * DT) / flight));
        const y0 = groundY(a, d.from.x, d.from.y) + 1;
        pos.set(d.from.x + (d.x - d.from.x) * gone, y0 + (y - y0) * gone + Math.sin(gone * Math.PI) * ARC * far, d.from.y + (d.y - d.from.y) * gone);
        lean = gone * Math.PI * 2 * Math.ceil(far);
      } else {
        const beat = (((DECOY.rattles - d.left + alpha * DT) / DECOY.beat) % 1 + 1) % 1;
        const k = Math.max(0, 1 - beat / SHAKE.of);
        lean = Math.sin((beat / SHAKE.of) * Math.PI * (calm ? 1 : SHAKE.times * 2)) * SHAKE.lean * (calm ? 0.5 : 1) * k;
        pos.set(d.x, y + (calm ? 0 : Math.abs(Math.sin((beat / SHAKE.of) * Math.PI * SHAKE.times)) * SHAKE.hop * k), d.y);
        // Out of the player's sight it would shine through the dark. There a mark at the edge says it.
        if (sees(sim, d) && tells(sim.state.difficulty, 'decoy')) {
          const { steady } = flashes;
          this.rings.add(d.x, y + 0.05, d.y, steady ? RING.still : RING.from + (RING.to - RING.from) * Math.sqrt(beat), RING.bright * (steady ? 0.7 : 1 - beat));
        }
      }
      this.tins.add(m4.compose(pos, q.setFromEuler(turn.set(0, d.id * 1.7, lean)), one).elements);
    }
    this.tins.seen = this.tins.n;
    this.tins.flush();
    this.rings.flush();
  }

  reset(): void {
    this.tins.n = this.tins.seen = 0;
    this.tins.flush();
    this.rings.start(0);
    this.rings.flush();
  }
}
