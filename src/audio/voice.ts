/** What a sound is made of: tones and filtered noise that swell and die away. Times are seconds from its start, pitches Hz. */
export interface Maker {
  /** Slides from one pitch to the other. It rises for `attack`, stays for `hold` and dies away over `decay`. */
  tone(type: OscillatorType, from: number, to: number, decay: number, gain: number, at?: number, attack?: number, hold?: number): void;
  noise(filter: BiquadFilterType, from: number, to: number, q: number, decay: number, gain: number, at?: number, attack?: number, hold?: number): void;
  /** Several tones that sound as one, dulled by a filter that moves. For music. */
  blend(type: OscillatorType, pitches: readonly number[], cut: readonly [number, number], decay: number, gain: number, at?: number, attack?: number, hold?: number): void;
}
export type Recipe = (v: Maker) => void;

/** Of the noise that all of them use. */
const NOISE_SECONDS = 1.5;
const SILENCE = 0.0001;
/** Kept after the end, so that nothing is cut off. */
const TAIL = 0.03;

/** Random numbers that are the same in every run: what the tests measure is what a player hears. */
export function dice(seed: number): () => number {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    s >>>= 0;
    return s / 4294967296;
  };
}

/** Works without a page or a sound device, so it can be made for any rate. */
export function noiseFor(ctx: BaseAudioContext): AudioBuffer {
  const b = ctx.createBuffer(1, Math.round(ctx.sampleRate * NOISE_SECONDS), ctx.sampleRate);
  b.copyToChannel(makeNoise(ctx.sampleRate), 0);
  return b;
}
/** The same for every batch, so that it takes its few milliseconds only once: while the game is loading, or else with the first tap. */
export function makeNoise(rate: number): Float32Array<ArrayBuffer> {
  const length = Math.round(rate * NOISE_SECONDS);
  let d = made.get(length);
  if (!d) {
    const next = dice(20);
    made.set(length, (d = Float32Array.from({ length }, () => next() * 2 - 1)));
  }
  return d;
}
const made = new Map<number, Float32Array<ArrayBuffer>>();

/** Makes a sound out of WebAudio nodes, in the game or in a rendering ahead of time. */
export class Voice implements Maker {
  /** What ends last, to know when it is over. */
  last: AudioScheduledSourceNode | null = null;
  private until = 0;

  constructor(private ctx: BaseAudioContext, private out: AudioNode, private hiss: AudioBuffer, private t0: number, private rate = 1, private random: () => number = Math.random) {}

  private env(gain: number, attack: number, hold: number, decay: number, at: number): GainNode {
    const g = this.ctx.createGain();
    const t = this.t0 + at;
    // From the start, or the last sample before the beginning would go through at full strength and click.
    g.gain.value = SILENCE;
    g.gain.setValueAtTime(SILENCE, t);
    g.gain.linearRampToValueAtTime(gain, t + attack);
    if (hold) g.gain.setValueAtTime(gain, t + attack + hold);
    g.gain.exponentialRampToValueAtTime(SILENCE, t + attack + hold + decay);
    g.connect(this.out);
    return g;
  }

  private run(source: AudioScheduledSourceNode, at: number, length: number, offset?: number): void {
    const t = this.t0 + at;
    if (offset === undefined) source.start(t);
    else (source as AudioBufferSourceNode).start(t, offset);
    source.stop(t + length + TAIL);
    if (at + length < this.until) return;
    this.until = at + length;
    this.last = source;
  }

  private slide(p: AudioParam, from: number, to: number, least: number, at: number, length: number): void {
    p.setValueAtTime(from * this.rate, this.t0 + at);
    p.exponentialRampToValueAtTime(Math.max(least, to * this.rate), this.t0 + at + length);
  }

  tone(type: OscillatorType, from: number, to: number, decay: number, gain: number, at = 0, attack = 0.004, hold = 0): void {
    const o = this.ctx.createOscillator();
    const length = attack + hold + decay;
    o.type = type;
    this.slide(o.frequency, from, to, 20, at, length);
    o.connect(this.env(gain, attack, hold, decay, at));
    this.run(o, at, length);
  }

  noise(filter: BiquadFilterType, from: number, to: number, q: number, decay: number, gain: number, at = 0, attack = 0.003, hold = 0): void {
    const n = this.ctx.createBufferSource();
    const f = this.ctx.createBiquadFilter();
    const length = attack + hold + decay;
    n.buffer = this.hiss;
    n.loop = true;
    f.type = filter;
    f.Q.value = q;
    this.slide(f.frequency, from, to, 30, at, length);
    n.connect(f).connect(this.env(gain, attack, hold, decay, at));
    this.run(n, at, length, this.random() * NOISE_SECONDS);
  }

  blend(type: OscillatorType, pitches: readonly number[], [from, to]: readonly [number, number], decay: number, gain: number, at = 0, attack = 0.01, hold = 0): void {
    const f = this.ctx.createBiquadFilter();
    const length = attack + hold + decay;
    f.type = 'lowpass';
    this.slide(f.frequency, from, to, 30, at, length);
    f.connect(this.env(gain, attack, hold, decay, at));
    for (const pitch of pitches) {
      const o = this.ctx.createOscillator();
      o.type = type;
      o.frequency.value = pitch * this.rate;
      o.connect(f);
      this.run(o, at, length);
    }
  }
}

/** How long a sound takes, without making it. */
export function lengthOf(recipe: Recipe): number {
  let end = 0;
  const until = (at = 0, attack = 0.01, hold = 0, decay = 0) => void (end = Math.max(end, at + attack + hold + decay));
  recipe({
    tone: (_t, _f, _o, decay, _g, at, attack, hold) => until(at, attack, hold, decay),
    noise: (_t, _f, _o, _q, decay, _g, at, attack, hold) => until(at, attack, hold, decay),
    blend: (_t, _p, _c, decay, _g, at, attack, hold) => until(at, attack, hold, decay),
  });
  return end + TAIL;
}
