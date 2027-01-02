import { ROOT } from '../../data/after.ts';
import { ANIMALS } from '../../data/animals.ts';
import { FISTS, ITEMS, WATER, WEAPON_IDS, type ItemId, type ToolStats } from '../../data/items.ts';
import { NODES, type Harvest, type NodeKind } from '../../data/nodes.ts';
import { SPORES } from '../../data/hazards.ts';
import { BUILD, STRUCTURES } from '../../data/structures.ts';
import { RELAY, VALE } from '../../data/warden.ts';
import { COMBAT, DT, HARVEST, PICKUP, PLACE, PLAYER, TARGET } from '../../data/tuning.ts';
import { angleDiff, moveBody } from '../move.ts';
import { fits, has, keepsOut, keyTo } from '../pack.ts';
import type { ClueId } from '../../data/clues.ts';
import { STATION, STATION_IDS, STATIONS, type StationId } from '../../data/puzzles.ts';
import type { PlaceId } from '../../data/places.ts';
import type { Point } from '../path.ts';
import type { Sim } from '../sim.ts';
import type { Aim, Animal, Drop, Fallen, LostPack, Obstacle, Player, Structure, WorkVerb } from '../types.ts';
import { blindGround, heightAt, type Area } from '../world/area.ts';
import { canMend, jobAt } from './build.ts';
import { isKnownClue } from './caves.ts';
import { inOpenSafe, inSafe, openStations } from './puzzles.ts';
import { staysThere } from './capture.ts';
import { inFight, isAngry, isAnimal, isPeaceful, type Foe } from './foes.ts';
import { canHit } from './keptMove.ts';
import { sees } from './light.ts';
import { rootAt } from './ending.ts';
import { canStart, valeAt } from './warden.ts';
import { gapTo, isRuin, middleOf, nearestPoint } from './structures.ts';
import { barredBy } from './ways.ts';

interface Common {
  x: number;
  y: number;
  /** Set when a press would only say why this cannot be done. */
  obstacle?: Obstacle;
  /** Set when a press has already been noted, and will be carried out by itself. */
  noted?: true;
}
export type Target = Common &
  (
    | { verb: 'attack'; foe: Foe } | { verb: 'pickup'; drop: Drop } | { verb: Harvest; node: number; kind: NodeKind } | { verb: 'fill'; tile: number }
    | { verb: WorkVerb | 'cook'; piece: Structure; item?: ItemId } | { verb: 'enter'; place: PlaceId; index: number }
    | { verb: 'recover'; lost: LostPack } | { verb: 'look'; clue: ClueId; index: number }
    | { verb: 'read'; of: Fallen }
    | { verb: 'talk' } | { verb: 'start'; index: number } | { verb: 'decide' }
    /** `once`: it takes a press of its own, and a thumb that stays down does it once. */
    | { verb: 'station'; station: StationId; index: number; once: boolean }
  );

/**
 * Lower goes first (GAME_DESIGN section 4). `job` is work already begun: only a threat interrupts it. Story and building have their place
 * here before they exist. `landing` is a loose item that cannot be taken for another moment: it holds the button, or a thumb that stays down
 * after a tree falls would be on the next tree before the wood is there. `noted` is one that has been pressed for already, so that the next
 * press is for the next one. `finish` is a Kept that is down but alive: it comes after all loose items. Water comes after everything that can be
 * used up, because it never is: before the reeds beside it, a held thumb would never get to them. `shed` is what the player has put down: it lies there because they do not want it, so
 * everything that there is to do comes first. Things that cannot be done come last, and of those what they have put down and have no room for (`spurned`). `tend`
 * is what can wait: cooking, and more wood for a fire that burns well. `hunt` is an animal that means no harm and that the player means (`means`). One
 * that only happens to be about is `game`: after everything in reach, also water, or nobody with a bow in hand could drink with a deer in view.
 * It is `behind` even what cannot be done, if the player looks at that: a tap there asks why, and must not shoot at something at their back.
 * `guest` is somebody who harms nobody and is only there to be met: a blow at them is meant, or it does not happen, so it comes last of all.
 * A thumb that stays down after such an answer leaves it alone altogether, because a fire or a shelter is no longer on offer then (`isDeliberate`).
 */
