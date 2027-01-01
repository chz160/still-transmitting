import { Color, DataTexture, DataUtils, HalfFloatType, LinearFilter, MeshLambertMaterial, RedFormat, RGBAFormat, Vector2, Vector3, Vector4, type Material } from 'three';
import { LIGHT_RANGE, LIGHTS, ROOM_OPENS, ROOM_OPENS_SLOWLY } from '../data/light.ts';
import { KEPT_AI } from '../data/tuning.ts';
import type { Lamp } from '../sim/systems/light.ts';
import type { Area } from '../sim/world/area.ts';
import { ELEVATION } from './direction.ts';
import { flashes } from './flashes.ts';

/** The lamp maps: texels along a side, and metres to a texel. */
const MAP = 96;
const TEXEL = 0.4;
/** How far the player gets from the middle of the maps before they are drawn anew. */
const ROOM = (MAP * TEXEL) / 2 - LIGHT_RANGE - TEXEL;
/** As many as may attack at once. */
const MAX_FOES = KEPT_AI.maxAttackers;

const SIN = Math.sin(ELEVATION);
const COS = Math.cos(ELEVATION);

const lampMap = () => {
  const t = new DataTexture(new Uint16Array(MAP * MAP * 4), MAP, MAP, RGBAFormat, HalfFloatType);
  t.magFilter = t.minFilter = LinearFilter;
  t.needsUpdate = true;
  return t;
};

/** The usual reach of a standing lamp. Only decides how quickly its light fades with height. */
const REACH = (LIGHTS.campfire.radius + LIGHTS.standingTorch.radius) / 2;

/** Values shared by every world material. Written once a frame by the engine. */
export const uniforms = {
  uTime: { value: 0 },
  uPlayer: { value: new Vector3() },
  /** Distance at which the world is hidden, where no light falls. */
  uSight: { value: 60 },
  /** How completely. At night a trace of the outlines is left, and more of them at dusk and dawn. */
  uVeil: { value: 1 },
  uFog: { value: new Color(0x9fb4b8) },
  /** Beyond this nothing is seen in fog, in no light at all. */
  uClear: { value: 1e3 },
  /** How much fog drifts through the picture, and how hard it rains, both 0 to 1. */
  uMist: { value: 0 },
  uRain: { value: 0 },
  /** The light that the player sees by: xyz position, w reach on the ground. */
  uOwn: { value: new Vector4(0, 0, 0, 0) },
  uOwnColor: { value: new Color(0, 0, 0) },
  /** Every lamp that stands about, see `LampMaps`. */
  uLampGlow: { value: lampMap() },
  uLampFrom: { value: lampMap() },
  /** xy the corner of the maps in the world, z one over their size. */
  uLampAt: { value: new Vector3() },
  /** x how bright the lamps are, 0 for none; y how much they flicker. */
  uLampPower: { value: new Vector2() },
  /** How far each square metre of a cave has come out of the black, and one over the size of its map, or zeros under the open sky. */
  uRooms: { value: new DataTexture(new Uint8Array(4), 2, 2, RedFormat) },
  uRoomSize: { value: new Vector2() },
  /** Player's position in camera space; w is the feet height in the world. */
  uCut: { value: new Vector4(0, 0, -1e6, 0) },
  /** Colour of a figure of which only the dark shape shows. */
  uShape: { value: new Color(0, 0, 0) },
  /** Kept about to strike or just hit: where their feet are in the world, and the size of the opening around them (0 for none). */
  uFoes: { value: Array.from({ length: MAX_FOES }, () => new Vector4(0, 0, 0, 0)) },
};

/**
 * Draws all the lamps around the player into two small maps of the ground, so that the shader looks a place up instead of asking lamp after
 * lamp. Twenty torches cost as much as one, none is ever left out, and the picture agrees with `isLit` about every place.
 *
 * `glow` holds the colour that falls there and, in alpha, how far the dark is pushed back. `from` holds the mean place of the lamps that it
 * comes from, for the side of a block that faces them: distance along x, height, distance along z, all times the weight in w.
 */
export class LampMaps {
  private drawn: Lamp[] = [];
  private x = NaN;
  private z = NaN;
  private glow = new Float32Array(MAP * MAP * 4);
  private from = new Float32Array(MAP * MAP * 4);

