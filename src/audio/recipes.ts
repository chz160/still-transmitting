import type { SoundName } from '../data/cues.ts';
import { FIGURES, FIGURE_SECONDS, type Figure, type Instrument } from '../data/music.ts';
import type { Bed, Part } from '../data/sounds.ts';
import type { Recipe } from './voice.ts';

/**
 * How every sound is made. Nothing is recorded, nobody speaks. The Kept sound like a radio, static and gear, never like an animal.
 * The speaker of a phone gives hardly anything below 500 Hz, so whatever matters has something above that. A test measures it.
 */

export const SOUNDS: Record<SoundName, Recipe> = {
  step: (v) => v.noise('lowpass', 1500, 500, 0.7, 0.07, 0.3, 0, 0.006),
  splash: (v) => {
    v.noise('bandpass', 1400, 500, 0.8, 0.16, 0.5);
    v.tone('sine', 700, 1300, 0.05, 0.1, 0.07);
  },
  swing: (v) => v.noise('bandpass', 700, 2200, 1.4, 0.13, 0.5, 0, 0.03),
  chop: (v) => {
    v.tone('triangle', 190, 90, 0.09, 0.3);
    v.noise('bandpass', 1500, 700, 1.6, 0.08, 1);
  },
  mine: (v) => {
    v.tone('square', 1500, 900, 0.05, 0.09);
    v.tone('triangle', 640, 420, 0.09, 0.35);
    v.noise('highpass', 3000, 2000, 0.8, 0.05, 0.4);
  },
  crack: (v) => {
    for (let i = 0; i < 5; i++) v.noise('bandpass', 2300 - i * 280, 800, 2, 0.07, 0.7, i * 0.08);
  },
  thud: (v) => {
    v.tone('sine', 95, 38, 0.3, 0.3);
    v.noise('lowpass', 900, 120, 0.6, 0.35, 0.3);
    v.noise('bandpass', 1300, 750, 1.2, 0.18, 1.1, 0.005, 0.01);
    // It comes to rest, and what hangs on it after that.
    v.noise('bandpass', 1000, 600, 1, 0.12, 0.6, 0.2, 0.01);
    v.noise('bandpass', 3200, 2200, 0.8, 0.3, 0.22, 0.12, 0.08);
  },
  /** A piece that is about to fall: it groans, in jerks that come quicker and quicker, and something in it splits. */
  creak: (v) => {
    for (let i = 0, at = 0; i < 9; at += 0.085 - i * 0.006, i++) {
      v.tone('sawtooth', 640 + i * 45, 560 + i * 45, 0.045, 0.16, at, 0.004);
      v.noise('bandpass', 1150 + i * 70, 950 + i * 70, 7, 0.04, 0.9, at, 0.004);
    }
    v.noise('bandpass', 2400, 1100, 1.8, 0.09, 1.1, 0.56);
  },
  rustle: (v) => {
    v.noise('highpass', 2200, 3600, 0.6, 0.1, 0.16);
    v.noise('highpass', 2600, 1800, 0.6, 0.12, 0.13, 0.08);
  },
  open: (v) => {
    v.tone('sawtooth', 160, 240, 0.16, 0.12);
    v.noise('bandpass', 900, 400, 1, 0.12, 0.5, 0.12);
  },
  pickup: (v) => {
    v.tone('triangle', 520, 560, 0.06, 0.18);
    v.tone('triangle', 780, 820, 0.09, 0.16, 0.055);
  },
  hit: (v) => {
    v.tone('triangle', 230, 70, 0.12, 0.2);
    v.tone('triangle', 760, 520, 0.1, 0.2);
    v.noise('bandpass', 1500, 700, 0.9, 0.15, 1);
  },
  hurt: (v) => {
    v.tone('sawtooth', 150, 60, 0.22, 0.2);
    v.noise('bandpass', 1500, 600, 0.9, 0.09, 0.9);
    v.tone('square', 1180, 390, 0.3, 0.16, 0.02, 0.01);
  },
  dodge: (v) => v.noise('bandpass', 500, 1500, 0.9, 0.2, 0.5, 0, 0.05),
  /** The Kept: a radio squelch, never a growl. Rising means that a strike is coming. */
  windup: (v) => {
    v.tone('sawtooth', 210, 620, 0.22, 0.2, 0, 0.12, 0.1);
    v.noise('bandpass', 900, 3400, 5, 0.18, 0.7, 0, 0.12, 0.14);
  },
  call: (v) => {
    for (const at of [0, 0.12, 0.34]) v.tone('square', 1480, 1460, 0.06, 0.13, at);
    v.noise('bandpass', 2700, 2300, 5, 0.55, 0.4, 0, 0.05);
  },
  /** Feet that break into a run, with a hiss of static. Real or not, a charge sounds the same. */
  charge: (v) => {
    for (const at of [0, 0.11, 0.21, 0.3]) {
      v.noise('lowpass', 520, 200, 0.8, 0.07, 0.15, at);
      v.noise('bandpass', 1050, 700, 1.4, 0.08, 0.9, at, 0.006);
    }
    v.noise('bandpass', 2700, 2100, 3, 0.3, 0.6, 0, 0.03, 0.18);
  },
  /** A heavy tool coming up: metal under strain, slow and low. */
  heave: (v) => {
    v.tone('sawtooth', 70, 190, 0.62, 0.12, 0, 0.12);
    v.tone('square', 610, 640, 0.3, 0.05, 0.02, 0.15, 0.25);
    v.noise('bandpass', 620, 900, 3, 0.35, 0.7, 0, 0.16, 0.3);
    // It catches three times on the way up.
    for (const at of [0.16, 0.36, 0.56]) v.noise('bandpass', 3300, 3000, 3, 0.07, 0.8, at, 0.003);
  },
  /** The same tool dragged round low over the ground: two scrapes that rise and come faster. Nothing else that threatens says it twice. */
  sweep: (v) => {
    v.noise('bandpass', 700, 1300, 3, 0.2, 0.6, 0, 0.07);
    v.tone('square', 520, 700, 0.2, 0.12, 0, 0.07);
    v.noise('bandpass', 1100, 3000, 3, 0.26, 0.5, 0.42, 0.18);
    v.tone('square', 700, 1500, 0.26, 0.16, 0.42, 0.18);
  },
  slam: (v) => {
    v.tone('sine', 120, 34, 0.32, 0.35);
    v.noise('bandpass', 1100, 500, 0.6, 0.1, 0.8);
    for (const [pitch, gain] of [[640, 0.24], [677, 0.2], [1130, 0.18], [1890, 0.08]] as const) v.tone('triangle', pitch, pitch * 0.99, 0.6, gain, 0, 0.003);
  },
  /** Breath drawn in through something that has grown over the mouth. It catches on the way, higher each time. */
  gasp: (v) => {
    for (let i = 0; i < 5; i++) v.noise('bandpass', 700 + i * 380, 900 + i * 420, 4, 0.05, 0.7 + i * 0.08, i * 0.1, 0.03);
  },
  /** Scrap in a tin: a handful of dull metal knocks that run together. Nothing else in the game jingles. */
  rattle: (v) => {
    for (const [at, pitch] of [[0, 1180], [0.07, 1420], [0.13, 1050], [0.2, 1530], [0.27, 1240], [0.35, 1390]] as const) {
      v.tone('triangle', pitch, pitch * 0.97, 0.07, 0.28, at, 0.002);
      v.tone('square', pitch * 2.41, pitch * 2.38, 0.03, 0.05, at, 0.002);
      v.noise('bandpass', 3400, 2600, 2.5, 0.05, 0.5, at, 0.003);
    }
  },
  /** Clicks of a head that turns after a sound. */
  prick: (v) => {
    for (const at of [0, 0.07, 0.17]) {
      v.noise('bandpass', 2700, 2200, 2.5, 0.06, 1, at);
      v.tone('triangle', 2500, 2450, 0.05, 0.16, at, 0.002);
    }
  },
  /** Two notes, over and over, on an open channel: somebody is being called. */
  radio: (v) => {
    for (let i = 0; i < 4; i++) {
      v.tone('square', 740, 736, 0.12, 0.12, i * 0.38, 0.01);
      v.tone('square', 988, 984, 0.12, 0.12, i * 0.38 + 0.17, 0.01);
    }
    v.noise('bandpass', 1700, 1500, 6, 1.4, 0.16, 0, 0.08);
  },
  scrape: (v) => {
    for (const [at, pitch] of [[0, 1050], [0.42, 1350]] as const) {
      v.noise('lowpass', 480, 260, 0.9, 0.24, 0.2, at, 0.06);
      v.noise('bandpass', pitch, pitch * 1.25, 3, 0.12, 0.7, at, 0.09, 0.14);
    }
  },
  /** The channel drops out: a whole group has had enough. */
  lost: (v) => {
    v.tone('square', 1400, 260, 0.6, 0.14, 0, 0.01);
    v.noise('bandpass', 2600, 500, 3, 0.7, 0.45, 0, 0.02);
  },
  /** Somebody going through leaves: slower and softer than a hand that gathers. */
  brush: (v) => {
    v.noise('bandpass', 2400, 3800, 0.7, 0.3, 0.26, 0, 0.12);
    v.noise('bandpass', 3400, 1900, 0.7, 0.34, 0.2, 0.24, 0.1);
  },
  /** Two careful steps. The weight is for headphones, the grit for the speaker of a phone. */
  tread: (v) => {
    for (const at of [0, 0.32]) {
      v.tone('sine', 110, 60, 0.07, 0.12, at, 0.01);
      v.noise('bandpass', 1050, 720, 1.4, 0.14, 1, at, 0.016);
      v.noise('bandpass', 2500, 2100, 1.5, 0.07, 0.5, at + 0.06, 0.02);
    }
  },
  /** An open channel that breathes in and out. */
  murmur: (v) => {
    v.noise('bandpass', 1300, 1900, 5, 0.45, 0.42, 0, 0.25);
    v.noise('bandpass', 1700, 1100, 5, 0.5, 0.32, 0.6, 0.15);
  },
  /** A dry twig underfoot. */
  snap: (v) => {
    v.noise('bandpass', 3400, 1700, 2.2, 0.05, 0.9);
    v.noise('bandpass', 2300, 1100, 2.2, 0.08, 0.8, 0.055);
  },
  /** A small bird: three quick rising notes. */
  chirp: (v) => {
    for (const [i, at] of [0, 0.13, 0.24].entries()) v.tone('sine', 2500 + i * 260, 3300 + i * 200, 0.07, 0.07, at, 0.015);
  },
  /** Several of them leave at once. */
  flutter: (v) => {
    for (let i = 0; i < 9; i++) v.noise('bandpass', 1500 + i * 90, 900, 1.2, 0.035, 0.5 - i * 0.04, i * 0.055, 0.012);
  },
  /** Somebody presses the key of a radio twice, and somebody answers. */
  click: (v) => {
    for (const at of [0, 0.09, 0.42]) {
      v.noise('bandpass', 3000, 2400, 8, 0.02, 0.9, at);
      v.noise('bandpass', 1800, 1600, 4, 0.07, 0.2, at + 0.01);
    }
  },
  /** Two notes, high and low, once: a question and its answer. */
  tones: (v) => {
    v.tone('square', 990, 986, 0.1, 0.12, 0, 0.02, 0.18);
    v.tone('square', 660, 657, 0.14, 0.12, 0.36, 0.02, 0.24);
    v.noise('bandpass', 2300, 2100, 4, 0.2, 0.25, 0, 0.04, 0.5);
  },
  /** Knuckles or a tool on planks, twice. */
  knock: (v) => {
    for (const at of [0, 0.17]) {
      v.tone('triangle', 240, 130, 0.09, 0.3, at);
      v.tone('triangle', 740, 660, 0.09, 0.5, at);
      v.noise('lowpass', 1200, 300, 0.9, 0.06, 0.4, at);
    }
  },
  /** The carrier: a low tone, which the speaker of a phone does not give, and those that belong to it higher up, in pairs that beat. From them the ear makes up the low one. */
  hum: (v) => {
    v.tone('sine', 82, 80, 2.6, 0.2, 0, 1.1);
    for (const [pitch, gain] of [[165, 0.07], [169, 0.05], [660, 0.16], [676, 0.16], [990, 0.13], [1006, 0.09]] as const) v.tone('triangle', pitch, pitch * 0.985, 2.4, gain, 0, 1.2);
  },
  /** It swells and breaks off. They are here. */
  surge: (v) => {
    v.tone('sawtooth', 82, 170, 1, 0.12, 0, 0.5);
    v.tone('square', 440, 900, 0.8, 0.1, 0.1, 0.5);
    v.noise('bandpass', 700, 2600, 3, 0.7, 0.45, 0.2, 0.5);
  },
  /** The beacon answers its own light: one clear note. */
  ping: (v) => {
    v.tone('sine', 1244, 1242, 0.5, 0.1, 0, 0.02, 0.12);
    v.tone('sine', 2489, 2486, 0.25, 0.025, 0, 0.02, 0.1);
  },
  /**
   * The beacon in the radio: one clean note, long and then short, always at the same pitch. Everything that warns slides, beats, crackles or goes up and down, so this does none of it.
   */
  signal: (v) => {
    for (const [at, hold] of [[0, 0.75], [1.15, 0.15]] as const) {
      v.tone('sine', 1047, 1047, 0.22, 0.12, at, 0.05, hold);
      v.tone('sine', 2093, 2093, 0.2, 0.05, at, 0.05, hold);
    }
  },
  /** The same note when the beacon has too little: it sinks, catches itself and sinks again, and there are holes in it. The pitch is still the one that everybody knows by then. */
  thin: (v) => {
    for (const [at, hold, to, gain] of [[0, 0.5, 1010, 0.11], [0.72, 0.16, 975, 0.07], [1.05, 0.34, 940, 0.09], [1.62, 0.08, 905, 0.05], [1.86, 0.5, 830, 0.06]] as const) {
      v.tone('sine', 1047, to, 0.16, gain, at, 0.03, hold);
      v.tone('sine', 2093, to * 2, 0.1, gain * 0.35, at, 0.03, hold);
    }
    for (const at of [0.62, 1.52, 1.78]) v.noise('bandpass', 2600, 2200, 5, 0.03, 0.5, at, 0.002);
  },
  /** Two heavy contacts that meet, and the box rings after them. */
  clack: (v) => {
    v.tone('triangle', 260, 120, 0.16, 0.45);
    v.noise('bandpass', 1900, 1300, 2.5, 0.05, 1.3);
    v.noise('bandpass', 2700, 2100, 4, 0.04, 1, 0.07);
    v.tone('triangle', 1180, 1165, 0.35, 0.1, 0.07);
    v.tone('triangle', 660, 672, 0.7, 0.14, 0.12, 0.15, 0.2);
  },
  /** A lever that nothing holds: it swings down, hits its stop and jumps once. */
  drops: (v) => {
    v.noise('bandpass', 800, 1700, 1.6, 0.2, 0.3, 0, 0.12);
    for (const [at, gain] of [[0.3, 1], [0.47, 0.45]] as const) {
      v.tone('triangle', 420, 240, 0.09, 0.35 * gain, at, 0.002);
      v.noise('bandpass', 1500, 900, 2.2, 0.07, 1.1 * gain, at, 0.002);
    }
  },
  /** A transformer, far off: one steady tone with all its overtones, which comes up and stays. No beat as in the hum of the Kept, and nothing in it that moves. */
  mains: (v) => {
    for (const [pitch, gain] of [[100, 0.12], [200, 0.08], [400, 0.07], [600, 0.12], [800, 0.07], [1000, 0.05], [1200, 0.03]] as const) v.tone('triangle', pitch, pitch, 1.1, gain, 0, 0.9, 1.6);
  },
  /** A sleeve on glass, there and back, with grit under it. */
  wipe: (v) => {
    v.noise('bandpass', 1500, 2600, 1.6, 0.16, 0.45, 0, 0.07);
    v.noise('bandpass', 2400, 1300, 1.6, 0.18, 0.4, 0.26, 0.07);
  },
  /** A lamp that has been cold for years: a tick in the glass, and a small clear note. */
  lampOn: (v) => {
    v.noise('bandpass', 3300, 2900, 7, 0.02, 1.1);
    v.tone('triangle', 1568, 1568, 0.22, 0.09, 0.02, 0.01, 0.03);
    v.noise('bandpass', 2500, 2300, 6, 0.02, 0.5, 0.11);
  },
  /** An electric bolt goes back, a wheel is let go, and a heavy door of steel turns and comes to rest. */
  safe: (v) => {
    v.tone('square', 620, 590, 0.07, 0.06, 0, 0.004, 0.03);
    v.noise('bandpass', 1500, 1150, 2.5, 0.09, 1.1, 0.3);
    // The hinges, and the door when it comes to rest.
    v.noise('bandpass', 720, 960, 6, 0.6, 0.75, 0.45, 0.3, 0.3);
    v.tone('triangle', 190, 110, 0.32, 0.2, 1.55, 0.004);
    v.noise('bandpass', 1000, 620, 1.4, 0.16, 0.8, 1.55);
  },
  /** Bolts, and planks that run up in their groove. */
  slides: (v) => {
    v.noise('bandpass', 1800, 1500, 3, 0.05, 1);
    v.noise('bandpass', 700, 1300, 1.3, 0.3, 0.6, 0.1, 0.12, 0.25);
    v.tone('triangle', 330, 190, 0.1, 0.35, 0.72, 0.003);
    v.noise('bandpass', 1200, 800, 1.8, 0.07, 0.8, 0.72);
  },
  /** Two short notes of an old machine, the second higher. */
  agrees: (v) => {
    v.tone('square', 784, 784, 0.05, 0.07, 0, 0.005, 0.08);
    v.tone('square', 1175, 1175, 0.1, 0.07, 0.17, 0.005, 0.14);
  },
  /** The same note twice, and dull. It is a no and not a warning. */
  denied: (v) => {
    for (const at of [0, 0.19]) v.tone('square', 587, 580, 0.04, 0.08, at, 0.005, 0.09);
  },
  /** A spoon on the bottom of a pan. The long one rings, and the short one is stopped by the hand at once: nobody has to know a pitch to tell them apart. */
  tapLong: (v) => {
    v.noise('bandpass', 2600, 2200, 4, 0.02, 0.7);
    for (const [pitch, gain] of [[932, 0.16], [1540, 0.1], [2380, 0.05]] as const) v.tone('triangle', pitch, pitch * 0.997, 0.5, gain, 0, 0.002, 0.04);
  },
  tapShort: (v) => {
    v.noise('bandpass', 2600, 1900, 3, 0.03, 1);
    v.tone('triangle', 932, 900, 0.045, 0.2, 0, 0.002);
  },
  /** An electric bell in an iron bowl, which beats for as long as the button is down. Steady, where everything that warns changes. */
  bellLong: (v) => bell(v, 9),
  bellShort: (v) => bell(v, 2),
  /** A breaker that has had its day: a crack, a spit of sparks, and something that fries. */
  burns: (v) => {
    v.noise('bandpass', 1500, 700, 1.2, 0.13, 0.75, 0, 0.002, 0.03);
    v.tone('triangle', 640, 260, 0.14, 0.3, 0, 0.002);
    for (const at of [0.09, 0.15, 0.24, 0.3, 0.41]) v.noise('bandpass', 3000 - at * 2000, 2200, 5, 0.025, 0.6 - at, at, 0.002);
    v.noise('bandpass', 2300, 1500, 1.5, 0.55, 0.3, 0.12, 0.1);
  },
  /** One turn of a dry axle, and the teeth of its stop. */
  winds: (v) => {
    v.tone('sawtooth', 610, 760, 0.12, 0.035, 0, 0.06, 0.08);
    v.tone('sawtooth', 790, 640, 0.14, 0.03, 0.24, 0.05, 0.06);
    for (const at of [0.06, 0.26, 0.46]) v.noise('bandpass', 1900, 1500, 5, 0.025, 0.8, at, 0.002);
  },
  /** An electric motor that has to get something heavy going, and then the same that loses it again. Steady at the one end of it, unlike anything that warns. */
  pumpUp: (v) => {
    for (const [from, to, gain] of [[90, 240, 0.16], [180, 480, 0.1], [450, 1200, 0.06]] as const) v.tone('sawtooth', from, to, 1.3, gain, 0, 0.3);
    v.noise('bandpass', 500, 1100, 1.6, 1.5, 0.3, 0.1, 0.5);
  },
  pumpDown: (v) => {
    for (const [from, to, gain] of [[240, 60, 0.16], [480, 120, 0.1], [1200, 300, 0.06]] as const) v.tone('sawtooth', from, to, 1.4, gain, 0, 0.02);
    v.noise('bandpass', 1100, 350, 1.6, 1.5, 0.3, 0, 0.02);
  },
  /** A spring that lets go of one tooth. */
  tick: (v) => {
    v.noise('bandpass', 2300, 1900, 5, 0.02, 1.1, 0, 0.002);
    v.tone('triangle', 1250, 1180, 0.05, 0.12, 0, 0.002);
  },
  /**
   * The beacon once it has the modulator. The pitch of `signal`, but it wavers now as if something were carried on it: seven notes as uneven as words, over a steady one. It is no voice, and nobody
   * could take it for one. The words are read.
   */
  warning: (v) => {
    v.tone('sine', 523, 523, 1.9, 0.05, 0, 0.12, 1.4);
    for (const [at, pitch, hold] of [[0.05, 1047, 0.16], [0.32, 1175, 0.08], [0.5, 1047, 0.2], [0.86, 932, 0.1], [1.05, 1047, 0.07], [1.22, 1175, 0.12], [1.46, 932, 0.3]] as const) {
      v.tone('triangle', pitch, pitch * 0.985, 0.09, 0.1, at, 0.03, hold);
      v.tone('sine', pitch * 2, pitch * 1.97, 0.09, 0.03, at, 0.03, hold);
    }
  },
  /** An animal at its food: a few soft nibbles. */
  forage: (v) => {
    for (const at of [0, 0.13, 0.3, 0.41]) v.noise('bandpass', 1500, 2300, 1.6, 0.06, 0.34, at, 0.012);
  },
  /** Small feet that get away as fast as they can. */
  patter: (v) => {
    for (let i = 0; i < 7; i++) {
      v.tone('sine', 170, 90, 0.04, 0.15, i * 0.085);
      v.noise('bandpass', 1150, 800, 1.2, 0.045, 0.9, i * 0.085);
    }
  },
  /** A short bark, three times: something is out there, and it is not the player. */
  alarm: (v) => {
    for (const at of [0, 0.24, 0.48]) {
      v.tone('triangle', 980, 520, 0.13, 0.34, at, 0.008);
      v.noise('bandpass', 900, 620, 2, 0.1, 0.3, at);
    }
  },
  /** Low and from the chest, twice. */
  grunt: (v) => {
    for (const [at, long] of [[0, 0.12], [0.2, 0.3]] as const) {
      v.tone('sawtooth', 92, 66, long, 0.14, at, 0.02);
      v.noise('bandpass', 700, 580, 3.5, long, 1.6, at, 0.025, 0.04);
    }
  },
  /** Air blown out hard, and a hoof that scrapes the ground three times. Rises like everything that says "dodge". */
  snort: (v) => {
    v.noise('bandpass', 800, 2400, 1.8, 0.24, 1, 0, 0.05);
    v.tone('sawtooth', 95, 230, 0.55, 0.12, 0, 0.08);
    for (const [i, at] of [0.3, 0.46, 0.62].entries()) v.noise('bandpass', 1500 + i * 450, 2300 + i * 500, 2, 0.1, 0.6, at, 0.03);
  },
  gallop: (v) => {
    for (let i = 0; i < 6; i++) {
      const [at, gain] = [Math.floor(i / 3) * 0.3 + (i % 3) * 0.085, i % 3 === 2 ? 0.6 : 1];
      v.tone('sine', 130, 48, 0.08, 0.14 * gain, at);
      v.noise('bandpass', 900, 620, 1.4, 0.1, 1.3 * gain, at, 0.008);
    }
    v.noise('lowpass', 700, 260, 0.8, 0.5, 0.3, 0, 0.06);
  },
  shoot: (v) => {
    v.tone('triangle', 720, 420, 0.18, 0.2, 0, 0.006);
    v.noise('highpass', 1800, 4200, 0.8, 0.12, 0.2);
  },
  eat: (v) => {
    for (let i = 0; i < 3; i++) v.noise('bandpass', 1100, 700, 2, 0.05, 0.5, i * 0.12);
  },
  /** The body complains: two soft notes, close together, and the second sinks. */
  warn: (v) => {
    v.tone('triangle', 392, 370, 0.22, 0.14, 0, 0.02);
    v.tone('triangle', 740, 735, 0.16, 0.2, 0, 0.02);
    v.tone('triangle', 294, 220, 0.6, 0.12, 0.2, 0.02);
    v.tone('triangle', 740, 520, 0.6, 0.22, 0.2, 0.02);
  },
  /** A flame going out: a hiss that sinks away. */
  fizzle: (v) => {
    v.noise('highpass', 5200, 1500, 0.7, 0.75, 0.3, 0, 0.02);
    v.tone('triangle', 260, 90, 0.45, 0.22, 0.04, 0.03);
  },
  /** Dry roots that break one after another, and the hollow ground under them. */
  splinter: (v) => {
    v.tone('triangle', 420, 240, 0.08, 0.3);
    for (const [i, at] of [0, 0.035, 0.09, 0.15].entries()) v.noise('bandpass', 2700 - i * 420, 1200, 2.4, 0.045, 1 - i * 0.15, at, 0.002);
  },
  /** Something very large draws breath, in three pulls that rise and grow: whoever hears the second still has time to go. */
  swell: (v) => {
    for (const [i, at] of [0, 0.62, 1.24].entries()) {
      const [k, gain] = [1 + i * 0.34, 0.6 + i * 0.25];
      for (const [pitch, part] of [[392, 0.1], [523, 0.1]] as const) v.tone('triangle', pitch * k * 0.9, pitch * k * 1.1, 0.42, part * gain, at, 0.34);
      v.noise('bandpass', 1500 * k, 1900 * k, 5, 0.42, 1.1 * gain, at, 0.3);
    }
  },
  /** And lets it go through a hundred small holes, which whistle as it sinks. */
  blow: (v) => {
    for (const [pitch, gain] of [[1760, 0.14], [2093, 0.12], [2637, 0.09]] as const) v.tone('triangle', pitch, pitch * 0.62, 1.05, gain, 0, 0.03, 0.35);
    v.noise('bandpass', 3400, 2300, 1.2, 1.1, 0.5, 0, 0.03, 0.4);
  },
  /** A bough that is bent back: two long groans of wood, the second higher, and fibres that part in between. */
  bough: (v) => {
    for (const [at, pitch] of [[0, 470], [0.36, 640]] as const) {
      v.tone('sawtooth', pitch, pitch * 1.3, 0.3, 0.16, at, 0.05, 0.05);
      v.tone('square', pitch * 2.02, pitch * 2.5, 0.28, 0.06, at, 0.06, 0.05);
      v.noise('bandpass', pitch * 3, pitch * 3.8, 9, 0.28, 1.1, at, 0.05);
    }
    for (const at of [0.28, 0.33, 0.62, 0.66, 0.7]) v.noise('bandpass', 3400, 2300, 3, 0.03, 1.2, at, 0.003);
  },
  /** Something very heavy is wound up on a ratchet, tooth by tooth, quicker towards the top. */
  hoist: (v) => {
    for (let i = 0, at = 0; i < 10; at += 0.15 - i * 0.011, i++) {
      v.tone('triangle', 560 + i * 90, 540 + i * 90, 0.085, 0.24, at, 0.004);
      v.noise('bandpass', 1900 + i * 160, 1500, 2.5, 0.05, 0.45, at, 0.004);
    }
    v.tone('sine', 60, 130, 0.95, 0.06, 0, 0.3);
  },
  /** The ground boils: bubbles that come up from below, more and more of them. */
  well: (v) => {
    for (let i = 0, at = 0; i < 11; at += 0.12 - i * 0.007, i++) v.tone('sine', 380 + ((i * 7) % 5) * 90, 900 + ((i * 7) % 5) * 170, 0.07, 0.3, at, 0.012);
    v.noise('lowpass', 420, 900, 1, 0.85, 0.45, 0, 0.5);
  },
  /** Two stamps, a scrape, and a breath let out between the teeth. */
  stamp: (v) => {
    for (const at of [0, 0.27]) {
      v.tone('sine', 130, 45, 0.16, 0.3, at);
      v.noise('bandpass', 1250, 560, 0.9, 0.13, 1.4, at, 0.004);
    }
    v.noise('bandpass', 5200, 3300, 1.2, 0.4, 0.55, 0.52, 0.12);
  },
  footfall: (v) => {
    v.tone('sine', 90, 38, 0.24, 0.2, 0, 0.008);
    v.noise('bandpass', 820, 560, 2.2, 0.12, 1.5, 0, 0.006);
    // Grit under the sole, as he puts his weight on it.
    v.noise('bandpass', 1700, 1300, 2.5, 0.2, 0.6, 0.15, 0.1);
  },
  /** Roots that give way one after the other, down to the thickest. */
  tear: (v) => {
    for (let i = 0; i < 8; i++) v.noise('bandpass', 3000 - i * 270, 1500 - i * 110, 1.6, 0.09 + i * 0.012, 0.6 + i * 0.05, i * 0.13, 0.004);
    v.tone('sawtooth', 240, 70, 1, 0.12, 0.1, 0.1);
    v.tone('triangle', 900, 210, 0.8, 0.18, 0.55, 0.02);
  },
  /** Glass, a rack of steel, and a charge that runs out into the floor. */
  crash: (v) => {
    v.noise('highpass', 4200, 2600, 0.7, 0.3, 0.6);
    for (const [pitch, at] of [[2960, 0.02], [3710, 0.06], [2350, 0.11], [4180, 0.17]] as const) v.tone('triangle', pitch, pitch * 0.98, 0.32, 0.14, at, 0.002);
    v.tone('triangle', 310, 170, 0.25, 0.4);
    for (let i = 0; i < 12; i++) v.tone('square', 1500, 700, 0.028, 0.14, 0.28 + i * 0.055, 0.003);
  },
  /** A switch, and three valves that light up one after the other, each a step higher. */
  valves: (v) => {
    for (const [i, pitch] of [784, 1175, 1760].entries()) {
      v.noise('bandpass', 2900, 2300, 4, 0.03, 0.8, i * 0.17);
      v.tone('triangle', pitch * 0.8, pitch, 0.16 + i * 0.12, 0.16, 0.02 + i * 0.17, 0.02, 0.05 + i * 0.1);
    }
  },
  /** The same the other way: it sinks, and something in it ticks as it cools. */
  dies: (v) => {
    for (const [pitch, gain] of [[1320, 0.12], [880, 0.12], [440, 0.08]] as const) v.tone('triangle', pitch, pitch * 0.22, 0.75, gain, 0, 0.01);
    for (const at of [0.55, 0.72, 0.95]) v.noise('bandpass', 4300, 3900, 7, 0.02, 1.1, at, 0.002);
  },
  /** Dull and short: bark, and nothing under it that minds. */
  glance: (v) => {
    v.tone('triangle', 520, 470, 0.05, 0.4, 0, 0.003);
    v.noise('bandpass', 950, 800, 2.5, 0.05, 0.9, 0, 0.003);
    v.noise('bandpass', 3000, 4600, 1.5, 0.11, 0.3, 0.03, 0.02);
  },
  /** A strap, a buckle, and one breath through a filter. */
  mask: (v) => {
    v.noise('bandpass', 2300, 3100, 1.4, 0.08, 0.3, 0, 0.02);
    v.tone('triangle', 1650, 1600, 0.04, 0.16, 0.13, 0.002);
    v.noise('bandpass', 900, 1500, 3, 0.45, 0.6, 0.25, 0.2);
  },
  /** Three hard puffs of air, each shorter than the last, and the breath that is drawn in after them. Only air, no voice. */
  cough: (v) => {
    for (const [at, k] of [[0, 1], [0.26, 0.85], [0.46, 0.7]] as const) {
      v.noise('bandpass', 1150 * k, 620, 1.6, 0.13, 1.1 * k, at, 0.004, 0.02);
      v.noise('bandpass', 2300 * k, 1500, 2.2, 0.08, 0.5 * k, at, 0.003);
    }
    v.noise('bandpass', 1300, 2100, 2.5, 0.34, 0.3, 0.74, 0.18, 0.05);
  },
  tap: (v) => v.tone('triangle', 640, 520, 0.05, 0.14),
  defeat: (v) => {
    v.tone('sine', 220, 55, 1.6, 0.25, 0, 0.05);
    v.tone('triangle', 1320, 330, 1.7, 0.25, 0, 0.05);
    v.noise('bandpass', 1600, 500, 1, 1.6, 0.4, 0, 0.2);
  },
};

