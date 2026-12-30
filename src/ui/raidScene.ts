import { ANIMALS } from '../data/animals.ts';
import { RAID_SCENE as RULE } from '../data/raidScene.ts';
import { TIME } from '../data/light.ts';
import { DT, TICK_RATE } from '../data/tuning.ts';
import { keepTold, readTold } from '../platform/told.ts';
import type { Sim } from '../sim/sim.ts';
import { isAngryMode } from '../sim/systems/animals.ts';
import { homeNear } from '../sim/systems/attention.ts';
import { dayTime, phase } from '../sim/systems/time.ts';
import type { Input } from '../sim/types.ts';

/** What `platform/told.ts` keeps of it: this game has shown it, or its first raid came without it. */
const [SEEN, MISSED] = ['raid scene', 'raid without a scene'];

/**
 * Decides when the scene before the first raid of a game comes (`data/raidScene.ts`, and "The scene before the first raid" in docs/DECISIONS.md). It takes the picture away from somebody at dusk, so it
 * waits for a moment in which nothing can happen to them and their hands are free. If there is none before the first raid, it never comes. It only looks at the game.
 */
export class RaidScene {
  private seed: number | null = null;
  private said: string[] = [];
  /** Seconds since a button was last used, and since they last walked. */
  private free = 0;
  private stood = 0;

  /**
   * How it stands with it in this game: it may still come, it has been shown, or the first raid came without it. The game itself knows of a raid as well, on whichever phone it goes on. Whoever
   * else wants to say that a raid is on its way (#36) says so only once it is `missed`, or the game would stop twice for the same thing.
   */
  stands(sim: Sim): 'open' | 'seen' | 'missed' {
    const { seed } = sim.state;
    if (seed !== this.seed) Object.assign(this, { seed, said: readTold(seed), free: 0, stood: 0 });
    return this.said.includes(SEEN!) ? 'seen' : this.said.includes(MISSED!) || raidKnown(sim) ? 'missed' : 'open';
  }

  /** Play goes on after something else was open. */
  begin(): void {
    this.free = this.stood = 0;
  }

  /**
   * Before each tick, with what the player does in it. `busy` if their hands are, in a way that the game itself learns nothing of: a thumb lies on any button (`Controls.busy`), or they have
   * something in hand to place, move or take down with, also while that makes room for a fight, because they go on with it as soon as they are left alone. `ready` if all that the scene shows is made.
   * True if it comes now, and then never again.
   */
  due(sim: Sim, input: Input, busy: boolean, ready: boolean): boolean {
    const open = this.stands(sim) === 'open';
    this.free = busy || input.action || input.dodge || input.quick || input.commands.length ? 0 : this.free + DT;
    this.stood = input.move.x || input.move.y ? 0 : this.stood + DT;
    const { raid } = sim.state.attention;
    // They are there, or were and look for somebody who has slipped away from them.
    const there = raid && (raid.group || raid.left);
    // The game does not always remember: of a raid in which the player was taken alive it keeps nothing.
    if (there && !this.said.includes(SEEN!) && !this.said.includes(MISSED!)) this.keep(MISSED!);
    if (!open || !raid || there || !ready || this.free < RULE.hands || !mayTell(sim)) return false;
    if (this.stood < RULE.still && dayTime(sim) < TIME.duskStarts + RULE.patience) return false;
    this.keep(SEEN!);
    return true;
  }

  private keep(word: string): void {
    this.said.push(word);
    keepTold(this.seed!, [word]);
  }
}

/** Somebody in this game has lived through a raid, or fell in one, or is in the middle of it. */
const raidKnown = ({ state: { player, fallen } }: Sim): boolean => [player, ...fallen].some(({ deeds }) => deeds.raids > 0 || deeds.raided);

/** Whether this is the evening of a raid, early enough, and the player is safe at home with nothing in their hands to be done. */
export function mayTell(sim: Sim): boolean {
  const { attention: { raid }, animals, arrows, kept, player: p, tick } = sim.state;
  if (!raid || raid.over || raid.group || phase(sim) !== 'dusk' || dayTime(sim) < TIME.duskStarts + RULE.after || raid.at - tick < RULE.before * TICK_RATE) return false;
  if (sim.area.cave || p.defeated || p.held || p.waking || p.act || p.dodge || p.striking || p.wants || p.sinceHurt < RULE.hurt || !homeNear(sim)) return false;
  // Not even one that only watches: it may make up its mind at any moment.
  if (arrows.some((o) => o.area === p.area) || kept.some((k) => k.area === p.area && k.mode !== 'down')) return false;
  return !animals.some((an) => an.area === p.area && an.mode !== 'down' && (isAngryMode(an) || (ANIMALS[an.kind].fights && Math.hypot(an.x - p.x, an.y - p.y) < RULE.boar)));
}
