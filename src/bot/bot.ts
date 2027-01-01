import type { Sim } from '../sim/sim.ts';
import type { Input } from '../sim/types.ts';
import { loot, tidy } from './layers/bag.ts';
import { Escape } from './layers/escape.ts';
import { exploring } from './layers/explore.ts';
import { Fight } from './layers/fight.ts';
import { goals } from './layers/goals.ts';
import { Hunt } from './layers/hunt.ts';
import { Puzzles } from './layers/puzzles.ts';
import { needs } from './layers/needs.ts';
import { sleeping } from './layers/sleep.ts';
import { Ending } from './layers/ending.ts';
import { Mind, type BotOptions, type Layer } from './mind.ts';

/**
 * The automated player. `think` is asked once for every tick and gives back an `Input`, which is all that it can do. It knows what the picture, the
 * sounds and the pages of the bag would tell a person, and what it remembers of that (`view.ts`, `memory.ts`).
 *
 * The layers are asked in this order, and the first that has something to do gets the thumbs.
 */
export class Bot {
  readonly mind: Mind;
  private fight = new Fight();
  private puzzles = new Puzzles();
  readonly layers: readonly Layer[] = [new Ending(), new Escape(this.fight, this.puzzles), this.fight, needs, tidy, sleeping, loot, this.puzzles, new Hunt(), goals, exploring];
  private nth = 1;
  /** The one whom it plays is dead. */
  private over = false;
  /** The layer that had the thumbs in the last tick, and what for. */
  doing = { layer: '', why: '', rest: false };

  constructor(options: BotOptions) {
    this.mind = new Mind(options);
  }

  think(sim: Sim): Input {
    const m = this.mind;
    m.perceive(sim);
    this.puzzles.notice(m.view);
    if (m.view.me.nth !== this.nth) {
      this.nth = m.view.me.nth;
      m.forget();
    }
    const { defeated, captured } = m.view.me;
    // The page that tells of the end of this one has a single way on.
    if (defeated && captured && !this.over) m.mourn();
    this.over = defeated && captured;
    if (defeated && captured) return { ...m.toInput(null), commands: [{ type: 'next' }] };
    if (defeated) return m.toInput(null);
    for (const layer of this.layers) {
      const act = layer.think(m);
      if (!act) continue;
      this.doing = { layer: layer.name, why: act.why, rest: act.rest ?? false };
      m.say(`${layer.name}: ${act.why}`);
      return m.toInput(act);
    }
    return m.toInput(null);
  }
}