/** One bubble that bursts, or a drop. */
/** So many strokes of the hammer, and then the bowl dies away. */
function bell(v: Parameters<Recipe>[0], strokes: number): void {
  for (let i = 0; i < strokes; i++) {
    const last = i === strokes - 1;
    v.noise('bandpass', 3100, 2700, 6, 0.012, 0.5, i * 0.055, 0.001);
    v.tone('triangle', 1245, 1245, last ? 0.3 : 0.06, 0.13, i * 0.055, 0.002);
    v.tone('sine', 2960, 2960, last ? 0.2 : 0.05, 0.05, i * 0.055, 0.002);
  }
}
const drop = (v: Parameters<Recipe>[0], pitch: number, gain: number, at: number) => v.tone('sine', pitch, pitch * 1.9, 0.045, gain, at, 0.006);

export const PART_SOUNDS: Record<Part, Recipe> = {
  // Under foot: soft ground is slow and dull, hard ground is short and bright.
  'step/sand': (v) => {
    v.noise('lowpass', 1500, 600, 0.6, 0.11, 0.3, 0, 0.018);
    v.noise('bandpass', 2400, 1500, 0.7, 0.08, 0.1, 0.035, 0.02);
  },
  'step/shingle': (v) => {
    for (const [i, at] of [0, 0.022, 0.041, 0.075].entries()) v.noise('bandpass', 2700 + i * 420, 1900, 4, 0.03, 0.5 - i * 0.07, at);
    v.noise('bandpass', 800, 500, 1, 0.06, 0.25);
  },
  'step/grass': (v) => {
    v.noise('bandpass', 3000, 4200, 0.7, 0.09, 0.2, 0, 0.022);
    v.noise('lowpass', 700, 300, 0.7, 0.07, 0.2, 0.01);
  },
  'step/litter': (v) => {
    v.noise('lowpass', 800, 350, 0.7, 0.08, 0.25);
    for (const [i, at] of [0.004, 0.037, 0.062, 0.1].entries()) v.noise('bandpass', 1900 + (i % 2) * 900, 1500, 3, 0.022, 0.4, at);
  },
  'step/mud': (v) => {
    v.tone('sine', 300, 140, 0.09, 0.12, 0, 0.01);
    v.noise('bandpass', 760, 520, 2, 0.09, 0.6, 0, 0.012);
    v.noise('bandpass', 700, 1500, 5, 0.05, 0.9, 0.095, 0.02);
  },
  'step/rock': (v) => {
    v.tone('triangle', 1450, 1150, 0.03, 0.2, 0, 0.002);
    v.noise('bandpass', 3000, 2100, 1.8, 0.035, 0.5, 0, 0.002);
  },
  'step/ash': (v) => v.noise('lowpass', 950, 420, 0.5, 0.15, 0.34, 0, 0.035),
  'step/earth': (v) => {
    v.tone('sine', 150, 80, 0.06, 0.12);
    v.noise('bandpass', 850, 560, 2.5, 0.05, 0.8, 0, 0.004);
    v.noise('bandpass', 1500, 1100, 2, 0.03, 0.3, 0.06, 0.004);
  },
  'step/wood': (v) => {
    v.tone('triangle', 330, 240, 0.08, 0.16, 0, 0.003);
    v.tone('triangle', 710, 600, 0.09, 0.22, 0, 0.003);
    v.noise('bandpass', 950, 760, 5, 0.09, 1, 0, 0.003);
  },
  'step/water': (v) => {
    v.noise('bandpass', 1500, 500, 0.8, 0.17, 0.5, 0, 0.012);
    drop(v, 620, 0.16, 0.06);
    drop(v, 880, 0.1, 0.13);
  },
  'step/cave': (v) => {
    v.tone('triangle', 1000, 700, 0.03, 0.2, 0, 0.002);
    v.noise('bandpass', 1700, 900, 1.2, 0.05, 0.5, 0, 0.002);
    v.tone('sine', 1320, 1310, 0.2, 0.05, 0.01);
  },
  'step/growth': (v) => {
    v.noise('bandpass', 700, 1700, 6, 0.1, 0.7, 0, 0.02);
    drop(v, 480, 0.2, 0.05);
  },
  'step/roots': (v) => {
    v.tone('triangle', 390, 300, 0.06, 0.14, 0, 0.003);
    v.noise('bandpass', 1500, 1000, 3, 0.05, 0.6, 0, 0.004);
    v.noise('bandpass', 2400, 1900, 4, 0.03, 0.3, 0.05, 0.004);
  },
  // What strikes.
  'with/hands': (v) => v.noise('lowpass', 1300, 400, 0.8, 0.06, 0.5, 0, 0.005),
  'with/club': (v) => {
    v.tone('triangle', 620, 480, 0.06, 0.3);
    v.noise('bandpass', 1050, 760, 2, 0.05, 0.9);
  },
  'with/stone': (v) => {
    v.tone('triangle', 960, 700, 0.03, 0.3, 0, 0.002);
    v.noise('bandpass', 1900, 1300, 2, 0.035, 0.7, 0, 0.002);
  },
  'with/steel': (v) => {
    for (const [pitch, gain] of [[1870, 0.16], [2930, 0.12], [4310, 0.07]] as const) v.tone('sine', pitch, pitch * 0.995, 0.22, gain, 0, 0.002);
    v.noise('highpass', 4000, 3000, 0.7, 0.025, 0.3, 0, 0.002);
  },
  'with/point': (v) => v.noise('bandpass', 2600, 900, 2, 0.05, 0.7, 0, 0.004),
  'with/arrow': (v) => {
    v.noise('bandpass', 3200, 1400, 3, 0.03, 0.7, 0, 0.002);
    v.tone('triangle', 520, 470, 0.14, 0.2, 0.01);
  },
  'with/hammer': (v) => {
    v.tone('triangle', 780, 640, 0.035, 0.35, 0, 0.002);
    v.noise('bandpass', 1500, 1000, 2, 0.03, 0.6, 0, 0.002);
  },
  // What is struck.
  'on/wood': (v) => {
    v.tone('triangle', 200, 100, 0.09, 0.2);
    v.tone('triangle', 930, 820, 0.08, 0.3, 0, 0.002);
    v.noise('bandpass', 1500, 900, 2.2, 0.06, 0.9);
  },
  'on/dry': (v) => {
    v.tone('triangle', 560, 430, 0.05, 0.3);
    for (const at of [0, 0.03]) v.noise('bandpass', 2200, 1300, 3, 0.035, 0.6, at);
  },
  'on/rock': (v) => {
    v.tone('triangle', 520, 220, 0.07, 0.25);
    v.noise('highpass', 2600, 1900, 0.8, 0.05, 0.3);
    for (const at of [0.06, 0.11]) v.noise('bandpass', 3400, 2600, 5, 0.02, 0.3, at);
  },
  'on/planks': (v) => {
    v.tone('triangle', 290, 200, 0.1, 0.2);
    v.tone('triangle', 640, 560, 0.1, 0.2);
    v.noise('bandpass', 860, 700, 5, 0.11, 1.2);
  },
  'on/boughs': (v) => {
    v.noise('bandpass', 2600, 1700, 0.8, 0.12, 0.25, 0, 0.01);
    v.noise('bandpass', 800, 500, 2, 0.06, 0.5);
  },
  /** Cloth over a harness with buckles. */
  'on/gear': (v) => {
    v.tone('triangle', 230, 80, 0.11, 0.25);
    v.noise('bandpass', 1300, 650, 0.8, 0.1, 0.9);
    v.tone('square', 2350, 2300, 0.05, 0.05, 0.025);
  },
  'on/hide': (v) => {
    v.tone('triangle', 260, 90, 0.12, 0.22);
    v.noise('bandpass', 850, 560, 1, 0.13, 1.1);
  },
  'on/shell': (v) => {
    v.tone('triangle', 1500, 1050, 0.03, 0.25, 0, 0.002);
    for (const at of [0, 0.035]) v.noise('bandpass', 2700, 1900, 4, 0.025, 0.7, at);
  },
  /** Tough and wet, like a rope that is under strain. */
  'on/growth': (v) => {
    v.tone('triangle', 320, 170, 0.1, 0.2);
    v.noise('bandpass', 900, 1700, 4, 0.1, 1, 0, 0.006);
    drop(v, 560, 0.18, 0.07);
  },
  // What is gathered.
  'take/leaves': (v) => {
    v.noise('highpass', 2200, 3600, 0.6, 0.1, 0.16);
    v.noise('highpass', 2600, 1800, 0.6, 0.12, 0.13, 0.08);
  },
  'take/reeds': (v) => {
    for (const at of [0, 0.05, 0.11]) v.noise('bandpass', 1500, 3300, 3.5, 0.06, 0.4, at, 0.01);
  },
  'take/wood': (v) => {
    v.tone('triangle', 780, 700, 0.05, 0.3);
    v.tone('triangle', 610, 560, 0.06, 0.3, 0.08);
    v.noise('bandpass', 1100, 800, 2, 0.06, 0.3, 0.08);
  },
  'take/stones': (v) => {
    for (const [i, at] of [0, 0.07, 0.12].entries()) {
      v.tone('triangle', 1350 - i * 190, 1100 - i * 170, 0.03, 0.22, at, 0.002);
      v.noise('bandpass', 2900, 2200, 3, 0.025, 0.4, at, 0.002);
    }
  },
  'take/metal': (v) => {
    for (const [pitch, at] of [[1130, 0], [1790, 0.012], [2590, 0.02], [940, 0.13]] as const) v.tone('triangle', pitch, pitch * 0.99, 0.16, 0.12, at, 0.002);
    v.noise('bandpass', 3100, 2000, 1.5, 0.06, 0.3);
  },
  'take/crate': (v) => {
    v.tone('sawtooth', 170, 260, 0.16, 0.12);
    v.noise('bandpass', 1100, 700, 5, 0.14, 0.7, 0.02, 0.05);
    v.noise('bandpass', 800, 500, 2, 0.08, 0.6, 0.19);
  },
  // What gives way.
  'break/rock': (v) => {
    v.noise('lowpass', 2200, 400, 0.7, 0.2, 0.6);
    for (const [i, at] of [0.03, 0.09, 0.14, 0.22, 0.31].entries()) v.noise('bandpass', 2600 - i * 300, 1100, 3, 0.04, 0.6, at);
  },
  'break/planks': (v) => {
    v.tone('triangle', 250, 90, 0.16, 0.25);
    for (const [i, at] of [0, 0.05, 0.13, 0.19, 0.3].entries()) v.noise('bandpass', 1600 - i * 150, 700, 3.5, 0.07, 1.2, at);
    // It comes down, and the last of it rolls out.
    v.noise('lowpass', 1100, 260, 0.6, 0.3, 0.7, 0.42, 0.02);
    for (const [i, at] of [0.46, 0.55, 0.68, 0.84].entries()) v.noise('bandpass', 1250 - i * 110, 800, 4, 0.06, 0.9 - i * 0.18, at);
  },
  'break/apart': (v) => {
    for (const at of [0, 0.12]) v.tone('sawtooth', 240, 180, 0.07, 0.12, at);
    for (const at of [0.02, 0.14, 0.24]) v.noise('bandpass', 900, 600, 4, 0.05, 0.6, at);
  },
  'break/growth': (v) => {
    for (const [i, at] of [0, 0.07, 0.16, 0.28].entries()) v.noise('bandpass', 1000 + i * 260, 700, 3.5, 0.1, 1, at, 0.006);
    v.noise('highpass', 2300, 3400, 0.6, 0.35, 0.16, 0.12, 0.08);
  },
  // Into the bag.
  'get/wood': (v) => {
    v.tone('triangle', 560, 520, 0.05, 0.22);
    v.tone('triangle', 840, 800, 0.05, 0.14, 0.05);
  },
  'get/stone': (v) => {
    v.tone('triangle', 1050, 900, 0.03, 0.18, 0, 0.002);
    v.tone('triangle', 1400, 1250, 0.03, 0.14, 0.05, 0.002);
  },
  'get/metal': (v) => {
    v.tone('triangle', 1320, 1310, 0.12, 0.1);
    v.tone('triangle', 1980, 1960, 0.12, 0.08, 0.05);
  },
  'get/soft': (v) => {
    v.noise('bandpass', 1500, 2300, 0.9, 0.07, 0.2, 0, 0.012);
    v.tone('triangle', 700, 740, 0.06, 0.09, 0.05);
  },
  'get/food': (v) => {
    v.tone('triangle', 620, 780, 0.08, 0.18, 0, 0.01);
    v.noise('bandpass', 2600, 1700, 1.2, 0.06, 0.2, 0.05, 0.012);
  },
  // A strike, a breath, and it has caught.
  'fire/light': (v) => {
    v.noise('highpass', 3200, 2400, 0.8, 0.05, 0.3);
    v.noise('bandpass', 500, 1500, 0.8, 0.5, 0.6, 0.08, 0.2);
    for (const at of [0.3, 0.41, 0.55]) v.noise('bandpass', 2600, 1900, 5, 0.02, 0.5, at);
  },
  'fire/feed': (v) => {
    v.tone('triangle', 420, 330, 0.06, 0.25);
    v.noise('bandpass', 700, 1300, 0.9, 0.26, 0.4, 0.04, 0.06);
    for (const at of [0.08, 0.15, 0.26]) v.noise('bandpass', 2900, 2000, 5, 0.02, 0.5, at);
  },
  'water/fill': (v) => {
    v.noise('bandpass', 900, 1500, 1.2, 0.3, 0.3, 0, 0.06);
    for (let i = 0; i < 5; i++) drop(v, 430 + i * 90, 0.16, 0.05 + i * 0.075);
  },
  'use/drink': (v) => {
    for (const [i, at] of [0, 0.17, 0.33].entries()) v.tone('sine', 520 - i * 30, 900 - i * 40, 0.07, 0.24, at, 0.015);
  },
  'use/bind': (v) => {
    v.noise('bandpass', 1800, 3000, 1.2, 0.22, 0.24, 0, 0.05);
    v.noise('bandpass', 2600, 1300, 1.5, 0.05, 0.4, 0.3);
  },
  'use/make': (v) => {
    for (const at of [0, 0.11]) v.noise('bandpass', 1300, 900, 3, 0.04, 0.6, at);
    v.tone('triangle', 660, 700, 0.12, 0.18, 0.2);
  },
  // Under the thumb.
  'ui/open': (v) => {
    v.tone('triangle', 480, 720, 0.07, 0.13);
    v.noise('bandpass', 2000, 2800, 1, 0.05, 0.08);
  },
  'ui/close': (v) => {
    v.tone('triangle', 700, 470, 0.07, 0.13);
    v.noise('bandpass', 2600, 1800, 1, 0.05, 0.08);
  },
  'ui/no': (v) => {
    v.tone('triangle', 740, 720, 0.05, 0.16);
    v.tone('triangle', 560, 530, 0.08, 0.18, 0.08);
  },
};

