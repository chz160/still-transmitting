import type { SoundName } from '../data/cues.ts';

/** Short effects made from oscillators and filtered noise. No audio files. */

/** Quieter than this is not played at all. */
export const AUDIBLE = 0.02;

export interface PlayOptions {
  gain?: number;
  /** −1 left to 1 right. */
  pan?: number;
  /** Pitch multiplier. */
  rate?: number;
}

type Recipe = (s: Voice) => void;

/** Helpers for building one sound. Times are seconds from its start. */
class Voice {
  constructor(private ctx: AudioContext, private out: AudioNode, private noiseBuffer: AudioBuffer, private t0: number, private rate: number) {}

  private env(gain: number, attack: number, decay: number, at: number): GainNode {
    const g = this.ctx.createGain();
    const t = this.t0 + at;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(gain, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + attack + decay);
    g.connect(this.out);
    return g;
  }

  tone(type: OscillatorType, from: number, to: number, decay: number, gain: number, at = 0, attack = 0.004): void {
    const o = this.ctx.createOscillator();
    const t = this.t0 + at;
    o.type = type;
    o.frequency.setValueAtTime(from * this.rate, t);
    o.frequency.exponentialRampToValueAtTime(Math.max(20, to * this.rate), t + attack + decay);
    o.connect(this.env(gain, attack, decay, at));
    o.start(t);
    o.stop(t + attack + decay + 0.05);
  }

  noise(filter: BiquadFilterType, from: number, to: number, q: number, decay: number, gain: number, at = 0, attack = 0.003): void {
    const n = this.ctx.createBufferSource();
    const f = this.ctx.createBiquadFilter();
    const t = this.t0 + at;
    n.buffer = this.noiseBuffer;
    f.type = filter;
    f.Q.value = q;
    f.frequency.setValueAtTime(from * this.rate, t);
    f.frequency.exponentialRampToValueAtTime(Math.max(30, to * this.rate), t + attack + decay);
    n.connect(f).connect(this.env(gain, attack, decay, at));
    n.start(t, Math.random() * 0.8);
    n.stop(t + attack + decay + 0.05);
  }
}

