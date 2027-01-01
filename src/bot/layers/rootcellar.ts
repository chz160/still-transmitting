import { BOT } from '../../data/bot.ts';
import type { Point } from '../../sim/path.ts';
import type { Act, Mind } from '../mind.ts';
import type { View } from '../view.ts';
import { explore } from './explore.ts';
import { Solver, type Fights, type Go } from './solver.ts';

/** The puzzle of the Rootcellar. */
export class Rootcellar extends Solver {
  /** Where somebody stands who lets nobody through. */
  private man: Point | null = null;
  /** What was in the box has burnt, and it has looked at the lid. */
  private burnt = false;
  private lid = false;

  constructor() {
    super('rootcellar');
  }

  override notice(v: View): void {
    super.notice(v);
    const { hands, kept } = v;
    const man = kept.find((k) => k.doing === 'bars');
    if (man && hands.opened === null) [this.shut, this.man] = [true, { x: man.x, y: man.y }];
    if (kept.some((k) => k.type === 'steward' && k.doing !== 'bars')) this.shut = false;
    if (hands.lever === 'burns' || this.seen.get('rootBox')?.burnt) this.burnt = true;
    if (hands.laid === 'rootBox' && hands.label === 'Look') this.lid = true;
  }

  private get lit(): boolean {
    return this.seen.get('rootBox')?.on === true;
  }
  /** What it has for the winch is with it, and what hangs there is not. */
  outside(m: Mind): boolean {
    const { ring } = m.view;
    return this.knows(m) && this.burnt && this.lid && ring.handle !== undefined && ring.breaker === undefined;
  }
  inside(m: Mind): boolean {
    return this.knows(m) && m.view.ring.breaker === 'held';
  }
  where(): Point | null {
    return this.seen.get('towerWinch') ?? null;
  }

  work(m: Mind): Act | null {
    const winch = this.seen.get('towerWinch');
    if (winch) return this.workOn(m, winch, 'winds down what hangs there');
    // There is one thing on the island that looks like the drawing, and it can be seen from far off. Nobody hangs a cable far from where it is needed.
    const mouth = m.memory.mouths.get(this.cave);
    return mouth ? explore(m, 'looks for what was in the drawing', (x, y) => 2 * Math.hypot(x - mouth.x, y - mouth.y)) : null;
  }

  within(m: Mind, go: Go, fight: Fights): Act | null {
    const { view: v } = m;
    const use = (...[id, why]: [Parameters<Solver['use']>[3], string]) => this.use(m, go, fight, id, why);
    if (!this.lit) {
      if (v.ring.breaker) return use('rootBox', v.ring.breaker === 'held' ? 'fits the new one' : 'flips the breaker');
      if (!this.burnt) return use('rootBox', 'flips the breaker');
      if (!this.lid) return use('rootBox', 'looks at the lid');
      // What has a hook of its own is seen from a few steps away. If it has not been seen yet, it looks around.
      return v.ring.handle ? null : use('rootHook', 'takes what hangs there');
    }
    // The journal has the picture of it.
    const strokes = v.strokes();
    if (strokes.every((long) => long !== null)) {
      // The page is open from the press to the answer.
      if (v.hands.laid === 'rootTable') return { why: 'rings the bell', commands: [{ type: 'ring', rhythm: strokes.map((long) => long === true) }] };
      return use('rootTable', 'goes to ring the bell');
    }
    if (!this.man) return null;
    const near = this.man;
    if (Math.hypot(near.x - v.me.x, near.y - v.me.y) < BOT.watches && v.kept.some((k) => k.doing === 'bars')) {
      m.legs.rest();
      return { why: 'watches what he does', rest: true };
    }
    return go('the man', near, 2, 'goes to see what he does');
  }
}
