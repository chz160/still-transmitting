import type { SoundName } from '../data/cues.ts';
import type { Figure, Instrument } from '../data/music.ts';
import { BUSES, QUIET, VOLUME } from '../data/sounds.ts';
import { Bank } from './clips.ts';
import { Mixer, type Levels, type PlayOptions, type Volumes } from './mixer.ts';

export { SOUNDS } from './recipes.ts';
export { AUDIBLE, type PlayOptions } from './mixer.ts';
export type { SoundName };

/** Seconds that the clock of a running context may stand still before it counts as dead, as after a locked screen on some iPhones. */
const DEAD = 2;

/**
 * When there is sound at all. Browsers only allow it after a tap, and phones take it away: for a call, a locked screen, another app or headphones that are pulled
 * out. Whatever should have been heard while there is none is dropped, and never comes later.
 */
export class Sound {
  private ctx: AudioContext | null = null;
  /** Made by a tap before the game was there. Taken in place of a new one, which the browser might keep silent by now. */
  given: AudioContext | null = null;
  private mixer: Mixer | null = null;
  readonly bank = new Bank();
  private volumes: Volumes = { ...VOLUME.first };
  /** The game wants to be heard. */
  private awake = false;
  private quiet = 1;
  private under = false;
  private idle = 0;
  private stood = 0;
  private clock = -1;
  /** Names of sounds played, newest last. Lets tests check audio without listening. */
  readonly log: SoundName[] = [];

  /** Must come from a tap. Any later one brings back what the phone has taken away. */
  unlock(): void {
    this.awake = true;
    this.idle = 0;
    if (this.ctx && (this.ctx.state === 'closed' || this.stood > DEAD)) this.drop();
    if (!this.ctx) {
      try {
        this.ctx = this.given ?? new AudioContext({ latencyHint: 'interactive' });
      } catch {
        return;
      }
      this.given = null;
      this.mixer = new Mixer(this.ctx, this.bank);
      this.mixer.setVolumes(this.volumes);
      this.mixer.setQuiet(this.quiet);
      if (this.under) this.mixer.setUnder(true);
      // Safari says 'interrupted' for a call, and some phones only suspend. When that is over it may go on without another tap, and if not, the next one does it.
      this.ctx.onstatechange = () => {
        if (this.awake && this.ctx?.state === 'suspended') this.resume();
      };
      if (!this.bank.clips.size) void this.bank.fill();
    }
    this.resume();
  }

  /** Nobody is looking. Only `unlock` ends it. */
  suspend(): void {
    this.awake = false;
    this.ctx?.suspend().catch(() => {});
  }

  private resume(): void {
    // A new one starts by itself.
    if (this.silent) return void this.ctx?.suspend().catch(() => {});
    this.ctx?.resume().catch(() => {});
  }

  /** The sounds themselves are kept: they belong to no context. */
  private drop(): void {
    this.ctx!.onstatechange = null;
    this.ctx!.close().catch(() => {});
    this.ctx = this.mixer = null;
    this.stood = 0;
    this.clock = -1;
  }

  private get silent(): boolean {
    return BUSES.every((b) => !this.volumes[b]);
  }

  /** Something played now would be heard now. */
  private get live(): boolean {
    return this.awake && this.ctx?.state === 'running' && this.stood < DEAD;
  }

  setVolumes(v: Volumes): void {
    this.volumes = { ...v };
    this.mixer?.setVolumes(v);
    if (!this.awake) return;
    if (this.silent) this.ctx?.suspend().catch(() => {});
    else if (this.ctx?.state === 'suspended') this.resume();
  }

  play(name: SoundName, options?: PlayOptions): void {
    this.log.push(name);
    if (this.log.length > 60) this.log.shift();
    if (this.live) this.mixer!.play(name, options);
  }

  note(plays: Instrument, note: number, gain: number, pan: number): void {
    if (this.live) this.mixer!.note(plays, note, gain, pan);
  }

  figure(name: Figure, gain: number): void {
    if (this.live) this.mixer!.figure(name, gain);
  }

  setUnder(under: boolean): void {
    this.under = under;
    this.mixer?.setUnder(under);
  }

  /** With every picture, on every page. `dt` is the time since the last one. `quiet` is how much is left of music and surroundings. */
  step(levels: Levels, quiet: number, dt: number): void {
    this.quiet = quiet;
    if (!this.ctx || !this.awake) return;
    this.mixer!.setQuiet(quiet);
    // A pause page that is left open does not keep the phone busy.
    this.idle = quiet ? 0 : this.idle + dt;
    if (this.idle > QUIET.rest) return this.suspend();
    if (this.ctx.state !== 'running') return;
    this.stood = this.ctx.currentTime === this.clock ? this.stood + dt : 0;
    this.clock = this.ctx.currentTime;
    this.mixer!.step(levels, dt);
  }
}
