import type { Page } from '@playwright/test';
import { CAVE_GROUND, CAVES, type CavePlan } from '../../src/data/caves.ts';
import { BREATH } from '../../src/data/hazards.ts';
import { CLUE_IDS, CLUES } from '../../src/data/clues.ts';
import { TAKEN } from '../../src/data/captureScene.ts';
import { OPENING, type Scene } from '../../src/data/scenes.ts';
import { TALK_IDS, TALKS } from '../../src/data/vale.ts';
import { DIFFICULTIES } from '../../src/data/difficulty.ts';
import { ENDS, type EndId } from '../../src/data/after.ts';
import { SILENCED, TRANSMITTED } from '../../src/data/endings.ts';
import { VALE_MET } from '../../src/data/valeScene.ts';
import { WARDEN_MET } from '../../src/data/wardenScene.ts';
import { RADIO_SAID, type RadioWord } from '../../src/data/music.ts';
import { GOALS_SEEK } from '../../src/data/story.ts';
import type { ItemId } from '../../src/data/items.ts';
import type { StructureKind } from '../../src/data/structures.ts';
import { TICK_RATE } from '../../src/data/tuning.ts';
import { TIME } from '../../src/data/light.ts';
import type { Weather } from '../../src/data/weather.ts';
import type { PhoneSettings, Settings } from '../../src/platform/settings.ts';
import type { CaveId, PlaceId } from '../../src/data/places.ts';
import type { Input, SimEvent, Structure } from '../../src/sim/types.ts';
import { FAILED, NO_ROOM, NOT_COPYING, notCopied } from '../../src/ui/backup.ts';
import type { PageName } from '../../src/ui/pages.ts';
import type { SettingsTab } from '../../src/ui/settings.ts';
import type { LeverId, StationId, StepId } from '../../src/data/puzzles.ts';
import { CARD_IDS, IN_FOG, NEED_CARDS, PROMPTS, SHUT_IN, TAKE_DOWN, type CardId, type PromptId } from '../../src/data/teaching.ts';
import { HEARD_YOU, type Loudness } from '../../src/ui/loudness.ts';
import { holdFrames, type TestWindow } from './page.ts';

/**
 * Every page and every state of what lies over the picture, each opened in one line. Whoever adds one adds a line here, and all checks of the layout, of contrast
 * and of the settings look at it too. The test fails for a page that is not opened here (`PAGE_NAMES`), and for a rule in the stylesheet that nothing here uses.
 */

type Game = TestWindow['__game'] & {
  react(events: object[]): void;
  restart(): void;
  ask(back: () => void, go: () => void): void;
  offer(state: object): void;
  showTitle(wait?: boolean, note?: string): void;
  showSilent(older?: object): void;
  showNewer(): void;
  onTrouble(t: string): void;
  onNewVersion(next: string | null): void;
  openSettings(again: () => void): void;
  openPause(note?: string, day?: string): void;
  begun: boolean;
  shade: number;
  saves: { trouble: string | null; save(): void; sure(): Promise<boolean> };
  pages: { name: PageName | ''; open(name: PageName, html: string): void; restarting(on: boolean): void; root: HTMLElement };
  updates: { ask(back: () => void): void };
  dark: HTMLElement;
  engine: { lost: boolean };
  clock: { advance(s: number): number };
  loudness: Loudness;
  steps: { prompt: PromptId | null; inBag?: () => string };
  explain(card: CardId): void;
  controls: { hint(): void; take(yaw: number): Input };
  placing: { start(sim: object, tool: StructureKind | 'clear' | 'move'): void; turn(sim: object): void; stop(): void; aim(sim: object): void; laid: object | null; hasty: boolean; progress: number; settle: number; spot: { x: number; y: number } | null; lifted: number | null; moved: number | null; rot: number };
  settingsPage: { open(tab: SettingsTab): void };
  backup: { memory: object | null; aside(): object | null; goOn(): void; auto(): void };
  backupPages: { main(said?: string): void; typing(typed?: string): void; askReplace(g: object, copy: object | string, over: string): void; askForget(): void; askReload(typed: string): void; askLoad(g: object, from: object | null): void; say(text: string): void };
  banner: { onEvents(e: object[]): void; introduce(p: object): void; clear(): void };
  wire: { show(f: string): void };
  glow: { root: HTMLElement };
  gathering: { root: HTMLElement };
  setWeather(what: Weather, soon?: boolean): void;
  statsOn: boolean;
  wakeInCell(cause: string): void;
  read(nth: number): void;
  stage(scenes: Scene[], leads: boolean, from: number, done: () => void): void;
  scenes: object;
  defeat(): void;
  choose(): void;
  credit(): void;
  tellAfter(): void;
};
type SceneName = 'OPENING' | 'WAKING' | 'TAKEN' | 'GATHERING' | 'VALE_MET' | 'WARDEN_MET' | 'SILENCED' | 'TRANSMITTED' | 'tidewell' | 'AT_BEACON';
export interface Stage {
  g: Game;
  /** A new game on open ground where nobody comes and no time passes, with the bag full of food and every place on the map known. */
  fresh(): Game;
  pack(...items: [ItemId, number][]): void;
  needs(value: number): void;
  /** One of the Kept, so far to the right of the player in the picture. */
  foe(mode: string, more?: object): void;
  /** A piece in front of the player. */
  piece(kind: StructureKind, more?: Partial<Structure>): void;
  /** A campfire behind the player, so that there is a base in which things can be moved. */
  hearth(): void;
  say(...words: string[]): void;
  /** Shows what a new player can do next. */
  ask(prompt: PromptId): void;
  /** One of the scenes that are the same for everybody, stopped so many seconds into one of its shots. */
  scene(of: SceneName, shot: number, t: number): void;
  /** The same for the end of whoever is there, who dies for it. That scene is made of the game as it is now. */
  end(shot: number, t: number): void;
  /** The same for any scenes, one after the other. The other two come here. `shot` counts through all of them. */
  show(scenes: Scene[], shot: number, t: number): void;
  on(...events: (SimEvent | object)[]): void;
  /** Lets so many ticks pass, with the large button held or not. */
  play(ticks: number, action?: boolean): void;
  /** Puts the player there, or if something solid is there a step away from it and looking at it. */
  before(at: readonly [number, number]): void;
  /** In front of the way into a cave, on the island. */
  mouth(of: PlaceId): void;
  /** Goes into the Tidewell or another cave by its mouth, and there to a letter in its plan (`data/caves.ts`). It is black but for the room that this is in. What closes the mouth is gone, and the mask is in the bag where it takes one. */
  cave(to?: string, of?: CaveId): void;
  /** A bag that lies in the Tidewell: the player's own, or that of somebody of this name who came before. */
  lost(x: number, y: number, of?: string, more?: object): void;
  /** As many different things in the bag as go into it. */
  full(): void;
  /** Somebody of the longest name who has done all that a journal can tell of. What is not said here lies a step away from the player, with the journal in reach. */
  fell(more?: object): void;
  bag(tab: string, press?: string): void;
  tap(selector: string): void;
  /** Such as an iPhone. */
  noFullscreen(): void;
  /** Takes away what has been said so far. */
  hush(): void;
  /** Says it again, for somebody who is at a place that takes the mask. */
  masked(): void;
  /** The lights of the last room are out, he is about, and the player stands at a relay. */
  dark(): void;
  /** At the root in the last room once he sits, and the page with the choice: with the modulator, or with nothing but where it is in the longest words that there are for that. */
  root(fits: boolean): void;
  /** Decided, by the last of many survivors, and out at sea. */
  over(choice: EndId): void;
  /** So many seconds into a breath of the root in the Choir. */
  breath(seconds: number): void;
  /** At the screen in the Tidewell, which has its power back, with these steps done as well. */
  power(...more: StepId[]): void;
  /** Tells the screen the right number. */
  tell(): void;
  /** Beside a station of the Rootcellar, in there or out on the island, with these steps done. */
  atStation(station: StationId, ...done: StepId[]): void;
  /** The same in the Sump, with these levers of its board up and the water at this height. */
  atSump(station: StationId, up: LeverId[], water: number, ...done: StepId[]): void;
  /** On the island again. */
  outside(): void;
  /** Draws the world from now on, or no longer. Nothing does in most tests, because it takes long. */
  draw(on: boolean): void;
}
declare const window: Window & Omit<TestWindow, '__game'> & { __game: Game; __stage: Stage; __settings: PhoneSettings; __scenes: Record<SceneName, Scene> };

export interface Screen {
  name: string;
  /** Runs in the page, on a fresh stage. */
  open: (s: Stage) => void;
  /** What this line is there for. The check fails if it has gone before it was looked at. */
  sees?: string;
  /** The same on a screen under 300 px high, where that has to make room. */
  low?: string;
}

const EATING = { kind: 'use', item: 'berries', t: 0.1, dur: 1 };
const LINK = { code: 'WWWWWWWWWWWWWWWWWWWWWWWH', sum: 'x', sent: [], seed: 1, at: 0, tried: 0, failed: null };
/** Where the letters in the plan of each cave are in the game, and one place of each sort of its rooms, lights and hazard. */
const lettersOf = ({ rows }: CavePlan) => Object.fromEntries(rows.flatMap((row, y) => [...row].map((c, x) => [c, [x + CAVE_GROUND.margin + 0.5, y + CAVE_GROUND.margin + 0.5]] as const).filter(([c]) => /[A-Zlr^*@\d]/.test(c)))) as Record<string, [number, number]>;
const IN = Object.fromEntries(Object.entries(CAVES).map(([id, plan]) => [id, lettersOf(plan)])) as Record<CaveId, Record<string, [number, number]>>;
const longest = (all: string[]) => all.reduce((a, b) => (b.length > a.length ? b : a));
/** The longest that the backup has to say: why no copy was made, and why none was found. */
const BACKUP = {
  noCopy: longest((['away', 'busy', 'gone', 'full', 'refused'] as const).map(notCopied)),
  none: longest(Object.entries(FAILED).filter(([f]) => f !== 'newer').map(([, said]) => said)),
  NO_ROOM, NOT_COPYING,
};
/** As long as a name can be. */
const LONGEST = { name: 'Anselm Marchetti' };
/** The one with the most to read. */
const LONG_NOTE = CLUE_IDS.reduce((a, b) => (CLUES[b].note.join('').length > CLUES[a].note.join('').length ? b : a));
const DAY = 480 * TICK_RATE;
/** Everything that somebody can have done. */
const DEEDS = {
  since: 0, beaten: 14, hunted: 23, built: 40, nights: 8, regions: ['coast', 'pinewood', 'fen', 'orchard', 'ridge'], caves: ['tidewell', 'rootcellar', 'sump', 'choir'], read: ['logbook'], opened: ['island rootcellar'], taken: 5 * DAY, out: true,
  first: { built: { kind: 'standingTorch', tick: 500 }, beaten: 9000 }, raids: 3, raided: false, mended: 12, ruins: [LONGEST.name],
};
const consts = { START: TIME.start * TICK_RATE, TAKE_DOWN: TAKE_DOWN.text, SHUT_IN, IN_FOG, BLIND: { type: 'hollow', area: 'tidewell', until: 1e9 }, HEARD_YOU, RADIO_SAID, SEEKS: GOALS_SEEK.find, NOTES: CLUE_IDS, LONG_NOTE, DAY, DEEDS, EATING, LONGEST, LINK, BACKUP, IN, CAVE: IN.tidewell, BREATH: BREATH.every * TICK_RATE };
type Consts = typeof consts;
declare const c: Consts;
declare const middle: (at: { x: number; y: number }) => { x: number; y: number };

