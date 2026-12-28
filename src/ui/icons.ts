import type { ItemId } from '../data/items.ts';

/** Icons drawn as 24×24 line art so that they stay sharp at any button size. */
const PATHS = {
  attack: '<path d="M5 19 16.5 7.5 20 4l-.6 4L8 19.4z"/><path d="m4.5 13.5 6 6M7 17l-3 3"/>',
  chop: '<path d="M5.500 20.500 14 8.400"/><path fill="currentColor" d="M13.300 5.900 16.200 7.900 21.300 8.400Q21 13.300 16.500 15.300L14.300 10.600 11.400 8.600z"/>',
  mine: '<path d="M6 21 15.500 8.500"/><path d="M7 5.500c5-3 11 .5 13 7-3.500-3.500-8.500-6-13-7z"/>',
  gather: '<path d="M12 21v-9"/><path d="M12 13c-5 0-7-3-7-7 4 0 7 2 7 7zM12 11c0-4 2.500-6 7-6 0 4-2.500 6.500-7 6.500"/>',
  open: '<path d="M4 10h16v10H4zM4 10l2-5h12l2 5M10 13h4"/>',
  fill: '<path d="M12 2.500c2.500 3.200 4 5.200 4 7.300a4 4 0 0 1-8 0c0-2.100 1.500-4.100 4-7.300z"/><path d="M3 15c1 4 4.500 6 9 6s8-2 9-6"/>',
  pickup: '<path d="M12 3v10M8 9.500l4 4 4-4"/><path d="M4 15v5h16v-5"/>',
  build: '<path d="M4.500 20 13 11.500"/><path fill="currentColor" d="m10.500 7.500 4-4 6.500 6.500-4 4-2-2-1.500 1.500-3-3L12 9z"/>',
  repair: '<path d="M4 20 11.500 12.500"/><path d="M20 7.500a5 5 0 0 1-6.800 5.800 5 5 0 0 1 3.300-9.100l-2.700 3 .5 2.500 2.500.5z"/>',
  feed: '<path d="M12 3c4 3.500 5 5.500 4 8.500-.6 1.700-2 2.500-4 2.500s-3.400-.8-4-2.500C7 9.500 10 7.500 12 3z"/><path d="m4 20 16-3.500M4 16.500 20 20"/>',
  hang: '<path d="M3 5h18M12 5v3"/><path d="M8.500 10c4-3 8 0 7.500 4-.4 3.500-3 6.500-5 5.500-3-1.500-1-3-2-5-.7-1.500-1.700-3.300-.5-4.500z"/>',
  take: '<path d="M12 14V4M8 7.500 12 3.500l4 4"/><path d="M4 13v7h16v-7"/>',
  store: '<path d="M4 11h16v9H4zM4 11V7.500L20 5v3M10.500 15h3"/>',
  sleep: '<path d="M4 9h7l-7 9h7"/><path d="M14 4h6l-6 7.5h6"/>',
  none: '<circle cx="12" cy="12" r="2.500"/>',
  dodge: '<path d="m13 5 7 7-7 7"/><path d="M6 7h3M3 12h9M6 17h3"/>',
  bag: '<path d="M6 9h12l1 11H5z"/><path d="M9 9V7a3 3 0 0 1 6 0v2M9 14h6"/>',
  rotate: '<path d="M19 12a7 7 0 1 1-2.500-5.400"/><path d="M20 3v4.500h-4.500"/>',
  pause: '<path d="M9 5v14M15 5v14"/>',
  phone: '<rect x="7" y="3" width="10" height="18" rx="2"/><path d="M11 18h2"/>',
  heart: '<path d="M12 20C5 15 4 11 4 8.500A4 4 0 0 1 12 7a4 4 0 0 1 8 1.500C20 11 19 15 12 20z"/>',
  dawn: '<path d="M3 18h18M7 18a5 5 0 0 1 10 0"/><path d="M12 9V3M9.500 5.500 12 3l2.500 2.500M4.500 11.500l1.200 1.200M19.500 11.500l-1.200 1.200"/>',
  day: '<circle cx="12" cy="12" r="4.200"/><path d="M12 2.500v2M12 19.500v2M2.500 12h2M19.500 12h2M5.300 5.300l1.400 1.400M17.300 17.300l1.400 1.400M18.700 5.300l-1.400 1.400M6.700 17.300l-1.400 1.400"/>',
  dusk: '<path d="M3 18h18M7 18a5 5 0 0 1 10 0"/><path d="M12 3v6M9.500 6.500 12 9l2.500-2.500M4.500 11.500l1.200 1.200M19.500 11.500l-1.200 1.200"/>',
  night: '<path d="M19.500 14.500A8 8 0 0 1 9.500 4.500a8 8 0 1 0 10 10z"/>',
  thirst: '<path d="M12 3c4 5 6.500 8 6.500 11.500a6.500 6.500 0 0 1-13 0C5.500 11 8 8 12 3z"/>',
  warmth: '<path d="M9 13.500V6a3 3 0 0 1 6 0v7.500a4.500 4.500 0 1 1-6 0z"/><path d="M12 9v8"/>',
  hunger: '<path d="M9.500 14.500C6 9 10 3 15.500 3.500S21 9 18.500 12.500 12 17 9.500 14.500z"/><path d="M9.500 14.500 6.500 17.500M6.500 17.500a2 2 0 1 0-3 1 2 2 0 1 0 2.500 2 2 2 0 0 0 .5-3z"/>',
  bolt: '<path d="M13 3 6 13h5l-1 8 8-11h-6z"/>',
} as const;

