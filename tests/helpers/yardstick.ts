/** A plant or a stone in the wood below. */
interface Thing { x: number; y: number; kind: 'trunk' | 'stone' }
interface Spot { x: number; y: number }

const THINGS = { trunk: { r: 0.35, hides: true }, stone: { r: 0.45, hides: false } } as const;
const W = 64;
const EYE = { x: W / 2 + 0.7, y: W / 2 + 0.7 };
const FOLK = 21;

/** What `Yardstick.look` takes on the test machine while that has nothing else to do, in ms. See `docs/BUDGETS.md`. */
export const YARD_MS = 0.022;

/**
 * A fixed piece of work, to tell a slow machine from slow code. It is the same kind of work as finding out who can be seen: lines through a wood, step
 * by step, with a look at the ground and at what grows there each time. A machine that is slower at one is slower at the other by as much.
 *
 * It has a wood of its own and uses nothing of the game, so no change to the game can make it slower. That is all that it is good for, so
 * do not tidy it up or make it faster: every limit that is counted in it would then mean something else.
 */
export class Yardstick {
  private things: Thing[] = [];
  private at = new Int32Array(W * W).fill(-1);
  private height = new Uint8Array(W * W);
  private gone: Record<number, { back?: number }> = {};

  constructor() {
    let seed = 7;
    const rnd = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
    for (let tile = 0; tile < W * W; tile++) {
      this.height[tile] = 4 + Math.floor(rnd() * 3);
      if (rnd() < 0.09) {
        this.at[tile] = this.things.length;
        this.things.push({ x: (tile % W) + 0.2 + rnd() * 0.6, y: Math.floor(tile / W) + 0.2 + rnd() * 0.6, kind: rnd() < 0.7 ? 'trunk' : 'stone' });
      }
      if (rnd() < 0.01) this.gone[tile] = { back: 1 };
    }
  }

  /** Looks out for a ring of people who go round, three lines for each. Returns how many lines were clear, so that no compiler can leave the work out. */
  look(tick: number): number {
    let clear = 0;
    for (let n = 0; n < FOLK; n++) {
      const a = n * 0.3 + tick * 0.01;
      const [sx, sy] = [-Math.sin(a), Math.cos(a)];
      for (const side of [0, 1, -1]) {
        const from = { x: EYE.x + Math.cos(a) * 12 + sx * side * 0.3, y: EYE.y + Math.sin(a) * 12 + sy * side * 0.3 };
        if (this.clear(from, { x: EYE.x + sx * side * 0.15, y: EYE.y + sy * side * 0.15 })) clear++;
      }
    }
    return clear;
  }

  private thing(tile: number): Thing | null {
    const i = this.at[tile]!;
    return i < 0 || this.gone[tile]?.back !== undefined ? null : this.things[i]!;
  }

  private clear(from: Spot, to: Spot): boolean {
    const dx = to.x - from.x;
    const dy = to.y - from.y;
    const steps = Math.ceil(Math.hypot(dx, dy) / 0.4);
    const eye = this.height[Math.floor(from.y) * W + Math.floor(from.x)]! + 3;
    for (let i = 1; i < steps; i++) {
      const x = from.x + (dx * i) / steps;
      const y = from.y + (dy * i) / steps;
      const tile = Math.floor(y) * W + Math.floor(x);
      const thing = this.thing(tile);
      if (this.height[tile]! > eye) return false;
      if (thing && THINGS[thing.kind].hides && Math.hypot(x - thing.x, y - thing.y) < THINGS[thing.kind].r) return false;
    }
    return true;
  }
}

/** What some work costs a tick, in ms and in yards: how many times what the yardstick takes on the same machine at the same time. */
export interface Cost {
  mean: number;
  p99: number;
  yards: number;
  /** What the yardstick took, in ms. */
  yard: number;
  /** How many times slower than the test machine this one is just now. Never less than 1, so that a quick machine is given nothing. */
  slow: number;
}

/**
 * Measures some work beside the yardstick, tick by tick, so that whatever holds up the one holds up the other. All of it is done `runs` times, and for
 * both the shortest time of each tick counts: the one that other programs, the compiler and the garbage collector disturbed least.
 */
export function measureBeside(ticks: number, runs: number, start: () => { before: (tick: number) => void; work: () => void }): Cost {
  const yardstick = new Yardstick();
  const times = new Array<number>(ticks).fill(Infinity);
  const yards = new Array<number>(ticks).fill(Infinity);
  let clear = 0;
  for (let run = 0; run < runs; run++) {
    const { before, work } = start();
    for (let i = 0; i < ticks; i++) {
      before(i);
      const t = performance.now();
      work();
      const u = performance.now();
      clear += yardstick.look(i);
      const v = performance.now();
      times[i] = Math.min(times[i]!, u - t);
      yards[i] = Math.min(yards[i]!, v - u);
    }
  }
  if (!clear) throw new Error('the yardstick saw nothing');
  const mean = (all: number[]) => all.reduce((a, b) => a + b, 0) / ticks;
  const yard = mean(yards);
  return { mean: mean(times), p99: times.sort((a, b) => a - b)[Math.floor(ticks * 0.99)]!, yards: mean(times) / yard, yard, slow: Math.max(1, yard / YARD_MS) };
}
