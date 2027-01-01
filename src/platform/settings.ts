import { SIZES, type ButtonSize } from '../data/controls.ts';
import { readSmooth, keepSmooth } from './smooth.ts';
import { keepVolumes, readVolumes, type Volumes } from './volumes.ts';

/**
 * Everything that is set for this phone, in one place. It has nothing to do with the game that is played, so it is not in the save: a new game, a backup or a
 * save that is lost does not change it.
 */
const KEY = 'still-transmitting/settings';

export const QUALITIES = ['auto', 'low', 'medium', 'high'] as const;
export type Quality = (typeof QUALITIES)[number];

/** What is kept under `KEY`. Volumes and the smoother picture were there first, and stay where they are, so that no phone forgets them. */
interface Chosen {
  left: boolean;
  buttons: ButtonSize;
  vibration: boolean;
  /** The picture and what lies on it keep still. */
  lessShake: boolean;
  lessFlash: boolean;
  /** The first steps, and the cards that explain a warning (`data/teaching.ts`). */
  tips: boolean;
  quality: Quality;
  /** Play statistics (`plays.ts`). */
  stats: boolean;
}
export interface Settings extends Chosen {
  smooth: boolean;
  volumes: Volumes;
}

const isSwitch = (v: unknown) => typeof v === 'boolean';
const VALID: { [K in keyof Chosen]: (v: unknown) => boolean } = {
  left: isSwitch,
  buttons: (v) => SIZES.includes(v as ButtonSize),
  vibration: isSwitch,
  lessShake: isSwitch,
  lessFlash: isSwitch,
  tips: isSwitch,
  quality: (v) => QUALITIES.includes(v as Quality),
  stats: isSwitch,
};

/** Whatever lies there may be damaged or from another version. Each part of it counts by itself. */
function read(): Partial<Chosen> {
  try {
    const kept = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Record<string, unknown> | null;
    return Object.fromEntries(Object.entries(VALID).flatMap(([k, ok]) => (ok(kept?.[k]) ? [[k, kept![k]]] : [])));
  } catch {
    // Nothing is kept in this browser, or it cannot be read.
    return {};
  }
}

/** The settings that count now. They hold until the page is closed even where the browser keeps nothing. */
export class PhoneSettings {
  now: Settings;
  /** Called after every change, also after one in the settings of the phone itself. */
  onChange = () => {};
  /** Only what the player has chosen. The rest goes by the phone, which may change its mind. */
  private chosen = read();
  /** What was chosen here and could not be kept. */
  private loose: Partial<Chosen> = {};
  private smooth = readSmooth();
  private volumes = readVolumes();
  /** Not there where a test only reads the words of a page. */
  private still = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)');

  constructor() {
    this.now = this.count();
    this.still?.addEventListener('change', () => this.changed());
  }

  private changed(): void {
    this.now = this.count();
    this.onChange();
  }

  private count(): Settings {
    const calm = this.still?.matches ?? false;
    return { left: false, buttons: 'normal', vibration: true, lessShake: calm, lessFlash: calm, tips: true, quality: 'auto', stats: true, ...this.chosen, smooth: this.smooth, volumes: this.volumes };
  }

  /** Whether anything may be sent. Off counts at once in every tab, also in one that was open before. */
  get tells(): boolean {
    return this.now.stats && read().stats !== false;
  }

  set({ smooth, volumes, ...rest }: Partial<Settings>): void {
    if (smooth !== undefined) keepSmooth((this.smooth = smooth));
    if (volumes) keepVolumes((this.volumes = volumes));
    if (Object.keys(rest).length) {
      Object.assign(this.loose, rest);
      // Another tab may have changed something since. Only what was chosen here takes the place of that.
      this.chosen = { ...this.chosen, ...read(), ...this.loose };
      try {
        localStorage.setItem(KEY, JSON.stringify(this.chosen));
        this.loose = {};
      } catch {
        // It lasts until the page is closed.
      }
    }
    this.changed();
  }
}

export const settings = new PhoneSettings();

/** Tests that are about something else go without explanations, whatever the setting says. There is no such switch in what players get. */
export const tipsOff = (): boolean => {
  if (!__PREVIEW__) return false;
  try {
    return localStorage.getItem('tips') === 'off';
  } catch {
    return false;
  }
};

/** The same for play statistics, the other way round: on this machine only the test that is about them has anything sent. */
export const statsAsked = (): boolean => {
  if (!__PREVIEW__) return false;
  try {
    return localStorage.getItem('stats') === 'on';
  } catch {
    return false;
  }
};
