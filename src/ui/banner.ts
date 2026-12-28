import { PLACES } from '../data/places.ts';
import { REGIONS } from '../data/regions.ts';
import type { SimEvent } from '../sim/types.ts';
import { make } from './hud.ts';

/** Seconds that a name stays up, and those of them in which it comes and goes. */
const STAYS = 3;
const FADE = 0.35;

/** Says where one has come to: the name of a region on entering it, and of a landmark when it is found. */
export class Banner {
  readonly root = make('<div class="banner" role="status" hidden><span></span><b></b></div>');
  private next: { note: string; name: string }[] = [];
  private t = 0;
  private on = false;

  onEvents(events: readonly SimEvent[]): void {
    for (const e of events) {
      // The latest region is the only one that is still true.
      if (e.type === 'region') this.next = [...this.next.filter((n) => n.note), { note: '', name: REGIONS[e.region].name }];
      if (e.type === 'found') this.next.push({ note: 'Found', name: PLACES[e.place].name });
    }
  }

  update(dt: number): void {
    if (this.on) {
      this.t += dt;
      if (this.t >= STAYS) this.on = false;
    }
    if (!this.on && this.next.length) {
      const { note, name } = this.next.shift()!;
      this.root.children[0]!.textContent = note;
      this.root.children[1]!.textContent = name;
      this.t = 0;
      this.on = true;
    }
    this.root.hidden = !this.on;
    if (this.on) this.root.style.opacity = Math.min(1, (this.t + 0.05) / FADE, (STAYS - this.t) / FADE).toFixed(2);
  }

  clear(): void {
    this.next = [];
    this.on = false;
    this.root.hidden = true;
  }
}