  /** Draws them anew if other lamps burn now or the player has come near the edge. `floor` is the height of the ground at a point. */
  update(lamps: readonly Lamp[], x: number, z: number, floor: (x: number, z: number) => number): void {
    const same = lamps.length === this.drawn.length && lamps.every((l) => this.drawn.some((d) => d.x === l.x && d.y === l.y && d.kind === l.kind && d.area === l.area));
    if (same && (!lamps.length || Math.max(Math.abs(x - this.x), Math.abs(z - this.z)) < ROOM)) return;
    this.drawn = lamps.map((l) => ({ ...l }));
    this.x = x;
    this.z = z;
    this.glow.fill(0);
    this.from.fill(0);
    // Texels keep their places in the world, or the light would shift a little every time.
    const left = Math.round(x / TEXEL) - MAP / 2;
    const top = Math.round(z / TEXEL) - MAP / 2;
    for (const l of lamps) this.add(l, floor(l.x, l.y), left, top);
    for (const [map, values] of [[uniforms.uLampGlow.value, this.glow], [uniforms.uLampFrom.value, this.from]] as const) {
      const data = map.image.data as unknown as Uint16Array;
      for (let i = 0; i < data.length; i++) data[i] = values[i] ? DataUtils.toHalfFloat(values[i]!) : 0;
      map.needsUpdate = true;
    }
    uniforms.uLampAt.value.set(left * TEXEL, top * TEXEL, 1 / (MAP * TEXEL));
  }

  private add(l: Lamp, ground: number, left: number, top: number): void {
    const { radius, color, power, height } = LIGHTS[l.kind];
    tint.setHex(color).multiplyScalar(power);
    // The outermost texels stay dark, because everything beyond the maps gets their light.
    const cells = (at: number, corner: number) => [Math.max(1, Math.floor((at - radius) / TEXEL) - corner), Math.min(MAP - 2, Math.ceil((at + radius) / TEXEL) - corner)] as const;
    const [i0, i1] = cells(l.x, left);
    const [j0, j1] = cells(l.y, top);
    for (let j = j0; j <= j1; j++) {
      for (let i = i0; i <= i1; i++) {
        const dx = l.x - (left + i + 0.5) * TEXEL;
        const dz = l.y - (top + j + 0.5) * TEXEL;
        // Reach counts along the ground only, as in the sim, so that a step up or down does not change what is lit.
        const d = Math.hypot(dx, dz) / radius;
        if (d >= 1) continue;
        const edge = softEdge(d);
        const here = edge * (1 - 0.75 * d);
        const at = (j * MAP + i) * 4;
        this.glow[at]! += tint.r * here;
        this.glow[at + 1]! += tint.g * here;
        this.glow[at + 2]! += tint.b * here;
        this.glow[at + 3] = Math.max(this.glow[at + 3]!, edge);
        this.from[at]! += dx * here;
        this.from[at + 1]! += (ground + height) * here;
        this.from[at + 2]! += dz * here;
        this.from[at + 3]! += here;
      }
    }
  }
}

/**
 * Keeps the rooms of a cave black until somebody has been in them or there is light in them (GAME_DESIGN section 6). A small map with a texel for each square metre, that every material looks into
 * last of all, so that nothing in such a room can shine through: no lamp, no water, no line around a thing. The rock shows as soon as one of the rooms that it borders on does.
 */
export class RoomMap {
  private area: Area | null = null;
  /** The rooms that each texel shows with. */
  private bits = new Uint16Array(0);
  private shown: number[] = [];

  /** `open` are the rooms that are not black (`shownRooms`). They come out of the black softly, but whoever comes to another map finds them as they are. */
  update(area: Area, open: number, dt: number): void {
    const now = (i: number) => ((open >> i) & 1);
    if (area !== this.area) {
      this.area = area;
      uniforms.uRoomSize.value.set(0, 0);
      if (!area.cave) return;
      const { rooms } = area.cave;
      const { w, h } = area;
      this.bits = rooms.map((own, i) => {
        if (own) return own;
        let all = 0;
        for (const dy of [-1, 0, 1]) for (const dx of [-1, 0, 1]) if (i % w + dx >= 0 && i % w + dx < w) all |= rooms[i + dy * w + dx] ?? 0;
        return all;
      });
      uniforms.uRooms.value.dispose();
      const map = (uniforms.uRooms.value = new DataTexture(new Uint8Array(w * h), w, h, RedFormat));
      map.magFilter = map.minFilter = LinearFilter;
      uniforms.uRoomSize.value.set(1 / w, 1 / h);
      this.shown = Array.from({ length: 16 }, (_, i) => now(i));
    } else {
      if (!area.cave || this.shown.every((v, i) => v === now(i))) return;
      const time = flashes.steady ? ROOM_OPENS_SLOWLY : ROOM_OPENS;
      this.shown = this.shown.map((v, i) => (now(i) ? Math.min(1, v + dt / time) : 0));
    }
    const map = uniforms.uRooms.value;
    const data = map.image.data as Uint8Array;
    const value = this.shown.map((v) => Math.round(smoothstep(0, 1, v) * 255));
    this.bits.forEach((b, i) => {
      let most = 0;
      for (let k = 0; b >> k; k++) if ((b >> k) & 1) most = Math.max(most, value[k]!);
      data[i] = most;
    });
    map.needsUpdate = true;
  }

