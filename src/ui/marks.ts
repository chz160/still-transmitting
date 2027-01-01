import { MARKS, MOST_MARKS, type MarkLook } from '../data/cues.ts';

/** Vertical distance is squashed by the camera angle. */
const SQUASH = 0.62;
/** The point of a mark lies this much farther out than its round part. */
const POINT = Math.SQRT2;
/** Kept free around a mark, in CSS px. */
const GAP = 3;
/** What a mark must not cover. The joystick counts only where it shows. */
const TAKEN = '.bar, .clock, .sky, .need, .toast, .prompt, .banner, .tag, .btn, .btn b, .stick.on, .stick.hint, .foe, .readout, .unsaved';

/** Around the middle of the screen, in CSS px: the player's own figure. */
const FIGURE = { left: 15, top: 46, right: 15, bottom: 26 };
/** How far aside a mark goes, in radians and in steps of so much, if messages push it in as far as the figure. It still points the right way. */
const ASIDE = { most: 1.3, step: 0.025 };

/** A mark is first drawn at the end of the frame in which it is added, and the next frame can tell when that was. */
const UNSEEN = 2;

const URGENCY: Record<MarkLook, number> = { bird: 0, beast: 1, beacon: 2, thin: 2, sign: 3, alarm: 4, call: 5, threat: 6 };

interface Mark {
  el: HTMLElement;
  look: MarkLook;
  right: number;
  up: number;
  /** When it began, and when it is gone. It fades in between. */
  since: number;
  until: number;
  /** Frames until it has been drawn for the first time. */
  unseen: number;
  x: number;
  y: number;
}

interface Box { left: number; top: number; right: number; bottom: number }

/** How far out a line from the middle of the screen enters a box and leaves it again. Not in this order if it goes past. */
function within(b: Box, cos: number, sin: number): [from: number, to: number] {
  const [x1, x2, y1, y2] = [b.left / cos, b.right / cos, b.top / sin, b.bottom / sin];
  return [Math.max(Math.min(x1, x2), Math.min(y1, y2)), Math.min(Math.max(x1, x2), Math.max(y1, y2))];
}

/** The marks at the edge of the screen that show where something was heard. */
export class Marks {
  private live: Mark[] = [];
  /** Something on the screen has moved, so the marks may have to make room. */
  stale = false;

  /** `layer` covers the part of the screen that has no notch or home bar in it. */
  constructor(private layer: HTMLElement, private hud: HTMLElement) {}

  /** Points from the middle of the screen in a direction, given as right and up. */
  add(right: number, up: number, look: MarkLook, ms: number = MARKS[look].ms): void {
    const el = document.createElement('i');
    const now = performance.now();
    this.settleIn({ el, look, right, up, since: now, until: now + ms, unseen: UNSEEN, x: 0, y: 0 }, this.taken());
    while (this.live.length > MOST_MARKS) {
      // The new one is the last of them, and stays whatever it is.
      const least = this.live.slice(0, -1).reduce((a, b) => (URGENCY[b.look] < URGENCY[a.look] ? b : a));
      least.el.remove();
      this.live.splice(this.live.indexOf(least), 1);
    }
    this.layer.append(el);
  }

  /** Finds a place for a mark. Two on top of each other are one: the later one stays, takes on the look and the direction of a more urgent one, and lasts as long as either. */
  private settleIn(m: Mark, taken: Box[]): void {
    for (;;) {
      const at = this.place(m.right, m.up, MARKS[m.look].size, taken);
      const under = this.live.find((o) => Math.hypot(o.x - at.x, o.y - at.y) < (MARKS[o.look].size + MARKS[m.look].size) / 2);
      if (!under) {
        this.put(m, at);
        break;
      }
      under.el.remove();
      this.live.splice(this.live.indexOf(under), 1);
      m.until = Math.max(m.until, under.until);
      // It may be larger now or point elsewhere, and need another place.
      if (URGENCY[under.look] > URGENCY[m.look]) Object.assign(m, { look: under.look, right: under.right, up: under.up });
    }
    this.live.push(m);
  }

  update(): void {
    const now = performance.now();
    this.live = this.live.filter((m) => {
      // Its time begins when it can be seen. A slow frame would else use it up, and a mark is all that tells a player on mute of a blow.
      if (m.unseen > 0) {
        m.unseen--;
        m.until += now - m.since;
        m.since = now;
      }
      if (m.until > now) return true;
      m.el.remove();
      return false;
    });
    if (this.stale && this.live.length) this.settle();
    this.stale = false;
  }

  /** What was heard on another map is nowhere on this one. */
  clear(): void {
    for (const m of this.live) m.el.remove();
    this.live = [];
  }

  /** The camera has turned by a quarter, and with it every direction on the screen. */
  turn(by: 1 | -1): void {
    for (const m of this.live) [m.right, m.up] = [m.up * by, -m.right * by];
    this.stale = true;
  }

  private settle(): void {
    const taken = this.taken();
    const all = this.live;
    this.live = [];
    // Making room can bring two of them together.
    for (const m of all) this.settleIn(m, taken);
  }

  private put(m: Mark, { x, y }: { x: number; y: number }): void {
    Object.assign(m, { x, y });
    m.el.dataset.look = m.look;
    m.el.style.setProperty('--size', `${MARKS[m.look].size}px`);
    m.el.style.setProperty('--ms', `${m.until - m.since}ms`);
    m.el.style.left = `${x}px`;
    m.el.style.top = `${y}px`;
    m.el.style.setProperty('--turn', `${Math.atan2(-m.up * SQUASH, m.right)}rad`);
  }

  private taken(): Box[] {
    const boxes: Box[] = [];
    for (const el of this.hud.querySelectorAll(TAKEN)) {
      const r = el.getBoundingClientRect();
      // A message still slides in. What counts is where it comes to rest, or it would come down on the tip of a mark.
      const slide = el.classList.contains('toast') ? new DOMMatrixReadOnly(getComputedStyle(el).transform).m42 : 0;
      if (r.width) boxes.push({ left: r.left, right: r.right, top: r.top - slide, bottom: r.bottom - slide });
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
    const room = { left: area.left + west - x0, top: area.top + north - y0, right: area.right - east - x0, bottom: area.bottom - south - y0 };
    const boxes = [...taken.map((b) => ({ left: b.left - x0, top: b.top - y0, right: b.right - x0, bottom: b.bottom - y0 })), { left: -FIGURE.left, top: -FIGURE.top, right: FIGURE.right, bottom: FIGURE.bottom }]
      .map((b) => ({ left: b.left - east, top: b.top - south, right: b.right + west, bottom: b.bottom + north }));
    for (let aside = 0; aside <= ASIDE.most; aside += ASIDE.step) {
      for (const turn of [way + aside, way - aside]) {
        const [cos, sin] = [Math.cos(turn), Math.sin(turn)];
        const spans = boxes.map((b) => within(b, cos, sin));
        // Comes in from the edge, past one thing after another.
        let [, out] = within(room, cos, sin);
        for (let hit; (hit = spans.find(([from, to]) => from < out && out < to)); ) [out] = hit;
        if (out > 0) return { x: x0 + cos * out - area.left, y: y0 + sin * out - area.top };
      }
    }
    return { x: x0 - area.left, y: y0 - FIGURE.top - south - area.top };
  }
}