/** In play. */
export const HUD_SCREENS: Screen[] = [
  { name: 'at the start', open: (s) => s.g.controls.hint() },
  { name: 'at night', open: (s) => void (s.g.sim.state.tick = 420 * 30) },
  { name: 'rain, and what it does to the needs', open: (s) => (s.g.setWeather('rain'), s.needs(12)), sees: '.sky' },
  { name: 'cold from the rain, with what is said', open: (s) => (s.g.setWeather('rain'), s.needs(20), s.play(1), s.hush(), s.on({ type: 'need', need: 'warmth', level: 1 })), sees: '.need.rained' },
  { name: 'fog on its way', open: (s) => (s.g.setWeather('clear'), s.g.setWeather('fog', true)), sees: '.sky.soon' },
  { name: 'fog', open: (s) => (s.g.setWeather('fog'), s.g.sim.state.tick += 9 * 480 * 30), sees: '.sky' },
  { name: 'joystick out, at a run', open: (s) => s.g.hud.stick.setAttribute('class', 'stick hint on run') },
  { name: 'needs getting low, with what is said', open: (s) => (s.needs(20), s.on(...['thirst', 'warmth', 'hunger'].map((need) => ({ type: 'need', need, level: 1 })))), sees: '.toast' },
  { name: 'needs empty, health low, not saved', open: (s) => (s.needs(0), (s.g.sim.state.player.hp = 12), (s.g.saves.trouble = 'full'), s.on(...['thirst', 'warmth', 'hunger'].map((need) => ({ type: 'need', need, level: 2 })))), sees: '.unsaved' },
  { name: 'no sleep yet, with somebody at the edge of the light', open: (s) => s.on({ type: 'refused', why: 'enemyWaits' }), sees: '.toast' },
  { name: 'the same with a fire that will not last', open: (s) => s.on({ type: 'refused', why: 'fireLow' }), sees: '.toast' },
  { name: 'visitors give up at the fire, and tell the others', open: (s) => s.on({ type: 'keptLeave', id: 900, x: 0, y: 0, told: true }), sees: '.toast' },
  { name: 'the same with needs getting low, and another message', open: (s) => (s.needs(20), s.say('Your bag is full'), s.on({ type: 'keptLeave', id: 900, x: 0, y: 0, told: true })), sees: '.toast' },
  { name: 'the longest messages', open: (s) => s.say('+12 Driftwood', 'Your bag is full', 'Your hide coat keeps you warm'), sees: '.toast' },
  { name: 'three messages beside the quick button', open: (s) => (s.needs(20), s.say('+12 Driftwood', 'Your bag is full', 'Your hide coat keeps you warm')), sees: '.toast' },
  { name: 'no more drinks without a waterskin, and what is left of a pack because of that', open: (s) => (s.pack(['cleanWater', 3]), s.on({ type: 'refused', why: 'noWaterskin' }, { type: 'packBack', x: 0, y: 0, left: 1, took: 1, why: 'noWaterskin' })), sees: '.toast' },
  { name: 'a waterskin that is full', open: (s) => (s.pack(['dirtyWater', 10], ['waterskin', 1]), s.on({ type: 'refused', why: 'enoughWater' })), sees: '.toast' },
  { name: 'eating', open: (s) => void Object.assign(s.g.sim.state.player, { hp: 40, act: c.EATING }) },
  { name: 'just hit, without a flash', open: (s) => s.on({ type: 'playerHurt', x: 0, y: 0, damage: 20 }), sees: '.health.struck' },
  { name: 'something in reach', open: (s) => s.piece('storage') },
  { name: 'something in reach that cannot be done', open: (s) => (s.pack(), s.piece('wall', { done: false, solid: false, put: {} })), sees: '.btn.main.off, .btn.main[data-verb=build]' },
  { name: 'a fire to cook at', open: (s) => (s.pack(['rawMeat', 2]), s.piece('campfire', { hp: 40, burns: s.g.sim.state.tick + 6000 })) },
  { name: 'a bow in hand, with what is left for it', open: (s) => (s.pack(['bow', 1], ['arrow', 24]), (s.g.sim.state.player.weapon = 'bow'), s.foe('circle')), sees: '.btn.main b' },
  { name: 'the last arrow', open: (s) => (s.pack(['bow', 1]), (s.g.sim.state.player.weapon = 'bow'), s.foe('circle'), window.__frames(2), s.on({ type: 'shoot', x: 0, y: 0, left: 0 })), sees: '.toast' },
  { name: 'a decoy at the quick button, and one that somebody goes to look at', open: (s) => (s.pack(['decoy', 3]), (s.g.sim.state.player.quick = 'decoy'), s.g.sim.state.decoys.push({ id: 5, area: 'island', x: 75, y: 110, from: { x: 72, y: 110 }, air: 0, left: 12, blows: 3, told: true }), s.on({ type: 'keptLured', id: 1, x: 75, y: 110 }, { type: 'fooled' }, { type: 'unmoved' })), sees: '.btn.quick b' },
  { name: 'a blow is coming', open: (s) => s.foe('strike'), sees: '.btn.dodge.now' },
  { name: 'a blow that only a dodge avoids', open: (s) => s.foe('sweep', { type: 'breaker' }), sees: '.btn.dodge.must' },
  { name: 'too tired to dodge', open: (s) => (s.foe('strike'), (s.g.sim.state.player.stamina = 0)), sees: '.btn.dodge' },
  { name: 'open for a blow, with its health', open: (s) => (s.foe('recover'), s.on({ type: 'keptHit', id: 77, x: 0, y: 0, dx: 1, dy: 0, damage: 20, dead: false })), sees: '.foe' },
  { name: 'placing', open: (s) => s.g.placing.start(s.g.sim, 'shelter'), sees: '.tag' },
  { name: 'placing where it cannot stand', open: (s) => (s.piece('storage'), s.g.placing.start(s.g.sim, 'gate')), sees: '.tag.bad' },
  { name: 'placing a gate that goes by the wall beside it, and a tap on Turn', open: (s) => (s.piece('wall', { x: Math.floor(s.g.sim.state.player.x) + 2 }), s.g.placing.start(s.g.sim, 'gate'), (s.g.placing.settle = 0), s.g.placing.turn(s.g.sim)), sees: '.btn.turn-piece.off' },
  { name: 'just placed', open: (s) => (s.g.placing.start(s.g.sim, 'wall'), (s.g.placing.laid = { ...s.g.placing.spot! }), s.g.placing.aim(s.g.sim)) },
  { name: 'taking down, nothing near', open: (s) => s.g.placing.start(s.g.sim, 'clear'), sees: '.tag' },
  { name: 'taking down a full box', open: (s) => (s.piece('storage'), s.g.placing.start(s.g.sim, 'clear'), (s.g.placing.progress = 0.4)), sees: '.tag.away' },
  { name: 'taking down, let go too soon', open: (s) => (s.piece('wall'), s.g.placing.start(s.g.sim, 'clear'), (s.g.placing.hasty = true)) },
  { name: 'moving, a box to pick up', open: (s) => (s.piece('storage'), s.hearth(), s.g.placing.start(s.g.sim, 'move')), sees: '[data-placing=move] .btn.place:not(.off)' },
  { name: 'moving, what cannot be moved', open: (s) => (s.piece('stoneWall'), s.g.placing.start(s.g.sim, 'move')), sees: '.tag.bad' },
  { name: 'moving, a box of a ruin', open: (s) => (s.piece('storage', { ruin: 1 }), s.hearth(), s.g.placing.start(s.g.sim, 'move')), sees: '.tag.bad' },
  { name: 'moving, one that has not left its place', open: (s) => (s.piece('collector'), s.hearth(), s.g.placing.start(s.g.sim, 'move'), (s.g.placing.lifted = 900), (s.g.placing.rot = 1), s.g.placing.aim(s.g.sim)), sees: '[data-placing=plan] .btn.place.done' },
  { name: 'moving, to a free place', open: (s) => (s.piece('collector', { y: Math.floor(s.g.sim.state.player.y) + 2 }), s.hearth(), s.g.placing.start(s.g.sim, 'move'), (s.g.placing.lifted = 900), s.g.placing.aim(s.g.sim)), sees: '[data-placing=plan] .btn.place:not(.off)' },
  { name: 'moving, while one of them is at work on the base', open: (s) => (s.piece('storage'), s.hearth(), s.foe('wreck', { x: s.g.sim.state.player.x + 7, prey: 900 }), s.g.placing.start(s.g.sim, 'move')), sees: '.tag.bad' },
  { name: 'moved', open: (s) => (s.piece('collector'), s.hearth(), s.g.placing.start(s.g.sim, 'move'), (s.g.placing.moved = 900)), sees: '.tag' },
  { name: 'a region', open: (s) => ((s.g.sim.state.known.region = 'orchard'), s.on({ type: 'region', region: 'orchard' })), sees: '.banner' },
  { name: 'the place with the longest name', open: (s) => (Object.assign(s.g.sim.state.player, { x: 122, y: 178, prevX: 122, prevY: 178 }), s.on({ type: 'found', place: 'wreck', x: 0, y: 0 })), sees: '.banner' },
  { name: 'a part comes onto the ring, and another is fitted', open: (s) => ((s.g.sim.state.parts = { handle: 'held', coat: 'held', wheel: 'held', breaker: 'fitted' }), s.on({ type: 'part', part: 'breaker', to: 'fitted' })), sees: '.ring .gone' },
  // The name of whoever plays stands there at the start of a game, and over the first of the parts that of the place they are in.
  { name: 'the longest name of a place, and a part comes onto the ring', open: (s) => (Object.assign(s.g.sim.state.player, { x: 122, y: 178, prevX: 122, prevY: 178 }), s.g.banner.clear(), s.on({ type: 'found', place: 'wreck', x: 0, y: 0 }), (s.g.sim.state.parts = { handle: 'held', breaker: 'held', wheel: 'held', coat: 'held', crystal: 'held' }), s.on({ type: 'part', part: 'breaker', to: 'held' })), sees: '.ring .news' },
  { name: 'marks', open: (s) => (['call', 'threat', 'sign'] as const).forEach((look, i) => s.g.hud.cue(Math.cos(i * 2), Math.sin(i * 2), look, 1e6)), sees: '.cues i' },
  { name: 'marks of animals', open: (s) => (['beast', 'alarm', 'bird'] as const).forEach((look, i) => s.g.hud.cue(Math.cos(i * 2), Math.sin(i * 2), look, 1e6)), sees: '.cues i' },
  { name: 'the first time that the signal is heard', open: (s) => s.on({ type: 'signal', x: 400, y: 20, first: true }), sees: '.cues i[data-look=beacon]' },
  { name: 'a line of the warning at the mast', open: (s) => s.on({ type: 'warning', x: s.g.sim.state.player.x + 20, y: s.g.sim.state.player.y - 4, line: 0 }), sees: '.cues i[data-look=voice]' },
  { name: 'the signal, and what is said about it', open: (s) => s.on({ type: 'signal', x: -300, y: 110, first: true }), sees: '.toast' },
  { name: 'the signal, and what is said about it to whoever looks for the modulator', open: (s) => s.g.hud.onEvents([{ type: 'signal', x: -300, y: 110, first: true }], c.SEEKS), sees: '.toast.once' },
  { name: 'the signal explained, with what is said about the radio', open: (s) => (s.g.hud.toast(c.RADIO_SAID.scout, true), s.on({ type: 'signal', x: 400, y: 20, first: true })), sees: '.toast.once' },
  { name: 'glows and the trace of the radio', open: (s) => (s.g.wire.show('ticks'), s.g.glow.root.querySelector<HTMLElement>('.beacon')!.style.setProperty('opacity', '0.7'), s.g.gathering.root.querySelector<HTMLElement>('.gathering')!.style.setProperty('opacity', '0.8')), sees: '.wire .trace' },
  { name: 'the radio of two sets, over the name of a place', open: (s) => (s.g.wire.show('answer'), Object.assign(s.g.sim.state.player, { x: 122, y: 178, prevX: 122, prevY: 178 }), s.on({ type: 'found', place: 'wreck', x: 0, y: 0 })), sees: '.wire .trace' },
  { name: 'the radio of a whole crowd, and words about a piece', open: (s) => (s.g.wire.show('crowd'), s.g.placing.start(s.g.sim, 'shelter')), sees: '.wire .trace' },
  ...(Object.keys(RADIO_SAID) as RadioWord[]).map((word) => ({ name: `what is said about the radio: ${word}`, open: new Function('s', `s.g.wire.show('ticks'), s.g.hud.toast(c.RADIO_SAID.${word}, true)`) as Screen['open'], sees: '.toast.radio' })),
  // Each of them, because the longest words are not always those that take the most lines.
  ...(Object.keys(RADIO_SAID) as RadioWord[]).map((word) => ({ name: `what is said about the radio, with other messages: ${word}`, open: new Function('s', `s.needs(20), s.say('+12 Driftwood', 'Your bag is full'), s.g.hud.toast(c.RADIO_SAID.${word}, true)`) as Screen['open'], sees: '.toast.radio' })),
  { name: 'a journal in reach', open: (s) => s.fell(), sees: '.btn.main[data-verb=read]' },
  { name: 'the journal at a grave marker', open: (s) => s.fell({ left: 'grave' }), sees: '.btn.main[data-verb=read]' },
  { name: 'coming to a ruin', open: (s) => (s.fell(), s.on({ type: 'ruin', nth: 1, name: c.LONGEST.name, x: 0, y: 0 })), sees: '.toast' },
  { name: 'a wall of a ruin', open: (s) => (s.pack(['wood', 9]), s.piece('wall', { ruin: 1 })), sees: '.btn.main[data-verb=repair]:not(.off)' },
  { name: 'a wall of a ruin, and nothing to mend it with', open: (s) => (s.pack(), s.piece('stoneWall', { ruin: 1 }), s.play(2, true), s.play(1)), sees: '.btn.main[data-verb=repair].off' },
  { name: 'a box in a ruin', open: (s) => (s.pack(['wood', 9]), s.piece('storage', { ruin: 1 })), sees: '.btn.main[data-verb=store]' },
  { name: 'a piece of a ruin is whole again', open: (s) => (s.piece('dryingRack', { hp: 1e6, hung: [] }), s.on({ type: 'reclaimed', id: 900, kind: 'dryingRack', x: 0, y: 0 })), sees: '.toast' },
  { name: 'taking down a piece of a ruin', open: (s) => (s.piece('stoneWall', { ruin: 1 }), s.g.placing.start(s.g.sim, 'clear'), (s.g.placing.progress = 0.4)), sees: '.tag' },
  { name: 'placing where somebody rests', open: (s) => (s.g.placing.start(s.g.sim, 'wall'), s.fell({ journal: { area: 'island', ...middle(s.g.placing.spot!), read: true } }), s.g.placing.aim(s.g.sim)), sees: '.tag.bad' },
  { name: 'going to sleep', open: (s) => void (s.g.shade = 0.9) },
  // What a new player can do next, each as it comes, and then where there is least room for it.
  ...(Object.keys(PROMPTS) as PromptId[]).map((id) => ({ name: `first steps: ${id}`, open: new Function('s', `s.g.controls.hint(), ${PROMPTS[id].points === 'place' ? "s.g.placing.start(s.g.sim, 'campfire'), s.g.placing.settle = 0, " : ''}s.ask('${id}')`) as Screen['open'], sees: '.prompt' })),
  { name: 'first steps, with needs getting low and a message', open: (s) => (s.pack(), s.needs(20), s.ask('build'), s.say('+12 Driftwood')), sees: '.prompt' },
  { name: 'first steps, with more messages than there is room for', open: (s) => (s.needs(20), s.ask('find'), s.say('+12 Driftwood', 'Your bag is full', 'Your hide coat keeps you warm')), sees: '.toast' },
  { name: 'first steps, beside the words about a place', open: (s) => (s.g.placing.start(s.g.sim, 'campfire'), (s.g.placing.settle = 0), s.piece('campfire', { x: s.g.placing.spot!.x, y: s.g.placing.spot!.y }), s.g.placing.aim(s.g.sim), s.ask('free')), sees: '.tag' },
  { name: 'what fog does', open: (s) => (s.g.setWeather('fog'), s.g.hud.toast(c.IN_FOG, false, 5000)), sees: '.toast.once' },
  { name: 'that pieces can come down again', open: (s) => s.g.hud.toast(c.TAKE_DOWN, false, 5000), sees: '.toast.once' },
  { name: 'that taking something down leads out, with somebody outside', open: (s) => (s.foe('circle'), s.g.hud.toast(c.SHUT_IN, false, 5000)), sees: '.toast.once' },
];

