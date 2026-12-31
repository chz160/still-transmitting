import type { Engine } from '../render/engine.ts';
import type { Pace } from '../render/pace.ts';
import { LEVELS } from '../render/quality.ts';
import type { TrialName } from '../platform/apart.ts';
import type { Sim } from '../sim/sim.ts';
import type { Input } from '../sim/types.ts';
import type { Pages } from '../ui/pages.ts';
import { BUDGET, ChipClock, Meter, screenRate } from './meter.ts';
import { MORE, numbersPage, PARTS, startCard, type Extra } from './pages.ts';
import { player, TURNS } from './player.ts';
import { TRIAL_SCENES, type Trial } from './scenes.ts';

/** What a run needs of the game around it. */
export interface Host {
  engine: Engine;
  pace: Pace;
  pages: Pages;
  /** Opens a game in the place of the one that is there. */
  show(sim: Sim): void;
  /** Lets it be played, with the readout on. */
  play(): void;
  /** Everything stands still. */
  halt(): void;
  /** Wraps what starts the world: it happens as soon as all that it shows is made. */
  soon(go: () => void): (b: HTMLElement) => void;
  turn(): void;
}

/** One picture in so many has the graphics chip timed, because to ask costs a little too. */
const ASKS_CHIP = 5;
/** Seconds at the beginning of a part with other pictures that are not counted, until they come at their new pace. */
const TURNOVER = 1;
/** Calls after the last picture that still had to wait for it. */
const TRAILS = 3;

interface Size {
  width: number;
  height: number;
}

type Part = 'waits' | 'settles' | 'plays' | 'free' | 'more' | 'looks' | 'done';

/** Plays one of the three scenes by itself for a minute, and then shows one page with what this phone made of it (#41). */
export class Run {
  part: Part = 'waits';
  private trial!: Trial;
  private act!: (sim: Sim) => Input;
  private ticks = 0;
  /** Seconds since this part began. */
  private at = 0;
  private play = new Meter();
  private free = new Meter();
  /** One for each step of `MORE` that has begun, with the size of its canvas and as many pictures a second as the cap allows. */
  private more: { meter: Meter; size: Size; cap: number }[] = [];
  /** The canvas in play, and how many times its pixels are drawn now. */
  private size: Size = { width: 0, height: 0 };
  private times = 1;
  private chip: ChipClock | null = null;
  private world = 0;
  private pictures = 0;
  private calls = { n: 0, ms: 0, last: 0 };
  /** The fastest that the screen has been seen to refresh, in Hz. */
  private most = 0;
  /** Times between the calls while nothing is drawn. */
  private idle: number[] = [];
  private began = 0;
  private lock: { release(): Promise<void> } | null = null;

  constructor(private name: TrialName, private host: Host) {
    this.prepare();
    // The pictures go through here, so that nothing of this is in the engine.
    const { engine } = host;
    const draw = engine.render.bind(engine);
    engine.render = (...a) => {
      const asks = this.part === 'plays' && this.pictures % ASKS_CHIP === 0;
      if (asks) this.chip?.begin();
      draw(...a);
      if (asks) this.chip?.end();
    };
    // So do the pixels. The engine asks for as many as the quality has, whenever it fits its canvas.
    const { renderer } = engine;
    const dense = renderer.setPixelRatio.bind(renderer);
    renderer.setPixelRatio = (ratio) => dense(ratio * Math.sqrt(this.times));
  }

  get on(): boolean {
    return this.part === 'settles' || this.part === 'plays' || this.part === 'free' || this.part === 'more';
  }

  /** The scene from its beginning, standing still. */
  private prepare(): void {
    this.trial = TRIAL_SCENES[this.name]();
    this.act = player(this.trial);
    this.ticks = 0;
    this.host.show(this.trial.sim);
  }

  begin(): void {
    const { host } = this;
    this.play = new Meter();
    this.free = new Meter();
    this.more = [];
    this.calls = { n: 0, ms: 0, last: 0 };
    this.idle.length = 0;
    this.pictures = this.at = this.world = 0;
    this.part = 'settles';
    this.chip = new ChipClock(host.engine.renderer.getContext() as WebGL2RenderingContext, (ms) => this.play.chip(ms));
    // Nobody touches the phone for a minute, and many screens go dark before that.
    void this.stayAwake();
    host.play();
  }

  private async stayAwake(): Promise<void> {
    try {
      const lock = await (navigator as unknown as { wakeLock: { request(what: 'screen'): Promise<{ release(): Promise<void> }> } }).wakeLock.request('screen');
      if (this.on) this.lock = lock;
      else await lock.release();
    } catch {
      // Then whoever holds the phone has to touch it now and then.
    }
  }

  input(sim: Sim): Input {
    this.began = performance.now();
    if (++this.ticks % (TURNS * 30) === 0) this.host.turn();
    return this.act(sim);
  }

  /** Right after each tick. */
  stepped(sim: Sim): void {
    this.world += performance.now() - this.began;
    this.trial.hold(sim, this.ticks / 30);
  }

