import { BUSES, VOLUME, type Bus } from '../data/sounds.ts';
import type { Volumes } from '../platform/volumes.ts';
import { make } from './hud.ts';
import { onTap } from './input.ts';

const NAMES: Record<Bus, string> = { effects: 'Effects', music: 'Music', ambience: 'Ambience' };

const row = (b: Bus) => `
  <div class="volume" data-bus="${b}">
    <span>${NAMES[b]}</span>
    <button data-by="-1" aria-label="${NAMES[b]} quieter"><svg viewBox="0 0 24 24"><path d="M5 12h14"/></svg></button>
    <div class="pull" role="slider" tabindex="0" aria-label="${NAMES[b]}" aria-valuemin="0" aria-valuemax="${VOLUME.most}">${Array.from({ length: VOLUME.most }, (_, i) => `<i style="--n:${i}"></i>`).join('')}</div>
    <button data-by="1" aria-label="${NAMES[b]} louder"><svg viewBox="0 0 24 24"><path d="M5 12h14M12 5v14"/></svg></button>
  </div>`;

/** The page with the three volumes. A thumb can tap the ends or pull along the bar. */
export class VolumePage {
  readonly root = make(`
    <section class="page veil volumes">
      <div class="side">
        <h2>Sound</h2>
        <p class="dim"></p>
        <button class="go" data-act="back">Back</button>
      </div>
      <div class="list">${BUSES.map(row).join('')}</div>
    </section>`);
  private now: Volumes = { ...VOLUME.first };

  /** `changed` after every step, so that it can be heard. */
  constructor(private changed: (v: Volumes, bus: Bus) => void, back: () => void) {
    onTap(this.root, (b) => {
      if (b.dataset.act) return back();
      const bus = b.closest<HTMLElement>('.volume')!.dataset.bus as Bus;
      this.set(bus, this.now[bus] + Number(b.dataset.by));
    });
    for (const track of this.root.querySelectorAll<HTMLElement>('.pull')) {
      const bus = track.closest<HTMLElement>('.volume')!.dataset.bus as Bus;
      let finger = -1;
      const pull = (e: PointerEvent) => {
        if (e.pointerId !== finger) return;
        const r = track.getBoundingClientRect();
        // Half a step before the first bar is off, so that the end is easy to hit.
        this.set(bus, Math.ceil(((e.clientX - r.left) / r.width) * VOLUME.most - 0.25));
      };
      track.addEventListener('pointerdown', (e) => {
        if (e.button !== 0 || finger >= 0) return;
        finger = e.pointerId;
        track.setPointerCapture(finger);
        pull(e);
      });
      track.addEventListener('pointermove', pull);
      for (const t of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) track.addEventListener(t, (e) => e.pointerId === finger && (finger = -1));
      track.addEventListener('keydown', (e) => {
        const by = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1 }[e.key];
        if (by) this.set(bus, this.now[bus] + by);
      });
    }
  }

  show(v: Volumes): void {
    this.now = { ...v };
    this.draw();
  }

  private set(bus: Bus, to: number): void {
    const n = Math.max(0, Math.min(VOLUME.most, to));
    if (n === this.now[bus]) return;
    this.now[bus] = n;
    this.draw();
    this.changed({ ...this.now }, bus);
  }

  private draw(): void {
    for (const b of BUSES) {
      const n = this.now[b];
      const el = this.root.querySelector<HTMLElement>(`[data-bus=${b}]`)!;
      const track = el.querySelector<HTMLElement>('.pull')!;
      track.setAttribute('aria-valuenow', `${n}`);
      track.setAttribute('aria-valuetext', n ? `${n} of ${VOLUME.most}` : 'off');
      [...track.children].forEach((bar, i) => bar.classList.toggle('on', i < n));
      el.classList.toggle('mute', !n);
    }
    // Said where it matters: that nothing is lost.
    this.root.querySelector('.dim')!.textContent = this.now.effects ? 'Marks at the edge of the screen show what you hear.' : 'Marks at the edge of the screen show what you would hear.';
  }
}