const RANK = { attack: 0, job: 1, story: 2, pickup: 3, landing: 4, noted: 5, hunt: 6, finish: 7, open: 8, build: 9, harvest: 10, tend: 11, water: 12, shed: 13, game: 14, obstacle: 15, spurned: 16, behind: 17, guest: 18 };

/** Nothing of a heap fits into the bag. A press then opens the page on which things can be swapped, so this is no obstacle like any other. */
export const opensPack = (t: Target | null): boolean => t?.verb === 'recover' && t.obstacle !== undefined;

/** Spores do not say what they are: a press goes into them, and `choke` is the answer. */
export const intoSpores = (t: Target | null): boolean => t?.obstacle === 'spores';

/** A press would only say why not. The button and the mark on the ground are dimmed. Not at spores, or both would tell beforehand what comes of it. */
export const isStopped = (t: Target | null): boolean => t?.obstacle !== undefined && !opensPack(t) && !intoSpores(t);

/** Something that the player has put down on purpose. */
const isShed = (t: Target): boolean => t.verb === 'pickup' && t.drop.shed === true;

/** These need a press of their own. Otherwise a thumb held down while chopping would throw the wood into the nearest fire, open a page, finish off a Kept, or take back what was just put down. */
const DELIBERATE: ReadonlySet<Target['verb']> = new Set<Target['verb']>(['feed', 'cook', 'hang', 'store', 'sleep']);
const isDeliberate = (t: Target) => DELIBERATE.has(t.verb) || opensPack(t) || isShed(t) || t.verb === 'look' || t.verb === 'read' || t.verb === 'talk' || t.verb === 'decide' || t.verb === 'station' || ('piece' in t && isRuin(t.piece)) || (t.verb === 'enter' && !t.obstacle) || (t.verb === 'attack' && (lies(t.foe) || isPeaceful(t.foe)));
/** Does nothing to anybody. The Warden on his root or on his way there is one of them: from across the room a bow would be on him before Vale could be talked to. */
const lies = (foe: Foe): boolean => foe.mode === 'down' || foe.mode === 'rooted' || foe.mode === 'back';

/** These share a rank, so that the nearest one that the player faces goes first. A new fire must not take the wood for the wall in front of them. */
const SIDE_BY_SIDE: ReadonlySet<Target['verb']> = new Set<WorkVerb>(['build', 'repair', 'feed', 'sleep']);

/** What does not have to wait while raiders are at a wall: the fight, what lies about unless it was put there, and the walls themselves. */
const URGENT: ReadonlySet<Target['verb']> = new Set<Target['verb']>(['attack', 'pickup', 'recover', 'enter', 'build', 'repair', 'start']);

/** Offers something at a distance from the player. `past` is how far out of reach it is, or below 0 when it is within reach. */
type Offer = (rank: number, dist: number, past: number, target: Target) => void;

/** `off` is how far the player would have to turn to look straight at it. `kept` means that the button is on it already. */
interface Choice {
  rank: number;
  dist: number;
  off: number;
  kept: boolean;
  target: Target;
}

/** Everything that the button can be for. A new kind of target (door, companion) is one more function in this list. */
const SOURCES: ((sim: Sim, offer: Offer, bank: number) => void)[] = [threats, game, looseItems, lostPacks, pieces, nodes, water, mouths, clues, journals, vale, relays, root, stations];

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
  if (t.verb === 'attack') return { on: isAnimal(t.foe) ? 'animal' : 'kept', id: t.foe.id };
  if (t.verb === 'fill') return { on: 'water', id: 0 };
  if (t.verb === 'enter') return { on: 'place', id: t.index };
  if (t.verb === 'look') return { on: 'clue', id: t.index };
  if (t.verb === 'read') return { on: 'journal', id: t.of.nth };
  if (t.verb === 'talk') return { on: 'vale', id: 0 };
  if (t.verb === 'decide') return { on: 'root', id: 0 };
  if (t.verb === 'start') return { on: 'relay', id: t.index };
  if (t.verb === 'station') return { on: 'station', id: STATION_IDS.indexOf(t.station) };
  if (t.verb === 'recover') return { on: 'pack', id: t.lost.id };
  if ('piece' in t) return { on: 'piece', id: t.piece.id };
  return t.verb === 'pickup' ? { on: 'drop', id: t.drop.id } : { on: 'node', id: t.node };
}

/** The node that the player is working on, if any. */
export const jobOf = (p: Player): number | null => (p.act && 'node' in p.act ? p.act.node : null);

