// First of all, before anything is read: see there.
import { TRIAL, type TrialName } from './platform/apart.ts';
import { Vector3 } from 'three';
import { Omens } from './audio/omens.ts';
import { AnimalSigns } from './audio/animalSigns.ts';
import { Lab } from './audio/lab.ts';
import { partsOf, swingRate } from './audio/parts.ts';
import { Scape } from './audio/scape.ts';
import { Score } from './audio/score.ts';
import { Signs, type Brushed } from './audio/signs.ts';
import { prepareSounds } from './audio/clips.ts';
import { AUDIBLE, Sound, type SoundName } from './audio/sound.ts';
import { ANIMALS, type AnimalKind } from './data/animals.ts';
import { CAPTURE } from './data/caves.ts';
import type { ClueId } from './data/clues.ts';
import { HEARING, HUM_CUE, OWN_EVENTS, SIGHT, SOUND_CUES, THROUGH_FOG, type MarkLook } from './data/cues.ts';
import { byEar, DIFFICULTIES, feels, marks, SUGGESTED, tells, type Difficulty, type SignalName } from './data/difficulty.ts';
import { KEPT } from './data/enemies.ts';
import { COMING_AGAIN, FALLS_WITHIN, type Moment } from './data/feel.ts';
import { isStroke, NODES } from './data/nodes.ts';
import { AT_BEACON, beaconScene, caveScene, IN_CAVES } from './data/placeScenes.ts';
import { GATHERING, gatheringScene } from './data/raidScene.ts';
import { VALE_MET, valeScene } from './data/valeScene.ts';
import { WARDEN_MET, wardenScene } from './data/wardenScene.ts';
import type { TalkId } from './data/vale.ts';
import { WARNING, type EndId } from './data/after.ts';
import { endingScene, SILENCED, TRANSMITTED } from './data/endings.ts';
import type { Blow } from './data/warden.ts';
import type { RecipeId } from './data/recipes.ts';
import { TAKEN } from './data/captureScene.ts';
import { OPENING, WAKING, type Scene } from './data/scenes.ts';
import { Backup } from './platform/backup.ts';
import { SIGNAL } from './data/signal.ts';
import { ROUND, SAFE, SAID, SHIFT, SPOON, SUMP } from './data/puzzles.ts';
import { QUIET, type Part } from './data/sounds.ts';
import { ASHORE } from './data/survivors.ts';
import { AFTER_SCENE, LINES, SHUT_IN, SKIPPED, type CardId } from './data/teaching.ts';
import { TICK_RATE } from './data/tuning.ts';
import type { Weather } from './data/weather.ts';
import { hearBrowser, keepOffline, reloadNewest } from './platform/offline.ts';
import { startPlace } from './platform/place.ts';
import { maySend, Plays } from './platform/plays.ts';
import { askToStay, randomWord, Saves, type Found, type Trouble } from './platform/saves.ts';
import { presetDifficulty } from './platform/difficulty.ts';
import { keepReached, keepSeen, openingSeen, readReached, scenesOff } from './platform/scenes.ts';
import { enterFullscreen, hearsBack, isPortrait, onBack, onLeaveFullscreen, vibrate } from './platform/screen.ts';
import { settings, statsAsked, tipsOff, type Quality } from './platform/settings.ts';
import { groundY } from './render/actors.ts';
import { HEAD_ROOM } from './render/animals.ts';
import { WARDEN_HEAD } from './render/warden.ts';
import { Engine, makeBody, makeRenderer, type Bearing, type Parts } from './render/engine.ts';
import { flashes } from './render/flashes.ts';
import { Pace } from './render/pace.ts';
import { CHOSEN } from './render/quality.ts';
import { FixedClock } from './sim/clock.ts';
import { newGame } from './sim/newGame.ts';
import { gathering } from './sim/systems/attention.ts';
import { isAway, isSilent } from './sim/systems/after.ts';
import { canChoose, outside, tellWhere } from './sim/systems/ending.ts';
import { isFinal } from './sim/systems/capture.ts';
import { endingOf } from './sim/systems/survivors.ts';
import { applyNow } from './sim/systems/commands.ts';
import { isOpen } from './sim/systems/caves.ts';
import { pickTarget, type Target } from './sim/systems/context.ts';
import { hardPressed, shutIn } from './sim/systems/danger.ts';
import { incoming } from './sim/systems/foes.ts';
import { isDone, poweredAt, thinness } from './sim/systems/puzzles.ts';
import { mastBack } from './sim/systems/sump.ts';
import { pumpsOn } from './sim/systems/water.ts';
import { deskSays, pumpsSay } from './ui/stationSays.ts';
import { findOf, heardFrom, signalHour, withoutRadio } from './sim/systems/signal.ts';
import { besiegers } from './sim/systems/sleep.ts';
import { middleOf, pieceById, seesPlace } from './sim/systems/structures.ts';
import { darkness, dayNumber, phase } from './sim/systems/time.ts';
import { comfort, type Comfort } from './sim/systems/needs.ts';
import { lostInFog, setWeather, skyOver, strength } from './sim/systems/weather.ts';
import { Sim } from './sim/sim.ts';
import type { Cause, GameState, Input, SimEvent, Loot, WorkVerb } from './sim/types.ts';
import { prepareAnimals } from './sim/systems/animals.ts';
import { prepareGround } from './sim/path.ts';
import { areaInSteps, getArea } from './sim/world/world.ts';
import type { Early } from './start.ts';
import { lostInScene } from './trial/pages.ts';
import type { Run } from './trial/run.ts';
import { BackupPages } from './ui/backup.ts';
import { Banner } from './ui/banner.ts';
import { BeaconGlow } from './ui/beacon.ts';
import { difficultyPage } from './ui/difficulty.ts';
import { GatheringGlow } from './ui/gathering.ts';
import { Hud, make, PHASES } from './ui/hud.ts';
import { BoxPage } from './ui/box.ts';
import { closeHomeGuide } from './ui/homeGuide.ts';
import { dress } from './ui/dress.ts';
import { Controls, onTap } from './ui/input.ts';
import { Menu, type GameLink } from './ui/menu.ts';
import { capturedPage } from './ui/captured.ts';
import { choicePage, surelyPage } from './ui/choice.ts';
import { afterPage, creditsPage } from './ui/credits.ts';
import { journalPage } from './ui/journal.ts';
import { cardPage, DAMAGED, defeatPage, lostPage, lostText, newerPage, NOT_KEPT, NOT_SAVED, OLDER, Pages, pausePage, PUT_ASIDE, silentPage, surePage, takenPage, wokePage } from './ui/pages.ts';
import { SettingsPage } from './ui/settings.ts';
import { notePage } from './ui/note.ts';
import { bellPage, boardPage, countPage, lidPage, onShiftPage, relieved, relievedPage, sayNobody, sayNotOn, sayWrong, screenPage, shiftPage, wasOnShift } from './ui/station.ts';
import { talkPage } from './ui/talk.ts';
import { Updates } from './ui/updates.ts';
import { Loudness } from './ui/loudness.ts';
import { Wire } from './ui/wire.ts';
import { RadioWords } from './ui/radio.ts';
import { SignalWords } from './ui/signalWords.ts';
import { Cards } from './ui/cards.ts';
import { FirstSteps } from './ui/firstSteps.ts';
import { PlaceScenes, sceneAtBeacon } from './ui/placeScenes.ts';
import { RaidScene } from './ui/raidScene.ts';
import { Placing, type Tool } from './ui/placing.ts';
import { tagFor } from './ui/tag.ts';
import { ScenePlayer } from './ui/scene.ts';
import { starting, titlePage } from './ui/title.ts';

/** Time between attempts to get a new picture, in ms. The first wait leaves the browser time to bring the old one back, which is quicker. */
const RETRY_PICTURE = 5000;

/** How long a line of the beacon's warning stays, in ms. It has to be read, and nothing hangs on it. */
const WARNED = 6000;

/** Seconds that the fall is shown before the defeat page. */
const FALL_TIME = CAPTURE.fall;

const levelOf = (quality: Quality) => (quality === 'auto' ? quality : CHOSEN[quality]);

const { map: MAP, name: PLACE } = startPlace();
const PRESET = presetDifficulty();
const firstGame = () => newGame({ seed: randomWord(), area: MAP, difficulty: PRESET ?? SUGGESTED });

/**
 * Time in a frame for getting things ready, in ms: until the game can be played, after that behind a page, and in play.
 * One step is always made, however long it takes. A thumb gets its answer between two frames.
 */
const READY = { first: 50, page: 6, play: 0 };

/** The voices of animals, as a pitch. */
const PITCH: Record<AnimalKind, number> = { crab: 1.8, hare: 1.4, deer: 1, boar: 0.6 };

/** What the four blows of the Warden sound like as they are raised (`cues.ts`). */
const BLOW_SOUNDS: Record<Blow, SoundName> = { swing: 'bough', slam: 'hoist', burst: 'well', rush: 'stamp' };
/** What work at a structure sounds like. */
const WORK_SOUNDS: Record<WorkVerb, SoundName> = { build: 'chop', repair: 'chop', feed: 'rustle', hang: 'rustle', take: 'open', store: 'open', sleep: 'rustle' };

/** Seconds between two saves, in play or with the bag or a box open. */
const SAVE_EVERY = 60;

/** Seconds until the world can be seen again after sleep, and ms that the marks stay toward those who come in the night. */
const WAKE_TIME = 0.8;
/** The same for those who want less flashing. They also come to another map like that, because broad daylight after a cave would light up the whole screen. */
const WAKE_SLOWLY = 2;
const NIGHT_CUE = 4000;

/** Asked once, because the scene before a raid would ask in every tick. */
const NO_SCENES = scenesOff();
const NO_TIPS = tipsOff();

type Mode = 'title' | 'playing' | 'paused' | 'defeat' | 'scene';

class Game {
  sim: Sim;
  readonly hud = new Hud();
  private at: Mode = 'title';
  private banner = new Banner();
  private glow = new BeaconGlow();
  private gathering = new GatheringGlow();
  readonly pages: Pages;
  /** Lies over whatever page is open while there is no picture, so that page is still there afterwards. */
  readonly dark = make(lostPage());
  readonly controls: Controls;
  readonly placing = new Placing();
  private link: GameLink = {
    send: (commands) => {
      this.react(applyNow(this.sim, commands));
      // The hand and the ground may look different now.
      this.engine.stale = true;
    },
    close: () => this.resume(),
    place: (tool) => this.startPlacing(tool),
    read: (id) => this.readAgain(id),
    // Whatever is heard in the bag or at a box is the player's own doing.
    sound: (name, options) => this.sound.play(name, { ...options, own: true }),
    yaw: () => this.engine.cameraYaw,
  };
  readonly menu = new Menu(this.link);
  readonly box = new BoxPage(this.link);
  /** Stops waiting for the phone's back gesture. */
  private forgetBack = () => {};
  readonly sound = new Sound();
  private signs = new Signs();
  private omens = new Omens();
  private animalSigns = new AnimalSigns();
  /** What is around the player to be heard, and the music that goes with it. */
  readonly scape = new Scape();
  private score = new Score();
  private wire = new Wire();
  private radio = new RadioWords();
  /** What a new player can do next, and the cards that explain a warning. */
  readonly steps = new FirstSteps();
  readonly cards = new Cards(this.radio);
  /** Which signals are explained. */
  readonly signalWords = new SignalWords();
  /** The one that is open. */
  private card: CardId | null = null;
  /** How far the blind hear the player. */
  readonly loudness = new Loudness();
  /** What the rain and a fire do to the player, found once for each picture. */
  private comfort: Comfort = { byFire: false, chilled: false };
  private players = {
    note: (...n: Parameters<Sound['note']>) => this.sound.note(...n),
    // Seen and heard in the same moment.
    figure: (...n: Parameters<Sound['figure']>) => {
      this.sound.figure(...n);
      if (tells(this.sim.state.difficulty, 'wire')) this.wire.show(n[0]);
      this.cards.figure(this.sim);
      // One thing to read at a time: the beacon comes over the radio too, and a card may be on its way. These words come with a later figure.
      if (!this.hud.explains && this.cards.mayTalk(this.sim, this.waits)) this.sayRadio(this.radio.heard(this.sim, this.scape.stage));
    },
  };
  private settingsPage = new SettingsPage(
    // The other two can be heard by themselves, and must stay as loud as they are while the three are compared.
    (bus) => bus === 'effects' && this.sound.play('pickup', { own: true }),
    () => this.shutSettings(),
    () => this.sound.play('tap'),
    () => this.here && (this.backup.stalled(this.here) ?? 'own'),
    () => this.settingsToBackup(),
    () => this.settingsToCredits(),
    { difficulty: () => this.here?.difficulty ?? null, set: (to) => this.setDifficulty(to) },
  );
  private clock = new FixedClock();
  readonly saves = new Saves(__BUILD__, PLACE);
  readonly backup = new Backup(__BUILD__, PLACE);
  private readonly plays = new Plays(
    maySend({ host: location.hostname, robot: navigator.webdriver, map: MAP, scene: TRIAL !== null, asked: statsAsked() }),
    () => settings.tells, () => ({ quality: settings.now.quality, level: this.engine.level.name }), __COMMIT__, PLACE,
  );
  private backupPages: BackupPages;
  /** Goes over the picture while the player sleeps. */
  private night = make('<div class="layer night"></div>');
  private shade = 0;
  /** What is left of the dark before the first picture, for those who want less flashing: broad daylight would light up the whole screen at once. */
  private dawn = settings.now.lessFlash ? 1 : 0;
  /** The game that is open has been played, so there is something to save. */
  private begun = false;
  /** Seconds since the last save, in play or with the bag or a box open. */
  private unsaved = 0;
  /** What the player has been told about why the game is not being kept. */
  private said: Trouble | null = null;
  private updates: Updates;
  /** A game has been played since this page was opened. */
  private chosen = false;
  /** The pause page is the one that a start leads to, and no other has been opened from it. */
  private untouched = false;
  /** A copy has been loaded while it was not known yet which game is on this phone. */
  private brought = false;
  /** The one that was found then has been put aside, so nothing is lost if the loaded one takes its place. `told` once the player has seen that. */
  private spared: 'untold' | 'told' | null = null;
  /** A step has not come to its end, or failed: the state may be half done. */
  private stepping = false;
  readonly pace = new Pace();
  /** Short scenes at the beginning of a game and of a survivor. The world stands still in them. */
  readonly scenes: ScenePlayer;
  /** When the one before the first raid comes. */
  readonly raidScene = new RaidScene();
  readonly placeScenes = new PlaceScenes();
  /** The scenes of the opening go on into play, and not back to the title. */
  private leads = false;
  /** When the last picture was made. */
  private last = 0;
  /** Seconds of play left until the defeat page, or null while standing. */
  private falling: number | null = null;
  private foe = { id: -1, left: 0 };
  /** Dodge was lit in the last frame, and seconds until that is felt again. */
  private warned = false;
  private quiet = 0;
  /** What is built had closed around the player in the last frame. */
  private penned = false;
  /** The tile of water that the marker is on, or -1. */
  private bank = -1;
  private statsOn = false;
  private times: number[] = [];
  private workSum = 0;
  /** How often the screen asked for a picture in that time. */
  private asked = 0;
  private darkFor = 0;
  private tries = 0;
  /** There has been a picture since the game was opened. */
  private seen: boolean;
  /** What was tapped before the world could start. It happens as soon as that can, unless another page has opened by then. */
  private wanted: { page: HTMLElement | null; b: HTMLElement; go: () => void } | null = null;
  /** The tap has asked for full screen already, and nothing but a tap may. */
  private entered = false;
  /** Plays a scene by itself to measure the phone (`src/trial`), in the place of a game that anybody keeps. Only ever there in preview builds. */
  private trial: Run | null = null;

