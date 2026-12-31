import { SITES } from '../../src/data/island.ts';
import { TIME } from '../../src/data/light.ts';
import { NODES } from '../../src/data/nodes.ts';
import { TICK_RATE } from '../../src/data/tuning.ts';
import { newGame } from '../../src/sim/newGame.ts';
import type { Point } from '../../src/sim/path.ts';
import type { Sim } from '../../src/sim/sim.ts';
import { pickTarget } from '../../src/sim/systems/context.ts';
import { dayNumber, dayTime, phase } from '../../src/sim/systems/time.ts';
import type { Stage } from '../../src/data/attention.ts';
import { idleInput, type Input } from '../../src/sim/types.ts';
import { raise, settle, shelf } from './build.ts';
import { fighter } from './fighter.ts';

/** What somebody does with their days. */
export interface Habits {
  /** Trees and rocks that they take down in a day. */
  fells: number;
  /** Fires that burn all night in the base. */
  fires: number;
  /** Whether they go for whoever comes, and for those who are down. Otherwise they walk away from them. */
  fights: boolean;
}

const WORK: ReadonlySet<string> = new Set(['chop', 'mine']);

export const QUIET: Habits = { fells: 3, fires: 0, fights: false };
export const LOUD: Habits = { fells: 16, fires: 3, fights: true };

export interface Life {
  raids: number[];
  /** The stage from each dusk on. */
  nights: Stage[];
  /** The value at each dusk. */
  values: number[];
  felled: number;
}

/**
 * Lives for some days in a base on the island, and only sends `Input`: walks to trees, holds the button, fights. They cannot die and never tire,
 * because this is about what they do and not about whether they are good at it. A blow of the raiders is felt by the base.
 */
export function live(seed: number, habits: Habits, days = 6, each: (sim: Sim) => void = () => {}): Life {
  const sim = newGame({ seed, area: 'island' });
  const site = SITES[seed % SITES.length]!;
  settle(sim, site);
  const { x: hx, y: hy } = sim.home!;
  const inside = shelf(site).filter((t) => !t.edge && sim.paths.open(sim.area, t.x, t.y)).sort((p, q) => Math.hypot(p.x - hx, p.y - hy) - Math.hypot(q.x - hx, q.y - hy));
  for (const t of inside) if (sim.state.structures.filter((s) => s.kind === 'campfire').length < 3 && !sim.base.at(sim.area, t.y * sim.area.w + t.x)) try { raise(sim, 'campfire', t.x, t.y); } catch { /* no room */ }
  const p = sim.state.player;
  const free = inside.find((t) => sim.paths.open(sim.area, t.x, t.y))!;
  const bed = { x: free.x + 0.5, y: free.y + 0.5 };
  Object.assign(p, { ...bed, prevX: bed.x, prevY: bed.y, pack: [{ item: 'stoneAxe', n: 1 }, { item: 'stonePick', n: 1 }], weapon: 'stoneAxe' });
  const swings = fighter(seed);
  const out: Life = { raids: [], nights: [], values: [], felled: 0 };
  const passed = new Set<number>();
  let route: Point[] = [];
  let goal: { x: number; y: number; tile: number } | null = null;
  let today = 0;
  let turned = sim.state.attention.turned;
  let since = 0;
  let dark: boolean | null = null;

  const toward = (to: Point): Partial<Input> => {
    while (route.length && Math.hypot(route[0]!.x - p.x, route[0]!.y - p.y) < 0.3) route.shift();
    const at = route[0] ?? to;
    const d = Math.hypot(at.x - p.x, at.y - p.y) || 1;
    return { move: { x: ((at.x - p.x) / d) * 0.8, y: ((at.y - p.y) / d) * 0.8 } };
  };
  const choose = (): Partial<Input> => {
    const foe = sim.state.kept.find((k) => k.area === p.area && !k.dead && Math.hypot(k.x - p.x, k.y - p.y) < 5);
    if (habits.fights && foe) {
      if (foe.mode === 'down' && Math.hypot(foe.x - p.x, foe.y - p.y) > 1.2) return { move: { x: (foe.x - p.x) / 4, y: (foe.y - p.y) / 4 } };
      return foe.mode === 'down' ? { action: true, move: { x: (foe.x - p.x) * 0.2, y: (foe.y - p.y) * 0.2 } } : swings(sim);
    }
    if (dayTime(sim) < TIME.duskStarts - 20 && today < habits.fells) {
      if (goal && !sim.nodeOn(sim.area, goal.tile)) {
        today++;
        out.felled++;
        goal = null;
      }
      if (!goal || since > 60 * 30) {
        if (goal) passed.add(goal.tile);
        since = 0;
        goal = null;
        const near = sim.area.nodes.filter((n) => WORK.has(NODES[n.kind].harvest) && !passed.has(n.tile) && Math.hypot(n.x - p.x, n.y - p.y) < 40 && Math.hypot(n.x - hx, n.y - hy) < 45 && sim.nodeOn(sim.area, n.tile));
        near.sort((m, n) => Math.hypot(m.x - p.x, m.y - p.y) - Math.hypot(n.x - p.x, n.y - p.y));
        for (const n of near.slice(0, 6)) {
          const way = sim.paths.find(sim.area, p, n, { near: 1, who: 'player' });
          if (!way) {
            passed.add(n.tile);
            continue;
          }
          goal = n;
          route = way;
          break;
        }
      }
      if (!goal) return {};
      since++;
      const t = pickTarget(sim);
      if (t && 'node' in t && t.node === goal.tile && !t.obstacle) return { action: true };
      return toward(goal);
    }
    goal = null;
    if (Math.hypot(p.x - bed.x, p.y - bed.y) < 1) return {};
    if (since++ % 60 === 0) route = sim.paths.find(sim.area, p, bed, { who: 'player' }) ?? [];
    return toward(bed);
  };

  while (dayNumber(sim) <= days) {
    Object.assign(p, { hp: 100, food: 100, water: 100, stamina: 100 });
    for (const n of Object.keys(p.needs) as (keyof typeof p.needs)[]) p.needs[n] = 100;
    p.pack.length = Math.min(p.pack.length, 2);
    for (const s of p.pack) delete s.wear;
    const night = phase(sim) === 'night';
    if (night !== dark) {
      dark = night;
      let lit = 0;
      for (const s of sim.state.structures) if (s.kind === 'campfire') s.burns = night && lit++ < habits.fires ? sim.state.tick + TIME.day * TICK_RATE : 0;
      // Lit by hand, so the game has to be told, or nobody sees that they burn.
      sim.base.refresh();
    }
    sim.step({ ...idleInput(), ...choose() });
    each(sim);
    if (sim.events.some((e) => e.type === 'raid')) out.raids.push(dayNumber(sim));
    const a = sim.state.attention;
    if (a.turned === turned) continue;
    turned = a.turned;
    if (turned % 2) {
      out.nights.push(a.stage);
      out.values.push(a.value);
    } else today = 0;
  }
  return out;
}
