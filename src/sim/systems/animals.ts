import { ANIMAL_AI as AI, ANIMAL_KINDS, ANIMALS, ARRIVAL, LIVES, type AnimalDef, type AnimalKind } from '../../data/animals.ts';
import { TIME } from '../../data/light.ts';
import { REGION_IDS } from '../../data/regions.ts';
import { COMBAT, DT, PACK, PLAYER, TICK_RATE } from '../../data/tuning.ts';
import { angleDiff, canStand, dist, moveBody, obstacleDepth, turnToward } from '../move.ts';
import { lineClear, type Point } from '../path.ts';
import { Rng } from '../rng.ts';
import type { Sim } from '../sim.ts';
import type { Animal, AnimalMode, Fright } from '../types.ts';
import { G, groundAt, heightAt, type Area } from '../world/area.ts';
import { getArea } from '../world/world.ts';
import { raidNight } from './attention.ts';
import { spill } from './drops.ts';
import { canHit } from './keptMove.ts';
import { hearFrom } from './noise.ts';
import { hurtPlayer } from './player.ts';
import { gapTo, isRuin } from './structures.ts';
import { carries, stepsCarry } from './weather.ts';

/**
 * Crabs, hares, deer and boars. They live in the state for the whole island, and only those near the player do anything. They need no routes:
 * nobody has to get anywhere, only away, and a boar gives up on what it cannot walk straight to.
 */

/* Coming into the world */

const suited = new WeakMap<Area, Partial<Record<AnimalKind, number[]>>>();
/** The tiles where a kind may turn up. Ground never changes, so they are looked up once for each map. */
function habitat(a: Area, kind: AnimalKind): number[] {
  let known = suited.get(a);
  if (!known) suited.set(a, (known = {}));
  return (known[kind] ??= Array.from(a.ground.keys()).filter((i) => {
    const [x, y] = [i % a.w, Math.floor(i / a.w)];
    return REGION_IDS[a.region[i]!] === LIVES[kind].region && a.ground[i] !== G.shallow && walks(a, kind, x + 0.5, y + 0.5) && (kind !== 'crab' || nearShore(a, x, y));
  }));
}

/** Looks all of them up, while a game is loading and not in the middle of a tick. */
export function prepareAnimals(a: Area): void {
  for (const kind of ANIMAL_KINDS) habitat(a, kind);
}

function nearShore(a: Area, tx: number, ty: number): boolean {
  const r = ARRIVAL.shore;
  for (let y = ty - r; y <= ty + r; y++) for (let x = tx - r; x <= tx + r; x++) if (groundAt(a, x, y) === G.shallow) return true;
  return false;
}

const BEACH: ReadonlySet<number> = new Set([G.sand, G.shingle, G.shallow, G.mud]);
/** Whether a kind goes onto the ground at a point. Hares and deer keep their feet dry, crabs keep to the beach, and nobody goes into a cave. */
function walks(a: Area, kind: AnimalKind, x: number, y: number): boolean {
  const g = groundAt(a, x, y);
  if (g === G.deep || g === G.cave || g === G.wall) return false;
  return kind === 'crab' ? BEACH.has(g) : g !== G.shallow || kind === 'boar';
}

export function spawnAnimal(sim: Sim, kind: AnimalKind, x: number, y: number, rng = sim.rng): Animal {
  const an: Animal = {
    id: sim.id(), area: sim.state.player.area, x, y, prevX: x, prevY: y, facing: rng.range(-Math.PI, Math.PI), vx: 0, vy: 0,
    kind, hp: ANIMALS[kind].hp, mode: 'feed', t: 0, until: rng.range(AI.feeds[0], AI.feeds[1]), home: { x, y }, from: null, fright: 'player',
    way: null, steer: 0, stuck: 0, nerve: 0, angry: 0, spares: 0, struck: false,
  };
  sim.state.animals.push(an);
  return an;
}

