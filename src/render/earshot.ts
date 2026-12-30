import { BufferAttribute, BufferGeometry, Color, DoubleSide, Mesh, ShaderMaterial, type Vector3 } from 'three';

/** Light inside dark, as with the marker, so that it stands out on black rock and on pale sand alike. */
const LIGHT = 0xe6fbff;
const DARK = 0x0a1416;
/** Width of the light line in CSS px while hardly anybody hears it, when it is loud, and when it is heard from farther away than the picture reaches, and of the dark one on either side. */
const WIDTH = { quiet: 2, loud: 3.5, beyond: 9 };
const EDGE = 1.5;
/** From how many metres to how many the line gets whole and thick. A creep is below that and a walk above it. */
const LOUD = [1.4, 3] as const;
/** No wider than this, in metres, or nothing of it would be left in the picture. From here on it gets thicker instead, until `BEYOND`. */
const MOST = 9;
const BEYOND = 13;
/**
 * It is drawn as if it were so much nearer to the camera, or rock in front of the player would hide half of it. Only the part of a narrow one that is behind the player stays behind them: that is
 * lifted by this share of its radius, which is enough for a step in the ground.
 */
const LIFT = 0.85;
const OVER = 40;
/** Pieces of the circle, and how many dashes to a metre of its line. */
const PIECES = 96;
const DASHES = 2.2;

/** How far something is on the way from one value to another, 0 to 1. */
const part = (value: number, from: number, to: number) => Math.max(0, Math.min(1, (value - from) / (to - from)));

/**
 * The ring on the ground around the player, as wide as they are heard. A fine broken line while they are quiet, a thick whole one when they are not, so its size and its line say the same.
 * One draw call and only while there is a reason for it.
 */
export class EarshotView {
  readonly mesh: Mesh<BufferGeometry, ShaderMaterial>;

  constructor() {
    const at = new Float32Array((PIECES + 1) * 6);
    const index: number[] = [];
    for (let i = 0; i <= PIECES; i++) {
      for (const side of [0, 1]) at.set([(i / PIECES) * Math.PI * 2, side * 2 - 1, 0], (i * 2 + side) * 3);
      if (i < PIECES) index.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
    }
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new BufferAttribute(at, 3));
    geometry.setIndex(index);
    this.mesh = new Mesh(geometry, new ShaderMaterial({
      name: 'earshot',
      transparent: true, depthWrite: false, side: DoubleSide,
      uniforms: { uRadius: { value: 1 }, uShare: { value: 0 }, uPixel: { value: 0.03 }, uLoud: { value: 0 }, uWide: { value: 2 }, uLight: { value: new Color(LIGHT) }, uDark: { value: new Color(DARK) } },
      vertexShader: `
        uniform float uRadius, uPixel, uWide;
        varying float vAcross, vAlong;
        void main() {
          float reach = uWide * 0.5 + ${EDGE.toFixed(1)};
          // On the screen and not on the ground, or a line that runs across would be thinner than one that runs up.
          vec2 way = vec2(cos(position.x), sin(position.x));
          vec4 middle = modelViewMatrix * vec4(way.x * uRadius, 0.0, way.y * uRadius, 1.0);
          vec2 along = normalize((modelViewMatrix * vec4(-way.y, 0.0, way.x, 0.0)).xy);
          middle.xy += vec2(-along.y, along.x) * position.y * reach * uPixel;
          vAcross = position.y * reach;
          vAlong = position.x * floor(uRadius * 6.2832 * ${DASHES.toFixed(1)} + 0.5) / 6.2832;
          float nearer = (modelViewMatrix * vec4(way.x, 0.0, way.y, 0.0)).z;
          middle.z += uRadius < 2.0 && nearer < 0.0 ? uRadius * ${LIFT.toFixed(2)} : ${OVER.toFixed(1)};
          gl_Position = projectionMatrix * middle;
        }`,
      fragmentShader: `
        uniform float uShare, uLoud, uWide;
        uniform vec3 uLight, uDark;
        varying float vAcross, vAlong;
        void main() {
          float wide = uWide * 0.5;
          float d = abs(vAcross);
          float light = 1.0 - smoothstep(wide - 0.4, wide + 0.4, d);
          float gap = step(0.62 + uLoud, fract(vAlong));
          float edge = 1.0 - smoothstep(wide + ${EDGE.toFixed(1)} - 0.8, wide + ${EDGE.toFixed(1)}, d);
          float a = edge * uShare * (1.0 - gap);
          if (a < 0.01) discard;
          gl_FragColor = vec4(mix(uDark, uLight, light), a * mix(0.6, 0.95, light));
          #include <colorspace_fragment>
        }`,
    }));
    this.mesh.frustumCulled = this.mesh.visible = false;
    // After the world and its water, before the marks on what is within reach.
    this.mesh.renderOrder = 2;
  }

  /** `pixel` is one CSS px in metres. */
  show(at: Vector3, { radius, share }: { radius: number; share: number }, pixel = 0.026): void {
    this.mesh.visible = share > 0;
    if (!share) return;
    const u = this.mesh.material.uniforms;
    u.uRadius!.value = Math.min(MOST, radius);
    u.uShare!.value = share;
    u.uPixel!.value = pixel;
    const loud = part(radius, ...LOUD);
    u.uLoud!.value = loud;
    u.uWide!.value = WIDTH.quiet + (WIDTH.loud - WIDTH.quiet) * loud + (WIDTH.beyond - WIDTH.loud) * part(radius, MOST, BEYOND);
    this.mesh.position.set(at.x, at.y + 0.06, at.z);
  }
}
