import { Color, DoubleSide, Mesh, PlaneGeometry, ShaderMaterial } from 'three';
import { KEPT } from '../data/enemies.ts';
import { BLOWS } from '../data/warden.ts';
import type { Sim } from '../sim/sim.ts';
import { blowDue, blowOf, laneOf } from '../sim/systems/warden.ts';
import type { Kept, SimEvent } from '../sim/types.ts';
import { groundY } from './actors.ts';
import { flashes } from './flashes.ts';

/** The line, light inside of dark so that it stands out on rock and in the light of the root alike, and what fills it. */
const LIGHT = 0xfff1c4;
const DARK = 0x1a0b08;
const FILL = 0xff5a3c;
/** Seconds for which it stays after the blow has come down, and how long that is for those who want less flashing. */
const STAYS = { quick: 0.22, steady: 0.45 };

/** What is marked: a part of a circle, or a lane. In metres and radians, from where the blow comes. */
interface Mark {
  x: number;
  y: number;
  facing: number;
  reach: number;
  /** Of a circle. 0 for a lane. */
  arc: number;
  /** Of a lane. */
  long: number;
  /** How near it is, 0 to 1. */
  due: number;
}

/** What a blow of the Warden is about to hit (a run ends with his chest and not with his middle), by the rule that the game itself goes by (`depthIn` in `sim/systems/warden.ts`). */
export function markOf(sim: Sim, k: Kept): Mark | null {
  const blow = blowOf(k);
  if (!blow) return null;
  const { reach, arc } = BLOWS[blow];
  const from = blow === 'burst' ? k.heard ?? k : k;
  return { x: from.x, y: from.y, facing: k.facing, reach, arc, long: blow === 'rush' ? laneOf(sim, k) + KEPT.warden.radius : 0, due: blowDue(k, blow) };
}

/**
 * The mark on the ground of what the Warden is about to do. It fills from where he stands to its edge, and the blow comes when it is full, so it says where and when without any colour. It is drawn over the dark as well: in the
 * last phase it is what keeps the fight fair on a phone in the sun. One draw call, and only while there is something to show.
 */
export class BlowMark {
  readonly mesh: Mesh<PlaneGeometry, ShaderMaterial>;
  private last: Mark | null = null;
  private left = 0;

  constructor() {
    this.mesh = new Mesh(new PlaneGeometry(1, 1).rotateX(-Math.PI / 2), new ShaderMaterial({
      name: 'blow',
      transparent: true, depthWrite: false, side: DoubleSide,
      uniforms: {
        uReach: { value: 1 }, uArc: { value: 0 }, uLong: { value: 0 }, uDue: { value: 0 }, uFell: { value: 0 }, uPixel: { value: 0.03 },
        uLight: { value: new Color(LIGHT) }, uDark: { value: new Color(DARK) }, uFill: { value: new Color(FILL) },
      },
      vertexShader: `
        varying vec2 vAt;
        void main() {
          // Ahead of him is x, in metres, and to his right y.
          vec4 at = modelMatrix * vec4(position, 1.0);
          vec2 off = at.xz - modelMatrix[3].xz;
          vec2 way = normalize(modelMatrix[0].xz);
          vAt = vec2(dot(off, way), dot(off, vec2(-way.y, way.x)));
          vec4 seen = viewMatrix * at;
          // Over what is as low as the threads of the root, and behind whatever stands there.
          seen.z += 0.25;
          gl_Position = projectionMatrix * seen;
        }`,
      fragmentShader: `
        uniform float uReach, uArc, uLong, uDue, uFell, uPixel;
        uniform vec3 uLight, uDark, uFill;
        varying vec2 vAt;
        void main() {
          float r = length(vAt);
          // How far inside of the edge, in metres, and how far on the way from him to it.
          float inside;
          float way;
          if (uArc <= 0.0) {
            vec2 at = vec2(vAt.x + uLong * 0.5, vAt.y);
            inside = min(uReach - abs(at.y), min(at.x, uLong - at.x));
            way = at.x / uLong;
          } else {
            float turn = uArc * 0.5 - abs(atan(vAt.y, vAt.x));
            inside = uReach - r;
            if (uArc < 6.28) inside = min(inside, r * sin(clamp(turn, -1.5708, 1.5708)));
            way = r / uReach;
          }
          float px = inside / uPixel;
          if (px < -2.0) discard;
          float wide = mix(2.0, 3.5, step(0.8, uDue));
          float dark = 1.0 - step(wide + 1.5, px);
          float light = step(0.0, px) * (1.0 - step(wide, px));
          float full = step(way, uDue);
          // Stripes, so that the part that is not full yet is no plain tint.
          float stripe = step(0.72, fract((vAt.x + vAt.y) * 1.1));
          float rim = 1.0 - smoothstep(0.0, 0.10, uDue - way);
          float a = mix(0.16 + 0.14 * stripe, 0.52 + 0.3 * rim, full);
          vec3 c = mix(uFill, uLight, full * rim * 0.7);
          a = mix(a, 0.75, uFell);
          c = mix(c, uLight, uFell * 0.55);
          c = mix(c, uDark, dark);
          a = mix(a, 0.8, dark);
          c = mix(c, uLight, light);
          a = mix(a, 1.0, light);
          a *= step(-2.0, px) * mix(1.0, min(1.0, uFell * 2.0), step(0.001, uFell));
          gl_FragColor = vec4(c, a);
          #include <colorspace_fragment>
        }`,
    }));
    this.mesh.frustumCulled = this.mesh.visible = false;
    this.mesh.renderOrder = 2;
  }

  onEvent(e: SimEvent): void {
    // It stands there for a moment longer, so that one can see what it was that hit.
    if (e.type === 'wardenStrike') this.left = flashes.steady ? STAYS.steady : STAYS.quick;
  }

  reset(): void {
    this.last = null;
    this.left = 0;
    this.mesh.visible = false;
  }

  update(sim: Sim, k: Kept | undefined, dt: number, pixel: number): void {
    const now = k ? markOf(sim, k) : null;
    this.left = now ? 0 : Math.max(0, this.left - dt);
    if (now) this.last = now;
    const mark = now ?? (this.left > 0 ? this.last : null);
    this.mesh.visible = mark !== null;
    if (!mark) return;
    const { uniforms: u } = this.mesh.material;
    const lane = mark.arc === 0;
    const half = lane ? mark.long / 2 : 0;
    Object.assign(u.uReach!, { value: mark.reach });
    Object.assign(u.uArc!, { value: mark.arc });
    Object.assign(u.uLong!, { value: mark.long });
    Object.assign(u.uDue!, { value: now ? mark.due : 1 });
    Object.assign(u.uFell!, { value: now ? 0 : this.left / (flashes.steady ? STAYS.steady : STAYS.quick) });
    Object.assign(u.uPixel!, { value: pixel });
    const margin = 0.2;
    this.mesh.scale.set((lane ? mark.long : mark.reach * 2) + margin, 1, mark.reach * 2 + margin);
    this.mesh.rotation.y = -mark.facing;
    this.mesh.position.set(mark.x + Math.cos(mark.facing) * half, groundY(sim.area, mark.x, mark.y) + 0.05, mark.y + Math.sin(mark.facing) * half);
  }
}
