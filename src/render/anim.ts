import type { Figure } from './models/people.ts';

export interface Pose {
  /** Ground speed in m/s. */
  speed: number;
  /** Phase of the walk cycle in radians, advanced by distance so feet do not slide. */
  stride: number;
  time: number;
  /** 0 to 1 through a swing, or -1. */
  swing: number;
  swingKind: 'slash' | 'slam' | 'sweep' | 'chop' | 'thrust' | 'shoot' | 'reach' | 'eat';
  /** 0 to 1 raise before a strike, for enemies; -1 when not winding up. */
  windup: number;
  /** That raise is for a blow all round: low and to one side, instead of over the head. */
  low: boolean;
  /** 0 to 1: drags a leg and holds its side. */
  limp: number;
  /** 0 to 1 through a dodge, or -1. */
  dodge: number;
  /** Seconds since last hit. */
  hurt: number;
  /** 0 to 1, falling over. */
  down: number;
  /** Lying there, but not dead: it stirs. */
  stirs: boolean;
  /** Bent forward: sneaking, prowling, wounded. */
  crouch: number;
  /** Seconds of stillness look different on the Kept: they do not breathe, they tilt. */
  kept: boolean;
  /** Radians the head turns away from the body. */
  look: number;
  holding: boolean;
  /** 0 to 1: shivers with cold, with the arms held close. `trembles` is off for whoever wants nothing to shake: then only the arms say it. */
  shiver: number;
  trembles: boolean;
  /** What it does with its hands besides fighting. */
  busy: 'none' | 'call' | 'drag' | 'grope';
  /** Seconds into a cough that shakes all of it, or -1. How hard it is, from 0 to 1. */
  cough: number;
  choking: number;
  /** An arm over nose and mouth. */
  covers: boolean;
  /** 0 to 1: stands still with its face up, as if it heard something above. */
  lift: number;
  /** 0 to 1: sits on something as high as the knees. */
  sits: number;
  /** A spoon that is brought down again and again: how far the arm is up now, from 0 to 1, or -1 without one, and whether it goes up high this time. */
  spoon: number;
  high: boolean;
  /** 0 to 1: holds somebody back with the flat of the other hand. */
  hand: number;
  /** 0 to 1 through one turn of a crank that stands before it, or -1. */
  cranks: number;
  /** Something heavy is in its hands: it goes up slowly and with both arms. */
  heavy: boolean;
  /** Set by `applyPose`: how far the hand tips a held tool toward the line of the arm, in radians. */
  wrist: number;
}

export const restPose = (): Pose => ({
  speed: 0, stride: 0, time: 0, swing: -1, swingKind: 'slash', windup: -1, low: false, limp: 0, dodge: -1, hurt: 9, down: 0, stirs: false, crouch: 0, kept: false, look: 0, holding: false, shiver: 0, trembles: true, busy: 'none', cough: -1, choking: 1, covers: false, lift: 0, sits: 0, spoon: -1, high: false, hand: 0, cranks: -1, heavy: false, wrist: 0,
});

/** How somebody sits, with their hands on the table or in their lap. */
const SEAT = { sinks: 0.34, body: 0.1, legs: -1.42, arms: -0.62 };

const ease = (t: number) => t * t * (3 - 2 * t);
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

/** How fast they shiver, in radians a second, how long a fit of it takes and how much of that they shiver hard. */
const SHAKES = { fast: 52, every: 1.7, hard: 0.62 };
/** When each cough comes, as in its sound (`SOUNDS.cough`), and how long one shakes them. In seconds. */
const COUGH = { at: [0, 0.26, 0.46], takes: 0.2 };

/** How far the body winds up to the side for a sweep, in radians. */
const SWEEP = { back: 1.25 };

