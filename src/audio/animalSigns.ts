import { OMENS } from '../data/attention.ts';
import { ANIMAL_SIGNS, ANIMALS_APART, type SoundName } from '../data/cues.ts';
import { DT } from '../data/tuning.ts';
import type { Sim } from '../sim/sim.ts';
import { hushed } from '../sim/systems/attention.ts';
import type { Animal } from '../sim/types.ts';

/** The small sounds of animals that are at peace. They fall silent with the birds when one of the Kept is about, and on the night of a raid. Like the signs of the Kept, this is only sound and picture, and never saved. */
export class AnimalSigns {
  /** Seconds until each is heard again. */
  private next = new WeakMap<Animal, number>();
  private quiet = 0;

  /** Call once after each tick. At most one sound comes back. */
  step(sim: Sim): { sound: SoundName; x: number; y: number; rate: number } | null {
    const p = sim.state.player;
    this.quiet -= DT;
    if (hushed(sim)) {
      this.quiet = Math.max(this.quiet, OMENS.calm);
      return null;
    }
    let first: { an: Animal; left: number } | null = null;
    for (const an of sim.state.animals) {
      const { within, every } = ANIMAL_SIGNS[an.kind];
      if (an.mode !== 'feed' || an.area !== p.area || Math.hypot(an.x - p.x, an.y - p.y) > within) continue;
      // Not all at the same beat, and the first one soon after coming near.
      const left = (this.next.get(an) ?? every * (0.15 + ((an.id * 7) % 10) / 20)) - DT;
      this.next.set(an, left);
      if (left <= 0 && this.quiet <= 0 && (!first || left < first.left)) first = { an, left };
    }
    if (!first) return null;
    const { an } = first;
    const { sound, every, rate } = ANIMAL_SIGNS[an.kind];
    this.next.set(an, every * (0.8 + ((an.id * 3) % 10) / 25));
    this.quiet = ANIMALS_APART;
    return { sound, x: an.x, y: an.y, rate };
  }
}
