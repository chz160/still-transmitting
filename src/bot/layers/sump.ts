import { BOT } from '../../data/bot.ts';
import { SHIFT, SUMP, type LeverId } from '../../data/puzzles.ts';
import { TICK_RATE } from '../../data/tuning.ts';
import type { Point } from '../../sim/path.ts';
import type { Act, Mind } from '../mind.ts';
import type { View } from '../view.ts';
import { explore } from './explore.ts';
import { Solver, type Fights, type Go } from './solver.ts';

const PUMPS: readonly LeverId[] = ['pumpA', 'pumpB'];

/** The puzzle of the Sump. */
export class Sump extends Solver {
  /** It has the page of the board open. */
  private reads = false;
  /** Until when it takes the pumps to run. It has seen how long the lever of the mast stays down. */
  private runs = -Infinity;
  /** It has had the wheel, and the sluice is shut. Whoever comes after it finds both as they were left. */
  private had = false;
  private closed = false;
  /** The last of the water is gone. */
  private dry = false;

  constructor() {
    super('sump');
  }

  override notice(v: View): void {
    super.notice(v);
    const { hands, levers, basin, ring, tick } = v;
    if (this.seen.get('sumpBoard')?.wants && hands.opened === null) this.shut = true;
    if (!levers) this.reads = false;
    else if (hands.laid === 'sumpBoard') this.reads = true;
    if (v.springs) this.runs = -Infinity;
    if (levers && PUMPS.some((id) => !levers.up.includes(id))) this.runs = Math.min(this.runs, tick);
    if (ring.wheel) this.had = true;
    if (this.seen.get('sumpSluice')?.wants === false) this.closed = true;
    if (basin === 'dry' || levers?.keeps) this.dry = true;
  }

  outside(m: Mind): boolean {
    return this.knows(m) && this.had && !this.closed;
  }
  inside(m: Mind): boolean {
    return this.knows(m) && this.closed;
  }
  where(): Point | null {
    return this.seen.get('sumpSluice') ?? null;
  }

  work(m: Mind): Act | null {
    const sluice = this.seen.get('sumpSluice');
    if (sluice) return this.workOn(m, sluice, m.view.ring.wheel === 'fitted' ? 'turns the wheel' : 'fits the wheel');
    // The desk of the pumps has a picture of it: a pipe, and at its end a hut on stilts. A pipe is not laid farther than it has to be.
    const mouth = m.memory.mouths.get(this.cave);
    return mouth ? explore(m, 'looks for what was in the drawing', (x, y) => 2 * Math.hypot(x - mouth.x, y - mouth.y)) : null;
  }

  within(m: Mind, go: Go, fight: Fights): Act | null {
    const { view: v } = m;
    const use = (...[id, why]: [Parameters<Solver['use']>[3], string]) => this.use(m, go, fight, id, why);
    if (this.dry) {
      // Two pages on that screen tell who it is, and it is open from the press to the answer.
      if (v.hands.laid === 'sumpScreen') return { why: 'tells the screen who is on shift', commands: [{ type: 'relieve', who: SHIFT.on }] };
      const act = use('sumpScreen', 'goes to the screen in the pit');
      // From the bank one does not see down there. The wheel lay on the first of the steps.
      const steps = this.seen.get('sumpWheel');
      return act ?? (steps && !this.seen.has('sumpScreen') ? go('the steps', steps, 0, 'goes down the steps') : null);
    }
    // The rest of it is outside now.
    if (this.outside(m)) return null;
    if (!this.closed && v.basin === 'bed') return use('sumpWheel', 'takes the wheel') ?? this.look(v, go);
    if (v.tick < this.runs) return this.look(v, go);
    const act = this.pulls(v);
    return act ?? use('sumpBoard', 'goes to the board');
  }

  /** Waits at the planks until the water is where it wants it. */
  private look(v: View, go: Go): Act | null {
    const at = this.seen.get('sumpGlow');
    if (!at) return null;
    return Math.hypot(at.x - v.me.x, at.y - v.me.y) < BOT.watches / 2 ? { why: 'watches the water', rest: true } : go('the planks', at, 1, 'goes to look at the water');
  }

  /** One lever after another, until both pumps run. */
  private pulls({ levers, tick }: View): Act | null {
    if (!levers || !this.reads) return null;
    const pull = (lever: LeverId | 'wire', why: string): Act => ({ why, commands: [{ type: 'pull', lever }] });
    if (levers.wire) return pull('wire', 'unwinds the wire');
    if (levers.up.includes('mast')) return pull('mast', 'pulls the lever for the mast down');
    const next = PUMPS.find((id) => !levers.up.includes(id));
    if (next) return pull(next, 'switches a pump on');
    this.runs = tick + (this.closed ? BOT.sinks : SUMP.back) * TICK_RATE;
    return { why: 'has both pumps running' };
  }
}