  get mode(): Mode {
    return this.at;
  }
  /** Whatever stops the game sets this, so what is said only once cannot go by unseen, behind whichever page or call. */
  set mode(to: Mode) {
    this.at = to;
    this.hud.still(to !== 'playing');
  }

  constructor(early: Early, canvas: HTMLCanvasElement, readonly engine: Engine, sim: Sim, trial?: typeof Run) {
    this.sim = sim;
    this.mode = 'title';
    this.pages = new Pages(early.layer);
    this.updates = new Updates({
      pages: this.pages,
      atStart: () => (this.pages.name === 'title' || (this.pages.name === 'pause' && this.untouched)) && !this.pages.hasNote && !document.fullscreenElement,
      // Also while that tap waits for the game to be ready.
      chosen: () => this.chosen || this.wanted !== null,
      keep: async () => !this.begun || (!this.stepping && (await this.saves.sure(this.sim.state))),
    });
    this.backup.keep = (state) => {
      this.autosave();
      return this.saves.firmly(state);
    };
    this.backupPages = new BackupPages({
      pages: this.pages,
      backup: this.backup,
      here: () => this.here,
      dayOf: (state) => dayOf(new Sim(state)),
      keep: (state) => {
        // Closing the page now must not put the open game over this one.
        this.begun = false;
        this.brought = true;
        if (this.saves.trouble !== 'newer') this.saves.claim();
        return this.saves.replace(state, () => this.spared !== null);
      },
      load: (state) => {
        this.brought = true;
        this.offer(state);
        this.begin();
        // Found out before the game was open, when nobody was there to hear it.
        if (this.saves.trouble === 'taken') this.onTrouble('taken');
      },
      unsaved: () => this.saves.trouble !== null,
      reload: () => void reloadNewest(),
    });
    // Behind everything that can be read or pressed.
    this.hud.root.prepend(this.glow.root, this.gathering.root, this.wire.root);
    this.hud.root.append(this.banner.root);
    // Around what is there already, which must not move: a thumb may be on it.
    early.layer.before(canvas, this.night, this.hud.root);
    this.scenes = new ScenePlayer({
      engine,
      sound: this.sound,
      reached: (scene, shot) => {
        const { seed, player: { nth } } = this.sim.state;
        if (this.leads) keepReached({ seed, nth, scene, shot });
      },
      awake: () => {
        void enterFullscreen();
        this.sound.unlock();
        this.clock.reset();
      },
    });
    early.layer.after(this.scenes.root, this.dark);
    this.pages.onPress = () => this.sound.play('tap');
    this.engine.setSim(this.sim);
    this.engine.rehearse(WAKING);
    this.engine.loud = this.loudness;
    // The world stands still without a picture, and only a tap starts it again, so the player can look around first.
    this.engine.onLost = () => {
      this.forget();
      this.pause();
      this.tries = this.darkFor = 0;
      this.showDark();
    };
    this.engine.onTreeDown = (x, y) => {
      this.playAt('thud', x, y, 1, 1, true);
      this.buzz('treeDown');
    };
    this.engine.onBack = () => {
      this.seen = true;
      this.showDark();
    };
    // Some browsers refuse a picture from the start. The game then waits behind the page that says so.
    this.seen = this.engine.had;
    this.showDark();
    this.dark.querySelector('button')!.addEventListener('click', () => this.renewPicture());
    this.controls = new Controls(this.hud.stickZone, this.hud.stick);
    this.controls.bind(this.hud.button('action'), 'action');
    this.controls.bind(this.hud.button('dodge'), 'dodge');
    this.controls.bind(this.hud.button('quick'), 'quick', () => this.placing.settled);
    this.controls.bind(this.hud.button('place'), 'place');
    this.controls.onTurn = () => {
      if (this.placing.turn(this.sim)) this.sound.play('tap');
    };
    this.controls.onCancel = () => {
      if (!this.placing.on) return;
      this.placing.back(this.sim);
      this.sound.play('tap', { as: ['ui/close'] });
    };
    this.controls.onRotate = (by) => {
      this.engine.rotate(by);
      this.hud.marks.turn(by);
      this.steps.turned();
    };
    this.controls.onPause = () => {
      // The game behind that page is not the one on the phone any more.
      if (this.backupPages.loading) return;
      // The browser gives the same key to `onBack` as well, which must not close the journal behind the note or the settings behind the credits.
      if (this.pages.name === 'credits' && this.shutCredits) return hearsBack() ? undefined : this.shutCredits();
      if (this.pages.name === 'difficulty') return hearsBack() ? undefined : this.unask();
      if (this.pages.name === 'clue' || this.pages.name === 'talk' || this.pages.name === 'station' || this.choosing) return hearsBack() ? undefined : this.shutNote();
      return this.pages.name === 'settings' ? this.shutSettings() : this.mode === 'scene' ? (this.scenes.halted ? !isPortrait() && this.scenes.goOn() : this.pause()) : this.mode === 'paused' ? this.resume() : this.pause();
    };
    this.controls.onBag = () => (this.inMenu ? this.resume() : this.openBag());
    this.hud.onBarred = () => this.sound.play('tap', { as: ['ui/no'] });
    onTap(this.hud.button('rotate'), () => this.controls.onRotate(1));
    onTap(this.hud.button('pause'), () => this.pause());
    onTap(this.hud.button('skip'), () => {
      this.steps.skip();
      this.hud.showPrompt(null);
      this.hud.toast(SKIPPED);
      this.sound.play('tap', { as: ['ui/close'] });
    });
    onTap(this.hud.button('bag'), () => this.placing.settled && this.controls.onBag());
    onTap(this.hud.button('turn'), () => this.placing.settled && this.controls.onTurn());
    onTap(this.hud.button('cancel'), () => this.placing.settled && this.controls.onCancel());
    onLeaveFullscreen(() => {
      this.forget();
      // The back gesture ends up here: it closes the bag, but only a tap can go back to full screen and to the game. A call or a turned phone keeps the bag.
      if (this.inMenu && !document.hidden && !isPortrait()) this.openPause();
      else this.pause();
    });
    // A phone call can stop the sound, and older Safari only starts it from a touchend.
    document.addEventListener('touchend', () => (this.mode === 'playing' || this.scenes.running || this.inMenu || this.pages.name === 'settings') && this.sound.unlock());
    window.addEventListener('resize', () => this.layout());
    document.addEventListener('visibilitychange', () => {
      // Browsers may drop the picture of a page that nobody sees.
      if (!document.hidden) {
        this.engine.stale = true;
        return this.lookForOthers();
      }
      this.forget();
      // Phones close a hidden page without another word, so this may be the last chance.
      this.pause(true);
      this.sound.suspend();
    });
    window.addEventListener('pagehide', () => this.autosave(true));
    // With two windows side by side, the other one may be about to go on with this game.
    window.addEventListener('blur', () => this.autosave(true));
    window.addEventListener('pageshow', () => this.lookForOthers());
    window.addEventListener('storage', (e) => this.begun && this.saves.heard(e.key, e.newValue));
    this.saves.onTrouble = (t) => this.onTrouble(t);
    settings.onChange = () => this.obey();
    this.obey();
    if (__PREVIEW__ && TRIAL && TRIAL !== 'list' && trial) this.trial = this.measured(TRIAL, trial);
    this.takeTitle(early);
    // There is no game to look for, and nothing that is played here is ever kept.
    if (!TRIAL) void this.look();
    this.layout();
    requestAnimationFrame(this.frame);
  }

  /** Hands a scene that is to be measured what it needs of the game. */
  private measured(name: TrialName, trial: typeof Run): Run {
    this.begun = true;
    return new trial(name, {
      engine: this.engine, pace: this.pace, pages: this.pages,
      show: (sim) => this.show(sim),
      play: () => {
        this.statsOn = true;
        this.play();
        this.showStats();
      },
      halt: () => {
        this.halt();
        // The page that follows is no page over a game.
        this.hud.root.hidden = true;
      },
      soon: (go) => this.soon(go),
      turn: () => this.controls.onRotate(1),
    });
  }

  private showTitle(wait = false, note = ''): void {
    this.mode = 'title';
    this.titleNote = note;
    this.hud.root.hidden = true;
    this.pages.open('title', titlePage(wait, note, true, openingSeen()), this.onTitle());
    this.updates.look();
  }
  private titleNote = '';

  private onTitle() {
    const again = () => this.showTitle(false, this.titleNote);
    return {
      play: (b: HTMLElement) => (this.newHere ? this.ask(again, (to) => this.embarkOn(to)) : this.soon(() => this.embark())(b)),
      opening: this.soon(() => this.showOpening(again)),
      load: () => this.backupPages.openLoad(again),
      closeGuide: () => closeHomeGuide(this.pages.root),
      settings: () => this.openSettings(again),
    };
  }

  /** Play begins a new game, and it has not been said yet how hard that is to be. On the title there can also be somebody who has died, or sails, in a game that goes on. */
  private get newHere(): boolean {
    return !PRESET && !(__PREVIEW__ && this.trial) && !isFinal(this.sim) && !isAway(this.sim);
  }

  /**
   * Asks how hard the new game is to be, and then begins it with `go`. Until then nothing has happened to the game that was there before. `back` leads to where this was asked. Whoever comes ashore after
   * somebody has died is not asked: that is the same world.
   */
  private ask(back: () => void, go: (to: Difficulty) => void): void {
    this.sound.unlock();
    const shut = () => {
      this.forgetBack();
      this.forgetBack = () => {};
    };
    this.unask = () => {
      shut();
      if (this.pages.name === 'difficulty') back();
    };
    const pick = (to: Difficulty) => this.soon(() => {
      shut();
      go(to);
    });
    this.pages.open('difficulty', difficultyPage(!openingSeen()), { back: () => this.unask(), ...Object.fromEntries(DIFFICULTIES.map((d) => [d, pick(d)])) });
    this.forgetBack = onBack(() => {
      this.unask();
      return true;
    });
  }
  private unask = () => {};

  /** A new game that is there already, and only waits for somebody to say how hard it is. */
  private embarkOn(to: Difficulty): void {
    this.setDifficulty(to);
    this.embark();
  }

  /** The title has been there from the first moment on, and now it gets its game. Whoever was never here can start at once. */
  private takeTitle(early: Early): void {
    this.hud.root.hidden = true;
    early.tap = this.pages.adopt('title', this.onTitle());
    this.sound.given = early.audio;
    const { tapped } = early;
    early.tapped = null;
    if (!tapped) return;
    starting(tapped, false);
    early.tap(tapped);
  }

  /** All programs are built, and there is a picture: without one the player would look at an empty screen with a joystick on it. After that another game may have been opened. */
  private get startable(): boolean {
    return this.engine.ready && this.engine.drawn && this.engine.stocked;
  }

  /**
   * For a button that starts the world: at once if it can. If not, the button says so, and it happens when it can. What only a tap may ask for is asked
   * for now.
   */
  private soon(go: () => void): (b: HTMLElement) => void {
    return (b) => {
      if (this.startable) return go();
      if (this.engine.lost) return;
      void enterFullscreen();
      this.sound.unlock();
      starting(b);
      this.wanted = { page: this.pages.page, b, go };
    };
  }

  /** The tap no longer counts: the player has turned to something else. */
  private forget(): void {
    if (this.wanted) starting(this.wanted.b, false);
    this.wanted = null;
  }