/** All of these stay the same from end to end, because they go round and round. What swells does that while it plays. */
export const BED_SOUNDS: Record<Bed, (v: Parameters<Recipe>[0], seconds: number, random: () => number) => void> = {
  sea: (v, s) => {
    v.noise('lowpass', 900, 900, 0.5, 0.02, 0.3, 0, 0.02, s);
    v.noise('bandpass', 2600, 2600, 0.5, 0.02, 0.07, 0, 0.02, s);
  },
  breeze: (v, s) => {
    v.noise('bandpass', 1500, 1500, 0.6, 0.02, 0.09, 0, 0.02, s);
    v.noise('bandpass', 4200, 4200, 0.8, 0.02, 0.05, 0, 0.02, s);
  },
  /** Hollow, as if through a pipe. */
  dark: (v, s) => {
    v.noise('bandpass', 560, 560, 9, 0.02, 0.5, 0, 0.02, s);
    v.noise('bandpass', 830, 830, 12, 0.02, 0.24, 0, 0.02, s);
  },
  fire: (v, s, random) => {
    v.noise('bandpass', 700, 700, 0.6, 0.02, 0.1, 0, 0.02, s);
    for (let at = 0.1; at < s; at += 0.04 + random() ** 2 * 0.5) v.noise('bandpass', 1500 + random() * 2600, 1300, 4, 0.012 + random() * 0.03, 0.25 + random() * 0.6, at, 0.002);
  },
  /** Current in a tall thing of iron. */
  mast: (v, s) => {
    for (const [pitch, gain] of [[120, 0.1], [240, 0.08], [360, 0.05], [600, 0.05], [840, 0.03]] as const) v.tone('triangle', pitch, pitch, 0.02, gain, 0, 0.02, s);
  },
  rain: (v, s, random) => {
    v.noise('highpass', 2600, 2600, 0.4, 0.02, 0.1, 0, 0.02, s);
    for (let at = 0.05; at < s; at += 0.02 + random() * 0.07) v.noise('bandpass', 2200 + random() * 3200, 1800, 5, 0.012, 0.2 + random() * 0.4, at, 0.002);
  },
  /** Everything far off is gone, and the air itself is close to the ear. */
  fog: (v, s) => {
    v.noise('bandpass', 640, 640, 1.4, 0.02, 0.2, 0, 0.02, s);
    v.noise('bandpass', 1900, 1900, 9, 0.02, 0.06, 0, 0.02, s);
  },
  cave: (v, s, random) => {
    v.noise('bandpass', 520, 520, 6, 0.02, 0.3, 0, 0.02, s);
    v.noise('bandpass', 760, 760, 14, 0.02, 0.2, 0, 0.02, s);
    for (let at = 0.3; at < s; at += 0.7 + random() * 1.2) {
      const pitch = 900 + random() * 1100;
      v.tone('sine', pitch, pitch * 1.25, 0.16, 0.12, at, 0.004);
      v.tone('sine', pitch, pitch * 1.25, 0.16, 0.04, at + 0.21, 0.004);
    }
  },
  /** A large room with water in it: heavy drops, each with its echoes, and something of iron that still turns somewhere. */
  drip: (v, s, random) => {
    for (const [pitch, gain] of [[90, 0.06], [540, 0.035], [543, 0.03]] as const) v.tone('triangle', pitch, pitch, 0.02, gain, 0, 0.02, s);
    v.noise('bandpass', 640, 640, 3, 0.02, 0.09, 0, 0.02, s);
    for (let at = 0.2; at < s - 0.6; at += 0.35 + random() * 0.7) {
      const pitch = 520 + random() * 500;
      for (const [k, gain] of [0.2, 0.08, 0.035].entries()) drop(v, pitch, gain, at + k * 0.17);
    }
  },
  /** One of them or both, a room away: a hum with a slow beat in it, and water that is pushed through a pipe. */
  pumps: (v, s) => {
    for (const [pitch, gain] of [[120, 0.1], [240, 0.08], [480, 0.05], [481, 0.05], [720, 0.04], [960, 0.03]] as const) v.tone('triangle', pitch, pitch, 0.02, gain, 0, 0.02, s);
    v.noise('bandpass', 700, 700, 2, 0.02, 0.12, 0, 0.02, s);
  },
  /** The carrier in the rock: one chord that never ends. */
  choir: (v, s) => {
    for (const [pitch, gain] of [[110, 0.08], [220, 0.05], [329.5, 0.04], [660, 0.045], [663, 0.04], [990, 0.02]] as const) v.tone('triangle', pitch, pitch, 0.02, gain, 0, 0.02, s);
    v.noise('bandpass', 1320, 1320, 22, 0.02, 0.12, 0, 0.02, s);
  },
};

