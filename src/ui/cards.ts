import { ANIMALS } from '../data/animals.ts';
import type { Stage } from '../data/attention.ts';
import type { RadioWord } from '../data/music.ts';
import { TIME } from '../data/light.ts';
import { LASTS, NEEDS, WARMTH, type Need } from '../data/needs.ts';
import { CARD_IDS, CARD_RULE as RULE, CARDS, IN_FOG, LINES, NEED_CARDS, RAIN_CARD, TAKE_DOWN, type CardId } from '../data/teaching.ts';
import { DT } from '../data/tuning.ts';
import { keepTold, readTold } from '../platform/told.ts';
import type { Sim } from '../sim/sim.ts';
import { isAngryMode } from '../sim/systems/animals.ts';
import { hardPressed } from '../sim/systems/danger.ts';
import { sees } from '../sim/systems/light.ts';
import { chilled, NEED_IDS, needLevel } from '../sim/systems/needs.ts';
import { isRuin } from '../sim/systems/structures.ts';
import { dayTime } from '../sim/systems/time.ts';
import { skyOver, strength } from '../sim/systems/weather.ts';
import type { Input, SimEvent } from '../sim/types.ts';
import type { RadioWords } from './radio.ts';

/** What `platform/told.ts` keeps of it. */
const kept = (c: CardId) => `card ${c}`;
const TAKEN_DOWN = 'take down';
const FOG = 'fog';
/** That this need has been told once, by a card or by a message. */
const toldOf = (n: Need) => `need ${n}`;

/** Points that each need loses in a second at most, where a card may come. The black water of the Sump is colder, but that is in a cave. */
const FALLS: Record<Need, number> = { thirst: NEEDS.full / LASTS.thirst, warmth: WARMTH.cooling, hunger: NEEDS.full / LASTS.hunger };

/** The words of the radio that a card says as well (`RADIO_SAID`). Whichever comes first, the other does not come any more. */
const SAYS: Partial<Record<CardId, readonly RadioWord[]>> = { scout: ['what', 'scout', 'quiet'], probe: ['scout', 'probe'], raid: ['raid'] };

export type Waits = 'open' | 'seen' | 'missed';

/**
 * Decides when a card stops the game (`CARDS`), and keeps all that is said only once apart from each other. The rule is in docs/DECISIONS.md, "Who explains what, and when". Whether something is there to be
 * explained is read from the game each time, so a card that could not come yet, or was open when the game was closed, comes later, and one that is no longer true does not come. It only looks at the game.
 */
export class Cards {
  /** Turned off in the settings. Then the radio and the needs say in a few words what they always did. */
  off = false;
  private seed: number | null = null;
  private told = new Set<string>();
  /** Seconds of play since any page was open, since a card or a scene was, and since something was said that is said only once. */
  private since: number = RULE.apart;
  private stopped: number = RULE.apart;
  private quiet: number = LINES.apart;
  /** Seconds since it was said that pieces can come down again. No card comes for as long after that as after another card. */
  private hinted: number = RULE.apart;
  /** Seconds since a button was last used, since they last walked, and for how long a card has only waited for them to stand still. */
  private free = 0;
  private stood = 0;
  private waited = 0;
  /** The stage that the radio has been heard at. Nothing is said about a sound that has not come yet. */
  private heard: Stage | null = null;
  /** The need that nothing has been said about because its card is on the way, and for how long. */
  private owed: { need: Need; for: number } | null = null;

  constructor(private radio: RadioWords) {}

  /** Play goes on. `stop` if a card or a scene was what held it up. */
  begin(stop: boolean): void {
    this.since = this.free = this.stood = this.waited = 0;
    if (stop) this.stopped = 0;
  }

  /** The radio has sounded, and shown what it does. */
  figure(sim: Sim): void {
    this.open(sim);
    this.heard = sim.state.attention.stage;
  }

  /** Something has been said that is said only once. */
  spoke(): void {
    this.quiet = 0;
  }

