import { ITEMS, QUICK, WATER, type ItemId } from '../../data/items.ts';
import { NEEDS } from '../../data/needs.ts';
import { TIME } from '../../data/light.ts';
import { SLEEP } from '../../data/sleep.ts';
import { BUILD } from '../../data/structures.ts';
import { CHILL } from '../../data/hazards.ts';
import { isStroke, NODES, type Harvest } from '../../data/nodes.ts';
import { STATION, STATION_IDS, STATIONS } from '../../data/puzzles.ts';
import { RELAY } from '../../data/warden.ts';
import { COMBAT, DODGE, DT, HARVEST, PLAYER, STAMINA, TARGET, TICK_RATE } from '../../data/tuning.ts';
import { angleDiff, moveBody, turnToward } from '../move.ts';
import { count, has, keepsOut, keyTo, stow, take } from '../pack.ts';
import type { Point } from '../path.ts';
import type { Sim } from '../sim.ts';
import type { Cause, Input, Player } from '../types.ts';
import { G, isWater } from '../world/area.ts';
import { getArea } from '../world/world.ts';
import { hurtAnimal } from './animals.ts';
import { work } from './build.ts';
import { aimAt, atHand, bestTool, intoSpores, jobOf, lands, leftLying, opensPack, pickTarget, readyWeapon, stride, weaponStats, type Target } from './context.ts';
import { takeBack } from './capture.ts';
import { lookAt } from './caves.ts';
import { cookFirst } from './crafting.ts';
import { throwDecoy } from './decoy.ts';
import { softened } from './gear.ts';
import { collect, spill } from './drops.ts';
import { dodgeWay, isAnimal, isPeaceful, rollStep, type Foe } from './foes.ts';
import { hurtKept } from './kept.ts';
import { canHit } from './keptMove.ts';
import { defeat, pace, staminaCap, staminaRegen, swingTime } from './needs.ts';
import { inOpenSafe, openStations, reachIn, stationJob, useStation } from './puzzles.ts';
import { isSeated } from './supper.ts';
import { openJournal } from './ruins.ts';
import { startRelay, talkToVale } from './warden.ts';
import { airAhead, choke, coughs, letGo, meetSpores, stepCough } from './spores.ts';
import { goThrough } from './ways.ts';
import { groundNow } from './water.ts';

export function stepPlayer(sim: Sim, input: Input): void {
  const p = sim.state.player;
  p.grace = Math.max(0, p.grace - DT);
  p.dodgeCd = Math.max(0, p.dodgeCd - DT);
  p.sinceHurt += DT;
  p.rest += DT;
  if (p.rest > STAMINA.regenDelay) p.stamina += STAMINA.regen * staminaRegen(p) * DT;
  p.stamina = Math.min(staminaCap(p), p.stamina);

  if (input.dodge) startDodge(sim, input);
  // Not during a meal: a second tap by mistake would cost a second bandage.
  if (input.quick && p.act?.kind !== 'use') p.wants = quickItem(p);
  if (p.wants && !p.dodge && !coughs(sim)) startUse(p, p.wants);
  if (!input.action) {
    p.striking = false;
    p.pressed = null;
  }
  letGo(sim, input);
  const roll = p.dodge;
  const hobble = roll ? null : stepCough(sim, input.action && !p.pressed && pickTarget(sim) !== null);
  if (roll) {
    if (input.action) grab(sim, pickTarget(sim));
    stepDodge(sim, p);
  } else if (hobble !== null) {
    if (input.action) grab(sim, pickTarget(sim));
    walk(sim, p, input, hobble);
  } else {
    const job = jobOf(p);
    let foe: Foe | null = null;
    // Lying down is given up by walking off. A thumb that was still on its way up when the button was pressed does not count.
    if (p.act?.kind === 'work' && p.act.verb === 'sleep' && p.act.t > SLEEP.settle && Math.hypot(input.move.x, input.move.y) > PLAYER.deadZone) p.act = null;
    // The rest after the lever ends as soon as they walk on, or press for a blow at somebody who has come.
    if (p.act?.kind === 'station' && p.act.done && (Math.hypot(input.move.x, input.move.y) > PLAYER.deadZone || (input.action && isUrgent(pickTarget(sim))))) p.act = null;
    if (p.act) foe = stepAct(sim, p);
    if (input.action) {
      const t = pickTarget(sim, job);
      if (!p.act) foe = startAct(sim, t);
      else grab(sim, t);
    }
    const from = { x: p.x, y: p.y };
    walk(sim, p, input);
    if (foe) stepIn(sim, p, foe, from);
  }
  if (hobble === null) meetSpores(sim, roll);
  // A blow that has yet to land stays with the foe that it was begun for. An arrow goes wherever the bow points in the end.
  if (p.act?.kind !== 'attack' || p.act.done || weaponStats(p.act.weapon).ranged) p.aim = aimAt(pickTarget(sim));
}

