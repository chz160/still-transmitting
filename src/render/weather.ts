import { Color, DoubleSide, InstancedBufferAttribute, InstancedBufferGeometry, BufferAttribute, Mesh, ShaderMaterial, Vector3, type OrthographicCamera } from 'three';
import { DAY_SIGHT } from '../data/light.ts';
import type { Weather } from '../data/weather.ts';
import type { Sim } from '../sim/sim.ts';
import type { AreaId } from '../sim/types.ts';
import { comingUp, skyOver, strength } from '../sim/systems/weather.ts';
import type { Environment } from './environment.ts';
import { uniforms } from './lighting.ts';

/** Streaks at the best quality. Each is a few pixels, and most of them stand outside the picture, where they cost nothing but their corners. */
const DROPS = 900;
/** They fall in a box around the middle of the picture: metres to a side, and how high. It is wide enough for the picture turned either way. */
const BOX = 30;
const HIGH = 9;

/** What the clouds, or a haze, do to the light when they are all there: how much of the sun and of the sky is left, and the air that things fade into. */
interface Dim {
  sun: number;
  sky: number;
  tint: Color;
  /** The air by day and at night, and how much of it there is. */
  day: Color;
  night: Color;
  share: number;
}
const CLOUDS: Dim = { sun: 0.22, sky: 0.8, tint: new Color(0xb9cbdc), day: new Color(0x71828b), night: new Color(0x070c12), share: 0.8 };
const HAZE: Dim = { sun: 0.3, sky: 1.02, tint: new Color(0xdce6e6), day: new Color(0xb4c0c0), night: new Color(0x1b2429), share: 1 };

/** How much of either is there when the weather is only on its way, and in how many seconds the light follows. */
const AHEAD = { rain: 0.75, fog: 0.5 };
const FOLLOWS = 2.5;

const tmp = new Color();

/** Rain and fog as they are drawn. All of it follows from the state of the game, so it looks the same after a load. */
export class WeatherView {
  readonly mesh: Mesh<InstancedBufferGeometry, ShaderMaterial>;
  /** Fraction of the streaks to draw. Set by quality. */
  amount = 1;
  private clouds = 0;
  private haze = 0;
  private known = false;
  private area: AreaId | null = null;
  private own = { uMiddle: { value: new Vector3() }, uAcross: { value: new Vector3() }, uRainColor: { value: new Color() }, uDark: { value: 0 } };

  constructor() {
    const g = new InstancedBufferGeometry();
    // x across the streak, y along it.
    g.setAttribute('position', new BufferAttribute(new Float32Array([-0.5, 0, 0, 0.5, 0, 0, 0.5, 1, 0, -0.5, 1, 0]), 3));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    // Not by chance, so that two pictures of the same moment are the same. These fill the box evenly without a pattern that shows.
    const seeds = new Float32Array(DROPS * 4);
    for (let i = 0; i < DROPS; i++) [0.7548776662, 0.5698402910, 0.8191725134, 0.6180339887].forEach((step, k) => (seeds[i * 4 + k] = (0.5 + step * (i + 1)) % 1));
    g.setAttribute('seed', new InstancedBufferAttribute(seeds, 4));
    g.instanceCount = 0;
    const mat = new ShaderMaterial({
      name: 'rain',
      uniforms: { ...this.own, uTime: uniforms.uTime, uSight: uniforms.uSight, uPlayer: uniforms.uPlayer, uLampGlow: uniforms.uLampGlow, uLampAt: uniforms.uLampAt, uLampPower: uniforms.uLampPower },
      vertexShader: `
        attribute vec4 seed;
        uniform float uTime;
        uniform float uSight;
        uniform float uDark;
        uniform vec3 uPlayer;
        uniform vec3 uMiddle;
        uniform vec3 uAcross;
        uniform highp sampler2D uLampGlow;
        uniform vec3 uLampAt;
        uniform vec2 uLampPower;
        varying float vShows;
        void main() {
          // Every streak keeps its place in the world, and those that the picture leaves behind come in again on the other side.
          vec2 at = uMiddle.xz + (fract(seed.xy - uMiddle.xz / ${BOX.toFixed(1)}) - 0.5) * ${BOX.toFixed(1)};
          float falls = 13.0 + 4.0 * seed.w;
          float way = fract(seed.z + uTime * falls / ${HIGH.toFixed(1)});
          vec3 p = vec3(at.x, uMiddle.y + ${(HIGH - 2).toFixed(1)} - way * ${HIGH.toFixed(1)}, at.y);
          // A light wind from one side.
          p += vec3(-0.09, 1.0, 0.05) * (position.y * (0.5 + 0.35 * seed.w));
          p += uAcross * position.x * 0.028;
          // At night it is seen where light falls on it.
          float lit = 1.0 - smoothstep(uSight * 0.5, uSight, distance(at, uPlayer.xz));
          if (uLampPower.x > 0.0) lit = max(lit, texture2D(uLampGlow, (at - uLampAt.xy) * uLampAt.z).a);
          vShows = mix(1.0, lit, uDark) * (0.4 + 0.35 * position.y);
          gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
        }`,
      fragmentShader: `
        uniform vec3 uRainColor;
        varying float vShows;
        void main() {
          gl_FragColor = vec4(uRainColor, vShows);
          #include <colorspace_fragment>
        }`,
      transparent: true,
      depthWrite: false,
      side: DoubleSide,
    });
    this.mesh = new Mesh(g, mat);
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
    // After the ground and the water, before the marks that show where to go.
    this.mesh.renderOrder = 2;
  }

