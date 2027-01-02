import { describe, expect, it } from 'vitest';
import { Bot } from '../../src/bot/bot.ts';
import { gearWrong } from '../../src/bot/keygear.ts';
import { AFTER, ENDS, WARNING, type EndId } from '../../src/data/after.ts';
import { ATTENTION, RAID, STAGES, type Stage } from '../../src/data/attention.ts';
import { TIME } from '../../src/data/light.ts';
import { LANDINGS, SITES } from '../../src/data/island.ts';
import type { Region } from '../../src/data/needs.ts';
import { GOALS_AFTER, GOALS_SEEK } from '../../src/data/story.ts';
import { TICK_RATE } from '../../src/data/tuning.ts';
import type { ItemId } from '../../src/data/items.ts';
import { cloneState, hashState } from '../../src/sim/save.ts';
import { Sim } from '../../src/sim/sim.ts';
import { isAway, isHaven } from '../../src/sim/systems/after.ts';
import { stepAttention, turnOf, turnStage } from '../../src/sim/systems/attention.ts';
import { applyNow } from '../../src/sim/systems/commands.ts';
import { pickTarget } from '../../src/sim/systems/context.ts';
import { canChoose, FITS, outside, rootAt, tellWhere } from '../../src/sim/systems/ending.ts';
import { blows, breathAt } from '../../src/sim/systems/hazards.ts';
import { spawnKept } from '../../src/sim/systems/kept.ts';
import { arriveTogether, reinforce } from '../../src/sim/systems/keptArrive.ts';
import { caveLamps, relayRuns } from '../../src/sim/systems/light.ts';
import { isPrey, preyFor } from '../../src/sim/systems/quarry.ts';
import { raidParty } from '../../src/sim/systems/raid.ts';
import { sourceOf, whereabouts } from '../../src/sim/systems/required.ts';
import { goalOf, heardFrom, leadOf } from '../../src/sim/systems/signal.ts';
import { sleep } from '../../src/sim/systems/sleep.ts';
import { middleOf } from '../../src/sim/systems/structures.ts';
import { dayTime } from '../../src/sim/systems/time.ts';
import { talkNow, valeAt } from '../../src/sim/systems/warden.ts';
import { goThrough } from '../../src/sim/systems/ways.ts';
import { setWeather } from '../../src/sim/systems/weather.ts';
import { idleInput, type AreaId, type Command, type SimEvent } from '../../src/sim/types.ts';
import { getArea, mouthOf } from '../../src/sim/world/world.ts';
import { settle, standAt } from '../helpers/build.ts';
import { untilCell } from '../helpers/captive.ts';
import { him, inTheRoom, ROOM } from '../helpers/chamber.ts';
import { run, until } from '../helpers/inputs.ts';
import { finishes } from '../helpers/reach.ts';
import { camp, die, next, plant, put, reload } from '../helpers/ruins.ts';

/** The choice at the root, the way back from both ends, and what is different on the island afterwards (GAME_DESIGN section 1). */

const HEART = getArea('choir').cave!.decor.find((d) => d.kind === 'heart')!;
/** Beside the root, where one gets past the engineer. */
const ROOT = { x: HEART.x + 2.3, y: HEART.y };
const MAST = getArea('island').places.find((p) => p.id === 'mast')!;
const bag = (...items: ItemId[]) => items.map((item) => ({ item, n: 1 }));
const KEYS: ItemId[] = ['machete', 'steelPick', 'filterMask'];

/** He sits, and somebody stands at the root, with the modulator or without it. Their radio has long been heard. */
function atTheRoot({ seed = 1, fit = true } = {}): Sim {
  const sim = inTheRoom({ seed, stage: 4 });
  sim.state.caves.sump = { ...structuredClone(sim.state.caves.choir!), laid: [FITS, 'filterMask'] };
  sim.state.player.pack.push(...bag(...KEYS, ...(fit ? [FITS] : [])));
  sim.state.story.heard = true;
  standAt(sim, ROOT.x, ROOT.y, Math.PI);
  sim.step(idleInput());
  return sim;
}
const send = (sim: Sim, ...commands: Command[]): SimEvent[] => applyNow(sim, commands);
/** Decided, shown, and back on the shore. */
function after(end: EndId, sim = atTheRoot()): Sim {
  send(sim, { type: 'choose', end });
  send(sim, { type: 'left' });
  send(sim, { type: 'return' });
  expect(sim.state.finale.end).toMatchObject({ choice: end, at: 'back' });
  sim.step(idleInput());
  return sim;
}
const during = (sim: Sim, seconds: number, each: (s: Sim) => void = () => {}): SimEvent[] => {
  const all: SimEvent[] = [];
  for (let i = 0; i < seconds * TICK_RATE; i++) {
    each(sim);
    sim.step(idleInput());
    all.push(...sim.events);
  }
  return all;
};
const fine = (s: Sim) => void Object.assign(s.state.player, { hp: 100, needs: { hunger: 90, thirst: 90, warmth: 90 } });
/** To an hour of the day, some days on. */
const hour = (sim: Sim, at: number, day = 5): void => {
  sim.state.tick = Math.round((day * TIME.day + at - TIME.start) * TICK_RATE);
  Object.assign(sim.state.attention, { turned: turnOf(sim), raid: null, came: false });
};