/** Every instrument plays the A below middle C, but the high ones an octave above, and is played faster or slower for other notes. */
export const TUNED: Record<Instrument, { recipe: Recipe; note: number }> = {
  /** Slow and round, like a harmonium. */
  warm: {
    note: 0,
    recipe: (v) => {
      v.blend('triangle', [219.3, 220.7], [900, 1500], 2.6, 0.07, 0, 1.3, 1.6);
      v.blend('triangle', [440.6, 439.2], [1600, 2600], 2.4, 0.09, 0.1, 1.3, 1.5);
      v.blend('sine', [659, 660.6, 880.8], [3000, 3000], 2.2, 0.07, 0.3, 1.2, 1.2);
    },
  },
  /** The same after dark: rough, and it closes. */
  dark: {
    note: 0,
    recipe: (v) => {
      v.blend('sawtooth', [109.6, 110.4, 220.9], [500, 1500], 2.4, 0.08, 0, 1.6, 1.4);
      v.blend('sawtooth', [554.4, 557.7], [700, 1900], 2.6, 0.06, 0.5, 1.4, 1);
    },
  },
  /** Struck, high, and not quite in tune with itself. */
  glass: {
    note: 24,
    recipe: (v) => {
      for (const [part, gain, decay] of [[1, 0.13, 2.2], [2.76, 0.05, 1.2], [5.4, 0.018, 0.6]] as const) v.tone('sine', 880 * part, 880 * part, decay, gain, 0, 0.006);
    },
  },
  /** A soft string. */
  pluck: {
    note: 12,
    recipe: (v) => {
      v.blend('triangle', [440, 440.9], [2800, 700], 1.5, 0.08, 0, 0.008);
      v.tone('sine', 880, 880, 1, 0.09, 0, 0.006);
      v.tone('sine', 1320, 1320, 0.5, 0.04, 0, 0.005);
    },
  },
  /** Air through a gap, nearly a note. */
  breath: {
    note: 12,
    recipe: (v) => {
      v.noise('bandpass', 440, 440, 40, 2, 1, 0, 1.4, 0.8);
      v.noise('bandpass', 880, 880, 50, 2, 0.8, 0, 1.6, 0.6);
    },
  },
};

