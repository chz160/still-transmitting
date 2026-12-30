import { ANIMALS } from '../data/animals.ts';
import type { Stage } from '../data/attention.ts';
import type { RadioWord } from '../data/music.ts';
import { CARD_IDS, CARD_RULE as RULE, CARDS, LINES, NEED_CARDS, TAKE_DOWN, type CardId } from '../data/teaching.ts';
import { DT } from '../data/tuning.ts';
import { keepTold, readTold } from '../platform/told.ts';
import type { Sim } from '../sim/sim.ts';
import { isAngryMode } from '../sim/systems/animals.ts';
import { hardPressed } from '../sim/systems/danger.ts';
import { sees } from '../sim/systems/light.ts';
import { NEED_IDS, needLevel } from '../sim/systems/needs.ts';
import { isRuin } from '../sim/systems/structures.ts';
import type { Input, SimEvent } from '../sim/types.ts';
import type { RadioWords } from './radio.ts';

/** What `platform/told.ts` keeps of it. */
const kept = (c: CardId) => `card ${c}`;
const TAKEN_DOWN = 'take down';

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
  /** Seconds since a button was last used, since they last walked, and for how long a card has only waited for them to stand still. */
  private free = 0;
  private stood = 0;
  private waited = 0;
  /** The stage that the radio has been heard at. Nothing is said about a sound that has not come yet. */
  private heard: Stage | null = null;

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
    this.free = busy || input.action || input.dodge || input.quick || input.commands.length ? 0 : this.free + DT;
    this.stood = input.move.x || input.move.y ? 0 : this.stood + DT;
    const card = this.due(sim, scene);
    if (!card || speaks || this.since < RULE.settled || this.stopped < RULE.apart || this.quiet < LINES.apart || this.free < RULE.hands || !safe(sim)) return null;
    if (this.stood < RULE.still && (this.waited += DT) < RULE.patience) return null;
    return card;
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
      need: () => NEED_IDS.some((n) => needLevel(p, n) > 0),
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

  /** Whether a card will say this instead of a message. Call it with what a tick has brought. */
  takes(sim: Sim, e: SimEvent, scene: Waits): boolean {
    return e.type === 'need' && e.level === 1 && this.due(sim, scene) === 'need';
  }

  /** The player has read it. Not before that: whoever closes the game on a card sees it again. */
  read(sim: Sim, card: CardId): void {
    this.open(sim);
    this.keep(sim, kept(card));
    this.radio.knows(sim, SAYS[card] ?? []);
  }

  onEvents(sim: Sim, events: readonly SimEvent[]): void {
    // They have found it themselves.
    if (events.some((e) => e.type === 'relocated' || (e.type === 'pieceGone' && !e.broken))) this.keep(sim, TAKEN_DOWN);
  }

  /** That pieces can come down again, at a quiet moment after the first few. */
  line(sim: Sim, speaks: boolean, scene: Waits): string | null {
    this.open(sim);
    if (this.off || this.told.has(TAKEN_DOWN) || speaks || this.free < RULE.hands) return null;
    if (sim.state.structures.filter((s) => s.done && !isRuin(s)).length < TAKE_DOWN.pieces || !this.mayTalk(sim, scene) || !safe(sim)) return null;
    this.keep(sim, TAKEN_DOWN);
    return TAKE_DOWN.text;
  }

  private isTold(sim: Sim, card: CardId): boolean {
    // The radio said it while the cards were turned off.
    return this.told.has(kept(card)) || ((card === 'scout' || card === 'probe') && this.radio.has(sim, card));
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
    Object.assign(this, { seed, told: new Set(readTold(seed)), heard: null });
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

/** The title and the text of a card. That about the needs goes by the one that is worst off now. */
export function wordsOf(sim: Sim, card: CardId): { title: string; text: string } {
  if (card !== 'need') return CARDS[card];
  const { needs } = sim.state.player;
  return NEED_CARDS[[...NEED_IDS].sort((a, b) => needs[a] - needs[b])[0]!];
}
