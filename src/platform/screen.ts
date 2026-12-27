type LockableOrientation = ScreenOrientation & { lock?: (o: string) => Promise<void> };
type OldElement = HTMLElement & { webkitRequestFullscreen?: () => Promise<void> | void };

/** Whether the browser can put a page in full screen. iPhone Safari cannot. */
export const canFullscreen = (): boolean => {
  const el = document.documentElement as OldElement;
  return Boolean(el.requestFullscreen ?? el.webkitRequestFullscreen) && document.fullscreenEnabled !== false;
};

/** Already running from the home screen. */
export const isInstalled = (): boolean => matchMedia('(display-mode: fullscreen), (display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true;

/** Must be called from a tap. Every step is optional: the game plays the same if the browser says no. */
export async function enterFullscreen(): Promise<void> {
  const el = document.documentElement as OldElement;
  try {
    if (!document.fullscreenElement && !isInstalled()) await (el.requestFullscreen?.({ navigationUI: 'hide' }) ?? el.webkitRequestFullscreen?.());
  } catch {
    // Refused or unsupported.
  }
  try {
    await (screen.orientation as LockableOrientation | undefined)?.lock?.('landscape');
  } catch {
    // Desktop browsers and Safari refuse this.
  }
}

export const isPortrait = (): boolean => window.innerHeight > window.innerWidth;

export function vibrate(ms: number | number[]): void {
  try {
    navigator.vibrate?.(ms);
  } catch {
    // Blocked before the first tap.
  }
}