  /** The next weather is there at once. */
  reset(): void {
    this.known = false;
  }

  /** Works out how much of the weather is there, and dims the light of the day with it. */
  apply(sim: Sim, e: Environment, dark: number, dt: number): void {
    const now = skyOver(sim);
    const there = strength(sim);
    const next = comingUp(sim);
    const of = (what: Weather, ahead: number) => Math.max(now === what ? there : 0, next?.what === what ? next.near * ahead : 0);
    // Nor do clouds follow anybody into a cave.
    if (this.area !== sim.state.player.area) this.known = false;
    this.area = sim.state.player.area;
    const k = this.known ? 1 - Math.exp(-dt / FOLLOWS) : 1;
    this.known = true;
    // Clouds stay for as long as it rains, and the first drops fall from the ones that have gathered.
    this.clouds += (of('rain', AHEAD.rain) - this.clouds) * k;
    this.haze += (of('fog', AHEAD.fog) - this.haze) * k;
    this.show(e, dark, this.clouds, this.haze, now === 'rain' ? there : 0);
    // Beyond the usual sight there is nothing to hide, and the veil of the night must not change with it.
    if (sim.clearFor < DAY_SIGHT) uniforms.uClear.value = sim.clearFor;
  }

  /** Hangs so much of it over the picture, 0 to 1 each. A scene on a stage of its own says so itself. */
  show(e: Environment, dark: number, clouds: number, haze: number, rain: number): void {
    dim(e, CLOUDS, clouds, dark);
    dim(e, HAZE, haze, dark);
    uniforms.uRain.value = rain;
    uniforms.uMist.value = haze;
    uniforms.uClear.value = 1e3;
    this.own.uDark.value = dark;
    // As bright as the sky behind it, and never as dark as the night.
    this.own.uRainColor.value.copy(e.sky).multiplyScalar(0.55 + 0.3 * (1 - dark)).lerp(tmp.setHex(0xffffff), 0.12);
  }

  /** Lets it fall around the middle of the picture. */
  fall(x: number, y: number, z: number, camera: OrthographicCamera): void {
    const g = this.mesh.geometry;
    const [before, n] = [g.instanceCount, Math.round(DROPS * this.amount * uniforms.uRain.value)];
    g.instanceCount = n;
    // Without a drop it is out of the scene, or the first picture would wait for its program.
    if (n > 0 !== before > 0) this.mesh.visible = n > 0;
    this.own.uMiddle.value.set(x, y, z);
    this.own.uAcross.value.setFromMatrixColumn(camera.matrixWorld, 0);
  }
}

function dim(e: Environment, by: Dim, much: number, dark: number): void {
  if (much < 0.001) return;
  e.sunPower *= 1 + (by.sun - 1) * much;
  e.ambient *= 1 + (by.sky - 1) * much;
  e.sky.lerp(tmp.copy(e.sky).multiply(by.tint), much);
  // At dawn and dusk the light is between the two, and so is this.
  e.fog.lerp(tmp.lerpColors(by.day, by.night, dark), much * by.share);
}
