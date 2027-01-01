import type { SoundName } from '../data/cues.ts';
import { LEVELS } from '../data/levels.ts';
import type { Figure, Instrument } from '../data/music.ts';
import { BEDS, BED_NAMES, BEDS_KEPT, LIVE, type Bed, type Part } from '../data/sounds.ts';
import { BED_SOUNDS, FIGURE_SOUNDS, PART_SOUNDS, SOUNDS, TUNED } from './recipes.ts';
import { dice, lengthOf, makeNoise, noiseFor, Voice, type Recipe } from './voice.ts';

export type ClipName = SoundName | Part | `play/${Instrument}` | `figure/${Figure}`;

const named = <K extends string, P extends string>(prefix: P, all: Record<K, Recipe>) => Object.fromEntries(Object.entries<Recipe>(all).map(([k, r]) => [`${prefix}/${k}`, r])) as Record<`${P}/${K}`, Recipe>;

/** Everything that is played from start to end. */
export const CLIPS: Record<ClipName, Recipe> = {
  ...SOUNDS,
  ...PART_SOUNDS,
  ...named('play', Object.fromEntries(Object.entries(TUNED).map(([k, t]) => [k, t.recipe])) as Record<Instrument, Recipe>),
  ...named('figure', FIGURE_SOUNDS),
};
export const CLIP_NAMES = Object.keys(CLIPS) as ClipName[];
const LENGTHS = new Map(CLIP_NAMES.map((n) => [n, lengthOf(CLIPS[n])]));
export const secondsOf = (name: ClipName): number => LENGTHS.get(name)!;

/** A piece of a buffer. */
export interface Clip {
  buffer: AudioBuffer;
  from: number;
  seconds: number;
}

/** Nothing here is higher than half of these, and half the samples are half the memory. */
const RATE = 32000;
const BED_RATE = 24000;
/** The one thing that all of them need. It takes no sound device, so it can be there before the first tap. */
export const prepareSounds = (): void => void makeNoise(RATE);
/** So many sounds are made in one go. More would hold up a frame of the game. */
const BATCH = 4;
const GAP = 0.02;
const GRID = 128 / RATE;
/** A bed runs in before its loop begins, and its end goes over into its beginning. */
const RUN_IN = 0.1;
const SEAM = 0.35;

/** What a player hears in the first seconds is made first. The radio too: after a load it says at once how things stand, and then not again for a while. */
const FIRST: readonly ClipName[] = ['tap', 'figure/ticks', 'figure/answer', 'figure/crowd', 'step/sand', 'step/shingle', 'step/grass', 'step/earth', 'step/water', 'swing', 'chirp', 'take/leaves', 'take/wood', 'take/stones', 'get/soft', 'get/wood', 'get/stone', 'play/warm', 'play/pluck'];

const seedOf = (name: string) => [...name].reduce((h, c) => Math.imul(h ^ c.charCodeAt(0), 16777619), 2166136261);

/** Builds a sound into a running or an offline context. */
export function build(ctx: BaseAudioContext, name: ClipName, out: AudioNode, hiss: AudioBuffer, at: number, rate = 1): Voice {
  const v = new Voice(ctx, out, hiss, at, rate, dice(seedOf(name)));
  CLIPS[name](v);
  return v;
}

/**
 * All sounds, made once. A phone then only plays pieces of memory, whatever a sound is made of. They are made after the first tap, a few at a time, by the
 * browser's own audio thread, so the game does not wait for them. Those that are not there yet are built on the spot by the mixer.
 */
export class Bank {
  readonly clips = new Map<ClipName, Clip>();
  readonly beds = new Map<Bed, AudioBuffer>();
  /** Those that are being played, or about to be. They are never let go of. */
  readonly heard = new Set<Bed>();
  /** Seconds of beds that are kept. */
  room = BEDS_KEPT;
  private wanted: (() => Promise<void>)[] = [];
  private asked = new Set<Bed>();
  private busy: Promise<void> | null = null;

  /** Makes everything but the beds, which are made when they are first heard. */
  fill(): Promise<void> {
    return this.make([...FIRST, ...CLIP_NAMES.filter((n) => !FIRST.includes(n) && !LIVE.has(n))]);
  }
  make(order: readonly ClipName[]): Promise<void> {
    for (let i = 0; i < order.length; i += BATCH) this.wanted.push(() => this.batch(order.slice(i, i + BATCH)));
    return this.work();
  }

