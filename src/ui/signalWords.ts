import { SIGNAL, SIGNAL_TOLD as TOLD } from '../data/signal.ts';
import { TICK_RATE } from '../data/tuning.ts';
import { keepTold, readTold } from '../platform/told.ts';
import type { Sim } from '../sim/sim.ts';
import type { SimEvent } from '../sim/types.ts';

const FOLLOWED = 'signal followed';
const kept = (nth: number, time: number) => `signal ${nth} ${time}`;

/** A signal that was heard: by whom, where it leads, and until when getting there counts as following it. */
interface Heard { nth: number; x: number; y: number; until: number }

/**
 * Decides which signals come with the words that explain them (`SIGNAL_WORDS`): the first of every survivor, and a few more as long as nobody in this game has gone after one. It only looks at the game.
 * What it has said is kept by the phone and not in the save, like all else that is explained (`platform/told.ts`).
 */
export class SignalWords {
  /** Tips are turned off in the settings. Then every survivor is told once. */
  off = false;
  private seed: number | null = null;
  private told = new Set<string>();
  private last: Heard | null = null;

  /** Another game is open, or an older save of this one: nobody goes after the last signal of the one before. */
  begin(): void {
    this.last = null;
  }

  /** After each tick. `first` of a signal then says whether the words go with it. `free` says whether there is room for them, where `again` is for those that can wait for a better moment. */
  tell(sim: Sim, events: readonly SimEvent[], free: (again: boolean) => boolean): readonly SimEvent[] {
    this.open(sim);
    this.watch(sim);
    if (!events.some((e) => e.type === 'signal')) return events;
    return events.map((e) => {
      if (e.type !== 'signal') return e;
      const { state: { player: p, tick }, area } = sim;
      // Under the ground the way winds, so nobody can walk after it.
      if (area.cave) return { ...e, first: false };
      this.last = Math.hypot(e.x - p.x, e.y - p.y) < TOLD.from ? null : { nth: p.nth, x: e.x, y: e.y, until: tick + TOLD.within * TICK_RATE };
      const times = this.times(p.nth);
      const first = times < (this.off || this.told.has(FOLLOWED) ? 1 : TOLD.times) && free(times > 0);
      if (first) this.keep(sim, kept(p.nth, times + 1));
      return { ...e, first };
    });
  }

  /** Whether they get to where the last one led. */
  private watch(sim: Sim): void {
    const { last } = this;
    if (!last) return;
    const { player: p, tick } = sim.state;
    if (tick > last.until || p.nth !== last.nth || sim.area.cave) return this.begin();
    if (Math.hypot(last.x - p.x, last.y - p.y) >= SIGNAL.near.land) return;
    this.keep(sim, FOLLOWED);
    this.begin();
  }

  /** How often this survivor has been told. */
  private times(nth: number): number {
    let n = 0;
    while (this.told.has(kept(nth, n + 1))) n++;
    return n;
  }

  private keep(sim: Sim, word: string): void {
    if (this.told.has(word)) return;
    this.told.add(word);
    keepTold(sim.state.seed, [word]);
  }

  private open(sim: Sim): void {
    const { seed } = sim.state;
    if (seed === this.seed) return;
    Object.assign(this, { seed, told: new Set(readTold(seed)), last: null });
  }
}
