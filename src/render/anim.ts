import type { Figure } from './models/people.ts';

export interface Pose {
  /** Ground speed in m/s. */
  speed: number;
  /** Phase of the walk cycle in radians, advanced by distance so feet do not slide. */
  stride: number;
  time: number;
  /** 0 to 1 through a swing, or -1. */
  swing: number;
  swingKind: 'slash' | 'chop' | 'thrust' | 'shoot' | 'reach' | 'eat';
  /** 0 to 1 raise before a strike, for enemies; -1 when not winding up. */
  windup: number;
  /** 0 to 1 through a dodge, or -1. */
  dodge: number;
  /** Seconds since last hit. */
  hurt: number;
  /** 0 to 1, falling over. */
  down: number;
  /** Bent forward: sneaking, prowling, wounded. */
  crouch: number;
  /** Seconds of stillness look different on the Kept: they do not breathe, they tilt. */
  kept: boolean;
  /** Radians the head turns away from the body. */
  look: number;
  holding: boolean;
}

export const restPose = (): Pose => ({
  speed: 0, stride: 0, time: 0, swing: -1, swingKind: 'slash', windup: -1, dodge: -1, hurt: 9, down: 0, crouch: 0, kept: false, look: 0, holding: false,
});

const ease = (t: number) => t * t * (3 - 2 * t);
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

/** Sets every bone from scratch, so poses never drift. Limbs swing around x; negative is forward. */
export function applyPose(f: Figure, p: Pose): void {
  const [root, body, head, armL, armR, legL, legR] = f.bones as [typeof f.bones[0], ...typeof f.bones];
  const go = Math.min(1, p.speed / 2);
  const run = Math.max(0, Math.min(1, (p.speed - 3.5) / 2));
  const s = Math.sin(p.stride);
  const amp = lerp(0.45, 0.95, run) * go;

  root!.rotation.set(0, 0, 0);
  root!.position.y = f.hipHeight + Math.abs(Math.cos(p.stride)) * 0.06 * go - p.crouch * 0.1;
  body!.rotation.set(0.05 + run * 0.22 * go + p.crouch * 0.45, s * 0.1 * go, 0);
  head!.rotation.set(-run * 0.12 - p.crouch * 0.35, p.look, 0);
  legL!.rotation.set(s * amp - p.crouch * 0.25, 0, 0);
  legR!.rotation.set(-s * amp - p.crouch * 0.25, 0, 0);
  armL!.rotation.set(-s * amp * 0.9, 0, -0.06);
  armR!.rotation.set(s * amp * 0.9, 0, 0.06);

  if (go < 0.2) {
    if (p.kept) {
      // Unnaturally still, with the head slowly tipping to one side and snapping back.
      const t = (p.time * 0.25) % 1;
      head!.rotation.z = t < 0.92 ? t * 0.4 : (1 - t) * 4.6;
      armL!.rotation.x = 0.06;
      armR!.rotation.x = 0.06;
    } else {
      const b = Math.sin(p.time * 2.2);
      body!.rotation.x += b * 0.015;
      armL!.rotation.z = -0.08 - b * 0.02;
      armR!.rotation.z = 0.08 + b * 0.02;
    }
  }
  if (p.holding) armR!.rotation.x = armR!.rotation.x * 0.45 - 0.45;

  if (p.windup >= 0) {
    // Rises fast and hangs, so it reads as a threat from the first frame.
    const t = ease(Math.min(1, p.windup * 1.8));
    const shake = p.windup > 0.55 ? Math.sin(p.time * 60) * 0.04 : 0;
    armR!.rotation.x = lerp(armR!.rotation.x, -2.75, t) + shake;
    armL!.rotation.x = lerp(armL!.rotation.x, -2.3, t) + shake;
    body!.rotation.x = lerp(body!.rotation.x, -0.28, t);
    root!.position.y += 0.05 * t;
  }
  if (p.swing >= 0) {
    const t = p.swing;
    switch (p.swingKind) {
      case 'slash': {
        const k = t < 0.3 ? -ease(t / 0.3) * 0.7 : lerp(-0.7, 1, ease(Math.min(1, (t - 0.3) / 0.22)));
        const back = t > 0.6 ? 1 - ease((t - 0.6) / 0.4) : 1;
        body!.rotation.y = -k * 0.75 * back;
        armR!.rotation.set(-1.45 * back, 0, (0.9 - k * 1.1) * back);
        armL!.rotation.x = 0.5 * back;
        break;
      }
      case 'chop': {
        const k = t < 0.36 ? ease(t / 0.36) : 1 - ease(Math.min(1, (t - 0.36) / 0.16)) * 1.25;
        const back = t > 0.65 ? 1 - ease((t - 0.65) / 0.35) : 1;
        armR!.rotation.x = -lerp(0.7, 2.6, k) * back;
        armL!.rotation.x = -lerp(0.7, 2.2, k) * back;
        body!.rotation.x += lerp(0.35, -0.2, k) * back;
        break;
      }
      case 'thrust': {
        const k = t < 0.3 ? -ease(t / 0.3) : lerp(-1, 1, ease(Math.min(1, (t - 0.3) / 0.15)));
        const back = t > 0.55 ? 1 - ease((t - 0.55) / 0.45) : 1;
        armR!.rotation.x = lerp(-0.5, -1.5, back) + (k < 0 ? 0.6 : 0);
        body!.rotation.y = -k * 0.4 * back;
        body!.rotation.x += Math.max(0, k) * 0.25 * back;
        break;
      }
      case 'shoot':
        armL!.rotation.x = -1.5;
        armR!.rotation.x = t < 0.35 ? -1.5 + ease(t / 0.35) * 0.3 : -1.1;
        body!.rotation.y = 0.5;
        head!.rotation.y = -0.5;
        break;
      case 'reach': {
        const k = Math.sin(Math.min(1, t) * Math.PI);
        body!.rotation.x += k * 0.75;
        armR!.rotation.x = -1.2 * k;
        armL!.rotation.x = -0.9 * k;
        legL!.rotation.x -= k * 0.3;
        break;
      }
      case 'eat':
        armR!.rotation.set(-1.9, 0, -0.5);
        head!.rotation.x = 0.15 + Math.sin(p.time * 18) * 0.05;
        break;
    }
  }
  if (p.dodge >= 0) {
    const t = p.dodge;
    root!.rotation.x = ease(t) * Math.PI * 2;
    root!.position.y = f.hipHeight * (1 - Math.sin(t * Math.PI) * 0.35);
    body!.rotation.x = 0.9;
    legL!.rotation.x = legR!.rotation.x = -1.5 * Math.sin(t * Math.PI);
    armL!.rotation.x = armR!.rotation.x = -1.2;
  }
  if (p.hurt < 0.3) {
    const k = 1 - p.hurt / 0.3;
    body!.rotation.x -= k * 0.5;
    head!.rotation.x -= k * 0.4;
    armL!.rotation.z -= k * 0.7;
    armR!.rotation.z += k * 0.7;
  }
  if (p.down > 0) {
    const t = ease(Math.min(1, p.down));
    root!.rotation.x = -t * 1.5;
    root!.position.y = lerp(f.hipHeight, 0.2, t);
    armL!.rotation.set(-0.3 * t, 0, -1.1 * t);
    armR!.rotation.set(-0.5 * t, 0, 0.9 * t);
    legL!.rotation.x = 0.1;
    legR!.rotation.x = -0.25 * t;
  }
}
