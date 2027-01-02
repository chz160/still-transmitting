import { wrongWith } from '../../src/bot/check.ts';
import { gearWrong, KEY_GEAR, letsIn } from '../../src/bot/keygear.ts';
import { atHandFrom, reachOf } from '../../src/bot/reach.ts';
import { CAVES } from '../../src/data/caves.ts';
import { ITEM_IDS, ITEMS, type ItemId } from '../../src/data/items.ts';
import { SITES } from '../../src/data/island.ts';
import type { CaveId } from '../../src/data/places.ts';
import { STRUCTURES } from '../../src/data/structures.ts';
import { GATES, SHIFT, STATION, STATIONS, STATION_IDS, STEP_IDS, STEPS, type LeverId, type PartId, type StationId, type StepId } from '../../src/data/puzzles.ts';
import { DT, PLAYER, TICK_RATE } from '../../src/data/tuning.ts';
import { canStand, obstacleDepth } from '../../src/sim/move.ts';
import { newGame } from '../../src/sim/newGame.ts';
import { Rng } from '../../src/sim/rng.ts';
import { openSave, seal, sumOf } from '../../src/sim/save.ts';
import { Sim } from '../../src/sim/sim.ts';
import { applyNow } from '../../src/sim/systems/commands.ts';
import { pickTarget } from '../../src/sim/systems/context.ts';
import { defeat } from '../../src/sim/systems/needs.ts';
import { canDo, gateOpen, inOpenSafe, isDone, knowsWhy, rightCount } from '../../src/sim/systems/puzzles.ts';
import { bedDry } from '../../src/sim/systems/water.ts';
import { whereabouts } from '../../src/sim/systems/required.ts';
import { hurtStructure, middleOf } from '../../src/sim/systems/structures.ts';
import { rhythmOf } from '../../src/sim/systems/supper.ts';
import { rob } from '../../src/sim/systems/theft.ts';
import type { AreaId, Command, Stack, Structure } from '../../src/sim/types.ts';
import { heightAt } from '../../src/sim/world/area.ts';
import { getArea, mouthOf } from '../../src/sim/world/world.ts';
import { clear, standAt, tryRaise } from './build.ts';
import { untilCell } from './captive.ts';
import { run, scriptedInputs, until } from './inputs.ts';
import { die, next, reload } from './ruins.ts';

/**
 * One game in which everything happens that could lose a thing that it takes to finish, in an order that is drawn from a seed: gathering, building, storing, moving boxes, being robbed, taken,
 * killed anywhere, forgotten, and closing the game in between. What a player does goes through the buttons and commands of the game. Only the ways between two places are skipped, and nobody
 * is about, so that hours pass in a second. After every step the check of the bot (`gearWrong`) has to agree, and whatever it calls within reach has to end up in the bag when a hand reaches
 * for it.
 */

export interface Ordeal {
  /** How often each thing has happened, so that a test can say that it has. */
  did: Record<string, number>;
  survivors: number;
}

const CAVE_IDS = Object.keys(CAVES) as CaveId[];
const JUNK = ITEM_IDS.filter((id) => !ITEMS[id].required && id !== 'satchel');

/** Where a step is done. One without a station of its own is on the way to another, and done at the same one: a question is read where its answer is given. */
const stationFor = (step: StepId): StationId | undefined =>
  STEPS[step].at ?? STATION_IDS.find((s) => STATIONS[s].step === step) ?? STEP_IDS.filter((o) => STEPS[o].needs.includes(step)).map(stationFor).find((s) => s !== undefined);