  /** Another game may be in the same cave with other rooms. */
  reset(): void {
    this.area = null;
  }

  /** Whether a room is on its way out of the black. A paused game goes on drawing until it is there. */
  get opening(): boolean {
    return this.shown.some((v) => v > 0 && v < 1);
  }
}

const tint = new Color();
const smoothstep = (from: number, to: number, x: number) => {
  const t = Math.max(0, Math.min(1, (x - from) / (to - from)));
  return t * t * (3 - 2 * t);
};
/** The same soft edge as `smoothstep(1.0, 0.6, d)` in the shader. */
const softEdge = (d: number) => smoothstep(1, 0.6, d);

/** People stay a little brighter than the shade that they stand in, so that they can be picked out under the trees. */
const LIFT = 'outgoingLight += diffuseColor.rgb * 0.14;';

/**
 * What happens to a thing between the camera and the player.
 * `scene` opens a hole around the player, and around a Kept that is about to strike or was hit.
 * `ground` opens only for the player, because only around the player does the terrain have earth inside to show.
 * `figure` thins out where it covers the player. Most of it always stays, because an enemy must not vanish.
 * `none` leaves it alone.
 */
export type Cut = 'scene' | 'ground' | 'figure' | 'none';

/** How much of a fragment stays, by its offset from a person's middle. The hole is tall, or
 * treetops would hang in the air above it, and stops at the feet, so that low things are left whole. */
const HOLE = 'smoothstep(1.05, 1.6, length(off * vec2(1.0, off.y > 0.0 ? 0.45 : 1.5)))';
const KEEP: Record<Exclude<Cut, 'none'>, string> = {
  scene: HOLE,
  ground: HOLE,
  figure: 'mix(0.7, 1.0, smoothstep(0.35, 0.75, length(off * vec2(1.0, 0.55))))',
};

/** The dark shape of a figure. A trace of light and shade is left, so that head and shoulders stand out. */
const SHAPE = 'outgoingLight = mix(outgoingLight, uShape * (0.55 + 0.45 * max(0.0, vWorldNormal.y) + 0.8 * dot(diffuseColor.rgb, vec3(0.33))), uPresence.y);';

/** `from` is the fragment's offset from the middle of a person, turned to face the camera; `up` its height above their feet. */
const STAYS = (cut: Exclude<Cut, 'none'>) => `
        float stays(vec3 from, float up, float size) {
          if (from.z <= ${cut === 'figure' ? '0.4' : '0.05'} || up <= 0.55) return 1.0;
          // Small for the branches that they are standing in, full size for what is well in front.
          vec2 off = from.xy / (size * mix(0.6, 1.0, smoothstep(0.05, 1.0, from.z)));
          return ${KEEP[cut]};
        }`;

/** The same rule for a point in the world, for asking what the picture shows without drawing it. The camera looks from the direction (s, c). */
export function cutOpen(cut: 'scene' | 'ground', x: number, y: number, z: number, s: number, c: number): boolean {
  const open = (feet: { x: number; y: number; z: number }, size: number) => {
    const [dx, up, dz] = [x - feet.x, y - feet.y, z - feet.z];
    const flat = dx * s + dz * c;
    const toward = flat * COS + (up - 0.85) * SIN;
    if (size <= 0 || toward <= 0.05 || up <= 0.55) return false;
    const wide = size * (0.6 + 0.4 * smoothstep(0.05, 1, toward));
    const high = ((up - 0.85) * COS - flat * SIN) / wide;
    // Halfway through its soft edge.
    return Math.hypot((dx * c - dz * s) / wide, high * (high > 0 ? 0.45 : 1.5)) < (1.05 + 1.6) / 2;
  };
  return open(uniforms.uPlayer.value, 1) || (cut === 'scene' && uniforms.uFoes.value.some((f) => open(f, f.w)));
}