/** In play too: at the mouths of the caves and in them. Each barrier with what opens it, without it and half way through it, each hazard with its words and its mark, and for every cave its name, what lies there and a clue. */
export const CAVE_SCREENS: Screen[] = [
  { name: 'the way into a cave', open: (s) => s.mouth('tidewell'), sees: '.btn.main[data-verb=enter]:not(.off)' },
  { name: 'a cave that is barred, and why', open: (s) => (s.mouth('rootcellar'), s.play(2, true)), sees: '.toast' },
  { name: 'growth that cannot be cut', open: (s) => s.mouth('rootcellar'), sees: '.btn.main.off[data-verb=cut]' },
  { name: 'growth that can be cut', open: (s) => (s.pack(['machete', 1]), s.mouth('rootcellar')), sees: '.btn.main[data-verb=cut]:not(.off)' },
  { name: 'growth, being cut', open: (s) => (s.pack(['machete', 1]), s.mouth('rootcellar'), s.play(40, true)), sees: '.btn.main[data-verb=cut]:not(.off)' },
  { name: 'rubble that cannot be broken', open: (s) => s.mouth('sump'), sees: '.btn.main.off[data-verb=break]' },
  { name: 'rubble that cannot be broken, and why', open: (s) => (s.mouth('sump'), s.play(2, true)), sees: '.toast' },
  { name: 'rubble that can be broken', open: (s) => (s.pack(['steelPick', 1]), s.mouth('sump')), sees: '.btn.main[data-verb=break]:not(.off)' },
  { name: 'rubble, being broken', open: (s) => (s.pack(['steelPick', 1]), s.mouth('sump'), s.play(50, true)), sees: '.btn.main[data-verb=break]:not(.off)' },
  { name: 'a mouth that has been cleared', open: (s) => (s.pack(['machete', 1]), s.mouth('rootcellar'), s.play(200, true), s.play(1)), sees: '.btn.main[data-verb=enter]:not(.off)' },
  { name: 'a cave that is barred by its air, which says nothing', open: (s) => s.mouth('choir'), sees: '.btn.main[data-verb=enter]:not(.off)' },
  { name: 'driven back out by that air', open: (s) => (s.mouth('choir'), s.play(9, true)), sees: '.health.struck, .hurt:not([style*="opacity: 0;"])' },
  { name: 'at that air, with their pack behind it', open: (s) => (s.mouth('choir'), s.lost(1, 1), Object.assign(s.g.sim.state.packs[0]!, { area: 'choir' }), s.hush(), (s.g.sim.told = {}), s.play(3)), sees: '.toast' },
  { name: 'at the mouth with the air, and the mask goes on', open: (s) => (s.pack(['filterMask', 1]), s.mouth('choir'), s.hush(), s.masked()), sees: '.toast' },
  { name: 'spores in a gap, without the mask', open: (s) => s.cave('S', 'sump'), sees: '.btn.main[data-verb=pass]:not(.off)' },
  { name: 'driven back from spores in a gap', open: (s) => (s.cave('S', 'sump'), s.play(9, true)), sees: '.health.struck, .hurt:not([style*="opacity: 0;"])' },
  { name: 'spores in a gap, with the mask', open: (s) => (s.cave('S', 'sump'), s.g.sim.state.player.pack.push({ item: 'filterMask', n: 1 }), s.play(3)), sees: '.toast' },
  { name: 'growth in a gap, without the machete', open: (s) => (s.cave('G', 'rootcellar'), s.play(2, true)), sees: '.btn.main.off[data-verb=cut]' },
  { name: 'rubble in a gap, being broken', open: (s) => (s.cave('R', 'rootcellar'), s.g.sim.state.player.pack.push({ item: 'steelPick', n: 1 }), s.play(40, true)), sees: '.btn.main[data-verb=break]:not(.off)' },

  { name: 'in a dark cave, its name, and the way out', open: (s) => s.cave(), sees: '.banner' },
  { name: 'in the Rootcellar', open: (s) => s.cave('', 'rootcellar'), sees: '.banner' },
  { name: 'in the Sump', open: (s) => s.cave('', 'sump'), sees: '.banner' },
  { name: 'in the Choir', open: (s) => s.cave('', 'choir'), sees: '.banner' },
  { name: 'the way out of a cave', open: (s) => (s.cave(), s.g.banner.clear()), sees: '.btn.main[data-verb=enter]' },
  { name: 'out of a cave, where the pack still lies', open: (s) => (s.cave(), s.lost(1, 1), s.play(20, true), s.play(1)), sees: '.toast' },
  { name: 'out of a cave, where the bag of somebody else still lies', open: (s) => (s.cave(), s.lost(1, 1, c.LONGEST.name), s.play(20, true), s.play(1)), sees: '.toast' },

  { name: 'dry roots', open: (s) => (s.cave('r', 'rootcellar'), s.play(7)), sees: '.toast' },
  { name: 'dry roots crack, and one of the Hollow comes', open: (s) => (s.cave('r', 'rootcellar'), s.foe('strike', { type: 'hollow', area: 'rootcellar' }), s.on({ type: 'crack', x: s.g.sim.state.player.x, y: s.g.sim.state.player.y })), sees: '.btn.dodge.now' },
  { name: 'ice-cold water', open: (s) => (s.cave('^', 'sump'), s.play(7)), sees: '.toast' },
  { name: 'ice-cold water, for too long', open: (s) => (s.cave('^', 'sump'), s.play(7), (s.g.sim.state.player.needs.warmth = 25.2), s.play(20)), sees: '.need[data-need=warmth][data-level="1"]' },
  { name: 'the root that breathes, and the mask', open: (s) => (s.cave('*', 'choir'), s.play(7)), sees: '.toast' },
  { name: 'the root draws breath, somewhere out of sight', open: (s) => (s.cave('*', 'choir'), s.breath(0), s.g.hud.marks.clear(), s.on({ type: 'swell', x: s.g.sim.state.player.x + 13, y: s.g.sim.state.player.y - 9 })), sees: '.cues i' },
  { name: 'hit by the spores', open: (s) => (s.cave('*', 'choir'), s.breath(2), s.play(3)), sees: '.health.struck, .hurt:not([style*="opacity: 0;"])' },

  { name: 'something to look at in a cave', open: (s) => s.cave('B'), sees: '.btn.main[data-verb=look]' },
  { name: 'what is looked at', open: (s) => (s.cave('B'), s.play(2, true), s.play(1)), sees: '.paper' },
  { name: 'something to look at in the Rootcellar', open: (s) => s.cave('A', 'rootcellar'), sees: '.btn.main[data-verb=look]' },
  { name: 'what is looked at in the Rootcellar', open: (s) => (s.cave('A', 'rootcellar'), s.hush(), s.play(2, true), s.play(1)), sees: '.paper' },
  { name: 'something to look at in the Sump', open: (s) => s.cave('E', 'sump'), sees: '.btn.main[data-verb=look]' },
  { name: 'what is looked at in the Sump', open: (s) => (s.cave('E', 'sump'), s.hush(), s.play(2, true), s.play(1)), sees: '.paper' },
  { name: 'something to look at in the Choir', open: (s) => s.cave('C', 'choir'), sees: '.btn.main[data-verb=look]' },
  { name: 'what is looked at in the Choir', open: (s) => (s.cave('C', 'choir'), s.hush(), s.play(2, true), s.play(1)), sees: '.paper' },

  { name: 'Vale, who would talk', open: (s) => s.cave('V', 'choir'), sees: '.btn.main[data-verb=talk]' },
  { name: 'a relay that could be started', open: (s) => (s.cave('K', 'choir'), s.dark(), s.play(1)), sees: '.btn.main[data-verb=start]' },
  { name: 'the Warden, open', open: (s) => (s.cave('K', 'choir'), s.foe('recover', { type: 'warden', area: 'choir' })), sees: '.btn.main.now' },
  { name: 'only bark', open: (s) => (s.cave('K', 'choir'), s.hush(), s.on(...[1, 2, 3].map(() => ({ type: 'keptHit', bark: true, id: 1, x: 0, y: 0, dx: 1, dy: 0, damage: 1, dead: false })))), sees: '.toast' },
  // One for each phase that he goes on to.
  ...[1, 2, 3, 4].map((to) => ({ name: `the Warden goes on to phase ${to}`, open: new Function('s', `s.cave('K', 'choir'); s.hush(); s.on({ type: 'wardenTurn', to: ${to}, id: 1, x: 0, y: 0 })`) as Screen['open'], sees: '.toast' })),
  { name: 'the door of the cell', open: (s) => s.cave('D'), sees: '.btn.main[data-verb=force]' },
  { name: 'a pack that was lost', open: (s) => (s.cave('P'), s.lost(...(c.CAVE.P as [number, number]))), sees: '.btn.main[data-verb=recover][aria-label="Take your pack"]' },
  { name: 'the bag of somebody else', open: (s) => (s.cave('P'), s.lost(...(c.CAVE.P as [number, number]), c.LONGEST.name)), sees: '.btn.main[data-verb=recover][aria-label="Take the bag"]' },
  { name: 'what is left of a pack', open: (s) => (s.cave('P'), s.lost(...(c.CAVE.P as [number, number]), undefined, { opened: true })), sees: '.btn.main[data-verb=recover][aria-label="Take what is left"]' },
  { name: 'what is left of a pack, with a full bag', open: (s) => (s.full(), s.cave('P'), s.lost(...(c.CAVE.P as [number, number]), undefined, { opened: true, pack: [{ item: 'stone', n: 2 }] })), sees: '.btn.main[data-verb=recover][aria-label="Open what is left"]' },
  { name: 'the bag of somebody else, with a full bag', open: (s) => (s.full(), s.cave('P'), s.lost(...(c.CAVE.P as [number, number]), c.LONGEST.name, { pack: Array.from({ length: 12 }, () => ({ item: 'stone', n: 30 })) })), sees: '.tag' },
  { name: 'most of a pack taken, but not all of the drinks', open: (s) => s.on({ type: 'packBack', x: 0, y: 0, took: 14, left: 12, why: 'enoughWater' }), sees: '.toast' },
  { name: 'what was in the bag of somebody else', open: (s) => (s.cave('P'), s.lost(...(c.CAVE.P as [number, number]), c.LONGEST.name), s.hush(), s.play(8, true), s.play(1)), sees: '.toast' },
  { name: 'the journal of somebody who fell in a cave', open: (s) => (s.cave('B'), s.fell()), sees: '.btn.main[data-verb=read]' },
  { name: 'key gear is found', open: (s) => (s.cave('M'), s.cave('T'), s.play(3)), sees: '.toast' },
  { name: 'the steel pick is found', open: (s) => (s.cave('', 'rootcellar'), s.hush(), s.cave('M', 'rootcellar'), s.play(3)), sees: '.toast' },
  { name: 'the filter mask is found, and the spores are not far', open: (s) => (s.atSump('sumpCase', ['lamps', 'mast'], -1.5, 'sumpWire', 'sumpMast', 'sumpPump', 'sumpHalf', 'sumpWheel', 'sumpFit', 'sumpShut', 'sumpDry', 'sumpShift'), s.play(3, true), s.cave('S', 'sump'), s.play(2)), sees: '.toast' },
  { name: 'the modulator is found', open: (s) => (s.cave('', 'sump'), s.hush(), s.cave('N', 'sump'), s.play(3)), sees: '.toast' },
  { name: 'somebody in a black room is heard', open: (s) => (s.cave(), s.foe('charge', { type: 'hollow', area: 'tidewell', x: c.CAVE.X![0], y: c.CAVE.X![1] - 9 }), s.on({ type: 'keptCharge', id: 77, x: c.CAVE.X![0], y: c.CAVE.X![1] - 9 })), sees: '.cues i' },
  { name: 'one of the blind is near: up to where the stick is quiet', open: (s) => (s.cave('2'), s.foe('listen', c.BLIND), s.play(2)), sees: '.stick.hush.hint b' },
  { name: 'one of the blind is near, joystick out', open: (s) => (s.cave('2'), s.foe('listen', c.BLIND), s.g.hud.stick.setAttribute('class', 'stick on'), s.play(2)), sees: '.stick.hush.on b' },
  { name: 'one of the blind has heard the player', open: (s) => (s.cave('2'), s.foe('listen', c.BLIND), s.play(2), s.hush(), s.g.hud.heard(c.HEARD_YOU)), sees: '.toast.ear' },
  { name: 'one of the blind has heard the player, among other messages', open: (s) => (s.cave('2'), s.foe('listen', c.BLIND), s.needs(20), s.play(2), s.hush(), s.g.hud.heard(c.HEARD_YOU), s.say('+12 Driftwood', 'Your bag is full')), sees: '.toast.ear' },
  { name: 'placing under the ground', open: (s) => (s.cave(), s.g.placing.start(s.g.sim, 'campfire')), sees: '.tag.bad' },
];

