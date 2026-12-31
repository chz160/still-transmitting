import {
  AlwaysStencilFunc, BoxGeometry, Color, Group, InstancedMesh, Matrix4, Mesh, MeshBasicMaterial, NotEqualStencilFunc, ReplaceStencilOp, Vector2,
  type BufferGeometry, type Object3D,
} from 'three';
import { isStopped, type Target } from '../sim/systems/context.ts';

/** Light inside dark, so that one of the two stands out on any ground: dark trees, pale sand, foam. */
const DARK = 0x14201c;
const LIGHT = 0xfff1c4;
const THREAT = 0xff6a48;
/** For something that a press would only explain, such as rock without a pick. */
const IDLE = 0xaab6b2;

/** Widths of the two lines around a target, in CSS px. */
const INNER = 2;
const OUTER = 3.5;
/** Seconds in which the line grows. Things passed at a run hardly light up, so the trees do not flash by. */
const GROW = 0.14;
/** Copies of the model that make up each line, spread evenly around it. */
const COPIES = 8;

const ink = new Color();

/** Where a model stands and what it looks like, to draw a line around. */
export interface Outlined {
  geometry: BufferGeometry;
  matrix: Matrix4;
}

/** Shows in the world what the context button would act on: a line around a thing, corner brackets under a person or on water. */
export class TargetMarker {
  readonly group = new Group();
  private brackets = new InstancedMesh(new BoxGeometry(1, 1, 1), new MeshBasicMaterial({ name: 'target brackets', transparent: true, depthTest: false }), 16);
  /** Marks the pixels of the model itself, so that the line goes around it and never over it. */
  private inside = new Mesh<BufferGeometry, MeshBasicMaterial>(
    undefined,
    new MeshBasicMaterial({
      name: 'target inside', transparent: true, colorWrite: false, depthTest: false, depthWrite: false, stencilWrite: true, stencilRef: 1, stencilFunc: AlwaysStencilFunc, stencilZPass: ReplaceStencilOp,
    }),
  );
  private line: InstancedMesh<BufferGeometry, MeshBasicMaterial>;
  private uniforms = { uPixel: { value: new Vector2() }, uWide: { value: new Vector2() }, uLight: { value: new Color(LIGHT) }, uDark: { value: new Color(DARK) } };
  private on = '';
  private age = 0;

  constructor() {
    this.line = new InstancedMesh<BufferGeometry, MeshBasicMaterial>(undefined, this.lineMaterial(), COPIES * 2);
    // After the world and its water, in this order.
    this.inside.renderOrder = 3;
    this.line.renderOrder = 4;
    this.brackets.renderOrder = 5;
    for (const m of [this.brackets, this.inside, this.line]) {
      m.frustumCulled = false;
      m.visible = false;
      m.matrixAutoUpdate = m === this.brackets;
      this.group.add(m);
    }
    this.buildBrackets();
  }

  /**
   * The model drawn flat, each copy pushed a little to one side on the screen. Whatever stands in front, and the hole that opens around the
   * player, leave the line whole: in a forest there is nearly always a branch over what lies at the player's feet.
   */
  private lineMaterial(): MeshBasicMaterial {
    const mat = new MeshBasicMaterial({ name: 'target line', transparent: true, depthTest: false, depthWrite: false, stencilWrite: true, stencilRef: 1, stencilFunc: NotEqualStencilFunc });
    mat.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, this.uniforms);
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nuniform vec2 uPixel;\nuniform vec2 uWide;\nvarying float vInner;')
        .replace(
          '#include <project_vertex>',
          `#include <project_vertex>
          float turn = float(gl_InstanceID) * ${((2 * Math.PI) / COPIES).toFixed(5)};
          vInner = step(${COPIES}.0, float(gl_InstanceID));
          gl_Position.xy += vec2(cos(turn), sin(turn)) * uPixel * mix(uWide.y, uWide.x, vInner) * gl_Position.w;`,
        );
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform vec3 uLight;\nuniform vec3 uDark;\nvarying float vInner;')
        .replace('#include <opaque_fragment>', 'outgoingLight = mix(uDark, uLight, vInner);\n#include <opaque_fragment>');
    };
    mat.customProgramCacheKey = () => 'st-target-line';
    return mat;
  }

  private buildBrackets(): void {
    let n = 0;
    for (const [grow, color] of [[0.035, DARK], [0, LIGHT]] as const) {
      for (const [x, z] of [[1, 1], [1, -1], [-1, 1], [-1, -1]] as const) {
        for (const [w, d, px, pz] of [[0.26, 0.07, 0.42, 0.515], [0.07, 0.26, 0.515, 0.42]] as const) {
          this.brackets.setMatrixAt(n, new Matrix4().makeScale(w + grow * 2, 0.05, d + grow * 2).setPosition(x * px, 0, z * pz));
          this.brackets.setColorAt(n++, new Color(color));
        }
      }
    }
  }

  /**
   * `around` is the target's model, or null for a person or water, which get brackets on the ground at x, y, z instead.
   */
  place(t: Target | null, around: Outlined | null, x: number, y: number, z: number, time: number, dt: number): void {
    const key = !t ? '' : t.verb === 'attack' ? `k${t.foe.id}` : t.verb === 'pickup' ? `d${t.drop.id}` : t.verb === 'fill' ? 'w' : t.verb === 'enter' ? `p${t.place}` : t.verb === 'look' ? `c${t.clue}` : t.verb === 'recover' ? `l${t.lost.id}` : t.verb === 'read' ? `j${t.of.nth}` : t.verb === 'talk' ? 'v' : t.verb === 'decide' ? 'q' : t.verb === 'start' ? `r${t.index}` : t.verb === 'station' ? `t${t.station}` : 'piece' in t ? `s${t.piece.id}` : `n${t.node}`;
    this.age = key === this.on ? this.age + dt : 0;
    this.on = key;
    this.brackets.visible = t !== null && !around;
    this.inside.visible = this.line.visible = around !== null;
    if (!t) return;
    const grown = Math.min(1, this.age / GROW);
    if (!around) {
      ink.setHex(t.verb === 'attack' ? THREAT : isStopped(t) ? IDLE : LIGHT);
      for (let i = 8; i < 16; i++) this.brackets.setColorAt(i, ink);
      this.brackets.instanceColor!.needsUpdate = true;
      this.brackets.position.set(x, y + 0.06, z);
      this.brackets.scale.setScalar((t.verb === 'enter' ? 2.2 : 1.15) * (1.4 - 0.4 * grown) * (1 + Math.sin(time * 6) * 0.05));
      return;
    }
    const { uPixel, uWide, uLight } = this.uniforms;
    uPixel.value.set(2 / window.innerWidth, 2 / window.innerHeight);
    uWide.value.set(INNER, OUTER).multiplyScalar(grown);
    uLight.value.setHex(isStopped(t) ? IDLE : LIGHT);
    for (const m of [this.inside, this.line] as (Object3D & { geometry: BufferGeometry })[]) m.geometry = around.geometry;
    this.inside.matrix.copy(around.matrix);
    for (let i = 0; i < COPIES * 2; i++) this.line.setMatrixAt(i, around.matrix);
    this.line.instanceMatrix.needsUpdate = true;
  }
}