/** A place for a new one: out of sight, nowhere near anything built, and on ground from which the whole island can be reached. */
export function findHome(sim: Sim, kind: AnimalKind, rng = sim.rng): Point | null {
  const a = sim.area;
  const { player: p, structures, animals } = sim.state;
  const tiles = habitat(a, kind);
  if (!tiles.length) return null;
  for (let i = 0; i < ARRIVAL.tries; i++) {
    const tile = rng.pick(tiles);
    const [tx, ty] = [tile % a.w, Math.floor(tile / a.w)];
    const at = { x: tx + 0.5, y: ty + 0.5 };
    if (dist(at, p) < ARRIVAL.player || !sim.paths.canLeave(a, tx, ty) || !roomAt(sim, a, kind, at)) continue;
    if (structures.some((s) => s.area === a.id && !isRuin(s) && gapTo(s, at) < ARRIVAL.base) || animals.some((o) => o.kind === kind && o.area === a.id && dist(o, at) < ARRIVAL.apart)) continue;
    if (sim.paths.mayReach(a, at, a.spawn, {})) return at;
  }
  return null;
}

/** Fills the island at the start of a game. Its own dice, so that what else happens in a game does not depend on how many animals there are. */
export function populate(sim: Sim): void {
  const rng = Rng.seeded(sim.state.seed ^ 0x5eed);
  for (const kind of ANIMAL_KINDS) {
    for (let i = 0; i < LIVES[kind].n; i++) {
      const at = findHome(sim, kind, rng);
      if (at) spawnAnimal(sim, kind, at.x, at.y, rng);
    }
  }
}

/** Those that were killed are replaced one by one. If there is no place just now, for example because the player stands in the middle of it, later. */
function comeBack(sim: Sim): void {
  const { gone, tick, player } = sim.state;
  if (player.area !== 'island') return;
  const i = gone.findIndex((g) => g.back <= tick);
  const at = i >= 0 && findHome(sim, gone[i]!.kind);
  if (at) spawnAnimal(sim, gone.splice(i, 1)[0]!.kind, at.x, at.y);
}

/* Getting about */

const roomAt = (sim: Sim, a: Area, kind: AnimalKind, at: Point): boolean => {
  const { radius } = ANIMALS[kind];
  return canStand(sim, a, at.x, at.y, radius, heightAt(a, Math.floor(at.x), Math.floor(at.y))) && obstacleDepth(sim, a, at.x, at.y, radius) === 0;
};

/** How far it could walk in a direction, up to `AI.ahead`. */
function roomAhead(sim: Sim, a: Area, an: Animal, way: number): number {
  const { radius } = ANIMALS[an.kind];
  // One that was pushed onto ground that is not for it has to get off it somehow.
  const lost = !walks(a, an.kind, an.x, an.y);
  let h = heightAt(a, Math.floor(an.x), Math.floor(an.y));
  for (let d = 0.5; d <= AI.ahead; d += 0.5) {
    const [x, y] = [an.x + Math.cos(way) * d, an.y + Math.sin(way) * d];
    if (!canStand(sim, a, x, y, radius, h) || obstacleDepth(sim, a, x, y, radius) > 0 || (!lost && !walks(a, an.kind, x, y))) return d - 0.5;
    h = heightAt(a, Math.floor(x), Math.floor(y));
  }
  return AI.ahead;
}

/** The best way to go for someone who wants to go `wish`, given what is in between. */
function pickWay(sim: Sim, a: Area, an: Animal, wish: number): number {
  let best = wish;
  let most = -Infinity;
  for (let i = 0; i < 16; i++) {
    const way = wish + (i * Math.PI) / 8;
    const score = Math.cos(way - wish) * AI.away + (roomAhead(sim, a, an, way) / AI.ahead) * AI.room + (an.way === null ? 0 : Math.cos(way - an.way) * AI.onward);
    if (score <= most + 1e-9) continue;
    most = score;
    best = way;
  }
  return angleDiff(best, 0);
}

