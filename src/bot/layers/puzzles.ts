import { BOT } from '../../data/bot.ts';
import type { CaveId } from '../../data/places.ts';
import type { Act, Layer, Mind } from '../mind.ts';
import type { SeenStation, View } from '../view.ts';
import { goInto } from './quest.ts';
import { Rootcellar } from './rootcellar.ts';
import type { Fights, Go, Solver } from './solver.ts';
import { Sump } from './sump.ts';
import { Tidewell } from './tidewell.ts';

/** The puzzles of the caves. As a layer it is for what there is to do outside. Under the ground `Escape` has the thumbs, and asks `within`. */
export class Puzzles implements Layer {
  readonly name = 'puzzles';
  private solvers: readonly Solver[] = [new Tidewell(), new Rootcellar(), new Sump()];

  notice(v: View): void {
    for (const s of this.solvers) s.notice(v);
  }
  private of(cave: CaveId | null): Solver | undefined {
    return this.solvers.find((s) => s.cave === cave);
  }
  /** Whether it knows of something that it can only do outside before it gets on in a cave. */
  outside(m: Mind, cave: CaveId | null): boolean {
    return this.of(cave)?.outside(m) === true;
  }
  /** Whether it knows why it cannot have what is in a cave. */
  knows(m: Mind, cave: CaveId): boolean {
    return this.of(cave)?.knows(m) === true;
  }

  think(m: Mind): Act | null {
    const { view: { me, time }, memory } = m;
    if (memory.area.cave) return null;
    for (const s of this.solvers) {
      const mouth = memory.mouths.get(s.cave);
      const outside = s.outside(m);
      if (!mouth || !(outside || s.inside(m))) continue;
      // There is no sense in going in before what it waits for.
      if (outside && s.waits()) {
        memory.avoid(s.cave, BOT.avoid);
        return null;
      }
      const at = (outside && s.where()) || mouth;
      // Right before it nobody turns back because of a little rain.
      const near = Math.hypot(at.x - me.x, at.y - me.y) < BOT.atWork;
      const fit = me.hp >= BOT.fit && Math.min(me.needs.thirst, me.needs.hunger, me.needs.warmth) >= (near ? BOT.weary : BOT.fed) && time <= (near ? BOT.goesBack : BOT.setsOut);
      if (!fit) continue;
      const act = outside ? s.work(m) : memory.avoided(s.cave) ? null : goInto(m, s.cave);
      if (act) return act;
    }
    return null;
  }

  within(m: Mind, cave: CaveId, go: Go, fight: Fights): Act | null {
    return this.knows(m, cave) ? this.of(cave)!.within(m, go, fight) : null;
  }
}

/** The button on the wall of the cell, if it burns. */
export const buttonIn = ({ stations }: View): SeenStation | undefined => stations.find((s) => s.wants && s.id === 'cellButton');
