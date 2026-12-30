import { NODES } from '../data/nodes.ts';
import { RECIPE_IDS } from '../data/recipes.ts';
import { STRUCTURES } from '../data/structures.ts';
import { PROMPTS, STEPS, TEACHING, type PromptId, type Step } from '../data/teaching.ts';
import { DT, TICK_RATE } from '../data/tuning.ts';
import { keepTold, readTold } from '../platform/told.ts';
import { count } from '../sim/pack.ts';
import type { Sim } from '../sim/sim.ts';
import { missing } from '../sim/systems/build.ts';
import type { Target } from '../sim/systems/context.ts';
import { recipeState } from '../sim/systems/crafting.ts';
import { isRuin } from '../sim/systems/structures.ts';
import { dayNumber, phase } from '../sim/systems/time.ts';
import type { Input, SimEvent, Structure } from '../sim/types.ts';
import type { Placing } from './placing.ts';
import { worthMaking } from './recipes.ts';

/** What `platform/told.ts` keeps of it. */
const [BEGUN, SKIPPED] = ['steps begun', 'steps skipped'];
const kept = (s: Step) => `step ${s}`;

/**
 * Decides which short prompt a new player sees (`PROMPTS`). Each goes with what they do: what is in reach counts before what comes next, and a thing that is done is never asked for, also if nobody
 * had asked yet. It only looks at the game and never holds anything up. For the first survivor of a game on their first day, and not in a game that was already played before this phone saw it.
 */
export class FirstSteps {
  /** The one that is on the screen now, or null. */
  prompt: PromptId | null = null;
  /** Turned off in the settings. */
  off = false;
  private seed: number | null = null;
  private done = new Set<Step>();
  private on = false;
  private walked = 0;
  /** Seconds until something may be asked for. */
  private wait = 0;
  /** What would be right now if it is not what is on the screen, and for how long. */
  private next: PromptId | null = null;
  private since = 0;
  /** For how long this one has been there without anything coming of it, and seconds that it then keeps away. */
  private shown = 0;
  private rest: { of: Step; left: number } | null = null;

  /** Whether there is anything left to learn. */
  going(sim: Sim): boolean {
    const { seed, player: p, tick } = sim.state;
    if (seed !== this.seed) {
      const told = readTold(seed);
      const fresh = tick - p.ashore.tick < TEACHING.fresh * TICK_RATE;
      Object.assign(this, { seed, done: new Set(STEPS.filter((s) => told.includes(kept(s)))), on: !told.includes(SKIPPED!) && (fresh || told.includes(BEGUN!)), prompt: null, next: null, rest: null, walked: 0, wait: TEACHING.first });
      if (this.on && p.nth === 1) keepTold(seed, [BEGUN!]);
    }
    return this.on && !this.off && p.nth === 1 && !p.defeated && this.done.size < STEPS.length && dayNumber(sim) === 1 && phase(sim) === 'day';
  }

  /** Play goes on after something else was open. Nobody reads two things at once. */
  begin(): void {
    this.stop();
    this.wait = Math.max(this.wait, TEACHING.first);
  }

  /** After each tick. `clear` if there is nothing else to look at: no danger, and nothing that is said only once. */
  step(sim: Sim, input: Input, target: Target | null, placing: Placing, clear: boolean): void {
    if (!this.going(sim)) return this.stop();
    if ((input.move.x || input.move.y) && (this.walked += DT) >= TEACHING.walked) this.learn('move');
    if (this.fire(sim)?.done) this.learn('fire');
    if (!clear || sim.area.cave) return this.stop();
    this.wait -= DT;
    if (this.rest && (this.rest.left -= DT) <= 0) this.rest = null;
    const right = this.choose(sim, target, placing);
    if (right !== this.next) Object.assign(this, { next: right, since: 0 });
    this.since += DT;
    // The button that it speaks of went away with the outline.
    if ((this.prompt === 'mark' || this.prompt === 'free') && !placing.on) this.show(null);
    if (right === this.prompt) return this.tire();
    // What is in reach may be over in a moment, so that is said sooner than what comes next.
    const late = right !== null && PROMPTS[right].points === 'action' ? this.since >= TEACHING.reach : this.since >= TEACHING.steady && this.wait <= 0;
    if (late) this.show(right);
  }

