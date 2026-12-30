import { PLAYER } from '../../src/data/tuning.ts';
import { isOpen } from '../../src/sim/systems/caves.ts';
import { sees } from '../../src/sim/systems/light.ts';
import { pickTarget } from '../../src/sim/systems/context.ts';
import type { Point } from '../../src/sim/path.ts';
import { canStand } from '../../src/sim/move.ts';
import { idleInput, type Input, type Kept } from '../../src/sim/types.ts';
import { heightAt } from '../../src/sim/world/area.ts';
import { Rng } from '../../src/sim/rng.ts';
import { captive } from './captive.ts';

export type Way = 'runs' | 'walks' | 'creeps' | 'stops' | 'freezes' | 'learns';

/** How far the thumb goes, before they know better. */
const TILT: Record<Way, number> = { runs: 1, walks: 0.8, creeps: 0.4, stops: 1, learns: 1, freezes: 1 };
const CREEP = 0.4;
/** Seconds for which they look at a room that they see for the first time. */
const LOOKS = [0.4, 1.2] as const;

/** `hits` are the blows that they took. */
export interface Ending { out: boolean; seconds: number; hits: number; hp: number }

/**
 * Somebody in the cell who plays with a plan as simple as that of a person: the door, the pack, the light. They know only the rooms that they have seen, and try the dark doorways one after another.
 *
 * `runs`, `walks` and `creeps` do nothing else. `stops` runs, stands still whenever one of the blind comes, and then runs on. The other two make one mistake: they run until the first one comes and creep from then on.
 * `freezes` stands still right there, `learns` creeps aside before that, as the game tells them. `slow` is how long they take to do something about what they see, in seconds.
 */
