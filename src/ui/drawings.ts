import type { LeverId } from '../data/puzzles.ts';

/** The line drawings of the screens of the expedition, and of what the journal keeps of them. Rooms seen from the same corner as in the game, with the two walls at the back. */

/** The middle of the back corner, and how wide and high one tile is, in the units of a drawing that is 150 by 88. */
const AT = { x: 75, y: 30 };
const TILE = { x: 7.4, y: 3.7, up: 7 };

type At = (x: number, y: number, up?: number) => string;

/** A drawing of something so many tiles wide and deep. */
function sketch(w: number, d: number, lines: (at: At) => string): string {
  // The middle of the floor goes into the middle of the drawing.
  const [midX, midY] = [((w - d) / 2) * TILE.x, ((w + d) / 2) * TILE.y];
  const at: At = (x, y, up = 0) => `${(AT.x + (x - y) * TILE.x - midX).toFixed(1)} ${(AT.y + 24 + (x + y) * TILE.y - midY - up * TILE.up).toFixed(1)}`;
  return `<svg viewBox="0 0 150 88" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${lines(at)}</svg>`;
}

/** A room. What is in it is drawn between the floor and the walls. */
const room = (w: number, d: number, high: number, inside: (at: At) => string): string => sketch(w, d, (at) =>
  `<path d="M${at(0, d)}L${at(w, d)} ${at(w, 0)}"/><path d="M${at(0, d)}V${at(0, d, high).split(' ')[1]!}L${at(0, 0, high)} ${at(w, 0, high)}V${at(w, 0).split(' ')[1]!}M${at(0, 0, high)}L${at(0, 0)}M${at(0, d)}L${at(0, 0)} ${at(w, 0)}"/>${inside(at)}`);

/** A way through, open at both ends, where its walls turn off to the sides for so many tiles. */
const passage = (w: number, d: number, high: number, turn: number): string => sketch(w, d, (at) =>
  `<path d="M${at(w + turn, d)}L${at(w, d)} ${at(w, 0)} ${at(w + turn, 0)}"/><path d="M${at(-turn, d)}L${at(0, d)} ${at(0, 0)}V${at(0, 0, high).split(' ')[1]!}M${at(-turn, 0, high)}L${at(0, 0, high)} ${at(0, d, high)} ${at(-turn, d, high)}M${at(0, d)}V${at(0, d, high).split(' ')[1]!}"/>`);

const wave = (at: At, x: number, y: number, up: number) => `M${at(x, y, up)}q3.500 -4 7 0t7 0t7 0`;

/** By the digit of the room in the plan of the Tidewell (`ROUND.rooms`). `name` is for whoever has the page read to them. */
export const ROOM_DRAWINGS: Record<number, { name: string; svg: string }> = {
  2: {
    name: 'Room with a pool',
    svg: room(8, 7, 2.6, (at) => {
      const [x, y] = at(4, 3.6).split(' ');
      return `<ellipse fill="currentColor" fill-opacity=".28" cx="${x}" cy="${y}" rx="27" ry="12"/><path d="M${Number(x) - 15} ${Number(y) - 1}q3.500 -3.500 7 0t7 0M${Number(x) - 1} ${Number(y) + 5}q3.500 -3.500 7 0t7 0"/>`;
    }),
  },
  5: { name: 'Long room', svg: passage(2, 12, 2.2, 1.5) },
  7: {
    name: 'Room under water',
    svg: room(8, 7, 2.6, (at) => `<path fill="currentColor" fill-opacity=".28" d="M${at(0, 0, 1)}L${at(8, 0, 1)} ${at(8, 7, 1)} ${at(0, 7, 1)}z"/><path d="M${at(8, 0)}L${at(8, 0, 1)}M${at(8, 7)}L${at(8, 7, 1)}M${at(0, 7)}L${at(0, 7, 1)}"/><path d="${wave(at, 2, 2.5, 1)}${wave(at, 5.5, 3.2, 1)}${wave(at, 3, 6, 1)}"/>`),
  },
};

/** A lamp of the watch: with rays if it burns, and with a crack and no light if it is broken. */
export const lampDrawing = (burns: boolean): string => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 2.500v3M8.500 5.500h7"/>${
  burns ? '<path fill="currentColor" d="M8.500 8.500h7v8h-7z"/><path d="M4.500 8 2.500 6.500M19.500 8l2-1.500M4 13H1.500M20 13h2.500M5 18l-2 2M19 18l2 2"/>' : '<path d="M8.500 8.500h7v8h-7z"/><path d="m13.500 8.500-2.500 3 2.500 1.500-2.500 3.500"/>'}</svg>`;

/** Long and short, as bars, in the order in which they came. A dotted one is a place that is still empty. */
export const strokesDrawing = (strokes: readonly (boolean | null)[]): string =>
  `<div class="strokes" role="img" aria-label="${strokes.map((l) => (l === null ? 'nothing yet' : l ? 'long' : 'short')).join(', ')}">${strokes.map((l) => `<span><i class="${l === null ? 'still' : l ? 'dah' : 'dit'}"></i></span>`).join('')}</div>`;

/** Somebody has scratched it into the lid with a nail. */
export const LID_DRAWING = `<svg viewBox="0 0 220 120" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
  <path d="M28 114 40 26M108 114 96 26M56 104 60 32M80 104 76 32M34 72h68M31 92l64-40M105 92 41 52M30 26h76M36 18h64M36 18l-6 8M100 18l6 8"/>
  <path d="M68 18V2l22 6-22 6"/>
  <path d="M104 114 92 30M118 114 104 30M116 104h-13M114 92h-13M112 80h-13M110 68h-13M108 56H96M107 44H95"/>
  <path d="M138 62h12m-5-5 6 5-6 5"/>
  ${[0, 1, 2].map((k) => `<path d="M${162 + k * 20} 44h13v36h-13zM${168.5 + k * 20} 52v9M${165.5 + k * 20} 71h6"/>`).join('')}
</svg>`;

/** What hangs on each lever of the board in the Sump, as the thing itself looks. */
const hangs = (d: string) => `<svg viewBox="0 0 36 30" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const PUMP_DRAWING = hangs('<path d="M10 27V16h13v11M6 27h24M23 22h7v5M16.500 16v-5"/><ellipse cx="16.500" cy="7.500" rx="10" ry="3.800"/><path d="M6.500 7.500h20M13 4l7 7"/>');
export const LEVER_DRAWINGS: Record<LeverId, string> = {
  lamps: hangs('<path d="M18 2v4M13.500 6h9M14 10h8v9h-8z" /><path fill="currentColor" d="M15.500 11.500h5v6h-5z"/><path d="M8.500 9.500 6 8M27.500 9.500 30 8M8 15H5M28 15h3M9.500 21l-2 2.500M26.500 21l2 2.500"/>'),
  heater: hangs('<path d="M5 9h26v14H5zM9 23v4M27 23v4M9.500 13h17M9.500 16h17M9.500 19h17"/><path d="M13 5.500c-1.500-1.500 1.500-2.500 0-4M23 5.500c-1.500-1.500 1.500-2.500 0-4"/>'),
  pumpA: PUMP_DRAWING,
  pumpB: PUMP_DRAWING,
  mast: hangs('<path d="M18 2v5M13 28 18 7l5 21M15.800 16.500h4.400M14.300 22.500h7.400M14.300 22.500l5.900-6M21.700 22.500l-5.900-6"/><path fill="currentColor" d="M18 1.500a2 2 0 1 1 0 4 2 2 0 0 1 0-4z"/><path d="M11 28h14"/>'),
};
