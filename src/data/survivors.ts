/**
 * Who comes ashore, one after another (GAME_DESIGN section 7). They came with the search flotilla, each in a boat of their own, so all of them wear its orange:
 * the eye finds that before anything else, in every look and on every ground. All the rest is drawn from parts, and none of it says what somebody is like.
 */

export type SkinId = 'porcelain' | 'fair' | 'tan' | 'olive' | 'brown' | 'umber';
export type HairId = 'black' | 'dark' | 'auburn' | 'copper' | 'straw' | 'grey';
/** How the hair is worn, or what is worn on it. */
export type CutId = 'short' | 'long' | 'bun' | 'curls' | 'braid' | 'bald' | 'beard' | 'woolHat' | 'rainHat';
export type BuildId = 'middle' | 'slight' | 'broad' | 'tall';
export type ClothesId = 'navy' | 'wool' | 'wetsuit' | 'wine' | 'teal' | 'oilskin' | 'plum' | 'overalls';
/** In which piece the orange of the flotilla is worn: a safety vest, a float jacket, or the bib trousers of those who work on deck. */
export type OrangeId = 'vest' | 'jacket' | 'bib';
/** Something of their own. */
export type OwnId = 'none' | 'scarf' | 'ropeCoil' | 'binoculars' | 'goggles' | 'earmuffs';

/** What somebody looks like, as names, so that it can be saved, and drawn again as it was. */
export interface Look {
  skin: SkinId;
  hair: HairId;
  cut: CutId;
  build: BuildId;
  clothes: ClothesId;
  orange: OrangeId;
  own: OwnId;
}

/** The orange that all of them have in common. */
export const FLOTILLA = 0xf07a2e;

export const SKINS: Record<SkinId, number> = { porcelain: 0xf0c9ac, fair: 0xe3b08c, tan: 0xd9a27c, olive: 0xb98458, brown: 0x8f5f3e, umber: 0x5f3d2a };
export const HAIRS: Record<HairId, number> = { black: 0x1f1d20, dark: 0x4a2f22, auburn: 0x6e3426, copper: 0xa0552c, straw: 0xd9bd78, grey: 0xb9bcbd };
export const BUILDS: Record<BuildId, { scale: number; bulk: number }> = {
  middle: { scale: 1, bulk: 0 }, slight: { scale: 0.95, bulk: 0 }, broad: { scale: 0.99, bulk: 1 }, tall: { scale: 1.08, bulk: 0 },
};
/** What sailors, divers and people in the field wear. Far enough apart to be told apart by the sleeves and legs alone. */
export const CLOTHES: Record<ClothesId, { coat: number; trim: number; legs: number; boots: number }> = {
  navy: { coat: 0x3d5a78, trim: 0x2b4058, legs: 0x4b4d55, boots: 0x2f2b2a },
  wool: { coat: 0xe2d8bd, trim: 0xa99d80, legs: 0x35506f, boots: 0x4a3527 },
  wetsuit: { coat: 0x24272d, trim: 0x55a7bd, legs: 0x24272d, boots: 0x15171a },
  wine: { coat: 0x81283f, trim: 0x561a2b, legs: 0xc4b691, boots: 0x3a2d28 },
  teal: { coat: 0x2f9a92, trim: 0x1f6863, legs: 0x1d343d, boots: 0x272b2d },
  oilskin: { coat: 0xe9cb3c, trim: 0xb0942a, legs: 0xe9cb3c, boots: 0x26352f },
  plum: { coat: 0x5f4b90, trim: 0x413265, legs: 0x9fa6ad, boots: 0x33303a },
  overalls: { coat: 0x9aa6ae, trim: 0x6e7a82, legs: 0x9aa6ae, boots: 0x5a3a2a },
};
export const HATS: Partial<Record<CutId, number>> = { woolHat: 0xb23a48, rainHat: 0xe9cb3c };
export const OWN_COLOURS: Record<Exclude<OwnId, 'none'>, number> = { scarf: 0x4aa3dd, ropeCoil: 0xd8c08a, binoculars: 0x1e2124, goggles: 0x7fd0e6, earmuffs: 0x2e9e5b };

export const LOOKS = {
  skin: Object.keys(SKINS) as SkinId[],
  hair: Object.keys(HAIRS) as HairId[],
  cut: ['short', 'long', 'bun', 'curls', 'braid', 'bald', 'beard', 'woolHat', 'rainHat'],
  build: Object.keys(BUILDS) as BuildId[],
  clothes: Object.keys(CLOTHES) as ClothesId[],
  orange: ['vest', 'jacket', 'bib'],
  own: ['none', 'scarf', 'ropeCoil', 'binoculars', 'goggles', 'earmuffs'],
} as const satisfies { [part in keyof Look]: readonly Look[part][] };

/** The parts in which two who follow each other always differ. These are the ones that can be told on a phone, where a figure is about sixty pixels high. */
export const NEVER_TWICE = ['cut', 'clothes', 'orange', 'own'] as const satisfies readonly (keyof Look)[];

/** Whoever begins a game. */
export const FIRST_LOOK: Look = { skin: 'tan', hair: 'dark', cut: 'short', build: 'middle', clothes: 'navy', orange: 'vest', own: 'none' };

/**
 * From many shores, as the crews were. Any first name goes with any last one and with any look. Short, because a name has to fit into one line on a small phone,
 * and letters only, because names go into pages and backups.
 */
export const FIRST_NAMES = [
  'Ines', 'Maren', 'Tomas', 'Oona', 'Idris', 'Lina', 'Eero', 'Hana', 'Bram', 'Noor', 'Mateo', 'Tove', 'Kofi', 'Selma', 'Dario', 'Priya', 'Anselm', 'Yara', 'Joren', 'Nadia', 'Emeka', 'Runa', 'Pavel', 'Alma',
  'Samir', 'Greta', 'Ravi', 'Isolde', 'Caspar', 'Leila', 'Nils', 'Amara', 'Teodor', 'Mirela', 'Otis', 'Kaia',
] as const;
export const LAST_NAMES = [
  'Farrow', 'Quist', 'Skerrit', 'Halloran', 'Ekholm', 'Varley', 'Okoye', 'Castell', 'Brandvik', 'Tidman', 'Orrin', 'Sandell', 'Westby', 'Korhonen', 'Dunmore', 'Ishida', 'Ferreiro', 'Lindqvist', 'Adair',
  'Rosvall', 'Penhale', 'Yilmaz', 'Corvin', 'Nakagawa', 'Birk', 'Solano', 'Tarrant', 'Holloway', 'Zeman', 'Rourke', 'Thorsen', 'Marchetti', 'Bakshi', 'Wendt',
] as const;

export const ASHORE = {
  /** All needs of whoever comes after the first. */
  needs: 80,
  /** What the sea has left them. */
  pack: [{ item: 'torch', n: 1 }, { item: 'ration', n: 2 }, { item: 'bandage', n: 1 }],
  /** Nothing that attacks people is this near to them when they come to, in metres. That is farther than a boar takes notice of anybody. */
  clear: 30,
  /** The most that attention can be afterwards, see `nextSurvivor`. */
  attention: 24,
  /** Seconds after landing in which they are told who they are, also if the game was closed at that moment. */
  tells: 2,
} as const;

/** So many of those who came before are remembered, with all that they carried. A record is a kilobyte and a half at most. */
export const REMEMBERED = 12;
