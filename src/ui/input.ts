import { screenToWorld } from '../render/direction.ts';
import type { Command, Input } from '../sim/types.ts';

/** Distance from the stick's centre, in CSS px, that counts as full tilt. */
const STICK_RADIUS = 50;
const HOLD_BUTTONS = ['action', 'dodge', 'quick'] as const;
type HoldButton = (typeof HOLD_BUTTONS)[number];

/**
 * Gathers touch, mouse and keyboard into one Input per tick. Presses are latched, so a tap shorter than a tick still counts.
 */
export class Controls {
  private stick = { id: -1, x: 0, y: 0, dx: 0, dy: 0 };
  private held = new Set<HoldButton>();
  private pressed = new Set<HoldButton>();
  private keys = new Set<string>();
  private commands: Command[] = [];
  enabled = false;
  /** Set once the player has moved the stick, so the resting hint can go away. */
  used = false;
  onRotate: (by: 1 | -1) => void = () => {};
  onBag: () => void = () => {};
  onPause: () => void = () => {};

  constructor(private zone: HTMLElement, private ring: HTMLElement) {
    zone.addEventListener('pointerdown', this.down);
    zone.addEventListener('pointermove', this.move);
    for (const t of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) zone.addEventListener(t, this.up);
    window.addEventListener('keydown', this.key);
    window.addEventListener('keyup', this.key);
    window.addEventListener('blur', () => this.release());
  }

  /** Wires a button that acts while held. */
  bind(el: HTMLElement, name: HoldButton): void {
    let id = -1;
    el.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      id = e.pointerId;
      el.setPointerCapture(id);
      el.classList.add('down');
      this.held.add(name);
      this.pressed.add(name);
    });
    const end = (e: PointerEvent) => {
      if (e.pointerId !== id) return;
      id = -1;
      el.classList.remove('down');
      this.held.delete(name);
    };
    for (const t of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) el.addEventListener(t, end);
  }

  send(c: Command): void {
    this.commands.push(c);
  }

  /** Lets go of everything: on pause, blur or losing the page. */
  release(): void {
    this.held.clear();
    this.pressed.clear();
    this.keys.clear();
    this.endStick();
  }

  private down = (e: PointerEvent) => {
    if (this.stick.id >= 0 || !this.enabled) return;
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
  }

  private draw(): void {
    const s = this.stick;
    const box = this.zone.parentElement!.getBoundingClientRect();
    this.ring.style.left = `${s.x - box.left}px`;
    this.ring.style.top = `${s.y - box.top}px`;
    const d = Math.hypot(s.dx, s.dy);
    const k = d > STICK_RADIUS ? STICK_RADIUS / d : 1;
    (this.ring.firstElementChild as HTMLElement).style.transform = `translate(${s.dx * k}px, ${s.dy * k}px)`;
    this.ring.classList.add('on');
    this.ring.classList.remove('hint');
    this.ring.classList.toggle('run', d >= STICK_RADIUS);
  }

  private key = (e: KeyboardEvent) => {
    const isDown = e.type === 'keydown';
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (isDown && !e.repeat && this.enabled) {
      if (e.code === 'KeyE') this.onRotate(1);
      if (e.code === 'KeyR') this.onRotate(-1);
      if (e.code === 'Tab' || e.code === 'KeyI') this.onBag();
    }
    if (isDown && !e.repeat && (e.code === 'Escape' || e.code === 'KeyP')) this.onPause();
    if (e.code === 'Tab') e.preventDefault();
    if (isDown) this.keys.add(e.code);
    else this.keys.delete(e.code);
    const map: Record<string, HoldButton> = { Space: 'action', ShiftLeft: 'dodge', KeyQ: 'quick' };
    const b = map[e.code];
    if (!b || !this.enabled) return;
    e.preventDefault();
    if (isDown && !e.repeat) {
      this.held.add(b);
      this.pressed.add(b);
    } else if (!isDown) this.held.delete(b);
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
        right = (this.stick.dx / d) * tilt;
        up = (-this.stick.dy / d) * tilt;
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
    };
    this.commands = [];
    this.pressed.clear();
    return input;
  }
}

/** Stops the browser from treating play as scrolling, zooming or selecting. */
export function blockGestures(root: HTMLElement): void {
  const stop = (e: Event) => e.preventDefault();
  for (const t of ['contextmenu', 'gesturestart', 'gesturechange', 'dblclick', 'selectstart', 'dragstart']) document.addEventListener(t, stop, { passive: false });
  root.addEventListener(
    'touchmove',
    (e) => {
      // Lists may scroll; nothing else may.
      if (!(e.target as Element).closest('.scroll') || e.touches.length > 1) e.preventDefault();
    },
    { passive: false },
  );
}
