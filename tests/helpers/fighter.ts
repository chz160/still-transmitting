import { KEPT, type KeptType } from '../../src/data/enemies.ts';
import type { ItemId } from '../../src/data/items.ts';
import { newGame } from '../../src/sim/newGame.ts';
import { add } from '../../src/sim/pack.ts';
import { Rng } from '../../src/sim/rng.ts';
import type { Sim } from '../../src/sim/sim.ts';
import { spawnKept } from '../../src/sim/systems/kept.ts';
import { bind } from '../../src/sim/systems/keptGroup.ts';
import { fits } from '../../src/sim/systems/keptMove.ts';
import { idleInput, type Input, type Kept } from '../../src/sim/types.ts';

/** Someone who plays like a person who has learnt the rules: slow to react, one thumb at a time, and never sure. */
export function fighter(seed: number, { react = 0.3 as number, slips = 0.1 as number } = {}): (sim: Sim) => Partial<Input> {
  const r = Rng.seeded(seed + 1000);
  /** For each raised arm: when this player notices it, in seconds after it went up. Infinity for one that goes unnoticed. */
  const notices = new Map<string, number>();
  return (sim) => {
    const p = sim.state.player;
    const near = sim.state.kept.filter((k) => k.mode !== 'down').map((k) => ({ k, d: Math.hypot(k.x - p.x, k.y - p.y) || 0.01 })).sort((a, b) => a.d - b.d);
    const raised = near.filter(({ k, d }) => (k.mode === 'strike' || k.mode === 'sweep') && !k.prey && d < 3.6).sort((a, b) => b.k.t - a.k.t);
    for (const { k, d } of raised) {
      const key = `${k.id}/${Math.round(sim.state.tick - k.t * 30)}`;
      if (!notices.has(key)) notices.set(key, r.chance(slips) ? Infinity : react * r.range(0.8, 1.4));
      if (k.t < notices.get(key)!) continue;
      const ux = (k.x - p.x) / d;
      const uy = (k.y - p.y) / d;
      // To the side with fewer of them.
      const crowd = (s: number) => near.filter((o) => Math.hypot(o.k.x - (p.x - uy * s * 3), o.k.y - (p.y + ux * s * 3)) < 2.2).length;
      const s = crowd(1) <= crowd(-1) ? 1 : -1;
      // Late enough for the blow to miss, but not at the last moment.
      return { move: { x: -uy * s, y: ux * s }, dodge: p.dodgeCd <= 0 };
    }
    const open = near.find(({ k, d }) => (k.mode === 'recover' || k.mode === 'stagger') && d < 3.4) ?? near.find(({ d }) => d < 2.1);
    if (open && !raised.length) {
      const { k, d } = open;
      return { move: { x: ((k.x - p.x) / d) * (d > 1.6 ? 0.8 : 0), y: ((k.y - p.y) / d) * (d > 1.6 ? 0.8 : 0) }, action: d < 2.7 };
    }
    // Turns to the one that is coming, or else to the nearest.
    const to = near.find(({ k }) => k.mode === 'charge' || k.mode === 'hunt') ?? near[0];
    if (!to || to.d > 9) return {};
    const turn = Math.abs(Math.atan2(Math.sin(Math.atan2(to.k.y - p.y, to.k.x - p.x) - p.facing), Math.cos(Math.atan2(to.k.y - p.y, to.k.x - p.x) - p.facing)));
    return turn > 0.5 ? { move: { x: ((to.k.x - p.x) / to.d) * 0.4, y: ((to.k.y - p.y) / to.d) * 0.4 } } : {};
  };
}

export interface Bout {
  sim: Sim;
  won: boolean;
  seconds: number;
  lost: number;
  /** Tick and thrower of every blow that came down. */
  blows: { tick: number; id: number; hit: boolean; windup: number }[];
  charges: number;
  fakes: number;
  /** The most that attacked at once. */
  attackers: number;
}

/** A group walks up in the open around the spawn and fights until one side has had enough. */
export function bout(seed: number, types: KeptType[], play: (sim: Sim) => Partial<Input>, { weapon = 'stoneAxe' as ItemId | null, raid = false, max = 150, each = (_: Sim) => {} } = {}): Bout {
  const sim = newGame({ seed, peaceful: true });
  const p = sim.state.player;
  const r = Rng.seeded(seed + 5);
  if (weapon) add(p.pack, 14, weapon, 1);
  p.weapon = weapon;
  const from = r.range(-Math.PI, 0);
  const foes = types.map((type) => {
    for (;;) {
      const a = from + r.range(-0.6, 0.6);
      const d = r.range(7, 10);
      const at = { x: p.x + Math.cos(a) * d, y: p.y + Math.sin(a) * d };
      if (!fits(sim, sim.area, at, KEPT[type].radius) || !sim.paths.find(sim.area, at, p)) continue;
      return Object.assign(spawnKept(sim, type, at.x, at.y), { bold: 99, until: 0 } as Partial<Kept>);
    }
  });
  if (foes.length > 1) bind(sim, foes, raid);
  const out: Bout = { sim, won: false, seconds: 0, lost: 0, blows: [], charges: 0, fakes: 0, attackers: 0 };
  const raisedAt = new Map<number, number>();
  const fake = new Map<number, boolean>();
  let hp = p.hp;
  for (let i = 0; i < max * 30; i++) {
    sim.step({ ...idleInput(), ...play(sim) });
    each(sim);
    out.lost += Math.max(0, hp - p.hp);
    hp = p.hp;
    for (const e of sim.events) {
      if (e.type === 'keptWindup') raisedAt.set(e.id, sim.state.tick);
      if (e.type === 'keptStrike') out.blows.push({ tick: sim.state.tick, id: e.id, hit: e.hit, windup: (sim.state.tick - raisedAt.get(e.id)!) / 30 });
      if (e.type === 'keptCharge') {
        out.charges++;
        const k = sim.state.kept.find((o) => o.id === e.id)!;
        fake.set(e.id, k.feint);
        if (k.feint) out.fakes++;
      }
    }
    out.attackers = Math.max(out.attackers, sim.state.kept.filter((k) => ['charge', 'strike', 'sweep', 'hunt'].includes(k.mode)).length);
    out.seconds = i / 30;
    if (p.defeated) break;
    if (sim.state.kept.every((k) => k.mode === 'flee' || k.mode === 'down')) {
      out.won = true;
      break;
    }
  }
  return out;
}
