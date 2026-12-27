/** How steeply the camera looks down, in radians. Fixed, so models may leave out what it can never show. */
export const ELEVATION = 0.66;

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
