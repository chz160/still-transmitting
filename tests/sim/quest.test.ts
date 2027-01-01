import { describe, expect, it } from 'vitest';
import { Bot } from '../../src/bot/bot.ts';
import { Diary } from '../../src/bot/diary.ts';
import { tidy } from '../../src/bot/layers/bag.ts';
import { GOALS } from '../../src/bot/layers/goals.ts';
import { inherit } from '../../src/bot/layers/quest.ts';
import { Mind, type Layer } from '../../src/bot/mind.ts';
import type { Result } from '../../src/bot/play.ts';
import { spare } from '../../src/bot/work.ts';
import { visible } from '../../src/bot/view.ts';
import { ENDS } from '../../src/data/after.ts';
import { STYLES } from '../../src/data/bot.ts';
import { SITES } from '../../src/data/island.ts';
import type { ItemId } from '../../src/data/items.ts';
import { TIME } from '../../src/data/light.ts';
import type { CaveId } from '../../src/data/places.ts';
import { TICK_RATE } from '../../src/data/tuning.ts';
import { newGame } from '../../src/sim/newGame.ts';
import { cloneState } from '../../src/sim/save.ts';
import { Sim } from '../../src/sim/sim.ts';
import { idleInput } from '../../src/sim/types.ts';
import { getArea, mouthOf } from '../../src/sim/world/world.ts';
import { bare, FIELD, standAt } from '../helpers/build.ts';
import { before } from '../helpers/caver.ts';
import { inTheRoom } from '../helpers/chamber.ts';
import { found, store } from '../helpers/heir.ts';
import { die, plant, put } from '../helpers/ruins.ts';

/** How the automated player gets from cave to cave, also after somebody has died (`bot/layers/quest.ts`). */

/** Lets the bot see somebody die where they are, and the next one come ashore. */
function mourned(sim: Sim, bot: Bot): void {
  bot.think(sim);
  die(sim);
  for (let i = 0; i < 3 && sim.state.player.nth === 1; i++) sim.step(bot.think(sim));
  expect(sim.state.player.nth).toBe(2);
  expect(sim.state.player.pack.some((o) => o.item === 'machete')).toBe(false);
}

/** It does nothing for its camp, so that this takes no longer than it has to. */
function onlyThis(bot: Bot, ...names: string[]): void {
  const all = names.map((n) => GOALS.find((g) => g.name === n)!);
  const quest: Layer = { name: 'goals', think: (m) => all.reduce<ReturnType<Layer['think']>>((act, g) => act ?? g.step(m), null) };
  (bot.layers as Layer[]).splice(bot.layers.findIndex((l) => l.name === 'goals'), 1, quest);
}

const until = (sim: Sim, bot: Bot, days: number, done: () => boolean): boolean => {
  const from = sim.state.tick;
  // Whether it eats and drinks is not what this is about.
  const { needs } = sim.state.player;
  while (Object.assign(needs, { thirst: 80, hunger: 80, warmth: 80 }) && !done() && sim.state.tick - from < days * TIME.day * TICK_RATE && !sim.state.player.defeated) sim.step(bot.think(sim));
  return done();
};

