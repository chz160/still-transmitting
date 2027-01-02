import { BOT } from '../../data/bot.ts';
import type { StationId } from '../../data/puzzles.ts';
import type { Point } from '../../sim/path.ts';
import type { Act, Mind } from '../mind.ts';
import type { View } from '../view.ts';
import { Solver, type Fights, type Go } from './solver.ts';

const PANELS: readonly StationId[] = ['tidePanel1', 'tidePanel2', 'tidePanel3'];

/** The puzzle of the Tidewell. */
export class Tidewell extends Solver {
  /** It has laid a hand on the screen while that was dark. */
  private tried = false;
  /** The breaker has dropped back, and since then something has begun to hum. */
  private dropped = false;
  private hums = false;
  /** The farthest piece of the cable that it has seen outside. */
  private end: (Point & { far: number }) | null = null;
  /** The lamps that it has seen, and whether it has stood close enough to each since there is light. */
  private lamps = new Map<string, Point & { room: number; sure: boolean }>();

  constructor() {
    super('tidewell');
  }

  override notice(v: View): void {
    super.notice(v);
    const { locked, drops, lamps, hands, hum, cable } = v;
    if (locked) this.shut = true;
    else if (drops.some((d) => d.item === this.gear)) this.shut = false;
    if (hum || this.seen.get('tideBox')?.wants) this.hums = true;
    for (const l of lamps) {
      const key = `${l.x},${l.y}`;
      this.lamps.set(key, { ...l, sure: l.sure || this.lamps.get(key)?.sure === true });
    }
    for (const c of cable) if (c.puzzle === this.cave && c.far > (this.end?.far ?? -1)) this.end = c;
    if (hands.laid === 'tideScreen') this.tried = true;
    if (hands.lever === 'drops') this.dropped = true;
  }

  outside(m: Mind): boolean {
    return this.knows(m) && this.dropped && !this.hums && !this.lit;
  }
  inside(m: Mind): boolean {
    return this.knows(m) && (this.hums || this.lit);
  }
  private get lit(): boolean {
    return this.seen.get('tideScreen')?.wants === true || this.seen.get('tideBox')?.on === true;
  }
  private get left() {
    return PANELS.flatMap((id) => this.seen.get(id) ?? []).filter((s) => s.wants);
  }
  where(): Point | null {
    return this.left[0] ?? this.end;
  }

  /** Whether it has seen what the cable leads to. */
  private get found(): boolean {
    return this.seen.has(PANELS[0]!);
  }

  override waits(): boolean {
    return !this.left.length && this.found;
  }
  work(m: Mind): Act | null {
    for (const s of this.left) {
      const act = this.workOn(m, s, 'cleans what stands outside');
      if (act) return act;
    }
    return this.end && !this.found ? this.follow(m, this.end, 'follows the cable') : null;
  }

  within(m: Mind, go: Go, fight: Fights): Act | null {
    const { view: v } = m;
    if (!this.lit) {
      if (!this.tried) return this.use(m, go, fight, 'tideScreen', 'looks at what is beside the safe');
      if (!this.dropped || this.hums) return this.use(m, go, fight, 'tideBox', 'flips the breaker');
      return null;
    }
    // The journal has its picture as soon as somebody has read what is asked for.
    const noted = v.round();
    if (!noted) return this.use(m, go, fight, 'tideScreen', 'reads what the screen asks');
    if (noted.every((room) => room.every((burns) => burns !== null))) {
      // The page is open from the press to the answer.
      if (v.hands.laid === 'tideScreen') return { why: 'tells the screen', commands: [{ type: 'report', count: noted.map((room) => room.filter(Boolean).length) }] };
      return this.use(m, go, fight, 'tideScreen', 'goes to tell the screen');
    }
    const away = (l: Point) => Math.hypot(l.x - v.me.x, l.y - v.me.y);
    for (const [key, l] of [...this.lamps].sort(([, a], [, b]) => away(a) - away(b))) {
      if (l.sure || noted[l.room]?.every((burns) => burns !== null) !== false || m.memory.avoided(`lamp ${key}`)) continue;
      const act = go(`lamp ${key}`, l, 2, 'goes to look at a lamp');
      if (act) return act;
      m.memory.avoid(`lamp ${key}`, BOT.fumbles);
    }
    return null;
  }
}
