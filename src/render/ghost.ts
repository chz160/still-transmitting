import { BoxGeometry, Color, Group, InstancedMesh, Matrix4, Mesh, MeshBasicMaterial, Quaternion, Vector3, type BufferGeometry } from 'three';
import { STRUCTURES, type StructureKind } from '../data/structures.ts';
import type { Turn } from '../sim/types.ts';
import { heightAt, type Area } from '../sim/world/area.ts';
import { footprint } from '../sim/systems/structures.ts';
import type { Outlined } from './marker.ts';
import { structureGeometry } from './models/structures.ts';
import { WATER_Y } from './terrain.ts';

/** What the outline in front of the player shows. */
export interface GhostLook {
  kind: StructureKind;
  x: number;
  y: number;
  rot: Turn;
  /** Can be placed here: a whole frame and a whole piece. If not, both are broken up, and a cross lies over them. */
  ok: boolean;
}

const DARK = 0x14201c;
const LIGHT = 0xfff1c4;
const BAD = 0xff7a55;

/** Metres: how wide the lines on the ground are, how much dark there is on either side of them, and how far outside the piece they lie. */
const LINE = 0.07;
const RIM = 0.04;
const OUT = 0.05;
/** Pieces that make up one side of a broken frame. */
const DASHES = 3;
const MOST = 4 * DASHES + 2;

const UP = new Vector3(0, 1, 0);
const pos = new Vector3();
const scl = new Vector3();
const q = new Quaternion();
const m4 = new Matrix4();

/**
 * A piece that is not there yet, or that is about to go. It lies over the whole world and has its own light, so it can be read on any ground, behind
 * trees, inside a cliff and at night.
 */
export class GhostView {
  readonly group = new Group();
  private frame = new InstancedMesh(new BoxGeometry(1, 0.05, 1), new MeshBasicMaterial({ name: 'outline frame', transparent: true, depthTest: false, depthWrite: false }), MOST * 2);
  /** Fills in only the depth, so that of the see-through piece nothing but its front is seen. */
  private solid = new Mesh<BufferGeometry, MeshBasicMaterial>(undefined, new MeshBasicMaterial({ name: 'outline depth', transparent: true, colorWrite: false }));
  private body: Mesh<BufferGeometry, MeshBasicMaterial>;
  private uniforms = { uBroken: { value: 0 }, uBad: { value: new Color(BAD) }, uStripe: { value: 1 } };
  private key = '';
  /** Height in metres of what is shown, for a label that is to be clear of it. */
  height = 0;

  constructor() {
    this.body = new Mesh<BufferGeometry, MeshBasicMaterial>(undefined, this.bodyMaterial());
    // Nothing that is drawn before may hide any of it. Clearing does nothing while the last material keeps the depth as it is.
    this.solid.onBeforeRender = (renderer) => {
      renderer.state.buffers.depth.setMask(true);
      renderer.clearDepth();
    };
    this.frame.renderOrder = 6;
    this.solid.renderOrder = 7;
    this.body.renderOrder = 8;
    for (const m of [this.frame, this.solid, this.body]) {
      m.frustumCulled = false;
      m.matrixAutoUpdate = false;
      this.group.add(m);
    }
    this.group.visible = false;
    // The frame gets its colours here, on which its program depends.
    this.lay(true, 1, 1);
  }