  /** The loop of a bed, or null while it is being made. */
  bed(name: Bed): AudioBuffer | null {
    const b = this.beds.get(name);
    if (b) return b;
    if (!this.asked.has(name)) {
      this.asked.add(name);
      // Before the rest of the small ones: somebody stands at the sea and does not hear it.
      this.wanted.unshift(() => this.loop(name));
      void this.work();
    }
    return null;
  }

  /** Nobody hears it any more. It stays as long as there is room for it, and goes before those that were heard later. */
  rest(name: Bed): void {
    this.heard.delete(name);
    const b = this.beds.get(name);
    if (!b) return;
    this.beds.delete(name);
    this.beds.set(name, b);
  }
  /** Lets go of those that have not been heard for the longest until there is room for another. */
  private clear(seconds: number): void {
    let kept = seconds;
    for (const name of this.beds.keys()) kept += BEDS[name].seconds;
    for (const name of [...this.beds.keys()]) {
      if (kept <= this.room) return;
      if (this.heard.has(name)) continue;
      this.beds.delete(name);
      this.asked.delete(name);
      kept -= BEDS[name].seconds;
    }
  }

  /** All that there is, also what the game would not keep at the same time. For whoever measures it. */
  async all(): Promise<void> {
    this.room = Infinity;
    for (const b of BED_NAMES) this.bed(b);
    await this.fill();
  }

  get bytes(): number {
    const own = new Set([...[...this.clips.values()].map((c) => c.buffer), ...this.beds.values()]);
    return [...own].reduce((n, b) => n + b.length * b.numberOfChannels * 4, 0);
  }

  private work(): Promise<void> {
    return (this.busy ??= (async () => {
      try {
        // This may have begun with the tap that starts the game, which is to be answered first.
        await new Promise((done) => setTimeout(done));
        for (let next; (next = this.wanted.shift()); ) await next();
      } catch {
        // A browser that cannot do this builds every sound as it is played, and has no music.
        this.wanted.length = 0;
      }
      this.busy = null;
    })());
  }

  private async batch(names: ClipName[]): Promise<void> {
    let end = GRID * 4;
    const places = names.map((name) => {
      const from = end;
      // On the grid in which the browser works, so that a sound comes out the same whatever is made beside it.
      end = Math.ceil((end + secondsOf(name) + GAP) / GRID) * GRID;
      return { name, from };
    });
    const ctx = new OfflineAudioContext(1, Math.ceil(end * RATE), RATE);
    const hiss = noiseFor(ctx);
    for (const { name, from } of places) {
      const out = ctx.createGain();
      out.gain.value = LEVELS[name];
      out.connect(ctx.destination);
      build(ctx, name, out, hiss, from);
    }
    const buffer = await ctx.startRendering();
    for (const { name, from } of places) this.clips.set(name, { buffer, from, seconds: secondsOf(name) });
  }

  private async loop(name: Bed): Promise<void> {
    const { seconds } = BEDS[name];
    this.clear(seconds);
    const ctx = new OfflineAudioContext(1, Math.ceil((RUN_IN + seconds + SEAM + 0.05) * BED_RATE), BED_RATE);
    const out = ctx.createGain();
    out.gain.value = LEVELS[`bed/${name}`];
    out.connect(ctx.destination);
    const random = dice(seedOf(name));
    BED_SOUNDS[name](new Voice(ctx, out, noiseFor(ctx), 0, 1, random), RUN_IN + seconds + SEAM, random);
    const whole = (await ctx.startRendering()).getChannelData(0);
    const start = Math.round(RUN_IN * BED_RATE);
    const n = Math.round(seconds * BED_RATE);
    const seam = Math.round(SEAM * BED_RATE);
    const loop = whole.slice(start, start + n);
    // A tone goes round in whole turns, so its two ends are the same and add up as they are. Two pieces of noise have nothing in common, and add up as their squares.
    const even = name === 'mast' ? 1 : 0.5;
    for (let i = 0; i < seam; i++) {
      const k = i / seam;
      loop[i] = loop[i]! * k ** even + whole[start + n + i]! * (1 - k) ** even;
    }
    const b = new AudioBuffer({ length: n, sampleRate: BED_RATE });
    b.copyToChannel(loop, 0);
    this.beds.set(name, b);
  }
}