describe('whoever comes after a death gets back what it takes to go on', () => {
  const has = (sim: Sim, ...items: ItemId[]) => items.every((id) => sim.state.player.pack.some((o) => o.item === id));

  it.each([
    ['the bag on the island', 'island', 'tidewell', ['machete', 'lantern'], 0.25],
    ['the bag in a cave that has been opened', 'rootcellar', 'rootcellar', ['machete', 'steelPick'], 0.25],
    ['the bag behind the spores, without the mask', 'choir', 'sump', ['filterMask', 'modulator'], 2],
  ] as const)('%s', (_, area, upTo, items, days) => {
    const sim = found(5, upTo as CaveId);
    const bot = new Bot({ seed: 5, end: 'transmit' });
    const site = SITES[1]!;
    put(sim, area, area === 'island' ? { x: site.x + 0.5, y: site.y + 0.5 } : getArea(area).spawn);
    mourned(sim, bot);
    onlyThis(bot, 'inherit');
    expect(until(sim, bot, days, () => has(sim, ...items)), bot.doing.why).toBe(true);
  });

  it('what lies in a box at home, which is a ruin by then', () => {
    const sim = found(6, 'sump');
    const bot = new Bot({ seed: 6, end: 'transmit' });
    store(sim, SITES[2]!);
    // It was its own home, so it has seen the box.
    for (let i = 0; i < 30; i++) sim.step(bot.think(sim));
    expect(has(sim, 'filterMask')).toBe(false);
    mourned(sim, bot);
    onlyThis(bot, 'inherit', 'choir');
    expect(until(sim, bot, 1, () => has(sim, 'filterMask')), bot.doing.why).toBe(true);
  });

  it('does not go for it in the evening, or hurt, and not at all once the story has ended', () => {
    const sim = found(7, 'rootcellar');
    const bot = new Bot({ seed: 7, end: 'silence' });
    mourned(sim, bot);
    // Ashore it looks around for a moment first.
    for (let i = 0; i < 10 * TICK_RATE; i++) sim.step(bot.think(sim));
    const m = bot.mind;
    const asks = (change: () => void) => {
      change();
      m.perceive(sim);
      return inherit(m);
    };
    expect(asks(() => {})).not.toBeNull();
    expect(asks(() => void (sim.state.player.hp = 40))).toBeNull();
    expect(asks(() => void (sim.state.player.hp = 100))).not.toBeNull();
    expect(asks(() => void (m.decided = true))).toBeNull();
  });
});

describe('what the bot knows', () => {
  /** The same game with everything somewhere else that the player cannot see, and what the game means to do next. */
  const elsewhere = (sim: Sim): Sim => {
    const s = cloneState(sim.state);
    const p = s.player;
    const hidden = (o: { area: string; x: number; y: number }) => o.area !== p.area || !visible(sim, o.x, o.y);
    for (const list of [s.drops, s.packs]) for (const o of list) if (hidden(o)) o.x += 1.5;
    // Good things all around that it would go for, each behind something or outside of the picture.
    for (let k = 0; k < 24; k++) {
      const [d, way] = [4 + (k % 4) * 3, (k * Math.PI) / 12];
      const at = { area: p.area, x: Math.floor(p.x + d * Math.cos(way)) + 0.5, y: Math.floor(p.y + d * Math.sin(way)) + 0.5 };
      if (!hidden(at)) continue;
      s.drops.push({ ...at, id: s.nextId + 100 + k, item: (['bandage', 'wood', 'ration', 'stone', 'herbs'] as const)[k % 5]!, n: 1, delay: 0 });
      s.packs.push({ ...at, id: s.nextId + 200 + k, pack: [{ item: 'machete', n: 1 }], weapon: null, quick: null });
    }
    // What lies in the caves and has not been laid out yet lies there now, in the wrong one.
    if (!s.caves.sump) {
      s.caves.sump = { rooms: 0, laid: ['filterMask', 'modulator'] };
      for (const item of ['filterMask', 'modulator'] as const) s.drops.push({ id: s.nextId + 900, area: 'rootcellar', x: 20.5, y: 20.5, item, n: 1, delay: 0 });
    }
    s.kept = s.kept.filter((k) => k.area === p.area && Math.hypot(k.x - p.x, k.y - p.y) < 30);
    s.animals = s.animals.filter((an) => an.area === p.area && Math.hypot(an.x - p.x, an.y - p.y) < 30);
    s.attention.value = 77;
    if (s.weather.until !== null) s.weather.until += 5000;
    s.rng[0] ^= 1;
    const other = new Sim(s);
    // What has just been seen and heard is the same.
    other.events = sim.events;
    return other;
  };

  it.each([['on the island', () => newGame({ seed: 4, area: 'island' })], ['in a cave that it has just come into', () => before('tidewell', 11)]] as const)('is what can be seen and heard, and nothing of what is hidden (%s)', (_, start) => {
    const sim = start();
    const [bot, other] = [new Bot({ seed: 4, end: 'silence' }), new Bot({ seed: 4, end: 'silence' })];
    for (const b of [bot, other]) if (sim.state.player.pack.length > 2) onlyThis(b, 'tidewell');
    let inside = 0;
    for (let i = 0; i < 40 * TICK_RATE; i++) {
      const input = bot.think(sim);
      const blind = other.think(elsewhere(sim));
      if (JSON.stringify(blind) !== JSON.stringify(input)) expect.fail(`tick ${sim.state.tick}: ${bot.doing.why}, and without what is hidden ${other.doing.why}`);
      sim.step(input);
      if (sim.area.cave) inside++;
    }
    if (sim.state.player.pack.some((o) => o.item === 'spear')) expect(inside).toBeGreaterThan(20 * TICK_RATE);
  });

  it('has nothing of a breath that will never come again, nor of somebody who has died with the root', () => {
    for (const choice of [null, ...ENDS]) {
      const sim = inTheRoom({ stage: 4 });
      sim.step(idleInput());
      if (choice) sim.state.finale.end = { choice, tick: 0, by: { nth: 1, name: 'A' }, at: 'back', told: 1 };
      const m = new Mind({ seed: 1 });
      m.perceive(sim);
      expect(m.view.breath === null, `${choice}`).toBe(choice === 'silence');
      expect(m.view.chamber!.unheard, `${choice}`).toBe(choice !== 'silence');
    }
  });
});

