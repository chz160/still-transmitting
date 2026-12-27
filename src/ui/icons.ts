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
  bolt: '<path d="M13 3 6 13h5l-1 8 8-11h-6z"/>',
} as const;

export type IconName = keyof typeof PATHS;

export const icon = (name: IconName) =>
  `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${PATHS[name]}</svg>`;
