import { Group } from 'three';
import { SPOON, STATION } from '../data/puzzles.ts';
import type { Sim } from '../sim/sim.ts';
import { inSight } from '../sim/systems/light.ts';
import type { Kept, SimEvent } from '../sim/types.ts';
import { beatOf, rhythmOf, strokeAt } from '../sim/systems/supper.ts';
import { groundY } from './actors.ts';
import { Rings } from './decoys.ts';
import { flashes } from './flashes.ts';

/** A ring on the ground for each long and each short one: how far it goes, in metres, and for how many seconds. What tells them apart is how wide they are. */
const RING = { from: 0.3, long: 2.5, short: 1, takes: 0.62, bright: 0.85 };
/** Around the bell they stand farther out, past the table. */
const BELL = 1.25;

interface Going {
  x: number;
  y: number;
  to: number;
  /** Seconds since it began. Less than nothing for one that is still to come. */
  t: number;
}

/** What is to be seen of a spoon and a bell that are heard: each stroke at the moment in which it sounds. */
export class StrokesView {
  readonly group = new Group();
  private readonly rings = new Rings();
  private going: Going[] = [];

  constructor() {
    this.rings.start(1);
    this.rings.flush();
    this.group.add(this.rings.mesh);
  }

  onEvent(e: SimEvent): void {
    if (e.type === 'tap') this.going.push({ x: e.x, y: e.y, to: e.long ? RING.long : RING.short, t: 0 });
    if (e.type === 'bell') e.rhythm.forEach((long, i) => this.going.push({ x: e.x, y: e.y, to: (long ? RING.long : RING.short) * BELL, t: -i * SPOON.apart }));
  }

  update(sim: Sim, dt: number): void {
    for (const o of this.going) o.t += dt;
    this.going = this.going.filter((o) => o.t < RING.takes);
    this.rings.start(this.going.length);
    for (const { x, y, to, t } of this.going) {
      // Nothing shines through the rock or the dark. There a mark at the edge says it, if it is to be heard at all.
      if (t < 0 || !inSight(sim, x, y)) continue;
      const k = t / RING.takes;
      this.rings.add(x, groundY(sim.area, x, y) + 0.06, y, flashes.steady ? to * 0.9 : RING.from + (to - RING.from) * Math.sqrt(k), RING.bright * (flashes.steady ? 0.7 : 1 - k * k));
    }
    this.rings.flush();
  }

  /** How many there are to be seen or still to come. For tests. */
  get left(): number {
    return this.going.length;
  }

  reset(): void {
    this.going = [];
    this.rings.start(0);
    this.rings.flush();
  }
}

/** Seconds in which the arm comes down, and how long it rests there. */
const FALLS = 0.09;
const RESTS = 0.12;

/** What the arm with the spoon does at a moment: how far it is up, from 0 to 1, and how high it goes this time, which is the same. */
export function spoonAt(sim: Sim, k: Kept, ahead: number): { up: number; long: boolean } | null {
  const beat = beatOf(sim, k);
  if (beat === null) return null;
  const now = beat + ahead;
  const rhythm = rhythmOf(sim);
  for (let i = 0; i < rhythm.length; i++) {
    const long = rhythm[i]!;
    const at = strokeAt(i);
    const from = at - (long ? SPOON.swing.long : SPOON.swing.short);
    if (now < from || now > at + RESTS) continue;
    if (now >= at) return { up: 0, long };
    const rise = (now - from) / (at - FALLS - from);
    return { up: rise < 1 ? Math.sin((rise * Math.PI) / 2) : 1 - (now - (at - FALLS)) / FALLS, long };
  }
  return null;
}

/** How far through one turn of a crank or one stroke of a cloth somebody is who works at it, from 0 to 1. */
export const strokeOf = (t: number): number => (t % STATION.stroke) / STATION.stroke;