it('whoever is reckless plays with care once somebody has died of it', () => {
  const sim = newGame({ seed: 1, area: 'island' });
  const bot = new Bot({ seed: 1, style: 'reckless' });
  bot.think(sim);
  expect(bot.mind.style).toBe(STYLES.reckless);
  die(sim);
  for (let i = 0; i < 3; i++) sim.step(bot.think(sim));
  expect(sim.state.player.nth).toBe(2);
  bot.think(sim);
  expect(bot.mind.style).toBe(STYLES.careful);
});

it('of two of the same tool the one that is nearly used up goes first, and never one that it has once', () => {
  const sim = newGame({ seed: 1, area: 'island' });
  const p = sim.state.player;
  const m = new Mind({ seed: 1 });
  p.pack = [{ item: 'torch', n: 1, wear: 170 }, { item: 'stoneAxe', n: 1 }, { item: 'torch', n: 1, wear: 20 }, { item: 'wood', n: 30 }];
  m.perceive(sim);
  expect(spare(m)).toBe(2);
  p.pack = [{ item: 'stoneAxe', n: 1 }, { item: 'wood', n: 30 }, { item: 'stoneAxe', n: 1 }];
  m.perceive(sim);
  expect(spare(m)).toBe(2);
  p.pack.pop();
  m.perceive(sim);
  expect(p.pack[spare(m)!]!.item).toBe('wood');
  // With a use for the wood right now it is something good that goes. Before, it threw the wood away that it had come for, picked it up again, and so on for days.
  p.pack.push({ item: 'cookedMeat', n: 10 }, { item: 'rope', n: 6 });
  m.need('wood');
  expect(p.pack[spare(m)!]!.item).toBe('rope');
});

it('throws nothing away in front of the mouth of a cave, where it would have the button before the way in', () => {
  // A game of 34 days: it threw some fibre away there, could not go in for that, and came again every morning.
  const sim = newGame({ seed: 1, area: 'island' });
  const p = sim.state.player;
  const m = new Mind({ seed: 1 });
  p.pack = Array.from({ length: 14 }, () => ({ item: 'leaves' as const, n: 30 }));
  const { x, y } = mouthOf('sump');
  for (const [away, drops] of [[1, false], [3, false], [6, true]] as const) {
    standAt(sim, x, y + away);
    m.perceive(sim);
    expect(m.memory.mouths.has('sump')).toBe(true);
    const act = tidy.think(m);
    expect(act?.commands?.[0]?.type === 'drop', `${away} m away`).toBe(drops);
  }
});