/** With the bag or a box open. */
export const MENU_SCREENS: Screen[] = [
  { name: 'bag', open: (s) => s.bag('bag') },
  { name: 'bag, empty', open: (s) => (s.pack(), s.needs(12), s.bag('bag')) },
  { name: 'bag, over a line about the radio that is still to be read', open: (s) => (s.g.hud.toast(c.RADIO_SAID.what, true), s.bag('bag')) },
  { name: 'bag, while the signal is explained', open: (s) => (s.on({ type: 'signal', x: 400, y: 20, first: true }), s.bag('bag')) },
  { name: 'bag, food', open: (s) => s.bag('bag', '[data-item=stew]') },
  { name: 'bag, what hurts', open: (s) => s.bag('bag', '[data-item=dirtyWater]') },
  { name: 'bag, a weapon', open: (s) => (s.bag('bag', '[data-item=bow]'), s.tap('.menu [data-do=equip]')) },
  { name: 'bag, too wet for a torch', open: (s) => (s.pack(['torch', 1]), s.g.setWeather('rain'), (s.g.sim.state.player.soaked = 1e6), s.bag('bag', '[data-item=torch]'), s.tap('.menu [data-do=equip]')), sees: '.caption.not' },
  { name: 'bag, key gear that stays with the player', open: (s) => (s.pack(['machete', 1], ['lantern', 1]), s.bag('bag', '[data-item=machete]')) },
  { name: 'bag, on the quick button', open: (s) => (s.bag('bag', '[data-item=berries]'), s.tap('.menu [data-do=quick]')) },
  { name: 'bag, half burned, and what is only carried', open: (s) => (s.pack(['torch', 1], ['satchel', 1]), (s.g.sim.state.player.pack[0]!.wear = 60), s.bag('bag', '[data-item=satchel]')) },
  { name: 'bag, a decoy', open: (s) => (s.pack(['decoy', 2]), s.bag('bag', '[data-item=decoy]')) },
  { name: 'bag, a drink with the waterskin', open: (s) => (s.pack(['cleanWater', 2], ['waterskin', 1]), s.bag('bag', '[data-item=cleanWater]')) },
  { name: 'bag, a drink without the waterskin', open: (s) => (s.pack(['dirtyWater', 1], ['cleanWater', 1], ['herbTea', 1]), s.bag('bag', '[data-item=dirtyWater]')), sees: '.tile b.of' },
  { name: 'bag, as many drinks as there can be', open: (s) => (s.pack(['dirtyWater', 10], ['cleanWater', 10], ['herbTea', 10], ['waterskin', 1], ['satchel', 1], ['wood', 30]), s.bag('bag', '[data-item=herbTea]')), sees: '.tile b.of' },
  { name: 'bag, the waterskin with more than fits without it', open: (s) => (s.pack(['cleanWater', 10], ['waterskin', 1]), s.bag('bag', '[data-item=waterskin]')) },
  { name: 'bag, the waterskin thrown away', open: (s) => (s.pack(['cleanWater', 10], ['waterskin', 1]), s.bag('bag', '[data-item=waterskin]'), s.tap('.menu [data-do=drop]'), s.tap('.menu [data-item=cleanWater]')), sees: '.caption.said' },
  { name: 'craft', open: (s) => s.bag('craft', '[data-recipe=rope]') },
  { name: 'craft, made', open: (s) => (s.bag('craft', '[data-recipe=rope]'), s.tap('.menu [data-do=make]'), s.tap('[data-tab=bag]')) },
  { name: 'craft, refused', open: (s) => (s.pack(['wood', 1]), s.bag('craft', '[data-recipe=stoneAxe]'), s.tap('.menu [data-do=make]')) },
  { name: 'cooking at a fire', open: (s) => (s.pack(['rawMeat', 2], ['wood', 3]), s.piece('campfire', { hp: 40, burns: s.g.sim.state.tick + 6000 }), s.on({ type: 'openCook', id: 900, recipe: 'cookedMeat' }), window.__frames(2)) },
  { name: 'cooking at a fire that needs no wood', open: (s) => (s.pack(['rawMeat', 2]), s.piece('campfire', { hp: 40, burns: s.g.sim.state.tick + 6000 }), s.on({ type: 'openCook', id: 900, recipe: 'cookedMeat' }), s.tap('.menu [data-do=feed]')) },
  { name: 'blueprints', open: (s) => (s.piece('wall'), s.bag('build')) },
  { name: 'blueprints, with something that can be moved', open: (s) => (s.pack(['wood', 1]), s.piece('storage', { done: false, solid: false, put: {} }), s.bag('build')), sees: '[data-do=move]' },
  { name: 'blueprints, with pieces marked out', open: (s) => (s.pack(['wood', 1]), s.piece('wall', { done: false, solid: false, put: {} }), s.bag('build')) },
  { name: 'map', open: (s) => s.bag('map', '.pin.cave') },
  { name: 'map, a cave that is barred', open: (s) => s.bag('map', '.pin[data-place=sump]') },
  { name: 'map, somebody who has died, and their bag', open: (s) => (s.fell({ bag: true, journal: { read: true } }), s.bag('map', '.pin.rest')), sees: '.pin.rest[aria-pressed=true]' },
  { name: 'map, somebody who has died in a cave, straight from the journal', open: (s) => (s.fell({ area: 'rootcellar', x: 20, y: 20, region: null, journal: { read: true } }), s.g.read(1), s.tap('[data-act=map]')), sees: '.pin.rest[aria-pressed=true]' },
  { name: 'map, in a cave', open: (s) => (s.cave(), s.bag('map')) },
  { name: 'journal, before there is anything in it', open: (s) => s.bag('journal'), sees: '.notes .none' },
  { name: 'journal, and something new in it', open: (s) => ((s.g.sim.state.known.clues = ['marks', 'storeBook', 'pumpLog']), (s.g.sim.state.story.noted = 1), s.bag('journal')), sees: '.entry i' },
  { name: 'journal, full, and what lies in somebody else’s bag', open: (s) => ((s.g.sim.state.known.clues = [...c.NOTES]), (s.g.sim.state.story.noted = 15), s.cave(), s.g.sim.state.packs.push({ id: 901, area: 'island', x: 90, y: 90, pack: [{ item: 'filterMask', n: 1 }], weapon: null, quick: null }), s.bag('journal')), sees: '.goal' },
  { name: 'journal, where reading the goal brings the signal again', open: (s) => ((s.g.sim.state.difficulty = 'hard'), s.bag('journal')), sees: '.again' },
  { name: 'journal, a cave that has been begun, where reading the goal brings the signal again', open: (s) => ((s.g.sim.state.difficulty = 'normal'), s.power('tideAsk'), (s.g.sim.state.puzzles.tidewell!.noted = 0b110101011), (s.g.sim.state.puzzles.tidewell!.idle = 999), s.outside(), Object.assign(s.g.sim.state.player, s.g.sim.area.spawn), s.bag('journal')), sees: '.again' },
  { name: 'journal, further down', open: (s) => ((s.g.sim.state.known.clues = [...c.NOTES]), (s.g.sim.state.story.noted = 13), s.bag('journal'), (document.querySelector('.notes')!.scrollTop = 1e4)), sees: '.entry i' },
  { name: 'something new in the bag, seen from another page of it', open: (s) => (s.bag('bag'), s.tap('.menu [data-do=close]'), s.g.sim.state.known.clues.push('marks'), s.bag('bag')), sees: '.news' },
  { name: 'box, damaged', open: (s) => (s.piece('storage'), s.on({ type: 'openBox', id: 900 })) },
  { name: 'box, damaged, nothing to mend it with', open: (s) => (s.pack(), s.piece('storage'), s.on({ type: 'openBox', id: 900 }), s.tap('.menu [data-do=mend]')) },
  { name: 'box, full', open: (s) => (s.piece('storage'), s.on({ type: 'openBox', id: 900 }), s.tap('[data-side=bag] button.tile')) },
  { name: 'box in a ruin, and nothing to mend it with', open: (s) => (s.pack(), s.piece('storage', { ruin: 1, box: [{ item: 'wood', n: 3 }] }), s.on({ type: 'openBox', id: 900 })) },
  { name: 'box in a ruin, which takes nothing', open: (s) => (s.pack(['wood', 9]), s.piece('storage', { ruin: 1, box: [{ item: 'wood', n: 3 }] }), s.on({ type: 'openBox', id: 900 }), s.tap('[data-side=bag] button.tile')), sees: '.hold.box p.why' },
  { name: 'box in a ruin that has just been made whole', open: (s) => (s.pack(['wood', 9]), s.piece('storage', { ruin: 1, hp: 99, box: [{ item: 'wood', n: 3 }] }), s.on({ type: 'openBox', id: 900 }), s.tap('.menu [data-do=mend]')), sees: '.hold.box p.said' },
  { name: 'box, a drink that does not fit', open: (s) => (s.pack(['cleanWater', 3]), s.piece('storage', { box: [{ item: 'herbTea', n: 10 }] }), s.on({ type: 'openBox', id: 900 }), s.tap('[data-side=box] button.tile')), sees: '.hold.bag p.why' },
  { name: 'box, the waterskin put into it', open: (s) => (s.pack(['waterskin', 1], ['cleanWater', 10]), s.piece('storage', { box: [] }), s.on({ type: 'openBox', id: 900 }), s.tap('[data-side=bag] button.tile')), sees: '.hold.bag p.why' },
  { name: 'what is left of a pack, on its page', open: (s) => (s.full(), s.cave('P'), s.lost(...(c.CAVE.P as [number, number]), undefined, { opened: true, pack: [{ item: 'stone', n: 2 }] }), s.on({ type: 'openPack', id: 901 }), s.tap('[data-side=box] button.tile')), sees: '.menu.chest.pack .hold.bag p.why' },
  { name: 'the bag of somebody else, on its page, after something was put down', open: (s) => (s.full(), s.cave('P'), s.lost(...(c.CAVE.P as [number, number]), c.LONGEST.name, { pack: Array.from({ length: 23 }, () => ({ item: 'stone', n: 30 })) }), s.on({ type: 'openPack', id: 901 }), s.tap('[data-side=bag] button.tile')), sees: '.menu.chest.pack .hold.box p.said' },
  { name: 'a pack that takes no more, on its page', open: (s) => (s.pack(['wood', 9]), s.cave('P'), s.lost(...(c.CAVE.P as [number, number]), c.LONGEST.name, { pack: Array.from({ length: 23 }, () => ({ item: 'stone', n: 30 })) }), s.on({ type: 'openPack', id: 901 }), s.tap('[data-side=bag] button.tile')), sees: '.menu.chest.pack .hold.box p.why' },
  { name: 'the last thing out of a pack', open: (s) => (s.cave('P'), s.lost(...(c.CAVE.P as [number, number])), s.on({ type: 'openPack', id: 901 }), s.tap('[data-side=box] button.tile')), sees: '.menu.chest.pack .hold.box p.said' },
  { name: 'box after a theft', open: (s) => (s.piece('storage', { hp: 100, box: [] }), s.on({ type: 'openBox', id: 900, taken: { item: 'cookedMeat', n: 5 } }), s.tap('[data-side=bag] button.tile')) },
  { name: 'first steps in the bag, to craft', open: (s) => ((s.g.steps.inBag = () => 'craft'), s.bag('bag')), sees: '[data-tab=craft]' },
  { name: 'first steps in the bag, to make', open: (s) => ((s.g.steps.inBag = () => 'craft'), s.bag('craft')), sees: '[data-do=make]' },
  { name: 'first steps in the bag, to build', open: (s) => ((s.g.steps.inBag = () => 'build'), s.bag('bag')), sees: '[data-tab=build]' },
  { name: 'first steps in the bag, to a campfire', open: (s) => ((s.g.steps.inBag = () => 'build'), s.bag('build')), sees: '[data-plan=campfire]' },
];