describe('the choice at the root', () => {
  it('is offered at the root once the engineer sits, and to nobody before that or farther off', () => {
    const sim = atTheRoot();
    expect(pickTarget(sim)).toMatchObject({ verb: 'decide' });
    for (const stage of [0, 1, 2, 3] as const) {
      sim.state.finale.stage = stage;
      expect(rootAt(sim), `${stage}`).toBeNull();
    }
    sim.state.finale.stage = 4;
    standAt(sim, ROOT.x + 3, ROOT.y, Math.PI);
    expect(pickTarget(sim)?.verb).not.toBe('decide');
    for (const end of ENDS) expect(canChoose(sim, end)).toBe(false);
  });

  it('needs a press of its own: a thumb that is still down from something else does not open it, nor does it open it twice', () => {
    const sim = atTheRoot();
    sim.state.player.pressed = { verb: 'attack', id: 7 };
    expect(during(sim, 0)).toEqual([]);
    const held = (n: number) => Array.from({ length: n }, () => (sim.step({ ...idleInput(), action: true }), sim.events.filter((e) => e.type === 'root').length)).reduce((a, b) => a + b);
    expect(held(20)).toBe(0);
    sim.step(idleInput());
    expect(held(60)).toBe(1);
    // It only asks. Nothing is chosen by that.
    expect(sim.state.finale.end).toBeNull();
  });

  it('takes the modulator for one of the two, uses it up, and is made once', () => {
    const without = atTheRoot({ fit: false });
    send(without, { type: 'choose', end: 'transmit' });
    expect(without.state.finale.end).toBeNull();
    const sim = atTheRoot();
    expect(send(sim, { type: 'choose', end: 'transmit' })).toEqual([{ type: 'chosen', choice: 'transmit' }]);
    expect(sim.state.finale.end).toMatchObject({ choice: 'transmit', at: 'leaving', by: { nth: 1, name: sim.state.player.name } });
    expect(whereabouts(sim, FITS)).toEqual([]);
    send(sim, { type: 'choose', end: 'silence' });
    expect(sim.state.finale.end!.choice).toBe('transmit');
    // The other one leaves it with whoever has it.
    const silent = atTheRoot();
    send(silent, { type: 'choose', end: 'silence' });
    expect(whereabouts(silent, FITS)).toHaveLength(1);
  });

  it('is not made from anywhere else, by nobody who lies there, and not with a word that is no end', () => {
    const sim = atTheRoot();
    for (const c of [{ type: 'choose', end: 'burn' }, { type: 'choose' }] as unknown as Command[]) send(sim, c);
    standAt(sim, ROOM.vale.x + 1.4, ROOM.vale.y);
    for (const end of ENDS) send(sim, { type: 'choose', end });
    expect(sim.state.finale.end).toBeNull();
    standAt(sim, ROOT.x, ROOT.y);
    die(sim);
    for (const end of ENDS) send(sim, { type: 'choose', end });
    expect(sim.state.finale.end).toBeNull();
  });

  it.each(ENDS)('%s: from then on the world stands still until they come back, also in a game that is closed', (end) => {
    let sim = atTheRoot();
    send(sim, { type: 'choose', end });
    const was = cloneState(sim.state);
    for (const at of ['leaving', 'away'] as const) {
      expect([isAway(sim), sim.state.finale.end!.at]).toEqual([true, at]);
      run(sim, 5, { move: { x: 1, y: 0 }, action: true });
      expect({ ...sim.state, finale: null }).toEqual({ ...was, finale: null });
      sim = reload(sim);
      expect(sim.state.finale.end!.at).toBe(at);
      send(sim, { type: 'left' });
    }
    // Only these two lead on.
    send(sim, { type: 'choose', end: 'silence' }, { type: 'drop', item: 'spear', count: 1 }, { type: 'next' });
    expect({ ...sim.state, finale: null }).toEqual({ ...was, finale: null });
  });

  it('goes on in a game that a scene was skipped in: whoever comes back need not have seen it', () => {
    const sim = atTheRoot();
    send(sim, { type: 'choose', end: 'silence' });
    expect(send(sim, { type: 'return' })).toMatchObject([{ type: 'returned' }]);
    expect(isAway(sim)).toBe(false);
  });
});

it('the endings are told by the hour and the weather on the island, although it begins under rock', () => {
  const sim = inTheRoom({ stage: 4 });
  const at = (seconds: number) => (sim.state.tick = (3 * TIME.day + seconds - TIME.start) * TICK_RATE);
  at(150);
  setWeather(sim, 'clear');
  expect(outside(sim)).toEqual({ hour: 150, dark: 0, rain: 0, clouds: 0 });
  setWeather(sim, 'rain');
  expect(outside(sim)).toEqual({ hour: 150, dark: 0, rain: 1, clouds: 1 });
  setWeather(sim, 'fog');
  expect(outside(sim)).toMatchObject({ rain: 0, clouds: 1 });
  at(400);
  expect(outside(sim)).toMatchObject({ hour: 400, dark: 1 });
});

