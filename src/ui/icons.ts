/** Icons drawn as 24×24 line art so that they stay sharp at any button size. */
const PATHS = {
  attack: '<path d="M5 19 16.5 7.5 20 4l-.6 4L8 19.4z"/><path d="m4.5 13.5 6 6M7 17l-3 3"/>',
  chop: '<path d="M5.500 20.500 14 8.400"/><path fill="currentColor" d="M13.300 5.900 16.200 7.900 21.300 8.400Q21 13.300 16.500 15.300L14.300 10.600 11.400 8.600z"/>',
  mine: '<path d="M6 21 15.500 8.500"/><path d="M7 5.500c5-3 11 .5 13 7-3.500-3.500-8.500-6-13-7z"/>',
  gather: '<path d="M12 21v-9"/><path d="M12 13c-5 0-7-3-7-7 4 0 7 2 7 7zM12 11c0-4 2.500-6 7-6 0 4-2.500 6.500-7 6.500"/>',
  open: '<path d="M4 10h16v10H4zM4 10l2-5h12l2 5M10 13h4"/>',
  pickup: '<path d="M12 3v10M8 9.500l4 4 4-4"/><path d="M4 15v5h16v-5"/>',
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

export const icon = (name: IconName) =>
  `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${PATHS[name]}</svg>`;
