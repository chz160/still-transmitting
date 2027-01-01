import { silence, type Levels } from '../audio/mixer.ts';
import type { Sound } from '../audio/sound.ts';
import { SCENE_RULES, type Scene, type Shot } from '../data/scenes.ts';
import { BED_NAMES } from '../data/sounds.ts';
import type { Engine } from '../render/engine.ts';
import { flashes } from '../render/flashes.ts';
import { numberAt } from '../render/scenes/track.ts';
import { make } from './make.ts';
import { onTap } from './tap.ts';

/** How long to go on with what a scene is made of before the next frame, in ms. The screen is dark then, and only the button has to answer. */
const REHEARSE = 60;
/** A scene does not run away from a phone that draws less than this often: the longest step, in seconds. */
const STEP = 0.1;

export interface SceneHost {
  engine: Engine;
  sound: Sound;
  /** A shot begins. */
  reached: (scene: string, shot: number) => void;
  /** A tap goes on with it, which is the moment to ask for full screen and for sound. */
  awake: () => void;
}

/** Plays scenes over the whole screen: the picture, the words, what is heard, and the button that ends it. It touches nothing of the game. */
export class ScenePlayer {
  readonly root = make(`
    <div class="layer scene" hidden>
      <div class="shade"></div>
      <p class="telling" role="status"></p>
      <button class="go on" data-act="on" hidden>Go on</button>
      <button class="go quiet skip" data-act="skip">Skip</button>
    </div>`);
  /** What surrounds the scene to be heard. */
  readonly levels: Levels = silence();
  private readonly shade = this.root.querySelector<HTMLElement>('.shade')!;
  private readonly line = this.root.querySelector<HTMLElement>('.telling')!;
  private readonly again = this.root.querySelector<HTMLElement>('.on')!;
  private readonly skipper = this.root.querySelector<HTMLElement>('.skip')!;
  private queue: readonly Scene[] = [];
  private done: () => void = () => {};
  private i = 0;
  private n = 0;
  private t = 0;
  /** Seconds since the first shot that was shown. */
  private clock = 0;
  private fresh = true;
  /** Up to where in the shot everything has been heard. */
  private told = -1;
  /** How dark the picture is. */
  dark = 1;
  halted = false;
  private pointed = 0;

  constructor(private readonly host: SceneHost) {
    onTap(this.root, (b) => (b.dataset.act === 'on' ? this.goOn() : this.skip()));
    // Nobody who only touches the picture loses the scene. The tap shows them where to end it.
    this.root.addEventListener('pointerdown', (e) => !(e.target as Element).closest('button') && this.point());
  }

  get on(): boolean {
    return this.queue.length > 0;
  }

  get running(): boolean {
    return this.on && !this.halted;
  }

  private get tale(): Scene {
    return this.queue[this.i]!;
  }

  get shot(): Shot {
    return this.tale.shots[this.n]!;
  }

  /** Where it stands, for whoever looks from outside. */
  get at(): { scene: string; shot: string; t: number } | null {
    return this.on ? { scene: this.tale.id, shot: this.shot.name, t: this.t } : null;
  }

  /** From the beginning of a shot of the first of these on. `done` is called once, after the last one or as soon as somebody skips. */
  play(queue: readonly Scene[], done: () => void, from = 0): void {
    // One that is still there takes everything with it that it has put up.
    if (this.on) this.host.engine.endScene();
    Object.assign(this, { queue, done, i: 0, n: Math.min(from, queue[0]!.shots.length - 1), t: 0, clock: 0, fresh: true, told: -1, halted: false, pointed: 0 });
    // One that goes on from the picture of play does not blink before it.
    this.dark = numberAt(this.shot.dark ?? 0, 0);
    this.again.hidden = true;
    this.root.hidden = false;
    this.skipper.classList.remove('here');
    this.say(null, 0);
    this.shade.style.opacity = this.dark.toFixed(2);
    this.host.reached(this.tale.id, this.n);
  }

  skip(): void {
    this.end();
  }

  /** Something has taken the player away. It waits at this very moment. */
  halt(): void {
    if (!this.running) return;
    this.halted = true;
    this.again.hidden = false;
    this.shade.style.opacity = Math.max(this.dark, DIM).toFixed(2);
  }

