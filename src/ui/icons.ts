import type { ItemId } from '../data/items.ts';

/** Icons drawn as 24×24 line art so that they stay sharp at any button size. */
const PATHS = {
  fist: '<path d="M4.500 11V9a1.900 1.900 0 0 1 3.800-.6V7.500a1.900 1.900 0 0 1 3.800 0 1.900 1.900 0 0 1 3.800.4v1a1.800 1.800 0 0 1 3.600.3V14c0 4-2.800 6.500-7 6.500s-8-2-8-6.500z"/><path d="M8.300 8.500v2.300M12.100 7.500v3.300M15.900 8.900v1.900M4.500 12.800h7.300a2 2 0 0 1 0 4H9.500"/>',
  attack: '<path d="M5 19 16.5 7.5 20 4l-.6 4L8 19.4z"/><path d="m4.5 13.5 6 6M7 17l-3 3"/>',
  chop: '<path d="M5.500 20.500 14 8.400"/><path fill="currentColor" d="M13.300 5.900 16.200 7.900 21.300 8.400Q21 13.300 16.500 15.300L14.300 10.600 11.400 8.600z"/>',
  mine: '<path d="M6 21 15.500 8.500"/><path d="M7 5.500c5-3 11 .5 13 7-3.500-3.500-8.500-6-13-7z"/>',
  gather: '<path d="M12 21v-9"/><path d="M12 13c-5 0-7-3-7-7 4 0 7 2 7 7zM12 11c0-4 2.500-6 7-6 0 4-2.500 6.500-7 6.500"/>',
  open: '<path d="M4 10h16v10H4zM4 10l2-5h12l2 5M10 13h4"/>',
  fill: '<path d="M12 2.500c2.500 3.200 4 5.200 4 7.300a4 4 0 0 1-8 0c0-2.100 1.500-4.100 4-7.300z"/><path d="M3 15c1 4 4.500 6 9 6s8-2 9-6"/>',
  enter: '<path d="M3 20.500V13a9 9 0 0 1 18 0v7.500"/><path fill="currentColor" d="M8.500 20.500V14a3.500 3.500 0 0 1 7 0v6.500z"/>',
  map: '<path d="m3 6 6-2.500 6 2.500 6-2.500v14.500L15 20.500 9 18l-6 2.500zM9 3.500V18M15 6v14.500"/>',
  journal: '<path d="M6 3.500h12.500v17H6a2 2 0 0 1-2-2v-13a2 2 0 0 1 2-2zM8 3.500v17M11 8h4.500M11 11.500h4.500"/>',
  pickup: '<path d="M12 3v10M8 9.500l4 4 4-4"/><path d="M4 15v5h16v-5"/>',
  build: '<path d="M4.500 20 13 11.500"/><path fill="currentColor" d="m10.500 7.500 4-4 6.500 6.500-4 4-2-2-1.500 1.500-3-3L12 9z"/>',
  repair: '<path d="M4 20 11.500 12.500"/><path d="M20 7.500a5 5 0 0 1-6.800 5.800 5 5 0 0 1 3.300-9.100l-2.700 3 .5 2.500 2.500.5z"/>',
  feed: '<path d="M12 3c4 3.500 5 5.500 4 8.500-.6 1.700-2 2.500-4 2.500s-3.400-.8-4-2.500C7 9.500 10 7.500 12 3z"/><path d="m4 20 16-3.500M4 16.500 20 20"/>',
  cook: '<path d="M5 9h14v3a4.500 4.500 0 0 1-4.500 4.500h-5A4.500 4.500 0 0 1 5 12zM2.500 9h19"/><path d="M9.500 6c-1-1.300 1-2 0-3.500M14.500 6c-1-1.300 1-2 0-3.500"/><path d="m6 21.500 2-2 2 2 2-2.500 2 2.500 2-2 2 2"/>',
  hang: '<path d="M3 5h18M12 5v3"/><path d="M8.500 10c4-3 8 0 7.500 4-.4 3.500-3 6.500-5 5.500-3-1.500-1-3-2-5-.7-1.500-1.700-3.300-.5-4.500z"/>',
  force: '<path d="M5 21V4h9l-2 5 3 3-3 4 2 5z"/><path d="M5 8.500h7M5 16h7M18 7l2.500-1.500M18.500 12H22M18 17l2.500 1.500"/>',
  cut: '<path d="M9 13.500 18.500 3.500c2.500 2 2.500 4.500 1 6.500L12 17z"/><path d="m7.500 12.500 6 6M9.500 16 5 20.500"/><path d="M3 13c0-4 1-7 4-9.500M5 9 2.500 7.500"/>',
  break: '<path d="M5 20.500 13 9.500"/><path d="M5.500 6c5-3.500 11-.5 13.500 6.500-3.500-3.500-8.500-6-13.500-6.500z"/><path fill="currentColor" d="m13 20.500 1.500-3.500 3.500-1 3 2.500v2z"/>',
  /** The two barriers themselves, for whoever has nothing that would get them past: a picture of the tool would say what the words only hint at. */
  growth: '<path d="M5 21c5-4-2-8 4-12 2.500-1.700 2-4 1-6M19 21c-5-4 2-8-4-12-2.500-1.700-2-4-1-6M12 21v-9"/><path fill="currentColor" d="M6.500 13.500C3.500 14 2 12.500 2 10c3-.3 4.500 1 4.500 3.500zM17.500 13.500c3 .5 4.500-1 4.500-3.500-3-.3-4.500 1-4.500 3.500zM12 12.500c-2-1.500-2-3.500 0-5.500 2 2 2 4 0 5.500z"/>',
  rubble: '<path d="m2.500 20.500 1.500-6 5-1.500 3.500 3.500v4zM12.500 20.500V16l4-3.500 4 2 1 6zM7 13l1-5 4.500-2.500 4 3 0 4-4 3.500"/><path d="M2 20.500h20"/>',
  pass: '<path d="M8 21V4.500M16 21V4.500"/><path d="M12 6v.01M11 10v.01M13.500 13v.01M11.500 16.500v.01M12.500 20v.01M3.500 9v.01M4.500 15v.01M20.500 8v.01M19.500 14v.01"/>',
  recover: '<path d="M6 21v-7.500a6 6 0 0 1 12 0V21z"/><path d="M9 21v-4.500h6V21M12 2v7M9.500 6.500 12 9l2.500-2.500"/>',
  openPack: '<path d="M6 21v-6.500a6 6 0 0 1 12 0V21z"/><path d="M9 21v-4h6v4M5.500 4.500h13M8 2 5.500 4.500 8 7M16 2l2.500 2.500L16 7"/>',
  look: '<path d="M2.500 12C5 7.500 8.200 5.500 12 5.500s7 2 9.500 6.500c-2.500 4.500-5.700 6.500-9.500 6.500S5 16.500 2.500 12z"/><circle cx="12" cy="12" r="3"/><path fill="currentColor" d="M12 10.500a1.500 1.500 0 1 0 0 3 1.500 1.500 0 0 0 0-3z"/>',
  /** Two people, or one who answers. */
  talk: '<path d="M3.500 5h12v8.500H9L5.500 17v-3.500h-2z"/><path d="M18 9h2.500v8.500H19V21l-3.500-3.500H11"/><path d="M7 8.200h5M7 10.700h3"/>',
  /** A switch, and what comes on. */
  start: '<path d="M13 2.500 5.500 13.500H11L10 21.500l8-11.500h-5.500z"/>',
  /** The stations of the puzzles: a breaker with a big lever that goes up, a cloth on glass, and a button in the wall. */
  flip: '<path d="M4 13.500h11v7H4zM9.500 13.500 16 4.500"/><circle fill="currentColor" cx="16.800" cy="3.800" r="2"/><path d="M20 15V9M17.500 11.200 20 8.700l2.500 2.500"/>',
  wipe: '<path d="M3 3.500h12v5M3 3.500v17h7"/><path fill="currentColor" d="m9.500 13 6-3.500 6 6-4.500 5.500c-3 .3-6.500-2.500-7.500-8z"/><path d="M6.500 7v5M18.500 4v3M21.500 6.500 19.500 8.500"/>',
  press: '<path d="M4 20.500h16M6.500 20.500v-4h11v4"/><path d="M12 3v9M8.500 9l3.500 3.500L15.500 9"/>',
  /** A breaker that goes into its gap, a winch with its handle, a bell, and a chair at a table. */
  fit: '<path d="M4 9v11.500h16V9"/><path d="M9 2.500h6v9H9z"/><path d="M12 12.500v5M9.500 15.200l2.500 2.500 2.500-2.500"/>',
  wind: '<circle cx="9" cy="14" r="5.500"/><path d="M9 14V5.500h6.500"/><path d="M15.500 3v5" stroke-width="3.500"/><path d="M17.500 11.500a9 9 0 0 1-2 8M13.200 18.800l2.300.9.900-2.300"/>',
  /** A hand wheel with its spokes, and which way it goes. */
  turn: '<circle cx="12" cy="13" r="6"/><circle fill="currentColor" cx="12" cy="13" r="1.600"/><path d="M12 7v4.500M12 14.500V19M6 13h4.500M13.500 13H18"/><path d="M3.500 9.500A9.300 9.300 0 0 1 19.500 7M20.500 3v4.500H16"/>',
  ring: '<path fill="currentColor" d="M5.500 17c1.500-1.500 1.500-3.500 1.500-6a5 5 0 0 1 10 0c0 2.500 0 4.500 1.500 6z"/><path d="M12 6V3.500M10 20a2.200 2.200 0 0 0 4 0M3 8.500c.3-1.800 1-3.300 2.200-4.500M21 8.500c-.3-1.800-1-3.300-2.200-4.500"/>',
  spoon: '<ellipse cx="7.500" cy="7.500" rx="3.600" ry="4.600" transform="rotate(-45 7.500 7.500)" fill="currentColor"/><path d="M10.500 10.500 20.500 20.500"/>',
  sit: '<path d="M6 3v18M6 12.500h8.500V21"/><path d="M6 6h3M15.500 8.500H22M19.500 8.500V21"/>',
  /* On the ring */
  handle: '<path d="M4 18.500h8V6h7.500"/><circle cx="4.500" cy="18.500" r="2"/><path d="M19.500 3.500v5" stroke-width="3.500"/>',
  breaker: '<path d="M6 3.500h12v17H6z"/><path fill="currentColor" d="M10 7h4v5h-4z"/><path d="M9.500 16.500h5M12 3.500V1.500M12 22.500v-2"/>',
  wheel: '<circle cx="12" cy="12" r="8.500"/><circle fill="currentColor" cx="12" cy="12" r="2"/><path d="M12 3.500v6.500M12 14v6.500M3.500 12H10M14 12h6.500"/>',
  coat: '<path d="m8.500 3-5.500 4 2 5 2-1v10h10V11l2 1 2-5-5.500-4L12 6.500z"/><path d="M12 6.500V21"/>',
  crystal: '<path d="M8 3.500h8l3 5-7 12-7-12z"/><path d="M5 8.500h14M9.500 8.500 12 20.500l2.500-12"/>',
  read: '<path d="M12 6.500C9.500 4.800 6 4.300 2.500 4.800v13.700c3.500-.5 7 0 9.500 1.700 2.500-1.700 6-2.200 9.500-1.700V4.800C18 4.300 14.500 4.800 12 6.500zM12 6.500v13.700"/><path d="M5.500 9c1.300 0 2.500.2 3.700.6M5.500 12.700c1.300 0 2.500.2 3.700.6M18.500 9c-1.300 0-2.500.2-3.700.6" stroke-width="1.500"/>',
  take: '<path d="M12 14V4M8 7.500 12 3.500l4 4"/><path d="M4 13v7h16v-7"/>',
  store: '<path d="M4 11h16v9H4zM4 11V7.500L20 5v3M10.500 15h3"/>',
  sleep: '<path d="M4 9h7l-7 9h7"/><path d="M14 4h6l-6 7.5h6"/>',
  none: '<circle cx="12" cy="12" r="2.500"/>',
  dodge: '<path d="m13 5 7 7-7 7"/><path d="M6 7h3M3 12h9M6 17h3"/>',
  bag: '<path d="M5.500 20.500V12a6.500 6.500 0 0 1 13 0v8.500z"/><path d="M9.500 5.500V4A1.500 1.500 0 0 1 11 2.500h2A1.500 1.500 0 0 1 14.500 4v1.500M9 20.500V15h6v5.500M9.500 10.500h5"/>',
  rotate: '<path d="M19 12a7 7 0 1 1-2.500-5.400"/><path d="M20 3v4.500h-4.500"/>',
  pause: '<path d="M9 5v14M15 5v14"/>',
  heart: '<path d="M12 20C5 15 4 11 4 8.500A4 4 0 0 1 12 7a4 4 0 0 1 8 1.500C20 11 19 15 12 20z"/>',
  dawn: '<path d="M3 18h18M7 18a5 5 0 0 1 10 0"/><path d="M12 9V3M9.500 5.500 12 3l2.500 2.500M4.500 11.500l1.200 1.200M19.500 11.500l-1.200 1.200"/>',
  day: '<circle cx="12" cy="12" r="4.200"/><path d="M12 2.500v2M12 19.500v2M2.500 12h2M19.500 12h2M5.300 5.300l1.400 1.400M17.300 17.300l1.400 1.400M18.700 5.300l-1.400 1.400M6.700 17.300l-1.400 1.400"/>',
  dusk: '<path d="M3 18h18M7 18a5 5 0 0 1 10 0"/><path d="M12 3v6M9.500 6.500 12 9l2.500-2.500M4.500 11.500l1.200 1.200M19.500 11.500l-1.200 1.200"/>',
  night: '<path d="M19.500 14.500A8 8 0 0 1 9.500 4.500a8 8 0 1 0 10 10z"/>',
  rain: '<path d="M7 14a4 4 0 0 1 0-8 5 5 0 0 1 9.500-.8A4.400 4.400 0 0 1 17 14z"/><path d="m8.500 17-1.500 4M13 17l-1.500 4M17.500 17 16 21"/>',
  fog: '<path d="M3 7h11M18 7h3M3 12h4M11 12h10M3 17h13M20 17h1"/>',
  thirst: '<path d="M12 3c4 5 6.500 8 6.500 11.500a6.500 6.500 0 0 1-13 0C5.500 11 8 8 12 3z"/>',
  warmth: '<path d="M9 13.500V6a3 3 0 0 1 6 0v7.500a4.500 4.500 0 1 1-6 0z"/><path d="M12 9v8"/>',
  warmthRained: '<path d="M5 13.500V6a3 3 0 0 1 6 0v7.500a4.500 4.500 0 1 1-6 0z"/><path d="M8 9v8"/><path fill="currentColor" d="M18.500 3.500c1.700 2.200 2.800 3.600 2.800 5.100a2.800 2.800 0 0 1-5.600 0c0-1.500 1.100-2.900 2.800-5.100z"/><path fill="currentColor" d="M18.500 14c1 1.300 1.700 2.200 1.700 3.100a1.700 1.700 0 0 1-3.400 0c0-.9.700-1.800 1.700-3.100z"/>',
  hunger: '<path d="M9.500 14.500C6 9 10 3 15.500 3.500S21 9 18.500 12.500 12 17 9.500 14.500z"/><path d="M9.500 14.500 6.500 17.500M6.500 17.500a2 2 0 1 0-3 1 2 2 0 1 0 2.500 2 2 2 0 0 0 .5-3z"/>',
  bolt: '<path d="M13 3 6 13h5l-1 8 8-11h-6z"/>',
  close: '<path d="M6 6l12 12M18 6 6 18"/>',
  craft: '<path d="M4.500 20 12.500 10.500"/><path fill="currentColor" d="m9 6.500 4.500-3.500 7.500 6.300-3 3.700-2.700-2.300-2 .5z"/>',
  check: '<path d="m4.500 12.500 5 5 10-11"/>',
  hand: '<path d="M7.500 12V6.500a1.500 1.500 0 0 1 3 0V5a1.500 1.500 0 0 1 3 0v1.500a1.500 1.500 0 0 1 3 0V9a1.500 1.500 0 0 1 3 0v5.500c0 4-2.500 6.500-6 6.500-3 0-4.500-1.500-6-4l-3-4.500c1-1.500 2.500-1 3-.5z"/>',
  star: '<path fill="currentColor" d="m12 3 2.700 5.800 6.300.8-4.600 4.300 1.200 6.300L12 17.100l-5.600 3.100 1.200-6.300L3 9.600l6.300-.8z"/>',
  down: '<path d="m5 9 7 7 7-7"/>',
  plan: '<path d="M4 3.500h16v17H4z"/><path d="M8 16.500v-5l4-3.500 4 3.500v5z"/>',
  place: '<path d="M12 2.500v8M8.500 7.500 12 11l3.500-3.500"/><path d="M7.500 11.500 2.500 15l9.500 6 9.500-6-5-3.500"/>',
  move: '<path d="M12 3v18M3 12h18"/><path d="M9 6l3-3 3 3M9 18l3 3 3-3M6 9l-3 3 3 3M18 9l3 3-3 3"/>',
  clear: '<path d="M12 12V3.500M8.500 7 12 3.500 15.500 7"/><path d="M7.500 11.500 2.500 15l9.500 6 9.500-6-5-3.500"/>',
  turnPiece: '<path d="m12 4 5.500 3v5L12 15l-5.500-3V7zM6.500 7l5.500 3 5.500-3M12 10v5"/><path d="M3 14c.5 4 4.500 6.500 9 6.500 3.500 0 6.500-1.300 8-3.800M20.800 20.500l-.5-4-4 .6"/>',
  workbench: '<path d="M2.500 9h19v3.500h-19zM5 12.500V20M19 12.500V20M5 16.500h14"/><path d="M8 9V5h5v4"/>',
  fire: '<path d="M12 2.500c4.500 3.500 6 6 5 9.500-.7 2.300-2.600 3.500-5 3.500S7.700 14.300 7 12c-.6-2.500 1-4 2.200-5.500C10.500 8 12 6 12 2.500z"/><path d="m4 21 16-3.500M4 17.500 20 21"/>',
  dryingRack: '<path d="M4 21V4M20 21V4M2.500 6.500h19"/><path d="M9 6.500V15M12.500 6.500v6M16 6.500V15" stroke-width="3"/>',
  ear: '<path d="M7 9.500a5.500 5.500 0 0 1 11 0c0 3.500-3.500 4.500-3.500 8a3.200 3.200 0 0 1-6 1.500"/><path d="M10 10a2.500 2.500 0 0 1 5 0c0 1.500-2 2-2 3.500"/>',
  radio: '<path d="M6.500 9h11v12h-11zM9 9V2.500"/><path d="M9.500 12.500h5M10 17h.01M14 17h.01"/>',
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
/** A wooden handle: the same outline as everything else, with the wood showing in the middle. */
const SHAFT = (d: string) => `<path d="${d}" stroke-width="5"/><path d="${d}" stroke="#b98b55" stroke-width="1.800"/>`;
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
  leaves: `<path ${LEAF} d="M12 21C7.500 16 7.500 8 12 3c4.500 5 4.500 13 0 18z"/><path ${LEAF} d="M11 21.500C5 21.500 2 17 2 11c5 .5 8.500 4 9 10.500zM13 21.500c6 0 9-4.500 9-10.500-5 .5-8.500 4-9 10.500z"/><path d="M12 20v-9"/>`,
  resin: `<path ${f('#e39c30')} d="M12 3c1 5 6 6 6 11.500a6 6 0 0 1-12 0C6 9 11 8 12 3z"/><path d="M9 14.500a3 3 0 0 0 3 3"/>`,
  hide: `<path ${HIDE} d="M7 3 4 6l2 4-1 5-2 3 4 3 3-2h4l3 2 4-3-2-3-1-5 2-4-3-3-3 2h-4z"/>`,
  feather: `<path ${CLOTH} d="M20.500 3c-6-.5-11 2.500-13 7l2.500.5-3.500 2.500.5 3c6 .5 11.500-3 12.500-7l-2.500-.5 2.800-1.500c.6-1.300.8-2.600.7-4z"/><path d="M3 21 15 8.500"/>`,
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
  arrow: `<path d="M7 17 17 7"/><path ${STONE} d="m14.500 5 7-2.500-2.500 7z"/><path ${CLOTH} d="M8.500 15.500 5 15l-3 3 3.300.7L6 22l3-3z"/>`,
  decoy: `<path ${STEEL} d="M7 9h10v11H7z"/><path d="M7 13h10M12 9V6M3 8c-1 3-1 6 0 9M21 8c1 3 1 6 0 9"/><circle cx="12" cy="4.500" r="1.500"/>`,
  hideCoat: `<path ${HIDE} d="m8 3-5 4 2 5 2-1v10h10V11l2 1 2-5-5-4-4 3z"/><path d="M12 6v15M9.500 12h.01M9.500 16h.01"/>`,
  paddedVest: `<path ${f('#7f8a5c')} d="M7 3v5l-2 3v10h14V11l-2-3V3l-5 4z"/><path d="M12 7v14M5 13h14M5 17h14"/>`,
  waterskin: `<path ${HIDE} d="M10 6c-4 2-6 5-6 9 0 4 3 6 7 6 5 0 9-3 9-8 0-3-2-6-6-7z"/><path d="M10 6h4M10.500 6V3h3v3M8 15a4 4 0 0 0 3 3"/>`,
  satchel: `<path ${HIDE} d="M4 10h16v10H4z"/><path d="M4 10c0 4 3 5 8 5s8-1 8-5M7 10c0-9 10-9 10 0M12 14v3"/>`,
  modulator: `<path ${STEEL} d="M4 8h16v12H4z"/><path d="M7 14c1-3 2-3 3 0s2 3 3 0 2-3 4 0M8 8V3M16 8V5"/>`,

  club: `<path ${WOOD} d="M4 21 3 20 13 7c1.500-3 4-5 6-4s2.500 4 .5 6.500L4.500 21z"/><path d="m11 10 3.500 3"/>`,
  stoneAxe: `${SHAFT('M5.500 20.500 14 6.500')}<path ${STONE} d="M11 3.500 17.500 7.500c1.700 1.300 3.500 3.500 3 6.500-3.500.8-7-.5-9.500-3.500l-2-1.500z"/>`,
  stonePick: `${SHAFT('M6 20.500 14 8.500')}<path ${STONE} d="M4 6.500C9 2 14 2.500 17 5s5 6 4.500 11.500c-2.500-3.500-4.500-5.500-7-7S9 7 4 6.500z"/>`,
  spear: `${SHAFT('M4 20 14 10')}<path ${STONE} d="M12.500 8.500 21.500 2.500 15.500 11.500z"/>`,
  bow: `<path d="M7 2.500 7 21.500" stroke-width="1.500"/><path d="M7 2.500c3 1 4 2.500 6 4 4 3.500 4 7.500 0 11-2 1.500-3 3-6 4" stroke-width="5"/><path d="M7 2.500c3 1 4 2.500 6 4 4 3.500 4 7.500 0 11-2 1.500-3 3-6 4" stroke="#b98b55" stroke-width="1.800"/>`,
  torch: `<path ${WOOD} d="M10 12h4l-1 9h-2z"/><path ${f('#ffb03a')} d="M12 2c4 3 5 5 4 7.500-.5 1.500-2 2.500-4 2.500s-3.500-1-4-2.500C7.500 7 10 6 12 2z"/>`,
  machete: `<path ${STEEL} d="M8 14 18 3c3 2 3.500 5 2 7L11 17z"/><path d="m6.500 12.500 6 6M9 15.500 4 21"/>`,
  steelPick: `${SHAFT('M12 21V8')}<path ${STEEL} d="M1.500 11.500C4 5.500 8 4 12 4s8 1.500 10.500 7.500C19 9 16 8.500 12 8.500S5 9 1.500 11.500z"/><path ${TIN} d="M9.500 3h5v7h-5z"/>`,
  lantern: `<path ${f('#ffd78a')} d="M7.500 9h9v9h-9z"/><path d="M6 9h12M6 18h12v3H6zM8 9c0-3 1.500-4 4-4s4 1 4 4M12 5V2.500M12 15.500V12"/>`,
  filterMask: `<path ${f('#6f7d78')} d="M4 8c2-3 14-3 16 0 0 5-1 9-4 11H8c-3-2-4-6-4-11z"/><circle ${STEEL} cx="12" cy="15" r="3"/><path d="M8 10h.01M16 10h.01M4 9 1.500 7M20 9l2.500-2"/>`,
};

const svg = (paths: string) =>
  `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths}</svg>`;

export const icon = (name: IconName) => svg(PATHS[name]);
export const itemIcon = (item: ItemId) => svg(ITEM_PATHS[item]);
