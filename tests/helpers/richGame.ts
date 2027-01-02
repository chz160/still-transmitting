import { DECOY } from '../../src/data/gear.ts';
import { KEPT } from '../../src/data/enemies.ts';
import { STRUCTURES } from '../../src/data/structures.ts';
import { newGame } from '../../src/sim/newGame.ts';
import type { Sim } from '../../src/sim/sim.ts';
import { spawnAnimal } from '../../src/sim/systems/animals.ts';
import { turnOf } from '../../src/sim/systems/attention.ts';
import { spill } from '../../src/sim/systems/drops.ts';
import { spawnKept } from '../../src/sim/systems/kept.ts';
import { bind } from '../../src/sim/systems/keptGroup.ts';
import { getArea } from '../../src/sim/world/world.ts';
import type { Animal, AreaId, PlayerAct } from '../../src/sim/types.ts';
import { camp, mark, standAt } from './build.ts';
import { scriptedInputs } from './inputs.ts';

/** Level ground for a camp, by its middle, and how far west of that the Kept stand. On the island a fallen tree lies farther west. */
const GROUNDS = { test: { x: 23, y: 14, west: 6.5 }, island: { x: 72, y: 110, west: 4.5 } };
/** The maps that a stored game lies on. A game on the island is what players have. The other one is what the oldest versions knew. */
export const MAPS = ['test', 'island'] as const satisfies readonly AreaId[];

/**
 * A game with something in every field that a save can have. It is what `npm run save:fixture` stores for a new version, so whoever adds a field
 * gives it a value here. The test of the saves names the fields that are missing.
 */
