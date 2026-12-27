import { Color, MeshLambertMaterial, Vector3, Vector4, type Material } from 'three';

export const MAX_LIGHTS = 8;

/** Values shared by every world material. Written once a frame by the engine. */
export const uniforms = {
  uTime: { value: 0 },
  uPlayer: { value: new Vector3() },
  /** Distance at which the world is fully hidden. */
  uSight: { value: 60 },
  uFog: { value: new Color(0x9fb4b8) },
  /** xyz position, w radius. */
  uLights: { value: Array.from({ length: MAX_LIGHTS }, () => new Vector4(0, 0, 0, 0)) },
  uLightColors: { value: Array.from({ length: MAX_LIGHTS }, () => new Color(0, 0, 0)) },
  uLightCount: { value: 0 },
  /** Player's position in camera space; w is the feet height in the world. */
  uCut: { value: new Vector4(0, 0, -1e6, 0) },
};

/** People stay a little brighter than the shade that they stand in, so that they can be picked out under the trees. */
const LIFT = 'outgoingLight += diffuseColor.rgb * 0.14;';

/**
 * What happens to a thing between the camera and the player. `scene` opens a hole around the player. `figure` thins out only where it
 * covers them, and never below half, because an enemy must not vanish. `none` leaves it alone.
 */
export type Cut = 'scene' | 'figure' | 'none';

/** How much of a fragment stays, by its offset from the player's middle. The hole is tall, or
 * treetops would hang in the air above it, and stops at the feet, so that low things are left whole. */
const KEEP: Record<'scene' | 'figure', string> = {
  scene: 'smoothstep(1.05, 1.6, length(off * vec2(1.0, off.y > 0.0 ? 0.45 : 1.5)))',
  figure: 'mix(0.55, 1.0, smoothstep(0.35, 0.75, length(off * vec2(1.0, 0.55))))',
};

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
        uniform vec3 uFog;
        uniform vec4 uLights[${MAX_LIGHTS}];
        uniform vec3 uLightColors[${MAX_LIGHTS}];
        uniform int uLightCount;
        uniform vec4 uCut;
        varying float vGlow;
        varying vec3 vWorld;
        varying vec3 vWorldNormal;
        float grain(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }`,
      )
      .replace(
        '#include <clipping_planes_fragment>',
        cut === 'none'
          ? '#include <clipping_planes_fragment>'
          : `#include <clipping_planes_fragment>
        {
          vec3 vp = -vViewPosition;
          float up = vWorld.y - uCut.w;
          float nearer = vp.z - uCut.z;
          if (nearer > ${cut === 'scene' ? '0.05' : '0.4'} && up > 0.55) {
            // Small for the branches that the player is standing in, full size for what is well in front.
            vec2 off = (vp.xy - uCut.xy) / mix(0.6, 1.0, smoothstep(0.05, 1.0, nearer));
            float keep = ${KEEP[cut]};
            if (keep < 0.999 && keep <= grain(gl_FragCoord.xy)) discard;
          }
        }`,
      )
      .replace(
        '#include <opaque_fragment>',
        `{
          vec3 n = normalize(vWorldNormal);
          vec3 extra = vec3(0.0);
          for (int i = 0; i < ${MAX_LIGHTS}; i++) {
            if (i >= uLightCount) break;
            vec3 to = uLights[i].xyz - vWorld;
            float d = length(to) / max(uLights[i].w, 0.001);
            if (d >= 1.0) continue;
            float fall = (1.0 - d * d);
            // Three soft steps instead of a smooth ramp suits the blocks.
            fall = mix(fall * fall, floor(fall * fall * 7.0 + 0.5) / 7.0, 0.35);
            extra += uLightColors[i] * fall * (0.45 + 0.55 * max(0.0, dot(n, normalize(to))));
          }
          ${cut === 'scene' ? '' : LIFT}
          outgoingLight += diffuseColor.rgb * extra;
          outgoingLight = mix(outgoingLight, diffuseColor.rgb * 1.25, vGlow);
          float far = distance(vWorld.xz, uPlayer.xz);
          outgoingLight = mix(outgoingLight, uFog, smoothstep(uSight * 0.55, uSight, far));
        }
        #include <opaque_fragment>`,
      );
  };
  mat.customProgramCacheKey = () => `st-${mat.type}-${cut}`;
  return mat;
}

/** The standard material for blocks, props and characters. */
export const blockMaterial = (cut: Cut = 'scene') => patch(new MeshLambertMaterial({ vertexColors: true }), cut);