/** A blow at somebody who is after them. */
const isUrgent = (t: Target | null): boolean => t?.verb === 'attack' && !isPeaceful(t.foe);

/** What nothing but a dodge may take: the last breath, while a blow is on its way that only a dodge avoids. */
const held = (sim: Sim, p: Player): number => (sim.state.kept.some((k) => k.mode === 'sweep' && k.area === p.area) ? STAMINA.breath : 0);
/** Whoever has no more than that is as tired as with nothing at all, or they could run and swing for free until the blow lands. */
const isSpent = (sim: Sim, p: Player): boolean => p.stamina <= held(sim, p);

/** Takes stamina for anything but a dodge. */
function spend(sim: Sim, p: Player, stamina: number): void {
  p.stamina = Math.min(p.stamina, Math.max(held(sim, p), p.stamina - stamina));
  p.rest = 0;
}

/** Whether a press of Dodge would do anything. The button uses this too, so that it never asks for a dodge that would be ignored. */
export function canDodge(p: Player): boolean {
  return !p.defeated && !p.dodge && p.dodgeCd <= 0 && p.stamina >= STAMINA.breath;
}

function startDodge(sim: Sim, input: Input): void {
  const p = sim.state.player;
  if (!canDodge(p)) return;
  const len = Math.hypot(input.move.x, input.move.y);
  const own = len > 0.2 ? null : dodgeWay(sim);
  const dx = own === null ? input.move.x / len : Math.cos(own);
  const dy = own === null ? input.move.y / len : Math.sin(own);
  p.act = null;
  sim.cough = null;
  p.dodge = { t: 0, dx, dy };
  p.dodgeCd = DODGE.cooldown;
  p.stamina = Math.max(0, p.stamina - STAMINA.dodge);
  p.rest = 0;
  sim.emit({ type: 'dodge', x: p.x, y: p.y });
}

function stepDodge(sim: Sim, p: Player): void {
  const d = p.dodge!;
  rollStep(sim, p, d.dx, d.dy, d.t);
  p.noise = PLAYER.noise.walk;
  d.t += DT;
  if (d.t >= DODGE.time) {
    p.vx = d.dx * PLAYER.walkSpeed;
    p.vy = d.dy * PLAYER.walkSpeed;
    p.dodge = null;
  }
}

/** `part`: how fast they are, if something else holds them up. At 0 the stick does nothing. */
function walk(sim: Sim, p: Player, input: Input, part = 1): void {
  const a = getArea(p.area);
  const tilt = part ? Math.min(1, Math.hypot(input.move.x, input.move.y)) : 0;
  let speed = 0;
  let noise = PLAYER.noise.still;
  if (tilt > PLAYER.deadZone) {
    if (tilt < PLAYER.quietTilt) {
      speed = PLAYER.quietSpeed;
      noise = PLAYER.noise.quiet;
    } else if (tilt >= PLAYER.runTilt && !isSpent(sim, p)) {
      speed = PLAYER.runSpeed;
      noise = PLAYER.noise.run;
      spend(sim, p, STAMINA.run * DT);
    } else {
      speed = PLAYER.walkSpeed;
      noise = PLAYER.noise.walk;
    }
  }
  const ground = groundNow(sim, a, p.x, p.y);
  if (isWater(ground)) speed *= ground === G.chill ? CHILL.wade : PLAYER.wadeFactor;
  speed *= pace(p) * part;
  // Swinging slows the feet but never roots them: being stuck in place feels bad on a joystick.
  if (p.act) speed *= p.act.kind === 'attack' ? 0.45 : p.act.kind === 'use' && ITEMS[p.act.item].kind === 'gadget' ? 1 : 0.2;
  const ux = tilt > 0 ? input.move.x / Math.hypot(input.move.x, input.move.y) : 0;
  const uy = tilt > 0 ? input.move.y / Math.hypot(input.move.x, input.move.y) : 0;
  const k = Math.min(1, PLAYER.accel * DT);
  p.vx += (ux * speed - p.vx) * k;
  p.vy += (uy * speed - p.vy) * k;
  if (Math.hypot(p.vx, p.vy) < 0.05) p.vx = p.vy = 0;
  const before = Math.floor(sim.state.tick / 9);
  const moved = moveBody(sim, a, p, p.vx * DT, p.vy * DT, PLAYER.radius);
  if (speed > 0 && !p.act) p.facing = turnToward(p.facing, Math.atan2(uy, ux), 14 * DT);
  p.noise = moved > 0.01 ? noise : 0;
  if (moved > 0.02 && Math.floor((sim.state.tick + 1) / 9) !== before) sim.emit({ type: 'step', x: p.x, y: p.y, ground: groundNow(sim, a, p.x, p.y), loud: noise });
}

