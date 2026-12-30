import type { EndId } from '../data/after.ts';
import type { StyleId } from '../data/bot.ts';
import { ITEM_IDS, ITEMS, type ItemId } from '../data/items.ts';
import { TIME } from '../data/light.ts';
import type { Need } from '../data/needs.ts';
import type { StructureKind } from '../data/structures.ts';
import { TICK_RATE } from '../data/tuning.ts';
import { newGame } from '../sim/newGame.ts';
import { cloneState, openSave, seal } from '../sim/save.ts';
import { Sim } from '../sim/sim.ts';
import { isFinal } from '../sim/systems/capture.ts';
import { dayNumber } from '../sim/systems/time.ts';
import type { AreaId, Cause, GameState, Input } from '../sim/types.ts';
import { Bot } from './bot.ts';
import { Twin, wrongWith } from './check.ts';
import { gearWrong } from './keygear.ts';
import type { Snag } from './legs.ts';
import type { Ears } from './view.ts';

/** Plays one game from the start and keeps the books. */

export interface PlayOptions {
  seed: number;
  /** Whole days to live through. The game ends at the dawn after the last. */
  days?: number;
  area?: AreaId;
  style?: StyleId;
  ears?: readonly Ears[];
  /** What it chooses at the root, if it gets there. */
  end?: EndId;
  log?: (line: string) => void;
  /** Asked before every tick, for tests that want to look in. */
  each?: (sim: Sim, input: Input) => void;
}

export interface Result {
  seed: number;
  style: StyleId;
  /** The first survivor never went down. That is not the end of a game, but whoever keeps out of trouble has nothing of the kind. */
  survived: boolean;
  /** How many survivors it took. One if nobody died. Those that come after the first go on until the days are over. */
  survivors: number;
  /** Times that it was taken alive, and that it got out with its pack. */
  captured: number;
  escaped: number;
  /** Times that it walked into a cave and out again, what it found to look at, and what is kept in caves and it has now. */
  visits: number;
  clues: number;
  /** How it brought the story to its end, if it did. */
  end: EndId | null;
  /** Key gear that it has in the end, with it or in a box. */
  gear: ItemId[];
  /** Days that the first one lived, with a decimal, and what brought them down in the end. */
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
  /** Times that a boar went for it, and those that hit it, which are in `hitBy` too. And animals that it killed. */
  charged: number;
  gored: number;
  hunted: number;
  /** Seconds spent in each layer. */
  busy: Record<string, number>;
  /** Why the game had to be ended: a rule of `check.ts` that did not hold, an error, or a bot that got nowhere. Null is as it should be. */
  broken: string | null;
  /** That it was the last of these. Then it may be the bot that is at fault and not the game. */
  stood: boolean;
}

/** Seconds in one place, while it wants to go somewhere or get something done, that count as a broken game or a broken bot. */
const STUCK = 60;
const BUSY: ReadonlySet<string> = new Set(['escape', 'bag', 'loot', 'goals', 'explore']);
/** The same for one that is busy and gets nothing done. That is longer than a night, in which somebody may keep it from its bed. And how long it minds what was. */
const RUT = { limit: 300, minds: 900 };
/** Seconds between two saves that are tried, and for how long the copy is compared. */
const [SAVE_EVERY, COMPARE] = [150, 10];
/** Seconds between two looks for everything that it takes to finish. */
const GEAR_EVERY = 10;
/** With nobody after the player for so many seconds a fight is over. */
const PEACE = 12;

/**
 * Finds a bot that is busy and gets nothing done, although it does not stand still: one that walks to and fro, or puts something into the box and
 * takes it out again. What it knows of the ground, carries and has built is compared with how things were in the last minutes.
 */
export class Rut {
  /** By a state of affairs, the second in which it was last like that. The oldest are first. */
  private met = new Map<string, number>();
  private now = 0;
  private since = 0;

  /** Call once for every second that is played. Returns for how many it has got nowhere. */
  step({ state }: Sim, seen: number, rests: boolean): number {
    this.now++;
    // Not food and drink. Whoever lives eats, and every meal would look like progress.
    const pack = state.player.pack.filter((s) => ITEMS[s.item].kind !== 'food').map((s) => s.item + s.n).sort();
    const key = JSON.stringify([seen, pack, state.structures]);
    if (rests || !this.met.has(key)) this.since = this.now;
    this.met.delete(key);
    this.met.set(key, this.now);
    for (const [old, at] of this.met) {
      if (this.now - at <= RUT.minds) break;
      this.met.delete(old);
    }
    return this.now - this.since;
  }
}

const where = (bot: Bot, { state: { player: p } }: Sim): string => `at ${p.x.toFixed(1)}, ${p.y.toFixed(1)}: ${bot.doing.layer}, ${bot.doing.why}`;

/** Found by a check, so there is nothing to learn from where it was thrown. */
class Wrong extends Error {}
class Stood extends Wrong {}

/** Books with nothing in them yet. */
export const blank = (seed: number, style: StyleId): Result => ({
  seed, style, survived: false, survivors: 1, captured: 0, escaped: 0, visits: 0, clues: 0, end: null, gear: [], days: 0, cause: null, hurt: { kept: 0, other: 0 }, lowest: { thirst: 100, warmth: 100, hunger: 100 }, made: {}, built: {}, eaten: 0, drunk: 0,
  nights: 0, asleep: 0, stuck: 0, snags: [], fights: 0, hitBy: 0, beaten: 0, charged: 0, gored: 0, hunted: 0, busy: {}, broken: null, stood: false,
});