/**
 * The single thing that the context button would do right now. The HUD, the sim and the bot all use this. `job` is a node to stay with;
 * it lets a held button go on from one stroke to the next. `bank` is the tile of water that the marker is on: the picture stays there while another is
 * no more than a little better. The sim does not need it, because its facing settles with the first draught.
 */
export function pickTarget(sim: Sim, job = jobOf(sim.state.player), bank = -1): Target | null {
  const p = sim.state.player;
  const all: Choice[] = [];
  const offer: Offer = (rank, dist, past, target) => {
    const now = aimAt(target)!;
    const kept = p.aim?.on === now.on && p.aim.id === now.id;
    if (past >= (!kept ? 0 : target.verb === 'attack' ? TARGET.lingerFoe : TARGET.linger)) return;
    // Nor on a relay: whoever holds on after a blow means the next one.
    if (p.striking && (rank > RANK.hunt || target.verb === 'start')) return;
    // A cloth goes on to the next thing, but only under a thumb that went down for the first.
    const goesOn = target.verb === 'station' && !target.once && p.pressed?.verb === 'station';
    if (p.pressed && !goesOn && isDeliberate(target) && (p.pressed.verb !== target.verb || p.pressed.id !== now.id)) return;
    if (rank === RANK.hunt && busyThumb(p)) return;
    // A safe that there is no room for in the bag says so, or the screen beside it would have the button with something else.
    const first = target.obstacle && !opensPack(target) && target.verb !== 'station' ? (isShed(target) ? RANK.spurned : RANK.obstacle) : now.on === 'node' && now.id === job ? RANK.job : rank;
    all.push({ rank: first, dist, off: Math.abs(angleDiff(Math.atan2(target.y - p.y, target.x - p.x), p.facing)), kept, target });
  };
  for (const source of SOURCES) source(sim, offer, bank);
  const rescue = toRescue(sim);
  const about = all.some((c) => c.target.obstacle && aside(c) < TARGET.meant) ? RANK.behind : RANK.game;
  const onShed = all.some((c) => c.rank === RANK.shed && c.dist < PICKUP.under);
  // In a pond there is water whichever way they turn.
  const wades = sim.area.fresh[Math.floor(p.y) * sim.area.w + Math.floor(p.x)] === 1;
  let best: Target | null = null;
  let bestScore = Infinity;
  for (const c of all) {
    if (onShed && isLasting(c) && (aside(c) >= TARGET.meant || (c.target.verb === 'fill' && wades))) continue;
    if (rescue && aside(c) >= rescue.off && (!URGENT.has(c.target.verb) || opensPack(c.target) || isShed(c.target)) && !inTheWay(sim, c, rescue.gap)) continue;
    const stray = c.rank === RANK.hunt && !means(p, c, all);
    if (stray && p.pressed?.verb === 'refused') continue;
    const rank = stray ? about : c.rank;
    const score = rank * 100 + c.dist + (c.off / Math.PI) * TARGET.facing - (c.kept ? TARGET.keep : 0);
    if (score >= bestScore) continue;
    bestScore = score;
    best = c.target;
  }
  return best;
}

/**
 * The damaged piece that the player is on their way to in a raid: how far they would have to turn to look straight at it, and how far off it is. Null if there is none. Without this a
 * thumb that is down on the way there fells a whole tree or opens a box, while the wall comes down. Whoever looks at the tree or the box still gets it.
 */
function toRescue(sim: Sim): { off: number; gap: number } | null {
  const { attention: { raid }, groups, player: p, structures } = sim.state;
  // Raiders whom the player has slipped away from are still about: they are there again in a moment.
  if (!(raid?.left && !raid.over) && !Object.values(groups).some((g) => g.raid && !g.broken)) return null;
  let best: { off: number; gap: number } | null = null;
  for (const s of structures) {
    if (s.area !== p.area || isRuin(s) || !canMend(sim, s)) continue;
    const gap = gapTo(s, p);
    if (gap > BUILD.reach + TARGET.rescue) continue;
    const at = middleOf(s);
    const off = Math.abs(angleDiff(Math.atan2(at.y - p.y, at.x - p.x), p.facing));
    if (off < Math.min(best?.off ?? Infinity, TARGET.meant) && inArmsWay(sim, sim.area, p, nearestPoint(s, p), s)) best = { off, gap };
  }
  return best;
}

