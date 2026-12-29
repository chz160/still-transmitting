import { OMENS } from '../data/attention.ts';
import { flashes } from '../render/flashes.ts';
import { make } from './hud.ts';

/**
 * The glow in the trees on the evening of a raid, at the edge of the screen on the side that they will come from. It says the same as the hum: that
 * they are coming, from where, and how soon.
 */
export class GatheringGlow {
  readonly root = make('<div class="layer"><i class="gathering"></i></div>');
  private spot = this.root.firstElementChild as HTMLElement;
  private shown = '0';

  /** `way` is the direction on the screen, or null if nobody gathers. `near` goes from 0 at dusk to 1 when they come. */
  update(way: { right: number; up: number } | null, near: number, seconds: number): void {
    const swell = flashes.steady ? 0.86 : 0.72 + 0.28 * Math.sin((seconds / OMENS.hum) * 2 * Math.PI);
    const opacity = (way ? (0.32 + 0.6 * near) * swell : 0).toFixed(2);
    if (opacity !== this.shown) this.spot.style.opacity = this.shown = opacity;
    if (!way) return;
    const [w, h] = [window.innerWidth, window.innerHeight];
    const len = Math.hypot(way.right, way.up) || 1;
    // Vertical distance is squashed by the camera angle.
    const dx = way.right / len;
    const dy = (-way.up / len) * 0.62;
    const k = Math.min(w / 2 / Math.abs(dx || 1e-3), h / 2 / Math.abs(dy || 1e-3));
    this.spot.style.transform = `translate(${(w / 2 + dx * k).toFixed(0)}px, ${(h / 2 + dy * k).toFixed(0)}px)`;
  }
}
