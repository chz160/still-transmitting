import type { Material } from 'three';
import { ANIMALS, type AnimalKind } from '../data/animals.ts';
import { SIGHT } from '../data/cues.ts';
import { tells } from '../data/difficulty.ts';
import type { Sim } from '../sim/sim.ts';
import { inSight, sees } from '../sim/systems/light.ts';
import type { Animal, AnimalMode } from '../sim/types.ts';
import type { Area } from '../sim/world/area.ts';
import { ActorView, flinch } from './actors.ts';
import type { Cut } from './lighting.ts';
import { AnimalFigure, JOINTS } from './models/animals.ts';

/** What an animal is doing, as far as it can be seen. All but `mode` go from 0 to 1. */
export interface AnimalPose {
  kind: AnimalKind;
  mode: AnimalMode;
  speed: number;
  /** Phase of its steps in radians. */
  stride: number;
  time: number;
  /** Seconds in this mode. */
  t: number;
  /** Head on the ground, eating. */
  graze: number;
  /** Bolt upright and staring. */
  alert: number;
  /** Head down between the shoulders, before and during a charge. */
  lower: number;
  /** Out of breath. */
  pant: number;
  down: number;
  hurt: number;
}

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const TREMBLE = 55;

/** Sets every bone from scratch, so poses never drift. Limbs and heads turn around x: positive is down for a head and back for a leg. */
export function poseAnimal(f: AnimalFigure, p: AnimalPose): void {
  const [root, body, head, foreL, foreR, hindL, hindR, extra] = f.bones as AnimalFigure['bones'] & { length: 8 };
  const { kind, time } = p;
  const go = Math.min(1, p.speed / 0.6);
  const run = Math.max(0, Math.min(1, (p.speed - 2.2) / 2));
  const s = Math.sin(p.stride);
  const c = Math.cos(p.stride);
  root!.position.set(0, f.hipHeight, 0);
  root!.rotation.set(0, 0, 0);
  root!.scale.set(1, 1, 1);
  body!.rotation.set(0, 0, 0);
  body!.scale.set(1, 1, 1);
  extra!.rotation.set(0, 0, 0);
  head!.rotation.set(0, 0, 0);

  if (kind === 'crab') {
    // Sideways, on tiptoe, claws first.
    const step = s * 0.55 * go;
    const other = -s * 0.55 * go;
    foreL!.rotation.set(0, step * 0.6, step * 0.5);
    foreR!.rotation.set(0, other * 0.6, other * 0.5);
    hindL!.rotation.set(0, other * 0.6, other * 0.5);
    hindR!.rotation.set(0, step * 0.6, step * 0.5);
    root!.position.y += Math.abs(c) * 0.03 * go;
    // Picks at the sand. When it has seen somebody it holds the claws up at them.
    extra!.rotation.x = lerp(Math.sin(time * 3.1) * 0.16 * p.graze + 0.15, -0.95, Math.max(p.alert, run));
    extra!.rotation.y = Math.sin(time * 1.3) * 0.12 * p.graze;
  } else {
    // Walking: opposite legs together. Running: both front legs, then both hind legs, with the whole body rocking.
    const walk = 0.5 * go * (1 - run);
    const leap = (kind === 'boar' ? 0.75 : 1.05) * run;
    foreL!.rotation.set(s * walk - s * leap, 0, 0);
    foreR!.rotation.set(-s * walk - Math.sin(p.stride - 0.4) * leap, 0, 0);
    hindL!.rotation.set(-s * walk + s * leap, 0, 0);
    hindR!.rotation.set(s * walk + Math.sin(p.stride - 0.4) * leap, 0, 0);
    const high = kind === 'boar' ? 0.1 : kind === 'hare' ? 0.34 : 0.26;
    root!.position.y += Math.abs(c) * 0.03 * go * (1 - run) + Math.max(0, c) * high * run;
    root!.rotation.x = s * (kind === 'boar' ? 0.1 : 0.17) * run;
    if (kind === 'hare') {
      // It hops even when it is in no hurry.
      root!.position.y += Math.max(0, c) * 0.13 * go * (1 - run);
      extra!.rotation.x = lerp(lerp(-0.55, 0.8, p.alert), -1.25, run);
      head!.rotation.x = 0.55 * p.graze + Math.sin(time * 14) * 0.05 * p.graze - 0.25 * p.alert;
      body!.rotation.x = -0.42 * p.alert;
      foreL!.rotation.x += -0.2 * p.alert;
    }
    if (kind === 'deer') {
      const chew = Math.sin(time * 5) * 0.05 * p.graze;
      head!.rotation.x = 2.05 * p.graze + chew - 0.16 * p.alert + 0.3 * run;
      // Down in peace, half up at the first doubt, all the way up when it runs: a white flag through the trees.
      extra!.rotation.x = lerp(0.06, 1.25, p.alert * 0.45) + 1.9 * run;
      extra!.rotation.z = Math.sin(time * 9) * 0.35 * p.graze * Number(Math.sin(time * 0.9) > 0.7);
      extra!.rotation.x = Math.min(2.3, extra!.rotation.x);
      foreL!.rotation.x -= 0.24 * p.graze;
      foreR!.rotation.x += 0.12 * p.graze;
    }
    if (kind === 'boar') {
      head!.rotation.x = 0.62 * p.graze + Math.sin(time * 6) * 0.08 * p.graze - 0.22 * p.alert + 0.45 * p.lower;
      extra!.rotation.x = 0.1 + 1.4 * Math.max(run, p.lower);
      extra!.rotation.z = Math.sin(time * 4) * 0.3 * (1 - run);
      if (p.mode === 'strike') {
        // Leans back and scrapes with one foot, three times, so that it reads as "here it comes" from the first moment.
        const scrape = Math.sin(p.t * 23);
        root!.position.z = -0.16 * p.lower;
        root!.rotation.x = 0.16 * p.lower;
        root!.rotation.z = Math.sin(time * TREMBLE) * 0.02;
        foreR!.rotation.x = (-0.35 + scrape * 0.75) * p.lower;
        hindL!.rotation.x = 0.35 * p.lower;
        hindR!.rotation.x = 0.35 * p.lower;
        root!.position.y -= 0.05 * p.lower;
      }
      if (p.pant > 0) {
        // Stands with its legs apart, and its flanks go in and out.
        const breath = Math.sin(time * 13);
        body!.scale.set(1 + breath * 0.07 * p.pant, 1 + breath * 0.05 * p.pant, 1);
        head!.rotation.x = (0.62 + breath * 0.1) * p.pant;
        root!.position.y -= 0.07 * p.pant;
        for (const [leg, out] of [[foreL, -1], [foreR, 1], [hindL, -1], [hindR, 1]] as const) leg!.rotation.z = out * 0.28 * p.pant;
      }
    }
  }

  body!.rotation.z += flinch(p.hurt) * 0.25;
  if (p.down > 0) {
    // Over onto its side, legs out stiff. A crab goes onto its back.
    const d = p.down * p.down * (3 - 2 * p.down);
    const back = kind === 'crab';
    const { hip, scale } = JOINTS[kind];
    root!.rotation.set(0, 0, d * (back ? Math.PI : Math.PI / 2));
    // What was half its width is now its height above the ground.
    const lies = { crab: 1.6, hare: 1.8, deer: 2.8, boar: 3.8 }[kind] / 12;
    // A crab is thrown into the air a little, or its claws would go through the ground.
    root!.position.y = lerp((hip / 12) * scale, lies, d) + (back ? Math.sin(d * Math.PI) * 0.15 : 0);
    head!.rotation.x = 0.3 * d;
    for (const [leg, by] of [[foreL, -0.5], [foreR, -0.15], [hindL, 0.5], [hindR, 0.2]] as const) leg!.rotation.set(by * d, 0, 0);
    extra!.rotation.x = 0.2;
  }
}

