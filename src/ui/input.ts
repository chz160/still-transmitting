import { LAYOUT, type Layout } from '../data/controls.ts';
import { screenToWorld } from '../render/direction.ts';
import { PLAYER } from '../data/tuning.ts';
import type { Command, Input } from '../sim/types.ts';

/** Of the knob on the stick, in CSS px. As in the stylesheet. */
const KNOB = 27;
/** Distance from the stick's centre, in CSS px, that counts as full tilt. */
const STICK_RADIUS = 50;
/** The camera looks down at a slant, so a metre of ground is drawn this much shorter up the screen than across it (engine ELEVATION). */
const SQUASH = Math.sin(0.66);
/** How far outside a button, in CSS px, a thumb may lift and still press it. */
const SLACK = 12;
/** From this many times as wide as high on, the picture counts as wide. The narrowest phone has 2.05. */
const WIDE = 2;
type HoldButton = 'action' | 'dodge' | 'quick' | 'place';

/**
 * Gathers touch, mouse and keyboard into one Input per tick. Presses are latched, so a tap shorter than a tick still counts.
 */
export class Controls {
  private stick = { id: -1, x: 0, y: 0, dx: 0, dy: 0 };
  private held = new Set<HoldButton>();
  private pressed = new Set<HoldButton>();
  private keys = new Set<string>();
  private commands: Command[] = [];
  /** With the fingers on each. */
  private buttons: { el: HTMLElement; ids: Set<number> }[] = [];
  private knob: HTMLElement;
  /** Somebody near goes by steps alone. */
  private hushed = false;
  enabled = false;
  /** Where the buttons lie, for the simulation. */
  layout: Layout = LAYOUT;
  /** Set once the player has moved the stick, so the resting hint can go away. */
  used = false;
  onRotate: (by: 1 | -1) => void = () => {};
  onBag: () => void = () => {};
  onPause: () => void = () => {};
  /** Turns the piece that is being placed, or puts it away. */
  onTurn: () => void = () => {};
  onCancel: () => void = () => {};

  constructor(private zone: HTMLElement, private ring: HTMLElement) {
    this.knob = ring.firstElementChild as HTMLElement;
    // So wide that the whole knob is inside it for as long as the steps are quiet.
    const quiet = PLAYER.quietTilt * STICK_RADIUS + KNOB;
    Object.assign((ring.lastElementChild as HTMLElement).style, { width: `${quiet * 2}px`, height: `${quiet * 2}px`, margin: `${-quiet}px` });
    zone.addEventListener('pointerdown', this.down);
    zone.addEventListener('pointermove', this.move);
    for (const t of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) zone.addEventListener(t, this.up);
    window.addEventListener('keydown', this.key);
    window.addEventListener('keyup', this.key);
    window.addEventListener('blur', () => this.release());
  }

