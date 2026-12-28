import { BEACON } from '../data/beacon.ts';
import { BEDS } from '../data/sounds.ts';
import { beaconAt } from '../render/landmarks.ts';
import { make } from './hud.ts';

/** The beacon's red flash at the edge of the screen on the side where the mast stands, to steer by at night. */
export class BeaconGlow {
  readonly root = make('<div class="layer"><i class="beacon"></i></div>');
  private spot = this.root.firstElementChild as HTMLElement;
  private shown = '0';

  /** `at` is the way to the mast on the screen, or null where there is none. `dark` is 0 by day and 1 at night. */
  update(at: { right: number; up: number; dist: number } | null, dark: number, seconds: number): void {
    // By day it only shows where it can be heard, so that nobody hears what others do not see. Close by, the lamps themselves are in the picture.
    const far = at ? Math.min(1, Math.max(0, (at.dist - BEACON.inView) / 6)) * Math.max(0, 1 - at.dist / BEACON.reach) : 0;
    const heard = at ? Math.min(1, Math.max(0, (BEDS.mast.within! - at.dist) / 3)) * BEACON.byDay : 0;
    const bright = (at ? beaconAt(seconds) : 0) * Math.max(dark, heard) * far;
    const opacity = (bright * 0.75).toFixed(2);
    if (opacity !== this.shown) this.spot.style.opacity = this.shown = opacity;
    if (!bright) return;
    const [w, h] = [window.innerWidth, window.innerHeight];
    const len = Math.hypot(at!.right, at!.up) || 1;
    // Vertical distance is squashed by the camera angle.
    const dx = at!.right / len;
    const dy = (-at!.up / len) * 0.62;
    const k = Math.min(w / 2 / Math.abs(dx || 1e-3), h / 2 / Math.abs(dy || 1e-3));
    this.spot.style.transform = `translate(${(w / 2 + dx * k).toFixed(0)}px, ${(h / 2 + dy * k).toFixed(0)}px)`;
  }
}