function go(sim: Sim, a: Area, an: Animal, speed: number): void {
  const way = an.way!;
  const k = Math.min(1, AI.accel * DT);
  an.vx += (Math.cos(way) * speed - an.vx) * k;
  an.vy += (Math.sin(way) * speed - an.vy) * k;
  const step = Math.hypot(an.vx, an.vy) * DT;
  const next = { x: an.x + an.vx * DT * 2, y: an.y + an.vy * DT * 2 };
  const barred = walks(a, an.kind, an.x, an.y) && !walks(a, an.kind, next.x, next.y);
  const moved = barred ? 0 : moveBody(sim, a, an, an.vx * DT, an.vy * DT, ANIMALS[an.kind].radius);
  an.stuck = moved < step * 0.3 ? an.stuck + DT : 0;
  if (barred) an.vx = an.vy = 0;
  // A crab walks sideways.
  an.facing = turnToward(an.facing, way + (an.kind === 'crab' ? Math.PI / 2 : 0), 10 * DT);
}

function stand(an: Animal): void {
  an.vx = an.vy = 0;
  an.way = null;
  an.stuck = 0;
}

function enter(an: Animal, mode: AnimalMode, until = 0): void {
  an.mode = mode;
  an.t = 0;
  an.until = until;
  an.stuck = 0;
  an.steer = 0;
}

/* What it notices */

const paceOf = (noise: number): 'still' | 'quiet' | 'walk' | 'run' => (noise >= PLAYER.noise.run ? 'run' : noise >= PLAYER.noise.walk ? 'walk' : noise > 0 ? 'quiet' : 'still');

/** Whether it notices the player by eye. Who comes from behind while it feeds is noticed later: that is how one gets close. A boar is always on its guard. */
export function notices(sim: Sim, an: Animal): boolean {
  const p = sim.state.player;
  const d = dist(an, p);
  const { wary, fights } = ANIMALS[an.kind];
  // Whoever moves is heard farther off than somebody who stands still is seen. Rain and fog cover that part, and nobody looks through fog.
  const reach = Math.min(sim.clearFor, wary.still + (wary[paceOf(p.noise)] - wary.still) * (fights ? carries : stepsCarry)(sim));
  const behind = Math.abs(angleDiff(Math.atan2(p.y - an.y, p.x - an.x), an.facing)) > AI.blind;
  if (d > reach * (behind && !fights && an.mode === 'feed' ? AI.behind : 1)) return false;
  return lineClear(sim, getArea(an.area), an, p, 'sight');
}

function nearestKept(sim: Sim, an: Animal, within: number): Point | null {
  let best: Point | null = null;
  for (const k of sim.state.kept) {
    const d = k.area === an.area && k.mode !== 'down' ? dist(k, an) : Infinity;
    if (d >= within) continue;
    within = d;
    best = k;
  }
  return best;
}

function alert(sim: Sim, an: Animal, from: Point, why: Fright): void {
  an.from = { x: from.x, y: from.y };
  const warns = ANIMALS[an.kind].fights !== undefined;
  if (an.mode === 'alert') {
    an.t = 0;
    // A boar says that it has noticed the player also if something else made it look up. Once: what it hears between two looks does not make it forget them.
    if (warns && an.fright === 'player') return;
    an.fright = why;
    if (!warns || why !== 'player') return;
  } else {
    an.fright = why;
    an.nerve = 0;
    stand(an);
    enter(an, 'alert');
  }
  // Also on the night of a raid, when all others are silent, because it may hurt them.
  if (!raidNight(sim) || (warns && why === 'player')) sim.emit({ type: 'animalAlert', id: an.id, kind: an.kind, x: an.x, y: an.y, why });
}

function bolt(sim: Sim, an: Animal, from: Point, why: Fright): void {
  const run = (o: Animal) => {
    o.from = { x: from.x, y: from.y };
    o.fright = why;
    o.angry = 0;
    enter(o, 'flee');
  };
  if (an.mode !== 'flee') {
    if (!raidNight(sim)) sim.emit({ type: 'animalBolt', id: an.id, kind: an.kind, x: an.x, y: an.y, why });
    for (const o of sim.state.animals) if (o !== an && o.kind === an.kind && o.area === an.area && (o.mode === 'feed' || o.mode === 'alert') && dist(o, an) < AI.herd) run(o);
  }
  run(an);
}

