import { NODES, type Harvest, type NodeKind } from '../../data/nodes.ts';
import { FISTS, ITEMS, type ItemId } from '../../data/items.ts';
import { COMBAT, HARVEST, PICKUP } from '../../data/tuning.ts';
import { angleDiff } from '../move.ts';
import type { Sim } from '../sim.ts';
import type { Drop, Kept } from '../types.ts';

export type Target =
  | { verb: 'attack'; x: number; y: number; foe: Kept }
  | { verb: 'pickup'; x: number; y: number; drop: Drop }
  | { verb: Harvest; x: number; y: number; node: number; kind: NodeKind };

/** Lower goes first. Leaves room for story, structures and building. */
const RANK = { attack: 0, story: 1, pickup: 2, open: 3, build: 4, harvest: 5 };

export function weaponStats(weapon: ItemId | null) {
  return weapon ? ITEMS[weapon].tool! : FISTS;
}

/** The single thing that the context button would do right now. The HUD, the sim and the bot all use this. */
export function pickTarget(sim: Sim): Target | null {
  const p = sim.state.player;
  let best: Target | null = null;
  let bestScore = Infinity;
  const offer = (t: Target, rank: number, d: number) => {
    // Facing something is worth up to a metre and a half, so turning toward a target selects it.
    const off = Math.abs(angleDiff(Math.atan2(t.y - p.y, t.x - p.x), p.facing)) / Math.PI;
    const score = rank * 100 + d + off * 1.5;
    if (score < bestScore) {
      bestScore = score;
      best = t;
    }
  };

  const reach = weaponStats(p.weapon).reach + COMBAT.aimSlack;
  for (const k of sim.state.kept) {
    if (k.area !== p.area || k.mode === 'down') continue;
    const d = Math.hypot(k.x - p.x, k.y - p.y);
    if (d < reach) offer({ verb: 'attack', x: k.x, y: k.y, foe: k }, RANK.attack, d);
  }
  for (const drop of sim.state.drops) {
    if (drop.area !== p.area || drop.delay > 0) continue;
    const d = Math.hypot(drop.x - p.x, drop.y - p.y);
    if (d < PICKUP.buttonRadius) offer({ verb: 'pickup', x: drop.x, y: drop.y, drop }, RANK.pickup, d);
  }
  const a = sim.area;
  const tx = Math.floor(p.x);
  const ty = Math.floor(p.y);
  for (let y = Math.max(0, ty - 2); y <= Math.min(a.h - 1, ty + 2); y++) {
    for (let x = Math.max(0, tx - 2); x <= Math.min(a.w - 1, tx + 2); x++) {
      const n = sim.nodeOn(a, y * a.w + x);
      if (!n) continue;
      const def = NODES[n.kind];
      const d = Math.hypot(n.x - p.x, n.y - p.y) - def.radius;
      if (d < HARVEST.reach) offer({ verb: def.harvest, x: n.x, y: n.y, node: n.tile, kind: n.kind }, def.harvest === 'open' ? RANK.open : RANK.harvest, d);
    }
  }
  return best;
}