  /** Gets a little further with all that has to be built, and then does what was tapped meanwhile. `spent` is what this frame has taken so far, in ms. */
  private getReady(spent: number): void {
    if (this.wanted && this.wanted.page !== this.pages.page) this.forget();
    // What a scene is made of is made in the dark before it (`ScenePlayer.step`), and nothing else may take time from its pictures.
    if (this.mode === 'playing' && !NO_SCENES && this.engine.prepared && this.raidScene.stands(this.sim) === 'open') this.engine.rehearse(GATHERING, 'later');
    if (this.mode === 'playing' && !NO_SCENES && this.engine.prepared && this.sim.area.cave?.later.warden) for (const s of [VALE_MET, WARDEN_MET]) if (!this.sim.state.finale.met.includes(s.id as 'vale' | 'warden')) this.engine.rehearse(s, 'later');
    // From the moment on that one can decide.
    if (this.mode === 'playing' && !NO_SCENES && this.engine.prepared && this.sim.area.cave?.later.warden && this.sim.state.finale.stage === 4 && !this.sim.state.finale.end) for (const s of [SILENCED, TRANSMITTED]) this.engine.rehearse(s, 'later');
    if (this.mode !== 'scene' && !this.engine.prepared) this.engine.prepare(!this.engine.ready || !this.engine.stocked ? READY.first - spent : this.mode === 'playing' ? READY.play : READY.page, this.wanted !== null);
    if (!this.wanted || !this.startable) return;
    const { go } = this.wanted;
    this.forget();
    this.entered = true;
    go();
    this.entered = false;
  }

  /** Does what the settings of this phone say, at once. Whatever is new in them belongs in here. */
  private obey(): void {
    const { left, buttons, lessShake, lessFlash, tips, quality, smooth, volumes } = settings.now;
    dress(settings.now);
    this.hud.root.classList.toggle('lefty', left);
    this.scenes.root.classList.toggle('lefty', left);
    this.hud.marks.stale = true;
    // The Kept learn where the controls are.
    this.controls.layout = { left, buttons };
    flashes.steady = lessFlash;
    this.cards.off = this.steps.off = this.signalWords.off = !tips || NO_TIPS;
    this.engine.settings.shake = lessShake ? 0 : 1;
    const level = levelOf(quality);
    if (level !== this.engine.settings.quality) {
      this.engine.settings.quality = level;
      this.engine.quality.settle();
      this.engine.applyQuality();
    }
    this.pace.capped = !smooth;
    this.sound.setVolumes(volumes);
    this.settingsPage.update();
    this.plays.obey();
    this.showStats();
  }

  /** Looks for a game to go on with, and offers it. */
  private async look(): Promise<void> {
    this.brought = false;
    this.spared = null;
    const found = await this.saves.load();
    const { state } = found;
    if (this.brought && state && !found.problem && this.spare(state)) return this.autosave();
    // Something takes the place of the game that was loaded, which must not go without a word. This only happens if localStorage told of no game, and then none is `silent`.
    const note = this.brought ? NOT_KEPT : '';
    if (found.problem === 'newer') return this.showNewer(note);
    // Somebody watches the opening once more meanwhile. A game to go on with matters more, and anything else can wait for the title.
    if (this.scenes.on && !this.begun && !state) return void (this.titleNote = found.problem || found.older ? DAMAGED : '');
    if (!this.begun) this.scenes.drop();
    if (found.problem === 'silent') return this.showSilent(state);
    if (state) {
      this.offer(state, found.older, note || (found.older ? OLDER : ''));
      this.untouched = true;
      return this.updates.look();
    }
    // Whoever is new here is about to see it.
    if (!this.begun && !scenesOff()) this.engine.rehearse(OPENING);
    // They have not waited for this.
    if (this.begun) return this.autosave();
    if (this.backupPages.isOpen) return;
    const words = found.problem || found.older ? DAMAGED : this.saves.trouble === 'blocked' ? NOT_SAVED.blocked[1] : '';
    // Nor for this. The title says it when they come back.
    if (this.pages.name === 'settings') return void (this.titleNote = words);
    if (words || this.pages.name !== 'title' || !this.pages.root.querySelector('button')) this.showTitle(false, words);
  }

  /** The game that the player has loaded stays, and the one that was found on the phone after that is put aside, as if it had been open. Not if another one lies there already: nobody has agreed to lose that. */
  private spare(found: GameState): boolean {
    if (this.backup.aside() || !this.backup.setAside(found)) return false;
    this.spared = 'untold';
    // In play they learn it on the next pause. Until the loaded game is open, the page that opens with it says so.
    if (this.begun && this.pages.name === 'pause' && !this.pages.hasNote) this.pages.note(this.pauseNote());
    return true;
  }

  /** The game as it was left, standing still, for the player to go on when they are ready. */
  private offer(state: GameState, older?: Found['older'], note = older ? OLDER : ''): void {
    // Also one that has already begun, if this game was only found after that: its page would open under a picture that stands still.
    this.scenes.drop();
    this.show(new Sim(state));
    this.begun = false;
    // Closing the game on that page neither brings anybody back nor leaves the page out.
    if (isFinal(this.sim)) return this.defeat(note);
    this.hud.root.hidden = false;
    this.hud.update(this.sim, null, 0);
    this.openPause(note, dayOf(this.sim) + (this.sim.area.cave ? '. You are in a cave' : ''));
  }

  /** The latest game cannot be read now. Nothing takes its place before the player has agreed to that. */
  private showSilent(older?: GameState): void {
    this.leave();
    this.pages.open('silent', silentPage(older && dayOf(new Sim(older)).toLowerCase()), {
      retry: () => {
        this.showTitle(true);
        void this.look();
      },
      older: () => this.offer(older!),
      new: () => this.pages.open('sure', surePage(null), { keep: () => this.showSilent(), over: this.over(() => this.showSilent()) }),
    });
  }

  private showNewer(note = ''): void {
    this.leave();
    this.pages.open('newer', newerPage(), {
      reload: () => {
        this.pages.note('Getting the new version…');
        void reloadNewest();
      },
      unsaved: (b: HTMLElement) => (this.newHere ? this.ask(() => this.showNewer(), (to) => this.embarkOn(to)) : this.soon(() => this.embark())(b)),
    });
    this.pages.note(note);
  }

  /** Leaves the game. What is open then decides how it goes on. */
  private leave(): void {
    this.begun = false;
    this.plays.drop();
    this.shutBag();
    this.scenes.drop();
    this.mode = 'title';
    this.hud.root.hidden = true;
    // Hidden, a message would begin anew with whatever game goes on.
    this.hud.forget();
    this.controls.enabled = false;
    this.controls.release();
  }

  /**
   * Keeps the game. Everything that is worth a save of its own calls this: sleep, a defeat, and the way in or out of a cave. `last` if the
   * page may be gone at any moment.
   */
  autosave(last = false): void {
    if (!this.begun || this.stepping) return;
    this.unsaved = 0;
    this.saves.save(this.sim.state, last);
    this.plays.look(this.sim.state);
    if (last) this.plays.away();
  }

  private onTrouble(t: Trouble): void {
    if (t !== 'taken' || !this.begun) return;
    this.leave();
    this.sound.suspend();
    this.pages.open('taken', takenPage(), { here: () => this.look() });
  }

  /**
   * Says that the game is not being kept, wherever the player is once that is known, and takes it back when it is over. In play the message goes
   * by, and a small sign stays. This looks in every frame instead of waiting for `onTrouble`, because a save that fails is found out after the page
   * for a pause or a new day has opened, and often while nobody sees it. A hidden page has no frames. What can be done about it is on the pause page.
   */
  private sayTrouble(): void {
    const { trouble } = this.saves;
    this.hud.showUnsaved(trouble !== null);
    if (trouble === this.said || trouble === 'taken') return;
    if (this.mode === 'playing') {
      if (trouble) this.hud.toast(NOT_SAVED[trouble][0]);
    } else if (this.pages.name === 'pause') this.pages.note(this.pauseNote());
    // The news of the night leaves no room for all of it.
    else if (this.pages.name === 'woke') this.pages.note(trouble ? `${NOT_SAVED[trouble][0]}. The pause page says more.` : '');
    else if (this.pages.name === 'captured' || this.pages.name === 'defeat' || this.pages.name === 'after') this.pages.note(trouble ? `${NOT_SAVED[trouble][0]}.` : '');
    else return;
    this.said = trouble;
  }

  /** `next` stands for the version that the next start gets, if it is another one. A game that is played goes on in this one. */
  onNewVersion(next: string | null): void {
    this.updates.hear(next);
  }

  private lookForOthers(): void {
    if (this.begun) void this.saves.check();
  }

  /** The way into a game that has just begun. */
  private embark(): void {
    if (this.engine.lost) return;
    if (__PREVIEW__ && this.trial) return this.trial.begin();
    if (isFinal(this.sim)) return this.defeat();
    if (isAway(this.sim)) return this.sail();
    this.tell([OPENING, WAKING]);
  }

  /** Shows these before play goes on. `from` is the shot to begin with. */
  private tell(scenes: readonly Scene[], from = 0): void {
    if (scenesOff()) return this.play();
    this.stage(scenes, true, from, () => {
      keepReached(null);
      // Eyes that are still shut open in play.
      this.wakeFrom(this.scenes.dark);
      this.play();
    });
    if (scenes.includes(OPENING)) keepSeen();
    // From the first moment on this is the game that is kept, so closing it now loses neither the game nor the place in the scene.
    if (!this.begun) this.begin();
    this.foresee();
  }

  /** The opening once more, for its own sake. */
  private showOpening(back: () => void): void {
    this.stage([OPENING], false, 0, () => {
      this.sound.suspend();
      back();
    });
  }

  /** The scene before the first raid, and back to where they were. No tap has led here, so nothing is asked for that only a tap may ask for. */
  private tellRaid(): void {
    const { from } = this.sim.state.attention.raid!;
    const way = Math.atan2(Math.cos(from), Math.sin(from));
    this.interlude(gatheringScene(way - this.engine.cameraYaw, way, { rain: skyOver(this.sim) === 'rain', fire: this.sim.lamps.some((l) => !l.carried && l.area === this.sim.area.id) }), () => {
      // The scene shows what is coming, and not what to do.
      if (!this.cards.off && this.mode === 'playing') this.instruct(AFTER_SCENE);
    });
  }

  /** The first time that anybody in this game sees Vale or wakes the Warden. The sim has already put down that it has happened. */
  private meet(e: Extract<SimEvent, { type: 'met' }>): void {
    if (scenesOff() || this.engine.lost) return;
    const { x, y } = this.sim.state.player;
    this.interlude((e.who === 'vale' ? valeScene : wardenScene)([e.x - x, e.y - y], this.engine.cameraYaw));
  }

  /** The first time in a cave its scene comes with the first picture of it, before anybody in there has moved. On the way to the beacon the ground behind it is made. */
  private lookAhead(): void {
    const cave = this.placeScenes.arrives(this.sim);
    if (cave) this.interlude(caveScene(cave, this.engine.cameraYaw));
    else this.engine.foresee(this.placeScenes.expects(this.sim) ? sceneAtBeacon(this.sim) : null);
  }

  /** A scene in the middle of play, and back to where they were. */
  private interlude(scene: Scene, then = () => {}): void {
    const untapped = (go: () => void) => {
      this.entered = true;
      go();
      this.entered = false;
    };
    untapped(() => this.stage([scene], false, 0, () => {
      this.wakeFrom(this.scenes.dark);
      untapped(() => this.play());
      then();
    }));
  }

  private stage(scenes: readonly Scene[], leads: boolean, from: number, done: () => void): void {
    if (this.engine.lost) return;
    if (!this.entered) void enterFullscreen();
    this.sound.unlock();
    // A stage of its own is made in the dark, a little in each frame, and what else is missing can wait for the page after it.
    if (scenes.some((s) => s.shots.some((o) => o.set === 'world'))) this.engine.finish();
    this.shutBag();
    this.pages.close();
    this.mode = 'scene';
    this.leads = leads;
    this.hud.root.hidden = true;
    this.controls.enabled = false;
    this.controls.release();
    this.engine.quality.settle();
    this.scenes.play(scenes, done, from);
  }

  /** The way from the first fall to the cell. The survivor is there already, and the game has been saved there: whatever ends this, it ends on the page that says how to get out. */
  private carryOff(cause: Cause): void {
    if (scenesOff() || this.engine.lost) return this.wakeInCell(cause);
    this.leaveMap();
    // No tap leads here, so nothing may ask for full screen.
    this.entered = true;
    this.stage([TAKEN], false, 0, () => {
      this.hud.root.hidden = false;
      this.wakeInCell(cause);
    });
    this.entered = false;
  }

  /** From the last fall to the page that says who has died. The game has been saved with the end in it when they fell, so whatever ends this, it ends on that page. */
  private passAway(): void {
    this.falling = null;
    if (scenesOff() || this.engine.lost) return this.defeat();
    this.leaveMap();
    // No tap leads here either.
    this.entered = true;
    this.stage([this.engine.endOfSurvivor()], false, 0, () => this.defeat());
    this.entered = false;
  }

  /** What may come at any moment is made while there is nothing else to do, behind all that a fight could ask for. */
  private foresee(): void {
    if (!scenesOff() && !this.sim.state.player.captured) this.engine.rehearse(TAKEN, 'later');
  }

  /** What is left of the scene that this survivor was in when the game was closed. Only until they have moved. */
  private get rest(): [Scene[], number] | null {
    const { seed, tick, player } = this.sim.state;
    const at = tick === player.ashore.tick && !isFinal(this.sim) ? readReached(seed, player.nth) : null;
    if (at?.scene === OPENING.id) return [[OPENING, WAKING], at.shot];
    return at?.scene === WAKING.id ? [[WAKING], at.shot] : null;
  }