  /** Wires a button that acts while held. `ready` can turn a press away, for a button that has only just appeared under the thumb. */
  bind(el: HTMLElement, name: HoldButton, ready: () => boolean = () => true): void {
    const b = { el, ids: new Set<number>() };
    this.buttons.push(b);
    el.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      if (!this.enabled || e.button !== 0 || !ready()) return;
      // Capture means the release arrives here even if the thumb has slid off the button.
      el.setPointerCapture(e.pointerId);
      b.ids.add(e.pointerId);
      el.classList.add('down');
      this.held.add(name);
      this.pressed.add(name);
    });
    const end = (e: PointerEvent) => {
      // A second finger may still hold it.
      if (!b.ids.delete(e.pointerId) || b.ids.size) return;
      el.classList.remove('down');
      this.held.delete(name);
    };
    for (const t of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) el.addEventListener(t, end);
  }

  /** How the thumb is on a button that the sim knows nothing about. Read before `take`, which clears the presses. */
  thumb(name: HoldButton): { pressed: boolean; held: boolean } {
    return { pressed: this.pressed.has(name), held: this.held.has(name) || this.pressed.has(name) };
  }

  send(c: Command): void {
    this.commands.push(c);
  }

  /** Lets go of everything: on pause, blur or losing the page. */
  release(): void {
    this.held.clear();
    this.pressed.clear();
    this.keys.clear();
    for (const b of this.buttons) {
      b.ids.clear();
      b.el.classList.remove('down');
    }
    this.endStick();
  }

  /** Shows a faint stick at rest until the player has found it. */
  hint(): void {
    if (!this.used) this.rest();
  }

  private rest(): void {
    this.ring.removeAttribute('style');
    this.ring.classList.add('hint');
  }

  /** Shows up to where the stick is quiet, also while no thumb is on it: it has to be known before the first step. Returns whether that is news. */
  hush(on: boolean): boolean {
    if (on === this.hushed) return false;
    this.hushed = on;
    this.ring.classList.toggle('hush', on);
    if (this.stick.id < 0) {
      if (on) this.rest();
      else if (this.used) this.ring.classList.remove('hint');
    }
    return true;
  }

  private down = (e: PointerEvent) => {
    if (this.stick.id >= 0 || !this.enabled || e.button !== 0) return;
    e.preventDefault();
    this.zone.setPointerCapture(e.pointerId);
    this.stick = { id: e.pointerId, x: e.clientX, y: e.clientY, dx: 0, dy: 0 };
    this.draw();
  };

  private move = (e: PointerEvent) => {
    const s = this.stick;
    if (e.pointerId !== s.id) return;
    s.dx = e.clientX - s.x;
    s.dy = e.clientY - s.y;
    const d = Math.hypot(s.dx, s.dy);
    // The stick follows a thumb that slides past its edge, so turning back responds at once.
    const over = d - STICK_RADIUS * 1.25;
    if (over > 0) {
      s.x += (s.dx / d) * over;
      s.y += (s.dy / d) * over;
      s.dx = e.clientX - s.x;
      s.dy = e.clientY - s.y;
    }
    this.used = true;
    this.draw();
  };

  private up = (e: PointerEvent) => {
    if (e.pointerId === this.stick.id) this.endStick();
  };

  private endStick(): void {
    this.stick.id = -1;
    this.stick.dx = this.stick.dy = 0;
    this.ring.classList.remove('on', 'run');
    this.knob.style.transform = '';
    if (this.hushed) this.rest();
  }

  private draw(): void {
    const s = this.stick;
    const box = this.zone.parentElement!.getBoundingClientRect();
    this.ring.style.left = `${s.x - box.left}px`;
    this.ring.style.top = `${s.y - box.top}px`;
    const d = Math.hypot(s.dx, s.dy);
    const k = d > STICK_RADIUS ? STICK_RADIUS / d : 1;
    this.knob.style.transform = `translate(${s.dx * k}px, ${s.dy * k}px)`;
    this.ring.classList.add('on');
    this.ring.classList.remove('hint');
    this.ring.classList.toggle('run', d >= STICK_RADIUS);
  }

  private key = (e: KeyboardEvent) => {
    const isDown = e.type === 'keydown';
    // Browser shortcuts are not ours, but a release always counts or the key would stick.
    if (isDown && (e.metaKey || e.ctrlKey || e.altKey)) return;
    if (isDown && !e.repeat && this.enabled) {
      if (e.code === 'KeyE') this.onRotate(1);
      if (e.code === 'KeyR') this.onRotate(-1);
      if (e.code === 'Tab') this.onBag();
      if (e.code === 'KeyT') this.onTurn();
      if (e.code === 'KeyG') this.onCancel();
    }
    // Also closes it again.
    if (isDown && !e.repeat && e.code === 'KeyI') this.onBag();
    if (isDown && !e.repeat && (e.code === 'Escape' || e.code === 'KeyP')) this.onPause();
    if (e.code === 'Tab' && this.enabled) e.preventDefault();
    if (isDown) this.keys.add(e.code);
    else this.keys.delete(e.code);
    const map: Record<string, HoldButton> = { Space: 'action', ShiftLeft: 'dodge', KeyQ: 'quick', KeyF: 'place' };
    const b = map[e.code];
    if (!b) return;
    if (!isDown) this.held.delete(b);
    if (!this.enabled) return;
    e.preventDefault();
    if (isDown && !e.repeat) {
      this.held.add(b);
      this.pressed.add(b);
    }
  };

  /** Builds the input for one tick and clears the presses it used. */
  take(yaw: number): Input {
    let right = 0;
    let up = 0;
    if (this.stick.id >= 0) {
      const d = Math.hypot(this.stick.dx, this.stick.dy);
      // A small dead zone, then tilt grows evenly to the rim.
      if (d > 6) {
        const tilt = Math.min(1, d / STICK_RADIUS);
        // Undo the slant, so that the player goes exactly where the thumb points on the glass. Keys keep to the map's diagonals instead.
        const rise = -this.stick.dy / SQUASH;
        const len = Math.hypot(this.stick.dx, rise);
        right = (this.stick.dx / len) * tilt;
        up = (rise / len) * tilt;
      }
    } else {
      const k = (a: string, b: string) => (this.keys.has(a) || this.keys.has(b) ? 1 : 0);
      right = k('KeyD', 'ArrowRight') - k('KeyA', 'ArrowLeft');
      up = k('KeyW', 'ArrowUp') - k('KeyS', 'ArrowDown');
      const d = Math.hypot(right, up);
      const tilt = this.keys.has('KeyC') ? 0.4 : this.keys.has('KeyX') ? 1 : 0.9;
      if (d) {
        right *= tilt / d;
        up *= tilt / d;
      }
    }
    const on = (b: HoldButton) => this.pressed.has(b);
    const input: Input = {
      move: screenToWorld(right, up, yaw),
      action: this.held.has('action') || on('action'),
      dodge: on('dodge'),
      quick: on('quick'),
      commands: this.commands,
      ...(window.innerWidth >= WIDE * window.innerHeight && { view: yaw, layout: this.layout }),
    };
    this.commands = [];
    this.pressed.clear();
    return input;
  }
}

