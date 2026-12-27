import './ui/style.css';
import { Sound, type SoundName } from './audio/sound.ts';
import { NODES } from './data/nodes.ts';
import { enterFullscreen, isPortrait, vibrate } from './platform/screen.ts';
import { Engine } from './render/engine.ts';
import { FixedClock } from './sim/clock.ts';
import { newGame } from './sim/newGame.ts';
import { pickTarget } from './sim/systems/context.ts';
import type { SimEvent } from './sim/types.ts';
import { G } from './sim/world/area.ts';
import { Hud, make } from './ui/hud.ts';
import { blockGestures, Controls } from './ui/input.ts';
import { defeatPage, lostPage, lostText, Pages, pausePage, titlePage, turnPage } from './ui/pages.ts';

/** Time between attempts to get a new picture, in ms. The first wait leaves the browser time to bring the old one back, which is quicker. */
const RETRY_PICTURE = 5000;

type Mode = 'title' | 'playing' | 'paused' | 'defeat';

class Game {
  sim = newGame({ seed: (Date.now() / 1000) | 0 });
  mode: Mode = 'title';
  readonly engine: Engine;
  readonly hud = new Hud();
  readonly pages = new Pages();
  readonly turn = make(turnPage());
  /** Lies over whatever page is open while there is no picture, so that page is still there afterwards. */
  readonly dark = make(lostPage());
  readonly controls: Controls;
  readonly sound = new Sound();
  private clock = new FixedClock();
  private last = 0;
  private statsOn = false;
  private times: number[] = [];
  private workSum = 0;
  private darkFor = 0;
  private tries = 0;