export const SOUNDS: Record<SoundName, Recipe> = {
  step: (v) => v.noise('lowpass', 700, 250, 0.7, 0.07, 0.16),
  splash: (v) => v.noise('bandpass', 1400, 500, 0.8, 0.16, 0.2),
  swing: (v) => v.noise('bandpass', 700, 2200, 1.4, 0.13, 0.16, 0, 0.03),
  chop: (v) => {
    v.tone('triangle', 190, 90, 0.09, 0.5);
    v.noise('bandpass', 1500, 500, 1.6, 0.08, 0.5);
  },
  mine: (v) => {
    v.tone('square', 1500, 900, 0.05, 0.09);
    v.tone('triangle', 420, 160, 0.09, 0.35);
    v.noise('highpass', 3000, 2000, 0.8, 0.05, 0.3);
  },
  crack: (v) => {
    for (let i = 0; i < 5; i++) v.noise('bandpass', 1800 - i * 200, 700, 2, 0.05, 0.4, i * 0.07);
  },
  thud: (v) => {
    v.tone('sine', 95, 38, 0.3, 0.8);
    v.noise('lowpass', 900, 120, 0.6, 0.35, 0.5);
  },
  rustle: (v) => {
    v.noise('highpass', 2200, 3600, 0.6, 0.1, 0.16);
    v.noise('highpass', 2600, 1800, 0.6, 0.12, 0.13, 0.08);
  },
  open: (v) => {
    v.tone('sawtooth', 160, 240, 0.16, 0.08);
    v.noise('bandpass', 900, 400, 1, 0.12, 0.3, 0.12);
  },
  pickup: (v) => {
    v.tone('triangle', 520, 560, 0.06, 0.18);
    v.tone('triangle', 780, 820, 0.09, 0.16, 0.055);
  },
  hit: (v) => {
    v.tone('triangle', 230, 70, 0.12, 0.7);
    v.noise('lowpass', 2600, 300, 0.8, 0.1, 0.6);
  },
  hurt: (v) => {
    v.tone('sawtooth', 150, 60, 0.22, 0.35);
    v.noise('lowpass', 1400, 200, 0.8, 0.18, 0.6);
  },
  dodge: (v) => v.noise('bandpass', 500, 1500, 0.9, 0.2, 0.3, 0, 0.05),
  /** The Kept: a radio squelch, never a growl. Rising means that a strike is coming. */
  windup: (v) => {
    v.tone('sawtooth', 210, 620, 0.36, 0.14, 0, 0.08);
    v.noise('bandpass', 900, 3200, 5, 0.36, 0.35, 0, 0.1);
  },
  call: (v) => {
    for (const at of [0, 0.13, 0.36]) v.tone('square', 880, 860, 0.05, 0.09, at);
    v.noise('bandpass', 1900, 1700, 7, 0.5, 0.16, 0, 0.05);
  },
  /** Feet that break into a run, with a hiss of static. Real or not, a charge sounds the same. */
  charge: (v) => {
    for (const at of [0, 0.11, 0.21, 0.3]) v.noise('lowpass', 520, 200, 0.8, 0.07, 0.34, at);
    v.noise('bandpass', 2400, 1500, 4, 0.3, 0.13, 0, 0.04);
  },
  /** A heavy tool coming up: metal under strain, slow and low. */
  heave: (v) => {
    v.tone('sawtooth', 70, 190, 0.62, 0.2, 0, 0.12);
    v.tone('square', 320, 520, 0.5, 0.05, 0.1, 0.15);
    v.noise('bandpass', 400, 1500, 4, 0.6, 0.3, 0, 0.16);
  },
  /** The same tool dragged round low over the ground: two scrapes that rise and come faster. Nothing else that threatens says it twice. */
  sweep: (v) => {
    v.noise('bandpass', 700, 1500, 3, 0.3, 0.55, 0, 0.1);
    v.tone('square', 210, 260, 0.26, 0.07, 0, 0.05);
    v.noise('bandpass', 1100, 3200, 3, 0.42, 0.6, 0.42, 0.2);
    v.tone('square', 300, 620, 0.42, 0.08, 0.42, 0.2);
  },
  slam: (v) => {
    v.tone('sine', 120, 34, 0.32, 0.9);
    v.noise('lowpass', 1600, 140, 0.7, 0.26, 0.7);
    v.tone('triangle', 640, 420, 0.2, 0.14);
  },
  /** Breath drawn in through something that has grown over the mouth. */
  gasp: (v) => {
    v.noise('bandpass', 500, 1900, 2.5, 0.34, 0.4, 0, 0.14);
    v.tone('sine', 260, 420, 0.34, 0.07, 0, 0.12);
  },
  /** Clicks of a head that turns after a sound. */
  prick: (v) => {
    for (const at of [0, 0.07, 0.17]) v.noise('bandpass', 2600, 1800, 9, 0.03, 0.5, at);
  },
  /** Two notes, over and over, on an open channel: somebody is being called. */
  radio: (v) => {
    for (let i = 0; i < 4; i++) {
      v.tone('square', 740, 736, 0.12, 0.09, i * 0.38, 0.01);
      v.tone('square', 988, 984, 0.12, 0.09, i * 0.38 + 0.17, 0.01);
    }
    v.noise('bandpass', 1700, 1500, 6, 1.4, 0.16, 0, 0.08);
  },
  scrape: (v) => {
    for (const at of [0, 0.34]) v.noise('lowpass', 480, 260, 0.9, 0.24, 0.3, at, 0.06);
  },
  /** The channel drops out: a whole group has had enough. */
  lost: (v) => {
    v.tone('square', 700, 130, 0.6, 0.12, 0, 0.01);
    v.noise('bandpass', 2600, 500, 3, 0.7, 0.35, 0, 0.02);
  },
  /** Somebody going through leaves: slower and softer than a hand that gathers. */
  brush: (v) => {
    v.noise('bandpass', 2400, 3800, 0.7, 0.3, 0.2, 0, 0.12);
    v.noise('bandpass', 3400, 1900, 0.7, 0.34, 0.14, 0.24, 0.1);
  },
  /** Two careful steps. */
  tread: (v) => {
    for (const at of [0, 0.32]) {
      v.tone('sine', 110, 60, 0.07, 0.3, at, 0.01);
      v.noise('lowpass', 620, 220, 0.8, 0.09, 0.3, at, 0.012);
    }
  },
  /** An open channel that breathes in and out. */
  murmur: (v) => {
    v.noise('bandpass', 1300, 1900, 5, 0.45, 0.26, 0, 0.25);
    v.noise('bandpass', 1700, 1100, 5, 0.5, 0.18, 0.6, 0.15);
  },
  /** A dry twig underfoot. */
  snap: (v) => {
    v.noise('bandpass', 3400, 1500, 3, 0.03, 0.55);
    v.noise('bandpass', 2300, 900, 3, 0.05, 0.4, 0.045);
  },
  /** A small bird: three quick rising notes. */
  chirp: (v) => {
    for (const [i, at] of [0, 0.13, 0.24].entries()) v.tone('sine', 2500 + i * 260, 3300 + i * 200, 0.07, 0.07, at, 0.015);
  },
  /** Several of them leave at once. */
  flutter: (v) => {
    for (let i = 0; i < 9; i++) v.noise('bandpass', 1500 + i * 90, 900, 1.2, 0.035, 0.3 - i * 0.025, i * 0.055, 0.012);
  },
  /** Somebody presses the key of a radio twice, and somebody answers. */
  click: (v) => {
    for (const at of [0, 0.09, 0.42]) {
      v.noise('bandpass', 3000, 2400, 8, 0.02, 0.5, at);
      v.noise('bandpass', 1800, 1600, 4, 0.07, 0.1, at + 0.01);
    }
  },
  /** Two notes, high and low, once: a question and its answer. */
  tones: (v) => {
    v.tone('square', 660, 657, 0.26, 0.08, 0, 0.02);
    v.tone('square', 495, 492, 0.34, 0.08, 0.34, 0.02);
    v.noise('bandpass', 1700, 1500, 6, 0.7, 0.1, 0, 0.05);
  },
  /** Knuckles or a tool on planks, twice. */
  knock: (v) => {
    for (const at of [0, 0.17]) {
      v.tone('triangle', 240, 130, 0.09, 0.6, at);
      v.noise('lowpass', 1200, 300, 0.9, 0.06, 0.4, at);
    }
  },
  /** The carrier, felt more than heard: two low tones a little apart, so that they beat. The second octave is for the speaker of a phone. */
  hum: (v) => {
    v.tone('sine', 82, 80, 2.6, 0.35, 0, 1.1);
    v.tone('triangle', 165, 162, 2.4, 0.2, 0, 1.2);
    v.tone('triangle', 169, 167, 2.4, 0.16, 0, 1.2);
  },
  /** It swells and breaks off. They are here. */
  surge: (v) => {
    v.tone('sawtooth', 82, 170, 1, 0.22, 0, 0.5);
    v.tone('square', 165, 340, 0.8, 0.07, 0.1, 0.5);
    v.noise('bandpass', 700, 2600, 3, 0.7, 0.3, 0.2, 0.5);
  },
  /** An animal at its food: a few soft nibbles. */
  forage: (v) => {
    for (const at of [0, 0.13, 0.3, 0.41]) v.noise('bandpass', 1500, 2300, 1.6, 0.06, 0.24, at, 0.012);
  },
  /** Small feet that get away as fast as they can. */
  patter: (v) => {
    for (let i = 0; i < 7; i++) {
      v.tone('sine', 170, 90, 0.04, 0.22, i * 0.085);
      v.noise('lowpass', 900, 400, 0.8, 0.04, 0.24, i * 0.085);
    }
  },
  /** A short bark, three times: something is out there, and it is not the player. */
  alarm: (v) => {
    for (const at of [0, 0.24, 0.48]) {
      v.tone('triangle', 620, 330, 0.12, 0.34, at, 0.008);
      v.noise('bandpass', 1300, 800, 2, 0.09, 0.22, at);
    }
  },
  /** Low and from the chest, twice. */
  grunt: (v) => {
    for (const at of [0, 0.26]) {
      v.tone('sawtooth', 92, 66, 0.15, 0.26, at, 0.02);
      v.noise('lowpass', 420, 240, 1.2, 0.14, 0.34, at, 0.02);
    }
  },
  /** Air blown out hard, and a hoof that scrapes the ground three times. Rises like everything that says "dodge". */
  snort: (v) => {
    v.noise('bandpass', 700, 1500, 1.8, 0.2, 0.6, 0, 0.03);
    v.tone('sawtooth', 95, 230, 0.55, 0.24, 0, 0.08);
    for (const at of [0.2, 0.42, 0.62]) v.noise('lowpass', 1300, 500, 0.9, 0.1, 0.42, at, 0.02);
  },
  gallop: (v) => {
    for (let i = 0; i < 6; i++) v.tone('sine', 130, 48, 0.08, i % 3 === 2 ? 0.35 : 0.6, Math.floor(i / 3) * 0.3 + (i % 3) * 0.085);
    v.noise('lowpass', 700, 260, 0.8, 0.5, 0.3, 0, 0.06);
  },
  shoot: (v) => {
    v.tone('triangle', 340, 120, 0.12, 0.35);
    v.noise('highpass', 1800, 4200, 0.8, 0.12, 0.2);
  },
  eat: (v) => {
    for (let i = 0; i < 3; i++) v.noise('bandpass', 1100, 700, 2, 0.05, 0.3, i * 0.12);
  },
  /** The body complains: two soft falling notes. */
  warn: (v) => {
    v.tone('triangle', 392, 370, 0.22, 0.28, 0, 0.02);
    v.tone('triangle', 294, 262, 0.4, 0.28, 0.2, 0.02);
  },
  /** A flame going out: a hiss that sinks away. */
  fizzle: (v) => {
    v.noise('highpass', 5200, 1500, 0.7, 0.75, 0.3, 0, 0.02);
    v.tone('triangle', 260, 90, 0.45, 0.22, 0.04, 0.03);
  },
  tap: (v) => v.tone('triangle', 640, 520, 0.05, 0.14),
  defeat: (v) => {
    v.tone('sine', 220, 55, 1.6, 0.5, 0, 0.05);
    v.noise('lowpass', 500, 60, 1, 1.6, 0.4, 0, 0.2);
  },
};