/** Sets every bone from scratch, so poses never drift. Limbs swing around x; negative is forward. */
export function applyPose(f: Figure, p: Pose): void {
  const [root, body, head, armL, armR, legL, legR] = f.bones as [typeof f.bones[0], ...typeof f.bones];
  const go = Math.min(1, p.speed / 2);
  const run = Math.max(0, Math.min(1, (p.speed - 3.5) / 2));
  const s = Math.sin(p.stride);
  const amp = lerp(0.45, 0.95, run) * go;

  p.wrist = 0;
  root!.rotation.set(0, 0, 0);
  root!.position.x = 0;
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
  if (p.limp > 0) {
    // One leg stays stiff. The body sinks onto it and heaves itself up again with every step, which reads from far off and from any side.
    const step = Math.sin(p.stride) * go;
    legL!.rotation.x = lerp(legL!.rotation.x, -0.12 + step * 0.15, p.limp);
    legL!.rotation.z = -0.16 * p.limp;
    legR!.rotation.x = lerp(legR!.rotation.x, -step * 0.7 - 0.1, p.limp);
    root!.rotation.z = (0.1 + step * 0.17) * p.limp;
    root!.position.y -= (0.07 + Math.max(0, step) * 0.12) * p.limp;
    body!.rotation.x += (0.12 + Math.max(0, step) * 0.16) * p.limp;
    // One hand on its side, the other hangs.
    armL!.rotation.set(lerp(armL!.rotation.x, 0.35, p.limp), 0, lerp(-0.06, 0.6, p.limp));
    armR!.rotation.x = lerp(armR!.rotation.x, -0.35 - step * 0.2, p.limp);
  }
  if (p.shiver > 0) {
    // Drawn up small, with the arms round themselves. In fits, or it would look like a fault of the picture.
    const k = p.shiver;
    const still = 1 - go * 0.45;
    body!.rotation.x += 0.2 * k;
    head!.rotation.x += 0.16 * k;
    root!.position.y -= 0.03 * k;
    armL!.rotation.set(lerp(armL!.rotation.x, -1.05, k * still), 0, lerp(armL!.rotation.z, 0.72, k * still));
    armR!.rotation.set(lerp(armR!.rotation.x, -0.85, k * still), 0, lerp(armR!.rotation.z, -0.72, k * still));
    if (p.trembles) {
      const hard = (p.time % SHAKES.every) / SHAKES.every < SHAKES.hard ? 1 : 0.25;
      const shake = Math.sin(p.time * SHAKES.fast) * k * hard;
      root!.position.x = shake * 0.022;
      body!.rotation.z += shake * 0.055;
      head!.rotation.z -= shake * 0.09;
    }
  }
  if (p.holding) armR!.rotation.x = armR!.rotation.x * 0.45 - 0.45;

  switch (p.busy) {
    case 'call':
      // One hand presses the headset, the other holds the microphone. It stands bolt upright, unlike anyone else in a fight.
      armL!.rotation.set(-2.55, 0, 0.35);
      armR!.rotation.set(-1.9, 0, -0.55);
      body!.rotation.set(-0.12, 0, 0);
      head!.rotation.set(-0.2, 0, 0.22 + Math.sin(p.time * 7) * 0.05);
      break;
    case 'drag':
      // Bent over backwards, both hands on the other one.
      armL!.rotation.set(-1.15, 0, 0.12);
      armR!.rotation.set(-1.15, 0, -0.12);
      body!.rotation.x = 0.55 + Math.sin(p.stride) * 0.08;
      break;
    case 'grope':
      // Feels its way with one hand while the head turns after sounds.
      armL!.rotation.x = -0.95 + Math.sin(p.time * 1.7) * 0.25;
      armL!.rotation.z = Math.sin(p.time * 1.1) * 0.3;
      head!.rotation.z = Math.sin(p.time * 0.9) * 0.35;
      break;
    default:
  }

  if (p.lift > 0) {
    // Out of whatever it was bent over, upright and with the throat bare. All of them at once: it has to be seen from across a room.
    const k = ease(p.lift);
    body!.rotation.x = lerp(body!.rotation.x, -0.1, k);
    head!.rotation.set(lerp(head!.rotation.x, -0.75, k), lerp(head!.rotation.y, 0, k), lerp(head!.rotation.z, 0, k));
    armL!.rotation.set(lerp(armL!.rotation.x, 0.12, k), 0, lerp(armL!.rotation.z, -0.2, k));
    armR!.rotation.set(lerp(armR!.rotation.x, 0.12, k), 0, lerp(armR!.rotation.z, 0.2, k));
  }

  if (p.sits > 0) {
    const k = ease(p.sits);
    root!.position.y = lerp(root!.position.y, f.hipHeight - SEAT.sinks, k);
    body!.rotation.x = lerp(body!.rotation.x, SEAT.body, k);
    head!.rotation.x = lerp(head!.rotation.x, 0.16, k);
    legL!.rotation.set(SEAT.legs * k, 0, -0.1 * k);
    legR!.rotation.set(SEAT.legs * k, 0, 0.1 * k);
    armL!.rotation.set(lerp(armL!.rotation.x, SEAT.arms, k), 0, 0.16 * k);
    armR!.rotation.set(lerp(armR!.rotation.x, SEAT.arms, k), 0, -0.16 * k);
  }
  if (p.spoon >= 0) {
    // For a long one the whole arm goes up over the head and the back with it, for a short one it is no more than the forearm.
    armR!.rotation.set(lerp(-0.55, p.high ? -2.95 : -1.25, p.spoon), 0, lerp(0.1, p.high ? 0.25 : 0, p.spoon));
    body!.rotation.x += p.high ? lerp(0.08, -0.16, p.spoon) : 0;
    head!.rotation.z = 0;
  }
  if (p.hand > 0) {
    const k = ease(p.hand);
    armL!.rotation.set(lerp(armL!.rotation.x, -1.55, k), 0, lerp(armL!.rotation.z, 0.12, k));
    body!.rotation.x = lerp(body!.rotation.x, 0.16, k);
    head!.rotation.z *= 1 - k;
  }
  if (p.cranks >= 0) {
    // Both hands go round with it, and the back helps.
    const a = p.cranks * Math.PI * 2;
    armR!.rotation.set(-1.15 - Math.sin(a) * 0.42, 0, -0.2);
    armL!.rotation.set(-1 - Math.sin(a) * 0.42, 0, 0.3);
    body!.rotation.x += 0.3 + Math.cos(a) * 0.16;
  }

  if (p.windup >= 0 && p.low) {
    // Bent low and wound up to one side with both arms out behind it, while the legs go on walking. Nothing else in the game stands like that.
    const t = ease(Math.min(1, p.windup * 2));
    const shake = p.windup > 0.55 ? Math.sin(p.time * 60) * 0.04 : 0;
    body!.rotation.set(lerp(body!.rotation.x, 0.42, t), SWEEP.back * t, 0);
    head!.rotation.set(lerp(head!.rotation.x, -0.45, t), -SWEEP.back * 0.8 * t, 0);
    armR!.rotation.set(lerp(armR!.rotation.x, -1.3, t), 0, 1.0 * t + shake);
    armL!.rotation.set(lerp(armL!.rotation.x, -1.3, t), 0, 0.75 * t + shake);
    root!.position.y -= 0.16 * t;
  } else if (p.windup >= 0) {
    // Rises fast and hangs, so it reads as a threat from the first frame.
    const t = ease(Math.min(1, p.windup * (p.heavy ? 1.5 : 1.8)));
    const shake = p.windup > 0.55 ? Math.sin(p.time * 60) * 0.04 : 0;
    armR!.rotation.x = lerp(armR!.rotation.x, -2.75, t) + shake;
    armL!.rotation.x = lerp(armL!.rotation.x, -2.3, t) + shake;
    body!.rotation.x = lerp(body!.rotation.x, p.heavy ? -0.4 : -0.28, t);
    head!.rotation.x = lerp(head!.rotation.x, 0.1, t);
    root!.position.y += 0.05 * t;
  }
  if (p.swing >= 0) {
    const t = p.swing;
    switch (p.swingKind) {
      case 'slash': {
        const k = t < 0.3 ? -ease(t / 0.3) * 0.7 : lerp(-0.7, 1, ease(Math.min(1, (t - 0.3) / 0.22)));
        const back = t > 0.6 ? 1 - ease((t - 0.6) / 0.4) : 1;
        body!.rotation.y = -k * 0.75 * back;
        body!.rotation.x += Math.max(0, k) * 0.16 * back;
        armR!.rotation.set(-1.35 * back, 0, (0.9 - k * 1.1) * back);
        // The blade follows the arm, so that the arc of the cut is as wide as its reach.
        p.wrist = 1.35 * back;
        armL!.rotation.x = 0.5 * back;
        break;
      }
      case 'slam': {
        // Everything it has goes into the ground, and it takes a while to get up again.
        const k = ease(Math.min(1, t / 0.16));
        const back = t > 0.7 ? 1 - ease((t - 0.7) / 0.3) : 1;
        armR!.rotation.set(lerp(-2.6, -0.5, k) * back, 0, 0);
        armL!.rotation.set(lerp(-2.4, -0.6, k) * back, 0, 0.3 * back);
        body!.rotation.x = lerp(body!.rotation.x, lerp(-0.4, 0.85, k), back);
        legL!.rotation.x -= 0.5 * k * back;
        break;
      }
      case 'sweep': {
        // Once all the way round with both arms out, then it stands bent over them until it has its balance back.
        const k = ease(Math.min(1, t / 0.34));
        const back = t > 0.75 ? 1 - ease((t - 0.75) / 0.25) : 1;
        root!.rotation.y = lerp(0, -Math.PI * 2, k);
        body!.rotation.set(lerp(body!.rotation.x, lerp(0.35, 0.8, k), back), lerp(SWEEP.back, -0.7, k) * back, 0);
        armR!.rotation.set(lerp(-1.45, -0.9, k) * back, 0, lerp(1.0, -0.2, k) * back);
        armL!.rotation.set(lerp(-1.45, -0.7, k) * back, 0, lerp(0.75, 0.3, k) * back);
        root!.position.y -= 0.14 * back;
        break;
      }
      case 'chop': {
        // Both hands go up over the head, then stop level with the trunk where the head of the tool bites.
        const k = t < 0.36 ? ease(t / 0.36) : 1 - ease(Math.min(1, (t - 0.36) / 0.1));
        const back = t > 0.65 ? 1 - ease((t - 0.65) / 0.35) : 1;
        armR!.rotation.set(-lerp(1.4, 2.6, k) * back, 0, -0.12 * back);
        armL!.rotation.set(-lerp(1.25, 2.4, k) * back, 0, 0.3 * back);
        body!.rotation.x += lerp(0.32, -0.2, k) * back;
        legL!.rotation.x -= 0.25 * (1 - k) * back;
        legR!.rotation.x += 0.2 * (1 - k) * back;
        p.wrist = lerp(1.05, -0.35, k) * back;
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
  if (p.covers) {
    armL!.rotation.set(-2.05, 0, 0.75);
    head!.rotation.x += 0.12;
  }
  if (p.cough >= 0 && p.down <= 0) {
    // Bent over with a fist at the mouth. Each cough throws the head and the back forward once, and after the last they hang there and get their breath back.
    const k = p.choking * ease(Math.min(1, p.cough / 0.12));
    const hack = Math.max(...COUGH.at.map((at) => Math.sin(Math.max(0, Math.min(1, (p.cough - at) / COUGH.takes)) * Math.PI)));
    body!.rotation.x += (0.5 + 0.28 * hack) * k;
    head!.rotation.x += (0.12 + 0.3 * hack) * k;
    armL!.rotation.set(lerp(armL!.rotation.x, -1.75, k), 0, lerp(armL!.rotation.z, 0.7, k));
    armR!.rotation.set(lerp(armR!.rotation.x, -0.55, p.choking * k), 0, lerp(armR!.rotation.z, -0.3, p.choking * k));
    root!.position.y -= 0.07 * k;
  }
  if (p.dodge >= 0) {
    // A tucked roll. The middle of the ball is up and forward of the hips, so the hips have to swing around it, or the head would go
    // through the ground halfway.
    const turn = ease(p.dodge) * Math.PI * 2;
    const tuck = Math.min(1, Math.sin(p.dodge * Math.PI) * 1.8);
    const up = 0.28 * tuck;
    const front = 0.38 * tuck;
    const c = Math.cos(turn);
    const s1 = Math.sin(turn);
    root!.rotation.x = turn;
    // The ball is longer on the head's side, so it rides higher while the head is underneath.
    const wave = Math.sin(p.dodge * Math.PI * 2);
    root!.position.y = lerp(f.hipHeight, 0.6, tuck) + wave * (wave > 0 ? 0.33 : 0.2) - (up * c - front * s1);
    root!.position.z = front - (up * s1 + front * c);
    body!.rotation.set(1.05 * tuck, 0, 0);
    head!.rotation.set(0.9 * tuck, 0, 0);
    legL!.rotation.x = legR!.rotation.x = -1.55 * tuck;
    armL!.rotation.set(-1.1 * tuck, 0, 0.25 * tuck);
    armR!.rotation.set(-1.1 * tuck, 0, -0.25 * tuck);
  } else root!.position.z = 0;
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
    if (p.stirs) {
      // Tries to get up on one elbow and sinks back.
      const k = Math.max(0, Math.sin(p.time * 2.1)) * t;
      body!.rotation.x = 0.45 * k;
      head!.rotation.x = 0.35 * k;
      armR!.rotation.x = -1.5 * k;
      legR!.rotation.x = -0.25 * t - 0.5 * k;
    }
  }
}