/**
 * While a blow is on its way, carries the player to where it lands: a short step in, and then not out of its reach again or behind a trunk or
 * ledge, whatever the stick says. That is a fifth of a second. If the enemy moves, it can still miss.
 */
function stepIn(sim: Sim, p: Player, foe: Foe, from: Point): void {
  // Not after one that is hopping back: that would only carry the player into its answer.
  if (p.act?.kind !== 'attack' || foe.mode === 'evade') return;
  const w = weaponStats(p.act.weapon);
  const was = { ...p, ...from };
  if (!lands(sim, was, foe, w)) return;
  // Not a step that would put something in between, if the blow lands without it.
  const to = [stride(sim, was, foe, w), p, was].find((at) => at && lands(sim, at, foe, w))!;
  p.x = to.x;
  p.y = to.y;
}

/** Says once about each heap that it stays behind, before the button goes on to something else. More of it beside the same heap needs no second word. */
function mentionFull(sim: Sim): void {
  const lying = leftLying(sim);
  if (lying.length && !lying.some((d) => d.left)) sim.emit({ type: 'refused', why: keepsOut(sim.state.player, lying[0]!.item, lying[0]!.wear)! });
  for (const d of lying) d.left = true;
}

/** Remembers a press for something that is still coming down, however short it was. Returns false if the target is anything else. */
function note(t: Target | null): boolean {
  if (t?.verb !== 'pickup' || t.obstacle || t.drop.delay <= 0) return false;
  t.drop.wanted = true;
  return true;
}

/**
 * Keeps what the thumb went down for, for as long as it stays down. A press on nothing, or on what cannot be done, is a press all the same: what
 * needs one of its own is not done later by a thumb that has only stayed there.
 */
function heed(p: Player, t: Target | null): void {
  p.pressed ??= t ? { verb: t.obstacle ? 'refused' : t.verb, id: t.obstacle ? 0 : aimAt(t)!.id } : { verb: 'nothing', id: 0 };
}

/**
 * A press in the middle of something else: the last stroke at a tree, a dodge or a meal. A hand is free for a loose item even then, so no press on
 * one is lost. Whatever else the button shows is what the thumb went down for, or it could go on to finish off a Kept that it never meant.
 */
function grab(sim: Sim, t: Target | null): void {
  const p = sim.state.player;
  if (!p.pressed) {
    heed(p, t);
    p.striking = t?.verb === 'attack' && t.foe.mode !== 'down';
  }
  if (t?.verb === 'pickup' && !t.obstacle && !note(t)) collect(sim, t.drop);
}

