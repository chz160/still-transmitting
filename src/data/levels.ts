import type { SoundName } from './cues.ts';
import type { Figure, Instrument } from './music.ts';
import type { Bed, Part } from './sounds.ts';

export type Levelled = SoundName | Part | `play/${Instrument}` | `figure/${Figure}` | `bed/${Bed}`;

/**
 * How loud each sound is meant to be, in LUFS, as it comes out of the speaker of a phone, which gives nothing below 500 Hz. A blow that is coming is the loudest, a sign that
 * somebody is there comes next, and what the player's own feet and thumbs do is far below. Turn something up or down here, then set its factor in
 * `LEVELS` to what the test in `tests/e2e/listen.spec.ts` says.
 */
export const LOUD: Record<Levelled, number> = {
  bough: -18, hoist: -18, well: -18, stamp: -18, footfall: -20.5, tear: -19.5, crash: -19, valves: -21, dies: -21, glance: -23,
  windup: -18, heave: -18, sweep: -18, gasp: -18, charge: -19, slam: -18, surge: -18, snort: -18, gallop: -20.5, call: -20, prick: -20, radio: -20, lost: -20, crack: -20,
  thud: -19.5, creak: -19.5, tones: -20, knock: -21.2, hit: -22, hurt: -20, alarm: -20, grunt: -20, scrape: -21, brush: -21, tread: -21, murmur: -21, snap: -22, flutter: -21,
  click: -21, forage: -28, patter: -28, chirp: -28, chop: -25.5, mine: -24, shoot: -26, splash: -28, swing: -28, dodge: -28, eat: -28, rustle: -28, open: -28,
  step: -32, pickup: -32, warn: -22, fizzle: -22, hum: -21, signal: -24, warning: -24, ping: -30, tap: -36, defeat: -19, 'step/sand': -32, 'step/shingle': -32, 'step/grass': -32,
  'step/litter': -32, 'step/mud': -32, 'step/rock': -32, 'step/ash': -32, 'step/earth': -32, 'step/wood': -32, 'step/cave': -32, 'step/growth': -32, 'step/water': -29, 'step/roots': -32, 'on/growth': -26, 'break/growth': -22,
  thin: -24, clack: -20, drops: -24.5, mains: -24, wipe: -28, lampOn: -27, safe: -21, slides: -23, agrees: -27, denied: -27, tapLong: -26, tapShort: -26, bellLong: -23, bellShort: -23, burns: -22, winds: -27, pumpUp: -25, pumpDown: -25, tick: -27,
  splinter: -22, rattle: -24, swell: -20, blow: -19.5, mask: -26, cough: -21,
  'with/hands': -26, 'with/club': -26, 'with/stone': -26, 'with/steel': -26, 'with/point': -26, 'with/arrow': -26, 'with/hammer': -26, 'on/wood': -26, 'on/dry': -26,
  'on/rock': -26, 'on/planks': -26, 'on/boughs': -26, 'on/gear': -26, 'on/hide': -26, 'on/shell': -26, 'take/leaves': -28, 'take/reeds': -28, 'take/wood': -28,
  'take/stones': -28, 'take/metal': -28, 'take/crate': -28, 'break/rock': -21, 'break/planks': -22, 'break/apart': -25, 'get/wood': -32, 'get/stone': -32,
  'get/metal': -32, 'get/soft': -32, 'get/food': -32, 'fire/light': -25, 'fire/feed': -28, 'water/fill': -28, 'use/drink': -28, 'use/bind': -28, 'use/make': -28,
  'ui/open': -35, 'ui/close': -35, 'ui/no': -35, 'play/warm': -23, 'play/dark': -28, 'play/pluck': -23, 'play/glass': -23.5, 'play/breath': -24.5, 'figure/ticks': -21.5,
  'figure/answer': -21.5, 'figure/crowd': -21.5, 'bed/sea': -29, 'bed/fire': -29, 'bed/rain': -31, 'bed/breeze': -35, 'bed/dark': -36, 'bed/fog': -33, 'bed/cave': -36, 'bed/drip': -36, 'bed/choir': -36,
  'bed/mast': -35, 'bed/pumps': -33,
};