/**
 * Calls back when a button inside `root` is tapped. Browsers send no `click` for a second finger while the first is down, so
 * with `click` alone the camera and pause buttons would be dead while walking. Unlike clicks, pointers also come from buttons that are disabled.
 */
export function onTap(root: HTMLElement, act: (button: HTMLElement, at: number) => void): void {
  const down = new Map<number, HTMLButtonElement>();
  const find = (e: Event) => (e.target as Element).closest('button');
  root.addEventListener('pointerdown', (e) => {
    const b = find(e);
    if (!b || b.disabled || e.button !== 0) return;
    b.setPointerCapture(e.pointerId);
    b.classList.add('down');
    down.set(e.pointerId, b);
  });
  const end = (e: PointerEvent) => {
    const b = down.get(e.pointerId);
    if (!b) return;
    down.delete(e.pointerId);
    b.classList.remove('down');
    const r = b.getBoundingClientRect();
    const inside = e.clientX > r.left - SLACK && e.clientX < r.right + SLACK && e.clientY > r.top - SLACK && e.clientY < r.bottom + SLACK;
    // Another finger may have been faster.
    if (e.type === 'pointerup' && inside && !b.disabled) act(b, e.timeStamp);
  };
  for (const t of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) root.addEventListener(t, end);
  // Keyboard and screen readers click without a pointer, which shows as a click count of zero.
  root.addEventListener('click', (e) => {
    const b = find(e);
    if (b && e.detail === 0) act(b, e.timeStamp);
  });
}

/** Stops the browser from treating play as scrolling, zooming or selecting. */
export function blockGestures(root: HTMLElement): void {
  const stop = (e: Event) => e.preventDefault();
  for (const t of ['contextmenu', 'gesturestart', 'gesturechange', 'dblclick', 'selectstart', 'dragstart']) document.addEventListener(t, stop, { passive: false });
  root.addEventListener(
    'touchmove',
    (e) => {
      // Lists may scroll; nothing else may.
      if (e.cancelable && (!(e.target as Element).closest('.scroll') || e.touches.length > 1)) e.preventDefault();
    },
    { passive: false },
  );
}