/**
 * Whether something solid stands right between the player and a piece that is so far off and still out of reach. Whoever looks at both and pushes on is held up by it, and if the button
 * did not offer it either, nothing at all would happen there. One that they meet with their shoulder is not meant: they are round it long before a tree would be down. Unless there is
 * something else on their other side, a second trunk or a ledge, and they cannot get any farther.
 */
function inTheWay(sim: Sim, { target: t, dist, off }: Choice, gap: number): boolean {
  if (gap <= BUILD.reach || dist >= gap || off >= Math.PI / 2) return false;
  const half = 'node' in t ? NODES[t.kind].radius : 'piece' in t && t.piece.solid && STRUCTURES[t.piece.kind].blocks === 'all' ? 0.5 : 0;
  if (!half) return false;
  const p = sim.state.player;
  return Math.hypot(t.x - p.x, t.y - p.y) * Math.sin(off) < half * TARGET.squarely || (dist < PLAYER.radius + TARGET.touch && isWedged(sim));
}

/** Whether a step straight ahead would take the player nowhere. It is only tried, on a copy, so whoever stands there without pushing gets the same answer. */
function isWedged(sim: Sim): boolean {
  const p = sim.state.player;
  const step = Math.max(PLAYER.walkSpeed, Math.hypot(p.vx, p.vy)) * DT;
  return moveBody(sim, sim.area, { ...p }, Math.cos(p.facing) * step, Math.sin(p.facing) * step, PLAYER.radius) < step * TARGET.wedged;
}

/** Whether the thumb went down for some work and is still there. It does not go on to shoot at an animal that the player never meant. */
const busyThumb = (p: Player) => p.pressed !== null && !['attack', 'nothing', 'refused'].includes(p.pressed.verb);

/**
 * What is there for ever, and is not waited for: a way in or out, a box, water, a bag out of which nothing more fits, a page that has been read. It is no work that is done some time, so what was put down right in a mouth or in the
 * corner behind a box could never be taken up again if these always came first.
 */
const isLasting = ({ rank, target: { verb } }: Choice): boolean => verb === 'enter' || verb === 'store' || verb === 'fill' || (rank === RANK.tend && (verb === 'look' || verb === 'read' || verb === 'station' || verb === 'recover'));

/** How far off the player looks. What the button is on gets a little for free, so that a thumb that trembles or a deer that walks changes nothing. */
const aside = (c: Choice) => c.off - (c.kept ? TARGET.steady : 0);

/**
 * Whether the player means a harmless animal: they look at it, and not at least as much at something in reach that is nearer. Whoever has begun to
 * shoot or strike, or is after one that runs from them wounded, has made that clear already.
 */
function means(p: Player, c: Choice, all: Choice[]): boolean {
  const an = (c.target as Extract<Target, { verb: 'attack' }>).foe as Animal;
  if (p.striking || (c.kept && p.act?.kind === 'attack')) return true;
  if (aside(c) >= TARGET.meant) return false;
  if (an.hp < ANIMALS[an.kind].hp && (an.mode === 'stagger' || an.mode === 'flee')) return true;
  const near = (o: Choice, dist: number) => dist - (o.kept ? TARGET.linger : 0);
  return !all.some((o) => o.rank >= RANK.open && o.rank <= RANK.water && aside(o) < TARGET.meant && aside(o) < aside(c) + TARGET.square
    && near(o, o.dist) < near(c, c.dist - ANIMALS[an.kind].radius));
}

/** How far a blow or an arrow gets, up to where the button lights up. */
function strikeReach(p: Player): { w: ToolStats; reach: number } {
  const w = weaponStats(readyWeapon(p));
  // An enemy that the button is on may be a little farther, so what it lights up for first is that much nearer: the blow lands either way.
  return { w, reach: w.reach + (w.ranged ? COMBAT.aimSlack : COMBAT.touch + COMBAT.lunge - TARGET.lingerFoe) };
}

/** A bow reaches farther than the eye does at night. Offering the shot would give away someone that nobody has seen. */
const canStrike = (sim: Sim, w: ToolStats, foe: Foe) => sees(sim, foe) && (w.ranged ? canShoot(sim, sim.area, sim.state.player, foe) : lands(sim, sim.state.player, foe, w));