  constructor(app: HTMLElement) {
    const canvas = make('<canvas id="view"></canvas>') as HTMLCanvasElement;
    app.append(canvas, this.hud.root, this.pages.root, this.dark, this.turn);
    blockGestures(app);
    this.engine = new Engine(canvas);
    this.engine.setSim(this.sim);
    // The world stands still without a picture, and only a tap starts it again, so the player can look around first.
    this.engine.onLost = () => {
      this.pause();
      this.tries = this.darkFor = 0;
      this.showDark();
    };
    this.engine.onBack = () => this.showDark();
    this.dark.querySelector('button')!.addEventListener('click', () => this.renewPicture());
    this.controls = new Controls(this.hud.stickZone, this.hud.stick);
    this.controls.bind(this.hud.button('action'), 'action');
    this.controls.bind(this.hud.button('dodge'), 'dodge');
    this.controls.bind(this.hud.button('quick'), 'quick');
    this.controls.onRotate = (by) => this.engine.rotate(by);
    this.controls.onPause = () => (this.mode === 'paused' ? this.resume() : this.pause());
    this.hud.button('rotate').addEventListener('click', () => this.engine.rotate(1));
    this.hud.button('pause').addEventListener('click', () => this.pause());
    this.hud.button('bag').addEventListener('click', () => this.hud.toast('The bag comes in the next build'));
    window.addEventListener('resize', () => this.layout());
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden) return;
      this.pause();
      this.sound.suspend();
    });
    this.showTitle();
    this.layout();
    requestAnimationFrame(this.frame);
  }

  private showTitle(): void {
    this.mode = 'title';
    this.hud.root.hidden = true;
    this.pages.open('title', titlePage(), { play: () => this.play() });
  }

  play(): void {
    if (this.engine.lost) return;
    void enterFullscreen();
    this.sound.unlock();
    this.pages.close();
    this.mode = 'playing';
    this.hud.root.hidden = false;
    this.controls.enabled = true;
    this.hud.stick.style.left = '17%';
    this.hud.stick.style.top = '66%';
    this.hud.stick.classList.add('hint');
    this.clock.reset();
    this.engine.quality.settle();
  }

  pause(): void {
    if (this.mode !== 'playing') return;
    this.mode = 'paused';
    this.controls.enabled = false;
    this.controls.release();
    this.pages.open('pause', pausePage(), {
      resume: () => this.resume(),
      stats: () => {
        this.statsOn = !this.statsOn;
        this.engine.readMemory();
        this.hud.showStats(this.statsOn ? this.engine.stats : null);
      },
    });
  }

  resume(): void {
    if (this.mode !== 'paused' || this.engine.lost) return;
    void enterFullscreen();
    this.sound.unlock();
    this.pages.close();
    this.mode = 'playing';
    this.controls.enabled = true;
    this.clock.reset();
    this.engine.quality.settle();
  }

  private showDark(): void {
    this.dark.hidden = !this.engine.lost;
    this.dark.querySelector('p')!.textContent = lostText(this.tries);
    this.dark.querySelector('button')!.hidden = !this.tries;
  }

  private renewPicture(): void {
    this.darkFor = 0;
    this.tries++;
    if (!this.engine.renew()) this.showDark();
  }

  private restart(): void {
    if (this.engine.lost) return;
    this.sim = newGame({ seed: (Date.now() / 1000) | 0 });
    this.engine.setSim(this.sim);
    this.play();
  }

  private layout(): void {
    this.engine.resize();
    this.turn.hidden = !isPortrait();
    if (isPortrait()) this.pause();
  }

  private frame = (now: number): void => {
    requestAnimationFrame(this.frame);
    const ms = Math.max(0, now - this.last);
    this.last = now;
    const dt = Math.min(0.1, ms / 1000);
    const start = performance.now();
    if (this.engine.lost) {
      // One long gap, such as a visit to another app, is not waiting: the browser needs its moment after that.
      this.darkFor += Math.min(ms, 1000);
      if (this.darkFor >= RETRY_PICTURE) this.renewPicture();
    }
    if (this.mode === 'playing') {
      for (let n = this.clock.advance(ms / 1000); n > 0; n--) {
        this.sim.step(this.controls.take(this.engine.cameraYaw));
        this.engine.onEvents(this.sim.events);
        this.hud.onEvents(this.sim.events);
        this.react(this.sim.events);
      }
    }
    const target = this.mode === 'playing' && !this.sim.state.player.defeated ? pickTarget(this.sim) : null;
    this.engine.render(this.mode === 'playing' ? this.clock.alpha : 1, this.mode === 'paused' ? 0 : dt, target);
    if (this.mode === 'playing') this.hud.update(this.sim, target, dt);
    this.measure(ms, performance.now() - start);
  };

  private measure(ms: number, work: number): void {
    if (this.mode !== 'playing') return;
    if (this.engine.settings.quality === 'auto' && this.engine.quality.frame(ms, work)) this.engine.applyQuality();
    this.times.push(ms);
    this.workSum += work;
    if (this.times.length < 30) return;
    const s = this.engine.stats;
    s.frame = this.times.reduce((a, b) => a + b, 0) / this.times.length;
    s.worst = Math.max(...this.times);
    s.work = this.workSum / this.times.length;
    s.fps = 1000 / s.frame;
    this.times.length = this.workSum = 0;
    if (!this.statsOn) return;
    this.engine.readMemory();
    this.hud.showStats(s);
  }

  /** Sound and vibration for what just happened. */
  private react(events: readonly SimEvent[]): void {
    const at = (name: SoundName, x: number, y: number, gain = 1, rate = 1) => {
      const b = this.engine.bearing(x, y);
      this.sound.play(name, { gain: gain * Math.max(0, 1 - b.dist / 24) ** 1.5, pan: b.dist < 0.5 ? 0 : (b.right / b.dist) * Math.min(1, b.dist / 7), rate });
    };
    for (const e of events) {
      switch (e.type) {
        case 'step':
          at(e.ground === G.shallow ? 'splash' : 'step', e.x, e.y, e.loud >= 8 ? 1 : e.loud >= 4 ? 0.65 : 0.25, e.ground === G.rock || e.ground === G.shingle ? 1.5 : 1);
          break;
        case 'swing':
          at('swing', e.x, e.y);
          break;
        case 'nodeHit':
          at(NODES[e.kind].harvest === 'mine' ? 'mine' : 'chop', e.x, e.y, e.weak ? 0.5 : 1);
          vibrate(12);
          break;
        case 'nodeGone': {
          const h = NODES[e.kind].harvest;
          at(h === 'chop' || h === 'mine' ? 'crack' : h === 'open' ? 'open' : 'rustle', e.x, e.y);
          if (h === 'chop') setTimeout(() => at('thud', e.x, e.y), 750);
          break;
        }
        case 'pickup':
          at('pickup', e.x, e.y);
          break;
        case 'keptHit':
          at('hit', e.x, e.y, 1, e.dead ? 0.7 : 1);
          vibrate(20);
          break;
        case 'keptSpot':
        case 'keptFlee':
        case 'keptWindup': {
          at(e.type === 'keptWindup' ? 'windup' : 'call', e.x, e.y);
          const b = this.engine.bearing(e.x, e.y);
          if (b.dist > 5) this.hud.cue(b.right, b.up, 900);
          break;
        }
        case 'keptStrike':
          at('swing', e.x, e.y, 1.2, 0.7);
          break;
        case 'playerHurt':
          at('hurt', e.x, e.y);
          vibrate([30, 30, 50]);
          break;
        case 'dodge':
          at('dodge', e.x, e.y);
          break;
        case 'shoot':
          at('shoot', e.x, e.y);
          break;
        case 'used':
          this.sound.play('eat');
          break;
        case 'defeat':
          this.sound.play('defeat');
          this.controls.enabled = false;
          this.controls.release();
          setTimeout(() => {
            this.mode = 'defeat';
            this.hud.root.hidden = true;
            this.pages.open('defeat', defeatPage(), { again: () => this.restart() });
          }, 1400);
          break;
        default:
      }
    }
  }
}

const game = new Game(document.getElementById('app')!);

if (__PREVIEW__) Object.assign(window, { __game: game });
