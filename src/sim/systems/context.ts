import { FISTS, ITEMS, WEAPON_IDS, type ItemId } from '../../data/items.ts';
import { NODES, type Harvest, type NodeKind } from '../../data/nodes.ts';
import { COMBAT, HARVEST, PICKUP, TARGET } from '../../data/tuning.ts';
import { angleDiff } from '../move.ts';
import { fits, has, packSize } from '../pack.ts';
import type { Sim } from '../sim.ts';
import type { Aim, Drop, Kept, Obstacle, Player } from '../types.ts';
import { G, heightAt, type Area } from '../world/area.ts';
import { canHit } from './keptMove.ts';

interface Common {
  x: number;
  y: number;
  /** Set when a press would only say why this cannot be done. */
  obstacle?: Obstacle;
}
export type Target = Common &
  ({ verb: 'attack'; foe: Kept } | { verb: 'pickup'; drop: Drop } | { verb: Harvest; node: number; kind: NodeKind });

/**
 * Lower goes first (GAME_DESIGN section 4). `job` is work already begun: only a threat interrupts it. Story and building have their place
 * here before they exist. `landing` is a loose item that cannot be taken for another moment: it holds the button, or a thumb that stays down
 * after a tree falls would be on the next tree before the wood is there. Things that cannot be done come last.
 * `finish` is a Kept that is down but alive. It comes after `landing`, so a thumb held down in a fight never does that by accident.
 */
const RANK = { attack: 0, job: 1, story: 2, pickup: 3, landing: 4, finish: 4.5, open: 5, build: 6, harvest: 7, obstacle: 8 };

/** Offers something at a distance from the player. `past` is how far out of reach it is, or below 0 when it is within reach. */
type Offer = (rank: number, dist: number, past: number, target: Target) => void;

/** Everything that the button can be for. A new kind of target (structure, water, fire, door, companion) is one more function in this list. */
const SOURCES: ((sim: Sim, offer: Offer) => void)[] = [threats, looseItems, nodes];

export function weaponStats(weapon: ItemId | null) {
  return weapon ? ITEMS[weapon].tool! : FISTS;
}

/** What a blow would be struck with now. A bow without arrows is only a pair of fists. */
export function readyWeapon(p: Player): ItemId | null {
  return p.weapon === 'bow' && !has(p.pack, 'arrow') ? null : p.weapon;
}

/** The best tool in the pack for a job. Never has to be picked by hand. */
export function bestTool(p: Player, job: 'chop' | 'mine'): { item: ItemId | null; power: number } {
  let item: ItemId | null = null;
  let power = (job === 'chop' ? FISTS.chop : FISTS.mine) ?? 0;
  for (const id of WEAPON_IDS) {
    const v = ITEMS[id].tool![job] ?? 0;
    if (v > power && has(p.pack, id)) {
      item = id;
      power = v;
    }
  }
  return { item, power };
}

/** Names a target in a form that can be saved. */
export function aimAt(t: Target | null): Aim | null {
  if (!t) return null;
  if (t.verb === 'attack') return { on: 'kept', id: t.foe.id };
  return t.verb === 'pickup' ? { on: 'drop', id: t.drop.id } : { on: 'node', id: t.node };
}

/** The node that the player is working on, if any. */
export const jobOf = (p: Player): number | null => (p.act && 'node' in p.act ? p.act.node : null);

/**
 * The single thing that the context button would do right now. The HUD, the sim and the bot all use this. `job` is a node to stay with;
 * it lets a held button go on from one stroke to the next.
 */
export function pickTarget(sim: Sim, job = jobOf(sim.state.player)): Target | null {
  const p = sim.state.player;
  let best: Target | null = null;
  let bestScore = Infinity;
  const offer: Offer = (rank, dist, past, target) => {
    const now = aimAt(target)!;
    const kept = p.aim?.on === now.on && p.aim.id === now.id;
    if (past >= (!kept ? 0 : target.verb === 'attack' ? TARGET.lingerFoe : TARGET.linger)) return;
    if (p.striking && rank > RANK.landing) return;
    const first = target.obstacle ? RANK.obstacle : now.on === 'node' && now.id === job ? RANK.job : rank;
    const off = Math.abs(angleDiff(Math.atan2(target.y - p.y, target.x - p.x), p.facing)) / Math.PI;
    const score = first * 100 + dist + off * TARGET.facing - (kept ? TARGET.keep : 0);
    if (score >= bestScore) return;
    bestScore = score;
    best = target;
  };
  for (const source of SOURCES) source(sim, offer);
  return best;
}