  /** Whatever happened, in play or in the bag. */
  onEvents(events: readonly SimEvent[]): void {
    for (const e of events) {
      if (e.type === 'pickup') this.learn('gather');
      if (e.type === 'nodeGone' && NODES[e.kind].harvest === 'chop') this.learn('chop');
      if (e.type === 'crafted') this.learn('craft');
    }
  }

  turned(): void {
    this.learn('turn');
  }

  skip(): void {
    this.on = false;
    this.stop();
    if (this.seed !== null) keepTold(this.seed, [SKIPPED!]);
  }

  /** Which side of the bag has the next thing in it, if any. */
  inBag(sim: Sim): 'craft' | 'build' | '' {
    if (!this.going(sim)) return '';
    return !this.done.has('craft') && canMake(sim) ? 'craft' : !this.done.has('fire') && !this.fire(sim) && canBuild(sim) ? 'build' : '';
  }

  private learn(step: Step): void {
    if (this.done.has(step) || this.seed === null || !this.on) return;
    this.done.add(step);
    keepTold(this.seed, [kept(step)]);
    this.wait = TEACHING.pause;
    if (this.prompt && PROMPTS[this.prompt].step === step) this.stop();
  }

  private show(prompt: PromptId | null): void {
    // The step goes on, by other words.
    if (!prompt || !this.prompt || PROMPTS[prompt].step !== PROMPTS[this.prompt].step) this.shown = 0;
    this.prompt = prompt;
  }

  /** Takes away what is there. */
  stop(): void {
    this.prompt = this.next = null;
    this.since = this.shown = 0;
  }

  /** Nobody minds it, so it makes room for a while. */
  private tire(): void {
    if (!this.prompt || (this.shown += DT) < TEACHING.stays) return;
    this.rest = { of: PROMPTS[this.prompt].step, left: TEACHING.rests };
    this.stop();
  }

  private fire({ state }: Sim): Structure | undefined {
    const all = state.structures.filter((s) => s.kind === 'campfire' && !isRuin(s));
    return all.find((s) => s.done) ?? all[0];
  }

  private choose(sim: Sim, target: Target | null, { tool, on, spot }: Placing): PromptId | null {
    const open = (s: Step) => !this.done.has(s) && this.rest?.of !== s;
    if (!this.done.has('move')) return open('move') ? 'walk' : null;
    const has = target && !target.obstacle && !target.noted ? target : null;
    const hearth = has?.verb === 'build' && has.piece.kind === 'campfire' && open('fire');
    if (tool !== null) {
      if (hearth) return 'build';
      if (tool !== 'campfire' || !on || !spot || spot.fresh || !open('fire') || this.fire(sim)) return null;
      return spot.problem ? 'free' : 'mark';
    }
    if (hearth) return 'build';
    if ((has?.verb === 'gather' || has?.verb === 'pickup') && open('gather')) return 'gather';
    if (has?.verb === 'chop' && open('chop')) return 'chop';
    if (open('gather')) return 'find';
    if (open('chop')) return 'tree';
    if (open('turn')) return 'turn';
    // What can be done now comes before what something is missing for.
    if (open('craft') && canMake(sim)) return 'craft';
    const ghost = this.fire(sim);
    if (open('fire') && (ghost ? missing(ghost).every(({ item, n }) => count(sim.state.player.pack, item) >= n) : canBuild(sim))) return ghost ? 'outline' : 'plan';
    return open('craft') ? 'wood' : open('fire') ? 'fuel' : null;
  }
}

const canMake = (sim: Sim): boolean => RECIPE_IDS.some((id) => worthMaking(recipeState(sim, id)));
const canBuild = ({ state: { player } }: Sim): boolean => Object.entries(STRUCTURES.campfire.cost).every(([item, n]) => count(player.pack, item as 'wood') >= n);