/** The key gear that the player has, in the bag or in a box at home. It can be put away, and is then not lost. */
export const gearOf = ({ player, structures }: GameState): ItemId[] => {
  const own = new Set([player.pack, ...structures.map((s) => s.box ?? [])].flat().map((s) => s.item));
  return ITEM_IDS.filter((id) => ITEMS[id].required && own.has(id));
};

export function play({ seed, days = 3, area = 'island', style = 'careful', ears = [], end, log, each }: PlayOptions): Result {
  let sim = newGame({ seed, area });
  const bot = new Bot({ seed, style, ears, ...(end && { end }), ...(log && { log }) });
  const out = blank(seed, style);
  const first = dayNumber(sim);
  let twin: Twin | null = null;
  /** What it takes to finish is looked for as soon as somebody was taken, has died or has come ashore, and now and then in between. */
  let look: 'now' | 'landed' | null = 'now';
  let loaded = false;
  let ended: { days: number; cause: Cause | null } | null = null;
  let war = -Infinity;
  let still = { x: 0, y: 0, since: 0 };
  const rut = new Rut();
  try {
    while (dayNumber(sim) - first < days) {
      const input = bot.think(sim);
      each?.(sim, input);
      const { layer } = bot.doing;
      out.busy[layer] = (out.busy[layer] ?? 0) + 1 / TICK_RATE;
      const was = { hp: sim.state.player.hp, tick: sim.state.tick, held: sim.state.player.held };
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
        } else if (e.type === 'captured') {
          out.captured++;
          look = 'now';
          out.cause = e.cause;
          log?.(`taken alive (${e.cause})`);
        } else if (e.type === 'landed') {
          still = { x: p.x, y: p.y, since: tick };
          look = 'landed';
          log?.(`${p.name} comes ashore at ${e.x.toFixed(0)}, ${e.y.toFixed(0)}`);
        } else if (e.type === 'defeat') look = 'now';
        else if (e.type === 'entered') {
          if (!sim.area.cave) {
            if (!was.held) out.visits++;
            else if (!e.left) out.escaped++;
          }
          log?.(`went ${sim.area.cave ? 'into' : 'out of'} the cave`);
        } else if (e.type === 'keptSpot' || e.type === 'keptWindup') {
          if (tick - war > PEACE * TICK_RATE) out.fights++;
          war = tick;
        } else if ((e.type === 'keptHit' && e.dead) || e.type === 'keptDown') out.beaten++;
        else if (e.type === 'animalWindup') out.charged++;
        else if (e.type === 'animalStop' && e.at === 'player') out.gored++;
        else if (e.type === 'animalHit' && e.dead) out.hunted++;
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
        // What has just happened is not saved, but whoever looks in through `each` still has to hear of it.
        const { events } = sim;
        sim = new Sim(opened.state);
        sim.events = events;
      }
      if (tick % 10 === 0) {
        const bad = wrongWith(sim, tick % 300 === 0);
        if (bad) throw new Wrong(bad);
      }
      if (look || tick % (GEAR_EVERY * TICK_RATE) === 0) {
        const bad = gearWrong(sim, { landed: look === 'landed' });
        if (bad) throw new Wrong(bad);
        look = null;
      }
      // At work it does not stay in one place for long either, even if it does not walk.
      const walks = Math.hypot(input.move.x, input.move.y) > 0.2 || BUSY.has(layer);
      if (!walks || Math.hypot(p.x - still.x, p.y - still.y) > 1.5) still = { x: p.x, y: p.y, since: tick };
      else if (tick - still.since > STUCK * TICK_RATE) throw new Stood(`stuck for ${STUCK} s ${where(bot, sim)}`);
      if (tick % TICK_RATE === 0) {
        const lost = rut.step(sim, bot.mind.memory.seen, bot.doing.rest);
        if (lost > RUT.limit) throw new Stood(`stuck, with nothing new for ${RUT.limit} s, ${where(bot, sim)}`);
      }
      if (isFinal(sim)) {
        ended ??= { days: sim.seconds / TIME.day, cause: p.cause };
        log?.(`${p.name} has died (${p.cause}), number ${p.nth}`);
      }
    }
  } catch (e) {
    out.broken = `${e instanceof Error ? e.message : String(e)} (tick ${sim.state.tick})`;
    out.stood = e instanceof Stood;
    if (!(e instanceof Wrong)) log?.(e instanceof Error ? (e.stack ?? e.message) : String(e));
  }
  const { player: p } = sim.state;
  out.clues = sim.state.known.clues.length;
  out.end = sim.state.finale.end?.choice ?? null;
  out.gear = gearOf(sim.state);
  out.survivors = p.nth;
  out.days = ended?.days ?? sim.seconds / TIME.day;
  out.cause = ended?.cause ?? p.cause ?? out.cause;
  out.survived = p.nth === 1 && !p.defeated && !p.captured && !out.broken;
  out.stuck = bot.mind.legs.stuck;
  out.snags = bot.mind.legs.snags;
  return out;
}