  play(): void {
    if (this.engine.lost) return;
    // Somebody has gone to the title page from the one that tells of a death.
    if (isFinal(this.sim)) return this.defeat();
    if (isAway(this.sim)) return this.sail();
    this.hud.root.hidden = false;
    this.controls.hint();
    this.start();
  }

  private start(): void {
    // The game was closed after somebody had decided and before they were back.
    if (isAway(this.sim)) return this.sail();
    if (!this.entered) void enterFullscreen();
    this.sound.unlock();
    this.engine.finish();
    this.scenes.drop();
    this.shutBag();
    // Also after the game was closed on that page: nothing else says how to get out, and that the next defeat is the last.
    const { waking } = this.sim.state.player;
    if (waking && this.pages.name !== 'captured') return this.wakeInCell(waking);
    // However it was closed: by its button, a key or the phone's back gesture.
    if (this.card && this.pages.name === 'card') this.cards.read(this.sim, this.card);
    this.cards.begin(this.card !== null || this.mode === 'scene');
    this.card = null;
    this.steps.begin();
    if (this.spared && this.pages.name === 'pause') this.spared = 'told';
    this.pages.close();
    this.mode = 'playing';
    this.raidScene.begin();
    this.placeScenes.begin();
    this.controls.enabled = !this.sim.state.player.defeated;
    this.clock.reset();
    this.engine.quality.settle();
    if (!this.begun) this.begin();
    this.foresee();
    const { player, tick } = this.sim.state;
    if (tick - player.ashore.tick < ASHORE.tells * TICK_RATE) this.banner.introduce(player);
    // Whoever has just been woken by them must know where to look, also after closing the game at that moment. Not through `playAt`: they may still be
    // farther off than anything is heard.
    const foes = besiegers(this.sim).map((k) => this.engine.bearing(k.x, k.y));
    for (const b of foes) this.point('woken', b, 'threat', NIGHT_CUE);
    if (foes[0]) this.sound.play('call', { pan: foes[0].right / foes[0].dist, behind: this.behind(foes[0]) });
  }

  /** From here on the game that is open is the one that this page keeps. */
  private begin(): void {
    this.begun = this.chosen = true;
    if (this.saves.trouble !== 'newer') this.saves.claim();
    this.autosave();
    const { state } = this.sim;
    // Another tab may have the later game that this one is behind of.
    this.backup.goOn(state, () => this.saves.firmly(state).then(() => this.saves.trouble !== 'taken'));
    void askToStay();
  }

  /** `last` if the page may be gone at any moment. */
  pause(last = false): void {
    if (__PREVIEW__ && this.trial) return this.trial.stop();
    // Whatever stops the game also ends a press in the bag that is held down.
    this.menu.release();
    this.scenes.halt();
    const played = this.mode === 'playing';
    if (played) this.openPause();
    this.autosave(last);
    if (played) this.copyAway();
  }

  /** Renews the backup, if there is one. Only while the world stands still, so that not even a frame waits for it. */
  private copyAway(): void {
    if (!this.stepping) this.backup.auto(this.sim.state);
  }

  private halt(): void {
    this.mode = 'paused';
    this.controls.enabled = false;
    this.controls.release();
    this.placing.release();
    // Once more, without the marker on what the player could act on.
    this.engine.stale = true;
  }

  openBag(): void {
    this.openMenu('bag', this.menu.root, () => this.menu.open(this.sim));
  }

  private openCook(recipe: RecipeId, fire: number): void {
    this.openMenu('bag', this.menu.root, () => this.menu.open(this.sim, { recipe, fire }));
  }

  private openBox(id: number, taken?: Loot): void {
    this.openMenu('box', this.box.root, () => this.box.open(this.sim, id, taken));
  }

  /** The bag or a box is open, and a tap on it can lead back to the game. */
  private get inMenu(): boolean {
    return this.pages.name === 'bag' || this.pages.name === 'box';
  }

  private openMenu(name: 'bag' | 'box', page: HTMLElement, fill: () => void): void {
    if (this.mode !== 'playing' || this.sim.state.player.defeated || (__PREVIEW__ && this.trial)) return;
    this.halt();
    this.pages.show(name, page);
    this.sound.play('tap', { as: ['ui/open'] });
    fill();
    this.forgetBack = onBack(() => {
      // From a note back to the journal.
      if (this.pages.name === 'clue') {
        this.shutNote();
        return false;
      }
      this.resume();
      // Not while another page lies over this one.
      return this.pages.name !== name;
    });
    this.autosave();
  }

  /** Something with a note on it. The world stands still for it at once: nobody is hurt while they read. */
  private readFound(id: ClueId, first: boolean): void {
    this.sound.play('rustle', { own: true });
    if (this.mode !== 'playing' || this.sim.state.player.defeated) return;
    this.halt();
    this.wire.clear();
    this.shutNote = () => {
      if (this.pages.name !== 'clue') return;
      this.resume();
      // Not if it could not go on, as with the phone upright.
      if (first && this.mode === 'playing') this.hud.toast('It is in your journal now');
    };
    this.pages.open('clue', notePage(id, 'Go on'), { back: () => this.shutNote() }, true);
    this.forgetBack = onBack(() => {
      this.shutNote();
      return this.pages.name !== 'clue';
    });
    // Also if the game is closed on this page: then it waits in the journal, as something new.
    this.autosave();
  }

  /** Something happens for the first time. The world stands still until the player has read what it is and what to do. */
  private explain(card: CardId): void {
    this.halt();
    this.wire.clear();
    this.card = card;
    this.pages.open('card', cardPage(this.cards.wordsOf(this.sim, card)), { on: () => this.resume() }, true);
    // The same as with the message that it stands for.
    if (card === 'need') this.sound.play('warn');
    else this.sound.play('tap', { as: ['ui/open'] });
    this.forgetBack = onBack(() => {
      this.resume();
      return this.pages.name !== 'card';
    });
    this.autosave();
  }

  /** Says something that is said only once, so it stays longer and waits while the game stands still. */
  private instruct(text: string): void {
    this.hud.toast(text, false, LINES.stays);
    this.cards.spoke();
  }

  /** How it stands with the scene before the first raid. Without scenes a card has to say it. */
  private get waits() {
    const stands = this.raidScene.stands(this.sim);
    return NO_SCENES && stands === 'open' ? 'missed' : stands;
  }

  /** The same from the journal, which is still there behind it. */
  private readAgain(id: ClueId): void {
    this.sound.play('rustle', { own: true });
    this.shutNote = () => {
      if (this.pages.name !== 'clue') return;
      this.pages.show('bag', this.menu.root);
      this.menu.back();
    };
    this.pages.open('clue', notePage(id, 'Back'), { back: () => this.shutNote() });
  }
  /** The way back from a note or from Vale, whatever is behind it. */
  private shutNote = () => {};

  /** Vale talks, a few sentences at a time. The world stands still for it like for a note, and any way out leads back to it. */
  private talk(id: TalkId): void {
    if (this.mode !== 'playing' || this.sim.state.player.defeated) return;
    this.halt();
    this.wire.clear();
    this.shutNote = () => this.pages.name === 'talk' && this.resume();
    const turn = (nth: number) => this.pages.open('talk', talkPage(id, nth), { on: () => turn(nth + 1), leave: () => this.shutNote() }, true);
    turn(0);
    this.forgetBack = onBack(() => {
      this.shutNote();
      return this.pages.name !== 'talk';
    });
    this.autosave();
  }

  /** What somebody has dialled at the screen and not told it yet, or told it wrongly. For as long as the game is open. */
  private told: { of: Sim | null; count: number[] } = { of: null, count: [] };

  /** At the screen in the Tidewell. The world stands still for it like for a note. `first` if nobody has read it before: then what it says comes before what it asks. */
  private useScreen(first: boolean): void {
    if (this.mode !== 'playing' || this.sim.state.player.defeated) return;
    if (poweredAt(this.sim, 'tidewell') === undefined) return;
    this.halt();
    this.wire.clear();
    /** The safe opens when they look up again, so that nobody misses it. */
    let opens: Extract<SimEvent, { type: 'gate' }> | undefined;
    this.shutNote = () => {
      if (this.pages.name !== 'station') return;
      this.resume();
      if (opens) {
        this.engine.onEvents([opens]);
        this.react([opens]);
      }
      opens = undefined;
    };
    const back = () => this.shutNote();
    const open = (html: string, actions: Record<string, () => void>) => this.pages.open('station', html, { back, ...actions }, true);
    const by = () => this.sim.state.puzzles.tidewell?.by;
    const last = () => open(screenPage('rennPower', { does: 'older', says: 'Older' }, by() ? relieved(by()!) : ''), { older: () => open(screenPage('agnesKeys', { does: 'newer', says: 'Newer' }), { newer: last }) });
    if (this.told.of !== this.sim) this.told = { of: this.sim, count: ROUND.rooms.map(() => 0) };
    const { count } = this.told;
    const asks = () => {
      const page = countPage(count, {
        back,
        again: () => page1(),
        turned: (on) => this.sound.play('tap', on ? {} : { as: ['ui/no'] }),
        report: () => {
          const events = applyNow(this.sim, [{ type: 'report', count }]);
          opens = events.find((e) => e.type === 'gate');
          // What the safe does is heard once it can be seen.
          this.react(events.filter((e) => e !== opens));
          if (!opens) return sayWrong(page);
          this.sound.play('agrees');
          open(relievedPage(by() ?? ''), { on: () => open(screenPage('rennPower'), {}) });
          this.autosave();
        },
      });
      this.pages.show('station', page, true);
    };
    const page1 = () => open(screenPage('agnesKeys', { does: 'on', says: 'Go on' }), { on: asks });
    if (isDone(this.sim, 'tideCount')) last();
    else if (first) page1();
    else asks();
    this.sound.play('tap', { as: ['ui/open'] });
    this.forgetBack = onBack(() => {
      this.shutNote();
      return this.pages.name !== 'station';
    });
    this.autosave();
  }

  /** The page of a station at which there is no more to do than to read. The world stands still for it. */
  private useStation(show: (open: (page: string | HTMLElement, actions?: Record<string, () => void>) => void) => void): void {
    if (this.mode !== 'playing' || this.sim.state.player.defeated) return;
    this.halt();
    this.wire.clear();
    this.shutNote = () => this.pages.name === 'station' && this.resume();
    const back = () => this.shutNote();
    show((page, actions = {}) => (typeof page === 'string' ? this.pages.open('station', page, { back, ...actions }, true) : this.pages.show('station', page, true)));
    this.sound.play('tap', { as: ['ui/open'] });
    this.forgetBack = onBack(() => {
      this.shutNote();
      return this.pages.name !== 'station';
    });
    this.autosave();
  }
  /** The desk of the stores, where the newer of two pages is on top. */
  private readDesk(open: (page: string, actions: Record<string, () => void>) => void): void {
    const newer = () => open(screenPage('hughSupper', { does: 'older', says: 'Older' }, SAID.stores), { older: () => open(screenPage('hughTools', { does: 'newer', says: 'Newer' }), { newer }) });
    newer();
  }
  /** The supper bell, as long as nobody has rung it rightly. Once somebody has, one press does all of it. */
  private useBell(): void {
    let heard: readonly SimEvent[] = [];
    this.useStation((open) => {
      const page = bellPage({
        back: () => this.shutNote(),
        rung: (long) => this.sound.play(long ? 'bellLong' : 'bellShort', { own: true }),
        told: (rhythm) => {
          const events = applyNow(this.sim, [{ type: 'ring', rhythm }]);
          if (!events.some((e) => e.type === 'solved')) return sayNobody(page);
          // What it sets off is seen and heard once the page is out of the way, and that goes by itself.
          heard = events;
          this.autosave();
          this.shutNote();
        },
      });
      open(page);
    });
    const shut = this.shutNote;
    this.shutNote = () => {
      shut();
      const events = heard;
      heard = [];
      if (!events.length) return;
      this.engine.onEvents(events);
      this.react(events);
    };
  }

  /** The board of the Sump. A lever moves and is heard at once. What that has set off elsewhere is seen and heard, and told, as soon as they look up again. */
  private useBoard(): void {
    const { sim } = this;
    const before = pumpsOn(sim);
    const later: SimEvent[] = [];
    this.useStation((open) => open(boardPage(() => ({ up: sim.state.sump.up, wire: !isDone(sim, 'sumpWire'), left: ((left) => left === null ? null : left / SUMP.back)(mastBack(sim)) }), {
      back: () => this.shutNote(),
      pull: (lever) => {
        const events = applyNow(sim, [{ type: 'pull', lever }]);
        const did = events.find((e) => e.type === 'board')?.did;
        later.push(...events.filter((e) => e.type !== 'board'));
        if (!did) return undefined;
        const no = did === 'drops' || did === 'wired' || did === 'keeps';
        this.sound.play(did === 'unwound' ? 'winds' : no ? 'drops' : 'clack', { own: true });
        this.buzz(no ? 'refused' : lever === 'mast' ? 'treeDown' : 'placed');
        return did;
      },
    })));
    const shut = this.shutNote;
    this.shutNote = () => {
      if (this.pages.name !== 'station') return;
      shut();
      const events = later.splice(0);
      this.engine.onEvents(events);
      this.react(events);
      const now = pumpsOn(sim);
      // They stand in another part of the cave, and come through the rock.
      if (now !== before) this.sound.play(now > before ? 'pumpUp' : 'pumpDown', { dull: true });
      const says = pumpsSay(sim, before);
      if (says) this.hud.tellOf(says);
    };
  }