  private bodyMaterial(): MeshBasicMaterial {
    const mat = new MeshBasicMaterial({ name: 'outline', vertexColors: true, transparent: true, opacity: 0.78, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });
    mat.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, this.uniforms);
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nvarying float vFace;')
        // Without any light, only this tells the sides of the piece apart.
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvFace = 0.62 + 0.38 * max(0.0, normal.y) + 0.14 * abs(normal.x);');
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform float uBroken;\nuniform float uStripe;\nuniform vec3 uBad;\nvarying float vFace;')
        .replace(
          '#include <opaque_fragment>',
          `outgoingLight = (outgoingLight + 0.05) * vFace * 1.7;
          if (uBroken > 0.5) {
            if (fract((gl_FragCoord.x + gl_FragCoord.y) / uStripe) > 0.45) discard;
            outgoingLight = uBad * vFace;
          }
          #include <opaque_fragment>`,
        );
    };
    mat.customProgramCacheKey = () => 'st-ghost';
    return mat;
  }

  /** `there` is the piece as it is drawn, for one that is about to go, or only its model, for one that comes from somewhere else. */
  show(look: GhostLook | null, area: Area, there: Pick<Outlined, 'geometry'> & Partial<Outlined> | null, time: number): void {
    this.group.visible = look !== null;
    if (!look) return;
    const { kind, x, y, rot, ok } = look;
    const { x0, y0, x1, y1 } = footprint(kind, x, y, rot);
    let ground = WATER_Y;
    for (let v = y0; v < y1; v++) for (let u = x0; u < x1; u++) if (u >= 0 && v >= 0 && u < area.w && v < area.h) ground = Math.max(ground, heightAt(area, u, v) / 2);
    const geometry = there?.geometry ?? structureGeometry({ kind, stage: 3, damage: 0, open: false });
    this.solid.geometry = this.body.geometry = geometry;
    geometry.computeBoundingBox();
    this.height = geometry.boundingBox!.max.y;
    q.setFromAxisAngle(UP, (-rot * Math.PI) / 2);
    m4.compose(pos.set((x0 + x1) / 2, ground, (y0 + y1) / 2), q, scl.setScalar(1));
    this.solid.matrix.copy(there?.matrix ?? m4);
    this.body.matrix.copy(there?.matrix ?? m4);
    // Breathes a little, so that it is not taken for something that stands there.
    this.body.material.opacity = ok ? 0.8 + Math.sin(time * 4) * 0.1 : 1;
    this.uniforms.uBroken.value = ok ? 0 : 1;
    this.uniforms.uStripe.value = 9 * (window.devicePixelRatio || 1);
    // The cross has to be seen on the piece, the frame around its foot.
    this.frame.renderOrder = ok ? 6 : 9;
    const [w, d] = STRUCTURES[kind].size;
    const key = `${ok} ${w} ${d}`;
    if (key !== this.key) this.lay(ok, w, d);
    this.key = key;
    this.frame.matrix.copy(m4.compose(pos.set((x0 + x1) / 2, ground + 0.04, (y0 + y1) / 2), q, scl.setScalar(1)));
  }

  /** Dark lines first and light ones on top, so that one of the two stands out on any ground. */
  private lay(ok: boolean, w: number, d: number): void {
    const at: [number, number, number, number, number][] = [];
    const parts = ok ? 1 : DASHES;
    for (const [length, off, turn] of [[w, d, 0], [d, w, Math.PI / 2]] as const) {
      const whole = length + OUT * 2 + LINE;
      for (const side of [-1, 1]) {
        for (let i = 0; i < parts; i++) {
          const along = ok ? 0 : ((i + 0.5) / parts - 0.5) * whole;
          const across = side * (off / 2 + OUT);
          at.push([turn ? across : along, turn ? along : across, ok ? whole : (whole / parts) * 0.55, LINE, turn]);
        }
      }
    }
    if (!ok) for (const s of [-1, 1]) at.push([0, 0, Math.hypot(w, d) * 0.86, LINE * 1.7, s * Math.atan2(d, w)]);
    let n = 0;
    const ink = new Color();
    for (const [rim, color] of [[RIM, DARK], [0, ok ? LIGHT : BAD]] as const) {
      ink.setHex(color);
      for (const [x, z, long, wide, turn] of at) {
        this.frame.setMatrixAt(n, new Matrix4().compose(pos.set(x, 0, z), new Quaternion().setFromAxisAngle(UP, turn), new Vector3(long + rim * 2, 1, wide + rim * 2)));
        this.frame.setColorAt(n++, ink);
      }
    }
    this.frame.count = n;
    this.frame.instanceMatrix.needsUpdate = true;
    this.frame.instanceColor!.needsUpdate = true;
  }
}