export function ordeal(seed: number, turns: number, { log, from }: { log?: ((line: string) => void) | undefined; from?: Sim } = {}): Ordeal {
  const rng = Rng.seeded(seed ^ 0x51ab);
  // With dice of its own, so that the games which once found something still go as they did.
  const mood = Rng.seeded(seed ^ 0x205);
  // Or in a game that is there already, on the island, in which nobody is about either from now on.
  let sim = from ?? newGame({ seed, area: 'island', peaceful: true });
  Object.assign(sim.state, { animals: [], visits: null });
  const did: Record<string, number> = {};
  const steps: string[] = [];
  const note = (what: string, more = '') => {
    did[what] = (did[what] ?? 0) + 1;
    steps.push(`${steps.length}: ${what}${more && ` ${more}`}`);
    log?.(steps.at(-1)!);
  };
  const p = () => sim.state.player;
  const bag = () => new Set(p().pack.map((o) => o.item));
  const fail = (why: string): never => {
    throw new Error(`seed ${seed}, ${why}\n  after ${steps.slice(-14).join('\n  ')}`);
  };
  const check = (landed = false) => {
    // The guards of the cell come with whoever is brought there. Fights are for other tests.
    sim.state.kept = [];
    const wrong = gearWrong(sim, { landed });
    if (wrong) fail(wrong);
  };
  const send = (...commands: Command[]) => void applyNow(sim, commands);

  /** The middles of the tiles that can be got to with what is in the bag and from which a hand gets to a place. */
  const beside = (a: AreaId, at: { x: number; y: number }, reach: Uint8Array): { x: number; y: number }[] => {
    const { w } = getArea(a);
    const [x, y] = [Math.floor(at.x), Math.floor(at.y)];
    if (!atHandFrom(getArea(a), reach, at)) return [];
    const h = getArea(a).height;
    return ([[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]] as const).filter(([dx, dy]) => {
      const t = (y + dy) * w + x + dx;
      return reach[t] && !sim.base.blocks(getArea(a), t, 'player') && Math.abs(h[t]! - h[y * w + x]!) <= 1;
    }).map(([dx, dy]) => ({ x: x + dx + 0.5, y: y + dy + 0.5 }));
  };
  /** Everywhere that they can walk to from where they are, without taking anything down. */
  const around = () => reachOf(sim, sim.area, p(), bag(), 'all');
  /** Presses again and again, but looks at what the button says. Close to the mouth of a cave it may lead out, and the next press in again. */
  const tapping = () => ({ action: sim.state.tick % 10 < 5 && pickTarget(sim)?.verb !== 'enter' });

  const goOut = () => {
    if (!sim.area.cave) return true;
    const { spawn } = sim.area;
    const id = p().area;
    // Behind the door of the cell, or behind spores without the mask.
    if (!atHandFrom(sim.area, reachOf(sim, sim.area, p(), bag()), spawn)) return false;
    standAt(sim, spawn.x, spawn.y, Math.PI / 2);
    until(sim, 4, () => p().area !== id, () => ({ action: sim.state.tick % 10 < 5 }));
    if (p().area === id) fail(`nobody gets out of the ${id}`);
    note('out');
    return true;
  };
  const goIn = (id: CaveId): boolean => {
    if (p().area === id) return true;
    if (!goOut()) return false;
    const m = mouthOf(id);
    standAt(sim, m.x, m.y + 1.2, -Math.PI / 2);
    until(sim, 14, () => p().area === id, () => ({ action: sim.state.tick % 60 < 55 }));
    // Growth and rubble take longer than that, and only whoever has the tool.
    if (p().area !== id && !letsIn(sim, id, bag())) return false;
    if (p().area !== id) fail(`nobody gets into the ${id}: the button says ${JSON.stringify(pickTarget(sim))}`);
    note('in', id);
    return true;
  };

  /**
   * Stands beside something and looks at it. What somebody has put down has the button after a box or a journal that is just as near (#172), so if it is not on it there, they step onto it and
   * turn until it is, as a player would. If there is still something to do there, they do that first.
   */
  const turnTo = (item: ItemId, at: { x: number; y: number }, it: { x: number; y: number }) => {
    const a = sim.area;
    const facing = Math.atan2(it.y - at.y, it.x - at.x);
    const h = heightAt(a, Math.floor(at.x), Math.floor(at.y));
    let work = facing;
    for (const [part, turn] of [0, 0.4, 0.7, 1].flatMap((o) => [0, 1, 2, 3, 4, 5, 6, 7].map((i) => [o, i] as const))) {
      const [x, y] = [at.x + (it.x - at.x) * part, at.y + (it.y - at.y) * part];
      if (part && (!canStand(sim, a, x, y, PLAYER.radius, h) || obstacleDepth(sim, a, x, y, PLAYER.radius) > 0)) continue;
      standAt(sim, x, y, facing + (turn * Math.PI) / 4);
      const t = pickTarget(sim);
      if (t?.verb === 'pickup' && t.drop.item === item) return;
      if (t?.verb === 'station' && (['tideSafe', 'sumpCase'] as StationId[]).includes(t.station) && inOpenSafe(sim, STATIONS[t.station].puzzle)?.item === item) return;
      if (!part && t && !t.obstacle && t.verb !== 'store') work = facing + (turn * Math.PI) / 4;
    }
    standAt(sim, at.x, at.y, work);
  };

  /** Goes to the board in the Sump, and pulls levers there: each only if that gets it to where it is wanted. */
  const board = (): boolean => {
    if (!goIn('sump')) return false;
    const it = sim.area.stations.find((s) => s.id === 'sumpBoard')!;
    const reach = around();
    const { w } = sim.area;
    const t = [...reach.keys()].find((o) => reach[o] && !sim.blocks(sim.area, o, 'player') && Math.hypot((o % w) + 0.5 - it.x, Math.floor(o / w) + 0.5 - it.y) < STATION.reach);
    if (t === undefined) return false;
    standAt(sim, (t % w) + 0.5, Math.floor(t / w) + 0.5);
    return true;
  };
  const pullAll = (levers: readonly (LeverId | 'wire')[]) => {
    for (const lever of levers) if (lever === 'wire' ? !isDone(sim, 'sumpWire') : sim.state.sump.up.includes(lever) === (lever === 'mast')) run(sim, DT, { commands: [{ type: 'pull', lever }] });
  };
  /** The next thing that there is to do at a puzzle, with the button and what the page sends. False if they cannot get there now. */
  const solveOn = (id: CaveId): boolean => {
    // A part is of no use any more once it, or the next one that it leads to, is where it belongs.
    const spent = (part?: PartId): boolean => part !== undefined && STEP_IDS.some((s) => isDone(sim, s) && (STEPS[s].fits === part || (STEPS[s].gives && STEPS[s].needs.some((o) => STEPS[o].gives === part) && spent(STEPS[s].gives))));
    const step = mood.pick(STEP_IDS.filter((s) => STEPS[s].puzzle === id && canDo(sim, s) && !spent(STEPS[s].gives)));
    if (STEPS[step].by === 'water' || (step === 'sumpWheel' && !bedDry(sim))) {
      // Both pumps, and then something else for a while: the lever of the mast goes up again in between, as it does for everybody.
      if (!board()) return false;
      const wheel = step === 'sumpWheel';
      // If that lever has been down for a while already, it goes up before the water is where it should be. Whoever sees that pulls it again.
      for (let i = 0; i < 2 && !(wheel ? bedDry(sim) : isDone(sim, step)); i++) {
        pullAll(['wire', 'mast', 'pumpA', 'pumpB']);
        sim.state.tick += (wheel ? 40 : 240) * TICK_RATE;
        run(sim, 0.1);
      }
      if (!wheel) {
        if (!isDone(sim, step)) fail(`${step}: the water has not gone down: ${JSON.stringify(sim.state.sump)} at ${sim.state.tick}`);
        note('puzzle', step);
        return true;
      }
    } else if (STEPS[step].at === 'sumpBoard') {
      if (!board()) return false;
      pullAll(step === 'sumpWire' ? ['wire'] : step === 'sumpMast' ? ['mast'] : ['pumpA']);
      if (!isDone(sim, step)) fail(`${step} cannot be done at the board`);
      note('puzzle', step);
      return true;
    } else if (STEPS[step].by) {
      // Nobody waits for the morning here.
      sim.state.tick += 240 * TICK_RATE;
      run(sim, 0.1);
      note('puzzle', step);
      return true;
    }
    // Nobody can clean anything before they have met the reason for it, at the box or at the lock.
    const why = STEPS[step].puzzle === 'tidewell' && STATIONS[stationFor(step)!].outside && !knowsWhy(sim);
    const station = why ? mood.pick(['tideBox', 'tideScreen'] as const) : stationFor(step)!;
    const done = () => (why ? knowsWhy(sim) : isDone(sim, step));
    const told = why ? `why ${step}` : step;
    if (STATIONS[station].outside ? !goOut() : !goIn(id)) return false;
    const it = sim.area.stations.find((s) => s.id === station)!;
    const reach = around();
    const { w } = sim.area;
    const places = [...reach.keys()].filter((t) => reach[t] && !sim.blocks(sim.area, t, 'player')).map((t) => ({ x: (t % w) + 0.5, y: Math.floor(t / w) + 0.5 })).filter((o) => Math.hypot(o.x - it.x, o.y - it.y) < STATION.reach);
    // Behind the door of the cell. Whether anybody can get there at all is for the check.
    if (!places.length) return false;
    for (const o of places) {
      // The thumb comes up first, and whatever else there is to do there is done on the way.
      for (let i = 0; i < 4; i++) {
        standAt(sim, o.x, o.y, Math.atan2(it.y - o.y, it.x - o.x));
        run(sim, 0.2);
        const t = pickTarget(sim);
        if (t?.verb === 'station' && t.station === station) break;
        until(sim, 2, () => false, tapping);
        if (sim.area.stations.every((s) => s.id !== station)) return false;
        // That thumb may have been on it in the end.
        if (done()) {
          note('puzzle', told);
          return true;
        }
      }
      const t = pickTarget(sim);
      if (t?.verb !== 'station' || t.station !== station) continue;
      until(sim, STATIONS[station].seconds + 2, done, () => ({ action: true }));
      if (!done()) run(sim, 0.1, { commands: [{ type: 'report', count: rightCount(sim.state.seed, id) }, { type: 'ring', rhythm: [...rhythmOf(sim)] }, { type: 'relieve', who: SHIFT.on }] });
      if (!done()) fail(`${told} cannot be done at ${station}`);
      note('puzzle', told);
      return true;
    }
    return fail(`nobody can lay a hand on ${station}: the button says ${JSON.stringify(pickTarget(sim)?.verb)}`);
  };
  /** Goes for one of the things that it takes, wherever that is, with the button or from the page of the box. */
  const gather = (what?: ItemId) => {
    const missing = KEY_GEAR.filter((item) => !bag().has(item));
    if (!missing.length) return;
    const item = what ?? rng.pick(missing);
    const [w] = whereabouts(sim, item);
    if (!w) return fail(`the game does not know where the ${item} is`);
    // What a puzzle keeps has to be got at first, wherever it was left off. Some have had enough in the middle of it, and whatever happens next happens then.
    const { cave } = getArea(w.area);
    if (cave && w.in === 'source' && GATES[cave.id]?.gear === item) {
      for (let i = 0; !gateOpen(sim, cave.id); i++) {
        if (i > STEP_IDS.length) fail(`the puzzle of the ${cave.id} does not come to an end`);
        if (!solveOn(cave.id) || mood.chance(0.1)) return;
      }
    }
    if (getArea(w.area).cave ? !goIn(w.area as CaveId) : !goOut()) return;
    if (!getArea(w.area).cave && !p().area.includes(w.area)) return;
    const [now] = whereabouts(sim, item);
    const places = now ? beside(now.area, now, around()) : [];
    if (!now || !places.length) return;
    let at = places[0]!;
    if (now.in === 'box') {
      const box = sim.state.structures.find((s) => s.id === now.id)!;
      standAt(sim, at.x, at.y);
      send({ type: 'fetch', id: box.id, from: box.box!.findIndex((o) => o.item === item) });
    } else {
      // A wall can stand on the bag of somebody whom nobody remembers. Whoever has built that takes it down again.
      const over = sim.base.at(sim.area, Math.floor(now.y) * sim.area.w + Math.floor(now.x));
      if (over && STRUCTURES[over.kind].blocks === 'all') {
        standAt(sim, at.x, at.y);
        send({ type: 'dismantle', id: over.id });
      }
      // From another side if the button is for something else here. Whatever there is to do there comes first: a journal to read, a tree to fell, water to draw.
      for (let i = 0; i < 12 && !bag().has(item); i++) {
        at = places[i % places.length]!;
        // The thumb comes up first.
        run(sim, 0.4);
        turnTo(item, at, now);
        until(sim, 3, () => bag().has(item), tapping);
      }
    }
    if (bag().has(item)) return note('gather', `${item} (${now.in}, ${now.area})`);
    // The only good reason not to have it now.
    if (p().pack.length < 14) fail(`the ${item} (${now.in}, ${now.area} ${now.x.toFixed(1)}, ${now.y.toFixed(1)}) cannot be taken from ${at.x}, ${at.y}: the button says ${JSON.stringify(pickTarget(sim)?.verb)}`);
    note('too full', item);
    send({ type: 'drop', item: p().pack.find((o) => !ITEMS[o.item].required)?.item ?? 'wood', count: 99 });
  };

  /** A few boxes with something around them: from a box alone to a ring that nobody has left a gate in. */
  const build = () => {
    if (!goOut()) return;
    const site = rng.pick(SITES);
    const [x, y] = [site.x + rng.int(-3, 3), site.y + rng.int(-3, 3)];
    clear(sim, x, y, 6);
    const r = rng.int(1, 3);
    let boxes = 0;
    for (let i = 0; i < rng.int(1, 3); i++) if (tryRaise(sim, 'storage', x + rng.int(1 - r, r - 1), y + rng.int(1 - r, r - 1))) boxes++;
    const [gate, thin] = [rng.chance(0.5), rng.chance(0.3)];
    if (rng.chance(0.7)) for (let i = -r; i <= r; i++) for (const [dx, dy] of [[i, -r], [i, r], [-r, i], [r, i]] as const) if (!thin || rng.chance(0.8)) tryRaise(sim, gate && dx === 0 && dy === r ? 'gate' : rng.pick(['wall', 'stoneWall']), x + dx, y + dy);
    for (let i = 0; i < rng.int(0, 3); i++) tryRaise(sim, rng.pick(['workbench', 'collector', 'dryingRack', 'campfire', 'shelter']), x + rng.int(-r, r), y + rng.int(-r, r));
    // Below it, or as near to that as there is room: where they stood before there may be a wall now.
    const { w } = sim.area;
    let [best, least] = [-1, Infinity];
    reachOf(sim, sim.area, p(), bag()).forEach((on, t) => {
      const far = Math.hypot((t % w) - x, Math.floor(t / w) - y - r - 2);
      if (on && far < least && sim.paths.open(sim.area, t % w, Math.floor(t / w), 'player')) [best, least] = [t, far];
    });
    standAt(sim, (best % w) + 0.5, Math.floor(best / w) + 0.5);
    note('build', `${boxes} boxes at ${x}, ${y}${gate ? '' : ', no gate'}`);
  };

  const boxes = () => sim.state.structures.filter((s) => s.box && s.area === p().area);
  /** Puts them where a hand gets to a piece. Walls do not matter: they have come over them somehow. */
  const at = (s: Structure) => {
    const m = middleOf(s);
    const free = [[1, 0], [-1, 0], [0, 1], [0, -1], [1.5, 1.5], [-1.5, 1.5]].map(([dx, dy]) => ({ x: m.x + dx!, y: m.y + dy! })).find((o) => sim.paths.open(sim.area, Math.floor(o.x), Math.floor(o.y), 'player'));
    if (free) standAt(sim, free.x, free.y);
    return Boolean(free);
  };
  const withBox = (what: string, act: (s: Structure) => string | void) => {
    if (!boxes().length || !goOut()) return;
    // Mostly one that has something in it that counts.
    const good = boxes().filter((s) => s.box!.some((o) => ITEMS[o.item].required));
    const s = rng.pick(good.length && rng.chance(0.6) ? good : boxes());
    if (!at(s)) return;
    note(what, `${act(s) ?? ''} ${s.ruin === undefined ? 'own' : 'ruin'} ${s.box!.map((o) => o.item).join(' ')}`);
  };

  /** Somewhere that they could have walked to, on this map or in a cave that lets them in. */
  const wander = () => {
    if (rng.chance(0.6)) goIn(rng.pick(CAVE_IDS));
    else goOut();
    if (p().held) return;
    const reach = around();
    const a = sim.area;
    // In every second one of these on the border of two rooms or right at the way out.
    const tiles = [...reach.keys()].filter((t) => reach[t] && !sim.base.blocks(a, t, 'player'));
    const doors = a.cave ? tiles.filter((t) => { const bits = a.cave!.rooms[t]!; return (bits & (bits - 1)) !== 0; }) : [];
    const t = rng.pick(doors.length && rng.chance(0.5) ? doors : tiles);
    standAt(sim, (t % a.w) + 0.5, Math.floor(t / a.w) + 0.5, rng.range(-Math.PI, Math.PI));
    note('wander', `${a.id} ${t % a.w}, ${Math.floor(t / a.w)}${doors.includes(t) ? ' (doorway)' : ''}`);
  };

  const junk = (): Stack => {
    const item = rng.pick(JUNK);
    return { item, n: rng.int(1, ITEMS[item].stack) };
  };
  const again = () => {
    sim = reload(sim);
    note('reload');
  };
  /** The game was updated in between, and the maps are not what they were. */
  const refit = () => {
    const saved = seal(sim.state, 1, 'a', 'b');
    for (const id of Object.keys(saved.land)) saved.land[id as AreaId] = 'another';
    const open = openSave({ ...saved, sum: sumOf(saved) }, 'b');
    if (!('state' in open)) return fail(open.problem);
    sim = new Sim(open.state);
    note('new map');
  };
  const maybe = () => {
    if (rng.chance(0.3)) again();
  };

  const end = () => {
    note('die', `${p().area} ${p().x.toFixed(1)}, ${p().y.toFixed(1)}, ${p().captured ? 'taken before' : 'never taken'}, with ${p().pack.filter((o) => ITEMS[o.item].required).map((o) => o.item).join(' ') || 'nothing that counts'}`);
    die(sim, rng.pick(['kept', 'boar', 'thirst', 'warmth']));
    check();
    maybe();
    next(sim);
    check(true);
    const wrong = wrongWith(sim, true);
    if (wrong) fail(wrong);
    maybe();
  };
  const taken = () => {
    if (p().captured) return;
    note('taken', `${p().area}`);
    defeat(sim, 'kept');
    if (rng.chance(0.3)) {
      sim.step({ move: { x: 0, y: 0 }, action: false, dodge: false, quick: false, commands: [] });
      again();
    }
    untilCell(sim);
    check();
    maybe();
    // Some never see their things again, some break the door and have them, and some of those get out.
    if (rng.chance(0.25)) return end();
    const door = sim.area.cave!.doors.map((t) => ({ x: (t % sim.area.w) + 0.5, y: Math.floor(t / sim.area.w) + 0.5 }))[0]!;
    standAt(sim, door.x - 1, door.y, 0);
    until(sim, 8, () => sim.nodeOn(sim.area, Math.floor(door.y) * sim.area.w + Math.floor(door.x)) === null, () => ({ action: true }));
    run(sim, 0.2);
    if (rng.chance(0.3)) return end();
    const heap = sim.area.cave!.heap!;
    if (rng.chance(0.7)) {
      standAt(sim, heap.x, heap.y - 0.4, Math.PI / 2);
      until(sim, 2, () => !p().lost, () => ({ action: sim.state.tick % 10 < 5 }));
      note('pile');
    }
    check();
  };

  const all: readonly [number, () => void][] = [
    [24, () => gather()], [9, build], [12, () => withBox('stash', (s) => {
      for (let i = p().pack.length; i--; ) if (rng.chance(ITEMS[p().pack[i]!.item].required ? 0.6 : 0.2)) send({ type: 'stash', id: s.id, from: i });
    })],
    [3, () => withBox('fetch', (s) => void send({ type: 'fetch', id: s.id, from: rng.int(0, Math.max(0, s.box!.length - 1)) }))],
    [4, () => withBox('take down', (s) => void send({ type: 'dismantle', id: s.id }))],
    [4, () => withBox('move', (s) => {
      const was = [s.x, s.y].join();
      for (let i = 0; i < 12 && [s.x, s.y].join() === was; i++) send({ type: 'relocate', id: s.id, x: s.x + rng.int(-3, 3), y: s.y + rng.int(-3, 3), rot: 0 });
      return was === [s.x, s.y].join() ? 'nowhere' : 'away';
    })],
    [8, () => withBox('break', (s) => void hurtStructure(sim, s, 1e6))],
    [3, () => withBox('rob', (s) => void rob(sim, s))],
    [5, () => {
      for (let i = rng.int(1, 14); i-- && p().pack.length < 14; ) p().pack.push(junk());
      note('hoard');
    }],
    [3, () => {
      if (p().pack.length > 13) return;
      p().pack.unshift({ item: 'satchel', n: 1 });
      while (p().pack.length < 20) p().pack.push(junk());
      note('satchel');
    }],
    [7, () => {
      // Also what the page would never offer.
      const key = p().pack.filter((o) => ITEMS[o.item].required);
      const what = rng.pick(key.length && rng.chance(0.6) ? key : p().pack);
      if (!what) return;
      note('drop', what.item);
      send({ type: 'drop', item: what.item, count: 99 });
      // Goes away, and thinks better of it.
      if (rng.chance(0.5) && goOut() && ITEMS[what.item].required) gather(what.item);
    }],
    [10, wander], [7, taken], [9, end], [4, again], [2, refit],
    [2, () => {
      if (!rng.chance(0.3)) return;
      note('many die');
      for (let i = 0; i < 13; i++) {
        die(sim);
        next(sim);
        check(true);
      }
    }],
    [4, () => {
      const move = scriptedInputs(rng.int(1, 1e6));
      note('play');
      run(sim, 4, () => (p().defeated ? {} : { ...move(), commands: [] }));
      // Whatever grows back does it now.
      sim.state.tick += rng.int(0, 6) * 240 * TICK_RATE;
      run(sim, 1.1);
    }],
  ];
  const sum = all.reduce((n, [w]) => n + w, 0);

  if (!from && rng.chance(0.6)) {
    // Somebody has been everywhere.
    for (const id of CAVE_IDS) sim.state.caves[id] = { rooms: 1, laid: getArea(id).cave!.gear.map((g) => g.item) };
    for (const id of ['island', ...CAVE_IDS] as AreaId[]) for (const n of getArea(id).nodes) if (n.name && n.kind !== 'spores') sim.nodeChange(id, n.tile).cleared = n.name;
    p().pack.push(...KEY_GEAR.map((item) => ({ item, n: 1 })));
    note('given');
  }
  check();
  for (let i = 0; i < turns; i++) {
    let left = rng.range(0, sum);
    const [, act] = all.find(([w]) => (left -= w) <= 0) ?? all[0]!;
    try {
      act();
    } catch (e) {
      if ((e as Error).message.startsWith(`seed ${seed}`)) throw e;
      throw new Error(`seed ${seed}: ${(e as Error).stack}\n  after ${steps.slice(-14).join('\n  ')}`, { cause: e });
    }
    Object.assign(p(), p().defeated ? {} : { hp: 100, needs: { hunger: 100, thirst: 100, warmth: 100 } });
    check();
  }
  return { did, survivors: p().nth };
}