describe('without the modulator', () => {
  const HOME = SITES.find((s) => s.region === 'pinewood')!;
  /** Every place that it can be in, what is said about it, and where the signal has to lead for it. */
  const PLACES: [string, (sim: Sim) => void, RegExp, 'mouth' | 'there'][] = [
    ['at its place in the Sump, where nobody has been', (sim) => delete sim.state.caves.sump, /^It lies in the Sump, where it has been for years\.$/, 'mouth'],
    ['at its place in the Sump', (sim) => void sim.state.drops.push({ id: sim.id(), ...sourceOf(sim, FITS)!, item: FITS, n: 1, delay: 0 }), /^It lies in the Sump, where/, 'mouth'],
    ['in a box of theirs', (sim) => box(sim), /^It is in one of your boxes, in the Pinewood\.$/, 'there'],
    ['in the box of a ruin', (sim) => {
      box(sim);
      for (const s of sim.state.structures) s.ruin = 1;
      sim.state.fallen = [{ ...fallen(sim), left: 'ruin' }];
      sim.base.refresh();
    }, /^It is in a box in Tomas Farrow’s ruined camp, in the Pinewood\.$/, 'there'],
    ['in the pack of somebody who fell on the island', (sim) => {
      sim.state.packs.push({ id: 900, area: 'island', x: LANDINGS.fen.x, y: LANDINGS.fen.y, pack: bag(FITS), weapon: null, quick: null });
      sim.state.fallen = [fallen(sim, 900)];
    }, /^It is in Tomas Farrow’s pack, in the Drowned Fen\.$/, 'there'],
    ['in the pack of somebody who fell in a cave', (sim) => void sim.state.packs.push({ id: 900, area: 'rootcellar', ...getArea('rootcellar').spawn, pack: bag(FITS), weapon: null, quick: null }), /^It is in the pack of somebody who came before, in the Rootcellar\.$/, 'mouth'],
    ['in their own pack in the cell', (sim) => {
      sim.state.packs.push({ id: 900, area: 'tidewell', ...getArea('tidewell').cave!.heap!, pack: bag(FITS), weapon: null, quick: null });
      sim.state.player.lost = { pack: 900, carried: bag(FITS) };
    }, /^It is in the pack that you lost, in the Tidewell\.$/, 'mouth'],
    ['loose on the ground', (sim) => void sim.state.drops.push({ id: sim.id(), area: 'island', x: LANDINGS.pinewood.x, y: LANDINGS.pinewood.y, item: FITS, n: 1, delay: 0 }), /^It lies on the ground in the Pinewood\.$/, 'there'],
    ['with one of the Kept', (sim) => {
      Object.assign(spawnKept(sim, 'watcher', LANDINGS.coast.x, LANDINGS.coast.y), { area: 'island', loot: { item: FITS, n: 1 } });
    }, /^One of the Kept has it, on the Wreck Coast\.$/, 'there'],
  ];
  const fallen = (sim: Sim, pack = 0) => {
    const p = sim.state.player;
    const at = { area: 'island' as const, x: 60.5, y: 60.5 };
    return { nth: 1, name: 'Tomas Farrow', look: p.look, ashore: p.ashore, until: 10, cause: 'kept' as const, ...at, bags: [{ pack, carried: bag(FITS) }], shore: 'coast' as Region, region: 'pinewood' as Region, home: null, left: null, dwellers: [], ring: [], journal: { ...at, read: false }, deeds: p.deeds };
  };
  function box(sim: Sim): void {
    const p = { ...sim.state.player };
    put(sim, 'island', HOME);
    camp(sim, HOME.x, HOME.y, [bag(FITS)]);
    put(sim, 'choir', p);
  }

  it.each(PLACES)('%s: the page says so, the signal leads there if they want it, and they can fetch it and choose', (_, lay, says, to) => {
    const sim = atTheRoot({ fit: false });
    lay(sim);
    const at: { in?: string; area: AreaId; x: number; y: number } = whereabouts(sim, FITS)[0] ?? sim.state.kept.find((k) => k.loot)!;
    expect(tellWhere(sim)).toMatch(says);
    // Nothing points to it before they have asked.
    expect(leadOf(sim)).toMatchObject({ area: 'choir', item: null });
    send(sim, { type: 'seek' });
    // A pack that is lost with the radio in it would keep the signal quiet, but not once they have been out.
    expect(leadOf(sim)).toMatchObject({ item: FITS });
    expect(goalOf(sim)).toMatch(/^Fetch the modulator for the beacon\. The signal leads out of this cave\.$/);
    expect(heardFrom(sim)).toEqual(sim.area.spawn);
    // And after closing the game.
    expect(reload(sim).state.finale.seeks).toBe(true);

    goThrough(sim, 'choir');
    expect(sim.area.id).toBe('island');
    const mouth = at.area === 'island' ? null : mouthOf(at.area);
    const lead = heardFrom(sim)!;
    if (to === 'mouth') expect(lead).toEqual({ x: mouth!.x, y: mouth!.y });
    else expect([lead.x, lead.y]).toEqual([at.x, at.y]);
    expect(goalOf(sim)).toMatch(to === 'mouth' ? /^Fetch the modulator for the beacon\. It is in the .*, and the signal leads there\.$/ : new RegExp(`^${GOALS_SEEK.here.replaceAll('.', '\\.')}$`));
    // It is really heard, and comes soon.
    sim.state.kept = sim.state.kept.filter((k) => k.loot);
    sim.state.visits = null;
    const heard = during(sim, 20, fine).filter((e) => e.type === 'signal');
    if (at.in === undefined) expect(Math.hypot((heard[0] as { x: number }).x - lead.x, (heard[0] as { y: number }).y - lead.y)).toBeLessThan(80);
    else expect(heard[0]).toMatchObject({ x: lead.x, y: lead.y });

    // They have it: the way back is the one that it was.
    for (const s of sim.state.structures) if (s.box) s.box = [];
    Object.assign(sim.state, { packs: [], drops: [], kept: [] });
    sim.state.player.pack.push(...bag(FITS));
    expect(leadOf(sim)).toMatchObject({ area: 'choir', item: null });
    expect(tellWhere(sim)).toBeNull();
    expect(goalOf(sim)).not.toMatch(/modulator/);
    put(sim, 'choir', ROOT);
    sim.step(idleInput());
    expect(pickTarget(sim)).toMatchObject({ verb: 'decide' });
    send(sim, { type: 'choose', end: 'transmit' });
    expect(sim.state.finale).toMatchObject({ seeks: false, end: { choice: 'transmit' } });
  });

  it('it leads over whatever gear that takes, and only for this survivor', () => {
    const sim = atTheRoot({ fit: false });
    delete sim.state.caves.sump;
    send(sim, { type: 'seek' });
    put(sim, 'island', LANDINGS.coast);
    // The Sump is behind rubble, and the pick lies in a box.
    sim.state.player.pack = sim.state.player.pack.filter((o) => o.item !== 'steelPick');
    const { shut } = sim.area.places.find((p) => p.id === 'sump')!;
    expect(sim.nodeOn(sim.area, shut!)).not.toBeNull();
    sim.state.drops.push({ id: sim.id(), area: 'island', x: LANDINGS.fen.x, y: LANDINGS.fen.y, item: 'steelPick', n: 1, delay: 0 });
    expect(leadOf(sim)).toMatchObject({ item: 'steelPick', at: { x: LANDINGS.fen.x } });
    expect(goalOf(sim)).toBe('Fetch the modulator for the beacon. The steel pick will be of use yet, and the signal leads to where it lies.');
    die(sim);
    next(sim);
    expect(sim.state.finale.seeks).toBe(false);
    expect(goalOf(sim)).not.toMatch(/^Fetch/);
  });

  it('nobody is led there who has it, has decided or has not beaten the engineer', () => {
    for (const change of [(s: Sim) => void s.state.player.pack.push(...bag(FITS)), (s: Sim) => void (s.state.finale.stage = 3)]) {
      const sim = atTheRoot({ fit: false });
      change(sim);
      send(sim, { type: 'seek' });
      expect(sim.state.finale.seeks).toBe(false);
    }
  });
});