/** Looks and listens. Whatever frightens it most decides what it does next. One of the Kept that it only stares at never makes it blind to the player. */
function heed(sim: Sim, an: Animal, def: AnimalDef): void {
  if (isAngryMode(an)) return;
  const p = sim.state.player;
  const fleeing = an.mode === 'flee';
  const noise = hearFrom(sim, an);
  const startled = noise !== null && noise.radius - dist(noise, an) > AI.startle;
  // A loud noise makes it look up at once.
  const looks = startled || (sim.state.tick + an.id) % Math.round(AI.look * TICK_RATE) === 0;
  const kept = looks ? nearestKept(sim, an, Math.min(def.stares, sim.clearFor)) : null;
  if (kept && dist(kept, an) < def.fears) {
    if (fleeing) an.from = { x: kept.x, y: kept.y };
    else bolt(sim, an, kept, 'kept');
    return;
  }
  const seen = looks && !p.defeated && notices(sim, an) ? dist(p, an) : Infinity;
  // Someone whom it has given up on has to come to where it can charge at them.
  if (def.fights && seen < def.fights.within && (an.spares <= 0 || wayOpen(sim, an))) return provoke(an, def);
  if (fleeing) {
    if (seen < (an.fright === 'kept' ? def.bolt : Infinity)) an.from = { x: p.x, y: p.y };
    return;
  }
  if (startled) return bolt(sim, an, noise, 'noise');
  if (seen < Infinity && an.mode === 'alert') an.nerve += AI.look;
  if (seen < def.bolt || an.nerve > def.nerve) return bolt(sim, an, p, 'player');
  if (kept && dist(kept, an) < seen) alert(sim, an, kept, 'kept');
  else if (seen < Infinity) alert(sim, an, p, 'player');
  else if (noise) alert(sim, an, noise, 'noise');
}

/* Fighting back */

export const isAngryMode = (an: Animal) => an.angry > 0 || an.mode === 'strike' || an.mode === 'charge' || an.mode === 'recover';

function provoke(an: Animal, def: AnimalDef): void {
  if (!def.fights) return;
  an.angry = def.fights.angry;
  if (an.mode === 'strike' || an.mode === 'charge' || an.mode === 'recover') return;
  if (an.mode !== 'hunt') an.nerve = 0;
  enter(an, 'hunt');
}

/** Whether it could run straight at the player: nothing between them that it would have to go round, and no ledge. */
function wayOpen(sim: Sim, an: Animal): boolean {
  const a = getArea(an.area);
  const p = sim.state.player;
  return canHit(sim, a, an, p) && lineClear(sim, a, an, p, 'walk');
}

/** Scrapes the ground, if the charge would leave the player room to dodge it: the same rule that keeps the blows of the Kept apart. */
function begin(sim: Sim, an: Animal, d: number, { windup, speed }: NonNullable<AnimalDef['fights']>): boolean {
  const lands = sim.state.tick + Math.round((windup + d / speed) * TICK_RATE);
  if (lands < sim.state.blowAt + PACK.blowGap * TICK_RATE) return false;
  sim.state.blowAt = lands;
  stand(an);
  enter(an, 'strike');
  sim.emit({ type: 'animalWindup', id: an.id, x: an.x, y: an.y, seconds: windup });
  return true;
}

