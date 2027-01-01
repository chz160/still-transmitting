import type { Stage } from '../data/attention.ts';
import type { SoundName } from '../data/cues.ts';
import type { Mood } from '../data/music.ts';
import { BED_NAMES, LIVE, type Bed } from '../data/sounds.ts';
import { Bank, CLIP_NAMES, type ClipName } from './clips.ts';
import { Mixer, silence, type Levels, type PlayOptions, type Volumes } from './mixer.ts';
import { Score } from './score.ts';
import { dice } from './voice.ts';

/** What happens in a rendering, second by second. */
export interface Take {
  seconds: number;
  music?: { mood: Mood; stage: Stage; seed?: number; /** As while a raid is on its way. */ hums?: boolean };
  beds?: Partial<Record<Bed, { gain: number; pan: number }>>;
  effects?: { at: number; name: SoundName; options?: PlayOptions }[];
  volumes?: Volumes;
  /** Somebody sets the volumes in between. */
  turned?: { at: number; volumes: Volumes };
  under?: boolean;
  quiet?: number;
  /** Leave out what the effects would play, but let everything step back for them. */
  only?: 'rest';
}

const STEP = 0.05;

/**
 * Listens to the game without a speaker: the same mixer, clips and score as in play, in an offline context. Only in preview builds and only for tests, which
 * measure what comes out.
 */
export class Lab {
  readonly bank = new Bank();
  readonly names = { clips: CLIP_NAMES, beds: BED_NAMES, kept: CLIP_NAMES.filter((n) => !LIVE.has(n)) };
  private ready: Promise<void> | null = null;
  /** What the game does not keep, for whoever wants to measure it all the same. */
  private spare = new Bank();
  private others: Promise<void> | null = null;

  /** One sound by itself, as it lies in memory. */
  async clip(name: ClipName): Promise<{ rate: number; data: string }> {
    await (this.ready ??= this.bank.all());
    if (LIVE.has(name)) await (this.others ??= this.spare.make(CLIP_NAMES.filter((n) => LIVE.has(n))));
    const { buffer, from, seconds } = (LIVE.has(name) ? this.spare : this.bank).clips.get(name)!;
    const at = Math.round(from * buffer.sampleRate);
    return { rate: buffer.sampleRate, data: pack(buffer.getChannelData(0).slice(at, at + Math.round(seconds * buffer.sampleRate))) };
  }

  async bed(name: Bed): Promise<{ rate: number; data: string }> {
    await (this.ready ??= this.bank.all());
    const b = this.bank.beds.get(name)!;
    return { rate: b.sampleRate, data: pack(b.getChannelData(0)) };
  }

  /** What comes out of the speakers. */
  async take({ seconds, music, beds = {}, effects = [], volumes, turned, under, quiet = 1, only }: Take, rate = 32000): Promise<{ rate: number; left: string; right: string }> {
    await (this.ready ??= this.bank.all());
    const ctx = new OfflineAudioContext(2, Math.ceil(seconds * rate), rate);
    const random = dice(music?.seed ?? 7);
    const mixer = new Mixer(ctx, this.bank, ctx.destination, random);
    const levels: Levels = Object.assign(silence(), beds);
    const score = new Score(random);
    const due = [...effects].sort((a, b) => a.at - b.at);
    if (volumes) mixer.setVolumes(volumes);
    if (under) mixer.setUnder(true);
    mixer.setQuiet(quiet);
    if (only) mixer.mute();
    const step = () => {
      const now = ctx.currentTime;
      if (turned && turned.at <= now + 0.001) {
        mixer.setVolumes(turned.volumes);
        turned = undefined;
      }
      while (due.length && due[0]!.at <= now + 0.001) {
        const { name, options } = due.shift()!;
        mixer.play(name, options);
      }
      if (music) score.step(music.mood, music.stage, STEP, mixer, music.hums);
      mixer.step(levels, STEP);
    };
    step();
    // The rendering stops for a moment at each step, as if a frame of the game came by.
    for (let t = STEP; t < seconds - STEP; t += STEP) void ctx.suspend(t).then(() => (step(), ctx.resume()));
    const b = await ctx.startRendering();
    return { rate, left: pack(b.getChannelData(0)), right: pack(b.getChannelData(1)) };
  }
}

/** Samples as text, because that is what a test can take out of a page. */
function pack(data: Float32Array): string {
  const bytes = new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
  let text = '';
  for (let i = 0; i < bytes.length; i += 32768) text += String.fromCharCode(...bytes.subarray(i, i + 32768));
  return btoa(text);
}
