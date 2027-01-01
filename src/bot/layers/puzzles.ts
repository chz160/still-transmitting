import { BOT } from '../../data/bot.ts';
import { GATES, STATION, STATIONS, type StationId } from '../../data/puzzles.ts';
import type { Point } from '../../sim/path.ts';
import { FIGHTS } from '../../sim/systems/foes.ts';
import type { Act, Layer, Mind } from '../mind.ts';
import type { SeenStation, View } from '../view.ts';
import { workAt } from '../work.ts';
import { goInto } from './quest.ts';

export type Go = (key: string, to: Point, near: number, why: string) => Act | null;

const PANELS: readonly StationId[] = ['tidePanel1', 'tidePanel2', 'tidePanel3'];
const GUARDED = GATES.tidewell!.gear;

/**
 * The puzzle of the Tidewell, solved by looking. It learns from what stands in sight, from what the button does and from the page of the journal, and keeps that in mind when somebody else comes
 * ashore, as whoever holds the phone does. It has no other way to know what is to be told at the end.
 *
 * As a layer it is for what there is to do outside. Under the ground `Escape` has the thumbs, and asks `inside`.
 */
export class Puzzles implements Layer {
  readonly name = 'puzzles';
  /** Where it has seen each station, and how it looked then. */
  private seen = new Map<StationId, SeenStation>();
  /** What it wants is behind wire, as far as it has seen. */
  private caged = false;
  /** It has read what the screen has to say while that was dark, and then what it asks. */
  private tried = false;
  private asked = false;
  /** The lever has dropped back, and since then something has begun to hum. */
  private dropped = false;
  private hums = false;
  /** The lamps that it has seen, and whether it has stood close enough to each since there is light. */
  private lamps = new Map<string, Point & { room: number; sure: boolean }>();

  /** Takes in what is to be seen, in every tick. */
  notice({ stations, caged, drops, lamps, hands, hum }: View): void {
    for (const s of stations) this.seen.set(s.id, s);
    if (caged) this.caged = true;
    else if (drops.some((d) => d.item === GUARDED)) this.caged = false;
    if (hum || this.seen.get('tideBox')?.wants) this.hums = true;
    for (const l of lamps) {
      const key = `${l.x},${l.y}`;
      this.lamps.set(key, { ...l, sure: l.sure || this.lamps.get(key)?.sure === true });
    }
    if (hands.laid === 'tideScreen') this.seen.get('tideScreen')?.wants ? (this.asked = true) : (this.tried = true);
    if (hands.dropped) this.dropped = true;
    if (hands.opened) this.caged = false;
  }

  /** Whether it knows of something that it can only do outside. */
  get outside(): boolean {
    return this.caged && this.dropped && !this.hums && !this.lit;
  }
  /** Whether there is something to be done inside, so that it goes straight back in. */
  private get inside(): boolean {
    return this.caged && (this.hums || this.lit);
  }
  private get lit(): boolean {
    return this.seen.get('tideScreen')?.wants === true || this.seen.get('tideBox')?.on === true;
  }
  /** It knows where the thing is and why it cannot have it, so there is no sense in looking for it in all rooms once more. */
  get knows(): boolean {
    return this.caged;
  }

  think(m: Mind): Act | null {
    const { view: v, memory } = m;
    if (memory.area.cave || !this.caged || m.owns(GUARDED)) return null;
    const mouth = memory.mouths.get('tidewell');
    if (!mouth) return null;
    const { me } = v;
    const left = PANELS.flatMap((id) => this.seen.get(id) ?? []).filter((s) => s.wants);
    // All that could be done is done, and now it has to wait for something. There is no sense in going in before that.
    if (this.outside && !left.length && this.seen.has(PANELS[0]!)) {
      memory.avoid('tidewell', BOT.avoid);
      return null;
    }
    // Right before it nobody turns back because of a little rain.
    const near = Math.hypot(mouth.x - me.x, mouth.y - me.y) < BOT.onTheWay;
    if (me.hp < BOT.fit || Math.min(me.needs.thirst, me.needs.hunger, me.needs.warmth) < (near ? BOT.weary : BOT.fed) || v.time > (near ? BOT.goesBack : BOT.setsOut)) return null;
    if (this.outside) {
      for (const s of left) {
        const act = workAt(m, s.id, s, (t) => t.verb === 'station' && t.station === s.id, 'cleans what stands outside');
        if (act) return act;
      }
      return null;
    }
    return this.inside && !memory.avoided('tidewell') ? goInto(m, 'tidewell') : null;
  }

  /** What to do in the cave, or null if it has to look around first, or if what is left to do is outside. */
  within(m: Mind, go: Go, fight: (m: Mind) => Act | null): Act | null {
    const { view: v } = m;
    if (!this.caged || m.owns(GUARDED)) return null;
    if (!this.lit) {
      if (!this.tried) return this.use(m, go, fight, 'tideScreen', 'looks at what is beside the wire');
      if (!this.dropped || this.hums) return this.use(m, go, fight, 'tideBox', 'throws the lever');
      return null;
    }
    if (!this.asked) return this.use(m, go, fight, 'tideScreen', 'reads what the screen asks');
    const noted = v.round();
    if (!noted) return null;
    if (noted.every((room) => room.every((burns) => burns !== null))) {
      // The page is open from the press to the answer.
      if (v.hands.laid === 'tideScreen') return { why: 'tells the screen', commands: [{ type: 'report', count: noted.map((room) => room.filter(Boolean).length) }] };
      return this.use(m, go, fight, 'tideScreen', 'goes to tell the screen');
    }
    const away = (l: Point) => Math.hypot(l.x - v.me.x, l.y - v.me.y);
    for (const [key, l] of [...this.lamps].sort(([, a], [, b]) => away(a) - away(b))) {
      if (l.sure || noted[l.room]?.every((burns) => burns !== null) !== false || m.memory.avoided(`lamp ${key}`)) continue;
      const act = go(`lamp ${key}`, l, 2, 'goes to look at a lamp');
      if (act) return act;
      m.memory.avoid(`lamp ${key}`, BOT.fumbles);
    }
    return null;
  }

  private use(m: Mind, go: Go, fight: (m: Mind) => Act | null, id: StationId, why: string): Act | null {
    const t = m.view.target;
    if (t?.verb === 'station' && t.station === id) return m.press(t, why);
    const s = this.seen.get(id);
    if (!s || m.memory.avoided(id)) return null;
    const { kept, me } = m.view;
    if (Math.hypot(s.x - me.x, s.y - me.y) < STATION.reach) {
      // One that gropes about right there has the button before anything else has.
      if (t?.verb === 'attack') return m.press(t, 'strikes what stands in its way');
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

/** The button on the wall of the cell, if it burns. */
export const buttonIn = ({ stations }: View): SeenStation | undefined => stations.find((s) => s.wants && STATIONS[s.id].wall);
