import { BOT } from '../data/bot.ts';
import { PLAYER, TICK_RATE } from '../data/tuning.ts';
import type { Point } from '../sim/path.ts';
import type { Mind } from './mind.ts';

/** Where somebody got nowhere, for the report. */
export interface Snag extends Point {
  seconds: number;
}

/** Walks to places: finds the way over known ground, cuts corners, and frees itself when it is caught on something. */
export class Legs {
  private key = '';
  private route: Point[] = [];
  private planned = 0;
  private running = false;
  /** Where it was when it last got on, and for how long it has not. */
  private mark: Point = { x: 0, y: 0 };
  private markAt = 0;
  private shaking = 0;
  private side = 1;
  private tries = 0;
  readonly snags: Snag[] = [];
  /** Seconds that it wanted to walk and got nowhere. */
  stuck = 0;

  constructor(private m: Mind) {}

  /**
   * The stick for the next step of the way, or null if there is no way. Call it in every tick for as long as the goal is the same. `near` is as in
   * a search for a way: 0 for the tile itself, 1 for one that touches it. Past the end of the way it goes on straight. Whoever keeps clear of boars
   * finds no way to a place beside one.
   */
  toward(key: string, to: Point, near: number, { hurry = false, quiet = false, shun = [] as readonly Point[] } = {}): Point | null {
    const { m } = this;
    const { me: p, tick } = m.view;
    const boars = m.style.shunsBoars ? m.memory.boars : [];
    if (boars.some((b) => Math.hypot(b.x - to.x, b.y - to.y) < BOT.berth)) return null;
    // Somebody who was busy with something else in between is not stuck.
    if (key !== this.key || tick - this.markAt > 2 * TICK_RATE * BOT.stuckAfter) {
      if (key !== this.key) this.tries = 0;
      this.key = key;
      this.planned = -Infinity;
      this.settle();
    }
    if (tick < this.shaking) return this.stick(Math.cos(this.side), Math.sin(this.side), 0.8);

    if (Math.hypot(p.x - this.mark.x, p.y - this.mark.y) > BOT.moves || p.act || p.dodge) this.settle();
    else if (tick - this.markAt >= BOT.stuckAfter * TICK_RATE) {
      this.note();
      if (++this.tries > BOT.tries) return null;
      // Whatever it is caught on, a step to the side and another look get it off.
      this.side = Math.atan2(to.y - p.y, to.x - p.x) + m.rng.sign() * m.rng.range(1.2, 2.6);
      this.shaking = tick + BOT.shake * TICK_RATE;
      this.planned = -Infinity;
      this.settle();
    }

    if (tick - this.planned > (shun.length || boars.length ? 0.7 : 4) * TICK_RATE) {
      const way = m.memory.route(p, to, near, shun, boars);
      if (!way) return null;
      this.route = way;
      this.planned = tick;
    }
    while (this.route.length && Math.hypot(this.route[0]!.x - p.x, this.route[0]!.y - p.y) < 0.3) this.route.shift();
    // Straight to the farthest point of the way that nothing stands before.
    if (this.tries === 0 && tick % 5 === 0) {
      for (let i = Math.min(this.route.length - 1, 9); i > 0; i--) {
        if (boars.some((b) => gap(b, p, this.route[i]!) < BOT.berth) || !m.straight(p, this.route[i]!)) continue;
        this.route.splice(0, i);
        break;
      }
    }
    const at = this.route[0] ?? to;
    const left = this.route.length;
    this.running = !quiet && (hurry || left > BOT.runFrom) && p.stamina > (this.running ? BOT.runWith[1] : BOT.runWith[0]);
    const d = Math.hypot(at.x - p.x, at.y - p.y);
    if (d < 0.05) return { x: 0, y: 0 };
    return this.stick(at.x - p.x, at.y - p.y, this.running ? 1 : quiet ? BOT.creep : BOT.walk);
  }

  private stick(x: number, y: number, tilt: number): Point {
    const d = Math.hypot(x, y) || 1;
    return { x: (x / d) * tilt, y: (y / d) * tilt };
  }

  /** It stands still because it wants to. */
  rest(): void {
    this.settle();
  }

  private settle(): void {
    const { me, tick } = this.m.view;
    this.mark = { x: me.x, y: me.y };
    this.markAt = tick;
  }

  private note(): void {
    const { me: p } = this.m.view;
    this.stuck += BOT.stuckAfter;
    const same = this.snags.find((s) => Math.hypot(s.x - p.x, s.y - p.y) < 1.5);
    if (same) same.seconds += BOT.stuckAfter;
    else this.snags.push({ x: p.x, y: p.y, seconds: BOT.stuckAfter });
    this.m.say(`stuck at ${p.x.toFixed(1)}, ${p.y.toFixed(1)} on the way to ${this.key}`);
  }
}

/** How near a line between two places comes to a point. */
function gap(at: Point, from: Point, to: Point): number {
  const [dx, dy] = [to.x - from.x, to.y - from.y];
  const t = Math.max(0, Math.min(1, ((at.x - from.x) * dx + (at.y - from.y) * dy) / (dx * dx + dy * dy || 1)));
  return Math.hypot(from.x + dx * t - at.x, from.y + dy * t - at.y);
}

/** Whether one can walk straight from one place to another, with room for both shoulders. */
export function straight(m: Mind, from: Point, to: Point): boolean {
  const d = Math.hypot(to.x - from.x, to.y - from.y);
  if (d < 0.1) return true;
  const [sx, sy] = [(-(to.y - from.y) / d) * PLAYER.radius, ((to.x - from.x) / d) * PLAYER.radius];
  for (let i = 0; i <= d; i += 0.5) if (!m.memory.isKnown(from.x + ((to.x - from.x) * i) / d, from.y + ((to.y - from.y) * i) / d)) return false;
  return [-1, 0, 1].every((s) => m.lineClear({ x: from.x + sx * s, y: from.y + sy * s }, { x: to.x + sx * s, y: to.y + sy * s }));
}