/** Returns whom a blow is meant for, if this starts one that has to come close. */
function startAct(sim: Sim, t: Target | null): Foe | null {
  const p = sim.state.player;
  // The thumb was still down when they came to another place. Whatever there is here needs a press of its own.
  if (p.pressed?.verb === 'moved') return null;
  const anew = !p.pressed;
  heed(p, t);
  if (!t) return null;
  if (t.verb === 'recover' && opensPack(t)) {
    // Holding on must not open the page again once it is closed.
    p.pressed = { verb: 'opened', id: t.lost.id };
    sim.emit({ type: 'openPack', id: t.lost.id });
    return null;
  }
  if (intoSpores(t)) {
    const air = airAhead(sim);
    // Once for each press, or a thumb that stays down would go in again and again.
    if (anew && air) choke(sim, air);
    return null;
  }
  if (t.obstacle) {
    if (t.verb === 'pickup') t.drop.left = true;
    sim.emit({ type: 'refused', why: t.obstacle, ...('item' in t && t.item && { item: t.item }) });
    if (t.verb === 'station') reachIn(sim, t.station);
    return null;
  }
  if (note(t)) return null;
  if (t.verb !== 'attack' && t.verb !== 'pickup') mentionFull(sim);
  const slow = (isSpent(sim, p) ? STAMINA.tiredSwing : 1) * swingTime(p);
  p.facing = Math.atan2(t.y - p.y, t.x - p.x);
  switch (t.verb) {
    case 'attack': {
      const weapon = readyWeapon(p);
      const w = weaponStats(weapon);
      p.act = { kind: 'attack', t: 0, dur: w.swing * slow, done: false, weapon };
      // A blow at one that is down is no fight. It may go on until it lands.
      p.striking = t.foe.mode !== 'down';
      p.aim = aimAt(t);
      spend(sim, p, STAMINA.attack);
      sim.emit({ type: 'swing', x: p.x, y: p.y });
      return w.ranged ? null : t.foe;
    }
    case 'pickup':
      collect(sim, t.drop);
      break;
    case 'recover':
      takeBack(sim, t.lost);
      // What is left needs a press of its own, or a thumb that is still down would open the page at once.
      p.pressed = { verb: 'opened', id: t.lost.id };
      break;
    case 'chop':
    case 'mine':
    case 'force':
    case 'cut':
    case 'break':
      p.act = { kind: t.verb, t: 0, dur: HARVEST.swing * slow, done: false, node: t.node };
      spend(sim, p, STAMINA.chop);
      sim.emit({ type: 'swing', x: p.x, y: p.y });
      break;
    case 'gather':
    case 'open':
      p.act = { kind: t.verb, t: 0, dur: t.verb === 'gather' ? HARVEST.gatherTime : HARVEST.openTime, done: false, node: t.node };
      sim.emit({ type: 'rummage', node: t.node, kind: t.kind, x: t.x, y: t.y, dx: Math.cos(p.facing), dy: Math.sin(p.facing) });
      break;
    case 'cook': {
      const recipe = cookFirst(sim);
      // Holding on must not open the page again once it is closed.
      p.pressed = { verb: 'opened', id: t.piece.id };
      if (recipe && recipe !== 'full') sim.emit({ type: 'openCook', id: t.piece.id, recipe });
      break;
    }
    case 'store':
    case 'sleep':
      // Holding on after this must not open it a second time, and whoever wakes with the thumb still down does not lie down again.
      p.pressed = { verb: t.verb === 'store' ? 'opened' : 'slept', id: t.piece.id };
      p.act = { kind: 'work', t: 0, dur: t.verb === 'sleep' ? SLEEP.lieDown : BUILD.time, done: false, verb: t.verb, piece: t.piece.id };
      break;
    case 'build':
    case 'repair':
    case 'feed':
    case 'hang':
    case 'take':
      p.act = { kind: 'work', t: 0, dur: BUILD.time, done: false, verb: t.verb, piece: t.piece.id };
      break;
    case 'look':
      // Once for each press.
      p.pressed = { verb: 'looked', id: t.index };
      lookAt(sim, t.index);
      break;
    case 'read':
      p.pressed = { verb: 'looked', id: t.of.nth };
      openJournal(sim, t.of);
      break;
    case 'talk':
      p.pressed = { verb: 'looked', id: 0 };
      talkToVale(sim);
      break;
    case 'decide':
      p.pressed = { verb: 'looked', id: 0 };
      sim.emit({ type: 'root', x: t.x, y: t.y });
      break;
    case 'start':
      p.act = { kind: 'start', t: 0, dur: RELAY.time, done: false, relay: t.index };
      break;
    case 'station': {
      const { seconds, label } = stationJob(sim, t.station)!;
      const held = label === 'Take' && inOpenSafe(sim, sim.area.cave!.id);
      // The lever is thrown once for each press, and a look is one look. Said again in every tick, its line would begin anew each time and never come up. Only a cloth goes on from one thing to the next.
      if (t.once) p.pressed = { verb: 'looked', id: STATION_IDS.indexOf(t.station) };
      if (seconds) p.act = { kind: 'station', t: 0, dur: seconds, done: false, station: t.station };
      else useStation(sim, t.station);
      if (held && collect(sim, held)) sim.tookOut = sim.state.tick;
      break;
    }
    case 'enter':
      goThrough(sim, t.place);
      break;
    case 'fill':
      p.act = { kind: 'fill', t: 0, dur: WATER.time, done: false };
      sim.emit({ type: 'fill', x: t.x, y: t.y });
      break;
  }
  return null;
}

