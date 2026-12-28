import { BUSES, VOLUME, type Bus } from '../data/sounds.ts';

/** How loud this phone is to be. It has nothing to do with the game that is played, so it is not in the save, and a new game does not change it. */
const KEY = 'still-transmitting/volumes';

export type Volumes = Record<Bus, number>;

/** Whatever lies there may be damaged or from another version. */
export function readVolumes(): Volumes {
  const v: Volumes = { ...VOLUME.first };
  try {
    const kept = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Record<Bus, unknown>> | null;
    for (const b of BUSES) {
      const n = kept?.[b];
      if (typeof n === 'number' && Number.isInteger(n) && n >= 0 && n <= VOLUME.most) v[b] = n;
    }
  } catch {
    // Nothing is kept in this browser, or it cannot be read.
  }
  return v;
}

export function keepVolumes(v: Volumes): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(v));
  } catch {
    // It lasts until the page is closed.
  }
}
