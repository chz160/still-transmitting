import { EARSHOT } from '../data/cues.ts';
import { KEPT } from '../data/enemies.ts';
import { keepTold, readTold } from '../platform/told.ts';
import { DT } from '../data/tuning.ts';
import type { Sim } from '../sim/sim.ts';
import type { Noise } from '../sim/types.ts';

/** Said when one of the blind hears the player for the first time. Standing still is not enough, because it comes to where it heard the last step. */
export const HEARD_YOU = 'It heard you. Creep aside, then stand still';

/**
 * Whether the player made this noise of the last tick. The noise of a blow that lands carries the id of whoever was hit, who is not to run after their own body. For everybody else it is the
 * player who can be heard fighting, by hand or with a bow. A trap that goes off is not them, nor is a boar that runs into a rock.
 */
const isOwn = (sim: Sim, n: Noise): boolean =>
  n.of === sim.state.player.id || (n.kind === 'fight' && sim.events.some((e) => (e.type === 'keptHit' || e.type === 'animalHit') && e.id === n.of));

/**
 * How far the player is heard, for as long as somebody is near who goes by nothing else. It takes the noises that the sim has made out of the last tick, so it says what the blind hear, whatever
 * made it: a step, dry roots, a blow, a door. The stick is not asked.
 */
export class Loudness {
  /** One of the blind is near. */
  on = false;
  /** Whether the ring is drawn at all. What is said when one of them hears the player is said all the same. */
  shows = true;
  /** Of the ring as it is drawn, in metres, and how much of it is there, 0 to 1. */
  radius = 0;
  share = 0;
  /** What was heard last, and the ticks for which that still holds. A crack is over within one tick, and nobody would see that. */
  private heard = 0;
  private holds = 0;
  /** Seconds since any of them was near enough. */
  private away = Infinity;
  /** For whom it has been said, by game and survivor, and whether they had been taken. The phone may be unable to keep it. */
  private said = new Set<string>();

  /** After every tick, because a noise lasts for one. Returns what is to be said, if there is anything. */
  step(sim: Sim): string | null {
    const { player: p, kept, noises } = sim.state;
    const nearest = p.defeated ? Infinity : Math.min(...kept.map((k) => (k.area === p.area && k.mode !== 'down' && KEPT[k.type].blind ? Math.hypot(k.x - p.x, k.y - p.y) : Infinity)));
    this.away = nearest < (this.on ? EARSHOT.leaves : EARSHOT.comes) ? 0 : this.away + DT;
    this.on = this.away <= (this.on && !p.defeated ? EARSHOT.lingers : 0);
    const now = Math.max(0, ...noises.map((n) => (isOwn(sim, n) ? n.radius : 0)));
    this.holds -= DT;
    if (now >= this.heard || this.holds <= 0) Object.assign(this, { heard: now, holds: EARSHOT.holds });
    return this.words(sim);
  }

  /**
   * At the moment in which it starts: that is all the time there is to do something about it. Once for every survivor, and once more for one who has been taken, because in the cell it decides
   * over life and death.
   */
  private words(sim: Sim): string | null {
    const { player: p, kept, seed } = sim.state;
    const caught = sim.events.some((e) => {
      const k = e.type === 'keptHear' && kept.find((o) => o.id === e.id);
      // Not if it was a tin, or somebody else's fight.
      return k && KEPT[k.type].blind && k.heard && Math.hypot(k.heard.x - p.x, k.heard.y - p.y) < EARSHOT.own;
    });
    const word = `heard ${p.nth}${p.captured ? ' taken' : ''}`;
    const whom = `${seed} ${word}`;
    if (!caught || p.defeated || this.said.has(whom) || readTold(seed).includes(word)) return null;
    this.said.add(whom);
    keepTold(seed, [word]);
    return HEARD_YOU;
  }

  /** With every picture. It follows quickly when it gets louder and more softly when it gets quiet, and never jumps. */
  update(dt: number): void {
    this.share = Math.max(0, Math.min(1, this.share + (this.on && this.shows ? dt : -dt) / EARSHOT.fade));
    const to = Math.max(EARSHOT.least, this.heard);
    this.radius = this.share ? this.radius + (to - this.radius) * (1 - Math.exp(-dt * (to > this.radius ? EARSHOT.grows : EARSHOT.shrinks))) : to;
  }

  /** Another map or another game. */
  clear(): void {
    this.on = false;
    this.share = this.heard = this.holds = 0;
    this.away = Infinity;
  }
}