  goOn(): void {
    if (!this.on || !this.halted || this.host.engine.lost) return;
    this.halted = false;
    this.again.hidden = true;
    this.host.awake();
  }

  /** Ends it without calling anybody: the game is being left. */
  drop(): void {
    if (!this.on) return;
    this.host.engine.endScene();
    this.queue = [];
    this.root.hidden = true;
  }

  private end(stays: readonly string[] = []): void {
    if (!this.on) return;
    this.host.engine.endScene(stays);
    this.queue = [];
    this.root.hidden = true;
    this.done();
  }

  private point(): void {
    this.pointed = SCENE_RULES.here;
    this.skipper.classList.add('here');
  }

  /** The next moment of it. `seconds` since the last one. */
  step(seconds: number): void {
    const { engine } = this.host;
    if (!this.on || engine.lost) return;
    if (this.pointed > 0 && (this.pointed -= seconds) <= 0) this.skipper.classList.remove('here');
    // After a lost picture everything has to be built anew, and nothing may happen that nobody sees.
    if (!engine.ready) return engine.prepare(REHEARSE, true);
    if (this.fresh) {
      if (!engine.rehearsal(this.tale, REHEARSE)) return;
      this.fresh = false;
      // What making the last of it took is no part of the scene.
      seconds = 0;
    }
    if (this.halted) {
      // The screen may have another size now, or a picture again.
      if (engine.stale) engine.play(this.shot, this.t, this.clock, 0);
      return;
    }
    const dt = Math.min(STEP, seconds);
    this.t += dt;
    this.clock += dt;
    while (this.t >= this.shot.seconds) {
      // What comes in its last moment, between this picture and the one before.
      this.hear(this.shot, this.shot.seconds);
      this.t -= this.shot.seconds;
      if (!this.next() || this.fresh) return;
    }
    const { shot, t } = this;
    engine.play(shot, t, this.clock, dt);
    this.darken(shot, t, dt);
    this.hear(shot, t);
    const line = shot.words?.find((w) => t >= w.from && t < w.to);
    this.say(line?.text ?? null, line ? Math.min(1, (t - line.from) / SCENE_RULES.line, (line.to - t) / SCENE_RULES.line) : 0);
  }

  /** On to the next shot, or the next scene. False if that was the last. */
  private next(): boolean {
    this.told = -1;
    if (++this.n < this.tale.shots.length) {
      this.host.reached(this.tale.id, this.n);
      return true;
    }
    if (this.i + 1 === this.queue.length) {
      this.end(this.tale.leaves);
      return false;
    }
    this.host.engine.endScene(this.tale.leaves);
    this.i++;
    this.n = this.t = 0;
    this.fresh = true;
    this.dark = 1;
    this.shade.style.opacity = '1';
    this.host.reached(this.tale.id, 0);
    return true;
  }

  private darken({ dark = 0, calm }: Shot, t: number, dt: number): void {
    const now = numberAt(flashes.steady && calm ? calm : dark, t);
    // No picture jumps out of the dark at those who want less flashing.
    this.dark = flashes.steady ? Math.max(now, this.dark - dt / SCENE_RULES.slowly) : now;
    const text = this.dark.toFixed(2);
    if (this.shade.style.opacity !== text) this.shade.style.opacity = text;
  }

  private hear({ heard = [], beds = {} }: Shot, t: number): void {
    const from = this.told;
    this.told = t;
    for (const b of BED_NAMES) this.levels[b].gain = numberAt(beds[b] ?? 0, t);
    for (const h of heard) {
      if (h.at <= from || h.at > t) continue;
      const side = h.by === 'sea' || h.by === 'player' ? 0 : this.host.engine.sideOf(h.by);
      if (side === null) continue;
      this.host.sound.play(h.name, { gain: h.gain ?? 1, rate: h.rate ?? 1, pan: side * PAN, own: true });
    }
  }

  private say(text: string | null, there: number): void {
    // Only what changes is touched, or a screen reader would say it again and again.
    if (text !== null && this.line.textContent !== text) this.line.textContent = text;
    this.line.style.opacity = there.toFixed(2);
    if (text === null && this.line.textContent) this.line.textContent = '';
  }
}

/** The picture behind the button that goes on is at least this dark. */
const DIM = 0.45;
const PAN = 0.7;