/** Full-screen pages. */
export const PAGE_SCREENS: Screen[] = [
  { name: 'title', open: (s) => s.g.showTitle() },
  { name: 'a note that was found, the longest', open: (s) => s.on({ type: 'looked', clue: c.LONG_NOTE, first: true, x: 0, y: 0 }), sees: '.paper' },
  // Each of her pages, because the longest is not the only one that can be cut off.
  ...TALK_IDS.flatMap((id) => TALKS[id].map((_, i) => ({ name: `Vale talks: ${id} ${i + 1}`, open: new Function('s', `s.on({ type: 'talk', talk: '${id}', x: 0, y: 0 }); for (let i = 0; i < ${i}; i++) s.tap('[data-act=on]')`) as Screen['open'], sees: '.voice' }))),
  { name: 'a note from the journal, on stone', open: (s) => ((s.g.sim.state.known.clues = ['nameRows']), s.bag('journal', '[data-clue=nameRows]')), sees: '.paper.stone' },
  { name: 'title, looking for a game', open: (s) => s.g.showTitle(true) },
  { name: 'title, tapped before the game is ready', open: (s) => (s.g.showTitle(), Object.defineProperty(s.g, 'startable', { value: false, configurable: true }), s.tap('.title [data-act=play]')), sees: '.go.busy' },
  { name: 'how hard a new game should be', open: (s) => s.g.ask(() => {}, () => {}), sees: '.level em' },
  { name: 'how hard a new game should be, asked again', open: (s) => (localStorage.setItem('still-transmitting/opening', '1'), s.g.ask(() => {}, () => {})), sees: '.level' },
  { name: 'how hard a new game should be, tapped before the game is ready', open: (s) => (Object.defineProperty(s.g, 'startable', { value: false, configurable: true }), s.g.ask(() => {}, () => {}), s.tap('[data-act=normal]')), sees: '.level.busy' },
  { name: 'title, damaged game', open: (s) => s.g.showTitle(false, 'Your last game was damaged and cannot be opened. You can start a new one.') },
  { name: 'title, about to open itself again', open: (s) => (s.g.showTitle(), s.g.pages.restarting(true)), sees: '[data-was]' },
  ...CARD_IDS.filter((id) => id !== 'need').map((id) => ({ name: `the card about ${id}`, open: new Function('s', `s.g.explain('${id}')`) as Screen['open'], sees: '.card .go' })),
  ...Object.keys(NEED_CARDS).map((need) => ({ name: `the card about ${need}`, open: new Function('s', `s.g.sim.state.player.needs.${need} = 10, s.g.explain('need')`) as Screen['open'], sees: '.card .go' })),
  { name: 'the card about warmth, in the rain', open: (s) => (s.g.setWeather('rain'), (s.g.sim.state.player.needs.warmth = 10), s.g.explain('need')), sees: '.card .go' },
  { name: 'settings, controls', open: (s) => (s.g.pause(), s.tap('[data-act=settings]'), s.tap('.settings [data-tab=controls]')) },
  { name: 'settings, picture', open: (s) => (s.g.pause(), s.tap('[data-act=settings]'), s.tap('.settings [data-tab=picture]')) },
  { name: 'settings, sound', open: (s) => (s.g.pause(), window.__settings.set({ volumes: { effects: 0, music: 4, ambience: 10 } }), s.tap('[data-act=settings]'), s.tap('.settings [data-tab=sound]')) },
  ...DIFFICULTIES.flatMap((d) => [0, 8].map((n) => ({ name: `settings, sound, on ${d}${n ? '' : ', without effects'}`, open: new Function('s', `s.g.sim.state.difficulty = '${d}'; window.__settings.set({ volumes: { effects: ${n}, music: 4, ambience: 10 } }); s.g.pause(); s.tap('[data-act=settings]'); s.tap('.settings [data-tab=sound]')`) as Screen['open'], sees: '.volumes .dim' }))),
  // Without a game it says something else, and more of it.
  { name: 'settings, sound, from the title', open: (s) => (s.g.showTitle(), s.tap('[data-act=settings]'), s.tap('.settings [data-tab=sound]')), sees: '.volumes .dim' },
  { name: 'settings, more', open: (s) => (s.g.pause(), s.tap('[data-act=settings]'), s.tap('.settings [data-tab=more]')) },
  ...DIFFICULTIES.map((d) => ({ name: `settings, more, on ${d}`, open: new Function('s', `s.g.sim.state.difficulty = '${d}'; s.g.pause(); s.tap('[data-act=settings]'); s.tap('.settings [data-tab=more]')`) as Screen['open'], sees: '.settings .hard' })),
  { name: 'settings, on a phone that cannot vibrate', open: (s) => (Object.assign(navigator, { vibrate: undefined }), s.g.pause(), s.tap('[data-act=settings]'), s.tap('.settings [data-tab=controls]')) },
  // In a browser that cannot put a page in full screen.
  { name: 'settings, picture, without full screen', open: (s) => (s.noFullscreen(), s.g.pause(), s.tap('[data-act=settings]'), s.tap('.settings [data-tab=picture]')), sees: '[data-act=home]' },
  { name: 'settings, the way to full screen with a game', open: (s) => (s.noFullscreen(), s.g.pause(), s.tap('[data-act=settings]'), s.tap('.settings [data-tab=picture]'), s.tap('[data-act=home]')), sees: '.steps .go' },
  { name: 'settings, the way to full screen with the backup of another game', open: (s) => (s.noFullscreen(), (s.g.backup.memory = { ...c.LINK, seed: s.g.sim.state.seed + 1 }), s.g.pause(), s.tap('[data-act=settings]'), s.tap('.settings [data-tab=picture]'), s.tap('[data-act=home]')), sees: '.steps .go' },
  { name: 'settings, the way to full screen with a backup that has stopped', open: (s) => (s.noFullscreen(), (s.g.backup.memory = { ...c.LINK, seed: s.g.sim.state.seed, failed: 'other' }), s.g.pause(), s.tap('[data-act=settings]'), s.tap('.settings [data-tab=picture]'), s.tap('[data-act=home]')), sees: '.steps .go' },
  { name: 'settings, the way to full screen with a backup of the game that was loaded', open: (s) => (s.noFullscreen(), (s.g.backup.memory = { ...c.LINK, seed: s.g.sim.state.seed, loaded: true, tick: s.g.sim.state.tick + 9000 }), s.g.pause(), s.tap('[data-act=settings]'), s.tap('.settings [data-tab=picture]'), s.tap('[data-act=home]')), sees: '.steps .go' },
  { name: 'settings, the way to full screen with a backup that is further on', open: (s) => (s.noFullscreen(), (s.g.backup.memory = { ...c.LINK, seed: s.g.sim.state.seed, tick: s.g.sim.state.tick + 9000 }), s.g.pause(), s.tap('[data-act=settings]'), s.tap('.settings [data-tab=picture]'), s.tap('[data-act=home]')), sees: '.steps .go' },
  { name: 'settings, the way to full screen with a loaded game that may not have been kept', open: (s) => (s.noFullscreen(), (s.g.backup.memory = { ...c.LINK, seed: s.g.sim.state.seed, loaded: true, failed: 'other' }), s.g.pause(), s.tap('[data-act=settings]'), s.tap('.settings [data-tab=picture]'), s.tap('[data-act=home]')), sees: '.steps .go' },
  { name: 'settings, the way to full screen before the first game', open: (s) => (s.noFullscreen(), s.g.showTitle(), s.tap('[data-act=settings]'), s.tap('.settings [data-tab=picture]'), s.tap('[data-act=home]')), sees: '.steps p' },
  { name: 'pause', open: (s) => s.g.pause() },
  { name: 'pause, not saved', open: (s) => (Object.assign(s.g.sim.state.player, c.LONGEST), (s.g.saves.trouble = 'full'), s.g.pause()), sees: '.note' },
  { name: 'pause, new version', open: (s) => (Object.assign(s.g.sim.state.player, c.LONGEST), s.g.pause(), s.g.onNewVersion('new')), sees: '.news' },
  { name: 'pause, new version, not saved', open: (s) => (Object.assign(s.g.sim.state.player, c.LONGEST), (s.g.saves.trouble = 'full'), s.g.pause(), s.g.onNewVersion('new')), sees: '.update' },
  { name: 'updating', open: (s) => (s.g.pause(), s.g.onNewVersion('new'), (s.g.saves.sure = () => new Promise(() => {})), s.tap('.update')) },
  { name: 'update without saving', open: (s) => (s.g.pause(), s.g.onNewVersion('new'), s.g.updates.ask(() => {})) },
  { name: 'coming back', open: (s) => (Object.assign(s.g.sim.state.player, c.LONGEST), s.g.openPause('The latest copy of your game was damaged. This is the one before it, so the last minutes may be missing.', 'Day 12, night. You are in a cave')) },
  { name: 'coming back, new version', open: (s) => (Object.assign(s.g.sim.state.player, c.LONGEST), s.g.openPause('', 'Day 12, night. You are in a cave'), s.g.onNewVersion('new')), sees: '.update' },
  { name: 'coming back, damaged copy, new version', open: (s) => (Object.assign(s.g.sim.state.player, c.LONGEST), s.g.openPause('The latest copy of your game was damaged. This is the one before it, so the last minutes may be missing.', 'Day 12, night. You are in a cave'), s.g.onNewVersion('new')), sees: '.update' },
  { name: 'coming back, about to open itself again', open: (s) => (Object.assign(s.g.sim.state.player, c.LONGEST), s.g.openPause('', 'Day 12, night. You are in a cave'), s.g.pages.restarting(true)), sees: '[data-was]' },
  { name: 'start over', open: (s) => (s.g.pause(), s.tap('[data-act=new]')) },
  { name: 'silent', open: (s) => s.g.showSilent(s.g.sim.state) },
  { name: 'newer', open: (s) => s.g.showNewer() },
  { name: 'taken', open: (s) => ((s.g.begun = true), s.g.onTrouble('taken')) },
  { name: 'a new day', open: (s) => s.on({ type: 'woke', by: 'need', need: 'warmth', x: 0, y: 0, night: { fires: 2, meat: 3, hares: 2, water: 1 } }) },
  { name: 'in the cell', open: (s) => s.g.wakeInCell('hunger') },
  { name: 'in the cell, after the spores', open: (s) => s.g.wakeInCell('spores') },
  { name: 'in the cell, not saved', open: (s) => ((s.g.saves.trouble = 'blocked'), s.g.wakeInCell('warmth')), sees: '.note' },
  { name: 'defeat', open: (s) => (Object.assign(s.g.sim.state.player, { ...c.LONGEST, cause: 'boar', defeated: true, captured: true, pack: [] }), s.g.defeat()) },
  { name: 'journal, with all that there is to tell', open: (s) => (s.fell({ bag: true }), s.g.read(1)), sees: '.end' },
  { name: 'journal, the bag somewhere else than the remains, in a cave', open: (s) => (s.cave('B'), s.fell({ bag: { area: 'island', x: 72.5, y: 110.5 } }), s.g.read(1)), sees: '.end' },
  { name: 'journal, with next to nothing to tell', open: (s) => (s.fell({ deeds: null, home: null, left: null }), s.g.read(1)), sees: '.end' },
  { name: 'backup, off', open: (s) => (s.g.pause(), s.tap('[data-act=backup]')) },
  { name: 'backup, on', open: (s) => ((s.g.backup.memory = { ...c.LINK, seed: s.g.sim.state.seed }), s.g.pause(), s.tap('[data-act=backup]')) },
  { name: 'backup, forget', open: (s) => (s.g.pause(), s.g.backupPages.askForget()) },
  // Of the same game, but a copy that this phone does not know, which has the most to say.
  { name: 'backup, replace', open: (s) => ((s.g.backup.memory = { ...c.LINK, seed: s.g.sim.state.seed }), Object.assign(s.g.sim.state.player, c.LONGEST), s.g.pause(), s.g.backupPages.askReplace(s.g.sim.state, { ...s.g.sim.state, tick: s.g.sim.state.tick + 1 }, 'x')) },
  { name: 'backup, typing', open: (s) => (s.g.pause(), s.g.backupPages.typing('ABCD-EFGH')) },
  { name: 'backup, newer', open: (s) => (s.g.pause(), s.g.backupPages.askReload('')) },
  // With a code of its own, which is not the one that was typed.
  { name: 'backup, load', open: (s) => ((s.g.backup.memory = { ...c.LINK, seed: s.g.sim.state.seed }), s.g.pause(), s.g.backupPages.askLoad(s.g.sim.state, { code: 'x', sum: 'x' })) },
  { name: 'turn the phone', open: () => void (window.early.turn.hidden = false) },
  // The most that the page about the end of somebody has to say, and the first words of the next one.
  { name: 'defeat, with all there is to say', open: (s) => (Object.assign(s.g.sim.state.player, { ...c.LONGEST, cause: 'kept', defeated: true, captured: true, ashore: { tick: -52 * 480 * 30, x: 1, y: 1 }, lost: { pack: 901, carried: [{ item: 'wood', n: 1 }] } }), s.g.sim.state.packs.push({ id: 901, area: 'tidewell', x: 33.5, y: 20.5, pack: [{ item: 'wood', n: 1 }], weapon: null, quick: null }), (s.g.saves.trouble = 'full'), s.g.defeat()) },
  { name: 'the next survivor, and who that is', open: (s) => (Object.assign(s.g.sim.state.player, { ...c.LONGEST, nth: 2 }), s.g.banner.introduce(s.g.sim.state.player), s.play(1)), sees: '.banner' },
  // The version of the screens above still waits, and its button takes the place of the name.
  { name: 'pause, under the longest name', open: (s) => (Object.assign(s.g.sim.state.player, c.LONGEST), (s.g.backup.memory = { ...c.LINK, seed: s.g.sim.state.seed + 1 }), s.g.onNewVersion(null), s.g.pause()), sees: 'h2 small', low: '.note' },
  { name: 'title, once the opening has been seen', open: (s) => (localStorage.setItem('still-transmitting/opening', '1'), s.g.showTitle()), sees: '[data-act=opening]' },
  { name: 'title, damaged game, once the opening has been seen', open: (s) => s.g.showTitle(false, 'Your last game was damaged and cannot be opened. You can start a new one.'), sees: '[data-act=opening]' },
  // Every line that is said, because the longest is not the only one that can be cut off.
  ...OPENING.shots.map((shot, i) => ({ name: `the opening, ${shot.name}`, open: new Function('s', `s.scene('OPENING', ${i}, ${shot.words!.at(-1)!.from + 1})`) as Screen['open'], sees: '.telling' })),
  { name: 'the opening, after a tap beside the button', open: (s) => (s.scene('OPENING', 0, 3), document.querySelector('.scene')!.dispatchEvent(new Event('pointerdown'))), sees: '.skip.here' },
  { name: 'the opening, after a call', open: (s) => (s.scene('OPENING', 3, 3), s.g.pause()), sees: '.scene .on' },
  { name: 'waking up on the shore', open: (s) => s.scene('WAKING', 0, 3), sees: '.skip' },
  ...TAKEN.shots.map((shot, i) => ({ name: `being taken, ${shot.name}`, open: new Function('s', `s.scene('TAKEN', ${i}, 2.6)`) as Screen['open'], sees: '.skip' })),
  { name: 'being taken, after a call', open: (s) => (s.scene('TAKEN', 1, 3), s.g.pause()), sees: '.scene .on' },
  { name: 'the end of a survivor, where they fell', open: (s) => s.end(0, 1.5), sees: '.skip' },
  { name: 'the end of a survivor, days later', open: (s) => s.end(1, 4), sees: '.skip' },
  { name: 'the end of a survivor, after a call', open: (s) => (s.end(1, 3), s.g.pause()), sees: '.scene .on' },
  { name: 'a line of the warning, and what was decided before', open: (s) => (s.on({ type: 'decided', choice: 'transmit', by: c.LONGEST.name }), s.g.hud.toast('The light is a warning. It was always meant as one.', true, 6000)), sees: '.toast.radio' },
  { name: 'the first time in a cave', open: (s) => s.scene('tidewell', 0, 2), sees: '.skip' },
  { name: 'the first time at the beacon', open: (s) => s.scene('AT_BEACON', 0, 3), sees: '.skip' },
  { name: 'before the first raid', open: (s) => s.scene('GATHERING', 1, 3), sees: '.telling' },
  ...[['VALE_MET', VALE_MET], ['WARDEN_MET', WARDEN_MET]].map(([of, scene]) => ({ name: `meeting ${(scene as Scene).id}`, open: new Function('s', `s.scene('${of as string}', 1, 3)`) as Screen['open'], sees: '.skip' })),
  { name: 'the choice at the root', open: (s) => s.root(true), sees: '.decide button.end' },
  { name: 'the choice at the root, without the modulator', open: (s) => s.root(false), sees: '.decide button.end' },
  ...ENDS.map((end) => ({ name: `the choice, once more: ${end}`, open: new Function('s', `s.root(true), s.tap('[data-act=${end}]')`) as Screen['open'], sees: '.surely .do' })),
  { name: 'where the modulator is, in the longest words', open: (s) => (s.root(false), s.tap('[data-act=transmit]')), sees: '.surely [data-act=lead]' },
  ...[['SILENCED', SILENCED], ['TRANSMITTED', TRANSMITTED]].flatMap(([of, scene]) => (scene as Scene).shots.map((shot, i) => ({ name: `the end, ${(scene as Scene).id}, ${shot.name}`, open: new Function('s', `s.scene('${of as string}', ${i}, 2.6)`) as Screen['open'], sees: shot.words ? '.telling' : '.skip' }))),
  { name: 'the credits of a game with many survivors', open: (s) => (s.over('transmit'), s.g.credit()), sees: '.credits .made' },
  { name: 'the credits, opened again', open: (s) => (s.g.pause(), s.tap('[data-act=settings]'), s.tap('[data-tab=picture]'), s.tap('[data-act=credits]')), sees: '.credits .made' },
  ...ENDS.map((end) => ({ name: `what is different now: ${end}`, open: new Function('s', `s.over('${end}'), s.g.tellAfter()`) as Screen['open'], sees: '.after ul' })),
  { name: 'no picture', open: (s) => ((s.g.engine.lost = true), (s.g as unknown as { showDark(): void }).showDark()) },
];