/** Whether the blow that is on its way was begun for this one as it is now. Whoever stood then and has gone down since is not to be finished off by it. */
const isMeant = (p: Player, foe: Foe): boolean =>
  p.aim?.on === (isAnimal(foe) ? 'animal' : 'kept') && p.aim.id === foe.id && (foe.mode !== 'down' || foe.t > (p.act?.t ?? 0));

/** Keeps a swing pointed at whoever it was meant for, and leads a moving target with the bow. Returns whom it has to come close to. */
function trackFoe(sim: Sim, p: Player, ranged: boolean): Foe | null {
  const t = ranged ? pickTarget(sim) : null;
  const foe = ranged ? t?.verb === 'attack' && t.foe : [...sim.state.kept, ...sim.state.animals].find((o) => o.area === p.area && isMeant(p, o));
  if (!foe) return null;
  const lead = ranged ? Math.hypot(foe.x - p.x, foe.y - p.y) / COMBAT.arrowSpeed : 0;
  p.facing = Math.atan2(foe.y + foe.vy * lead - p.y, foe.x + foe.vx * lead - p.x);
  return ranged ? null : foe;
}

/** Returns whom a blow that has yet to land is meant for, if it has to come close. */
function stepAct(sim: Sim, p: Player): Foe | null {
  const act = p.act!;
  // Whoever walks away from a station has let go of it.
  if (act.kind === 'station' && !act.done && !openStations(sim).some((s) => s.id === act.station && Math.hypot(s.x - p.x, s.y - p.y) < STATION.reach + TARGET.linger)) {
    p.act = null;
    return null;
  }
  act.t += DT;
  if (act.kind === 'station' && act.dur > STATION.stroke && (act.t - DT) % STATION.stroke < DT) {
    const at = sim.area.stations.find((s) => s.id === act.station)!;
    sim.emit({ type: 'rubs', station: act.station, x: at.x, y: at.y });
  }
  const foe = act.kind === 'attack' && !act.done ? trackFoe(sim, p, weaponStats(act.weapon).ranged === true) : null;
  const at = act.kind === 'attack' ? COMBAT.hitAt : isStroke(act.kind) ? HARVEST.hitAt : 1;
  if (!act.done && act.t >= act.dur * at) {
    act.done = true;
    if (act.kind === 'attack') strike(sim, p, act.weapon);
    else if (act.kind === 'use') finishUse(sim, p, act.item);
    else if (act.kind === 'fill') draw(sim, p);
    else if (act.kind === 'work') work(sim, act.piece, act.verb);
    else if (act.kind === 'start') startRelay(sim, act.relay);
    else if (act.kind === 'station') useStation(sim, act.station);
    else hitNode(sim, act.node, act.kind);
  }
  if (isSeated(sim)) return null;
  // A thumb that goes on tapping after the lever has been thrown would be on the way out of the cave by then.
  if (act.t >= act.dur + (act.kind === 'station' && STATIONS[act.station].press ? STATION.settles : 0)) p.act = null;
  return act.done ? null : foe;
}