describe('back on the island', () => {
  it.each(ENDS)('%s: they put in near their base, with all that they had, and nothing that they have built is lost', (end) => {
    const sim = atTheRoot();
    const site = SITES.find((s) => s.region === 'fen')!;
    put(sim, 'island', site);
    settle(sim, site);
    put(sim, 'choir', ROOT);
    sim.base.refresh();
    sim.step(idleInput());
    const was = cloneState(sim.state);
    after(end, sim);
    const p = sim.state.player;
    expect([p.area, Math.floor(p.x), Math.floor(p.y)]).toEqual(['island', LANDINGS.fen.x, LANDINGS.fen.y]);
    // Rain goes on filling them.
    const still = (all: typeof was.structures) => all.map((s) => ({ ...s, since: 0, water: 0 }));
    expect(still(sim.state.structures)).toEqual(still(was.structures));
    expect(sim.state.packs).toEqual(was.packs);
    expect(p.pack.map((o) => o.item)).toEqual(was.player.pack.map((o) => o.item).filter((o) => end === 'silence' || o !== FITS));
    expect(sim.state.tick - was.tick).toBe(1);
    // Nobody has been waiting there.
    expect(sim.state.quiet).toBeGreaterThan(sim.state.tick + 50 * TICK_RATE);
    // And without a base it is where the first of them came ashore.
    expect([after(end).state.player.x, after(end).state.player.y]).toEqual([LANDINGS.coast.x + 0.5, LANDINGS.coast.y + 0.5]);
  });

  it.each(ENDS)('%s: nothing asks again, nothing leads anywhere, and the journal says what was decided', (end) => {
    const sim = after(end);
    expect(goalOf(sim)).toBe(GOALS_AFTER[end]);
    fine(sim);
    expect(during(sim, 200, fine).filter((e) => e.type === 'signal')).toEqual([]);
    put(sim, 'choir', ROOT);
    sim.step(idleInput());
    expect(him(sim).mode).toBe('down');
    expect(pickTarget(sim)?.verb).not.toBe('decide');
    send(sim, { type: 'choose', end: 'silence' }, { type: 'seek' });
    expect(sim.state.finale).toMatchObject({ seeks: false, end: { choice: end } });
    // One who is taken is told where their things are, and not to find Vale.
    const out = after(end);
    out.state.player.hp = 1;
    Object.assign(out.state.player, { defeated: true, cause: 'kept', sinceHurt: 0 });
    untilCell(out);
    expect(goalOf(out)).toBe(GOALS_AFTER.captive);
  });

  it.each(ENDS)('%s: a game that goes on for days is the same after closing it', (end) => {
    const a = after(end);
    let b = after(end);
    for (let day = 0; day < 3; day++) {
      for (const s of [a, b]) run(s, 170, (o) => (fine(o), { move: { x: Math.cos(o.state.tick / 200), y: Math.sin(o.state.tick / 200) } }));
      b = reload(b);
      expect(hashState(b.state), `${day}`).toBe(hashState(a.state));
    }
    expect(a.state.finale.end).toMatchObject({ choice: end, at: 'back' });
  });
});