it('puts its fire a little farther off where an old camp leaves no room, and does not come back every minute to look for some', () => {
  const step = (radius: number) => {
    const field = bare(newGame({ seed: 1, area: 'test' }));
    const [x, y] = [FIELD.x + 0.5, FIELD.y + 0.5];
    standAt(field, x, y);
    for (let dy = -7; dy <= 7; dy++) for (let dx = -7; dx <= 7; dx++) if (Math.hypot(dx, dy) <= radius) plant(field, 'snare', FIELD.x + dx, FIELD.y + dy);
    const sim = new Sim(field.state);
    const m = new Mind({ seed: 1 });
    m.perceive(sim);
    m.camp = { x, y };
    const fire = GOALS.find((g) => g.name === 'campfire')!;
    fire.step(m);
    const act = fire.step(m);
    sim.state.tick += 200 * TICK_RATE;
    m.perceive(sim);
    return { act, later: fire.step(m) };
  };
  const { act } = step(2.9);
  const at = act!.commands![0] as { type: string; kind: string; x: number; y: number };
  expect(at).toMatchObject({ type: 'place', kind: 'campfire' });
  expect(Math.hypot(at.x - FIELD.x, at.y - FIELD.y)).toBeGreaterThan(2);
  // None at all: before, it was back 30 s later, from wherever it was.
  expect(step(9)).toEqual({ act: null, later: null });
});

it('feeds a fire that stands on the far side of the camp, and does not turn round between that and its bed', () => {
  const sim = bare(newGame({ seed: 1, area: 'test' }));
  const bot = new Bot({ seed: 1 });
  plant(sim, 'shelter', FIELD.x, FIELD.y);
  const fire = plant(sim, 'campfire', FIELD.x + 6, FIELD.y, { burns: 0 });
  Object.assign(sim.state, { kept: [], animals: [] });
  sim.base.refresh();
  standAt(sim, FIELD.x + 1, FIELD.y + 3);
  sim.state.player.pack = [{ item: 'wood', n: 10 }];
  // By day it sees where the fire is.
  bot.think(sim);
  sim.state.tick = (TIME.duskStarts + 5) * TICK_RATE;
  const alone = bot.layers.find((l) => l.name === 'sleep')!;
  (bot.layers as Layer[]).splice(0, Infinity, alone);
  for (let i = 0; i < 20 * TICK_RATE && !fire.burns; i++) sim.step(bot.think(sim));
  expect(fire.burns, bot.doing.why).toBeGreaterThan(0);
});

it('does not turn round on its way to the box because that leads around something', () => {
  const sim = bare(newGame({ seed: 1, area: 'test' }));
  plant(sim, 'storage', FIELD.x, FIELD.y, { box: [] });
  sim.base.refresh();
  const p = sim.state.player;
  p.pack = Array.from({ length: 13 }, () => ({ item: 'ration' as const, n: 1 }));
  const to = (m: Mind, away: number) => {
    standAt(sim, FIELD.x + 0.5 + away, FIELD.y + 0.5);
    m.perceive(sim);
    return tidy.think(m)?.why ?? null;
  };
  const m = new Mind({ seed: 1 });
  // It sees where the box is, and is too far off to go there for that.
  expect([to(m, 5), to(new Mind({ seed: 1 }), 11)]).toEqual(['takes things to the box', null]);
  expect(to(m, 11)).toBe('takes things to the box');
  // Once it has gone off to something else it begins anew.
  m.stowing = null;
  expect(to(m, 11)).toBeNull();
});

it('goes through a cave again that it knows, if something must still lie there', () => {
  // A captive had been in every room and left the machete where it was, and after that nobody went to look for it: 40 days.
  const sim = before('tidewell', 11);
  const bot = new Bot({ seed: 1 });
  onlyThis(bot, 'tidewell');
  expect(until(sim, bot, 0.2, () => sim.area.cave !== undefined)).toBe(true);
  bot.mind.perceive(sim);
  bot.mind.memory.known.fill(1);
  const { pack } = sim.state.player;
  expect(until(sim, bot, 0.4, () => pack.some((o) => o.item === 'machete') && pack.some((o) => o.item === 'lantern')), bot.doing.why).toBe(true);
});

it('puts down to the spores what a cough takes, which is no blow', () => {
  const sim = newGame({ seed: 1, area: 'island' });
  const m = new Mind({ seed: 1 });
  m.perceive(sim);
  const out = { harm: {}, met: { kept: [], animals: [], weather: [] } } as unknown as Result;
  sim.state.player.hp = 88;
  sim.events = [{ type: 'cough', x: 0, y: 0, dx: 0, dy: 1, damage: 12 }];
  new Diary(out, 1).write(sim, { hp: 100, tick: 0 }, m.view, idleInput(), { layer: 'goals', why: 'walks' });
  expect(out.harm).toEqual({ spores: 12 });
});