const MODES: Record<AnimalMode, (sim: Sim, an: Animal, def: AnimalDef, a: Area) => void> = {
  /** Eats for a while, walks a little, eats again. On the night of a raid it lies low where it is. */
  feed(sim, an, def, a) {
    if (an.way !== null) {
      go(sim, a, an, def.walk);
      if (an.t >= an.until || an.stuck > AI.stuck) {
        stand(an);
        enter(an, 'feed', sim.rng.range(AI.feeds[0], AI.feeds[1]));
      }
    } else if (an.t >= an.until && !raidNight(sim)) {
      const far = dist(an, an.home) > AI.home;
      an.way = pickWay(sim, a, an, far ? Math.atan2(an.home.y - an.y, an.home.x - an.x) : sim.rng.range(-Math.PI, Math.PI));
      an.t = 0;
      an.until = sim.rng.range(AI.strolls[0], AI.strolls[1]) / def.walk;
    }
  },

  alert(sim, an, _def) {
    if (an.from) an.facing = turnToward(an.facing, Math.atan2(an.from.y - an.y, an.from.x - an.x), 9 * DT);
    if (an.t < AI.calm) return;
    an.from = null;
    an.nerve = 0;
    enter(an, 'feed', sim.rng.range(AI.feeds[0], AI.feeds[1]));
  },

  flee(sim, an, def, a) {
    const from = an.from ?? an.home;
    an.steer -= DT;
    if (an.steer <= 0 || an.way === null || an.stuck > AI.steer) {
      an.way = pickWay(sim, a, an, Math.atan2(an.y - from.y, an.x - from.x));
      an.steer = AI.steer;
      an.stuck = 0;
    }
    go(sim, a, an, def.run * (an.hp < def.hp / 2 ? def.lame : 1));
    if (an.t < AI.flees[0] || (dist(an, from) < def.safe && an.t < AI.flees[1])) return;
    const { fright } = an;
    stand(an);
    enter(an, 'alert');
    an.fright = fright;
    // It settles where it has got to, unless that is no place for it to live.
    if (REGION_IDS[a.region[Math.floor(an.y) * a.w + Math.floor(an.x)]!] === LIVES[an.kind].region) an.home = { x: an.x, y: an.y };
  },

  stagger(sim, an) {
    if (an.t < an.until) return;
    if (an.angry > 0) enter(an, 'hunt');
    else bolt(sim, an, sim.state.player, 'player');
  },

  hunt(sim, an, def, a) {
    const f = def.fights!;
    const p = sim.state.player;
    const d = dist(an, p);
    const to = Math.atan2(p.y - an.y, p.x - an.x);
    // What it cannot get to, behind a wall or up on a ledge, it leaves alone, and for a while. So it never stands in front of a base for long.
    if (an.angry <= 0 || d > f.givesUp || p.defeated || an.stuck > AI.stuck || an.nerve > f.seeks) {
      an.angry = an.nerve = 0;
      an.spares = f.spares;
      an.from = { x: p.x, y: p.y };
      an.fright = 'player';
      return enter(an, 'flee');
    }
    if (d < f.from && wayOpen(sim, an)) {
      an.facing = turnToward(an.facing, to, 8 * DT);
      if (begin(sim, an, d, f)) return;
      // Waits for its turn.
      an.vx = an.vy = 0;
      return;
    }
    an.steer -= DT;
    if (an.steer <= 0 || an.way === null) {
      const open = wayOpen(sim, an);
      an.way = open ? to : pickWay(sim, a, an, to);
      an.nerve = Math.max(0, an.nerve + (open ? -AI.steer : AI.steer));
      an.steer = AI.steer;
    }
    const stuck = an.stuck;
    go(sim, a, an, f.trot);
    if (an.stuck === 0) an.stuck = Math.max(0, stuck - DT / 4);
  },

  strike(sim, an, def) {
    const f = def.fights!;
    const p = sim.state.player;
    if (an.t < f.aims) an.facing = turnToward(an.facing, Math.atan2(p.y - an.y, p.x - an.x), 8 * DT);
    if (an.t < f.windup) return;
    an.struck = false;
    enter(an, 'charge');
    sim.emit({ type: 'animalCharge', id: an.id, x: an.x, y: an.y });
  },

  charge(sim, an, def, a) {
    const f = def.fights!;
    const p = sim.state.player;
    const [c, s] = [Math.cos(an.facing), Math.sin(an.facing)];
    const step = f.speed * DT;
    an.vx = c * f.speed;
    an.vy = s * f.speed;
    const moved = moveBody(sim, a, an, c * step, s * step, def.radius);
    if (!an.struck && dist(an, p) < def.radius + PLAYER.radius + f.touch && canHit(sim, a, an, p)) {
      an.struck = true;
      if (hurtPlayer(sim, f.damage, c, s, 'boar')) {
        an.angry = Math.min(an.angry, f.recover + f.sated);
        return halt(sim, an, f.recover, 'player');
      }
    }
    if (moved < step * 0.5) return halt(sim, an, f.stunned, 'wall');
    if (an.t * f.speed >= f.distance) halt(sim, an, f.recover, null);
  },

  /** Gets its breath back. This is when to hit it. */
  recover(sim, an) {
    if (an.t < an.until) return;
    if (an.angry > 0) enter(an, 'hunt');
    else alert(sim, an, sim.state.player, 'player');
  },

  down() {},
};