describe('silence', () => {
  it('leaves the root dead, the relays dark and nobody in her place, and the engineer sits', () => {
    const sim = after('silence');
    put(sim, 'choir', { x: ROOM.vale.x + 1.4, y: ROOM.vale.y });
    sim.step(idleInput());
    expect(valeAt(sim)).toBeNull();
    expect(pickTarget(sim)?.verb).not.toBe('talk');
    expect(ROOM.relays.some((_, i) => relayRuns(sim, i))).toBe(false);
    expect(caveLamps(sim).some((l) => l.kind === 'heart')).toBe(false);
    const breaths = new Set<number>();
    const all = during(sim, 20, (s) => void (fine(s), breaths.add(breathAt(s)), expect(blows(s)).toBe(false)));
    expect([breaths.size, all.filter((e) => ['swell', 'breath', 'met'].includes(e.type))]).toEqual([1, []]);
    expect(him(sim).mode).toBe('down');
  });

  it('nobody is told to wait for a breath that does not come any more', () => {
    const told = (end: EndId) => {
      const sim = after(end);
      const pore = getArea('choir').cave!.hazard!.at[0]!;
      sim.state.caves.choir!.rooms = 1023;
      put(sim, 'choir', pore);
      sim.told = {};
      return during(sim, 1, fine).filter((e) => e.type === 'hazard').length;
    };
    expect([told('silence'), told('transmit')]).toEqual([0, 1]);
  });

  it('halves what adds to their attention, noise, blood and fire, and nothing of what takes from it', () => {
    /** What one minute of the night, or one thing that happens, does to it. */
    const measure = (sim: Sim) => {
      if (sim.area.id !== 'island') put(sim, 'island', LANDINGS.coast);
      const { x, y } = sim.state.player;
      const adds = (event?: SimEvent) => {
        hour(sim, 120);
        sim.state.attention.value = 50;
        sim.events = event ? [event] : [];
        stepAttention(sim);
        return sim.state.attention.value - 50;
      };
      const idle = adds();
      const hit = { type: 'keptHit', id: 1, x, y, dx: 1, dy: 0, damage: 1, dead: false } as const;
      const noise = { felled: { type: 'nodeGone', node: 0, kind: 'pine', dx: 1, dy: 0, x, y }, struck: hit, killed: { ...hit, dead: true } } as const satisfies Record<string, SimEvent>;
      const minute = () => {
        hour(sim, TIME.nightStarts + 20);
        Object.assign(sim.state, { quiet: 1e9 });
        sim.state.attention.value = 50;
        during(sim, 60, fine);
        return sim.state.attention.value - 50;
      };
      const dark = minute();
      plant(sim, 'campfire', Math.floor(x) + 2, Math.floor(y), { burns: 1e9 });
      sim.base.refresh();
      const lit = minute();
      return { gains: { ...Object.fromEntries(Object.entries(noise).map(([k, e]) => [k, adds(e) - idle])), fire: lit - dark } as Record<keyof typeof noise | 'fire', number>, idle, dark };
    };
    const before = measure(atTheRoot());
    const { treeFall, fight, kill } = ATTENTION.gains;
    for (const [what, much] of Object.entries({ felled: treeFall, struck: fight, killed: fight + kill, fire: ATTENTION.fire }) as [keyof typeof before.gains, number][]) {
      expect(before.gains[what], what).toBeCloseTo(much, 6);
      expect(measure(after('silence')).gains[what], `${what}, in silence`).toBeCloseTo(much * AFTER.silence.gains, 6);
      expect(measure(after('transmit')).gains[what], `${what}, with the warning`).toBeCloseTo(much, 6);
    }
    for (const end of ENDS) {
      const now = measure(after(end));
      expect([now.idle, now.dark], end).toEqual([before.idle, before.dark]);
    }
    expect(before.dark).toBeLessThan(-ATTENTION.fades + 0.1);
  });

  it('sends raids of three at most, also those who come back or are called, for days on end', () => {
    const sim = after('silence');
    hour(sim, TIME.nightStarts, 20);
    sim.state.attention.value = ATTENTION.most;
    expect(raidParty(sim)).toEqual(RAID.party.slice(0, 3));
    const strong = atTheRoot();
    strong.state.tick = sim.state.tick;
    strong.state.attention.value = ATTENTION.most;
    expect(raidParty(strong)).toHaveLength(RAID.most);
    put(sim, 'island', SITES[0]!);
    settle(sim, SITES[0]!);
    let raids = 0;
    for (let day = 20; day < 26; day++) {
      hour(sim, TIME.duskStarts - 1, day);
      sim.state.attention.value = 90;
      sim.state.attention.stage = 'raid';
      sim.state.quiet = 0;
      let most = 0;
      during(sim, TIME.day - TIME.duskStarts - 5, (s) => {
        fine(s);
        const { raid } = s.state.attention;
        // Of those who slipped away once there were more.
        if (day === 25 && raid && !raid.group && !raid.over) raid.left = [...RAID.party];
        const all = s.state.kept.filter((k) => raid?.group && k.group === raid.group);
        for (const k of all) if (s.state.tick % 300 === 0) reinforce(s, k);
        most = Math.max(most, s.state.kept.filter((k) => raid?.group && k.group === raid.group).length);
      });
      if (most) raids++;
      expect(most).toBeLessThanOrEqual(3);
    }
    expect(raids).toBeGreaterThan(3);
  });
});