export function richGame(act: PlayerAct['kind'] = 'work', area: (typeof MAPS)[number] = 'test'): Sim {
  const sim = newGame({ seed: 7, area, difficulty: 'hard' });
  const { x: X, y: Y, west } = GROUNDS[area];
  const s = sim.state;
  const p = s.player;
  // Some of the trees around the camp are gone, others only hit.
  const near = sim.area.nodes.map((n) => ({ n, d: Math.hypot(n.x - X, n.y - Y) })).filter(({ d }) => d < 14).sort((a, b) => a.d - b.d);
  for (const { n, d } of near) Object.assign(sim.nodeChange(area, n.tile), d < 10 ? { back: 20_000 + n.tile } : { hp: 20 });
  const pieces = camp(sim, X, Y);
  const one = (kind: string) => pieces.find((o) => o.kind === kind)!;
  Object.assign(one('campfire'), { burns: 9000 });
  Object.assign(one('storage'), { box: [{ item: 'wood', n: 20 }, { item: 'torch', n: 1, wear: 41.5 }] });
  Object.assign(one('dryingRack'), { hung: [4000, 9000] });
  Object.assign(one('spikeTrap'), { ready: 6000 });
  Object.assign(one('wall'), { hp: 31.25 });
  standAt(sim, X - 0.5, Y - 1.5);
  // A minute and a half of somebody running about in the camp.
  const next = scriptedInputs(7);
  for (let i = 0; i < 2700; i++) {
    p.hp = Math.max(p.hp, 40);
    sim.step({ ...next(), commands: [] });
  }
  standAt(sim, X - 0.5, Y - 1.5, 0.75);
  Object.assign(one('snare'), { caught: true });
  p.pack = [{ item: 'stoneAxe', n: 1 }, { item: 'wood', n: 7 }, { item: 'torch', n: 1, wear: 77.25 }, { item: 'berries', n: 4 }, { item: 'bandage', n: 2 }, { item: 'rawMeat', n: 2 }, { item: 'bow', n: 1 }, { item: 'arrow', n: 9 }];
  // In the middle of the rain, with fog on its way.
  Object.assign(p, { weapon: 'torch', quick: 'berries', soaked: 12.5 });
  s.weather = { now: 'rain', since: s.tick - 2400, until: s.tick + 600, next: 'fog', turn: 3 };
  const ghost = mark(sim, 'dryingRack', X - 2, Y - 3);
  ghost.put.wood = 2;

  s.kept = [];
  s.groups = {};
  const all = (['breaker', 'caller', 'watcher', 'watcher', 'hollow'] as const).map((type, i) => spawnKept(sim, type, X - west + i * 3, Y + 11.5));
  const [breaker, caller, lying, other, blind] = all as [typeof all[0], typeof all[0], typeof all[0], typeof all[0], typeof all[0]];
  bind(sim, all.slice(0, 4), true);
  Object.assign(breaker, { mode: 'wreck', prey: one('gate').id, spared: [{ id: one('storage').id, until: s.tick + 400 }], route: [{ x: X - 4.5, y: Y + 10.5 }], plan: 1.5, grudge: 2 });
  Object.assign(caller, { mode: 'call', t: 0.5, until: 2, callIn: 12.5 });
  Object.assign(lying, { mode: 'down', t: 1, until: 30, hp: 0 });
  Object.assign(other, { mode: 'fetch', ward: lying.id, hp: KEPT.watcher.hp - 11 });
  Object.assign(blind, { mode: 'hunt', heard: { x: X - 2.5, y: Y + 6.5 }, quiet: 1, until: 1, post: { x: X - 1, y: Y + 9 } });
  s.groups[breaker.group]!.down = 1;

  // On the island these are there besides those that live on it.
  const [feeding, running, boar, dead] = (['crab', 'deer', 'boar', 'hare'] as const).map((kind, i) => spawnAnimal(sim, kind, X - west + 1.5 + i * 3, Y + 13)) as [Animal, Animal, Animal, Animal];
  Object.assign(feeding, { way: 0.5, until: 3, stuck: 0.1, spares: 12.5 });
  Object.assign(running, { mode: 'flee', fright: 'kept', from: { x: X - west, y: Y + 11.5 }, way: 1.25, steer: 0.2, t: 0.5, hp: 20 });
  Object.assign(boar, { mode: 'charge', angry: 8.5, t: 0.2, nerve: 0.4 });
  Object.assign(dead, { mode: 'down', hp: 0, t: 1 });
  s.gone = [{ kind: 'hare', back: s.tick + 30_000 }];

  s.drops = [];
  spill(sim, area, p.x + 2, p.y, 'wood', 3);
  spill(sim, area, p.x + 2, p.y, 'torch', 1, 0.4, 12.5);
  spill(sim, area, p.x + 0.2, p.y, 'stone', 1, 0);
  Object.assign(s.drops[1]!, { wanted: true });
  Object.assign(s.drops[2]!, { shed: true, left: true });
  s.arrows = [{ id: sim.id(), area, x: X - 3, y: Y + 6, prevX: X - 3.6, prevY: Y + 6, vx: 18, vy: 0, left: 8, damage: 22, through: true }];
  // One that rattles and one that is still in the air.
  s.decoys = [
    { id: sim.id(), area, x: X - 5, y: Y + 7, from: { x: X - 5, y: Y + 7 }, air: 0, left: 11.5, blows: 2, told: true },
    { id: sim.id(), area, x: X - 6, y: Y + 2, from: { x: X, y: Y }, air: 0.3, left: DECOY.rattles, blows: DECOY.blows, told: false },
  ];
  // Somebody has been to the cells before, and came away without all of their things.
  s.packs = [
    { id: sim.id(), area: 'tidewell', x: 33.5, y: 21.5, pack: [{ item: 'spear', n: 1 }, { item: 'torch', n: 1, wear: 30.5 }, { item: 'feather', n: 3 }], weapon: 'spear', quick: 'torch' },
    { id: sim.id(), area, x: X + 2.5, y: Y + 1.5, pack: [{ item: 'rope', n: 1 }], weapon: null, quick: null, opened: true },
  ];
  s.quiet = s.tick + 300;
  if (s.visits) s.visits.gaveUp = { x: X, y: Y, until: s.tick + 900, quiet: true, told: true };
  s.caves = { tidewell: { rooms: 0b1110, laid: ['machete', 'lantern'] }, rootcellar: { rooms: 0b11, laid: ['steelPick'] } };
  s.known.clues = ['logbook'];
  s.story = { next: s.tick + 1200, heard: true, noted: 1 };
  // The way into the second cave is open, its store as well, and the rubble in it half cleared. Somebody at a post is about to believe their eyes.
  for (const [map, name] of [['island', 'rootcellar'], ['rootcellar', '0-6']] as const) sim.nodeChange(map, getArea(map).nodes.find((n) => n.name === name)!.tile).cleared = name;
  sim.nodeChange('rootcellar', getArea('rootcellar').nodes.find((n) => n.name === '4-5')!.tile).hp = 2;
  const guard = spawnKept(sim, 'watcher', 52.5, 33.5);
  Object.assign(guard, { area: 'rootcellar', mode: 'guard', bold: 0.4, post: { x: 52.5, y: 33.5 } });
  s.noises = [{ kind: 'chop', x: X - 3, y: Y + 6, radius: 14, of: 1 }];
  s.blowAt = s.tick + 12;
  // They came to look round before they came for the camp, and one has been in the box.
  Object.assign(one('storage'), { taken: { item: 'wood', n: 6 } });
  Object.assign(other, { loot: { item: 'wood', n: 6 }, wise: true });
  s.groups[breaker.group]!.errand = { do: 'probe', x: X, y: Y, r: 6, until: s.tick + 900, left: 1 };
  s.attention = { value: 81.5, stage: 'raid', turned: turnOf(sim), loud: { area, x: X - 3, y: Y + 6 }, raid: { since: s.tick - 1500, at: s.tick - 30, from: 0.5, group: breaker.group, over: false, left: ['breaker', 'watcher'] }, came: true };
  s.traces = (['print', 'flag', 'lid'] as const).map((kind, i) => ({ kind, area, x: X - 2.5 + i, y: Y + 3.5, facing: i, until: s.tick + 9000 }));

  // The second survivor of this game. The first had been to the cells as well, and what they had with them has been fetched since.
  Object.assign(p, {
    name: 'Maren Quist', look: { skin: 'olive', hair: 'grey', cut: 'braid', build: 'tall', clothes: 'wine', orange: 'bib', own: 'ropeCoil' }, nth: 2, ashore: { tick: 1200, x: X, y: Y },
    lost: { pack: s.packs[0]!.id, carried: structuredClone(s.packs[0]!.pack) },
    deeds: { since: 1200, beaten: 2, hunted: 1, built: 9, nights: 1, regions: ['coast', 'pinewood'], caves: ['tidewell'], read: ['logbook'], opened: ['island rootcellar'], taken: 2000, out: true, first: { built: { kind: 'campfire', tick: 1500 }, beaten: 1900 }, raids: 1, raided: true, mended: 2, ruins: ['Tomas Farrow'] },
  });
  s.fallen = [{
    nth: 1, name: 'Tomas Farrow', look: { skin: 'tan', hair: 'dark', cut: 'short', build: 'middle', clothes: 'navy', orange: 'vest', own: 'none' }, ashore: { tick: 0, x: X + 1, y: Y + 1 }, until: 1200, cause: 'thirst',
    area, x: X + 2.5, y: Y + 1.5, bags: [{ pack: s.packs[1]!.id, carried: [{ item: 'rope', n: 3 }, { item: 'torch', n: 1, wear: 12.5 }] }], shore: 'coast', region: 'pinewood',
    home: { area, x: X + 9, y: Y + 9, r: 2.5, region: 'pinewood', kinds: ['storage', 'wall', 'shelter'] }, left: 'ruin', dwellers: ['watcher', 'caller'], journal: { area, x: X + 6.5, y: Y + 7.5, read: true }, ring: ['coat'],
    deeds: { since: 600, beaten: 1, hunted: 0, built: 3, nights: 0, regions: ['coast'], caves: ['rootcellar'], read: ['seedJars'], opened: ['rootcellar 0-6'], taken: 900, out: true, first: { built: { kind: 'wall', tick: 700 }, beaten: null }, raids: 0, raided: false, mended: 0, ruins: [] },
  }];

  // What is left of the camp of the first, a little way off, and one of the two who live in it.
  for (const [kind, x, y, rot] of [['wall', 8, 8, 0], ['storage', 10, 7, 0]] as const) {
    const o = mark(sim, kind, X + x, Y + y, rot);
    Object.assign(o, { put: { ...STRUCTURES[kind].cost }, done: true, solid: true, ruin: 1, hp: STRUCTURES[kind].hp * 0.4, ...(kind === 'storage' && { box: [{ item: 'rope', n: 2 }] }) });
  }
  sim.base.refresh();
  const lives = spawnKept(sim, 'watcher', X + 7.5, Y + 10.5);
  Object.assign(lives, { mode: 'guard', post: { x: X + 7.5, y: Y + 10.5 }, ruin: 1 });

  // The fallen tree next to the camp has been found by walking about.
  if (area === 'island') s.known.found.push('tower');

  // They have been as far as the dark in the last room, and Vale has said one thing after the other.
  s.finale = { stage: 4, met: ['vale', 'warden'], talks: ['stranger', 'again'], relays: [s.tick - 30, s.tick + 200, s.tick - 10, s.tick], seeks: true, end: { choice: 'silence', tick: s.tick - 5, by: { nth: 1, name: 'Tomas Farrow' }, at: 'back', told: 1 } };
  // The first cave has its power back since a moment ago, and they have looked at one lamp. Two parts are about, one of them where it was wanted.
  s.puzzles = { tidewell: { steps: { tideWipe1: 900, tideWipe2: 1000, tideWipe3: 1100, tideSun: 1100, tideLever: s.tick - 90, tideAsk: s.tick - 60, tideCount: s.tick - 30 }, seen: ['tidePanel2', 'tideBox', 'tideScreen'], idle: 12.5, day: 2, noted: 5, open: false, by: 'Tomas Farrow' },
    rootcellar: { steps: { rootHandle: 700, rootWind: 760, rootBurnt: 900, rootFit: 950, rootLever: 960, rootBell: s.tick - 400 }, seen: ['rootTable', 'rootBox', 'rootHook', 'towerWinch'], idle: 3.5, day: 2, noted: 63, open: false, by: 'Maren Quist' },
    sump: { steps: { sumpPump: 1000, sumpWire: 1040, sumpMast: 1050, sumpHalf: 2000, sumpWheel: 2100 }, seen: ['sumpGlow', 'sumpBoard'], idle: 1.5, day: 1, noted: 3, open: false, by: null } };
  // The pumps of the Sump run as long as the lever of the mast is down.
  s.sump = { up: ['lamps', 'pumpA', 'pumpB'], mast: s.tick + 400, water: { from: 0.42, since: s.tick - 100 } };
  // They have been called to the table, and one of them is on the way there.
  s.supper = { day: 2, from: s.tick - 400, until: s.tick + 1850 };
  const guest = spawnKept(sim, 'hollow', 43.5, 27.5);
  Object.assign(guest, { area: 'rootcellar', mode: 'comes', until: 1.4, seat: 3, post: { x: 43.5, y: 27.5 } });
  s.parts = { handle: 'held', breaker: 'fitted', wheel: 'held' };
  s.thin = { from: s.tick - 90, until: s.tick + 510, gone: false };

  const rest = { t: 0.1, dur: 0.6, done: false };
  const acts: Record<string, PlayerAct> = {
    attack: { kind: 'attack', ...rest, weapon: 'stoneAxe' },
    chop: { kind: 'chop', ...rest, node: near.at(-1)!.n.tile },
    use: { kind: 'use', ...rest, item: 'berries' },
    work: { kind: 'work', ...rest, verb: 'build', piece: ghost.id },
    fill: { kind: 'fill', ...rest },
    start: { kind: 'start', ...rest, relay: 2 },
    station: { kind: 'station', ...rest, station: 'tidePanel1' },
  };
  Object.assign(p, {
    hp: 63.5, stamina: 41.25, act: acts[act], aim: { on: 'piece', id: ghost.id }, pressed: { verb: 'build', id: ghost.id }, wants: 'bandage', dodge: { t: 0.1, dx: 1, dy: 0 }, dodgeCd: 0.5, sinceHurt: 3, captured: true, held: true,
    needs: { thirst: 21.5, warmth: 55.5, hunger: 67.25 }, warned: { thirst: 1, warmth: 0, hunger: 0 },
  });
  return sim;
}

/** The fields that a single game cannot have all at once: the player does one thing at a time. */
export const ACTS: PlayerAct['kind'][] = ['attack', 'chop', 'use', 'work', 'fill', 'start', 'station'];