/** How much of its fall a figure covers in a second. */
const FALL = 3;
/** How quickly it goes from one posture to another. A head comes up at once: that is the warning. */
const UP = 14;
const DOWN = 4;

export class AnimalView extends ActorView {
  protected override readonly cut: Cut = 'figure';
  /** As for the Kept: how far the view is opened onto this one. Only a boar ever has the trees open before it was hit. */
  open = 0;
  private readonly own: AnimalPose;

  constructor(readonly kind: AnimalKind, material: Material, id = 0) {
    const figure = new AnimalFigure(kind, material, id);
    super(figure, material);
    this.own = { kind, mode: 'feed', speed: 0, stride: id, time: id * 1.7, t: 0, graze: 1, alert: 0, lower: 0, pant: 0, down: 0, hurt: 9 };
    // A shadow is a second draw call. The small ones stand so low that it hardly shows, and there can be many of them.
    this.shadow = kind === 'deer' || kind === 'boar';
    this.beast = figure;
  }
  private readonly beast: AnimalFigure;

  sync(an: Animal, sim: Sim, a: Area, alpha: number, dt: number): void {
    this.show(sees(sim, an), dt, inSight(sim, an.x, an.y) ? SIGHT.linger : 0);
    this.place(a, an, alpha, dt);
    const o = this.own;
    const { fights } = ANIMALS[an.kind];
    const raised = an.mode === 'strike' || (an.mode === 'charge' && !an.struck);
    const wide = an.mode === 'down' ? 0 : raised ? 0.8 : this.pose.hurt < SIGHT.struck ? 0.7 : 0;
    this.open = this.open < wide ? Math.min(wide, this.open + dt * 10) : Math.max(wide, this.open - dt * 2.5);
    o.mode = an.mode;
    o.t = an.t;
    o.speed = this.pose.speed;
    // The smaller the legs, the more steps to the metre.
    o.stride = this.pose.stride * STEPS[an.kind];
    o.time += dt;
    o.hurt = this.pose.hurt;
    const to = (from: number, goal: boolean, up = UP, down = DOWN) => (goal ? Math.min(1, from + dt * up) : Math.max(0, from - dt * down));
    const still = an.mode === 'feed' && an.way === null;
    // It has its head up again before it takes the first step.
    o.graze = to(o.graze, still, 2.5, UP);
    o.alert = to(o.alert, an.mode === 'alert' || an.mode === 'stagger');
    o.lower = to(o.lower, an.mode === 'strike' || an.mode === 'charge', 6);
    o.pant = to(o.pant, an.mode === 'recover', 6, 6);
    o.down = an.mode === 'down' ? Math.min(1, Math.max(o.down + dt * FALL, an.t * FALL)) : 0;
    poseAnimal(this.beast, o);
    this.light(0xd9b9a0, !tells(sim.state.difficulty, 'glow') ? -1 : an.mode === 'strike' ? an.t / fights!.windup : an.mode === 'charge' ? 0.4 : -1);
  }
}
const STEPS: Record<AnimalKind, number> = { crab: 5, hare: 1.3, deer: 0.95, boar: 1.35 };

/** How high above the ground the health bar of each hangs, in metres. */
export const HEAD_ROOM: Record<AnimalKind, number> = { crab: 0.8, hare: 1.1, deer: 2.2, boar: 1.6 };