  /** Every call of the screen, also those without a picture. */
  asked(now: number): void {
    const { calls, idle } = this;
    const ms = now - calls.last;
    calls.last = now;
    this.most = Math.max(this.most, this.host.pace.rate);
    if (this.part === 'plays') {
      calls.n++;
      calls.ms += ms;
    } else if (this.part === 'looks') {
      idle.push(ms);
      this.at += ms / 1000;
      // On a phone that is busy with something else these are few.
      if (this.at >= PARTS.looks && idle.length >= TRAILS + 8) this.finish();
    }
  }

  /** After each picture: the time since the last one, and what this one took so far. `since` is when it began. */
  drawn(ms: number, work: number, since: number): void {
    if (!this.on) return;
    const { host: { engine, pace }, world } = this;
    const { calls, triangles } = engine.stats;
    this.world = 0;
    this.at += ms / 1000;
    this.pictures++;
    this.chip?.look();
    const meter = this.part === 'plays' ? this.play : this.at <= TURNOVER ? null : this.part === 'free' ? this.free : this.part === 'more' ? this.more.at(-1)!.meter : null;
    const n = meter?.frame({ ms, work, world, calls, triangles, level: engine.level.name }, pace.step);
    // This message is only read when the browser is done with the page for this picture as well.
    if (meter && n !== undefined) {
      const { port1, port2 } = new MessageChannel();
      port1.onmessage = () => {
        meter.whole(n, performance.now() - since);
        port1.close();
      };
      port2.postMessage(0);
    }
    if (this.part === 'settles' && this.at >= PARTS.settles) this.go('plays');
    else if (this.part === 'plays' && this.at >= PARTS.plays) {
      this.chip?.drop();
      this.go('free');
      // Only the cap goes. The quality stays what it was.
      pace.capped = false;
      engine.settings.quality = LEVELS.indexOf(engine.level);
    } else if (this.part === 'free' && this.at >= PARTS.free + TURNOVER) {
      this.size = this.canvas();
      pace.capped = true;
      this.draw(MORE[0]);
    } else if (this.part === 'more' && this.at >= PARTS.more + TURNOVER) {
      Object.assign(this.more.at(-1)!, { size: this.canvas(), cap: 1000 / Math.max(pace.step, BUDGET) });
      const next = MORE[this.more.length];
      if (next) return this.draw(next);
      this.go('looks');
      this.rest();
    }
  }

  /** What the browser really made of the canvas, which may be less than it was asked for. */
  private canvas(): Size {
    const gl = this.host.engine.renderer.getContext();
    return { width: gl.drawingBufferWidth, height: gl.drawingBufferHeight };
  }

  /** So many times the pixels from the next picture on. */
  private draw(times: number): void {
    this.times = times;
    this.host.engine.applyQuality();
    this.more.push({ meter: new Meter(), size: this.size, cap: 0 });
    this.go('more');
  }

  private go(part: Part): void {
    this.part = part;
    this.at = 0;
  }

  /** Back to how a phone begins. */
  private rest(): void {
    this.chip?.drop();
    this.chip = null;
    this.host.pace.capped = true;
    this.host.engine.settings.quality = 'auto';
    if (this.times !== 1) {
      this.times = 1;
      this.host.engine.applyQuality();
    }
    void this.lock?.release().catch(() => {});
    this.lock = null;
    this.host.halt();
  }

  /** A call, a turned phone, the back gesture: half a minute of it says nothing, so it begins again. */
  stop(): void {
    // All pictures are counted by then.
    if (this.part === 'looks') return this.finish();
    if (!this.on) return;
    this.part = 'waits';
    this.rest();
    this.open(startCard(this.name, 'It was broken off, so there are no numbers. Start begins the minute again.'));
    this.prepare();
  }

  private finish(): void {
    this.part = 'done';
    const now = new Date();
    const two = (n: number) => `${n}`.padStart(2, '0');
    const idle = screenRate(this.idle.slice(TRAILS));
    const more = this.more.map(({ meter, size, cap }): Extra => ({ times: (size.width * size.height) / (this.size.width * this.size.height), fps: meter.summary().usual, cap }));
    const html = numbersPage({
      scene: this.name, play: this.play.summary(), free: this.free.summary(), more, rate: { most: Math.max(this.most, idle), idle, play: this.calls.ms ? (this.calls.n * 1000) / this.calls.ms : 0 },
      screen: { width: window.innerWidth, height: window.innerHeight, density: window.devicePixelRatio || 1 }, drawn: this.size,
      version: __COMMIT__ || 'unknown', when: `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())} ${two(now.getHours())}:${two(now.getMinutes())}`,
    });
    this.open(html);
  }

  private open(html: string): void {
    const go = this.host.soon(() => this.begin());
    this.host.pages.open('title', html, {
      play: go,
      again: (b) => {
        this.prepare();
        go(b);
      },
    });
  }
}