/** Seconds from one spark of a crackle to the next. As with a phone beside a loudspeaker: too quick to count, too slow to be a note. */
const SPARK = 0.027;
/** The radio in the pack: faint static while it picks something up, and in it what it picks up. */
const received = (figure: Figure): Recipe => (v) => {
  const seconds = FIGURE_SECONDS[figure];
  v.noise('bandpass', 2100, 1900, 0.9, 0.12, 0.035, 0, 0.04, seconds - 0.25);
  for (const { at, lasts, of, loud } of FIGURES[figure]) {
    if (of === 'key') {
      v.noise('bandpass', 1900, 1700, 5, 0.035, 1.5 * loud, at);
      v.noise('bandpass', 880, 860, 7, 0.05, 1.3 * loud, at);
      continue;
    }
    const near = of === 'near';
    for (let t = 0, i = 0; t < lasts; t += SPARK, i++) v.noise('bandpass', near ? 2500 : 1050, near ? 2300 : 1000, near ? 3 : 3.5, 0.02, (near ? 1.3 : 1.6) * loud * (i % 3 ? 0.8 : 1), at + t, 0.002);
  }
};
export const FIGURE_SOUNDS: Record<Figure, Recipe> = { ticks: received('ticks'), answer: received('answer'), crowd: received('crowd') };