describe('transmit', () => {
  const near = { x: MAST.x + 4, y: MAST.y + 3 };
  const inside = (sim: Sim) => sim.state.kept.filter((k) => k.area === 'island' && k.mode !== 'down' && isHaven(sim, k));

  it('leaves Vale there, who says something else, and the relays bright', () => {
    const sim = after('transmit');
    put(sim, 'choir', { x: ROOM.vale.x + 1.4, y: ROOM.vale.y });
    sim.step(idleInput());
    expect(talkNow(sim)).toBe('stays');
    expect(pickTarget(sim)).toMatchObject({ verb: 'talk' });
    expect(ROOM.relays.every((_, i) => relayRuns(sim, i))).toBe(true);
  });

  it('says its warning at the mast, a line at a time, and nowhere else and in no other world', () => {
    const sim = after('transmit');
    put(sim, 'island', near);
    const said = during(sim, AFTER.transmit.every * WARNING.length + 1, fine).flatMap((e) => (e.type === 'warning' ? [e.line % WARNING.length] : []));
    expect(new Set(said).size).toBe(WARNING.length);
    expect(said.length).toBeLessThanOrEqual(WARNING.length + 1);
    put(sim, 'island', { x: MAST.x + AFTER.transmit.heard + 2, y: MAST.y });
    expect(during(sim, 65, fine).filter((e) => e.type === 'warning')).toEqual([]);
    const silent = after('silence');
    put(silent, 'island', near);
    expect(during(silent, 65, fine).filter((e) => e.type === 'warning')).toEqual([]);
  });

  it('nobody comes near the mast, by day or night, watching or in a raid, and what stands there is whole after days', () => {
    const sim = after('transmit');
    put(sim, 'island', near);
    camp(sim, MAST.x + 4, MAST.y + 8, [bag('spear')]);
    const whole = JSON.stringify(sim.state.structures.map((s) => [s.id, s.hp]));
    for (const stage of ['watch', 'scout', 'probe', 'raid'] as const) {
      hour(sim, TIME.duskStarts - 40, 8);
      Object.assign(sim.state.attention, { value: STAGES[stage] + 5, stage });
      sim.state.quiet = 0;
      // Away from home for one half of it, so that they also could come unseen.
      during(sim, TIME.day - 60, (s) => {
        fine(s);
        if (stage === 'probe' && s.state.tick % 3000 === 0) put(s, 'island', LANDINGS.coast);
        if (stage === 'probe' && s.state.tick % 3000 === 1500) put(s, 'island', near);
        // The edge itself is where they turn round.
        for (const k of inside(s)) expect(Math.hypot(k.x - MAST.x, k.y - MAST.y), `${stage} ${k.type} ${k.mode}`).toBeGreaterThan(AFTER.transmit.haven - 1.5);
      });
      expect(JSON.stringify(sim.state.structures.map((s) => [s.id, s.hp])), stage).toBe(whole);
    }
    expect(sim.state.player.captured).toBe(false);
  });

  it('whoever is after somebody who goes in there gives up, also a raid, and does not strike any more', () => {
    const sim = after('transmit');
    hour(sim, TIME.nightStarts + 5);
    put(sim, 'island', near);
    sim.state.quiet = 1e9;
    const p = sim.state.player;
    // They are already inside, as if the choice had been made in this moment.
    for (const type of ['breaker', 'watcher'] as const) Object.assign(spawnKept(sim, type, p.x + 1.2, p.y + (type === 'breaker' ? 0.6 : -0.6)), { mode: 'charge', until: 2 });
    const all = during(sim, 30, (s) => void (s.state.player.needs.warmth = 90));
    expect(all.filter((e) => e.type === 'playerHurt')).toEqual([]);
    expect(inside(sim)).toEqual([]);
    // Outside of it they are as they were.
    const out = after('transmit');
    hour(out, 100);
    put(out, 'island', LANDINGS.coast);
    Object.assign(spawnKept(out, 'watcher', LANDINGS.coast.x + 2, LANDINGS.coast.y), { mode: 'charge', until: 2 });
    expect(during(out, 20).some((e) => e.type === 'playerHurt')).toBe(true);
  });

  it('nor does anybody take the way through it to somebody on the other side', () => {
    const through = (end: EndId | null) => {
      const far = AFTER.transmit.haven + 4;
      let deepest = Infinity;
      for (const angle of [0, 1, 2, 3, 4, 5]) {
        const sim = end ? after(end) : atTheRoot();
        hour(sim, 120);
        put(sim, 'island', { x: MAST.x + Math.cos(angle) * far, y: MAST.y + Math.sin(angle) * far });
        Object.assign(sim.state, { quiet: 1e9, kept: [] });
        const at = { x: MAST.x - Math.cos(angle) * far, y: MAST.y - Math.sin(angle) * far };
        if (!sim.paths.open(sim.area, Math.floor(at.x), Math.floor(at.y))) continue;
        const k = Object.assign(spawnKept(sim, 'watcher', at.x, at.y), { area: 'island' });
        during(sim, 25, (s) => {
          fine(s);
          // Set on it from the first moment on, for as long as nothing else has made up its mind.
          if (k.mode !== 'flee') Object.assign(k, { mode: 'charge', t: 0, until: 9, bold: 1, heard: { x: s.state.player.x, y: s.state.player.y } });
          deepest = Math.min(deepest, Math.hypot(k.x - MAST.x, k.y - MAST.y));
        });
      }
      return deepest;
    };
    expect(through('transmit')).toBeGreaterThan(AFTER.transmit.haven - 0.5);
    expect(through(null)).toBeLessThan(AFTER.transmit.haven - 4);
  });

  it('a raid that is due while they are there is over for that night, and one can sleep after it', () => {
    const sim = after('transmit');
    put(sim, 'island', near);
    camp(sim, MAST.x + 4, MAST.y + 8);
    hour(sim, TIME.duskStarts + 1);
    Object.assign(sim.state.attention, { value: 90, stage: 'raid', raid: { since: sim.state.tick, at: sim.state.tick + 300, from: 0, group: 0, over: false } });
    sim.state.quiet = 0;
    const all = during(sim, 20, fine);
    expect(all.filter((e) => e.type === 'raid')).toEqual([]);
    expect(sim.state.attention.raid).toMatchObject({ over: true });
    for (let seed = 0; seed < 12; seed++) {
      const s = new Sim(cloneState(sim.state));
      s.state.seed = seed;
      fine(s);
      sleep(s, s.state.structures.find((o) => o.kind === 'shelter')!, undefined);
      expect(s.events.find((e) => e.type === 'woke')).toMatchObject({ by: 'dawn' });
      expect(dayTime(s)).toBeLessThan(40);
    }
  });

  /** The night after the raid of the test above is quiet for everybody. Here nobody has come yet, so all that keeps them away from the sleeper is the place. */
  it.each(['scout', 'probe', 'raid'] as const)('whoever sleeps there is not woken by them, at stage "%s", and elsewhere they are', (stage) => {
    const woken = (end: EndId | null, x: number, y: number) => {
      const sim = end ? after(end) : atTheRoot();
      put(sim, 'island', { x, y: y - 5 });
      const shelter = camp(sim, x, y).find((s) => s.kind === 'shelter')!;
      hour(sim, TIME.nightStarts + 1);
      Object.assign(sim.state.attention, { value: STAGES[stage] + 5, stage });
      sim.state.visits = { lull: 0, gaveUp: null };
      let n = 0;
      for (let seed = 0; seed < 40; seed++) {
        const s = new Sim(cloneState(sim.state));
        s.state.seed = seed;
        fine(s);
        expect(s.state.attention.raid).toBeNull();
        sleep(s, shelter);
        const { by } = s.events.find((e) => e.type === 'woke') as { by: string };
        if (by === 'kept') n++;
        else expect([by, dayTime(s) < 40]).toEqual(['dawn', true]);
      }
      return n;
    };
    expect(woken('transmit', MAST.x + 4, MAST.y + 8)).toBe(0);
    expect(woken(null, MAST.x + 4, MAST.y + 8)).toBeGreaterThan(0);
    expect(woken('transmit', LANDINGS.coast.x, LANDINGS.coast.y)).toBeGreaterThan(0);
  });

  describe('what is built there is left alone when nobody is there to see', () => {
    /** What all nights together leave: signs around the base, what is gone from the boxes, and pieces that were struck, by whether they stand in the zone. */
    const nights = (end: EndId | null, at: { x: number; y: number }, stage: 'scout' | 'probe' | 'raid') => {
      const sum = { signs: 0, robbed: 0, struck: { inside: 0, outside: 0 } };
      for (let seed = 1; seed <= 10; seed++) {
        const sim = end ? after(end, atTheRoot({ seed })) : atTheRoot({ seed });
        put(sim, 'island', LANDINGS.coast);
        // Boxes on both sides that a hand gets to, no fire that would keep anybody off, and walls.
        for (const [dx, dy] of [[-5, 0], [5, 0], [0, -6], [0, 6]] as const) plant(sim, 'storage', Math.floor(at.x) + dx, Math.floor(at.y) + dy, { box: [{ item: 'wood', n: 20 }] });
        for (const [dx, dy] of [[-3, -2], [3, 2], [-2, 4], [2, -4]] as const) plant(sim, 'wall', Math.floor(at.x) + dx, Math.floor(at.y) + dy);
        plant(sim, 'shelter', Math.floor(at.x), Math.floor(at.y));
        sim.base.refresh();
        const was = cloneState(sim.state).structures;
        // They were in a cave from before dusk until after dawn.
        hour(sim, TIME.nightStarts + 60);
        Object.assign(sim.state.attention, { value: STAGES[stage] + 5, stage });
        put(sim, 'tidewell', getArea('tidewell').spawn);
        Object.assign(sim.state, { visits: { lull: 0 }, kept: [] });
        sim.state.tick += (TIME.day - TIME.nightStarts - 60) * TICK_RATE;
        turnStage(sim);
        expect(sim.state.attention.turned).toBe(turnOf(sim));
        sum.signs += sim.state.traces.length;
        for (const s of was) {
          const now = sim.state.structures.find((o) => o.id === s.id)!;
          if (JSON.stringify(now.box) !== JSON.stringify(s.box)) sum.robbed++;
          if (now.hp < s.hp || JSON.stringify(now.box) !== JSON.stringify(s.box)) sum.struck[Math.hypot(middleOf(s).x - MAST.x, middleOf(s).y - MAST.y) < AFTER.transmit.haven ? 'inside' : 'outside']++;
        }
      }
      return sum;
    };
    const HERE = { x: MAST.x + 4, y: MAST.y + 6 };

    it.each(['scout', 'probe', 'raid'] as const)('a base in the zone, after a night in a cave at stage "%s"', (stage) => {
      expect(nights('transmit', HERE, stage)).toEqual({ signs: 0, robbed: 0, struck: { inside: 0, outside: 0 } });
      // The same base in a world in which nobody has decided.
      const before = nights(null, HERE, stage);
      expect(before.signs).toBeGreaterThan(20);
      if (stage === 'scout') return;
      expect(before.robbed).toBeGreaterThan(0);
      expect(before.struck.inside).toBeGreaterThan(before.robbed);
    });

    it('of a base that stands across the edge, only what is outside', () => {
      const edge = { x: MAST.x + AFTER.transmit.haven + 1.5, y: MAST.y };
      const now = nights('transmit', edge, 'probe');
      expect(now.struck.inside).toBe(0);
      expect(now.struck.outside).toBeGreaterThan(0);
      expect(nights(null, edge, 'probe').struck.inside).toBeGreaterThan(0);
    });
  });

  it('a Breaker outside does not go for what stands inside, nor reaches over the edge to it', () => {
    const attack = (end: EndId | null, from: number) => {
      const sim = end ? after(end) : atTheRoot();
      hour(sim, 120);
      put(sim, 'island', LANDINGS.coast);
      sim.state.quiet = 1e9;
      const wall = plant(sim, 'wall', Math.floor(MAST.x + from), Math.floor(MAST.y));
      sim.base.refresh();
      const k = Object.assign(spawnKept(sim, 'breaker', wall.x + 3.5, wall.y + 0.5), { area: 'island' });
      return { goes: preyFor(sim, k)?.id === wall.id, may: isPrey(sim, k, wall) };
    };
    expect(attack('transmit', AFTER.transmit.haven - 2)).toEqual({ goes: false, may: false });
    expect(attack(null, AFTER.transmit.haven - 2)).toEqual({ goes: true, may: true });
    expect(attack('transmit', AFTER.transmit.haven + 1)).toEqual({ goes: true, may: true });
  });

  it('nobody sets out for somebody who stays there, at any stage, by day or by night', () => {
    const came = (end: EndId | null, stage: Stage) => {
      const sim = end ? after(end) : atTheRoot();
      put(sim, 'island', near);
      hour(sim, 45, 8);
      Object.assign(sim.state.attention, { value: STAGES[stage] + 5, stage });
      Object.assign(sim.state, { quiet: 0, kept: [] });
      let n = 0;
      // The stage of the day until dusk, and what comes of it then until the middle of the night.
      during(sim, TIME.day - 100, (s) => {
        fine(s);
        s.state.attention.value = STAGES[stage] + 5;
        n = Math.max(n, s.state.kept.filter((k) => k.area === 'island').length);
      });
      return n;
    };
    for (const stage of ['watch', 'probe'] as const) {
      expect(came('transmit', stage), stage).toBe(0);
      expect(came(null, stage), stage).toBeGreaterThan(0);
    }
  });

  it('nobody is put down in it by any way of coming', () => {
    const sim = after('transmit');
    put(sim, 'island', { x: MAST.x - AFTER.transmit.haven - 5, y: MAST.y });
    for (let i = 0; i < 30; i++) for (const k of arriveTogether(sim, ['watcher', 'breaker', 'caller'])) expect(isHaven(sim, k)).toBe(false);
  });
});