  /** The screen in the pit: two pages, the question, and the change of the shift. What comes of that is seen once the page has gone, and it goes by itself. */
  private useShift(first: boolean): void {
    const { sim } = this;
    let events: readonly SimEvent[] = [];
    const over = isDone(sim, 'sumpShift');
    this.useStation((open) => {
      const on = { does: 'on', says: 'Go on' };
      const agnes = () => open(screenPage('agnesMasks', [{ does: 'newer', says: 'Newer' }, ...(over ? [] : [on])], over ? wasOnShift(sim.state.puzzles.sump?.by ?? '') : ''), { newer: vale, on: asks });
      const vale = () => open(screenPage('valeKept', [{ does: 'older', says: 'Older' }, ...(over ? [] : [on])]), { older: agnes, on: asks });
      const asks = () => {
        const page = shiftPage({
          back: () => this.shutNote(),
          again: agnes,
          name: (who) => {
            if (who !== SHIFT.on) {
              this.react(applyNow(sim, [{ type: 'relieve', who }]));
              return sayNotOn(page, who);
            }
            this.sound.play('agrees');
            open(onShiftPage(who), { relieve: () => {
              events = applyNow(sim, [{ type: 'relieve', who }]);
              this.autosave();
              this.shutNote();
            } });
          },
        });
        open(page);
      };
      if (over || first) agnes();
      else asks();
    });
    const shut = this.shutNote;
    this.shutNote = () => {
      if (this.pages.name !== 'station') return;
      shut();
      const now = events;
      events = [];
      if (!now.length) return;
      this.engine.onEvents(now);
      this.react(now);
      this.hud.tellOf('relieved', sim.state.player.name);
    };
  }

  /** The beacon has less for a while. It is heard in the radio, so whoever has none only sees what the Kept do. */
  private hearThin(seconds: number): void {
    const from = heardFrom(this.sim);
    if (!from || withoutRadio(this.sim)) return;
    const b = this.engine.bearing(from.x, from.y);
    this.point('thin', b, 'thin', seconds * 1000);
    this.sound.play('thin', this.fromAfar(b));
  }

  /** One of the two pages of the choice is open. */
  private get choosing(): boolean {
    return this.pages.name === 'choice' || this.pages.name === 'surely';
  }

  /** At the root. The world stands still, and until the last button has been pressed nothing has happened: every other way out of here leads back into the room. */
  private choose(): void {
    if (this.mode !== 'playing' || !canChoose(this.sim, 'silence')) return;
    this.halt();
    this.wire.clear();
    this.shutNote = () => this.choosing && this.resume();
    const not = () => this.shutNote();
    const sure = (end: EndId) => (b: HTMLElement) => {
      const { left, width } = b.getBoundingClientRect();
      const where = end === 'transmit' ? tellWhere(this.sim) : null;
      this.pages.open('surely', surelyPage(end, left + width / 2 < window.innerWidth / 2 ? 'left' : 'right', where), {
        do: () => this.decide(end),
        lead: () => {
          applyNow(this.sim, [{ type: 'seek' }]);
          not();
          this.autosave();
        },
        not,
      }, true);
    };
    this.pages.open('choice', choicePage(this.sim.state.seed, canChoose(this.sim, 'transmit')), { silence: sure('silence'), transmit: sure('transmit'), not }, true);
    this.sound.play('tap', { as: ['ui/open'] });
    this.forgetBack = onBack(() => {
      this.shutNote();
      return !this.choosing;
    });
    this.autosave();
  }

  /** There is no way back from here. It is in the save before anything of it is shown. */
  private decide(end: EndId): void {
    if (this.engine.lost) return;
    applyNow(this.sim, [{ type: 'choose', end }]);
    if (!isAway(this.sim)) return;
    this.forgetBack();
    this.autosave(true);
    this.copyAway();
    this.sail();
  }

  /** From the choice to the shore: the scene, the credits, and what is different. Wherever the game was closed in between, it goes on there. */
  private sail(): void {
    const { finale: { end } } = this.sim.state;
    if (!end || this.engine.lost) return;
    if (!this.begun) this.begin();
    if (end.at === 'away') return this.credit();
    const arrive = () => {
      applyNow(this.sim, [{ type: 'left' }]);
      this.autosave(true);
      this.credit();
    };
    if (scenesOff()) return arrive();
    this.leaveMap();
    this.stage([endingScene(end.choice, outside(this.sim))], false, 0, arrive);
  }

  private credit(): void {
    this.stay();
    this.pages.open('credits', creditsPage(this.sim, 'Go on'), { on: () => this.tellAfter() }, true);
  }

  private tellAfter(): void {
    this.stay();
    this.pages.open('after', afterPage(this.sim.state.finale.end!.choice), {
      back: this.soon(() => this.turnBack()),
      new: () => this.pages.open('sure', surePage(dayNumber(this.sim)), { keep: () => this.tellAfter(), over: this.over(() => this.tellAfter()) }),
    }, true);
    this.said = null;
  }

  /** On a page that is not over the game: there is nobody in it to be seen. */
  private stay(): void {
    this.shutBag();
    this.mode = 'defeat';
    this.hud.root.hidden = true;
    // What was said last belongs to another place and day.
    this.hud.forget();
    this.controls.enabled = false;
    this.shade = 1;
  }

  /** The tender puts in at the island again, and the game goes on. */
  private turnBack(): void {
    if (this.engine.lost) return;
    this.react(applyNow(this.sim, [{ type: 'return' }]));
    this.play();
  }

  /** The credits once more, from the settings. */
  private openCredits(again: () => void): void {
    this.forgetBack();
    const { end } = this.sim.state.finale;
    this.shutCredits = () => {
      this.forgetBack();
      this.forgetBack = () => {};
      this.shutCredits = null;
      if (this.pages.name === 'credits') again();
    };
    this.pages.open('credits', creditsPage(end && this.here ? this.sim : null, 'Back'), { on: () => this.shutCredits?.() });
    this.forgetBack = onBack(() => {
      this.shutCredits?.();
      return true;
    });
  }
  /** Null if the credits are not open, or if they lead on and not back. */
  private shutCredits: (() => void) | null = null;

  private startPlacing(tool: Tool): void {
    this.resume();
    this.placing.start(this.sim, tool);
  }

  /** The game that is open, or null if there is none to speak of. */
  private get here(): GameState | null {
    return this.mode === 'title' && !isFinal(this.sim) ? null : this.sim.state;
  }

  private openSettings(again: () => void): void {
    this.sound.unlock();
    // In this order, because the page measures what there is room for.
    this.pages.show('settings', this.settingsPage.root);
    this.settingsPage.open();
    this.shutSettings = () => {
      this.forgetBack();
      this.forgetBack = () => {};
      // Something more urgent may have taken its place.
      if (this.pages.name === 'settings') again();
    };
    this.settingsToBackup = () => {
      this.forgetBack();
      this.forgetBack = () => {};
      this.backupPages.open(() => {
        this.openSettings(again);
        this.settingsPage.showHome();
      });
    };
    this.settingsToCredits = () => this.openCredits(() => this.openSettings(again));
    this.forgetBack = onBack(() => {
      this.shutSettings();
      return true;
    });
  }
  private shutSettings = () => {};
  private settingsToBackup = () => {};
  private settingsToCredits = () => {};

  private shutBag(): void {
    if (this.inMenu) this.sound.play('tap', { as: ['ui/close'] });
    this.forgetBack();
    this.forgetBack = () => {};
    this.menu.closed();
    // What was made, used or put down in it happened while the world stood still, so no other save has it.
    if (this.inMenu) this.autosave();
  }

  private openPause(note = '', day = ''): void {
    const again = () => this.openPause(note, day);
    this.untouched = false;
    this.halt();
    // It is there only while it sounds.
    this.wire.clear();
    this.shutBag();
    this.pages.open('pause', pausePage(day, this.sim.state.player.name), {
      resume: this.soon(() => this.resume()),
      settings: () => this.openSettings(again),
      backup: () => this.backupPages.open(again),
      update: () => void this.updates.press(again),
      new: () => this.pages.open('sure', surePage(dayNumber(this.sim)), { keep: again, over: this.over(again) }),
      stats: () => {
        this.statsOn = !this.statsOn;
        this.showStats();
      },
      // Not a link: the browser clicks once more after a tap has opened this page, and whatever link had come to lie there would lead out of the game.
      ...(__PREVIEW__ && { measure: () => location.assign('?scene') }),
    });
    this.pages.note(note || this.pauseNote());
    this.updates.look();
    this.said = this.saves.trouble;
  }

  /** What is wrong with keeping the game, the worse first. There is room for one. */
  private pauseNote(): string {
    const { trouble } = this.saves;
    if (trouble && trouble !== 'taken') return NOT_SAVED[trouble][1];
    return this.backupPages.note(this.sim.state) || (this.spared === 'untold' ? PUT_ASIDE : '');
  }

  resume(): void {
    if (__PREVIEW__ && this.trial) return;
    // Not from the keyboard while a new version is about to open.
    if (this.mode === 'paused' && this.pages.name !== 'update' && !this.engine.lost && !isPortrait()) {
      const { rest } = this;
      if (rest) this.tell(...rest);
      else this.start();
    }
  }

  private showDark(): void {
    this.dark.hidden = !this.engine.lost;
    const [title, text] = lostText(this.tries, this.seen);
    this.dark.querySelector('h2')!.textContent = title;
    this.dark.querySelector('p')!.textContent = __PREVIEW__ && this.trial && this.seen ? lostInScene(this.tries) : text;
    // A picture that was there comes back quickest if the browser is left alone for a moment.
    this.dark.querySelector('button')!.hidden = this.seen && !this.tries;
  }

  private renewPicture(): void {
    this.darkFor = 0;
    this.tries++;
    if (!this.engine.renew()) this.showDark();
  }

  /** The button that begins a new game in the place of the one that is there. `keep` goes back to that. */
  private over(keep: () => void): (b: HTMLElement) => void {
    return PRESET ? this.soon(() => this.restart()) : () => this.ask(keep, (to) => this.restart(to));
  }

  private restart(to = PRESET ?? SUGGESTED): void {
    if (this.engine.lost) return;
    this.show(firstGame());
    this.begun = false;
    this.embarkOn(to);
  }

  private show(sim: Sim): void {
    this.sim = sim;
    this.engine.setSim(sim);
    this.banner.clear();
    // The next frame of play shows and sounds what belongs to this game.
    this.leaveMap();
    this.hud.forget();
    this.omens = new Omens();
    this.score = new Score();
    this.radio.begin();
    this.signalWords.begin();
    this.placing.stop();
    this.falling = null;
    this.foe.left = this.shade = this.unsaved = 0;
    this.stepping = false;
  }

  /** The night is over, one way or another. The world waits until the player has read what happened. */
  private wake(e: Extract<SimEvent, { type: 'woke' }>): void {
    this.halt();
    this.shade = 1;
    this.pages.open('woke', wokePage(e, dayNumber(this.sim)), { up: this.soon(() => this.resume()) });
    // Also if it has been said before: another day is not being kept.
    this.said = null;
  }

  /** The same after the first defeat, but for where they are. */
  private wakeInCell(cause: Cause): void {
    this.halt();
    this.shade = 1;
    this.leaveMap();
    this.hud.forget();
    this.pages.open('captured', capturedPage(cause), { up: this.soon(() => this.resume()) });
    this.said = null;
  }

  /** The journal of somebody who came before. The game waits for as long as it is open. */
  private read(nth: number): void {
    const of = this.sim.state.fallen.find((o) => o.nth === nth);
    if (!of) return;
    const map = !this.sim.area.cave;
    this.halt();
    this.pages.open('journal', journalPage(this.sim, of, map), { up: () => this.resume(), map: () => this.turnToMap(nth) });
    this.sound.play('tap', { as: ['ui/open'] });
    this.forgetBack = onBack(() => {
      this.resume();
      return this.pages.name !== 'journal';
    });
    this.autosave();
  }

  /** From the journal to where its writer lies, without a step of the game in between. */
  private turnToMap(nth: number): void {
    this.resume();
    this.openMenu('bag', this.menu.root, () => this.menu.open(this.sim, undefined, nth));
  }

  /** Whatever told of the other map or game: the glow of its beacon and in its trees, a trace of its radio, marks for its sounds. */
  private leaveMap(): void {
    this.glow.update(null, 0, 0);
    this.gathering.update(null, 0, 0);
    this.wire.clear();
    this.loudness.clear();
    this.hud.leaveMap();
  }

  private layout(): void {
    this.engine.resize();
    // It says whether there is room for larger buttons.
    this.settingsPage.update();
    if (!isPortrait()) return;
    this.forget();
    this.pause();
  }

