/** How steeply the camera looks down, in radians. Fixed, so models may leave out what it can never show. */
export const ELEVATION = 0.66;

const QUARTER = Math.PI / 2;
/** Seconds for a quarter turn. */
const TURN_TIME = 0.34;

/**
 * Swings the camera around in quarter turns. Angles keep counting past a full turn instead of wrapping: a player who taps three times
 * wants to go three quarters round, not one quarter back.
 */
export class Swing {
  /** Where the camera stands now. */
  yaw = Math.PI / 4;
  /** Where it is going. */
  target = Math.PI / 4;
  private from = Math.PI / 4;
  private speed = 0;
  private startSpeed = 0;
  private time = TURN_TIME;
  private t = 1;

  /** Adds a quarter turn. One already under way keeps its speed, so quick taps run together into one movement. */
  turn(by: 1 | -1): void {
    this.target += by * QUARTER;
    this.from = this.yaw;
    this.startSpeed = this.speed;
    // A longer way takes longer, or the world would become a blur.
    this.time = TURN_TIME * Math.sqrt(Math.max(1, Math.abs(this.target - this.from) / QUARTER));
    this.t = 0;
  }

  /** Stands still at a number of quarter turns from the start. */
  jump(quarters: number): void {
    this.yaw = this.from = this.target = Math.PI / 4 + quarters * QUARTER;
    this.speed = this.startSpeed = 0;
    this.t = 1;
  }

  /** Starts at the speed it already had and stops gently, so that the eye can follow where everything goes. */
  step(dt: number): number {
    const t = (this.t = Math.min(1, this.t + dt / this.time));
    const way = this.target - this.from;
    const push = this.startSpeed * this.time;
    this.yaw = this.from + push * t * (1 - t) * (1 - t) + way * t * t * (3 - 2 * t);
    this.speed = (push * (1 - t) * (1 - 3 * t) + way * 6 * t * (1 - t)) / this.time;
    return this.yaw;
  }
}

/**
 * Turns a direction on the screen into a direction on the map. `yaw` is where the camera stands around the player: it sits at
 * (sin yaw, cos yaw) from them, so "up" on the screen points the opposite way.
 */
export function screenToWorld(right: number, up: number, yaw: number): { x: number; y: number } {
  const s = Math.sin(yaw);
  const c = Math.cos(yaw);
  return { x: right * c - up * s, y: -right * s - up * c };
}

/** The reverse, used for edge cues and stereo panning. */
export function worldToScreen(dx: number, dy: number, yaw: number): { right: number; up: number } {
  const s = Math.sin(yaw);
  const c = Math.cos(yaw);
  return { right: dx * c - dy * s, up: -dx * s - dy * c };
}