describe('permanent death', () => {
  it('in the fight: the next survivor finds him as he was left, beats him and decides', () => {
    const sim = atTheRoot();
    sim.state.finale.stage = 2;
    run(sim, 1);
    die(sim);
    next(sim);
    expect(sim.state.finale).toMatchObject({ stage: 2, end: null });
    expect(finishes(sim)).toBe(true);
    // What the last one had with them can be found, and the page would say where.
    expect(whereabouts(sim, FITS)).toHaveLength(1);
    expect(tellWhere(sim)).toMatch(/’s pack, in the Choir\.$/);
    sim.state.packs = [];
    put(sim, 'choir', ROOT);
    sim.state.finale.stage = 4;
    sim.step(idleInput());
    sim.state.player.pack.push(...bag(FITS));
    expect(pickTarget(sim)).toMatchObject({ verb: 'decide' });
    send(sim, { type: 'choose', end: 'transmit' });
    expect(sim.state.finale.end).toMatchObject({ choice: 'transmit', by: { nth: 2 } });
  });

  it('between the fight and the choice: he sits, nothing is decided, and the next one can', () => {
    const sim = atTheRoot();
    send(sim, { type: 'seek' });
    die(sim);
    next(sim);
    expect(sim.state.finale).toMatchObject({ stage: 4, end: null, seeks: false });
    expect(finishes(sim)).toBe(true);
    put(sim, 'choir', ROOT);
    sim.step(idleInput());
    // What lies there can be taken first.
    expect(pickTarget(sim)).toMatchObject({ verb: 'recover' });
    sim.state.packs = [];
    sim.step(idleInput());
    expect([him(sim).mode, pickTarget(sim)?.verb]).toEqual(['down', 'decide']);
    send(sim, { type: 'choose', end: 'silence' });
    expect(sim.state.finale.end).toMatchObject({ choice: 'silence', by: { nth: 2, name: sim.state.player.name } });
  });

  it.each(ENDS)('after the ending (%s): the next one is told once what was decided and by whom, and nothing asks again', (end) => {
    let sim = after(end);
    const { name } = sim.state.player;
    // They know it themselves.
    expect(during(sim, 30, fine).filter((e) => e.type === 'decided')).toEqual([]);
    die(sim);
    next(sim);
    expect(during(sim, 5, fine).filter((e) => e.type === 'decided')).toEqual([]);
    expect(during(sim, 20, fine).filter((e) => e.type === 'decided')).toEqual([{ type: 'decided', choice: end, by: name }]);
    sim = reload(sim);
    expect(during(sim, 30, fine).filter((e) => e.type === 'decided')).toEqual([]);
    expect(goalOf(sim)).toBe(GOALS_AFTER[end]);
    put(sim, 'choir', ROOT);
    sim.step(idleInput());
    expect(rootAt(sim)).toBeNull();
  });
});