const late = 'tick: 111 * c.DAY';
const linked = (more = '') => `s.g.backup.memory = { ...c.LINK, seed: s.g.sim.state.seed, at: Date.now() - 23 * 3600e3, ${more} }`;
const first = (more: string) => `${linked(more)}, s.g.pause(), s.tap('[data-act=backup]')`;
const aside = `s.g.backup.aside = () => ({ ...s.g.sim.state, ${late} })`;
const load = `${linked()}, ${aside}, Object.assign(s.g.sim.state, { ${late} }), s.g.pause(), s.g.backupPages.askLoad(s.g.sim.state, { code: 'x', sum: 'x' })`;
/** All else that the pages of the backup can say, each with the longest words for it. This is about how much fits, so only the phones with the least room are asked. */
export const BACKUP_SCREENS: Screen[] = Object.entries({
  'off, and no copy was made': `s.g.pause(), s.tap('[data-act=backup]'), s.g.backupPages.main(c.BACKUP.noCopy)`,
  'on, and no copy was made': `${first('')}, s.g.backupPages.main(c.BACKUP.noCopy)`,
  'on, and the code cannot be copied': `${first('')}, s.g.backupPages.say(c.BACKUP.NOT_COPYING)`,
  ...Object.fromEntries(['away', 'busy', 'full', 'refused'].map((f) => [`on, the last try failed: ${f}`, first(`failed: '${f}'`)])),
  'on, of another game': first('seed: -1'),
  'on, of the game that was loaded': first('loaded: true, tick: s.g.sim.state.tick + 9000'),
  'on, further on than this game': first('tick: s.g.sim.state.tick + 9000'),
  'on, a copy that nobody knows': first(`failed: 'other'`),
  'on, a loaded game that may not have been kept': first(`loaded: true, failed: 'other'`),
  'replace, late in the game': `${linked()}, Object.assign(s.g.sim.state, { ${late} }), Object.assign(s.g.sim.state.player, c.LONGEST), s.g.pause(), s.g.backupPages.askReplace(s.g.sim.state, { ...s.g.sim.state, tick: s.g.sim.state.tick + 1 }, 'x')`,
  'forget, which failed': `${linked()}, s.g.pause(), s.g.backupPages.askForget(), s.g.backupPages.say(c.BACKUP.none)`,
  'typing, no copy, and a game from before': `${linked()}, ${aside}, s.g.pause(), s.g.backupPages.typing(c.LINK.code), s.g.backupPages.say(c.BACKUP.none)`,
  'newer, and this game is not saved': `s.g.saves.trouble = 'full', s.g.pause(), s.g.backupPages.askReload('')`,
  'load, with another code and a game from before': load,
  'load, and no room for this game': `${load}, s.g.backupPages.say(c.BACKUP.NO_ROOM)`,
}).map(([name, open]) => ({ name: `backup, ${name}`, open: new Function('s', open) as Screen['open'] }));

