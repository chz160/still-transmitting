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

/** A rifle that stands on its butt, with its top at the top of the drawing. What was steel is rust, in flakes, and the wood has gone grey. */
const RIFLE = `<path fill="#6e5a48" d="M-7 126 -5 84h11l3 42z"/><path fill="#54443a" d="M2 126 3 84h3l3 42z"/><path fill="#a85428" d="M-4 90v-26h9v26zM-2 64V4h5v60z"/><path fill="#7c3517" d="M1.500 64V4H3v60zM5 82h6v-7H9v4H5z"/><path fill="#d17a3c" d="M-2 12h3v7h-3zM-2 33h2v9h-2zM-1 52h3v5h-3zM-4 69h4v6h-4zM0 80h4v5H0z"/><path fill="#4b2413" d="M1 24h2v5H1zM-2 46h2v4h-2zM1 72h4v4H1z"/>`;

/** The open safe from the front. With `all` the one thing in it that somebody has looked after is there as well, as bright as nothing around it. */
export const safeDrawing = (all: boolean): string => `<svg viewBox="54 0 256 180" stroke-linejoin="round" aria-hidden="true">
  <path fill="#3f5a4d" d="M58 4h184v172H58z"/><path fill="#557565" d="M58 4h184v6H58z"/><path fill="#0b0f0e" d="M68 14h164v152H68z"/><path fill="#1c2421" d="M68 158h164v8H68zM68 14h5v144h-5z"/>
  <path fill="#35493f" d="m242 4 64 10v156l-64 6z"/><path fill="#47604f" d="m242 4 64 10v5L242 10z"/><path fill="#26352d" d="m249 16 50 8v138l-50 6z"/>
  <path fill="#d8d2b8" d="m257 44 32 4v52l-32 1z"/><path stroke="#4a4638" stroke-width="3" d="m262 55 21 2.500M262 65l15 1.500M262 75l21 1M262 85h13"/>
  <path fill="#2f3b36" d="M73 44h159v6H73z"/>
  <g transform="translate(92 30)">${RIFLE}</g><g transform="translate(122 30)">${RIFLE}</g>
  <g transform="translate(153 44) rotate(6)"><path fill="#a85428" d="M-2 113V2h5v111z"/><path fill="#7c3517" d="M1.500 113V2H3v111z"/><path fill="#d17a3c" d="M-2 16h3v8h-3zM-1 44h3v8h-3zM-2 72h3v6h-3z"/></g>
  <g transform="translate(118 151) rotate(-86)"><path fill="#6e5a48" d="M-6 46-4 8H7l3 38z"/><path fill="#a85428" d="M-3 8V-6h8V8z"/></g><path fill="#a85428" d="M170 156h9v4h-9zM183 153h5v5h-5zM74 155h7v4h-7z"/>
  ${all ? `<path fill="#8c8450" d="m180 158 6-74 42-4v78z"/><path fill="#a59c63" d="m186 84 13-2-5 76h-14zM214 81l14-1v30z"/><path fill="#6c6539" d="m199 82 4 76h-9z"/>
  <path fill="#1d1a17" d="M200 154v-34h12v34l-3 3h-6z"/><path fill="#c9a55c" d="M204 126h4v4h-4zM204 143h4v4h-4z"/><path fill="#8d9a9b" d="M198 116h16v5h-16z"/><path fill="#eef5f4" d="M200 116V34l5-8c8 8 11 20 11 34l-3 56z"/><path fill="#b9c8c9" d="M200 116V34l5-8v90z"/><path fill="#fff" d="M208 40h2v40h-2z"/>` : `<path fill="#8c8450" d="m182 158 8-10 20 3 18-4v11z"/><path fill="#a59c63" d="m190 148 20 3-8 7h-14z"/>`}
</svg>`;
