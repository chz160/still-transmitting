import type { StyleId } from '../data/bot.ts';
import { ITEMS, type ItemId } from '../data/items.ts';
import { TIME } from '../data/light.ts';
import type { Need } from '../data/needs.ts';
import type { StructureKind } from '../data/structures.ts';
import { TICK_RATE } from '../data/tuning.ts';
import { newGame } from '../sim/newGame.ts';
import { cloneState, openSave, seal } from '../sim/save.ts';
import { Sim } from '../sim/sim.ts';
import { dayNumber } from '../sim/systems/time.ts';
import type { AreaId, Cause, Input } from '../sim/types.ts';
import { Bot } from './bot.ts';
import { Twin, wrongWith } from './check.ts';
import type { Snag } from './legs.ts';
import type { Ears } from './view.ts';

/** Plays one game from the start and keeps the books. */

export interface PlayOptions {
  seed: number;
  /** Whole days to live through. The game ends at the dawn after the last. */
  days?: number;
  area?: AreaId;
  style?: StyleId;
  ears?: Ears | null;
  log?: (line: string) => void;
  /** Asked before every tick, for tests that want to look in. */
  each?: (sim: Sim, input: Input) => void;
}

export interface Result {
  seed: number;
  style: StyleId;
  survived: boolean;
  /** Days lived, with a decimal. */
  days: number;
  cause: Cause | null;
  /** Health lost to blows, and to everything else. */
  hurt: { kept: number; other: number };
  lowest: Record<Need, number>;
  made: Partial<Record<ItemId, number>>;
  built: Partial<Record<StructureKind, number>>;
  eaten: number;
  drunk: number;
  /** Nights slept, and seconds in them. */
  nights: number;
  asleep: number;
  /** Seconds in which it wanted to walk and got nowhere, and where that was. */
  stuck: number;
  snags: Snag[];
  /** Times that somebody came for it, blows that landed on it, and Kept that went down. */
  fights: number;
  hitBy: number;
  beaten: number;
  /** Seconds spent in each layer. */
  busy: Record<string, number>;
  /** Why the game had to be ended: a rule of `check.ts` that did not hold, an error, or a bot that got nowhere. Null is as it should be. */
  broken: string | null;
  /** That it was the last of these. Then it may be the bot that is at fault and not the game. */
  stood: boolean;
}

/** Seconds in one place, while it wants to go somewhere or get something done, that count as a broken game or a broken bot. */
const STUCK = 60;
const BUSY: ReadonlySet<string> = new Set(['bag', 'loot', 'goals', 'explore']);
/** Seconds between two saves that are tried, and for how long the copy is compared. */
const [SAVE_EVERY, COMPARE] = [150, 10];
/** With nobody after the player for so many seconds a fight is over. */
const PEACE = 12;

/** Found by a check, so there is nothing to learn from where it was thrown. */
class Wrong extends Error {}
class Stood extends Wrong {}

/** Books with nothing in them yet. */
export const blank = (seed: number, style: StyleId): Result => ({
  seed, style, survived: false, days: 0, cause: null, hurt: { kept: 0, other: 0 }, lowest: { thirst: 100, warmth: 100, hunger: 100 }, made: {}, built: {}, eaten: 0, drunk: 0,
  nights: 0, asleep: 0, stuck: 0, snags: [], fights: 0, hitBy: 0, beaten: 0, busy: {}, broken: null, stood: false,
});