/** What belongs to the puzzles of the caves: the stations, their pages, and what is said about them elsewhere. Their buttons fill a small screen, so these are looked at on every phone. */
export const PUZZLE_SCREENS: Screen[] = [
  { name: 'a station that is dead', open: (s) => (s.cave('E'), s.hush(), s.on({ type: 'station', station: 'tideScreen', job: 'Look', x: 0, y: 0 })), sees: '.toast' },
  { name: 'panels that nobody has a reason to clean', open: (s) => (s.outside(), s.hush(), s.on({ type: 'station', station: 'tidePanel2', job: 'Look', x: 0, y: 0 })), sees: '.toast' },
  { name: 'a safe without power', open: (s) => (s.cave('M'), s.hush(), s.play(3, true)), sees: '.toast' },
  { name: 'a safe with power', open: (s) => (s.power('tideAsk'), s.on({ type: 'station', station: 'tideSafe', job: 'Look', x: 0, y: 0 })), sees: '.toast' },
  { name: 'what is found in the safe', open: (s) => (s.power('tideAsk', 'tideCount'), s.on({ type: 'pickup', item: 'machete', n: 1, x: 0, y: 0 }, { type: 'station', station: 'tideSafe', job: 'Take', x: 0, y: 0 })), sees: '.toast.once' },
  { name: 'what is left in the safe', open: (s) => (s.power('tideAsk', 'tideCount'), s.on({ type: 'station', station: 'tideSafe', job: 'Look', x: 0, y: 0 })), sees: '.toast' },
  { name: 'a breaker that is flipped', open: (s) => (s.cave('J'), s.hush(), s.play(8, true)), sees: '.btn.main.works' },
  { name: 'a breaker that drops back', open: (s) => (s.cave('J'), s.hush(), s.play(30, true)), sees: '.toast' },
  { name: 'the note gets thin', open: (s) => (s.cave('J'), s.hush(), s.on({ type: 'thin', seconds: 20 })), sees: '.cues [data-look=thin]' },
  { name: 'something has power again', open: (s) => (s.hush(), s.on({ type: 'hum', at: { x: 0, y: 40 } })), sees: '.toast' },
  { name: 'the ring above the bag', open: (s) => ((s.g.sim.state.parts = { handle: 'held', breaker: 'held', wheel: 'held', coat: 'held', crystal: 'held' }), s.full(), s.bag('bag')), sees: '.parts .part' },
  { name: 'the screen, read for the first time', open: (s) => (s.power(), s.on({ type: 'solved', puzzle: 'tidewell', step: 'tideAsk' }, { type: 'station', station: 'tideScreen', x: 0, y: 0 })), sees: '.station.read [data-act=on]' },
  { name: 'the question of the screen', open: (s) => (s.power('tideAsk'), s.on({ type: 'station', station: 'tideScreen', x: 0, y: 0 }), s.tap('.dial [data-turn="1"]')), sees: '.station.count [data-act=report]' },
  { name: 'the screen has seen something else', open: (s) => (s.power('tideAsk'), s.on({ type: 'station', station: 'tideScreen', x: 0, y: 0 }), s.tap('[data-act=report]')), sees: '.station .wrong' },
  { name: 'the screen is content', open: (s) => (s.power('tideAsk'), s.on({ type: 'station', station: 'tideScreen', x: 0, y: 0 }), s.tell()), sees: '.station.read [data-act=on]' },
  { name: 'the screen, when all is done', open: (s) => (s.power('tideAsk', 'tideCount'), (s.g.sim.state.puzzles.tidewell!.by = 'Konstantin'), s.on({ type: 'station', station: 'tideScreen', x: 0, y: 0 })), sees: '.station .first' },
  { name: 'the screen, what was there before that', open: (s) => (s.power('tideAsk', 'tideCount'), s.on({ type: 'station', station: 'tideScreen', x: 0, y: 0 }), s.tap('[data-act=older]')), sees: '.station [data-act=newer]' },
  { name: 'journal, a cave that has been begun', open: (s) => (s.power('tideAsk'), (s.g.sim.state.puzzles.tidewell!.noted = 0b110101011), (s.g.sim.state.puzzles.tidewell!.idle = 999), s.bag('journal')), sees: '.round i' },
  { name: 'journal, a part that has gone back', open: (s) => (s.fell({ ring: ['handle', 'breaker'] }), s.power(), s.bag('journal')), sees: '.puzzle' },
  { name: 'a fuse that burns out', open: (s) => (s.atStation('rootBox'), s.play(20, true)), sees: '.toast' },
  { name: 'a lid with something in it', open: (s) => (s.atStation('rootBox', 'rootBurnt'), s.play(3, true)), sees: '.station.lid svg' },
  { name: 'a bell that is dead', open: (s) => (s.atStation('rootTable'), s.play(3, true)), sees: '.toast' },
  { name: 'the bell, before anybody has rung it', open: (s) => (s.atStation('rootTable', 'rootBurnt', 'rootHandle', 'rootWind', 'rootFit', 'rootLever'), s.play(3, true)), sees: '.station.bell .dit' },
  { name: 'the bell, halfway', open: (s) => (s.atStation('rootTable', 'rootBurnt', 'rootHandle', 'rootWind', 'rootFit', 'rootLever'), s.play(3, true), s.tap('.knobs .dah'), s.tap('.knobs .dit')), sees: '.station.bell .strokes .dah' },
  { name: 'the bell, and nobody has come', open: (s) => (s.atStation('rootTable', 'rootBurnt', 'rootHandle', 'rootWind', 'rootFit', 'rootLever'), s.play(3, true), [0, 1, 2, 3].forEach(() => s.tap('.knobs .dah'))), sees: '.station.bell .wrong' },
  { name: 'the bell, when they have eaten', open: (s) => (s.atStation('rootTable', 'rootBurnt', 'rootHandle', 'rootWind', 'rootFit', 'rootLever', 'rootBell'), (s.g.sim.state.supper = { day: Math.floor((s.g.sim.state.tick + c.START) / c.DAY) + 1, from: 0, until: 1 }), s.play(2), s.play(3, true)), sees: '.toast' },
  { name: 'the desk of the stores', open: (s) => (s.atStation('rootDesk'), s.play(3, true)), sees: '.station [data-act=older]' },
  { name: 'the desk of the stores, the older page', open: (s) => (s.atStation('rootDesk'), s.play(3, true), s.tap('[data-act=older]')), sees: '.station [data-act=newer]' },
  { name: 'a winch without a handle', open: (s) => (s.atStation('towerWinch'), s.play(3, true)), sees: '.toast' },
  { name: 'a winch that is wound', open: (s) => (s.atStation('towerWinch', 'rootHandle'), s.play(40, true)), sees: '.btn.main.works' },
  { name: 'a new part on the ring', open: (s) => (s.atStation('rootHook'), s.play(3, true)), sees: '.ring .part' },
  { name: 'journal, what has been seen of a rhythm', open: (s) => (s.atStation('rootTable', 'rootBurnt', 'rootHandle', 'rootWind', 'rootFit', 'rootLever'), (s.g.sim.state.seed = 1), (s.g.sim.state.puzzles.rootcellar!.noted = 0b110111), s.bag('journal')), sees: '.heard .still' },
  { name: 'the board, as it is found', open: (s) => (s.atSump('sumpBoard', ['heater', 'lamps', 'mast'], 0.86), s.play(3, true)), sees: '.station.board [data-act=wire]' },
  { name: 'the board, and a lever that drops back', open: (s) => (s.atSump('sumpBoard', ['heater', 'lamps', 'mast'], 0.86), s.play(3, true), s.tap('[data-lever=pumpA]')), sees: '.station.board .asks' },
  { name: 'the board, and a lever that somebody has wired down', open: (s) => (s.atSump('sumpBoard', ['heater', 'lamps', 'mast'], 0.86), s.play(3, true), s.tap('[data-lever=mast]')), sees: '.station.board .asks' },
  { name: 'the board with both pumps, and a lever that will not stay', open: (s) => (s.atSump('sumpBoard', ['lamps', 'pumpA', 'pumpB'], 0.86, 'sumpWire', 'sumpMast', 'sumpPump'), s.play(3, true)), sees: '.station.board .load' },
  { name: 'the desk of the pumps without power', open: (s) => (s.atSump('sumpDesk', ['heater', 'lamps', 'mast'], 0.86), s.play(3, true)), sees: '.toast' },
  { name: 'the desk of the pumps', open: (s) => (s.atSump('sumpDesk', ['lamps', 'pumpA', 'mast'], 0.76, 'sumpPump'), s.play(3, true)), sees: '.station.read .first' },
  { name: 'a light in the water', open: (s) => (s.atSump('sumpGlow', ['heater', 'lamps', 'mast'], 0.86), s.play(3, true)), sees: '.toast' },
  { name: 'a wheel on the ring', open: (s) => (s.atSump('sumpWheel', ['lamps', 'mast'], -0.35, 'sumpWire', 'sumpMast', 'sumpPump', 'sumpHalf'), s.play(3, true)), sees: '.ring .part' },
  { name: 'the screen in the pit, read for the first time', open: (s) => (s.atSump('sumpScreen', ['lamps', 'mast'], -1.5, 'sumpWire', 'sumpMast', 'sumpPump', 'sumpHalf', 'sumpWheel', 'sumpFit', 'sumpShut', 'sumpDry'), s.play(3, true)), sees: '.station.read [data-act=newer]' },
  { name: 'the screen in the pit, the newer page', open: (s) => (s.atSump('sumpScreen', ['lamps', 'mast'], -1.5, 'sumpWire', 'sumpMast', 'sumpPump', 'sumpHalf', 'sumpWheel', 'sumpFit', 'sumpShut', 'sumpDry'), s.play(3, true), s.tap('[data-act=newer]')), sees: '.station.read [data-act=on]' },
  { name: 'the question of the screen in the pit', open: (s) => (s.atSump('sumpScreen', ['lamps', 'mast'], -1.5, 'sumpWire', 'sumpMast', 'sumpPump', 'sumpHalf', 'sumpWheel', 'sumpFit', 'sumpShut', 'sumpDry'), s.play(3, true), s.tap('[data-act=newer]'), s.tap('[data-act=on]')), sees: '.station.shift [data-name]' },
  { name: 'the screen in the pit has somebody else on shift', open: (s) => (s.atSump('sumpScreen', ['lamps', 'mast'], -1.5, 'sumpWire', 'sumpMast', 'sumpPump', 'sumpHalf', 'sumpWheel', 'sumpFit', 'sumpShut', 'sumpDry'), s.play(3, true), s.tap('[data-act=newer]'), s.tap('[data-act=on]'), s.tap('[data-name=vale]')), sees: '.station.shift .asks' },
  { name: 'the screen in the pit, when the shift is over', open: (s) => (s.atSump('sumpScreen', ['lamps', 'mast'], -1.5, 'sumpWire', 'sumpMast', 'sumpPump', 'sumpHalf', 'sumpWheel', 'sumpFit', 'sumpShut', 'sumpDry', 'sumpShift'), s.play(3, true)), sees: '.station.read [data-act=newer]' },
  { name: 'what is found in the case', open: (s) => (s.hush(), s.on({ type: 'pickup', item: 'filterMask', n: 1, x: 0, y: 0 }, { type: 'station', station: 'sumpCase', job: 'Take', x: 0, y: 0 })), sees: '.toast.once' },
  { name: 'the water goes down', open: (s) => (s.cave(undefined, 'sump'), s.hush(), s.on({ type: 'springs', drops: true })), sees: '.toast' },
  { name: 'journal, the water and what it is for', open: (s) => (s.atSump('sumpGlow', ['lamps', 'mast'], -0.35, 'sumpWire', 'sumpMast', 'sumpPump', 'sumpHalf', 'sumpWheel'), (s.g.sim.state.puzzles.sump!.idle = 999), s.bag('journal')), sees: '.puzzle' },
  { name: 'map, a mark at the tower', open: (s) => (s.atStation('towerWinch'), s.bag('map', '.pin[data-place=tower]')), sees: '.pin[data-place=tower] .worked i' },
  { name: 'map, a mark beside the place that it belongs to', open: (s) => (s.power(), (s.g.sim.state.puzzles.tidewell!.steps = {}), s.outside(), s.bag('map')), sees: '.away .worked i' },
  { name: 'map, a cave in which somebody has begun', open: (s) => (s.power('tideAsk'), s.outside(), s.bag('map', '.pin[data-place=tidewell]')), sees: '.worked .finished' },
];

export const SCREENS = [...HUD_SCREENS, ...CAVE_SCREENS, ...MENU_SCREENS, ...PAGE_SCREENS, ...PUZZLE_SCREENS];

/** Wider than that of most phones, and not that of every machine that runs the tests. */
export const WIDE = 'DejaVu Sans';