function threats(sim: Sim, offer: Offer): void {
  const p = sim.state.player;
  const { w, reach } = strikeReach(p);
  for (const foe of sim.state.kept) {
    const d = Math.hypot(foe.x - p.x, foe.y - p.y);
    if (foe.area !== p.area || (foe.mode === 'down' && (foe.dead || w.ranged)) || d > reach + TARGET.lingerFoe || !canStrike(sim, w, foe)) continue;
    // Whoever is on the way to a table is let pass.
    if (foe.mode === 'comes') continue;
    offer(lies(foe) ? RANK.finish : isPeaceful(foe) ? RANK.guest : RANK.attack, d, d - reach, { verb: 'attack', x: foe.x, y: foe.y, foe });
  }
}

/** Animals. An angry one is a threat like any other. Whether the player means one of the others is decided when everything else is known. */
function game(sim: Sim, offer: Offer): void {
  const p = sim.state.player;
  const { w, reach } = strikeReach(p);
  for (const foe of sim.state.animals) {
    const d = Math.hypot(foe.x - p.x, foe.y - p.y);
    if (foe.area !== p.area || foe.mode === 'down' || d > reach + TARGET.lingerFoe || !canStrike(sim, w, foe)) continue;
    offer(isAngry(foe) ? RANK.attack : RANK.hunt, d, d - reach, { verb: 'attack', x: foe.x, y: foe.y, foe });
  }
}

/** How far the step in carries in one tick. The quickest swing still gets all of it. */
const STRIDE = COMBAT.lunge / Math.ceil((FISTS.swing * COMBAT.hitAt) / DT);

/** Where the step in of a blow takes the player in one tick, or null if they are near enough. */
export function stride(sim: Sim, p: Player, foe: Point, w: ToolStats): Player | null {
  const d = Math.hypot(foe.x - p.x, foe.y - p.y);
  const by = Math.min(d - w.reach - COMBAT.stepTo, STRIDE);
  if (by < 1e-3) return null;
  const at = { ...p };
  return moveBody(sim, sim.area, at, ((foe.x - p.x) / d) * by, ((foe.y - p.y) / d) * by, PLAYER.radius) > 1e-3 ? at : null;
}

/**
 * Whether a blow lands on someone who stands still, with the step in that goes with it. A rock or bush can be in the way of the step alone.
 * The enemy has to be in the open until the player is near enough, because the swing loses its aim as soon as something hides them.
 */
export function lands(sim: Sim, p: Player, foe: Point, w: ToolStats): boolean {
  let at = p;
  for (let left: number = COMBAT.lunge; ; left -= STRIDE) {
    if (!canHit(sim, sim.area, at, foe)) return false;
    if (Math.hypot(foe.x - at.x, foe.y - at.y) <= w.reach + COMBAT.touch) return true;
    const next = left > 1e-6 && stride(sim, at, foe, w);
    if (!next) return false;
    at = next;
  }
}

function looseItems(sim: Sim, offer: Offer): void {
  const p = sim.state.player;
  for (const drop of sim.state.drops) {
    const d = Math.hypot(drop.x - p.x, drop.y - p.y);
    if (drop.area !== p.area || d > PICKUP.buttonRadius + TARGET.linger || inSafe(drop) || !inArmsWay(sim, sim.area, p, drop)) continue;
    // A thumb that comes down while it is still falling, or in a fight between two blows, was not meant for it.
    if (drop.shed && !drop.wanted && (drop.delay > 0 || inFight(sim))) continue;
    const why = keepsOut(p, drop.item, drop.wear);
    offer(drop.wanted ? RANK.noted : drop.shed ? RANK.shed : drop.delay > 0 ? RANK.landing : RANK.pickup, d, d - PICKUP.buttonRadius, {
      verb: 'pickup', x: drop.x, y: drop.y, drop, ...(why ? { obstacle: why } : drop.wanted && { noted: true }),
    });
  }
}

