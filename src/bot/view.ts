import { SCREEN, BOT } from '../data/bot.ts';
import { HEARING } from '../data/cues.ts';
import { TICK_RATE } from '../data/tuning.ts';
import type { KeptType } from '../data/enemies.ts';
import type { Sim } from '../sim/sim.ts';
import type { Point } from '../sim/path.ts';
import { pickTarget, type Target } from '../sim/systems/context.ts';
import { inSight, sees } from '../sim/systems/light.ts';
import { dayNumber, dayTime, darkness, phase, type Phase } from '../sim/systems/time.ts';
import type { Drop, KeptMode, Player, Structure } from '../sim/types.ts';

/**
 * Everything that the bot knows about the present moment. Whatever is not in here or in its memory it must not use: this file and `memory.ts` are
 * the only ones that ask the sim what is there, and they ask the functions that the screen goes by.
 */
export interface View {
  tick: number;
  seconds: number;
  day: number;
  /** Seconds since first light. */
  time: number;
  phase: Phase;
  dark: number;
  me: Readonly<Player>;
  /** What the context button shows. */
  target: Target | null;
  kept: SeenKept[];
  heard: Heard[];
  drops: Readonly<Drop>[];
}

/** A Kept in plain view: where it is and what it can be seen to do. Not what it is about to do. */
export interface SeenKept extends Point {
  id: number;
  type: KeptType;
  d: number;
  doing: KeptMode;
  /** Seconds since it raised its arm, or null. */
  raised: number | null;
  /** The blow is for something that was built. */
  atPiece: boolean;
}

/** A sound that has a mark at the edge of the screen. */
export interface Heard extends Point {
  what: 'windup' | 'charge' | 'call' | 'sign';
  at: number;
}

/** The small sounds of those who are near and hidden. The game has them in `audio/signs.ts`, which is no part of the simulation, so whoever makes a bot hands it over. */
export interface Ears {
  step(sim: Sim, brushed: () => void): (Point & { sound: string }) | null;
}

const EVENTS: Record<string, Heard['what']> = { keptWindup: 'windup', keptCharge: 'charge', keptSpot: 'charge', keptCall: 'call' };

const [SIN, COS] = [Math.sin(SCREEN.yaw), Math.cos(SCREEN.yaw)];
/** Whether a place that far from the player is in the picture. */
export const onScreen = (dx: number, dy: number, rim = 0): boolean =>
  Math.abs(dx * COS - dy * SIN) < SCREEN.across + rim && Math.abs(dx * SIN + dy * COS) < SCREEN.deep + rim;

/** Whether the player can make out what lies or grows at a place. */
export const visible = (sim: Sim, x: number, y: number): boolean => {
  const p = sim.state.player;
  return onScreen(x - p.x, y - p.y) && inSight(sim, x, y);
};

/** All that is built on this map, seen or not. Only for `Memory`, which sorts out what may be known. */
export const piecesNow = (sim: Sim): Readonly<Structure>[] => sim.state.structures.filter((s) => s.area === sim.state.player.area);

export class Senses {
  private heard: Heard[] = [];
  constructor(private ears: Ears | null) {}

  look(sim: Sim): View {
    const { state } = sim;
    const p = state.player;
    const away = (at: Point) => Math.hypot(at.x - p.x, at.y - p.y);
    this.heard = this.heard.filter((h) => state.tick - h.at < BOT.hears * TICK_RATE && h.at <= state.tick);
    for (const e of sim.events) {
      const what = EVENTS[e.type];
      if (what && 'x' in e && away(e) < HEARING.earshot) this.heard.push({ what, x: e.x, y: e.y, at: state.tick });
    }
    const sign = this.ears?.step(sim, () => {});
    if (sign) this.heard.push({ what: 'sign', x: sign.x, y: sign.y, at: state.tick });
    return {
      tick: state.tick, seconds: sim.seconds, day: dayNumber(sim), time: dayTime(sim), phase: phase(sim), dark: darkness(sim), me: p, target: pickTarget(sim),
      kept: state.kept
        .filter((k) => k.area === p.area && !k.dead && onScreen(k.x - p.x, k.y - p.y) && sees(sim, k))
        .map((k) => ({ id: k.id, type: k.type, x: k.x, y: k.y, d: away(k), doing: k.mode, raised: k.mode === 'strike' ? k.t : null, atPiece: k.prey > 0 && (k.mode === 'strike' || k.mode === 'wreck') }))
        .sort((a, b) => a.d - b.d),
      heard: this.heard,
      drops: state.drops.filter((d) => d.area === p.area && visible(sim, d.x, d.y)),
    };
  }
}
