import { BOT } from '../../data/bot.ts';
import { GATES, STATION, type StationId } from '../../data/puzzles.ts';
import type { CaveId } from '../../data/places.ts';
import type { ItemId } from '../../data/items.ts';
import type { Point } from '../../sim/path.ts';
import { FIGHTS, isPeaceful } from '../../sim/systems/foes.ts';
import type { Act, Mind } from '../mind.ts';
import type { SeenStation, View } from '../view.ts';
import { workAt } from '../work.ts';
import { explore } from './explore.ts';

export type Go = (key: string, to: Point, near: number, why: string) => Act | null;
export type Fights = (m: Mind) => Act | null;

/**
 * Somebody who solves the puzzle of one cave by looking. It learns from what stands in sight, from what the button does and from the page of the journal, and keeps that in mind when somebody else
 * comes ashore, as whoever holds the phone does. It has no other way to know what is to be told at the end.
 */
export abstract class Solver {
  /** Where it has seen each station, and how it looked then. */
  protected seen = new Map<StationId, SeenStation>();
  /** It has seen that what it came for cannot be had as it is. Then there is no sense in looking for it in all rooms once more. */
  protected shut = false;
  protected readonly gear: ItemId;

  constructor(readonly cave: CaveId) {
    this.gear = GATES[cave]!.gear;
  }

  /** Takes in what is to be seen, in every tick. */
  notice(v: View): void {
    for (const s of v.stations) this.seen.set(s.id, s);
    if (v.hands.opened === this.cave) this.shut = false;
  }
  knows(m: Mind): boolean {
    return this.shut && !m.owns(this.gear);
  }
  /** Whether what is to be done next is outside. */
  abstract outside(m: Mind): boolean;
  /** Whether it has what it takes to go on inside, so that it goes straight back in. */
  abstract inside(m: Mind): boolean;
  /** Whether all that could be done outside is done, and now it has to wait for something. */
  waits(): boolean {
    return false;
  }
  /** What to do outside, or null if there is nothing that it can do now. */
  abstract work(m: Mind): Act | null;
  /** Where that is, for how far it has to go. */
  abstract where(): Point | null;
  /** What to do in the cave, or null if it has to look around first, or if what is left to do is outside. */
  abstract within(m: Mind, go: Go, fight: Fights): Act | null;

  /** On to the last that it has seen of something that leads somewhere. */
  protected follow(m: Mind, to: Point, why: string): Act | null {
    const move = m.legs.toward(`follow ${to.x},${to.y}`, to, 1);
    return move ? { why, move } : explore(m, 'looks for the way there', (x, y) => 2 * Math.hypot(x - to.x, y - to.y));
  }

  protected workOn(m: Mind, s: SeenStation, why: string): Act | null {
    // It knows where that is, and may not have been on all of the ground in between.
    if (!m.memory.route(m.view.me, s, 1)) return explore(m, 'looks for the way there', (x, y) => 2 * Math.hypot(x - s.x, y - s.y));
    return workAt(m, s.id, s, (t) => t.verb === 'station' && t.station === s.id, why);
  }

  protected use(m: Mind, go: Go, fight: Fights, id: StationId, why: string): Act | null {
    const t = m.view.target;
    if (t?.verb === 'station' && t.station === id) return m.press(t, why);
    const s = this.seen.get(id);
    if (!s || m.memory.avoided(id)) return null;
    const { kept, me } = m.view;
    if (Math.hypot(s.x - me.x, s.y - me.y) < STATION.reach) {
      // One that gropes about right there has the button before anything else has.
      if (t?.verb === 'attack' && !isPeaceful(t.foe)) return m.press(t, 'strikes what stands in its way');
      // Nothing is offered to somebody who is being followed. So that has to be settled first, or waited out.
      if (kept.some((k) => FIGHTS.has(k.doing) && k.d < STATION.foes)) {
        m.legs.rest();
        return fight(m) ?? { why: 'waits until nobody is after it' };
      }
    }
    const act = go(id, s, 1, why);
    if (!act) m.memory.avoid(id, BOT.fumbles);
    return act;
  }
}