export type IconName = keyof typeof PATHS;

const f = (color: string) => `fill="${color}"`;
const WOOD = f('#9a7448');
const STONE = f('#a3a59d');
const STEEL = f('#a9bac2');
const LEAF = f('#6d9a4a');
const CLOTH = f('#d9cfb6');
const HIDE = f('#a8794f');
const TIN = f('#b9673f');
const CUP = (drink: string) => `<path ${f(drink)} d="M4.500 9h12v7a4 4 0 0 1-4 4h-4a4 4 0 0 1-4-4z"/><path d="M16.500 11h1.500a2.500 2.500 0 0 1 0 5h-1.500M8 6c-1-1.300 1-2 0-3.300M12.500 6c-1-1.300 1-2 0-3.300"/>`;
const DROP = (color: string) => `<path ${f(color)} d="M12 2.500c4.500 5.200 7 8.300 7 12a7 7 0 0 1-14 0c0-3.700 2.500-6.800 7-12z"/>`;
const STEAK = (color: string) => `<path ${f(color)} d="M4 13c0-5 4-8.500 9-8.500 4.500 0 7.500 2.500 7.500 6 0 5-4.500 9-9.500 9-4 0-7-2.500-7-6.500z"/>`;
/**
 * Things in the bag, in the same line art. The fills are what tells two of a shape apart, so none depends on its colour alone: meat has grill
 * marks or a string, clean water a clear shine, dirty water specks.
 */