/** Opens the game with everything known on the map, where nothing is drawn and time passes only through `__frames`. */
export async function stage(page: Page, width = 740, height = 360, inset = { left: 0, right: 0, top: 0, bottom: 0 }, font = ''): Promise<void> {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: inset });
  await page.setViewportSize({ width, height });
  await holdFrames(page);
  await page.addInitScript(() => (Element.prototype.requestFullscreen = () => Promise.resolve()));
  await page.goto('/');
  if (font) await page.evaluate((font) => (document.body.style.fontFamily = `"${font}"`), font);
  await page.evaluate((consts) => {
    Object.assign(window, { c: consts, middle: (at: { x: number; y: number }) => ({ x: at.x + 0.5, y: at.y + 0.5 }) });
    const g = window.__game;
    // A save that ends well would take "Not saved" away again.
    g.saves.save = () => {};
    // It would write down what one screen has for a backup, and all after that would have it too.
    g.backup.goOn = g.backup.auto = () => {};
    const { renderer } = g.engine;
    const { render } = renderer;
    renderer.render = () => {};
    const tap = (selector: string) => {
      const b = document.querySelector<HTMLElement>(selector);
      if (!b) throw new Error(`no ${selector}`);
      b.click();
    };
    const FOOD: [ItemId, number][] = [['stew', 2], ['dirtyWater', 3], ['berries', 4], ['bow', 1], ['fibre', 30], ['wood', 30], ['stone', 30], ['rope', 6], ['leaves', 20], ['cookedMeat', 5]];
    const s: Stage = {
      g,
      fresh() {
        window.early.turn.hidden = true;
        delete (g as { startable?: boolean }).startable;
        g.engine.lost = false;
        g.dark.hidden = true;
        g.placing.stop();
        // No tick passes in which its buttons could go.
        g.placing.settle = 0;
        g.saves.trouble = null;
        g.backup.memory = null;
        delete (g.backup as { aside?: unknown }).aside;
        g.shade = 0;
        delete (navigator as { vibrate?: unknown }).vibrate;
        delete (document as { fullscreenEnabled?: unknown }).fullscreenEnabled;
        g.hud.stick.className = 'stick';
        g.steps.prompt = null;
        delete g.steps.inBag;
        for (const e of [g.glow, g.gathering]) (e.root.firstElementChild as HTMLElement).style.opacity = '0';
        document.querySelectorAll('.toast, .cues i').forEach((e) => e.remove());
        g.restart();
        g.clock.advance = () => 0;
        // It is only there until the first touch.
        g.hud.stick.classList.remove('hint');
        const { sim } = g;
        const { state } = sim;
        // Every game has somebody else in it, and only some of their names need two lines. Here it is always the one that takes the most room.
        state.player.name = consts.LONGEST.name;
        g.banner.introduce(state.player);
        g.setWeather('clear');
        Object.assign(state, { kept: [], animals: [], visits: null });
        const wide = Math.ceil(sim.area.w / 4);
        Object.assign(state.known, { seen: 'f'.repeat((wide * wide) / 4), found: sim.area.places.map((p) => p.id) });
        const at = { x: 72.5, y: 110.5 };
        for (const n of sim.area.nodes) if (Math.hypot(n.x - at.x, n.y - at.y) < 9) sim.nodeChange('island', n.tile).back = 1e9;
        Object.assign(state.player, { ...at, prevX: at.x, prevY: at.y, facing: 0, hp: 64 });
        s.pack(...FOOD);
        // The camera is there at once.
        g.engine.setSim(sim);
        window.__frames(3);
        return g;
      },
      pack: (...items) => void g.sim.state.player.pack.splice(0, 99, ...items.map(([item, n]) => ({ item, n }))),
      needs: (value) => void Object.assign(g.sim.state.player.needs, { hunger: value, thirst: value, warmth: value }),
      foe(mode, more = {}) {
        const { player: p } = g.sim.state;
        const at = { x: p.x + 1.6, y: p.y };
        g.sim.state.kept.push({
          id: 77, area: 'island', ...at, prevX: at.x, prevY: at.y, facing: Math.PI, vx: 0, vy: 0, type: 'watcher', hp: 40, mode, t: 0.3, until: 9, next: 'circle', spin: 1, feint: false, bold: 0, chased: 0,
          route: [], plan: 0, stuck: 0, group: 0, dead: false, ward: 0, prey: 0, heard: null, quiet: 99, calls: 0, callIn: 0, grudge: 0, ...more,
        } as never);
      },
      piece(kind, more = {}) {
        const p = g.sim.state.player;
        const box = kind === 'storage' ? { box: Array.from({ length: 16 }, () => ({ item: 'wood' as const, n: 30 })) } : {};
        g.sim.state.structures.push({ id: 900, kind, area: 'island', x: Math.floor(p.x) + 1, y: Math.floor(p.y), rot: 1, put: { wood: 8 }, done: true, solid: true, hp: 5, ...box, ...more } as Structure);
        g.sim.base.refresh();
      },
      hearth: () => s.piece('campfire', { id: 901, x: Math.floor(g.sim.state.player.x) - 2, hp: 40 }),
      full: () => s.pack(['spear', 1], ['stoneAxe', 1], ['stonePick', 1], ['hideCoat', 1], ['bandage', 2], ['berries', 7], ['cookedMeat', 3], ['cleanWater', 3], ['wood', 30], ['fibre', 20], ['leaves', 14], ['rope', 2], ['resin', 5], ['hide', 4]),
      lost: (x, y, of, more = {}) => {
        const { state } = g.sim;
        const pack = [{ item: 'wood' as const, n: 1 }];
        state.packs.push({ id: 901, area: 'tidewell', x, y, pack, weapon: null, quick: null, ...more });
        const bag = { pack: 901, carried: pack.map((o) => ({ ...o })) };
        const p = state.player;
        if (of === undefined) p.lost = bag;
        else state.fallen.push({ nth: 1, name: of, look: p.look, ashore: p.ashore, until: state.tick, cause: 'kept', area: 'tidewell', x, y, bags: [bag], shore: 'coast', region: null, home: null, left: null, dwellers: [], ring: [], journal: { area: 'tidewell', x, y, read: false }, deeds: p.deeds });
      },
      fell(more = {}) {
        const { state } = g.sim;
        const { player: p } = state;
        const { bag, deeds, journal, ...rest } = more as { bag?: true | object; deeds?: null; journal?: object };
        const at = { area: p.area, x: p.x + 1.2, y: p.y - 1.5 };
        const cave = g.sim.area.cave !== null;
        if (bag) state.packs.push({ id: 901, ...at, ...(bag !== true && bag), pack: [{ item: 'wood', n: 1 }], weapon: null, quick: null });
        const none = { since: 0, beaten: 0, hunted: 0, built: 0, nights: 0, regions: [], caves: [], read: [], opened: [], taken: null, out: false, first: { built: null, beaten: null }, raids: 0, raided: false, mended: 0, ruins: [] };
        state.fallen.push({
          nth: 1, name: consts.LONGEST.name, look: p.look, ashore: { tick: 0, x: 1, y: 1 }, until: Math.round(21.4 * consts.DAY), cause: 'kept', ...at, shore: 'coast', region: cave ? null : 'pinewood', left: 'ruin', dwellers: [], ring: [],
          home: { area: 'island', x: at.x, y: at.y, r: 8, region: 'pinewood', kinds: ['shelter', 'campfire', 'wall', 'stoneWall'] }, bags: bag ? [{ pack: 901, carried: [] }] : [], ...rest,
          deeds: deeds === null ? none : consts.DEEDS, journal: { area: p.area, x: p.x + 1, y: p.y, read: false, ...journal },
        } as never);
        p.facing = 0;
        p.nth = 2;
      },
      scene(of, shot, t) {
        s.show([window.__scenes[of]], shot, t);
      },
      end(shot, t) {
        Object.assign(g.sim.state.player, { hp: 0, defeated: true, captured: true, cause: 'thirst' });
        s.show([(g.engine as unknown as { endOfSurvivor(): Scene }).endOfSurvivor()], shot, t);
      },
      show(scenes, shot, t) {
        const player = g.scenes as unknown as { fresh: boolean; t: number; step(s: number): void };
        g.stage(scenes, false, shot, () => {});
        while (player.fresh) player.step(0);
        player.t = t;
      },
      say: (...words) => words.forEach((w) => g.hud.toast(w)),
      ask(prompt) {
        g.steps.prompt = prompt;
        g.hud.showPrompt(prompt);
      },
      on(...events) {
        g.hud.onEvents(events as SimEvent[]);
        g.banner.onEvents(events);
        g.react(events);
        // They go by the real clock, and a slow machine would lose them before it has looked. What is said is kept in `show`.
        for (const m of (g.hud.marks as unknown as { live: { since: number; until: number }[] }).live) m.until = m.since + 1e6;
      },
      play(ticks, action = false) {
        for (let i = 0; i < ticks; i++) {
          g.sim.step({ move: { x: 0, y: 0 }, action, dodge: false, quick: false, commands: [] });
          const events = [...g.sim.events];
          g.loudness.step(g.sim);
          g.engine.onEvents(events);
          s.on(...events);
        }
      },
      before([x, y]) {
        const { area, state } = g.sim;
        const free = (tile: number) => !area.solid[tile] && area.nodeAt[tile]! < 0 && (!area.cave || area.cave.rooms[tile]! > 0);
        const [dx, dy] = ([[0, 0], [0, 1], [0, -1], [1, 0], [-1, 0]] as const).find(([dx, dy]) => free(Math.floor(y + dy) * area.w + Math.floor(x + dx)))!;
        Object.assign(state.player, { x: x + dx, y: y + dy, prevX: x + dx, prevY: y + dy, facing: dx || dy ? Math.atan2(-dy, -dx) : -Math.PI / 2 });
        // The camera comes along, or what happens beside the player would count as out of the picture and get a mark.
        g.engine.render(1, 10, null);
        s.play(1);
      },
      mouth(of) {
        const { mouth } = g.sim.area.places.find((p) => p.id === of)!;
        s.before([mouth!.x, mouth!.y]);
        g.engine.setSim(g.sim);
        g.engine.render(1, 10, null);
      },
      cave(to, of = 'tidewell') {
        const { state } = g.sim;
        if (state.player.area === 'island') {
          const { shut } = g.sim.area.places.find((p) => p.id === of)!;
          if (shut !== undefined) g.sim.nodeChange('island', shut).cleared = of;
          if (of === 'choir') state.player.pack.push({ item: 'filterMask', n: 1 });
          s.mouth(of);
          for (let i = 0; i < 40 && state.player.area === 'island'; i++) s.play(1, true);
          s.play(2);
          if (state.player.area === 'island') throw new Error('the button does not lead into the cave');
        }
        if (to) s.before(consts.IN[of][to]!);
      },
      bag(tab, press) {
        tap('[data-b=bag]');
        tap(`[data-tab=${tab}]`);
        if (press) tap(`.menu ${press}`);
      },
      tap,
      noFullscreen: () => void Object.defineProperty(document, 'fullscreenEnabled', { value: false, configurable: true }),
      hush: () => document.querySelectorAll('.toast').forEach((e) => e.remove()),
      masked() {
        if (!g.sim.masked) throw new Error('the mask is not on');
        // So that the face can be seen.
        g.sim.state.player.facing = 0;
        s.on({ type: 'masked' });
      },
      dark() {
        const { state, area } = g.sim;
        state.finale = { stage: 3, met: ['vale', 'warden'], talks: [], relays: [1, 1, 1, 1], seeks: false, end: null };
        const { x, y } = area.cave!.relays[3]!;
        Object.assign(state.player, { x: x - 1.2, y, prevX: x - 1.2, prevY: y, facing: 0 });
        s.foe('stalk', { type: 'warden', area: 'choir', until: 1e9 });
        Object.assign(state.kept.at(-1)!, { x: x - 6, prevX: x - 6 });
      },
      root(fits) {
        const { state } = g.sim;
        s.cave(undefined, 'choir');
        // Which end is on the left goes by the number of the game, and every line has a new one. With the same for all, the two lines about the second page show one on either side.
        state.seed = 1;
        Object.assign(state.finale, { stage: 4, met: ['vale', 'warden'] });
        state.kept = [];
        state.caves.choir!.rooms = 1023;
        if (fits) state.player.pack.push({ item: 'modulator', n: 1 });
        else {
          s.fell();
          state.caves.sump = { ...state.caves.choir!, laid: ['modulator'] };
          state.structures.push({ id: 902, kind: 'storage', area: 'island', x: 90, y: 200, rot: 0, hp: 60, done: true, solid: true, put: {}, box: [{ item: 'modulator', n: 1 }], ruin: 1 } as Structure);
        }
        const heart = g.sim.area.cave!.decor.find((d) => d.kind === 'heart')!;
        const at = { x: heart.x + 2.3, y: heart.y };
        Object.assign(state.player, { ...at, prevX: at.x, prevY: at.y });
        g.choose();
      },
      over(choice) {
        const { player: p, fallen, finale, known } = g.sim.state;
        for (let nth = 1; nth <= 6; nth++) fallen.push({ nth, name: consts.LONGEST.name, look: p.look, ashore: { tick: 0, x: 1, y: 1 }, until: 21 * consts.DAY, cause: 'kept', area: 'island', x: p.x, y: p.y, bags: [], shore: null, region: null, home: null, left: null, dwellers: [], ring: [], journal: { area: 'island', x: p.x, y: p.y, read: true }, deeds: p.deeds });
        Object.assign(p, { nth: 7, name: consts.LONGEST.name });
        known.clues = [...consts.NOTES];
        finale.end = { choice, tick: 123 * consts.DAY, by: { nth: 7, name: consts.LONGEST.name }, at: 'away', told: 7 };
      },
      breath: (seconds) => void (g.sim.state.tick = Math.ceil(g.sim.state.tick / consts.BREATH) * consts.BREATH + Math.round(seconds * 30)),
      power(...more) {
        s.cave('E');
        s.hush();
        const steps = Object.fromEntries(['tideWipe1', 'tideWipe2', 'tideWipe3', 'tideSun', 'tideLever', ...more].map((step) => [step, g.sim.state.tick - 3000]));
        g.sim.state.puzzles.tidewell = { steps, seen: ['tideScreen', 'tideBox', 'tidePanel2'], idle: 0, day: 0, noted: 0, open: false, by: null };
      },
      atStation(station, ...done) {
        const { state } = g.sim;
        const steps = Object.fromEntries(done.map((step) => [step, state.tick - 3000]));
        const inside = station !== 'towerWinch';
        if (inside) s.cave(undefined, 'rootcellar');
        // All of it is light, or what is there could not be seen.
        if (inside) state.caves.rootcellar!.rooms = 0xffff;
        state.puzzles.rootcellar = { steps, seen: ['rootBox', 'rootTable', 'towerWinch'], idle: 0, day: 0, noted: 0, open: false, by: null };
        for (const [part, got, gone] of [['handle', 'rootHandle', undefined], ['breaker', 'rootWind', 'rootFit']] as const) if (done.includes(got)) state.parts[part] = gone && done.includes(gone) ? 'fitted' : 'held';
        const at = g.sim.area.stations.find((o) => o.id === station)!;
        s.before([at.x, at.y + 1]);
        state.player.facing = -Math.PI / 2;
        g.engine.setSim(g.sim);
        g.engine.render(1, 10, null);
        s.hush();
        s.play(2);
      },
      atSump(station, up, water, ...done) {
        const { state } = g.sim;
        const inside = station !== 'sumpSluice';
        if (inside) s.cave(undefined, 'sump');
        // The fixture is from before the day on which this water could move.
        const t = state.tick;
        Object.assign(state.sump, { up, mast: up.includes('mast') ? null : t + 3000, water: { from: water, since: t } });
        if (inside) state.caves.sump!.rooms = 0xffff;
        state.puzzles.sump = { steps: Object.fromEntries(done.map((step) => [step, t - 3000])), seen: ['sumpBoard', 'sumpDesk', 'sumpScreen'], idle: 0, day: 0, noted: 0, open: false, by: null };
        if (done.includes('sumpWheel')) state.parts.wheel = done.includes('sumpFit') ? 'fitted' : 'held';
        state.kept = [];
        const at = g.sim.area.stations.find((o) => o.id === station)!;
        s.before([at.x, at.y + 1]);
        state.player.facing = -Math.PI / 2;
        g.engine.setSim(g.sim);
        g.engine.render(1, 10, null);
        s.hush();
        s.play(2);
      },
      tell() {
        // By trying them all, as nobody would on a phone. What is right is not to be known from in here.
        const turn = (i: number, by: number, n: number) => { for (; n > 0; n--) tap(`[data-room="${i}"][data-turn="${by}"]`); };
        for (let n = 0; n < 125; n++) {
          [n % 5, Math.floor(n / 5) % 5, Math.floor(n / 25)].forEach((to, i) => (turn(i, -1, 4), turn(i, 1, to)));
          tap('[data-act=report]');
          if (!document.querySelector('.station.count')) return;
        }
      },
      outside() {
        g.sim.state.player.area = 'island';
        s.mouth('tidewell');
      },
      draw: (on) => void (renderer.render = on ? render : () => {}),
    };
    window.__stage = s;
  }, consts);
}

/** Puts one of them on the screen, with these settings, and returns the page that is open. */
export async function show(page: Page, screen: Screen, set: Partial<Settings> = {}): Promise<string> {
  return page.evaluate(([open, set]) => {
    const { __stage: s, __settings: settings } = window;
    settings.set({ left: false, buttons: 'normal', lessFlash: false, lessShake: false, ...(set as Partial<Settings>) });
    s.fresh();
    (new Function(`return (${open})`)() as Screen['open'])(s);
    // Long enough for a name to have come up.
    window.__frames(6, 100);
    // What goes by stays until it has been looked at, however long the machine takes for that.
    for (const a of document.getAnimations()) if (/^(toast|mark|wire)/.test((a as CSSAnimation).animationName ?? '')) a.pause();
    clearTimeout((s.g as unknown as { menu: { saying: number } }).menu.saying);
    return s.g.pages.name;
  }, [screen.open.toString(), set] as const);
}

/** Other settings while it is open. They have to show at once. */
export const settle = (page: Page, set: Partial<Settings>): Promise<void> =>
  page.evaluate((set) => {
    window.__settings.set(set);
    window.__frames(2, 1);
  }, set);