/** Drops that hit the ground: in each square now and then a ring that opens and fades, never twice in the same place. */
export const SPLASHES = `
        float splash(vec2 at) {
          vec2 cell = floor(at * 2.2);
          float t = uTime * 2.6 + grain(cell) * 7.0;
          vec3 luck = fract(sin(vec3(dot(cell, vec2(12.99, 78.23)), dot(cell, vec2(39.35, 11.14)), dot(cell, vec2(73.16, 52.24))) + floor(t) * 4.71) * 437.585);
          float age = fract(t);
          float ring = abs(length(at * 2.2 - cell - 0.25 - 0.5 * luck.xy) - 0.05 - 0.2 * age);
          return luck.z > uRain * 0.3 ? 0.0 : (1.0 - smoothstep(0.02, 0.07, ring)) * (1.0 - age) * 0.9;
        }`;

const FOES = `for (int i = 0; i < ${MAX_FOES}; i++) {
            if (uFoes[i].w <= 0.0) continue;
            vec3 from = vWorld - uFoes[i].xyz;
            keep = min(keep, stays(mat3(viewMatrix) * (from - vec3(0.0, 0.85, 0.0)), from.y, uFoes[i].w));
          }`;

/** Where the fog hides things for good they are left out, or a tree in front would stand as a pale shape before what is near enough to be seen. */
const THINS = 'keep *= 1.0 - smoothstep(0.8, 0.95, distance(vWorld.xz, uPlayer.xz) / uClear);';

/** For one figure, in a material of its own: x how much of it is there, y how far it is only a dark shape. */
export const presenceOf = (mat: Material): Vector2 => ((mat.userData.uPresence ??= { value: new Vector2(1, 0) }) as { value: Vector2 }).value;

/**
 * Adds the game's own lighting to a Lambert material: small coloured light pools, a sight limit around the player, glowing voxels, and a
 * cut-away so that nothing nearer the camera hides the player. One shader does all of it, so every object agrees about what is visible.
 */