  private frame = (now: number): void => {
    requestAnimationFrame(this.frame);
    if (this.mode === 'playing') this.asked++;
    if (__PREVIEW__ && this.trial) this.trial.asked(now);
    // Nothing else happens in a call without a picture. What the player does arrives as events and waits, and the time counts toward the next one.
    if (!this.pace.draws(now)) return;
    const ms = Math.max(0, now - this.last);
    this.last = now;
    const dt = Math.min(0.1, ms / 1000);
    const start = performance.now();
    if (this.begun && !this.stepping) this.plays.pass(ms, this.mode === 'playing' || this.mode === 'scene', this.sim.state);
    if (this.engine.lost) {
      // One long gap, such as a visit to another app, is not waiting: the browser needs its moment after that.
      this.darkFor += Math.min(ms, 1000);
      if (this.darkFor >= RETRY_PICTURE) this.renewPicture();
    }
    // Not the frame of the last blow: a slow one would use up the whole fall before any of it is drawn.
    const wasFalling = this.falling !== null;
    if (this.mode === 'playing' && this.engine.stocked && !NO_SCENES) this.lookAhead();
    if (this.mode === 'playing') {
      // Opening a box pauses the game in the middle of a slow frame, and so does the end of a night: nothing may happen before the player has got up.
      // Another map waits for its picture.
      for (let n = this.clock.advance(ms / 1000); n > 0 && this.mode === 'playing' && this.engine.stocked; n--) {
        const command = this.placing.step(this.sim, this.controls.thumb('place'));
        if (command) this.controls.send(command);
        const busy = this.placing.tool !== null || this.controls.busy;
        const input = __PREVIEW__ && this.trial ? { ...this.trial.input(this.sim), view: this.engine.cameraYaw, layout: this.controls.layout } : this.controls.take(this.engine.cameraYaw);
        if (!NO_SCENES && this.raidScene.due(this.sim, input, busy, this.engine.has(GATHERING))) {
          this.tellRaid();
          break;
        }
        if (!NO_SCENES && this.placeScenes.atBeacon(this.sim, input, busy, this.engine.prepared && this.engine.laidOut && !this.banner.box)) {
          this.interlude(sceneAtBeacon(this.sim));
          break;
        }
        const card = this.cards.step(this.sim, input, busy, this.hud.speaks, this.waits);
        if (card) {
          this.explain(card);
          break;
        }
        if (!NO_SCENES) this.placeScenes.before(this.sim);
        this.stepping = true;
        this.sim.step(input);
        this.stepping = false;
        if (__PREVIEW__ && this.trial) this.trial.stepped(this.sim);
        const heard = this.loudness.step(this.sim);
        if (heard) {
          this.hud.heard(heard);
          this.cards.spoke();
        }
        this.placing.onEvents(this.sim.events);
        this.placing.aim(this.sim);
        this.engine.onEvents(this.sim.events);
        // What the scene shows is made in the same dark as the cave, so that it can begin there.
        const cave = NO_SCENES ? null : this.placeScenes.after(this.sim, this.sim.events);
        if (cave) this.engine.foresee(caveScene(cave, this.engine.cameraYaw), true);
        // A low need may wait for its card, and its sound with it.
        // One thing to read at a time goes for the words about the signal as well. The first ones ask for no more than that, for nobody should have to wait for them.
        const find = findOf(this.sim);
        const told = this.signalWords.tell(this.sim, this.cards.tell(this.sim, this.waits), (e, again) => {
          if (this.hud.instructs || (again && !this.cards.mayTalk(this.sim, this.waits))) return false;
          if (!tells(this.sim.state.difficulty, 'beacon')) return true;
          const { right, up } = this.engine.bearing(e.x, e.y);
          return this.hud.hasRoomForArrow(right, up, find);
        });
        this.hud.onEvents(told, find);
        if (this.hud.explains) this.cards.spoke();
        this.banner.onEvents(this.sim.events);
        this.react(told);
        this.guide(input);
        const sign = this.signs.step(this.sim, this.brush);
        if (sign) this.playAt(sign.sound, sign.x, sign.y);
        this.hearOmens();
        const beast = this.animalSigns.step(this.sim);
        if (beast) this.playAt(beast.sound, beast.x, beast.y, 0.8, beast.rate);
      }
    }
    // The bag and a box change the game as well, and some stay in them for long.
    if ((this.mode === 'playing' || this.inMenu) && (this.unsaved += Math.min(ms, 1000) / 1000) >= SAVE_EVERY) this.autosave();
    // Somebody has gone into a cave or come out of one, and what is to be seen there is still being made, a few frames long. The world waits in the dark meanwhile.
    const between = this.mode === 'playing' && !this.engine.stocked;
    this.closeEyes(dt, between);
    this.listen(dt);
    const target = this.mode === 'playing' && !this.sim.state.player.defeated ? pickTarget(this.sim, undefined, this.bank) : null;
    this.bank = target?.verb === 'fill' ? target.tile : -1;
    this.outline();
    this.loudness.shows = tells(this.sim.state.difficulty, 'ring');
    if (this.mode === 'playing') this.loudness.update(dt);
    const drawn = this.engine.drawn;
    // Nothing moves behind the pause page, so the phone rests until something changes how the picture must look.
    // Nor behind the title until the game is ready, which it is sooner that way. And no page waits while everything for a picture is made in one go.
    if (this.mode === 'scene') this.scenes.step(ms / 1000);
    // A scene may just have come to its end.
    const due = this.mode !== 'scene' && ((this.mode !== 'paused' && this.engine.ready) || this.engine.stale);
    const felt = comfort(this.sim, this.comfort);
    if (due && this.engine.stocked) this.engine.render(this.mode === 'playing' ? this.clock.alpha : 1, this.mode === 'paused' ? 0 : dt, this.marked(target), felt);
    this.sayTrouble();
    this.teach();
    // Before the marks, which make room for it in the same frame. The name of another map already stands in the dark before it.
    if (this.mode === 'playing' && this.banner.update(this.sim, dt, this.placing.on)) this.hud.marks.stale = true;
    if (this.mode === 'playing' && !between) {
      this.showFoe(dt);
      this.showTag(target);
      if (this.controls.hush(this.loudness.on && this.loudness.shows)) this.hud.marks.stale = true;
      // Last, because the marks make room for all of the above.
      this.hud.update(this.sim, target, dt, felt);
      this.warn(dt);
      this.showBeacon();
      this.showGathering();
      // Real time, not the capped step: a slow phone must not wait longer for the page.
      if (wasFalling && this.falling !== null && (this.falling -= ms / 1000) <= 0) this.passAway();
    }
    // The first picture is only seen when this frame ends, so nothing more goes into it.
    if (drawn || !this.engine.drawn) this.getReady(performance.now() - start);
    if (!between) this.measure(ms, performance.now() - start);
    if (__PREVIEW__ && this.trial && !between) this.trial.drawn(ms, performance.now() - start, start);
  };

  /** What a new player can do next, after each tick. Not while there is anything else to look at. */
  private guide(input: Input): void {
    const { sim } = this;
    if (!this.steps.going(sim)) return this.steps.stop();
    const clear = !this.hud.instructs && !sim.state.player.held && !hardPressed(sim) && incoming(sim, true) === null && !this.cards.due(sim, this.waits);
    this.steps.step(sim, input, pickTarget(sim), this.placing, clear);
  }

  /** The prompts of the first steps, and what is said in passing. */
  private teach(): void {
    if (this.inMenu) this.menu.root.dataset.lesson = this.steps.inBag(this.sim);
    if (this.mode !== 'playing') return;
    this.hud.showPrompt(this.steps.prompt);
    const penned = shutIn(this.sim);
    if (penned && !this.penned) this.instruct(SHUT_IN);
    this.penned = penned;
    const line = this.placing.tool === null && this.cards.line(this.sim, this.hud.speaks, this.waits);
    if (line) this.instruct(line);
  }

  /** A blow is coming: felt when the Dodge button lights up, which is what says so on the screen. */
  private warn(dt: number): void {
    this.quiet -= dt;
    const { warns } = this.hud;
    if (warns && !this.warned && this.quiet <= 0) {
      this.buzz('coming');
      this.quiet = COMING_AGAIN;
    }
    this.warned = warns;
  }

  /** The picture goes dark while the player lies down, and comes back once they get up. */
  private closeEyes(dt: number, between: boolean): void {
    const { act, defeated, captured, sinceHurt } = this.sim.state.player;
    if (this.mode === 'playing') {
      // The world stands still for the last fall, so there is no other clock than that of the page.
      const closing = this.falling !== null ? 1 - this.falling / FALL_TIME : defeated && !captured ? Math.min(1, sinceHurt / FALL_TIME) : act?.kind === 'work' && act.verb === 'sleep' ? act.t / act.dur : null;
      // Eyes that are still half shut go on from there. To begin at the light again would be a flash.
      if (closing !== null) this.shade = Math.max(this.shade, closing);
      // Nobody has seen anything yet while the picture is still being made.
      else if (!between) this.openEyes(dt);
    } else if (this.mode === 'title') this.openEyes(dt);
    // A scene has a dark of its own.
    else if (this.mode === 'scene') this.shade = this.dawn = 0;
    if (this.engine.drawn) this.dawn = Math.max(0, this.dawn - dt / WAKE_SLOWLY);
    const now = (between ? 1 : Math.max(this.shade, this.dawn)).toFixed(2);
    if (this.night.style.opacity !== now) this.night.style.opacity = now;
  }

  /** Goes on in the dark that a scene ends in. At once: this frame may have a picture already, and it would come as a flash. */
  private wakeFrom(dark: number): void {
    this.shade = dark;
    this.night.style.opacity = dark.toFixed(2);
  }

  private openEyes(dt: number): void {
    this.shade = Math.max(0, this.shade - dt / (flashes.steady ? WAKE_SLOWLY : WAKE_TIME));
  }

  /** Counted in play time, so that pausing or turning the phone during the fall cannot lose or double the page. */
  private defeat(note = ''): void {
    this.falling = null;
    this.mode = 'defeat';
    this.hud.root.hidden = true;
    this.controls.enabled = false;
    this.shade = 1;
    this.pages.open('defeat', defeatPage(endingOf(this.sim)), { next: this.soon(() => this.goOn()), title: () => this.showTitle() });
    this.pages.note(note || (this.saves.trouble && this.saves.trouble !== 'taken' ? `${NOT_SAVED[this.saves.trouble][0]}.` : ''));
  }

  /** Somebody else comes ashore. Until then the game that is kept is that of the one who died. */
  private goOn(): void {
    if (this.engine.lost) return;
    this.react(applyNow(this.sim, [{ type: 'next' }]));
    this.tell([WAKING]);
  }

  /** What gets a line around it: what the button acts on, but nothing beside a piece that is about to go. One that is being moved keeps the line until it has left. */
  private marked(target: Target | null): Target | null {
    const { on, tool, lifted } = this.placing;
    if (!on || target?.verb === 'attack' || (tool !== 'clear' && tool !== 'move')) return target;
    const piece = lifted === null ? null : pieceById(this.sim, lifted);
    return piece && this.placing.spot?.problem !== 'same' ? { verb: 'store', ...middleOf(piece), piece } : null;
  }

  /** Hands the engine what is about to be placed, moved or taken down. */
  private outline(): void {
    const { spot, piece, lifted } = this.placing;
    // One that has not left its place yet is as good as marked there.
    if (spot) this.engine.outline = spot.fresh ? null : { look: { ...spot, ok: !spot.problem || spot.problem === 'same' }, ...(lifted !== null && (spot.problem === 'same' ? { id: lifted } : { like: lifted })) };
    else this.engine.outline = piece && { look: { ...piece, ok: this.placing.tool === 'move' && !this.placing.fixed }, id: piece.id };
  }

  /** The buttons for placing, and a few words next to the outline or to what is being built. */
  private showTag(target: Target | null): void {
    this.hud.showPlacing(this.sim, this.placing);
    const tag = tagFor(this.sim, this.placing, target);
    if (!tag) {
      this.hud.showTag(null);
      return this.makeWay();
    }
    const p = this.sim.state.player;
    // On the side that is away from the player, so that it covers neither them nor the piece.
    const { up } = this.engine.bearing(tag.x, tag.y);
    const below = up < -0.05 && tag.half >= 0.5;
    const high = tag.half < 0.5 ? 2 : Math.max(0.6, this.engine.heightOf(tag.id));
    // Half of the piece reaches this far down the screen, in metres of height.
    const at = below ? this.engine.onScreen(tag.x, tag.y, -tag.half * 1.15 - 0.2) : this.engine.onScreen(tag.x, tag.y, high + tag.half * 0.8);
    // Nor the head of a player who stands next to something low.
    if (!below) at.y = Math.min(at.y, this.engine.onScreen(p.x, p.y, 2.35).y);
    // The name of a place stands under the player for a moment.
    else if (this.banner.box) at.y = Math.min(at.y, this.banner.box.top - 36);
    this.hud.showTag(tag, at, below);
    this.makeWay();
    if (!this.placing.refused || p.defeated) return;
    this.placing.refused = false;
    this.hud.shakeTag();
    this.sound.play('tap', { as: ['ui/no'] });
    this.buzz('refused');
  }

  /** There is not always room for a name below the words about a piece or a part, least of all for one of two lines. The name can come later. */
  private makeWay(): void {
    this.banner.waits = !!this.banner.box && this.hud.covers(this.banner.box);
    if (this.banner.waits) this.banner.root.hidden = true;
  }

  /**
   * Music and surroundings. The world is quiet in the bag, where no figure is played because nobody could see it, and silent on other pages. Beside
   * the volumes one hears what one sets.
   *
   * Only calls with a picture come here, and `dt` is the time since the last of them, so everything runs as fast with the cap of 60 as without. Each sound of the game is played
   * right after the tick that made it, and ticks are only run in such calls too, so a call that is skipped has none to lose.
   */
  private listen(dt: number): void {
    const setting = this.pages.name === 'settings' && this.settingsPage.tab === 'sound';
    const playing = this.mode === 'playing';
    if (playing || setting) {
      const { under } = this.scape;
      this.scape.weather = skyOver(this.sim);
      this.scape.much = strength(this.sim);
      const lit = this.scape.step(this.sim, this.engine.cameraYaw, dt);
      if (this.scape.under !== under) this.sound.setUnder(this.scape.under);
      const mast = lit && playing && this.sim.area.places.find((p) => p.id === 'mast');
      // Its glow at the edge of the picture shows through fog as well.
      if (mast) this.playAt('ping', mast.x, mast.y, 1, 1, false, undefined, true);
    }
    // Without effects there is no hum to wait for.
    const hums = this.scape.hums && settings.now.volumes.effects > 0;
    if (playing || setting || this.inMenu) this.score.step(this.scape.mood, this.scape.stage, dt, this.players, hums, !playing);
    if (playing && !this.hud.explains && this.cards.mayTalk(this.sim, this.waits)) this.sayRadio(this.radio.look(this.sim));
    if (this.mode === 'scene') return this.sound.step(this.scenes.levels, this.scenes.running ? 1 : 0, dt);
    this.sound.step(this.scape.levels, playing || setting ? 1 : this.inMenu ? QUIET.bag : 0, dt);
  }

