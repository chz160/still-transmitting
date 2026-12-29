import { BoxGeometry, BufferAttribute, Color, InstancedMesh, Matrix4, Quaternion, Vector3, type Material } from 'three';

interface Bit {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  size: number;
  life: number;
  max: number;
  gravity: number;
  floor: number;
  spin: number;
  drag: number;
}

export interface Burst {
  n: number;
  colors: number[];
  speed: number;
  up?: number;
  size?: number;
  life?: number;
  gravity?: number;
  /** Direction bias on the ground plane. */
  dx?: number;
  dz?: number;
  spread?: number;
  drag?: number;
  /** How far below its beginning it comes to rest. */
  drop?: number;
}

const m = new Matrix4();
const q = new Quaternion();
const p = new Vector3();
const s = new Vector3();
const ax = new Vector3(0.5, 0.7, 0.5).normalize();
const c = new Color();

/** Small cubes for chips, dust, sparks and leaves. One draw call for all of them. */
export class Particles {
  readonly mesh: InstancedMesh;
  /** Fraction of particles to spawn. Set by quality. */
  amount = 1;
  private bits: Bit[] = [];
  private next = 0;

  constructor(material: Material, private capacity = 320) {
    const g = new BoxGeometry(1, 1, 1);
    const n = g.getAttribute('position').count;
    g.setAttribute('color', new BufferAttribute(new Float32Array(n * 3).fill(1), 3));
    g.setAttribute('glow', new BufferAttribute(new Float32Array(n), 1));
    g.deleteAttribute('uv');
    this.mesh = new InstancedMesh(g, material, capacity);
    this.mesh.frustumCulled = false;
    this.mesh.count = 0;
    this.mesh.setColorAt(0, c.setHex(0xffffff));
  }

  burst(x: number, y: number, z: number, b: Burst): void {
    const n = Math.max(1, Math.round(b.n * this.amount));
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const v = b.speed * (0.4 + Math.random() * 0.8);
      const spread = b.spread ?? 1;
      const bit: Bit = {
        x: x + (Math.random() - 0.5) * 0.3, y: y + (Math.random() - 0.5) * 0.3, z: z + (Math.random() - 0.5) * 0.3,
        vx: Math.cos(a) * v * spread + (b.dx ?? 0) * v, vy: (b.up ?? b.speed) * (0.5 + Math.random() * 0.7), vz: Math.sin(a) * v * spread + (b.dz ?? 0) * v,
        size: (b.size ?? 0.09) * (0.6 + Math.random() * 0.8), life: 0, max: (b.life ?? 0.6) * (0.7 + Math.random() * 0.6),
        gravity: b.gravity ?? 14, floor: y - (b.drop ?? 1.2), spin: (Math.random() - 0.5) * 14, drag: b.drag ?? 0,
      };
      // A full ring overwrites the oldest bit.
      if (this.bits.length < this.capacity) this.bits.push(bit);
      else this.bits[this.next++ % this.capacity] = bit;
      const slot = this.bits.length < this.capacity ? this.bits.length - 1 : (this.next - 1 + this.capacity) % this.capacity;
      this.mesh.setColorAt(slot, c.setHex(b.colors[Math.floor(Math.random() * b.colors.length)]!));
    }
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
  }

  /** Another game or map. */
  clear(): void {
    this.bits.length = this.next = 0;
  }

  update(dt: number): void {
    let last = -1;
    this.bits.forEach((b, i) => {
      b.life += dt;
      const left = 1 - b.life / b.max;
      if (left <= 0) {
        m.makeScale(0, 0, 0);
      } else {
        b.vy -= b.gravity * dt;
        const k = Math.max(0, 1 - b.drag * dt);
        b.vx *= k;
        b.vz *= k;
        b.x += b.vx * dt;
        b.y += b.vy * dt;
        b.z += b.vz * dt;
        if (b.y < b.floor) {
          b.y = b.floor;
          b.vy *= -0.3;
          b.vx *= 0.6;
          b.vz *= 0.6;
        }
        m.compose(p.set(b.x, b.y, b.z), q.setFromAxisAngle(ax, b.life * b.spin), s.setScalar(b.size * Math.min(1, left * 2.5)));
        last = i;
      }
      this.mesh.setMatrixAt(i, m);
    });
    if (last < 0) this.bits.length = 0;
    this.mesh.count = this.bits.length;
    this.mesh.visible = last >= 0;
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}
