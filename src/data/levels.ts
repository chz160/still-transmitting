import type { SoundName } from './cues.ts';
import type { Figure, Instrument } from './music.ts';
import type { Bed, Part } from './sounds.ts';

export type Levelled = SoundName | Part | `play/${Instrument}` | `figure/${Figure}` | `bed/${Bed}`;

/**
 * How loud each sound is meant to be, in LUFS, as it comes out of the speaker of a phone, which gives nothing below 500 Hz. A blow that is coming is the loudest, a sign that
 * somebody is there comes next, and what the player's own feet and thumbs do is far below. Turn something up or down here, then set its factor in
 * `LEVELS` to what the test in `tests/e2e/sound.spec.ts` says.
 */
export const LOUD: Record<Levelled, number> = {
  windup: -18, heave: -18, gasp: -18, charge: -19, slam: -19, surge: -18, snort: -18, gallop: -20.2, call: -20, prick: -21, radio: -20, lost: -20, crack: -20,
  thud: -21, tones: -20, knock: -20.5, hit: -23, hurt: -20, alarm: -20, grunt: -20, scrape: -21, brush: -21, tread: -21, murmur: -21, snap: -22, flutter: -21,
  click: -21, forage: -28, patter: -28, chirp: -28, chop: -25.5, mine: -24, shoot: -26, splash: -28, swing: -28, dodge: -28, eat: -28, rustle: -28, open: -28,
  step: -32, pickup: -32, warn: -22, fizzle: -22, hum: -25, ping: -30, tap: -36, defeat: -19, 'step/sand': -32, 'step/shingle': -32, 'step/grass': -32,
  'step/litter': -32, 'step/mud': -32, 'step/rock': -32, 'step/ash': -32, 'step/earth': -32, 'step/wood': -32, 'step/cave': -32, 'step/growth': -32, 'step/water': -29,
  'with/hands': -26, 'with/club': -26, 'with/stone': -26, 'with/steel': -26, 'with/point': -26, 'with/arrow': -26, 'with/hammer': -26, 'on/wood': -26, 'on/dry': -26,
  'on/rock': -26, 'on/planks': -26, 'on/boughs': -26, 'on/gear': -26, 'on/hide': -26, 'on/shell': -26, 'take/leaves': -28, 'take/reeds': -28, 'take/wood': -28,
  'take/stones': -28, 'take/metal': -28, 'take/crate': -28, 'break/rock': -21, 'break/planks': -22, 'break/apart': -25, 'get/wood': -32, 'get/stone': -32,
  'get/metal': -32, 'get/soft': -32, 'get/food': -32, 'fire/light': -25, 'fire/feed': -28, 'water/fill': -28, 'use/drink': -28, 'use/bind': -28, 'use/make': -28,
  'ui/open': -35, 'ui/close': -35, 'ui/no': -35, 'play/warm': -23, 'play/dark': -28, 'play/pluck': -23, 'play/glass': -23.5, 'play/breath': -24.5, 'figure/ticks': -24,
  'figure/answer': -22, 'figure/carrier': -24, 'bed/sea': -29, 'bed/fire': -29, 'bed/rain': -31, 'bed/breeze': -35, 'bed/dark': -36, 'bed/fog': -36, 'bed/cave': -36,
  'bed/mast': -35,
};

/** What it takes to get there. */
export const LEVELS: Record<Levelled, number> = {
  windup: 1.25, heave: 1.35, gasp: 2.23, charge: 0.832, slam: 1.15, surge: 1.61, snort: 2.2, gallop: 1.52, call: 2.12, prick: 1.82, radio: 2.64, lost: 1.29,
  crack: 2.45, thud: 1.28, tones: 0.884, knock: 1.33, hit: 1.16, hurt: 1.58, alarm: 2.19, grunt: 1.67, scrape: 0.93, brush: 1.5, tread: 1.5, murmur: 2.49, snap: 1.71,
  flutter: 2.66, click: 3.53, forage: 1.85, patter: 0.92, chirp: 1.75, chop: 1.42, mine: 1.1, shoot: 1.13, splash: 1.26, swing: 1.82, dodge: 1.53, eat: 3.12,
  rustle: 1.09, open: 2.14, step: 2.54, pickup: 1.21, warn: 1.41, fizzle: 0.647, hum: 0.532, ping: 0.453, tap: 1.47, defeat: 0.869, 'step/sand': 1.28,
  'step/shingle': 1.12, 'step/grass': 1.07, 'step/litter': 1.41, 'step/mud': 1.27, 'step/rock': 1.27, 'step/ash': 1.79, 'step/earth': 1.05, 'step/wood': 0.873,
  'step/cave': 1.03, 'step/growth': 1.29, 'step/water': 0.82, 'with/hands': 3.97, 'with/club': 1.77, 'with/stone': 1.93, 'with/steel': 0.79, 'with/point': 2,
  'with/arrow': 1.95, 'with/hammer': 2.05, 'on/wood': 1.31, 'on/dry': 1.78, 'on/rock': 1.26, 'on/planks': 1.77, 'on/boughs': 2, 'on/gear': 1.13, 'on/hide': 1.24,
  'on/shell': 1.91, 'take/leaves': 1.12, 'take/reeds': 2.08, 'take/wood': 1.15, 'take/stones': 1.28, 'take/metal': 0.934, 'take/crate': 1.71, 'break/rock': 1.72,
  'break/planks': 1.87, 'break/apart': 3.49, 'get/wood': 1.31, 'get/stone': 1.61, 'get/metal': 1.27, 'get/soft': 1.73, 'get/food': 1.09, 'fire/light': 0.806,
  'fire/feed': 1.16, 'water/fill': 1.17, 'use/drink': 0.99, 'use/bind': 1.5, 'use/make': 1.74, 'ui/open': 1.87, 'ui/close': 1.36, 'ui/no': 0.894, 'play/warm': 0.627,
  'play/dark': 0.84, 'play/pluck': 1.43, 'play/glass': 0.9, 'play/breath': 2.43, 'figure/ticks': 2.4, 'figure/answer': 0.931, 'figure/carrier': 1.93, 'bed/sea': 0.602,
  'bed/fire': 1.4, 'bed/rain': 0.345, 'bed/breeze': 0.428, 'bed/dark': 0.672, 'bed/fog': 0.579, 'bed/cave': 0.834, 'bed/mast': 0.564,
};
