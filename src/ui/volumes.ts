import { BUSES, VOLUME, type Bus } from '../data/sounds.ts';
import type { Difficulty } from '../data/difficulty.ts';
import type { Volumes } from '../platform/volumes.ts';
import { DIFFICULTY_WORDS, SOUND_ANYWHERE } from './difficulty.ts';
import { make } from './hud.ts';

const NAMES: Record<Bus, string> = { effects: 'Effects', music: 'Music', ambience: 'Ambience' };

const row = (b: Bus) => `
  <div class="volume" data-bus="${b}">
    <span>${NAMES[b]}</span>
    <button data-by="-1" aria-label="${NAMES[b]} quieter"><svg viewBox="0 0 24 24"><path d="M5 12h14"/></svg></button>
    <div class="pull" role="slider" tabindex="0" aria-label="${NAMES[b]}" aria-valuemin="0" aria-valuemax="${VOLUME.most}">${Array.from({ length: VOLUME.most }, (_, i) => `<i style="--n:${i}"></i>`).join('')}</div>
    <button data-by="1" aria-label="${NAMES[b]} louder"><svg viewBox="0 0 24 24"><path d="M5 12h14M12 5v14"/></svg></button>
  </div>`;

/** Said where it matters: what is lost with the effects turned off. On Easy that is only what fog takes (GAME_DESIGN section 10). */
const says = (on: Difficulty | null, heard: boolean) => (on ? DIFFICULTY_WORDS[on].sound[heard ? 'on' : 'off'] : SOUND_ANYWHERE);

/** The three volumes, for the page with the settings. A thumb can tap the ends or pull along the bar. */
export class VolumeRows {
  readonly root = make(`<div class="volumes">${BUSES.map(row).join('')}<p class="dim"><span></span></p></div>`);
  private now: Volumes = { ...VOLUME.first };
  private difficulty: Difficulty | null = null;

  /** `changed` after every step, so that it can be heard. */
  constructor(private changed: (v: Volumes, bus: Bus) => void) {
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

  /** `on`: how hard the game is that is open, or null without one. */
  show(v: Volumes, on: Difficulty | null): void {
    this.now = { ...v };
    this.difficulty = on;
    // Keeps room for the longer words, or the rows would move under the thumb that has just turned the effects off.
    this.root.querySelector<HTMLElement>('.dim')!.dataset.longest = says(on, false);
    this.draw();
  }

  /** One of the buttons at the ends. */
  press(b: HTMLElement): void {
    const bus = b.closest<HTMLElement>('.volume')!.dataset.bus as Bus;
    this.set(bus, this.now[bus] + Number(b.dataset.by));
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
    this.root.querySelector('.dim span')!.textContent = says(this.difficulty, this.now.effects > 0);
  }
}