function strike(sim: Sim, p: Player, weapon: ItemId | null): void {
  const w = weaponStats(weapon);
  if (w.ranged) {
    if (!take(p.pack, 'arrow', 1)) return;
    const c = Math.cos(p.facing);
    const s = Math.sin(p.facing);
    const x = p.x + c * 0.4;
    const y = p.y + s * 0.4;
    sim.state.arrows.push({ id: sim.id(), area: p.area, x, y, prevX: x, prevY: y, vx: c * COMBAT.arrowSpeed, vy: s * COMBAT.arrowSpeed, left: (w.reach + 3) / COMBAT.arrowSpeed, damage: w.damage });
    sim.emit({ type: 'shoot', x, y, left: count(p.pack, 'arrow') });
    return;
  }
  for (const k of [...sim.state.kept, ...sim.state.animals]) {
    // One that is down is only hit by a blow that is meant for it.
    if (k.area !== p.area || (k.mode === 'down' && (isAnimal(k) || k.dead || !isMeant(p, k)))) continue;
    const dx = k.x - p.x;
    const dy = k.y - p.y;
    const d = Math.hypot(dx, dy);
    if (d > w.reach + COMBAT.touch || Math.abs(angleDiff(Math.atan2(dy, dx), p.facing)) > COMBAT.arc / 2 || !canHit(sim, getArea(p.area), p, k)) continue;
    // Afterwards the thumb has to come up again before it does anything else.
    if (k.mode === 'down') p.striking = true;
    if (isAnimal(k)) hurtAnimal(sim, k, w.damage, dx / (d || 1), dy / (d || 1));
    else hurtKept(sim, k, w.damage, dx / (d || 1), dy / (d || 1));
  }
}

function hitNode(sim: Sim, tile: number, job: Harvest): void {
  const p = sim.state.player;
  const a = getArea(p.area);
  const n = sim.nodeOn(a, tile);
  if (!n) return;
  const def = NODES[n.kind];
  const d = Math.hypot(n.x - p.x, n.y - p.y) || 1;
  const dir = { dx: (n.x - p.x) / d, dy: (n.y - p.y) / d };
  const change = sim.nodeChange(a.id, tile);
  if (def.barrier && !keyTo(p.pack, def.barrier)) return;
  if (isStroke(job)) {
    // Bare hands open a door as fast as anything else, so that nobody can be shut in by what they do not carry.
    const power = job === 'chop' || job === 'mine' ? bestTool(p, job).power : 1;
    change.hp = (change.hp ?? def.hp) - power;
    sim.emit({ type: 'nodeHit', node: tile, kind: n.kind, x: n.x, y: n.y, ...dir, weak: (job === 'chop' || job === 'mine') && power < HARVEST.weakBelow });
    if (change.hp > 0) return;
  }
  delete change.hp;
  if (n.name) change.cleared = n.name;
  else change.back = sim.state.tick + Math.round(def.regrowDays * TIME.day * TICK_RATE);
  sim.paths.changed(a.id);
  sim.emit({ type: 'nodeGone', node: tile, kind: n.kind, x: n.x, y: n.y, ...dir });
  for (const drop of def.drops) {
    if (drop.chance !== undefined && !sim.rng.chance(drop.chance)) continue;
    const total = sim.rng.int(drop.min, drop.max);
    if (total > 0) spill(sim, a.id, n.x, n.y, drop.item, total, job === 'chop' ? HARVEST.woodDelay : HARVEST.dropDelay, undefined, (x, y) => atHand(sim, x, y));
  }
}

/**
 * What the quick button would use now: what the player has chosen for it, or else a bandage when badly hurt, or else what helps most with the
 * worse of thirst and hunger. Null when nothing that is carried would help.
 */
export function quickItem(p: Player): ItemId | null {
  if (p.quick && has(p.pack, p.quick)) return p.quick;
  const hurt = p.hp < QUICK.hurtBelow;
  const options: Option[] = [];
  for (const { item } of p.pack) {
    const { kind, use } = ITEMS[item];
    if (!use) continue;
    const ill = (use.health ?? 0) < 0;
    const offer = (urgency: number, gives: number, room: number) => {
      const gain = Math.min(gives, room);
      if (gain >= QUICK.least) options.push({ item, urgency, gives, gain, ill });
    };
    if (kind === 'medicine') {
      if (hurt) offer(-1, use.health ?? 0, PLAYER.maxHealth - p.hp);
      continue;
    }
    for (const need of ['thirst', 'hunger'] as const) {
      const value = p.needs[need];
      // Someone badly hurt takes what makes them ill only once the need already weakens them.
      if (value < (ill && hurt ? NEEDS.weakBelow : QUICK.needBelow)) offer(value, use[need] ?? 0, NEEDS.full - value);
    }
  }
  // The gain only decides between things that are equally urgent.
  const [best] = options.filter((o) => !o.ill || !options.some((other) => spares(other, o))).sort((a, b) => a.urgency - b.urgency || b.gain - a.gain);
  return best?.item ?? null;
}