/** What lies in reach and has to stay there, because there is no room for it. Nobody has to be told that of what they have put down themselves. */
export const leftLying = (sim: Sim): Drop[] => sim.state.drops.filter((d) => !d.shed && d.area === sim.area.id && !inSafe(d) && !fits(sim.state.player, d.item, d.wear) && atHand(sim, d.x, d.y));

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
      // What it takes for a barrier is said from a little farther off, because a figure that stands right in front of it covers it.
      const reach = def.harvest === 'pass' ? SPORES.reach - def.radius : def.barrier ? PLACE.barrierReach : HARVEST.reach;
      if (d > reach + TARGET.linger || !inArmsWay(sim, a, p, n)) continue;
      const key = def.barrier && keyTo(p.pack, def.barrier);
      if (key && def.harvest === 'pass') continue;
      const lacks = def.barrier ? !key && def.barrier : def.harvest === 'mine' && !bestTool(p, 'mine').power && ('noPick' as const);
      offer(def.harvest === 'open' ? RANK.open : RANK.harvest, d, d - reach, { verb: def.harvest, x: n.x, y: n.y, node: n.tile, kind: n.kind, ...(lacks && { obstacle: lacks }) });
    }
  }
}

/** Whatever can be done at things that are built, or still have to be. */
function pieces(sim: Sim, offer: Offer): void {
  const p = sim.state.player;
  for (const s of sim.state.structures) {
    if (s.area !== p.area) continue;
    const at = nearestPoint(s, p);
    const d = Math.hypot(at.x - p.x, at.y - p.y);
    if (d > BUILD.reach + TARGET.linger || !inArmsWay(sim, sim.area, p, at, s)) continue;
    const job = jobAt(sim, s, p.pressed);
    if (!job) continue;
    const { verb, item, obstacle, idle } = job;
    offer(idle ? RANK.tend : SIDE_BY_SIDE.has(verb) ? RANK.build : RANK.open, d, d - BUILD.reach, {
      verb, ...middleOf(s), piece: s, ...(item && { item }), ...(obstacle && { obstacle }),
    });
  }
}

/**
 * Fresh water within reach. Its point is a little way in, which is where the hands go: straight over the bank that is most in front of the player or,
 * if they stand in the water, wherever that is most in front of them. So whoever draws some stays turned the way they were. The sea is salt, and is not offered.
 */
function water(sim: Sim, offer: Offer, bank: number): void {
  const p = sim.state.player;
  const a = sim.area;
  const [px, py] = [Math.floor(p.x), Math.floor(p.y)];
  const wading = a.fresh[py * a.w + px] === 1;
  let near: (Point & { d: number; tile: number }) | null = null;
  let front: (Point & { off: number; tile: number }) | null = null;
  for (let ty = Math.max(0, py - 2); ty <= Math.min(a.h - 1, py + 2); ty++) {
    for (let tx = Math.max(0, px - 2); tx <= Math.min(a.w - 1, px + 2); tx++) {
      const tile = ty * a.w + tx;
      if (!a.fresh[tile]) continue;
      // Just short of the far edges, which belong to the next tile.
      const x = Math.max(tx, Math.min(tx + 0.99, p.x));
      const y = Math.max(ty, Math.min(ty + 0.99, p.y));
      const d = Math.hypot(x - p.x, y - p.y);
      if (d >= WATER.reach + TARGET.linger) continue;
      const at = wading ? { x: Math.max(tx + WATER.hands, Math.min(tx + 1 - WATER.hands, x)), y: Math.max(ty + WATER.hands, Math.min(ty + 1 - WATER.hands, y)) }
        : { x: x + ((x - p.x) / d) * WATER.hands, y: y + ((y - p.y) / d) * WATER.hands };
      if (!inArmsWay(sim, a, p, at)) continue;
      if (!near || d < near.d) near = { ...at, d, tile };
      // Of a bank that runs past the player, only the part right beside them counts. Farther along it would be in front of anyone who looks along the shore.
      const [sameX, sameY] = [tx === px, ty === py];
      if (d >= WATER.reach || (wading ? sameX && sameY : !sameX && !sameY)) continue;
      const off = Math.abs(angleDiff(Math.atan2(at.y - p.y, at.x - p.x), p.facing)) - (tile === bank ? TARGET.steady : 0);
      if (!front || off < front.off) front = { ...at, off, tile };
    }
  }
  if (!near) return;
  const { x, y, tile } = front ?? near;
  const obstacle = keepsOut(p, WATER.item);
  offer(RANK.water, near.d, near.d - WATER.reach, { verb: 'fill', x, y, tile, ...(obstacle && { obstacle }) });
}