  /** Before each tick. `busy` as for the scene before a raid (`RaidScene.due`), and `speaks` while any message is on the screen. Returns the card that comes now. */
  step(sim: Sim, input: Input, busy: boolean, speaks: boolean, scene: Waits): CardId | null {
    this.since += DT;
    this.stopped += DT;
    this.quiet += DT;
    this.hinted += DT;
    this.free = busy || input.action || input.dodge || input.quick || input.commands.length ? 0 : this.free + DT;
    this.stood = input.move.x || input.move.y ? 0 : this.stood + DT;
    const card = this.due(sim, scene);
    if (!card || speaks || this.gap > 0 || this.free < RULE.hands || !safe(sim)) return null;
    if (this.stood < RULE.still && (this.waited += DT) < RULE.patience) return null;
    return card;
  }

  /** Seconds until a card may come at the earliest, because of what was there before. */
  private get gap(): number {
    return Math.max(RULE.settled - this.since, RULE.apart - Math.min(this.stopped, this.hinted), LINES.apart - this.quiet);
  }

  /** What there is to explain now, whether or not this is the moment for it. */
  due(sim: Sim, scene: Waits): CardId | null {
    this.open(sim);
    const { attention: { raid, stage }, player: p } = sim.state;
    if (this.off || sim.area.cave || p.defeated || p.held) return null;
    const coming = raid !== null && !raid.over;
    // The scene is about to say it, and nothing else may stop the game right before that.
    if (coming && scene === 'open') return null;
    const now: Record<CardId, () => boolean> = {
      raid: () => coming && scene === 'missed',
      need: () => this.need(sim) !== null,
      probe: () => stage === 'probe' && this.heard === stage,
      scout: () => stage === 'scout' && this.heard === stage,
      flag: () => sim.state.traces.some((t) => t.kind === 'flag' && t.area === p.area && Math.hypot(t.x - p.x, t.y - p.y) < RULE.flag && sees(sim, t)),
    };
    return CARD_IDS.find((c) => !this.isTold(sim, c) && now[c]()) ?? null;
  }

  /** Whether something else may be explained in passing: nothing has been for a moment, and no card and no scene is on its way. */
  mayTalk(sim: Sim, scene: Waits): boolean {
    const { raid } = sim.state.attention;
    return this.off || (!(raid && !raid.over && scene === 'open') && this.quiet >= LINES.apart && this.stopped >= LINES.apart && !this.due(sim, scene));
  }

  /**
   * What is told of a tick, with everything that happened in it. The first time that a need gets low, nothing is said about it while its card is on the way, and then exactly once: by the card, or by a
   * message if that cannot come, or not soon enough to do something about it. Every other need is said at once.
   */
  tell(sim: Sim, scene: Waits): readonly SimEvent[] {
    this.open(sim);
    const { player: p } = sim.state;
    const said = sim.events.filter((e) => e.type !== 'need' || e.level > 1 || this.told.has(toldOf(e.need)));
    for (const e of said) if (e.type === 'need') this.keep(sim, toldOf(e.need));
    const first = this.need(sim);
    const waited = first === null ? 0 : this.owed?.need === first ? this.owed.for + DT : 0;
    // How long it can still wait. By what is left of it and not only by the clock, because it may have been low already when the game was opened.
    const left = first === null ? 0 : Math.min(RULE.owed - waited, p.needs[first] / FALLS[first] - RULE.ahead);
    this.owed = first !== null && left > 0 && this.gap <= left && !p.defeated && this.due(sim, scene) === 'need' ? { need: first, for: waited } : null;
    const late = NEED_IDS.filter((n) => needLevel(p, n) > 0 && !this.told.has(toldOf(n)) && this.owed?.need !== n);
    if (!late.length) return said;
    for (const n of late) this.keep(sim, toldOf(n));
    return [...said, ...late.map((need): SimEvent => ({ type: 'need', need, level: needLevel(p, need) as 1 | 2 }))];
  }

  /** The title and the text of a card. */
  wordsOf(sim: Sim, card: CardId): { title: string; text: string } {
    if (card !== 'need') return CARDS[card];
    const need = this.need(sim) ?? worst(sim);
    return need === 'warmth' && chilled(sim) ? RAIN_CARD : NEED_CARDS[need];
  }

