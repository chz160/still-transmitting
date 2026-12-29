/** Half the size of a mark that a name must not cover, in CSS px. */
const MARK = 11;
/** The least room between two names beside each other, so that they do not read as one, and between one and the edge of the map. */
const APART = 16;
const EDGE = 4;
/** A name is tried at every so many CSS px around the middle of its region, up to so many steps away. */
const STEP = 6;
const [STEPS_X, STEPS_Y] = [20, 15];
/** What is as bad as being so many CSS px farther from the middle: having it on another region, and taking a second line. */
const ELSEWHERE = 200;
const SECOND_LINE = 60;

export interface Point {
  x: number;
  y: number;
}

/** Half the size of what is written, in CSS px. */
interface Shape {
  halfW: number;
  halfH: number;
}

export interface Name {
  /** In one line and, if it has more than one word, in two. */
  shapes: readonly Shape[];
  /** The middle of what it is about. */
  mid: Point;
  /** Whether a point on the map belongs to that. In the sea it belongs to the land behind it. */
  owns(x: number, y: number): boolean;
}

/** Where the middle of a name goes, and which of its shapes. */
export interface Spot extends Point, Shape {
  shape: number;
  cost: number;
}

const clash = (p: Spot, q: Spot) => Math.abs(p.x - q.x) < p.halfW + q.halfW + APART && Math.abs(p.y - q.y) < p.halfH + q.halfH + 2;

/** Every order in which so many things can be taken, beginning with the one that they are in. */
function* orders(rest: readonly number[]): Generator<number[]> {
  if (!rest.length) yield [];
  for (const i of rest) for (const more of orders(rest.filter((j) => j !== i))) yield [i, ...more];
}

/** Where a name can be read without covering a mark, the best place first. */
function spots({ shapes, mid, owns }: Name, marks: readonly Point[], w: number, h: number, anywhere = false): Spot[] {
  const out: Spot[] = [];
  shapes.forEach(({ halfW, halfH }, shape) => {
    for (let i = -STEPS_X; i <= STEPS_X; i++) {
      for (let j = -STEPS_Y; j <= STEPS_Y; j++) {
        const x = Math.min(w - halfW - EDGE, Math.max(halfW + EDGE, mid.x + i * STEP));
        const y = Math.min(h - halfH - EDGE, Math.max(halfH + EDGE, mid.y + j * STEP));
        if (marks.some((m) => Math.abs(m.x - x) < halfW + MARK && Math.abs(m.y - y) < halfH + MARK)) continue;
        // One that hardly reaches there would be read as the name of something else, which is worse than none.
        const at = [0, -halfW / 2, halfW / 2].map((dx) => owns(x + dx, y));
        if (!anywhere && !at.includes(true)) continue;
        out.push({ x, y, halfW, halfH, shape, cost: Math.hypot(x - mid.x, y - mid.y) + (at[0] ? 0 : ELSEWHERE) + shape * SECOND_LINE });
      }
    }
  });
  return out.sort((a, b) => a.cost - b.cost);
}

/**
 * Where each name goes: as near to the middle of its region as it can be read, and null for those that find no room. Each takes the best place that is left, so
 * the first ones may push out the others. If that happens, every other order is tried too: the one that places the most is best, and then the one that puts
 * them nearest. `must` is the name that is not to be left out, even if it has to stand at another region.
 */
export function placeNames(names: readonly Name[], marks: readonly Point[], w: number, h: number, must = -1): (Spot | null)[] {
  const free = names.map((name, i) => {
    const right = spots(name, marks, w, h);
    return right.length || i !== must ? right : spots(name, marks, w, h, true);
  });
  let best: (Spot | null)[] = names.map(() => null);
  let score = [-1, 0, 0];
  for (const order of orders(names.map((_, i) => i))) {
    const put: (Spot | null)[] = names.map(() => null);
    for (const i of order) put[i] = free[i]!.find((p) => !put.some((q) => q && clash(p, q))) ?? null;
    const placed = put.filter((p) => p !== null);
    const now = [must < 0 || put[must] ? 1 : 0, placed.length, -placed.reduce((sum, p) => sum + p.cost, 0)];
    const first = score[0]! < 0;
    const at = now.findIndex((v, i) => v !== score[i]);
    if (at >= 0 && now[at]! > score[at]!) [best, score] = [put, now];
    if (first && placed.length === names.length) break;
  }
  return best;
}
