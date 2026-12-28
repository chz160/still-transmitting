import { MARKS, MOST_MARKS, type MarkLook } from '../data/cues.ts';

/** Vertical distance is squashed by the camera angle. */
const SQUASH = 0.62;
/** The point of a mark lies this much farther out than its round part. */
const POINT = Math.SQRT2;
/** Kept free around a mark, and the steps in which it looks for room, in CSS px. */
const GAP = 3;
const STEP = 4;
/** What a mark must not cover. The joystick counts only where it shows. */
const TAKEN = '.bar, .clock, .need, .toast, .btn, .stick.on, .stick.hint, .foe, .readout';

/** Around the middle of the screen, in CSS px: the player's own figure. */
const FIGURE = { left: 18, top: 46, right: 18, bottom: 26 };
/** How far aside a mark goes, in radians and in steps of so much, if messages push it in as far as the figure. It still points the right way. */
const ASIDE = { most: 1.1, step: 0.1 };

const URGENCY: Record<MarkLook, number> = { sign: 0, call: 1, threat: 2 };

interface Mark {
  el: HTMLElement;
  look: MarkLook;
  right: number;
  up: number;
  until: number;
  x: number;
  y: number;
}

interface Box { left: number; top: number; right: number; bottom: number }

/** The marks at the edge of the screen that show where something was heard. */
export class Marks {
  private live: Mark[] = [];
  /** Something on the screen has moved, so the marks may have to make room. */
  stale = false;

  /** `layer` covers the part of the screen that has no notch or home bar in it. */
  constructor(private layer: HTMLElement, private hud: HTMLElement) {}

  /** Points from the middle of the screen in a direction, given as right and up. */
  add(right: number, up: number, look: MarkLook): void {
    const { ms, size } = MARKS[look];
    const taken = this.taken();
    const at = this.place(right, up, size, taken);
    let shown = look;
    // Two on top of each other are one, and it keeps the more urgent look.
    this.live = this.live.filter((m) => {
      if (Math.hypot(m.x - at.x, m.y - at.y) >= (MARKS[m.look].size + size) / 2) return true;
      if (URGENCY[m.look] > URGENCY[shown]) shown = m.look;
      m.el.remove();
      return false;
    });
    while (this.live.length >= MOST_MARKS) {
      const least = this.live.reduce((a, b) => (URGENCY[b.look] < URGENCY[a.look] ? b : a));
      least.el.remove();
      this.live.splice(this.live.indexOf(least), 1);
    }
    const el = document.createElement('i');
    el.dataset.look = shown;
    el.style.setProperty('--size', `${MARKS[shown].size}px`);
    el.style.setProperty('--ms', `${ms}ms`);
    const m: Mark = { el, look: shown, right, up, until: performance.now() + ms, ...at };
    this.live.push(m);
    this.put(m, shown === look ? at : this.place(right, up, MARKS[shown].size, taken));
    this.layer.append(el);
  }

  update(): void {
    const now = performance.now();
    this.live = this.live.filter((m) => {
      if (m.until > now) return true;
      m.el.remove();
      return false;
    });
    if (this.stale && this.live.length) this.settle();
    this.stale = false;
  }

  /** The camera has turned by a quarter, and with it every direction on the screen. */
  turn(by: 1 | -1): void {
    for (const m of this.live) [m.right, m.up] = [m.up * by, -m.right * by];
    this.stale = true;
  }

  private settle(): void {
    const taken = this.taken();
    for (const m of this.live) this.put(m, this.place(m.right, m.up, MARKS[m.look].size, taken));
  }

  private put(m: Mark, { x, y }: { x: number; y: number }): void {
    Object.assign(m, { x, y });
    m.el.style.left = `${x}px`;
    m.el.style.top = `${y}px`;
    m.el.style.setProperty('--turn', `${Math.atan2(-m.up * SQUASH, m.right)}rad`);
  }

  private taken(): Box[] {
    const boxes: Box[] = [];
    for (const el of this.hud.querySelectorAll(TAKEN)) {
      const r = el.getBoundingClientRect();
      if (r.width) boxes.push(r);
    }
    return boxes;
  }

  /** As far out in that direction as there is room. Relative to the layer. */
  private place(right: number, up: number, size: number, taken: Box[]): { x: number; y: number } {
    const area = this.layer.getBoundingClientRect();
    const x0 = window.innerWidth / 2;
    const y0 = window.innerHeight / 2;
    const way = Math.atan2(-up * SQUASH, right);
    const r = size / 2;
    const reach = (part: number) => Math.max(r, r * POINT * part) + GAP;
    const [west, east, north, south] = [reach(-Math.cos(way)), reach(Math.cos(way)), reach(-Math.sin(way)), reach(Math.sin(way))];
    const boxes = [...taken, { left: x0 - FIGURE.left, top: y0 - FIGURE.top, right: x0 + FIGURE.right, bottom: y0 + FIGURE.bottom }];
    const free = (x: number, y: number) =>
      x - west >= area.left && x + east <= area.right && y - north >= area.top && y + south <= area.bottom &&
      !boxes.some((b) => x + east > b.left && x - west < b.right && y + south > b.top && y - north < b.bottom);
    const far = Math.hypot(area.width, area.height) / 2;
    for (let aside = 0; aside <= ASIDE.most; aside += ASIDE.step) {
      for (const turn of [way + aside, way - aside]) {
        for (let out = far; out > 0; out -= STEP) {
          const x = x0 + Math.cos(turn) * out;
          const y = y0 + Math.sin(turn) * out;
          if (free(x, y)) return { x: x - area.left, y: y - area.top };
        }
      }
    }
    return { x: x0 - area.left, y: y0 - FIGURE.top - south - area.top };
  }
}
