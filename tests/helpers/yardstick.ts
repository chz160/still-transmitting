import { DAY, heightOn, KINDS, LAMPS, lineOpen, LOOK, REACH, Wood, type Spot } from './yardWood.ts';

/** What `Yardstick.look` takes on the test machine while that has nothing else to do, in ms. See `docs/BUDGETS.md`. */
export const YARD_MS = 0.04;

interface Folk extends Spot { prevX: number; prevY: number }
interface Trail { hidden: number; since: number; tile: number }

const FOLK = 7;

const has = (pack: { item: string }[], item: string) => pack.some((s) => s.item === item);
const inHand = (wood: Wood) => (has(wood.state.player.pack, 'lantern') ? 'lantern' : wood.state.player.weapon === 'torch' ? 'torch' : 'bare');

function dark(wood: Wood): number {
  if (wood.area.cave) return 1;
  const t = ((wood.state.tick + 1200) % (DAY.length * 30)) / 30;
  const k = t < DAY.dawnEnds ? 1 - t / DAY.dawnEnds : Math.max(0, Math.min(1, (t - DAY.duskStarts) / (DAY.nightStarts - DAY.duskStarts)));
  return k * k * (3 - 2 * k);
}

function near(wood: Wood, at: Spot): boolean {
  const p = wood.state.player;
  if (wood.area.cave) return false;
  const d = Math.hypot(at.x - p.x, at.y - p.y);
  if (wood.clearFor < LOOK.day && d >= wood.clearFor) return false;
  return d < wood.clearFor * (LAMPS[inHand(wood)]!.radius / wood.clearFor) ** dark(wood) || wood.state.lamps.some((l) => Math.hypot(l.x - at.x, l.y - at.y) < LAMPS[l.kind]!.radius);
}

function uncovered(wood: Wood, at: Spot): boolean {
  const p = wood.state.player;
  const d = Math.hypot(at.x - p.x, at.y - p.y);
  if (d < 0.5) return true;
  const [sx, sy] = [-(at.y - p.y) / d, (at.x - p.x) / d];
  const height = (q: Spot) => heightOn(wood.area, Math.floor(q.x), Math.floor(q.y));
  for (const side of [0, 1, -1]) {
    const eye = { x: p.x + sx * side * LOOK.lean, y: p.y + sy * side * LOOK.lean };
    const body = { x: at.x + sx * side * LOOK.shoulder, y: at.y + sy * side * LOOK.shoulder };
    const [from, to] = height(eye) > height(body) ? [eye, body] : [body, eye];
    if (lineOpen(wood, wood.area, from, to, 'sight')) return true;
  }
  return false;
}

const seen = (wood: Wood, at: Spot): boolean => near(wood, at) && uncovered(wood, at);

/**
 * A fixed piece of work, to tell a slow machine from slow code. It is what finding out who can be seen was when it was made (#114), in a wood of its own: for each of a
 * raid what it brushes against, and three times whether it is seen. A machine, a processor or a compiler that makes the one slower makes the other slower by as much.
 *
 * It uses nothing of the game, so no change to the game can make it slower. That is all that it is good for, so do not tidy it up, make it
 * faster or let it follow the game: every limit that is counted in it would then mean something else.
 */
export class Yardstick {
  private wood = new Wood();
  private folk: Folk[] = Array.from({ length: FOLK }, () => ({ x: 0, y: 0, prevX: 0, prevY: 0 }));
  private trails = new WeakMap<Folk, Trail>();

  /** Looks out for a ring of people who go round. Returns how often one was seen or touched something, so that no compiler can leave the work out. */
  look(tick: number): number {
    const { wood } = this;
    const p = wood.state.player;
    this.folk.forEach((f, n) => {
      const a = n * 0.9 + tick * 0.01;
      Object.assign(f, { prevX: f.x, prevY: f.y, x: p.x + Math.cos(a) * 13, y: p.y + Math.sin(a) * 13 });
    });
    let count = 0;
    for (const f of this.folk) {
      let trail = this.trails.get(f);
      if (!trail) this.trails.set(f, (trail = { hidden: 0, since: 99, tile: -1 }));
      trail.since += 1 / 30;
      if (Math.hypot(f.x - f.prevX, f.y - f.prevY) > LOOK.moves / 30) count += this.touch(f, trail);
      if (seen(wood, f)) trail.hidden = 0;
      else trail.hidden += 1 / 30;
    }
    for (let frame = 0; frame < 2; frame++) for (const f of this.folk) if (seen(wood, f)) count++;
    return count;
  }

  private touch(f: Folk, trail: Trail): number {
    const a = this.wood.area;
    const tx = Math.floor(f.x);
    const ty = Math.floor(f.y);
    let touched = 0;
    for (let y = Math.max(0, ty - 1); y <= Math.min(a.h - 1, ty + 1); y++) {
      for (let x = Math.max(0, tx - 1); x <= Math.min(a.w - 1, tx + 1); x++) {
        const n = this.wood.thingOn(a, y * a.w + x);
        const reach = n && KINDS[n.kind] && REACH[n.kind];
        if (!reach || Math.hypot(n.x - f.x, n.y - f.y) > reach) continue;
        trail.since = 0;
        trail.tile = n.tile;
        touched++;
      }
    }
    return touched;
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
