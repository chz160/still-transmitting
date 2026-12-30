import type { Stage } from '../data/attention.ts';
import { RADIO_SAID, type RadioWord } from '../data/music.ts';
import { keepTold, readTold } from '../platform/told.ts';
import type { Sim } from '../sim/sim.ts';
import { hushed } from '../sim/systems/attention.ts';

/** From the least interest to the most. */
const RISING = ['scout', 'probe', 'raid'] as const satisfies readonly Stage[];

/**
 * Decides when a few words go with the radio (`RADIO_SAID`). Without them a player takes it for a sound of the place where they stand. The words explain, and never say how things
 * stand: each comes once in a game, and after that the radio is on its own.
 */
export class RadioWords {
  private seed: number | null = null;
  private said: string[] = [];
  /** The stage at the last look above ground, or null after a load. */
  private was: Stage | null = null;

  /** Another game is open, or an older save of this one: what it was like in the last one is no news. */
  begin(): void {
    this.was = null;
  }

  /** With each figure. `stage` is the one that it belongs to. */
  heard(sim: Sim, stage: Stage): string | null {
    this.open(sim);
    if (!free(sim)) return null;
    const higher = RISING.slice(RISING.indexOf(stage as (typeof RISING)[number]));
    const next: (RadioWord | false)[] = [
      'what',
      !higher.some((s) => this.said.includes(s)) && higher[0]!,
      'noise',
      'quiet',
    ];
    return this.say(sim, next.find((w) => w && !this.said.includes(w)) || null);
  }

  /** With every picture in play. That there is nothing more to hear has no figure that could tell it. */
  look(sim: Sim): string | null {
    const { stage } = sim.state.attention;
    if (this.was === stage) return null;
    this.open(sim);
    // Whoever is under the ground, or has company, hears of it when that is over.
    if (!free(sim)) return null;
    const fell = this.was !== null && stage === 'watch' && RISING.some((s) => this.said.includes(s));
    this.was = stage;
    return fell && !this.said.includes('watch') ? this.say(sim, 'watch') : null;
  }

  /** Something else has said as much (`ui/cards.ts`). */
  knows(sim: Sim, words: readonly RadioWord[]): void {
    this.open(sim);
    this.said.push(...words.filter((w) => !this.said.includes(w)));
    keepTold(sim.state.seed, words);
  }

  has(sim: Sim, word: RadioWord): boolean {
    this.open(sim);
    return this.said.includes(word);
  }

  private say(sim: Sim, word: RadioWord | null): string | null {
    if (!word) return null;
    this.said.push(word);
    keepTold(sim.state.seed, this.said);
    return RADIO_SAID[word];
  }

  private open(sim: Sim): void {
    const { seed } = sim.state;
    if (seed === this.seed) return;
    Object.assign(this, { seed, said: readTold(seed) });
  }
}

/** Nobody reads while one of them is near, or while a raid is about. */
const free = (sim: Sim): boolean => !sim.area.cave && !sim.state.player.defeated && !hushed(sim);