export function prisoner(way: Way, seed: number, { slow = 0.6, max = 180, log }: { slow?: number; max?: number; log?: (s: string) => void } = {}): Ending {
  const sim = captive({ seed });
  const p = sim.state.player;
  const a = sim.area;
  const door = a.nodes.find((n) => n.kind === 'cellDoor')!;
  const heap = a.cave!.heap!;
  const rng = Rng.seeded(seed * 7919);
  /** Nobody walks as if along a ruler: some ground they like less than other, for no reason that anyone could name. */
  const whim = new Map<number, number>();
  const taste = (tx: number, ty: number) => {
    const at = (ty >> 1) * a.w + (tx >> 1);
    if (!whim.has(at)) whim.set(at, rng.range(0, 3));
    return whim.get(at)!;
  };
  let hits = 0;
  let rooms = -1;
  let looking = 0;
  let plan: Point[] = [];
  let noticed = -1;
  let warned = false;
  let aside: { x: number; y: number } | null = null;
  let held = false;
  const steer = (x: number, y: number, tilt: number) => {
    const d = Math.hypot(x, y) || 1;
    return { x: (x / d) * tilt, y: (y / d) * tilt };
  };
  const hunting = () => sim.state.kept.filter((k) => k.area === p.area && ['hunt', 'strike', 'recover', 'evade'].includes(k.mode));
  /** Seen, and whoever sees one keeps clear of it. */
  const shun = (tx: number, ty: number) => taste(tx, ty) + sim.state.kept.reduce((n, k) => n + (k.area === p.area && sees(sim, k) ? Math.max(0, 3 - Math.hypot(k.x - tx - 0.5, k.y - ty - 0.5)) * 4 : 0), 0);
  /** Across the way that it comes, to where there is more room. */
  const away = (k: Kept): Point => {
    const ang = Math.atan2(p.y - k.y, p.x - k.x);
    const room = (side: number) => {
      let n = 0;
      for (; n < 12; n++) if (!canStand(sim, a, p.x + Math.cos(ang + side) * 0.3 * (n + 1), p.y + Math.sin(ang + side) * 0.3 * (n + 1), PLAYER.radius, heightAt(a, Math.floor(p.x), Math.floor(p.y)), 'player')) break;
      return n;
    };
    const side = [Math.PI / 2, -Math.PI / 2, Math.PI / 3, -Math.PI / 3].reduce((x, y) => (room(y) > room(x) ? y : x));
    return { x: Math.cos(ang + side), y: Math.sin(ang + side) };
  };
  const lit = (x: number, y: number) => isOpen(sim, x, y);
  let toward: Point | null = null;
  /** What they know of the way: the pack and the light once the room is lit in which they are, and until then the next dark doorway. */
  const where = (): Point => {
    if (!p.pack.length && lit(heap.x, heap.y)) return heap;
    if (p.pack.length && lit(a.spawn.x, a.spawn.y)) return a.spawn;
    const open = sim.state.caves.tidewell!.rooms;
    if (toward && (a.cave!.rooms[Math.floor(toward.y) * a.w + Math.floor(toward.x)]! & ~open)) return toward;
    const seen = new Set<number>();
    const next = [Math.floor(p.y) * a.w + Math.floor(p.x)];
    /** One place in each dark doorway, the nearest first. */
    const dark = new Map<number, Point>();
    for (const tile of next) {
      const bits = a.cave!.rooms[tile]!;
      const at = { x: (tile % a.w) + 0.5, y: Math.floor(tile / a.w) + 0.5 };
      if (bits & ~open) {
        if (!dark.has(bits)) dark.set(bits, at);
        continue;
      }
      for (const to of [tile - 1, tile + 1, tile - a.w, tile + a.w]) if (!seen.has(to) && a.cave!.rooms[to] && !a.solid[to] && !sim.nodeOn(a, to)) {
        seen.add(to);
        next.push(to);
      }
    }
    if (dark.size) return (toward = rng.pick([...dark.values()]));
    return p.pack.length ? a.spawn : heap;
  };
  for (let i = 0; i < max * 30; i++) {
    const input: Input = idleInput();
    const t = i / 30;
    const target = pickTarget(sim);
    // Nobody runs through a room that they have never seen without a look at it.
    if (sim.state.caves.tidewell!.rooms !== rooms) {
      rooms = sim.state.caves.tidewell!.rooms;
      looking = t + rng.range(...LOOKS);
    }
    const after = hunting();
    if (after.length && noticed < 0) noticed = t;
    if (!after.length) {
      noticed = -1;
      aside = null;
    }
    const knows = noticed >= 0 && t - noticed >= slow;
    if (knows) warned = true;
    let tilt = TILT[way];
    if ((way === 'learns' || way === 'freezes') && warned) tilt = CREEP;
    if (knows && (way === 'stops' || way === 'freezes')) tilt = 0;
    const goal = sim.nodeOn(a, door.tile) ? { x: door.x - 1, y: door.y } : where();
    if (knows && way === 'learns') {
      aside ??= away(after[0]!);
      // A metre and a half to the side is enough.
      if (t - noticed - slow < 1) input.move = steer(aside.x, aside.y, CREEP);
    } else if (target?.verb === 'force' || target?.verb === 'recover' || (target?.verb === 'enter' && goal === a.spawn)) {
      input.action = target.verb === 'force' || !held;
    } else if (t < looking) {
      // Looks about.
    } else if (tilt) {
      if (i % 6 === 0 || !plan.length) plan = sim.paths.find(a, p, goal, { who: 'player', cost: shun }) ?? [];
      while (plan.length > 1 && Math.hypot(plan[0]!.x - p.x, plan[0]!.y - p.y) < 0.4) plan.shift();
      const next = plan[0] ?? goal;
      input.move = steer(next.x - p.x, next.y - p.y, tilt);
    }
    held = input.action;
    sim.step(input);
    for (const e of sim.events) {
      if (e.type === 'playerHurt') hits++;
      if (log && ['keptHear', 'playerHurt', 'keptWindup', 'packBack', 'defeat'].includes(e.type)) log(`${t.toFixed(1)} ${e.type} at ${p.x.toFixed(1)},${p.y.toFixed(1)} hp ${p.hp.toFixed(0)} ${sim.state.kept.map((k) => `${k.mode} ${Math.hypot(k.x - p.x, k.y - p.y).toFixed(1)}`)}`);
    }
    if (p.defeated) return { out: false, seconds: t, hits, hp: 0 };
    if (!sim.area.cave) return { out: true, seconds: t, hits, hp: p.hp };
  }
  return { out: false, seconds: max, hits, hp: p.hp };
}