  private sayRadio(words: string | null): void {
    if (!words) return;
    this.hud.toast(words, true);
    this.cards.spoke();
  }

  /** The beacon is out of the picture nearly everywhere, but at night its flashes light up the sky on that side. By day they do so where it can be heard. */
  private showBeacon(): void {
    const mast = isSilent(this.sim) ? undefined : this.sim.area.places.find((p) => p.id === 'mast');
    this.glow.update(mast && tells(this.sim.state.difficulty, 'mast') ? this.engine.bearing(mast.x, mast.y) : null, darkness(this.sim), this.sim.seconds);
  }

  /** The glow in the trees before a raid. It stands on the side that they will come from. */
  private showGathering(): void {
    const g = gathering(this.sim);
    const p = this.sim.state.player;
    this.gathering.update(g && tells(this.sim.state.difficulty, 'gathering') ? this.engine.bearing(p.x + Math.cos(g.from), p.y + Math.sin(g.from)) : null, g?.near ?? 0, this.sim.seconds);
  }

  /** Birds that sing or fly up, and the hum. */
  private hearOmens(): void {
    const o = this.omens.step(this.sim);
    if (!o) return;
    this.playAt(o.sound, o.x, o.y, o.gain);
    if (o.sound === 'flutter') this.engine.birds(o.x, o.y);
  }

  /** Keeps the health bar of the last Kept or animal that was hit above its head for a while. */
  private showFoe(dt: number): void {
    this.foe.left -= dt;
    const k = this.foe.left > 0 && this.falling === null ? [...this.sim.state.kept, ...this.sim.state.animals].find((o) => o.id === this.foe.id) : undefined;
    // Empties over a fallen one, then goes.
    // An arrow can reach a Kept that has gone back into the dark: the bar must not follow it there. It goes when the figure does.
    if (!k || (k.mode === 'down' && k.t > 0.6) || !this.engine.shows(k.id)) return this.hud.showFoe(null, 0);
    const a = this.clock.alpha;
    const x = k.prevX + (k.x - k.prevX) * a;
    const y = k.prevY + (k.y - k.prevY) * a;
    // Nor over bare rock: the blow behind a cliff has got its mark.
    if (this.engine.buried(x, y)) return this.hud.showFoe(null, 0);
    head.set(x, groundY(this.sim.area, x, y) + ('kind' in k ? HEAD_ROOM[k.kind] : k.type === 'warden' ? WARDEN_HEAD : 2.15), y).project(this.engine.camera);
    this.hud.showFoe({ x: ((head.x + 1) / 2) * window.innerWidth, y: ((1 - head.y) / 2) * window.innerHeight }, k.hp / ('kind' in k ? ANIMALS[k.kind].hp : KEPT[k.type].hp));
  }

  private measure(ms: number, work: number): void {
    if (this.mode !== 'playing') return;
    this.plays.drew(ms, this.engine.level.name);
    if (this.engine.settings.quality === 'auto' && this.engine.quality.frame(ms, work, this.pace.step)) this.engine.applyQuality();
    this.times.push(ms);
    this.workSum += work;
    if (this.times.length < 30) return;
    const s = this.engine.stats;
    s.frame = this.times.reduce((a, b) => a + b, 0) / this.times.length;
    s.worst = Math.max(...this.times);
    s.work = this.workSum / this.times.length;
    s.fps = 1000 / s.frame;
    s.asked = (s.fps * this.asked) / this.times.length;
    this.times.length = this.workSum = this.asked = 0;
    if (this.statsOn) this.showStats();
  }

  private showStats(): void {
    if (!this.statsOn) return this.hud.showStats(null);
    this.engine.readMemory();
    this.engine.stats.capped = this.pace.capped;
    this.hud.showStats(this.engine.stats, this.debugLine());
  }

  /** Only for preview builds: the player must never read the number anywhere. */
  private debugLine(): string {
    const { value, stage, raid } = this.sim.state.attention;
    return __PREVIEW__ ? `${stage} ${value.toFixed(1)}${raid ? ` raid ${raid.over ? 'over' : raid.group ? 'here' : 'coming'}` : ''}` : '';
  }

  /**
   * Plays a sound as heard from a place on the map. What the player would hear and cannot see gets a mark at the edge of the screen, so that
   * the game can be played on mute. Every sound that has a direction comes through here: `SOUND_CUES` says what its mark looks like. `own` is
   * for what the player does, `as` for what exactly is struck with what. Whatever is too far off to be seen in fog has no
   * mark and is heard dull and from no side, unless it is to be noticed all the same (`through`). That is the one exception: the player asked for it, although whoever plays on mute knows less then.
   */
  private playAt(name: SoundName, x: number, y: number, gain = 1, rate = 1, own = false, as?: readonly Part[], through = false): void {
    const b = this.engine.bearing(x, y);
    if (!through && lostInFog(this.sim, { x, y })) {
      if (b.dist < HEARING.earshot) this.sound.play(name, { gain, rate, own, as, dull: true });
      return;
    }
    const loud = gain * Math.max(0, 1 - b.dist / HEARING.earshot) ** 1.5;
    if (loud < AUDIBLE) return;
    this.sound.play(name, { gain: loud, pan: b.dist < 0.5 ? 0 : (b.right / b.dist) * Math.min(1, b.dist / 7), behind: own ? 0 : this.behind(b), rate, own, as });
    const cue = SOUND_CUES[name];
    if ('mark' in cue && marks(this.sim.state.difficulty, name) && (('far' in cue && !own && b.dist > HEARING.far) || this.unseen(x, y, !own || b.dist > HEARING.own))) this.hud.cue(b.right, b.up, cue.mark);
  }

  /**
   * Every mark at the edge that `playAt` does not make. `what` is its name in the table (`data/difficulty.ts`).
   */
  private point(what: SignalName, b: Bearing, look: MarkLook, ms?: number, spoken?: boolean): void {
    if (tells(this.sim.state.difficulty, what)) this.hud.cue(b.right, b.up, look, ms, spoken);
  }

  /** Every buzz of the phone in play. */
  private buzz(moment: Moment): void {
    if (feels(this.sim.state.difficulty, moment)) vibrate(moment);
  }

  /** Two ears tell left from right only. Where no mark says the rest, what comes from the lower half of the picture is heard duller, like something behind one. 0 to 1. */
  private behind(b: Bearing): number {
    return byEar(this.sim.state.difficulty) ? Math.max(0, -b.up / (b.dist || 1)) * Math.min(1, b.dist / 7) : 0;
  }

  /** The side on which the beacon is heard. Where there is no arrow to it, the ears have to do. */
  private fromAfar(b: Bearing): { pan: number; behind: number } {
    return { pan: (b.right / (b.dist || 1)) * (byEar(this.sim.state.difficulty) ? SIGNAL.byEar : SIGNAL.aside), behind: this.behind(b) };
  }

  /** From now on the game is so hard. What is on the screen and is not shown any more goes at once. */
  private setDifficulty(to: Difficulty): void {
    if (to === this.sim.state.difficulty) return;
    applyNow(this.sim, [{ type: 'difficulty', to }]);
    this.leaveMap();
    this.autosave();
  }

  /** Whether what happens there is outside the picture or, if that is asked, out of the player's sight or behind something in the picture. */
  private unseen(x: number, y: number, hidden: boolean): boolean {
    if (hidden && (!seesPlace(this.sim, { x, y }) || this.engine.covered(x, y))) return true;
    return !this.onScreen(x, y);
  }

  private onScreen(x: number, y: number, up = 1): boolean {
    head.set(x, groundY(this.sim.area, x, y) + up, y).project(this.engine.camera);
    return Math.max(Math.abs(head.x), Math.abs(head.y)) <= 0.96;
  }

  private brush = (b: Brushed) => this.engine.brush(b.tile, b.tree, b.dx, b.dy);