const ITEM_PATHS: Record<ItemId, string> = {
  wood: `<path ${WOOD} d="m3 15 12-9 4.500 4.500-12 9z"/><ellipse ${f('#d3b283')} cx="5.300" cy="17.300" rx="2.400" ry="3.200" transform="rotate(-45 5.300 17.300)"/><path d="m10 13 4-3"/>`,
  stone: `<path ${STONE} d="m3 17 2.500-7L11 6l7 2 3 7-3 4H6z"/><path d="m11 6 1.500 6L21 15M12.500 12 6 19"/>`,
  fibre: `<path d="M12 21C11 14 8 8 4 4M12 21c0-8 0-12 1-18M12 21c1-7 4-12 8-15M8.500 16.500h7"/>`,
  leaves: `<path ${LEAF} d="M4 20C3 10 9 4 20 4c0 11-6 17-16 16z"/><path d="M4 20 15 9M9 15v-5M9 15h5"/>`,
  resin: `<path ${f('#e39c30')} d="M12 3c1 5 6 6 6 11.500a6 6 0 0 1-12 0C6 9 11 8 12 3z"/><path d="M9 14.500a3 3 0 0 0 3 3"/>`,
  hide: `<path ${HIDE} d="M7 3 4 6l2 4-1 5-2 3 4 3 3-2h4l3 2 4-3-2-3-1-5 2-4-3-3-3 2h-4z"/>`,
  feather: `<path ${CLOTH} d="M20 3C11 3 6 8 6 17c9 0 14-5 14-14z"/><path d="M3 21 16 8M10 14v-4M12 12h4"/>`,
  scrap: `<path ${TIN} d="m3 9 6-5 5 3-2 6-7 2z"/><path ${STEEL} d="m12 13 8-3 1 7-7 4-4-3z"/><path d="M8 8h.01M16.500 15.500h.01"/>`,
  rope: `<ellipse ${f('#cbb98c')} cx="12" cy="9" rx="8.500" ry="5"/><path d="M3.500 9v5c0 2.800 3.800 5 8.500 5s8.500-2.200 8.500-5V9M3.500 11.500c0 2.800 3.800 5 8.500 5s8.500-2.200 8.500-5"/><ellipse cx="12" cy="9" rx="3" ry="1.500"/>`,

  berries: `<circle ${f('#c9434f')} cx="7.500" cy="15.500" r="4"/><circle ${f('#c9434f')} cx="16" cy="16" r="4"/><circle ${f('#c9434f')} cx="12" cy="9.500" r="4"/><path d="M12 5.500c0-2 2-3 5-3"/>`,
  rawMeat: `${STEAK('#d9606a')}<circle ${CLOTH} cx="14.500" cy="10" r="2.300"/>`,
  cookedMeat: `${STEAK('#99592f')}<path d="m8 14.500 5-7M12 16l5-7"/>`,
  driedMeat: `<path ${f('#8a4230')} d="M5 6c3 2 2 5 1 8s1 5 4 6c2-2 1-4 1-7s1-5-1-7z"/><path ${f('#8a4230')} d="M14 6c3 2 2 5 1 8s1 4 3 5c2-2 1.500-3 1.500-6S20 8 18.500 6z"/><path d="M2 5h20"/>`,
  dirtyWater: `${DROP('#7d7446')}<path d="M9.500 13h.01M14 11.500h.01M12.500 16h.01M9 17h.01M15.500 15.500h.01"/>`,
  cleanWater: `${DROP('#4f9fd0')}<path d="M8.500 15a3.500 3.500 0 0 0 3.500 3"/>`,
  herbTea: CUP('#8fae5a'),
  stew: `<path ${f('#b5703a')} d="M3 11h18c0 5-3.500 9-9 9s-9-4-9-9z"/><path d="M8 7.500c-1-1.300 1-2 0-3.500M12 7.500c-1-1.300 1-2 0-3.500M16 7.500c-1-1.300 1-2 0-3.500M2 11h20"/>`,
  herbs: `<path d="M12 21V8"/><path ${LEAF} d="M12 9c-3-1-3.500-4 0-6.500C15.500 5 15 8 12 9zM12 14c-3 .5-5.500-1-6-5 3.500 0 6 1.500 6 5zM12 18c3 .5 5.500-1 6-5-3.500 0-6 1.500-6 5z"/>`,
  ration: `<path ${STEEL} d="M5 6v12c0 1.700 3 3 7 3s7-1.300 7-3V6"/><ellipse ${f('#d7e0e2')} cx="12" cy="6" rx="7" ry="3"/><path ${TIN} d="M5 11c0 1.700 3 3 7 3s7-1.300 7-3v4.500c0 1.700-3 3-7 3s-7-1.300-7-3z"/>`,

  bandage: `<rect ${CLOTH} x="1.500" y="7.500" width="21" height="9" rx="4.500" transform="rotate(-35 12 12)"/><path d="M12 9.500v5M9.500 12h5"/>`,
  poultice: `<path ${LEAF} d="M4 12c0-3 3.500-5 8-5s8 2 8 5v3c0 3-3.500 5-8 5s-8-2-8-5z"/><path d="M12 11v5M9.500 13.500h5M8 7c0-2 1.500-4 4-4s4 2 4 4"/>`,
  arrow: `<path d="M5 19 18 6M4 15v5h5M7 13v4h4"/><path ${STONE} d="m14 5 7-2-2 7z"/>`,
  decoy: `<path ${STEEL} d="M7 9h10v11H7z"/><path d="M7 13h10M12 9V6M3 8c-1 3-1 6 0 9M21 8c1 3 1 6 0 9"/><circle cx="12" cy="4.500" r="1.500"/>`,
  hideCoat: `<path ${HIDE} d="m8 3-5 4 2 5 2-1v10h10V11l2 1 2-5-5-4-4 3z"/><path d="M12 6v15M9.500 12h.01M9.500 16h.01"/>`,
  paddedVest: `<path ${f('#7f8a5c')} d="M7 3v5l-2 3v10h14V11l-2-3V3l-5 4z"/><path d="M12 7v14M5 13h14M5 17h14"/>`,
  waterskin: `<path ${HIDE} d="M10 6c-4 2-6 5-6 9 0 4 3 6 7 6 5 0 9-3 9-8 0-3-2-6-6-7z"/><path d="M10 6h4M10.500 6V3h3v3M8 15a4 4 0 0 0 3 3"/>`,
  satchel: `<path ${HIDE} d="M4 10h16v10H4z"/><path d="M4 10c0 4 3 5 8 5s8-1 8-5M7 10c0-9 10-9 10 0M12 14v3"/>`,
  modulator: `<path ${STEEL} d="M4 8h16v12H4z"/><path d="M7 14c1-3 2-3 3 0s2 3 3 0 2-3 4 0M8 8V3M16 8V5"/>`,

  club: `<path ${WOOD} d="M4 21 3 20 13 7c1.500-3 4-5 6-4s2.500 4 .5 6.500L4.500 21z"/><path d="m11 10 3.500 3"/>`,
  stoneAxe: `<path d="M5 21 15 7"/><path ${STONE} d="M11.500 4.500 18 9c3-1 4-3 3.500-6-3-1-5 0-7 0z"/>`,
  stonePick: `<path d="M5 21 14 9"/><path ${STONE} d="M6 5c5-3 13 1 15 9l-3-3-6-5z"/>`,
  spear: `<path d="M3 21 16 8"/><path ${STONE} d="m14 6 7-3-3 7-2-.500z"/><path d="m12.500 9 2.500 2.500"/>`,
  bow: `<path d="M6 3c12 1 15 9 15 15" stroke-width="3"/><path d="M6 3 21 18M4 20 14 10M4 16v4h4"/>`,
  torch: `<path ${WOOD} d="M10 12h4l-1 9h-2z"/><path ${f('#ffb03a')} d="M12 2c4 3 5 5 4 7.500-.5 1.500-2 2.500-4 2.500s-3.500-1-4-2.500C7.500 7 10 6 12 2z"/>`,
  machete: `<path ${STEEL} d="M8 14 18 3c3 2 3.500 5 2 7L11 17z"/><path d="m6.500 12.500 6 6M9 15.500 4 21"/>`,
  steelPick: `<path d="M5 21 14 9"/><path ${STEEL} d="M4 6c6-4 15 0 17 11l-4-5-5-5z"/><path ${TIN} d="m12 7 5 4-2 2-4-4z"/>`,
  lantern: `<path ${f('#ffd78a')} d="M7.500 9h9v9h-9z"/><path d="M6 9h12M6 18h12v3H6zM8 9c0-3 1.500-4 4-4s4 1 4 4M12 5V2.500M12 15.500V12"/>`,
  filterMask: `<path ${f('#6f7d78')} d="M4 8c2-3 14-3 16 0 0 5-1 9-4 11H8c-3-2-4-6-4-11z"/><circle ${STEEL} cx="12" cy="15" r="3"/><path d="M8 10h.01M16 10h.01M4 9 1.500 7M20 9l2.500-2"/>`,
};

const svg = (paths: string) =>
  `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths}</svg>`;

export const icon = (name: IconName) => svg(PATHS[name]);
export const itemIcon = (item: ItemId) => svg(ITEM_PATHS[item]);