export function play({ seed, days = 3, area = 'island', style = 'careful', ears = null, log, each }: PlayOptions): Result {
  let sim = newGame({ seed, area });
  const bot = new Bot({ seed, style, ears, ...(log && { log }) });
  const out = blank(seed, style);
  const first = dayNumber(sim);
  let twin: Twin | null = null;
  let loaded = false;
  let war = -Infinity;
  let still = { x: 0, y: 0, since: 0 };
  try {
    while (dayNumber(sim) - first < days) {
      const input = bot.think(sim);
      each?.(sim, input);
      const { layer } = bot.doing;
      out.busy[layer] = (out.busy[layer] ?? 0) + 1 / TICK_RATE;
      const was = { hp: sim.state.player.hp, tick: sim.state.tick };
      sim.step(input);
      const { player: p, tick } = sim.state;

      let blows = 0;
      for (const e of sim.events) {
        if (e.type === 'playerHurt') {
          blows += e.damage;
          out.hitBy++;
        } else if (e.type === 'crafted') out.made[e.item] = (out.made[e.item] ?? 0) + e.n;
        else if (e.type === 'worked' && e.done) out.built[e.kind] = (out.built[e.kind] ?? 0) + 1;
        else if (e.type === 'used') {
          if ((ITEMS[e.item].use!.hunger ?? 0) >= 10) out.eaten++;
          if ((ITEMS[e.item].use!.thirst ?? 0) >= 10) out.drunk++;
        } else if (e.type === 'woke') {
          out.asleep += (tick - was.tick) / TICK_RATE;
          if (e.by === 'dawn') out.nights++;
          log?.(`woke by ${e.by}, hp ${p.hp.toFixed(0)}, thirst ${p.needs.thirst.toFixed(0)}, hunger ${p.needs.hunger.toFixed(0)}, warmth ${p.needs.warmth.toFixed(0)}`);
        } else if (e.type === 'keptSpot' || e.type === 'keptWindup') {
          if (tick - war > PEACE * TICK_RATE) out.fights++;
          war = tick;
        } else if ((e.type === 'keptHit' && e.dead) || e.type === 'keptDown') out.beaten++;
      }
      const lost = Math.max(0, was.hp - p.hp);
      out.hurt.kept += Math.min(blows, was.hp);
      out.hurt.other += Math.max(0, lost - blows);
      for (const need of Object.keys(out.lowest) as Need[]) out.lowest[need] = Math.min(out.lowest[need], p.needs[need]);

      if (twin) {
        const says = twin.follow(sim, input);
        if (typeof says === 'string') throw new Wrong(says);
        if (says) twin = null;
      } else if (tick % (SAVE_EVERY * TICK_RATE) === 0 && !p.defeated) twin = new Twin(sim, COMPARE * TICK_RATE);
      // Half way through, the bot itself goes on in a game that was loaded. Whoever sleeps skips many ticks at once, so this is the first one after it.
      if (!loaded && tick >= (days * (TIME.day / 2) + (seed % (TIME.day / 4))) * TICK_RATE && !p.defeated) {
        loaded = true;
        const opened = openSave(seal(cloneState(sim.state), 1, 'bot', 'bot'), 'bot');
        if (!('state' in opened)) throw new Error(`the save of tick ${tick} is ${opened.problem}`);
        sim = new Sim(opened.state);
      }
      if (tick % 10 === 0) {
        const bad = wrongWith(sim, tick % 300 === 0);
        if (bad) throw new Wrong(bad);
      }
      // At work it does not stay in one place for long either, even if it does not walk.
      const walks = Math.hypot(input.move.x, input.move.y) > 0.2 || BUSY.has(layer);
      if (!walks || Math.hypot(p.x - still.x, p.y - still.y) > 1.5) still = { x: p.x, y: p.y, since: tick };
      else if (tick - still.since > STUCK * TICK_RATE) throw new Stood(`stuck for ${STUCK} s at ${p.x.toFixed(1)}, ${p.y.toFixed(1)}: ${bot.doing.layer}, ${bot.doing.why}`);
      if (p.defeated) break;
    }
  } catch (e) {
    out.broken = `${e instanceof Error ? e.message : String(e)} (tick ${sim.state.tick})`;
    out.stood = e instanceof Stood;
    if (!(e instanceof Wrong)) log?.(e instanceof Error ? (e.stack ?? e.message) : String(e));
  }
  const { player: p } = sim.state;
  out.days = sim.seconds / TIME.day;
  out.cause = p.cause;
  out.survived = !p.defeated && !out.broken;
  out.stuck = bot.mind.legs.stuck;
  out.snags = bot.mind.legs.snags;
  return out;
}
