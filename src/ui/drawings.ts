/** The line drawings of the screens of the expedition, and of what the journal keeps of them. Rooms seen from the same corner as in the game, with the two walls at the back. */

/** The middle of the back corner, and how wide and high one tile is, in the units of a drawing that is 150 by 88. */
const AT = { x: 75, y: 30 };
const TILE = { x: 7.4, y: 3.7, up: 7 };

/** A drawing of a room so many tiles wide and deep. What is in it is drawn between the floor and the walls. */
function room(w: number, d: number, high: number, inside: (at: (x: number, y: number, up?: number) => string) => string): string {
  // The middle of the floor goes into the middle of the drawing.
  const [midX, midY] = [((w - d) / 2) * TILE.x, ((w + d) / 2) * TILE.y];
  const at = (x: number, y: number, up = 0) => `${(AT.x + (x - y) * TILE.x - midX).toFixed(1)} ${(AT.y + 24 + (x + y) * TILE.y - midY - up * TILE.up).toFixed(1)}`;
  return `<svg viewBox="0 0 150 88" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <path d="M${at(0, d)}L${at(w, d)} ${at(w, 0)}"/><path d="M${at(0, d)}V${at(0, d, high).split(' ')[1]!}L${at(0, 0, high)} ${at(w, 0, high)}V${at(w, 0).split(' ')[1]!}M${at(0, 0, high)}L${at(0, 0)}M${at(0, d)}L${at(0, 0)} ${at(w, 0)}"/>${inside(at)}</svg>`;
}

const wave = (at: (x: number, y: number, up?: number) => string, x: number, y: number, up: number) => `M${at(x, y, up)}q3.500 -4 7 0t7 0t7 0`;

/** By the digit of the room in the plan of the Tidewell (`ROUND.rooms`). `name` is for whoever has the page read to them. */
export const ROOM_DRAWINGS: Record<number, { name: string; svg: string }> = {
  2: {
    name: 'Room with a pool',
    svg: room(8, 7, 2.6, (at) => {
      const [x, y] = at(4, 3.6).split(' ');
      return `<ellipse fill="currentColor" fill-opacity=".28" cx="${x}" cy="${y}" rx="27" ry="12"/><path d="M${Number(x) - 15} ${Number(y) - 1}q3.500 -3.500 7 0t7 0M${Number(x) - 1} ${Number(y) + 5}q3.500 -3.500 7 0t7 0"/>`;
    }),
  },
  5: { name: 'Long room', svg: room(3, 11, 2.6, () => '') },
  7: {
    name: 'Room under water',
    svg: room(8, 7, 2.6, (at) => `<path fill="currentColor" fill-opacity=".28" d="M${at(0, 0, 1)}L${at(8, 0, 1)} ${at(8, 7, 1)} ${at(0, 7, 1)}z"/><path d="M${at(8, 0)}L${at(8, 0, 1)}M${at(8, 7)}L${at(8, 7, 1)}M${at(0, 7)}L${at(0, 7, 1)}"/><path d="${wave(at, 2, 2.5, 1)}${wave(at, 5.5, 3.2, 1)}${wave(at, 3, 6, 1)}"/>`),
  },
};

/** A lamp of the watch: with rays if it burns, and with a crack and no light if it is broken. */
export const lampDrawing = (burns: boolean): string => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 2.500v3M8.500 5.500h7"/>${
  burns ? '<path fill="currentColor" d="M8.500 8.500h7v8h-7z"/><path d="M4.500 8 2.500 6.500M19.500 8l2-1.500M4 13H1.500M20 13h2.500M5 18l-2 2M19 18l2 2"/>' : '<path d="M8.500 8.500h7v8h-7z"/><path d="m13.500 8.500-2.500 3 2.500 1.500-2.500 3.500"/>'}</svg>`;