it('raids, a capture and the way out of the cell go on in either world as before', () => {
  for (const end of ENDS) {
    const sim = after(end);
    hour(sim, TIME.duskStarts + 1);
    Object.assign(sim.state.attention, { value: 90, stage: 'raid', raid: { since: sim.state.tick, at: sim.state.tick + 300, from: 0, group: 0, over: false } });
    sim.state.quiet = 0;
    expect(until(sim, 60, (s) => s.events.some((e) => e.type === 'raid'), () => ({}))).toBeGreaterThan(0);
    Object.assign(sim.state.player, { defeated: true, cause: 'kept', sinceHurt: 0 });
    untilCell(sim);
    expect(sim.state.player).toMatchObject({ area: 'tidewell', held: true, captured: true });
    put(sim, 'tidewell', getArea('tidewell').spawn);
    goThrough(sim, 'tidewell');
    expect([sim.area.id, sim.state.player.held]).toEqual(['island', false]);
  }
});

describe('the bot at the root', () => {
  /** By nothing but its input, as `play` asks it. */
  const plays = (sim: Sim, end: EndId | undefined, seconds: number, each: (s: Sim) => void = () => {}): Set<string> => {
    const bot = new Bot({ seed: 1, ...(end && { end }) });
    const why = new Set<string>();
    for (let i = 0; i < seconds * TICK_RATE && sim.state.finale.end?.at !== 'back'; i++) {
      each(sim);
      sim.step(bot.think(sim));
      why.add(bot.doing.why);
    }
    return why;
  };

  it.each(ENDS)('%s: hears Vale out, chooses at the root and comes back to the shore, and nothing that it takes to finish is missing', (end) => {
    const sim = atTheRoot();
    plays(sim, end, 60);
    expect(sim.state.finale).toMatchObject({ talks: ['after', 'ends'], end: { choice: end, at: 'back' } });
    expect(sim.state.player.area).toBe('island');
    expect(gearWrong(sim, { given: true })).toBeNull();
    // One that has been fitted must not be anywhere else, or the game has made a second.
    sim.state.drops.push({ ...sim.state.drops[0]!, id: 9999, item: 'modulator', n: 1, area: 'island', x: sim.state.player.x, y: sim.state.player.y });
    if (end === 'transmit') expect(gearWrong(sim, { quick: true })).toMatch(/modulator has been fitted/);
  });

  it('without the modulator asks once where it is, and does not stand there until it has it', () => {
    const sim = atTheRoot({ fit: false });
    let asked = 0;
    const why = plays(sim, 'transmit', 60, (s) => void (asked += s.events.filter((e) => e.type === 'root').length));
    expect(asked).toBe(1);
    expect(why).toContain('asks where the modulator is');
    expect(sim.state.finale).toMatchObject({ seeks: true, end: null });
  });

  it('leaves the root alone if nobody has told it what to choose', () => {
    const sim = atTheRoot();
    plays(sim, undefined, 40);
    expect(sim.state.finale.end).toBeNull();
  });
});