function halt(sim: Sim, an: Animal, pause: number, at: 'player' | 'wall' | null): void {
  stand(an);
  enter(an, 'recover', pause);
  sim.emit({ type: 'animalStop', id: an.id, x: an.x, y: an.y, at });
}

export function stepAnimals(sim: Sim): void {
  const { state } = sim;
  const p = state.player;
  if (state.tick % TICK_RATE === 0) comeBack(sim);
  let lie = false;
  for (const an of state.animals) {
    if (an.mode === 'down') {
      an.t += DT;
      if (an.t > AI.lies) lie = true;
      continue;
    }
    if (an.area !== p.area) continue;
    if (dist(an, p) > AI.awake) {
      if (an.mode === 'feed') continue;
      // Whatever it was doing is over by the time that anybody comes back.
      calm(an);
      continue;
    }
    const def = ANIMALS[an.kind];
    const a = getArea(an.area);
    an.t += DT;
    an.angry = Math.max(0, an.angry - DT);
    an.spares = Math.max(0, an.spares - DT);
    heed(sim, an, def);
    MODES[an.mode](sim, an, def, a);
    giveWay(sim, a, an, def);
  }
  if (lie) state.animals = state.animals.filter((an) => an.mode !== 'down' || an.t <= AI.lies);
}

/** It has forgotten whatever it was afraid of or angry at. */
export function calm(an: Animal): void {
  stand(an);
  an.from = null;
  an.angry = an.spares = an.nerve = 0;
  enter(an, 'feed');
}

/** After a night that the player slept through, none of them is still doing what it did in the evening. */
export function passNight(sim: Sim): void {
  const { state } = sim;
  state.animals = state.animals.filter((an) => an.area !== state.player.area || an.mode !== 'down');
  for (const an of state.animals) if (an.area === state.player.area) calm(an);
}

/** Nobody stands inside the player. */
function giveWay(sim: Sim, a: Area, an: Animal, def: AnimalDef): void {
  const p = sim.state.player;
  const d = dist(an, p);
  const over = def.radius + PLAYER.radius - d;
  if (over <= 0 || an.mode === 'charge' || d < 1e-3) return;
  const by = Math.min(over, 0.1) / d;
  moveBody(sim, a, an, (an.x - p.x) * by, (an.y - p.y) * by, def.radius);
}

/** Damage from a blow or an arrow of the player. A boar takes it like the Kept do: most while it pants, hardly any with its head down. */
export function hurtAnimal(sim: Sim, an: Animal, damage: number, dx: number, dy: number): void {
  if (an.mode === 'down') return;
  const def = ANIMALS[an.kind];
  const dealt = damage * (an.mode === 'recover' ? COMBAT.openBonus : an.mode === 'strike' ? COMBAT.graze : an.mode === 'feed' && !def.fights ? AI.ambush : 1);
  an.hp -= dealt;
  const a = getArea(an.area);
  if (an.mode !== 'strike') moveBody(sim, a, an, dx * AI.knock, dy * AI.knock, def.radius);
  const dead = an.hp <= 0;
  if (dead) {
    an.hp = 0;
    stand(an);
    enter(an, 'down');
    const { days } = LIVES[an.kind];
    sim.state.gone.push({ kind: an.kind, back: sim.state.tick + Math.round(days * TIME.day * TICK_RATE) });
    for (const { item, n } of def.drops) spill(sim, an.area, an.x, an.y, item, n, AI.dropDelay);
  } else if (def.fights) provoke(an, def);
  else {
    an.angry = 0;
    enter(an, 'stagger', AI.staggers);
  }
  sim.emit({ type: 'animalHit', id: an.id, kind: an.kind, x: an.x, y: an.y, dx, dy, damage: dealt, dead });
}