/** What was lost with a defeat. All of it is one thing, however much it is. */
function lostPacks(sim: Sim, offer: Offer): void {
  const p = sim.state.player;
  for (const lost of sim.state.packs) {
    const d = Math.hypot(lost.x - p.x, lost.y - p.y);
    if (lost.area !== p.area || d > PICKUP.buttonRadius + TARGET.linger || !inArmsWay(sim, sim.area, p, lost)) continue;
    const obstacle = staysThere(p, lost);
    // Whoever has seen what is left there is not waiting for it any more.
    offer(obstacle ? RANK.tend : RANK.story, d, d - PICKUP.buttonRadius, { verb: 'recover', x: lost.x, y: lost.y, lost, ...(obstacle && { obstacle }) });
  }
}

/**
 * The mouths of caves, from outside and from inside. What fills one is a thing like any other that the button works on (`nodes`), and as long as it stands there nobody goes in. Only
 * spores are nothing that could be cleared away. Nothing is in the way of one who comes out, nor of one whose pack is still in there.
 */
function mouths(sim: Sim, offer: Offer): void {
  const p = sim.state.player;
  const { cave, spawn } = sim.area;
  if (cave) {
    const d = Math.hypot(spawn.x - p.x, spawn.y - p.y);
    if (d < PLACE.leaveReach + TARGET.linger && inArmsWay(sim, sim.area, p, spawn)) offer(RANK.story, d, d - PLACE.leaveReach, { verb: 'enter', x: spawn.x, y: spawn.y, place: cave.id, index: 0 });
    return;
  }
  sim.area.places.forEach(({ id, mouth, shut }, index) => {
    if (!mouth) return;
    const by = barredBy(sim, id);
    // What stands in the way is something to work on itself.
    if (by && shut !== undefined) return;
    const d = Math.hypot(mouth.x - p.x, mouth.y - p.y);
    offer(RANK.story, d, d - (by === 'spores' ? SPORES.reach : PLACE.enterReach), { verb: 'enter', x: mouth.x, y: mouth.y, place: id, index, ...(by && { obstacle: by }) });
  });
}

/** What there is to look at. Once that is done it can still be looked at, but it is nothing that anybody is waiting for. */
function clues(sim: Sim, offer: Offer): void {
  const p = sim.state.player;
  sim.area.cave?.clues.forEach(({ id, x, y }, index) => {
    const d = Math.hypot(x - p.x, y - p.y);
    if (d < PLACE.lookReach + TARGET.linger && inArmsWay(sim, sim.area, p, { x, y })) offer(isKnownClue(sim, id) ? RANK.tend : RANK.story, d, d - PLACE.lookReach, { verb: 'look', x, y, clue: id, index });
  });
}

/** The journals of those who came before, in ruins, at grave markers, or beside somebody's remains. One that has been read can be read again, but nobody is waiting for that. */
function journals(sim: Sim, offer: Offer): void {
  const p = sim.state.player;
  for (const of of sim.state.fallen) {
    const { area, x, y, read } = of.journal;
    const d = Math.hypot(x - p.x, y - p.y);
    if (area !== p.area || d >= PLACE.lookReach + TARGET.linger || !inArmsWay(sim, sim.area, p, { x, y })) continue;
    offer(read ? RANK.tend : RANK.story, d, d - PLACE.lookReach, { verb: 'read', x, y, of });
  }
}

/** Vale talks to whoever stands before her, as often as they like, but not while the Warden is up. */
function vale(sim: Sim, offer: Offer): void {
  const at = valeAt(sim);
  if (!at) return;
  const p = sim.state.player;
  const d = Math.hypot(at.x - p.x, at.y - p.y);
  if (d < VALE.reach + TARGET.linger && inArmsWay(sim, sim.area, p, at)) offer(RANK.story, d, d - VALE.reach, { verb: 'talk', ...at });
}

/** A relay of the beacon that has failed. */
function relays(sim: Sim, offer: Offer): void {
  const p = sim.state.player;
  sim.area.cave?.relays.forEach(({ x, y }, index) => {
    const d = Math.hypot(x - p.x, y - p.y);
    if (d < RELAY.reach + TARGET.linger && canStart(sim, index) && inArmsWay(sim, sim.area, p, { x, y })) offer(RANK.job, d, d - RELAY.reach, { verb: 'start', x, y, index });
  });
}

/** The root in the last room, once the Warden sits, until somebody has decided. */
function root(sim: Sim, offer: Offer): void {
  const at = rootAt(sim);
  if (!at) return;
  const p = sim.state.player;
  const d = Math.hypot(at.x - p.x, at.y - p.y);
  if (d < ROOT.reach + TARGET.linger) offer(RANK.story, d, d - ROOT.reach, { verb: 'decide', ...at });
}

