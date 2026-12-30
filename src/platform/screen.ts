import { FEEL, type Moment } from '../data/feel.ts';
import { settings } from './settings.ts';

type LockableOrientation = ScreenOrientation & { lock?: (o: string) => Promise<void> };
/** Newer than TypeScript's list of browser calls. */
type WithCloseWatcher = typeof globalThis & { CloseWatcher: new () => { onclose: (() => void) | null; destroy(): void } };
type OldElement = HTMLElement & { webkitRequestFullscreen?: () => Promise<void> | void };

/** Whether the browser can put a page in full screen. iPhone Safari cannot. */
export const canFullscreen = (): boolean => {
  const el = document.documentElement as OldElement;
  return Boolean(el.requestFullscreen ?? el.webkitRequestFullscreen) && document.fullscreenEnabled !== false;
};

/** Whether the page may ask for landscape. Only possible in full screen, and a desktop may still refuse. */
export const canTurnScreen = (): boolean => canFullscreen() && typeof (screen.orientation as LockableOrientation | undefined)?.lock === 'function';

/** Already running from the home screen. */
export const isInstalled = (): boolean => matchMedia('(display-mode: fullscreen), (display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true;

/**
 * Must be called from a tap. Every step is optional: the game plays the same if the browser says no. Returns whether it agreed to landscape.
 * Some phones agree without turning, and Chrome only answers once the screen has turned, so this may never finish. Do not wait for it alone.
 */
export async function enterFullscreen(): Promise<boolean> {
  const el = document.documentElement as OldElement;
  try {
    if (!document.fullscreenElement && !isInstalled()) await (el.requestFullscreen?.({ navigationUI: 'hide' }) ?? el.webkitRequestFullscreen?.());
  } catch {
    // Refused or unsupported.
  }
  try {
    const o = screen.orientation as LockableOrientation | undefined;
    if (!o?.lock) return false;
    await o.lock('landscape');
    return true;
  } catch {
    // Desktop browsers and Safari refuse this.
    return false;
  }
}

/** Calls back when the player leaves full screen, for example with the back gesture. */
export function onLeaveFullscreen(left: () => void): void {
  const doc = document as Document & { webkitFullscreenElement?: Element | null };
  for (const t of ['fullscreenchange', 'webkitfullscreenchange']) document.addEventListener(t, () => (doc.fullscreenElement ?? doc.webkitFullscreenElement) || left());
}

/**
 * Calls back when the player goes back, with the phone's gesture or button, while something is open that this should close. `back` returns whether it
 * did close: a watcher counts only once, so if it did not, another one waits for the next time. Returns what to call once it is closed. In full screen
 * many phones leave that first (`onLeaveFullscreen`). Browsers without this call go back a page, as before.
 */
export function onBack(back: () => boolean): () => void {
  let watcher: InstanceType<WithCloseWatcher['CloseWatcher']> | null = null;
  const watch = () => {
    try {
      watcher = new (globalThis as WithCloseWatcher).CloseWatcher();
      watcher.onclose = () => back() || watch();
    } catch {
      watcher = null;
    }
  };
  watch();
  return () => {
    if (!watcher) return;
    watcher.onclose = null;
    watcher.destroy();
  };
}

/** Whether this browser tells `onBack` about the gesture. */
export const hearsBack = (): boolean => 'CloseWatcher' in globalThis;

export const isPortrait = (): boolean => window.innerHeight > window.innerWidth;

/** Whether there is anything to switch off. An iPhone has no such call. */
export const canVibrate = (): boolean => typeof navigator.vibrate === 'function';

export function vibrate(moment: Moment): void {
  if (!settings.now.vibration) return;
  try {
    const ms: readonly number[] = FEEL[moment];
    navigator.vibrate?.(ms.length > 1 ? [...ms] : ms[0]!);
  } catch {
    // Blocked before the first tap.
  }
}