export type { SoundName };

export class Sound {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private noise: AudioBuffer | null = null;
  volume = 0.8;
  /** Names of sounds played, newest last. Lets tests check audio without listening. */
  readonly log: SoundName[] = [];

  /** Browsers only allow sound after a tap. */
  unlock(): void {
    if (!this.ctx) {
      try {
        this.ctx = new AudioContext({ latencyHint: 'interactive' });
      } catch {
        return;
      }
      const limit = this.ctx.createDynamicsCompressor();
      this.master = this.ctx.createGain();
      this.master.gain.value = this.volume;
      this.master.connect(limit).connect(this.ctx.destination);
      this.noise = this.ctx.createBuffer(1, this.ctx.sampleRate * 2, this.ctx.sampleRate);
      const d = this.noise.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    }
    void this.ctx.resume();
  }

  suspend(): void {
    void this.ctx?.suspend();
  }

  play(name: SoundName, { gain = 1, pan = 0, rate = 1 }: PlayOptions = {}): void {
    this.log.push(name);
    if (this.log.length > 60) this.log.shift();
    if (!this.ctx || this.ctx.state !== 'running' || gain < AUDIBLE) return;
    const g = this.ctx.createGain();
    const p = this.ctx.createStereoPanner();
    g.gain.value = gain;
    p.pan.value = Math.max(-1, Math.min(1, pan));
    g.connect(p).connect(this.master!);
    // A little pitch variation keeps repeated hits from sounding mechanical.
    SOUNDS[name](new Voice(this.ctx, g, this.noise!, this.ctx.currentTime + 0.005, rate * (0.94 + Math.random() * 0.12)));
    setTimeout(() => p.disconnect(), 2500);
  }
}