/** The stations of the puzzles. Where there is nothing new, everything else in reach comes first. */
function stations(sim: Sim, offer: Offer): void {
  const p = sim.state.player;
  for (const { id, index, x, y, idle, label } of openStations(sim)) {
    const d = Math.hypot(x - p.x, y - p.y);
    if (d < STATION.reach + TARGET.linger && inArmsWay(sim, sim.area, p, faceOf(sim.area, { x, y }, p))) {
      const held = label === 'Take' && inOpenSafe(sim, sim.area.cave!.id);
      const why = held && keepsOut(p, held.item, held.wear);
      offer(idle ? RANK.tend : RANK.story, d, d - STATION.reach, { verb: 'station', x, y, station: id, index, once: STATIONS[id].press === true || label === 'Look', ...(why && { obstacle: why }) });
    }
  }
}

/** Where a hand gets to something: at its own place, or on the near side of the wall that it sticks out of. */
function faceOf(a: Area, at: Point, from: Point): Point {
  const [x, y] = [Math.floor(at.x), Math.floor(at.y)];
  if (!blindGround(a, y * a.w + x)) return at;
  const [dx, dy] = [from.x - at.x, from.y - at.y];
  const out = Math.min(dx ? 0.51 / Math.abs(dx) : Infinity, dy ? 0.51 / Math.abs(dy) : Infinity, 1);
  return { x: at.x + dx * out, y: at.y + dy * out };
}

/** Walks a straight line in short steps. False as soon as one of them is refused. */
function along(a: Area, from: Point, to: Point, ok: (x: number, y: number, rise: number, was: Point) => boolean): boolean {
  const steps = Math.max(1, Math.ceil(Math.hypot(to.x - from.x, to.y - from.y) / 0.25));
  let last = heightAt(a, Math.floor(from.x), Math.floor(from.y));
  let was = from;
  for (let i = 1; i <= steps; i++) {
    const x = from.x + ((to.x - from.x) * i) / steps;
    const y = from.y + ((to.y - from.y) * i) / steps;
    const h = heightAt(a, Math.floor(x), Math.floor(y));
    if (!ok(x, y, h - last, was)) return false;
    last = h;
    was = { x, y };
  }
  return true;
}

const wallAt = (a: Area, x: number, y: number) => blindGround(a, Math.floor(y) * a.w + Math.floor(x));

/** Whether a wall or something else that was built tall stands at a point. */
function hidden(sim: Sim, a: Area, x: number, y: number, own?: Structure): boolean {
  const tile = Math.floor(y) * a.w + Math.floor(x);
  return sim.base.tall(a, tile) && sim.base.at(a, tile) !== own;
}

/** Whether the player could put a hand on it: up to a waist-high ledge, but not a taller one, and not through a wall. `own` is the piece that it is about. */
export function inArmsWay(sim: Sim, a: Area, from: Point, to: Point, own?: Structure): boolean {
  const start = heightAt(a, Math.floor(from.x), Math.floor(from.y));
  let h = start;
  return along(a, from, to, (x, y, rise, was) => Math.abs((h += rise) - start) <= HARVEST.rise && !wallAt(a, x, y) && !hidden(sim, a, x, y, own) && !sim.base.pinched(a, was.x, was.y, x, y));
}

/** Whether something that lies there could be picked up from where the player stands. */
export function atHand(sim: Sim, x: number, y: number): boolean {
  const p = sim.state.player;
  return Math.hypot(x - p.x, y - p.y) < PICKUP.buttonRadius && inArmsWay(sim, sim.area, p, { x, y });
}

/** Whether an arrow would get there. The rules are those of `stepArrows`: it clears a small rise, any drop, and nothing solid. */
function canShoot(sim: Sim, a: Area, from: Point, to: Point): boolean {
  return along(a, from, to, (x, y, rise, was) => {
    const n = sim.nodeOn(a, Math.floor(y) * a.w + Math.floor(x));
    return rise <= 2 && !wallAt(a, x, y) && !hidden(sim, a, x, y) && !sim.base.pinched(a, was.x, was.y, x, y) && !(n && Math.hypot(n.x - x, n.y - y) < NODES[n.kind].radius);
  });
}