export function patch<T extends Material>(mat: T, cut: Cut = 'scene'): T {
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    presenceOf(mat);
    if (cut === 'figure') shader.uniforms.uPresence = mat.userData.uPresence as { value: Vector2 };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float glow;\nvarying float vGlow;\nvarying vec3 vWorld;\nvarying vec3 vWorldNormal;')
      .replace(
        '#include <project_vertex>',
        `#include <project_vertex>
        vGlow = glow;
        vec4 wp = vec4(transformed, 1.0);
        vec3 wn = objectNormal;
        #ifdef USE_INSTANCING
          wp = instanceMatrix * wp;
          wn = mat3(instanceMatrix) * wn;
        #endif
        vWorld = (modelMatrix * wp).xyz;
        vWorldNormal = mat3(modelMatrix) * wn;`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform float uTime;
        uniform vec3 uPlayer;
        uniform float uSight;
        uniform float uVeil;
        uniform vec3 uFog;
        uniform float uClear;
        uniform float uMist;
        uniform float uRain;
        uniform vec4 uOwn;
        uniform vec3 uOwnColor;
        uniform highp sampler2D uLampGlow;
        uniform highp sampler2D uLampFrom;
        uniform vec3 uLampAt;
        uniform vec2 uLampPower;
        uniform sampler2D uRooms;
        uniform vec2 uRoomSize;
        uniform vec4 uCut;
        uniform vec4 uFoes[${MAX_FOES}];
        ${cut === 'figure' ? 'uniform vec2 uPresence;\n        uniform vec3 uShape;' : ''}
        varying float vGlow;
        varying vec3 vWorld;
        varying vec3 vWorldNormal;
        /** How strongly a light shines on a face, by the way to it and its reach. */
        float falls(vec3 to, float reach) {
          float high = to.y / (reach * 0.9);
          return (0.45 + 0.55 * max(0.0, dot(normalize(vWorldNormal), normalize(to)))) / (1.0 + high * high);
        }
        float grain(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }
        ${cut === 'none' ? '' : STAYS(cut)}
        ${cut === 'ground' ? SPLASHES : ''}`,
      )
      .replace(
        '#include <clipping_planes_fragment>',
        cut === 'none'
          ? '#include <clipping_planes_fragment>'
          : `#include <clipping_planes_fragment>
        {
          float keep = stays(-vViewPosition - uCut.xyz, vWorld.y - uCut.w, 1.0);
          ${cut === 'scene' ? FOES : cut === 'figure' ? 'keep *= uPresence.x;' : ''}
          ${cut === 'scene' ? THINS : ''}
          if (keep < 0.999 && keep <= grain(gl_FragCoord.xy)) discard;
        }`,
      )
      .replace(
        '#include <opaque_fragment>',
        `{
          vec3 extra = vec3(0.0);
          float dark = 1.0;
          vec3 to = uOwn.xyz - vWorld;
          float d = length(to.xz) / max(uOwn.w, 0.001);
          if (d < 1.0) {
            float edge = smoothstep(1.0, 0.6, d);
            dark = 1.0 - edge;
            extra = uOwnColor * edge * (1.0 - 0.75 * d) * falls(to, uOwn.w);
          }
          if (uLampPower.x > 0.0) {
            vec2 at = (vWorld.xz - uLampAt.xy) * uLampAt.z;
            vec4 glow = texture2D(uLampGlow, at);
            if (glow.a > 0.0) {
              vec4 from = texture2D(uLampFrom, at);
              to = from.xyz / max(from.w, 1e-4) - vec3(0.0, vWorld.y, 0.0);
              // Lamps apart from each other waver apart from each other.
              float turn = dot(vWorld.xz + to.xz, vec2(0.9, 0.7));
              float waver = 0.6 * sin(uTime * 9.1 + turn) + 0.4 * sin(uTime * 23.7 + turn * 2.3);
              dark = min(dark, 1.0 - glow.a);
              extra += glow.rgb * uLampPower.x * (1.0 + uLampPower.y * waver) * falls(to, ${REACH.toFixed(1)});
            }
          }
          ${cut === 'scene' || cut === 'ground' ? '' : LIFT}
          outgoingLight += diffuseColor.rgb * extra;
          ${cut === 'ground' ? 'if (uRain > 0.0) outgoingLight *= 1.0 - 0.24 * uRain + uRain * splash(vWorld.xz) * step(0.5, vWorldNormal.y);' : ''}
          outgoingLight = mix(outgoingLight, diffuseColor.rgb * 1.25, vGlow);
          float far = distance(vWorld.xz, uPlayer.xz);
          ${
            // Where fog and not the dark is what limits sight, the soft edge of the night must not pale a figure that is still in sight.
            cut === 'figure' ? 'float soft = uSight * mix(0.55, 0.85, smoothstep(0.7, 1.0, uSight / uClear));' : 'float soft = uSight * 0.55;'
          }
          float veil = smoothstep(soft, uSight, far) * dark * uVeil;
          if (uMist > 0.0) {
            // Banks that drift by. Thin where people fight, and gone at the player's feet.
            vec2 at = vWorld.xz * 0.42 + vec2(uTime * 0.16, uTime * 0.07);
            float bank = 0.5 + 0.25 * (sin(at.x + 1.7 * sin(at.y * 0.8)) + sin(at.y * 1.3 - 1.4 * sin(at.x * 0.6 - uTime * 0.11)));
            veil = max(veil, uMist * bank * 0.42 * smoothstep(1.5, 7.0, far));
          }
          // Somebody who can still be seen has to be noticed: a shape in the fog up to where the rules hide it.
          veil = max(veil, smoothstep(uClear * ${cut === 'figure' ? '0.85' : '0.5'}, uClear, far));
          outgoingLight = mix(outgoingLight, uFog, veil);
          ${cut === 'figure' ? SHAPE : ''}
          // The side of a rock is part of the room that it looks into.
          if (uRoomSize.x > 0.0) outgoingLight = mix(uFog, outgoingLight, texture2D(uRooms, (vWorld.xz + vWorldNormal.xz * 0.5) * uRoomSize).r);
        }
        #include <opaque_fragment>`,
      )
      // Less than one step of colour, scattered: without it the soft edges of a light show as rings on a dark screen.
      .replace('#include <dithering_fragment>', '#include <dithering_fragment>\ngl_FragColor.rgb += (grain(gl_FragCoord.xy) - 0.5) / 255.0;');
  };
  mat.customProgramCacheKey = () => `st-${mat.type}-${cut}`;
  return mat;
}

/** The standard material for blocks, props and characters. */
export const blockMaterial = (cut: Cut = 'scene') => patch(new MeshLambertMaterial({ name: `block ${cut}`, vertexColors: true }), cut);
