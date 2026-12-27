import { Color, MeshLambertMaterial, Vector3, Vector4, type Material } from 'three';
import { KEPT_AI } from '../data/tuning.ts';

export const MAX_LIGHTS = 8;
/** As many as may attack at once. */
const MAX_FOES = KEPT_AI.maxAttackers;

/** Values shared by every world material. Written once a frame by the engine. */
export const uniforms = {
  uTime: { value: 0 },
  uPlayer: { value: new Vector3() },
  /** Distance at which the world is hidden, where no light falls. */
  uSight: { value: 60 },
  /** How completely. At night a trace of the outlines is left, and more of them at dusk and dawn. */
  uVeil: { value: 1 },
  uFog: { value: new Color(0x9fb4b8) },
  /** xyz position, w reach on the ground. */
  uLights: { value: Array.from({ length: MAX_LIGHTS }, () => new Vector4(0, 0, 0, 0)) },
  uLightColors: { value: Array.from({ length: MAX_LIGHTS }, () => new Color(0, 0, 0)) },
  uLightCount: { value: 0 },
  /** Player's position in camera space; w is the feet height in the world. */
  uCut: { value: new Vector4(0, 0, -1e6, 0) },
  /** Kept about to strike: where their feet are in the world, and the size of the opening around them (0 for none). */
  uFoes: { value: Array.from({ length: MAX_FOES }, () => new Vector4(0, 0, 0, 0)) },
};

/** People stay a little brighter than the shade that they stand in, so that they can be picked out under the trees. */
const LIFT = 'outgoingLight += diffuseColor.rgb * 0.14;';

/**
 * What happens to a thing between the camera and the player.
 * `scene` opens a hole around the player, and around a Kept that is about to strike.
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

/** `from` is the fragment's offset from the middle of a person, turned to face the camera; `up` its height above their feet. */
const STAYS = (cut: Exclude<Cut, 'none'>) => `
        float stays(vec3 from, float up, float size) {
          if (from.z <= ${cut === 'figure' ? '0.4' : '0.05'} || up <= 0.55) return 1.0;
          // Small for the branches that they are standing in, full size for what is well in front.
          vec2 off = from.xy / (size * mix(0.6, 1.0, smoothstep(0.05, 1.0, from.z)));
          return ${KEEP[cut]};
        }`;

const FOES = `for (int i = 0; i < ${MAX_FOES}; i++) {
            if (uFoes[i].w <= 0.0) continue;
            vec3 from = vWorld - uFoes[i].xyz;
            keep = min(keep, stays(mat3(viewMatrix) * (from - vec3(0.0, 0.85, 0.0)), from.y, uFoes[i].w));
          }`;

/**
 * Adds the game's own lighting to a Lambert material: small coloured light pools, a sight limit around the player, glowing voxels, and a
 * cut-away so that nothing nearer the camera hides the player. One shader does all of it, so every object agrees about what is visible.
 */
export function patch<T extends Material>(mat: T, cut: Cut = 'scene'): T {
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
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
        uniform vec4 uLights[${MAX_LIGHTS}];
        uniform vec3 uLightColors[${MAX_LIGHTS}];
        uniform int uLightCount;
        uniform vec4 uCut;
        uniform vec4 uFoes[${MAX_FOES}];
        varying float vGlow;
        varying vec3 vWorld;
        varying vec3 vWorldNormal;
        float grain(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }
        ${cut === 'none' ? '' : STAYS(cut)}`,
      )
      .replace(
        '#include <clipping_planes_fragment>',
        cut === 'none'
          ? '#include <clipping_planes_fragment>'
          : `#include <clipping_planes_fragment>
        {
          float keep = stays(-vViewPosition - uCut.xyz, vWorld.y - uCut.w, 1.0);
          ${cut === 'scene' ? FOES : ''}
          if (keep < 0.999 && keep <= grain(gl_FragCoord.xy)) discard;
        }`,
      )
      .replace(
        '#include <opaque_fragment>',
        `{
          vec3 n = normalize(vWorldNormal);
          vec3 extra = vec3(0.0);
          float dark = 1.0;
          for (int i = 0; i < ${MAX_LIGHTS}; i++) {
            if (i >= uLightCount) break;
            vec3 to = uLights[i].xyz - vWorld;
            // Reach counts along the ground only, as in the sim, so that a step up or down does not change what is lit.
            float d = length(to.xz) / max(uLights[i].w, 0.001);
            if (d >= 1.0) continue;
            float edge = smoothstep(1.0, 0.6, d);
            dark = min(dark, 1.0 - edge);
            float high = to.y / (uLights[i].w * 0.9);
            extra += uLightColors[i] * edge * (1.0 - 0.75 * d) / (1.0 + high * high) * (0.45 + 0.55 * max(0.0, dot(n, normalize(to))));
          }
          ${cut === 'scene' || cut === 'ground' ? '' : LIFT}
          outgoingLight += diffuseColor.rgb * extra;
          outgoingLight = mix(outgoingLight, diffuseColor.rgb * 1.25, vGlow);
          float far = distance(vWorld.xz, uPlayer.xz);
          outgoingLight = mix(outgoingLight, uFog, smoothstep(uSight * 0.55, uSight, far) * dark * uVeil);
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
export const blockMaterial = (cut: Cut = 'scene') => patch(new MeshLambertMaterial({ vertexColors: true }), cut);