function threats(sim: Sim, offer: Offer): void {
  const p = sim.state.player;
  const w = weaponStats(readyWeapon(p));
  const reach = w.reach + COMBAT.aimSlack;
  const lands = w.ranged ? canShoot : canHit;
  for (const foe of sim.state.kept) {
    const d = Math.hypot(foe.x - p.x, foe.y - p.y);
    if (foe.area !== p.area || (foe.mode === 'down' && (foe.dead || w.ranged)) || d > reach + TARGET.lingerFoe || !lands(sim, sim.area, p, foe)) continue;
    offer(foe.mode === 'down' ? RANK.finish : RANK.attack, d, d - reach, { verb: 'attack', x: foe.x, y: foe.y, foe });
  }
}

function looseItems(sim: Sim, offer: Offer): void {
  const p = sim.state.player;
  for (const drop of sim.state.drops) {
    const d = Math.hypot(drop.x - p.x, drop.y - p.y);
    if (drop.area !== p.area || d > PICKUP.buttonRadius + TARGET.linger || !inArmsWay(sim.area, p, drop)) continue;
    const full = !fits(p.pack, packSize(p), drop.item, drop.wear);
    offer(drop.delay > 0 ? RANK.landing : RANK.pickup, d, d - PICKUP.buttonRadius, { verb: 'pickup', x: drop.x, y: drop.y, drop, ...(full && { obstacle: 'bagFull' }) });
  }
}

function nodes(sim: Sim, offer: Offer): void {
  const p = sim.state.player;
  const a = sim.area;
  const tx = Math.floor(p.x);
  const ty = Math.floor(p.y);
  for (let y = Math.max(0, ty - 2); y <= Math.min(a.h - 1, ty + 2); y++) {
    for (let x = Math.max(0, tx - 2); x <= Math.min(a.w - 1, tx + 2); x++) {
      const n = sim.nodeOn(a, y * a.w + x);
      if (!n) continue;
      const def = NODES[n.kind];
      const d = Math.hypot(n.x - p.x, n.y - p.y) - def.radius;
      if (d > HARVEST.reach + TARGET.linger || !inArmsWay(a, p, n)) continue;
      const bare = def.harvest === 'mine' && !bestTool(p, 'mine').power;
      offer(def.harvest === 'open' ? RANK.open : RANK.harvest, d, d - HARVEST.reach, {
        verb: def.harvest, x: n.x, y: n.y, node: n.tile, kind: n.kind, ...(bare && { obstacle: 'noPick' }),
      });
    }
  }
}

interface Spot {
  x: number;
  y: number;
}

/** Walks a straight line in short steps. False as soon as one of them is refused. */
function along(a: Area, from: Spot, to: Spot, ok: (x: number, y: number, rise: number) => boolean): boolean {
  const steps = Math.max(1, Math.ceil(Math.hypot(to.x - from.x, to.y - from.y) / 0.25));
  let last = heightAt(a, Math.floor(from.x), Math.floor(from.y));
  for (let i = 1; i <= steps; i++) {
    const x = from.x + ((to.x - from.x) * i) / steps;
    const y = from.y + ((to.y - from.y) * i) / steps;
    const h = heightAt(a, Math.floor(x), Math.floor(y));
    if (!ok(x, y, h - last)) return false;
    last = h;
  }
  return true;
}

const wallAt = (a: Area, x: number, y: number) => a.ground[Math.floor(y) * a.w + Math.floor(x)] === G.wall;

/** Whether the player could put a hand on it: up to a waist-high ledge, but not a taller one, and not through a wall. */
function inArmsWay(a: Area, from: Spot, to: Spot): boolean {
  const start = heightAt(a, Math.floor(from.x), Math.floor(from.y));
  let h = start;
  return along(a, from, to, (x, y, rise) => Math.abs((h += rise) - start) <= HARVEST.rise && !wallAt(a, x, y));
}

/** Whether something that lies there could be picked up from where the player stands. */
export function atHand(sim: Sim, x: number, y: number): boolean {
  const p = sim.state.player;
  return Math.hypot(x - p.x, y - p.y) < PICKUP.buttonRadius && inArmsWay(sim.area, p, { x, y });
}

/** Whether an arrow would get there. The rules are those of `stepArrows`: it clears a small rise, any drop, and nothing solid. */
function canShoot(sim: Sim, a: Area, from: Spot, to: Spot): boolean {
  return along(a, from, to, (x, y, rise) => {
    const n = sim.nodeOn(a, Math.floor(y) * a.w + Math.floor(x));
    return rise <= 2 && !wallAt(a, x, y) && !(n && Math.hypot(n.x - x, n.y - y) < NODES[n.kind].radius);
  });
}
