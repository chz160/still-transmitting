import { PLACES } from '../data/places.ts';
import { REGIONS } from '../data/regions.ts';
import type { Sim } from '../sim/sim.ts';
import { toPlace } from '../sim/world/island.ts';
import type { Player, SimEvent } from '../sim/types.ts';
import { make } from './hud.ts';

/** Seconds that a name stays up, and those of them in which it comes and goes. */
const STAYS = 3;
const FADE = 0.35;
/** A landmark farther away than this is out of the picture, in metres. */
const HERE = 12;

/** Says where one has come to: the name of a region on entering it, and of a landmark when it is found. */
export class Banner {
  readonly root = make('<div class="banner" role="status" hidden><span></span><b></b></div>');
  /** `here` tells whether the player is still there when its turn comes. Without a name it is that of wherever they are then. */
  private next: { note: string; name: string; here: (sim: Sim) => boolean }[] = [];
  private t = 0;
  private on = false;
  /** Where the name stands, or would if it did not have to wait. Null while there is none. */
  box: DOMRect | null = null;
  /** Something the player needs right now is in its place, so it waits and its time does not run. */
  waits = false;

  onEvents(events: readonly SimEvent[]): void {
    for (const e of events) {
      // The latest region is the only one that is still true.
      if (e.type === 'region') this.next = [...this.next.filter((n) => n.note), { note: '', name: REGIONS[e.region].name, here: (sim) => sim.state.known.region === e.region }];
      if (e.type === 'captured' || e.type === 'entered') {
        // Also the name that is up: it is of a place that the player is no longer in.
        this.clear();
        // On the way out, the region is the one that was left, so nothing else would say its name.
        this.next = [{ note: '', name: '', here: () => true }];
      }
      if (e.type === 'found') {
        const here = ({ area, state: { player: p } }: Sim) => area.places.some((o) => o.id === e.place && toPlace(o, p.x, p.y) < HERE);
        this.next.push({ note: 'Found', name: PLACES[e.place].name, here });
      }
    }
  }

  /** Who the player is, before the name of the place that they have come to. The first of a game has read on the title page why they are here. */
  introduce({ name, nth }: Player): void {
    this.clear();
    this.next = [{ note: nth > 1 ? 'Her beacon called' : 'You are', name, here: () => true }];
  }

  /**
   * Returns whether a name has just come up, which marks have to make room for. While a piece is being placed the names wait: on a low phone the words about the piece
   * and its buttons need the room, and whoever builds knows where they are.
   */
  update(sim: Sim, dt: number, placing = false): boolean {
    if (placing || (this.on && this.waits)) {
      this.root.hidden = true;
      return false;
    }
    let up = this.on && this.root.hasAttribute('hidden');
    if (this.on) {
      this.t += dt;
      if (this.t >= STAYS) this.on = false;
    }
    // Somebody who has run on by now would look for it in the wrong place. It is on the map all the same.
    while (!this.on && this.next.length && !this.next[0]!.here(sim)) this.next.shift();
    if (!this.on && this.next.length) {
      const { note, name } = this.next.shift()!;
      const { cave } = sim.area;
      this.root.children[0]!.textContent = note;
      this.root.children[1]!.textContent = name || (cave ? PLACES[cave.id].name : REGIONS[sim.state.known.region ?? 'coast'].name);
      this.t = 0;
      this.on = up = true;
    }
    this.root.hidden = !this.on;
    this.box = this.on ? this.root.getBoundingClientRect() : null;
    if (this.on) this.root.style.opacity = Math.min(1, (this.t + 0.05) / FADE, (STAYS - this.t) / FADE).toFixed(2);
    return up;
  }

  clear(): void {
    this.next = [];
    this.on = false;
    this.box = null;
    this.root.hidden = true;
  }
}