  /** Sound and vibration for what just happened. */
  private react(events: readonly SimEvent[]): void {
    this.steps.onEvents(events);
    this.cards.onEvents(this.sim, events);
    for (const e of events) {
      const own = OWN_EVENTS.has(e.type) || (e.type === 'pieceGone' && !e.broken);
      const as = partsOf(this.sim, e);
      const at = (name: SoundName, x: number, y: number, gain = 1, rate = 1) => this.playAt(name, x, y, gain, rate, own, as, THROUGH_FOG.has(e.type) || (e.type === 'keptHit' && e.trap));
      switch (e.type) {
        case 'step':
          at(as![0] === 'step/water' ? 'splash' : 'step', e.x, e.y, e.loud >= 8 ? 1 : e.loud >= 4 ? 0.65 : 0.25);
          break;
        case 'swing':
          at('swing', e.x, e.y, 1, swingRate(this.sim));
          break;
        case 'nodeHit':
          at(['mine', 'break'].includes(NODES[e.kind].harvest) ? 'mine' : 'chop', e.x, e.y, e.weak ? 0.5 : 1);
          this.buzz(e.weak ? 'weakStroke' : 'stroke');
          break;
        case 'rummage':
          at(e.kind === 'crate' ? 'open' : 'rustle', e.x, e.y, 0.5, 0.8);
          break;
        case 'nodeGone': {
          const h = NODES[e.kind].harvest;
          at(isStroke(h) ? 'crack' : h === 'open' ? 'open' : 'rustle', e.x, e.y);
          break;
        }
        case 'crack':
          at('splinter', e.x, e.y);
          this.buzz('underfoot');
          break;
        case 'swell':
          at('swell', e.x, e.y);
          break;
        case 'breath':
          at('blow', e.x, e.y);
          break;
        case 'masked':
          this.sound.play('mask');
          break;
        case 'cough':
          // In their own throat, so without a direction, like the mask.
          this.sound.play('cough');
          this.buzz(e.damage ? 'hurt' : 'refused');
          break;
        case 'tickle':
          this.sound.play('cough', { gain: 0.35, rate: 1.25 });
          break;
        case 'fill':
          at('splash', e.x, e.y, 0.7);
          break;
        case 'worked':
          at(WORK_SOUNDS[e.verb], e.x, e.y, e.done ? 1 : 0.6, e.done ? 0.8 : 1.2);
          break;
        case 'placed':
          at('rustle', e.x, e.y, 0.6);
          this.buzz('placed');
          break;
        case 'relocated':
          at('thud', e.x, e.y, 0.5);
          this.buzz('placed');
          break;
        case 'openBox':
          this.openBox(e.id, e.taken);
          break;
        case 'openPack':
          this.openBox(e.id);
          break;
        case 'openCook':
          this.openCook(e.recipe, e.id);
          break;
        case 'pieceHit':
          at(e.knock ? 'knock' : 'thud', e.x, e.y);
          break;
        case 'pieceGives':
          at('creak', e.x, e.y);
          break;
        case 'pieceGone':
          at('crack', e.x, e.y);
          if (!e.broken) this.buzz('takenDown');
          else if (this.engine.bearing(e.x, e.y).dist < FALLS_WITHIN) this.buzz('falls');
          break;
        case 'sprung':
          at('crack', e.x, e.y);
          break;
        case 'crafted':
          this.sound.play('pickup', { as, own: true });
          break;
        case 'pickup':
          at('pickup', e.x, e.y);
          break;
        case 'keptHit':
          at(e.bark ? 'glance' : 'hit', e.x, e.y, 1, e.dead ? 0.7 : 1);
          // A trap does this without the player, and perhaps far away in the dark.
          if (e.trap && !this.engine.felt(e.x, e.y)) break;
          this.foe = { id: e.id, left: SIGHT.struck };
          this.buzz('struck');
          break;
        case 'keptSpot':
        case 'keptFlee':
          at('call', e.x, e.y);
          break;
        case 'keptLeave':
          // Deeper than the call with which they come.
          at('call', e.x, e.y, 0.8, 0.7);
          break;
        case 'keptWindup': {
          const type = this.sim.state.kept.find((k) => k.id === e.id)?.type;
          at(e.sweep ? 'sweep' : type === 'breaker' ? 'heave' : type === 'hollow' ? 'gasp' : 'windup', e.x, e.y);
          break;
        }
        case 'keptCharge':
          at('charge', e.x, e.y);
          break;
        case 'keptHear':
          at('prick', e.x, e.y);
          break;
        case 'keptNear':
          at('snap', e.x, e.y);
          break;
        case 'keptSignal':
          at(e.about === 'probe' ? 'tones' : 'click', e.x, e.y, 1.6);
          break;
        case 'flagged':
          at('rustle', e.x, e.y, 0.8, 0.7);
          break;
        case 'stolen':
          at('open', e.x, e.y, 1.3, 0.8);
          break;
        // Not through `playAt`: they may still be farther off than anything is heard, and the player must know where to look.
        case 'raid': {
          const b = this.engine.bearing(e.x, e.y);
          this.point('arrival', b, 'threat', NIGHT_CUE);
          this.sound.play('surge', { pan: b.right / (b.dist || 1), behind: this.behind(b) });
          this.buzz('raid');
          break;
        }
        case 'wardenWindup':
          at(BLOW_SOUNDS[e.blow], e.x, e.y);
          break;
        case 'wardenStrike': {
          const { x, y } = e.at ?? e;
          if (e.blow === 'swing') at('swing', x, y, 1.3, 0.55);
          else at(e.blow === 'slam' ? 'slam' : e.blow === 'burst' ? 'crack' : 'thud', x, y, 1, e.blow === 'burst' ? 0.75 : 1);
          if (e.blow !== 'swing' && this.engine.bearing(x, y).dist < FALLS_WITHIN) this.buzz('falls');
          break;
        }
        case 'wardenStep':
          // In the dark they are what he is known by.
          at('footfall', e.x, e.y, this.sim.state.finale.stage === 3 ? 1 : 0.6);
          break;
        case 'wardenCrash':
          at('crash', e.x, e.y);
          this.buzz('treeDown');
          break;
        case 'wardenTurn':
          at('tear', e.x, e.y, 1, e.to === 4 ? 0.7 : 1);
          this.buzz('treeDown');
          // A phase that has been reached is not lost by closing the game.
          this.autosave();
          break;
        case 'relay':
          at(e.on ? 'valves' : 'dies', e.x, e.y);
          break;
        case 'met':
          this.autosave();
          this.meet(e);
          break;
        case 'talk':
          this.talk(e.talk);
          break;
        case 'root':
          this.choose();
          break;
        case 'station':
          if (e.station === 'tideScreen') this.useScreen(events.some((o) => o.type === 'solved' && o.step === 'tideAsk'));
          else if (e.station === 'rootBox' && e.job === 'Look') this.useStation((open) => open(lidPage()));
          else if (e.station === 'rootDesk') this.useStation((open) => this.readDesk(open));
          else if (e.station === 'rootTable' && e.job === 'Ring' && !isDone(this.sim, 'rootBell')) this.useBell();
          else if (e.station === 'sumpBoard') this.useBoard();
          else if (e.station === 'sumpDesk' && isDone(this.sim, 'sumpPump')) this.useStation((open) => open(screenPage('rennSluice', [], `${SAID[deskSays(this.sim)]} ${SAID.painted}`)));
          else if (e.station === 'sumpScreen') this.useShift(e.first === true);
          else if (e.station === 'sumpSluice' && e.job === 'Turn') at('winds', e.x, e.y);
          break;
        // A step that is done is not lost by closing the game.
        case 'solved':
          this.autosave();
          break;
        case 'rubs':
          at(e.station === 'towerWinch' ? 'winds' : 'wipe', e.x, e.y);
          this.buzz('weakStroke');
          break;
        // It goes for as long as the note is thin. Not through `playAt`, like the signal itself.
        case 'thin':
          this.hearThin(e.seconds);
          break;
        case 'lever':
          at(e.burns ? 'burns' : e.holds ? 'clack' : 'drops', e.x, e.y);
          this.buzz(e.holds || e.burns ? 'treeDown' : 'refused');
          break;
        // Both only as long as the board is to be seen, where the lever says the same. Elsewhere a line does.
        case 'ticks':
          if (this.onScreen(e.x, e.y)) at('tick', e.x, e.y);
          break;
        case 'springs':
          if (this.onScreen(e.x, e.y)) at('clack', e.x, e.y);
          if (e.drops) this.sound.play('pumpDown', { dull: true });
          this.buzz('treeDown');
          break;
        case 'lampOn':
          // The picture draws back to show them. Whatever is outside of it all the same is not heard either, or it would need a mark, and that would say that somebody is there.
          if (this.onScreen(e.x, e.y, LAMP_UP) && isOpen(this.sim, e.x, e.y)) at('lampOn', e.x, e.y);
          break;
        case 'hum': {
          const b = e.at && this.engine.bearing(e.at.x, e.at.y);
          if (b && b.dist > HEARING.own) this.point('power', b, 'call', HUM_CUE);
          // Where no mark shows the side, the ears have to do.
          this.sound.play('mains', b ? (tells(this.sim.state.difficulty, 'power') ? { pan: (b.right / (b.dist || 1)) * SIGNAL.aside } : this.fromAfar(b)) : {});
          break;
        }
        case 'wrong':
          this.sound.play('denied');
          break;
        case 'gate':
          // In the Rootcellar it is somebody who walks away.
          if (e.puzzle === 'rootcellar' || e.before) break;
          if (e.puzzle === 'sump') this.sound.play('safe', { after: SUMP.shift.lid - SAFE.bolt });
          else at('safe', e.x, e.y);
          break;
        // Only from somebody in the picture, or it would need a mark, and that would say that he is a danger.
        case 'tap':
          if (this.engine.shows(e.id) && this.onScreen(e.x, e.y)) at(e.long ? 'tapLong' : 'tapShort', e.x, e.y);
          break;
        case 'bell':
          e.rhythm.forEach((long, i) => this.sound.play(long ? 'bellLong' : 'bellShort', { own: true, after: i * SPOON.apart }));
          break;
        case 'handed':
          this.playAt('pickup', e.x, e.y, 1, 0.8, true, ['get/soft']);
          this.buzz('refused');
          break;
        case 'through':
          this.playAt('pickup', e.x, e.y, 1, 1.2, true, ['get/soft']);
          break;
        // A stool on rock. Of those behind something nobody hears it.
        case 'seat':
          if (this.engine.shows(e.id) && this.onScreen(e.x, e.y)) this.playAt('pickup', e.x, e.y, 1, e.up ? 1.1 : 0.9, true, ['get/wood']);
          break;
        case 'salt':
          this.playAt('pickup', e.x, e.y, 1, 1.3, true, ['get/stone']);
          break;
        case 'slides':
          at('slides', e.x, e.y);
          this.buzz('placed');
          break;
        // The words are the same thing for whoever does not hear it.
        case 'warning':
          at('warning', e.x, e.y);
          this.hud.toast(WARNING[e.line % WARNING.length]!, true, WARNED);
          break;
        case 'returned':
          // Everything around them is another place.
          this.leaveMap();
          this.engine.quality.settle();
          this.shade = 1;
          this.autosave();
          break;
        case 'keptCall':
          at('radio', e.x, e.y);
          break;
        case 'keptBreak':
          at('lost', e.x, e.y);
          break;
        case 'keptDrag':
          at('scrape', e.x, e.y);
          break;
        case 'keptStrike':
          if (this.sim.state.kept.find((k) => k.id === e.id)?.type === 'breaker') at('slam', e.x, e.y);
          else at('swing', e.x, e.y, 1.2, 0.7);
          break;
        case 'animalHit':
          at('hit', e.x, e.y, 1, e.dead ? 0.8 : 1.2);
          this.foe = { id: e.id, left: SIGHT.struck };
          this.buzz('struck');
          break;
        // Only a boar says so. The others fall silent.
        case 'animalAlert':
          if (ANIMALS[e.kind].fights) at('grunt', e.x, e.y, 1, 0.85);
          break;
        case 'animalBolt':
          at(e.why === 'kept' ? 'alarm' : 'patter', e.x, e.y, 1, PITCH[e.kind]);
          break;
        case 'animalWindup':
          at('snort', e.x, e.y);
          break;
        case 'animalCharge':
          at('gallop', e.x, e.y);
          break;
        case 'animalStop':
          if (e.at === 'wall') at('thud', e.x, e.y);
          break;
        case 'playerHurt':
          at('hurt', e.x, e.y);
          this.buzz('hurt');
          break;
        case 'dodge':
          at('dodge', e.x, e.y);
          break;
        case 'shoot':
          at('shoot', e.x, e.y);
          break;
        case 'thrown':
          at('swing', e.x, e.y, 1, 1.2);
          break;
        case 'rattle':
          at('rattle', e.x, e.y);
          break;
        case 'decoyHit':
          at('hit', e.x, e.y, e.broken ? 1 : 0.8);
          break;
        case 'keptLured':
          at('prick', e.x, e.y);
          break;
        case 'burnedOut':
        case 'doused':
          this.sound.play('fizzle');
          break;
        case 'used':
          this.sound.play('eat', { as });
          break;
        case 'need':
          this.sound.play('warn', { rate: e.level === 2 ? 0.75 : 1 });
          break;
        case 'woke':
          this.wake(e);
          this.autosave();
          this.copyAway();
          break;
        case 'looked':
          this.readFound(e.clue, e.first);
          break;
        // Not through `playAt` either: it comes from far off, and is as loud wherever it leads.
        case 'signal': {
          const b = this.engine.bearing(e.x, e.y);
          this.point('beacon', b, 'beacon', e.first ? SIGNAL.explained : undefined, e.first);
          this.sound.play(thinness(this.sim) === null ? 'signal' : 'thin', { gain: SIGNAL.gain[signalHour(this.sim)], ...this.fromAfar(b) });
          break;
        }
        case 'captured':
          // Before anything is shown, so that closing the game at any moment of it leads to the cell.
          this.autosave();
          this.copyAway();
          this.carryOff(e.cause);
          break;
        case 'landed':
          // Another shore, seen with other eyes: nothing on the screen is of any use to them.
          this.show(this.sim);
          this.shade = 1;
          this.autosave();
          this.copyAway();
          break;
        case 'entered':
          this.leaveMap();
          // Neither the wait nor the first picture says anything about the ones that follow.
          this.engine.quality.settle();
          if (flashes.steady) this.shade = 1;
          this.sound.play('open');
          this.autosave();
          break;
        case 'read':
          this.read(e.nth);
          break;
        case 'packBack':
          at('pickup', e.x, e.y);
          break;
        case 'defeat':
          // At once, so that closing the game does not undo it.
          this.autosave();
          this.sound.play('defeat');
          this.placing.stop();
          this.controls.enabled = false;
          this.controls.release();
          // Only the last one ends the game. After the first, the simulation goes on by itself.
          if (!isFinal(this.sim)) break;
          this.falling = FALL_TIME;
          if (!scenesOff()) this.engine.foreseeEnd();
          break;
        default:
      }
    }
  }
}

/** How high the glass of a lamp of the expedition hangs, in metres. One whose foot alone is in the picture is not seen. */
const LAMP_UP = 1.9;
const head = new Vector3();

const dayOf = (sim: Sim) => `Day ${dayNumber(sim)}, ${PHASES[phase(sim)]}`;

/**
 * The title is on the page from the start (`src/start.ts`). What comes now holds the page up, so it comes in pieces, and before each of them the screen
 * shows what a tap has changed. The name of a piece is for the timeline of a browser's tools and for the tests.
 */
async function begin(): Promise<void> {
  const piece = async <T>(name: string, work: () => T): Promise<T> => {
    await shown();
    if (__PREVIEW__) performance.mark(`start: ${name}`);
    return work();
  };
  // Before the map, so that the browser can build the graphics programs meanwhile.
  const canvas = make('<canvas id="view"></canvas>') as HTMLCanvasElement;
  let renderer: Parts['renderer'];
  try {
    const made = await piece('renderer', () => makeRenderer(canvas));
    renderer = () => made;
  } catch (e) {
    // The engine can do without for a while, and says so.
    renderer = () => {
      throw e;
    };
  }
  const body = await piece('body', makeBody);
  const engine = await piece('engine', () => new Engine(canvas, levelOf(settings.now.quality), { renderer, body }));
  const prepare = () => engine.prepare(READY.first, window.early.tapped?.dataset.act === 'play');
  while (!engine.waiting) await piece('programs', prepare);
  const map = areaInSteps(MAP);
  while (!(await piece('map', () => map.next())).done);
  const trial = __PREVIEW__ && TRIAL ? (await import('./trial/run.ts')).Run : undefined;
  // Every game asks for these about its map, and they are the same for all of them.
  await piece('ground', () => prepareGround(getArea(MAP)));
  await piece('animals', () => prepareAnimals(getArea(MAP)));
  await piece('sounds', prepareSounds);
  const sim = await piece('world', firstGame);
  const game = await piece('game', () => new Game(window.early, canvas, engine, sim, trial));
  // The frames do this as well, but each of them waits for the screen first. If one has made the last of them meanwhile, the picture comes before anything else.
  while (!engine.stocked && !engine.lost) await piece('models', () => engine.stocked || prepare());
  if (!TRIAL) void keepOffline((next) => game.onNewVersion(next));
  if (__PREVIEW__) Object.assign(window, { __game: Object.assign(game, { setWeather: (what: Weather, soon = false) => setWeather(game.sim, what, soon) }), __scenes: { OPENING, WAKING, TAKEN, GATHERING, VALE_MET, WARDEN_MET, SILENCED, TRANSMITTED, ...IN_CAVES, AT_BEACON, caveScene, beaconScene }, __audio: new Lab(), __settings: settings });
}

/**
 * Lets taps come through, and if there were any, waits until the screen shows what they have changed. Without a tap there is nothing to wait for, and the
 * game is there sooner. A pause alone is not enough after one: the browser does not paint in it.
 */
async function shown(): Promise<void> {
  await pause();
  // A page that nobody sees is not painted.
  while (tapped && !document.hidden) {
    await new Promise((done) => {
      requestAnimationFrame(done);
      document.addEventListener('visibilitychange', done, { once: true });
    });
    tapped = false;
    // What a frame shows is painted when it ends, and this comes after that. Meanwhile there may have been another tap.
    await pause();
  }
}
/** Not a timer: those come once a second in a tab that is open in the background, and there are many pieces. */
const pause = () =>
  new Promise((done) => {
    const { port1, port2 } = new MessageChannel();
    port1.onmessage = done;
    port2.postMessage(0);
  });

/** Something was tapped that the screen may not show yet. At first the title itself has to be painted. */
let tapped = true;
for (const type of ['pointerdown', 'pointerup', 'click']) window.addEventListener(type, () => (tapped = true), true);

window.early.arrived = true;
// First of all, because the page may finish loading before the game is there.
hearBrowser();
// If the style sheet is missing, the title has said so. A list of links needs no game.
if (!window.early.failed && TRIAL !== 'list')
  begin().catch((e: unknown) => {
    window.early.fail(true);
    // For whoever looks for the reason
    throw e;
  });