/** What it takes to get there. */
export const LEVELS: Record<Levelled, number> = {
  bough: 1.27, hoist: 2.26, well: 1.9, stamp: 1, footfall: 2.05, tear: 1.39, crash: 0.685, valves: 0.825, dies: 1.78, glance: 1.87,
  windup: 1.26, heave: 1.57, sweep: 1.28, gasp: 2.23, charge: 0.832, slam: 1.29, surge: 1.61, snort: 2.2, gallop: 1.47, call: 2.12, prick: 1.31, radio: 2.65, lost: 1.3,
  crack: 2.45, thud: 1.53, creak: 1.84, tones: 0.875, knock: 1.28, hit: 1.32, hurt: 1.58, alarm: 2.16, grunt: 1.7, scrape: 0.93, brush: 1.5, tread: 1.5, murmur: 2.49, snap: 1.71,
  flutter: 2.66, click: 3.53, forage: 1.85, patter: 0.921, chirp: 1.75, chop: 1.42, mine: 1.1, shoot: 1.13, splash: 1.26, swing: 1.82, dodge: 1.53, eat: 3.12,
  rustle: 1.09, open: 2.14, step: 2.54, pickup: 1.21, warn: 1.41, fizzle: 0.647, hum: 0.627, signal: 0.647, warning: 0.907, ping: 0.453, tap: 1.47, defeat: 0.87, 'step/sand': 1.28,
  thin: 0.733, clack: 1.38, drops: 1.78, mains: 0.833, wipe: 0.91, lampOn: 1.21, safe: 1.73, slides: 0.757, agrees: 0.794, denied: 1, tapLong: 0.66, tapShort: 1.73, bellLong: 1.77, bellShort: 2.03, burns: 0.947, winds: 2.42, pumpUp: 1.29, pumpDown: 1, tick: 2.3,
  'step/shingle': 1.12, 'step/grass': 1.07, 'step/litter': 1.41, 'step/mud': 1.26, 'step/rock': 1.14, 'step/ash': 1.79, 'step/earth': 1.71, 'step/wood': 0.941,
  'step/cave': 0.973, 'step/growth': 1.29, 'step/water': 0.82, 'step/roots': 1.75, 'on/growth': 2.01, 'break/growth': 1, splinter: 2.03, rattle: 1, swell: 0.545, blow: 0.446, mask: 1.18, cough: 1.35, 'with/hands': 3.97, 'with/club': 1.9, 'with/stone': 2.06, 'with/steel': 0.79, 'with/point': 2,
  'with/arrow': 1.95, 'with/hammer': 2, 'on/wood': 1.38, 'on/dry': 1.74, 'on/rock': 1.26, 'on/planks': 1.79, 'on/boughs': 2, 'on/gear': 1.13, 'on/hide': 1.24,
  'on/shell': 1.91, 'take/leaves': 1.12, 'take/reeds': 2.08, 'take/wood': 1.16, 'take/stones': 1.29, 'take/metal': 0.926, 'take/crate': 1.71, 'break/rock': 1.72,
  'break/planks': 1.87, 'break/apart': 3.62, 'get/wood': 1.31, 'get/stone': 1.61, 'get/metal': 1.27, 'get/soft': 1.73, 'get/food': 1.09, 'fire/light': 0.806,
  'fire/feed': 1.16, 'water/fill': 1.17, 'use/drink': 0.99, 'use/bind': 1.5, 'use/make': 1.73, 'ui/open': 1.87, 'ui/close': 1.38, 'ui/no': 0.894, 'play/warm': 0.627,
  'play/dark': 0.84, 'play/pluck': 1.49, 'play/glass': 0.9, 'play/breath': 2.43, 'figure/ticks': 2.59, 'figure/answer': 1.2, 'figure/crowd': 1.21, 'bed/sea': 0.602,
  'bed/fire': 1.4, 'bed/rain': 0.345, 'bed/breeze': 0.428, 'bed/dark': 0.672, 'bed/fog': 0.818, 'bed/cave': 0.834, 'bed/drip': 0.633, 'bed/choir': 0.467, 'bed/mast': 0.564, 'bed/pumps': 0.6,
};
