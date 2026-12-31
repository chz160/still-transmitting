import { CAVE_AIMS } from '../data/bot.ts';
import { BREATH } from '../data/hazards.ts';
import { ITEMS, type ItemId } from '../data/items.ts';
import type { CaveId } from '../data/places.ts';
import { DT } from '../data/tuning.ts';
import type { Sim } from '../sim/sim.ts';
import { NEED_IDS } from '../sim/systems/needs.ts';
import { dayNumber } from '../sim/systems/time.ts';
import type { Cause } from '../sim/types.ts';
import { skyOver } from '../sim/systems/weather.ts';
import type { Result } from './play.ts';
import type { View } from './view.ts';

/** The story of one game for the tables: when it came to each cave, who died of what, what took its health, what it ate and what it fought with. It only looks on. */

/** The day of the game, from 1, and how many minutes had been played by then. */
export interface Moment {
  day: number;
  minute: number;
}

/** What takes health: all that can kill, the Warden by himself, and what makes ill when it is drunk or eaten. */
export type Harm = Cause | 'warden' | 'ill';

const add = <K extends string>(to: Partial<Record<K, number>>, key: K, n = 1): void => void (to[key] = (to[key] ?? 0) + n);

export class Diary {
  /** Seconds that were played, not slept. */
  private seconds = 0;

  constructor(private out: Result, private first: number, private log?: (line: string) => void) {}

  private now(sim: Sim): Moment {
    return { day: dayNumber(sim) - this.first + 1, minute: this.seconds / 60 };
  }

  /** Call after every tick, with how things were before it and what was to be seen then. */
  write(sim: Sim, was: { hp: number; tick: number }, view: View): void {
    const { out } = this;
    this.look(sim, view);
    const { player: p, tick } = sim.state;
    // A night that is slept through is one step of the game, and one moment on the screen.
    if (tick > was.tick) this.seconds += DT;
    out.played = this.seconds / 60;
    let blows = 0;
    for (const e of sim.events) {
      if (e.type === 'playerHurt') {
        blows += e.damage;
        add(out.harm, this.whose(sim), Math.min(e.damage, was.hp));
      } else if (e.type === 'cough') {
        // Went into spores without the mask. That is no blow.
        blows += e.damage;
        if (e.damage) add(out.harm, 'spores', Math.min(e.damage, was.hp));
      } else if (e.type === 'used') {
        if (ITEMS[e.item].kind === 'food') add(out.ate, e.item);
        const ill = -(ITEMS[e.item].use?.health ?? 0);
        if (ill > 0) add(out.harm, 'ill', ill);
      } else if ((e.type === 'keptHit' && !e.trap) || e.type === 'animalHit') add(out.hitWith, p.weapon ?? ('hands' as ItemId | 'hands'));
      else if (e.type === 'raid') out.raids++;
      else if (e.type === 'entered' && sim.area.cave && !p.held) {
        const { id } = sim.area.cave;
        out.caves[id] ??= this.now(sim);
      } else if (e.type === 'defeat' && p.captured && p.cause) {
        const at = this.now(sim);
        out.deaths.push({ ...at, cause: p.cause, cave: sim.area.cave?.id ?? null });
      } else if (e.type === 'chosen') {
        out.finished = { ...this.now(sim), nth: p.nth };
        this.log?.(`has decided: ${e.choice}, on day ${out.finished.day}, after ${out.finished.minute.toFixed(0)} minutes`);
      }
    }
    // What is lost without a blow is lost to a need that has run out.
    const rest = was.hp - p.hp - blows;
    const need = NEED_IDS.find((id) => p.needs[id] <= 0);
    if (rest > 0 && need) add(out.harm, need, rest);
    const cave = sim.area.cave?.id;
    const been = cave && out.caves[cave];
    if (been && !been.cleared && this.isCleared(sim, cave)) been.cleared = this.now(sim);
  }

  /** What was in the picture. Under the ground there is no weather. */
  private look(sim: Sim, { kept, animals, chamber }: View): void {
    const { met } = this.out;
    const note = <T>(list: T[], what: T) => void (list.includes(what) || list.push(what));
    // Bent over the root he is a part of the room. What counts is that he got up.
    for (const { type } of kept) if (type !== 'warden' || chamber?.warden.up) note(met.kept, type);
    for (const { kind } of animals) note(met.animals, kind);
    if (!sim.area.cave) note(met.weather, skyOver(sim));
  }

  /** Whether they have what is fetched from there. In the last cave that is the word of the one who sits at the root. */
  private isCleared(sim: Sim, id: CaveId): boolean {
    const { gear } = CAVE_AIMS[id];
    return gear.length ? gear.every((item) => sim.state.player.pack.some((o) => o.item === item)) : sim.state.finale.stage === 4;
  }

  /** Whose blow it was. The game says it only where somebody goes down. */
  private whose(sim: Sim): Harm {
    for (const e of sim.events) {
      if (e.type === 'animalStop' && e.at === 'player') return 'boar';
      if (e.type === 'wardenStrike' && e.hit) return 'warden';
      if (e.type === 'keptStrike' && e.hit) return 'kept';
    }
    const hurt = sim.events.find((e) => e.type === 'playerHurt');
    // Spores come from everywhere.
    return hurt?.type === 'playerHurt' && !hurt.dx && !hurt.dy && hurt.damage <= BREATH.damage * 2 && sim.area.cave ? 'spores' : 'kept';
  }
}
