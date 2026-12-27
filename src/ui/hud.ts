import { ITEMS } from '../data/items.ts';
import type { Target } from '../sim/systems/context.ts';
import type { Sim } from '../sim/sim.ts';
import type { SimEvent } from '../sim/types.ts';
import type { FrameStats } from '../render/engine.ts';
import { icon, type IconName } from './icons.ts';

const LABELS: Record<Target['verb'], string> = { attack: 'Attack', pickup: 'Pick up', chop: 'Chop', mine: 'Mine', gather: 'Gather', open: 'Open' };

const make = (html: string): HTMLElement => {
  const t = document.createElement('template');
  t.innerHTML = html.trim();
  return t.content.firstElementChild as HTMLElement;
};

/** Everything drawn over the game while playing. Reads the sim, never changes it. */
export class Hud {
  readonly root = make(`
    <div class="layer hud" hidden>
      <div class="layer hurt"></div>
      <div class="stick-zone"></div>
      <div class="stick"><i></i></div>
      <div class="layer cues"></div>
      <div class="vitals">
        <div class="bar health" role="meter" aria-label="Health">${icon('heart')}<div><i></i></div></div>
        <div class="bar stamina" role="meter" aria-label="Stamina">${icon('bolt')}<div><i></i></div></div>
      </div>
      <div class="corner">
        <button class="btn" data-b="rotate" aria-label="Turn camera">${icon('rotate')}</button>
        <button class="btn" data-b="pause" aria-label="Pause">${icon('pause')}</button>
      </div>
      <div class="pad">
        <button class="btn small bag" data-b="bag" aria-label="Bag">${icon('bag')}</button>
        <button class="btn small quick" data-b="quick" aria-label="Quick item" hidden></button>
        <button class="btn small dodge" data-b="dodge" aria-label="Dodge">${icon('dodge')}</button>
        <button class="btn main" data-b="action" data-verb="none" aria-label="Nothing nearby">${icon('none')}</button>
      </div>
      <div class="toasts" aria-live="polite"></div>
      <div class="readout" hidden></div>
    </div>`);
  readonly stickZone = this.q('.stick-zone');
  readonly stick = this.q('.stick');
  private hurt = this.q('.hurt');
  private hurtLevel = 0;
  private main = this.button('action');
  private bars = [this.q('.health i'), this.q('.stamina i')];
  private shown = [1, 1];
  private toasts = this.q('.toasts');
  private readout = this.q('.readout');
  private cues = this.q('.cues');
  private live: { el: HTMLElement; until: number }[] = [];
  private verb = 'none';

  private q(sel: string): HTMLElement {
    return this.root.querySelector(sel)!;
  }

  button(name: string): HTMLElement {
    return this.q(`[data-b="${name}"]`);
  }

  update(sim: Sim, target: Target | null, dt: number): void {
    const p = sim.state.player;
    const verb = target?.verb ?? 'none';
    if (verb !== this.verb) {
      this.verb = verb;
      this.main.dataset.verb = verb;
      this.main.innerHTML = icon(verb as IconName);
      this.main.setAttribute('aria-label', target ? LABELS[target.verb] : 'Nothing nearby');
    }
    [p.hp / 100, p.stamina / 100].forEach((v, i) => {
      if (Math.abs(v - this.shown[i]!) < 0.004) return;
      this.shown[i] = v;
      this.bars[i]!.style.transform = `scaleX(${Math.max(0, v).toFixed(3)})`;
    });
    // A quick pulse on a hit, and a steady edge when close to defeat.
    this.hurtLevel = Math.max(p.hp < 30 ? 0.5 : 0, this.hurtLevel - dt * 1.8);
    this.hurt.style.opacity = this.hurtLevel.toFixed(2);
    const now = performance.now();
    this.live = this.live.filter((c) => {
      if (c.until > now) return true;
      c.el.remove();
      return false;
    });
  }

  onEvents(events: readonly SimEvent[]): void {
    for (const e of events) {
      if (e.type === 'pickup') this.toast(`+${e.n} ${ITEMS[e.item].name}`);
      if (e.type === 'packFull') this.toast('Your bag is full');
      if (e.type === 'playerHurt') this.hurtLevel = 1;
    }
  }

  toast(text: string): void {
    const el = document.createElement('div');
    el.className = 'toast';
    el.textContent = text;
    this.toasts.append(el);
    while (this.toasts.childElementCount > 3) this.toasts.firstElementChild!.remove();
    setTimeout(() => el.remove(), 1900);
  }

  /** Points at something off screen. Screen directions are right and up. */
  cue(right: number, up: number, ms: number): void {
    const w = this.root.clientWidth;
    const h = this.root.clientHeight;
    const len = Math.hypot(right, up) || 1;
    // Vertical distance is squashed by the camera angle.
    const dx = right / len;
    const dy = (-up / len) * 0.62;
    const k = Math.min((w / 2 - 40) / Math.abs(dx || 1e-3), (h / 2 - 40) / Math.abs(dy || 1e-3));
    const el = document.createElement('i');
    el.style.left = `${w / 2 + dx * k}px`;
    el.style.top = `${h / 2 + dy * k}px`;
    el.style.transform = `rotate(${Math.atan2(dy, dx) + (3 * Math.PI) / 4 + Math.PI / 2}rad)`;
    this.cues.append(el);
    this.live.push({ el, until: performance.now() + ms });
  }

  showStats(s: FrameStats | null): void {
    this.readout.hidden = !s;
    if (!s) return;
    this.readout.textContent = [
      `${s.fps.toFixed(0)} fps  ${s.frame.toFixed(1)} ms  worst ${s.worst.toFixed(0)}  work ${s.work.toFixed(1)}`,
      `${s.calls} calls  ${(s.triangles / 1000).toFixed(0)}k tris  ${(s.textureBytes / 2 ** 20).toFixed(0)} MB`,
      s.quality,
    ].join('\n');
  }
}

export { make };