  /** The player has read it. Not before that: whoever closes the game on a card sees it again. */
  read(sim: Sim, card: CardId): void {
    this.open(sim);
    const need = card === 'need' && this.need(sim);
    if (need) this.keep(sim, toldOf(need));
    this.keep(sim, kept(card));
    this.radio.knows(sim, SAYS[card] ?? []);
  }

  onEvents(sim: Sim, events: readonly SimEvent[]): void {
    // They have found it themselves.
    if (events.some((e) => e.type === 'relocated' || (e.type === 'pieceGone' && !e.broken))) this.keep(sim, TAKEN_DOWN);
  }

  /** What is said once in passing, at a quiet moment: what fog does, and that pieces can come down again after the first few. */
  line(sim: Sim, speaks: boolean, scene: Waits): string | null {
    this.open(sim);
    if (this.off || speaks || this.free < RULE.hands) return null;
    // Only when it is all there, because it can still be seen to come in before.
    if (!this.told.has(FOG) && skyOver(sim) === 'fog' && strength(sim) === 1 && this.mayTalk(sim, scene) && safe(sim)) {
      this.keep(sim, FOG);
      return IN_FOG;
    }
    if (this.told.has(TAKEN_DOWN)) return null;
    if (this.stopped < RULE.apart || sim.state.structures.filter((s) => s.done && !isRuin(s)).length < TAKE_DOWN.pieces || !this.mayTalk(sim, scene) || !safe(sim)) return null;
    // At dusk a raid may be decided on, and its card must not have to wait for this.
    const dusk = TIME.duskStarts - dayTime(sim);
    if (dusk > 0 && dusk <= RULE.apart) return null;
    this.keep(sim, TAKEN_DOWN);
    this.hinted = 0;
    return TAKE_DOWN.text;
  }

  private isTold(sim: Sim, card: CardId): boolean {
    // The radio said it while the cards were turned off.
    return this.told.has(kept(card)) || ((card === 'scout' || card === 'probe') && this.radio.has(sim, card));
  }

  /** The need that a card would be about: the one that waits for it, or else the worst that nothing has been said about yet. */
  private need(sim: Sim): Need | null {
    const open = NEED_IDS.filter((n) => needLevel(sim.state.player, n) > 0 && !this.told.has(toldOf(n)));
    if (this.owed && open.includes(this.owed.need)) return this.owed.need;
    return open.length ? worst(sim, open) : null;
  }

  private keep(sim: Sim, word: string): void {
    this.open(sim);
    if (this.told.has(word)) return;
    this.told.add(word);
    keepTold(sim.state.seed, [word]);
  }

  private open(sim: Sim): void {
    const { seed } = sim.state;
    if (seed === this.seed) return;
    Object.assign(this, { seed, told: new Set(readTold(seed)), heard: null, owed: null });
  }
}

/** Nobody is about to be hit, by anything. Unlike a scene a card also comes while one of the Kept watches from afar, because the picture stays where it is. */
export function safe(sim: Sim): boolean {
  const { animals, arrows, kept: all, player: p } = sim.state;
  if (sim.area.cave || p.defeated || p.held || p.waking || p.act || p.dodge || p.striking || p.wants || p.sinceHurt < RULE.hurt || hardPressed(sim)) return false;
  const far = (o: { x: number; y: number }) => Math.hypot(o.x - p.x, o.y - p.y);
  if (arrows.some((o) => o.area === p.area) || all.some((k) => k.area === p.area && k.mode !== 'down' && far(k) < RULE.kept)) return false;
  return !animals.some((an) => an.area === p.area && an.mode !== 'down' && (isAngryMode(an) || (ANIMALS[an.kind].fights && far(an) < RULE.boar)));
}

const worst = (sim: Sim, of: readonly Need[] = NEED_IDS): Need => [...of].sort((a, b) => sim.state.player.needs[a] - sim.state.player.needs[b])[0]!;