/** One need that something in the bag would help with. The lower the urgency, the sooner. */
interface Option {
  item: ItemId;
  urgency: number;
  /** What it adds, and how much of that there is room for. */
  gives: number;
  gain: number;
  ill: boolean;
}

/** Whether something harmless is reason enough to leave what makes ill in the bag. A mouthful of berries is not, for someone who needs a drink. */
const spares = (harmless: Option, ill: Option): boolean =>
  !harmless.ill && harmless.gives >= ill.gives * QUICK.worthwhile && harmless.urgency < ill.urgency + QUICK.harmful;

/**
 * Begins to eat, drink or put on what was asked for. Work on a tree or rock can wait, and so can the end of a blow once it has landed. Until
 * then the wish stays, because a press that came in the middle of a fight must not be lost.
 */
function startUse(p: Player, item: ItemId): void {
  if (p.act && !p.act.done && (p.act.kind === 'attack' || p.act.kind === 'use')) return;
  p.wants = null;
  const { use } = ITEMS[item];
  if (use && has(p.pack, item)) p.act = { kind: 'use', t: 0, dur: use.time, done: false, item };
}

/** Only now is it used up, so a meal that a dodge or a blow breaks off is not lost. */
function finishUse(sim: Sim, p: Player, item: ItemId): void {
  if (!take(p.pack, item, 1)) return;
  if (ITEMS[item].kind === 'gadget') return throwDecoy(sim);
  const use = ITEMS[item].use!;
  for (const need of ['hunger', 'thirst', 'warmth'] as const) p.needs[need] = Math.max(0, Math.min(NEEDS.full, p.needs[need] + (use[need] ?? 0)));
  p.stamina = Math.min(staminaCap(p), p.stamina + (use.breath ?? 0));
  const health = use.health ?? 0;
  // Bad food makes ill but never kills, and does not heal someone who is nearly dead either.
  p.hp = Math.min(PLAYER.maxHealth, Math.max(Math.min(p.hp, 1), p.hp + health));
  if (health < 0) p.sinceHurt = 0;
  sim.emit({ type: 'used', item });
}

/** One handful of water into the bag. */
function draw(sim: Sim, p: Player): void {
  const why = keepsOut(p, WATER.item);
  if (why) return sim.emit({ type: 'refused', why });
  stow(p, WATER.item, 1);
  sim.emit({ type: 'pickup', item: WATER.item, n: 1, x: p.x, y: p.y });
}

/** Damage from any source. Returns true if it landed. */
export function hurtPlayer(sim: Sim, damage: number, dx: number, dy: number, by: Cause = 'kept'): boolean {
  const p = sim.state.player;
  if (p.defeated) return false;
  if (p.dodge && p.dodge.t < DODGE.invulnerable) {
    sim.emit({ type: 'dodged', x: p.x, y: p.y });
    return false;
  }
  if (p.grace > 0) return false;
  // Being caught in the middle of a swing hurts more, the same rule as for the Kept, and any hit breaks off whatever the player was doing.
  const dealt = damage * softened(p, by) * (p.act?.kind === 'attack' ? COMBAT.openBonus : 1);
  p.hp -= dealt;
  p.grace = COMBAT.hurtGrace;
  p.sinceHurt = 0;
  p.act = null;
  sim.cough = null;
  moveBody(sim, getArea(p.area), p, dx * COMBAT.playerKnock, dy * COMBAT.playerKnock, PLAYER.radius);
  sim.emit({ type: 'playerHurt', x: p.x, y: p.y, dx, dy, damage: dealt });
  if (p.hp <= 0) defeat(sim, by);
  return true;
}
