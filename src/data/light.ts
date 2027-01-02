import { ITEMS } from './items.ts';

/** The day, in seconds from first light. Night fills what is left after dusk. */
export const TIME = {
  day: 480,
  dawnEnds: 30,
  duskStarts: 285,
  nightStarts: 330,
  /** When a new game begins. */
  start: 40,
  /** Daylight stops counting as light once darkness has come this far, from 0 (day) to 1 (night). */
  litUntil: 0.5,
};

/** How far the player sees by day, in metres. At night their own light decides. */
export const DAY_SIGHT = 26;

export interface LightDef {
  /** Reach on the ground in metres. The rules and the picture both use this one. */
  radius: number;
  /** Colour, and brightness where 1 is about as bright as noon. */
  color: number;
  power: number;
  /** Height above the ground in metres. */
  height: number;
  /** How much a flame wavers, as a part of its brightness. */
  flicker: number;
}

const FLAME = 0xff9c54;

export const LIGHTS = {
  /** Eyes used to the dark, not a real light: it shows the player what is near, but nothing is lit by it. */
  bare: { radius: 4, color: 0xaebbe0, power: 0.36, height: 2.4, flicker: 0 },
  torch: { radius: ITEMS.torch.tool!.light!, color: FLAME, power: 1.2, height: 2.2, flicker: 0.07 },
  lantern: { radius: ITEMS.lantern.tool!.light!, color: 0xffd79a, power: 1, height: 2, flicker: 0 },
  campfire: { radius: 8, color: 0xff9448, power: 1.25, height: 0.9, flicker: 0.1 },
  standingTorch: { radius: 6, color: FLAME, power: 1.05, height: 1.9, flicker: 0.07 },
  /** A ship's lamp that the Kept have hung up in a cave. */
  cageLamp: { radius: 4.5, color: 0xffc27a, power: 1.05, height: 1.6, flicker: 0.03 },
  /** A tin with embers in it. Where the lamps are counted the Kept have these, so that nobody takes theirs for one of them. */
  embers: { radius: 4.5, color: 0xff7a3c, power: 1.05, height: 0.7, flicker: 0.06 },
  /** A lamp of the expedition, on the rock above everybody's head. White, where all that the Kept have is yellow or red. */
  watch: { radius: 5.5, color: 0xe4f2dc, power: 1.05, height: 2.1, flicker: 0 },
  /** The heater of the expedition, beside the black water: three bars that glow. It warms (`WARMTH`) more than it lights. */
  heater: { radius: 3, color: 0xff6a38, power: 0.9, height: 0.6, flicker: 0 },
  /** The root under the mast, which has a light of its own. It swells with every breath (`BREATH`). */
  rootLight: { radius: 5, color: 0xffb648, power: 1, height: 1.2, flicker: 0 },
  /** A relay of the beacon, with its valves lit. The only cold light under the ground. */
  relay: { radius: 5.5, color: 0xa8d8ff, power: 1.05, height: 1.5, flicker: 0 },
  /** The heart of the root in the last room, over the floor before it. It goes out when the relays fail. */
  heart: { radius: 6.5, color: 0xffb648, power: 0.95, height: 1.8, flicker: 0 },
  /** What falls into a cave from outside, by day and by night, so that the way out can be found by it. */
  mouth: { radius: 6, color: 0xb4d4e6, power: 1.7, height: 2.2, flicker: 0 },
} satisfies Record<string, LightDef>;

export type LightKind = keyof typeof LIGHTS;

/** Eyes find less in a cave than under the open sky at night. The place of `bare.radius` there. */
export const CAVE_SIGHT = 3.5;
/** How much of a room that somebody has been in is left where no light falls. Enough to see how it runs, too little to see what is in it. */
export const CAVE_DIM = 0.4;
/** Seconds in which a room comes out of the black, and the same with less flashing. */
export const ROOM_OPENS = 0.5;
export const ROOM_OPENS_SLOWLY = 1.5;

/** Seconds before the end at which a torch starts to gutter, as a warning. */
export const GUTTER = 15;

/** Lights farther than this beyond their own reach cannot touch the picture. */
export const LIGHT_RANGE = 17;
