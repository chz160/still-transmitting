import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { RADIO_SAID, type RadioWord } from '../../src/data/music.ts';
import { CARD_IDS, CARD_RULE, CARDS, IN_FOG, LINES, NEED_CARDS, PROMPTS, RAIN_CARD, SHUT_IN, TAKE_DOWN, type CardId } from '../../src/data/teaching.ts';
import { TIME } from '../../src/data/light.ts';
import { TICK_RATE } from '../../src/data/tuning.ts';
import { keepTold, readTold } from '../../src/platform/told.ts';
import { cloneState, hashState } from '../../src/sim/save.ts';
import { Sim } from '../../src/sim/sim.ts';
import { spawnAnimal } from '../../src/sim/systems/animals.ts';
import { spawnKept } from '../../src/sim/systems/kept.ts';
import { dayTime } from '../../src/sim/systems/time.ts';
import { setWeather } from '../../src/sim/systems/weather.ts';
import { leaveTrace } from '../../src/sim/systems/traces.ts';
import type { Need } from '../../src/data/needs.ts';
import { NEED_IDS } from '../../src/sim/systems/needs.ts';
import { idleInput, type Input, type SimEvent } from '../../src/sim/types.ts';
import { Cards, type Waits } from '../../src/ui/cards.ts';
import { RadioWords } from '../../src/ui/radio.ts';
import { atStage } from '../helpers/attention.ts';
import { evening } from '../helpers/night.ts';
import { wordsIn } from '../helpers/pupil.ts';

/** When a card stops the game, and that nothing speaks at once with it or twice. How it looks and is closed is in tests/e2e/tips.spec.ts. */

let kept: Record<string, string>;
beforeEach(() => {
  kept = {};
  vi.stubGlobal('localStorage', { getItem: (k: string) => kept[k] ?? null, setItem: (k: string, v: string) => (kept[k] = v) });
});
afterEach(() => vi.unstubAllGlobals());

/** Somebody alone in their base on a quiet afternoon. */
const base = evening('watch', { from: TIME.duskStarts - 120 });
function calm(change: (sim: Sim) => void = () => {}): Sim {
  const sim = new Sim(cloneState(base.state));
  Object.assign(sim.state, { visits: null, kept: [], animals: [], arrows: [], groups: {}, traces: [] });
  Object.assign(sim.state.player, { sinceHurt: 100, needs: { thirst: 90, warmth: 90, hunger: 90 } });
  change(sim);
  return sim;
}
const raid = (sim: Sim, more: object = {}) => {
  atStage(sim, 'raid');
  sim.state.attention.raid = { since: sim.state.tick, at: sim.state.tick + 900, from: 0, group: 0, over: false, ...more };
};
/** What there is to explain, for each card. */
const HAPPENS: Record<CardId, (sim: Sim, cards: Cards) => void> = {
  raid: (s) => raid(s),
  need: (s) => (s.state.player.needs.thirst = 20),
  probe: (s, c) => (atStage(s, 'probe'), c.figure(s)),
  scout: (s, c) => (atStage(s, 'scout'), c.figure(s)),
  flag: (s) => { const p = s.state.player; s.state.traces.push({ kind: 'flag', area: p.area, x: p.x + 1, y: p.y, facing: 0, until: s.state.tick + 9000 }); },
};
const made = () => new Cards(new RadioWords());

/** Goes on for so many seconds without the game doing anything. Returns the first card and after how long it came. */
function waits(cards: Cards, sim: Sim, seconds: number, { input = {}, busy = false, speaks = false, scene = 'missed' }: { input?: Partial<Input>; busy?: boolean; speaks?: boolean; scene?: Waits } = {}): [CardId, number] | null {
  for (let i = 1; i <= seconds * TICK_RATE; i++) {
    const card = cards.step(sim, { ...idleInput(), ...input }, busy, speaks, scene);
    if (card) return [card, i / TICK_RATE];
  }
  return null;
}

describe('the words', () => {
  it('are few: under 12 for a prompt, under 25 for a card with its title', () => {
    for (const { text } of Object.values(PROMPTS)) expect(wordsIn(text), text).toBeLessThan(12);
    for (const { title, text } of [...Object.values(CARDS), ...Object.values(NEED_CARDS), RAIN_CARD]) expect(wordsIn(`${title} ${text}`), text).toBeLessThan(25);
    expect(wordsIn(TAKE_DOWN.text)).toBeLessThan(12);
    expect(wordsIn(SHUT_IN)).toBeLessThan(12);
  });

  it('explain nothing that is for the player to find out', () => {
    const all = JSON.stringify([PROMPTS, CARDS, NEED_CARDS, RAIN_CARD, TAKE_DOWN, SHUT_IN]);
    expect(all).not.toMatch(/Kept|beacon|Vale|signal|choir|clue|expedition|cave/i);
  });
});

describe('a card', () => {
  it.each(CARD_IDS)('comes the first time that it happens, and not again, nor after a reload or for the next survivor: %s', (id) => {
    const cards = made();
    const sim = calm((s) => HAPPENS[id](s, cards));
    // Asking looks at the game and changes nothing.
    const before = hashState(sim.state);
    expect(waits(cards, sim, 20)).toEqual([id, expect.closeTo(CARD_RULE.hands, 1)]);
    expect(hashState(sim.state)).toBe(before);
    cards.read(sim, id);
    cards.begin(true);
    expect(waits(cards, sim, 120)).toBeNull();
    const again = made();
    sim.state.player.nth = 2;
    HAPPENS[id](sim, again);
    expect(waits(again, sim, 120)).toBeNull();
    // Another game, for whoever plays that.
    sim.state.seed++;
    HAPPENS[id](sim, again);
    expect(waits(again, sim, 120)?.[0]).toBe(id);
  });

  it('comes again if the game was closed on it', () => {
    const cards = made();
    const sim = calm((s) => HAPPENS.need(s, cards));
    expect(waits(cards, sim, 20)?.[0]).toBe('need');
    expect(waits(made(), sim, 20)?.[0]).toBe('need');
  });

  const NEVER: Record<string, (sim: Sim) => void> = {
    'one of the Kept is near': (s) => { const p = s.state.player; spawnKept(s, 'watcher', p.x + 12, p.y).mode = 'watch'; },
    'one of them attacks': (s) => { const p = s.state.player; spawnKept(s, 'watcher', p.x + 2, p.y).mode = 'strike'; },
    'an arrow flies': (s) => { const p = s.state.player; s.state.arrows.push({ area: p.area, x: p.x + 9, y: p.y } as never); },
    'a boar is near': (s) => { const p = s.state.player; spawnAnimal(s, 'boar', p.x + 6, p.y); },
    'the player was hurt just now': (s) => (s.state.player.sinceHurt = 2),
    'the player is at work': (s) => (s.state.player.act = { kind: 'chop', t: 0, dur: 1, done: false, node: 1 }),
    'the player dodges': (s) => (s.state.player.dodge = { t: 0, dx: 1, dy: 0 }),
    'the player is down': (s) => (s.state.player.defeated = true),
    'the player is locked up': (s) => (s.state.player.held = true),
    'the player has just woken in the cell': (s) => (s.state.player.waking = 'kept'),
    'the player is in a cave': (s) => (s.state.player.area = 'tidewell'),
  };
  it.each(Object.entries(NEVER))('waits while %s', (_, change) => {
    const cards = made();
    const sim = calm((s) => (HAPPENS.need(s, cards), HAPPENS.raid(s, cards), change(s)));
    expect(waits(cards, sim, 60)).toBeNull();
  });

  it.each<[string, Parameters<typeof waits>[3]]>([
    ['the big button is held', { input: { action: true } }],
    ['a thumb lies on another button, or there is something in hand to build with', { busy: true }],
    ['a message is on the screen', { speaks: true }],
  ])('waits while %s, and comes after that', (_, how) => {
    const cards = made();
    const sim = calm((s) => HAPPENS.need(s, cards));
    expect(waits(cards, sim, 60, how)).toBeNull();
    expect(waits(cards, sim, 5)?.[0]).toBe('need');
  });

  it('lets somebody who walks come to rest, but not for ever', () => {
    const cards = made();
    const sim = calm((s) => HAPPENS.need(s, cards));
    const late = waits(cards, sim, 60, { input: { move: { x: 1, y: 0 } } });
    expect(late![1]).toBeCloseTo(CARD_RULE.hands + CARD_RULE.patience, 0);
  });

  it('is never followed by another at once, nor by words in passing, and of two that are due the one that matters more comes first', () => {
    const cards = made();
    const sim = calm((s) => (HAPPENS.flag(s, cards), HAPPENS.need(s, cards), HAPPENS.scout(s, cards)));
    const came: CardId[] = [];
    for (let i = 0; i < 3; i++) {
      const [card, at] = waits(cards, sim, 200)!;
      if (i) expect(at).toBeGreaterThanOrEqual(CARD_RULE.apart - 0.1);
      came.push(card);
      cards.read(sim, card);
      cards.begin(true);
      expect(cards.mayTalk(sim, 'missed')).toBe(false);
    }
    expect(came).toEqual(['need', 'scout', 'flag']);
    expect(waits(cards, sim, LINES.apart + 1)).toBeNull();
    expect(cards.mayTalk(sim, 'missed')).toBe(true);
    // Nor does one come right after something was said once.
    sim.state.seed++;
    waits(cards, calm(), 90);
    cards.spoke();
    expect(waits(cards, sim, LINES.apart - 1)).toBeNull();
    expect(waits(cards, sim, 5)?.[0]).toBe('need');
  });

  it('does not come any more once it is no longer true', () => {
    const cards = made();
    const sim = calm((s) => HAPPENS.need(s, cards));
    expect(waits(cards, sim, 10, { busy: true })).toBeNull();
    sim.state.player.needs.thirst = 90;
    expect(waits(cards, sim, 60)).toBeNull();
    // And is still there for the next time.
    sim.state.player.needs.warmth = 20;
    expect(waits(cards, sim, 60)?.[0]).toBe('need');
    expect(cards.wordsOf(sim, 'need').title).toBe(NEED_CARDS.warmth.title);
  });

  it('about the cold says that it is the rain, for as long as that is what makes them cold', () => {
    const cards = made();
    const sim = calm((s) => (s.state.player.needs.warmth = 20));
    const title = () => cards.wordsOf(sim, 'need').title;
    expect(title()).toBe(NEED_CARDS.warmth.title);
    Object.assign(sim.state.weather, { now: 'rain', next: null, until: null });
    expect(title()).toBe(RAIN_CARD.title);
    // A torch does not help against that for long, so the card must not send anybody to one.
    expect(RAIN_CARD.text).not.toMatch(/torch/i);
    sim.state.player.pack.push({ item: 'hideCoat', n: 1 });
    expect(title()).toBe(NEED_CARDS.warmth.title);
  });

  it('stays away with the tips turned off, and then the needs and the radio say what they always did', () => {
    const cards = made();
    cards.off = true;
    const sim = calm((s) => CARD_IDS.forEach((id) => id !== 'probe' && HAPPENS[id](s, cards)));
    expect(waits(cards, sim, 60)).toBeNull();
    expect(cards.tell(sim, 'missed')).toEqual([{ type: 'need', need: 'thirst', level: 1 }]);
    expect(cards.mayTalk(sim, 'missed')).toBe(true);
    expect(cards.line(calm(), false, 'missed')).toBeNull();
  });
});

describe('a raid', () => {
  it.each<[Waits, boolean]>([['open', false], ['seen', false], ['missed', true]])('has a card only if the scene has missed it: %s', (scene, comes) => {
    const cards = made();
    const sim = calm((s) => HAPPENS.raid(s, cards));
    expect(waits(cards, sim, 60, { scene })?.[0] ?? null).toBe(comes ? 'raid' : null);
  });

  it('lets nothing else stop the game right before the scene', () => {
    const cards = made();
    const sim = calm((s) => (HAPPENS.raid(s, cards), HAPPENS.need(s, cards), HAPPENS.flag(s, cards)));
    expect(waits(cards, sim, 60, { scene: 'open' })).toBeNull();
    // Nor is anything explained in passing.
    expect(cards.mayTalk(sim, 'open')).toBe(false);
    expect(waits(cards, sim, 5, { scene: 'seen' })?.[0]).toBe('need');
  });

  it('that has begun is still explained while they are far off, and not once they are there', () => {
    const cards = made();
    const sim = calm((s) => raid(s, { group: 5 }));
    const p = sim.state.player;
    const k = spawnKept(sim, 'watcher', p.x + CARD_RULE.kept + 3, p.y);
    k.mode = 'watch';
    expect(waits(cards, sim, 10)?.[0]).toBe('raid');
    k.x = p.x + CARD_RULE.kept - 1;
    expect(waits(made(), sim, 10)).toBeNull();
    // And when it is over there is nothing left to say.
    k.mode = 'down';
    sim.state.attention.raid!.over = true;
    expect(waits(made(), sim, 10)).toBeNull();
  });
});

describe('the radio and the cards', () => {
  const heard = (radio: RadioWords, cards: Cards, sim: Sim) => (cards.mayTalk(sim, 'missed') ? radio.heard(sim, sim.state.attention.stage) : null);

  it('says nothing about a sound that has not come yet, and nothing in passing before the card has', () => {
    const radio = new RadioWords();
    const cards = new Cards(radio);
    const sim = calm((s) => atStage(s, 'scout'));
    expect(waits(cards, sim, 30)).toBeNull();
    cards.figure(sim);
    expect(heard(radio, cards, sim)).toBeNull();
    expect(waits(cards, sim, 30)?.[0]).toBe('scout');
  });

  it.each<[CardId, RadioWord[]]>([['scout', ['what', 'scout', 'quiet']], ['probe', ['scout', 'probe']]])('tell nothing twice: %s', (id, gone) => {
    const radio = new RadioWords();
    const cards = new Cards(radio);
    const sim = calm((s) => HAPPENS[id](s, cards));
    cards.read(sim, id);
    const said: string[] = [];
    for (let i = 0; i < 9; i++) {
      waits(cards, sim, LINES.apart + 1);
      const words = heard(radio, cards, sim);
      if (!words) continue;
      said.push(words);
      cards.spoke();
      expect(cards.mayTalk(sim, 'missed')).toBe(false);
    }
    for (const word of gone) expect(said).not.toContain(RADIO_SAID[word]);
    expect(said).toContain(RADIO_SAID.noise);
    // Nor after a reload.
    expect(readTold(sim.state.seed)).toEqual(expect.arrayContaining([`card ${id}`, ...gone]));
  });

  it('go the other way round as well: what the radio has said while they were turned off needs no card', () => {
    const cards = made();
    const sim = calm((s) => HAPPENS.scout(s, cards));
    keepTold(sim.state.seed, ['what', 'scout']);
    expect(waits(cards, sim, 60)).toBeNull();
  });
});

describe('a need that gets low', () => {
  /** Goes on for so many seconds with the game itself, in the order that `Game.tick` has. Everything that is told about the needs, with the second. */
  function told(cards: Cards, sim: Sim, seconds: number, { each = () => {}, input = {}, ...how }: { each?: (t: number) => void; input?: Partial<Input>; busy?: boolean; scene?: Waits } = {}): [number, string][] {
    const all: [number, string][] = [];
    for (let i = 0; i < seconds * TICK_RATE; i++) {
      const t = i / TICK_RATE;
      each(t);
      const scene = how.scene ?? 'missed';
      const card = cards.step(sim, { ...idleInput(), ...input }, how.busy ?? false, false, scene);
      if (card) {
        all.push([t, `card ${cards.wordsOf(sim, card).title}`]);
        cards.read(sim, card);
        cards.begin(true);
      }
      sim.step(idleInput());
      for (const e of cards.tell(sim, scene)) if (e.type === 'need') all.push([t, `${e.need} ${e.level}`]);
    }
    return all;
  }
  const words = (all: [number, string][]) => all.map(([, w]) => w);
  const low = (needs: object) => calm((s) => Object.assign(s.state.player.needs, needs));

  it('is told by its card alone, and each other one by a message at once, also while the card is on its way', () => {
    const all = told(made(), low({ thirst: 25.05, hunger: 25.1 }), 90);
    expect(words(all).sort()).toEqual([`card ${NEED_CARDS.thirst.title}`, 'hunger 1']);
    // As soon as it is low, and not once the card is read.
    expect(all.find(([, w]) => w === 'hunger 1')![0]).toBeLessThan(1);
    kept = {};
    expect(words(told(made(), low({ thirst: 25.05, hunger: 26 }), 90))).toEqual([`card ${NEED_CARDS.thirst.title}`, 'hunger 1']);
  });

  it.each<[string, (sim: Sim) => void, boolean]>([
    ['one of them watches from near', (s) => { const p = s.state.player; s.state.kept = []; spawnKept(s, 'watcher', p.x + 15, p.y).mode = 'watch'; }, false],
    ['there is something in hand', () => {}, true],
  ])('gets its message soon if the card is held up, and no card after that: %s', (_, change, busy) => {
    const cards = made();
    const sim = low({ thirst: 25.05 });
    const all = told(cards, sim, 30, { busy, each: () => change(sim) });
    expect(words(all)).toEqual(['thirst 1']);
    expect(all[0]![0]).toBeGreaterThan(CARD_RULE.owed - 1);
    expect(all[0]![0]).toBeLessThan(CARD_RULE.owed + 1);
    sim.state.kept = [];
    // Well before it hurts, with nothing else low.
    const { needs } = sim.state.player;
    Object.assign(needs, { thirst: 24, warmth: 90 });
    expect(told(cards, sim, CARD_RULE.apart)).toEqual([]);
    Object.assign(needs, { thirst: 24, warmth: 90 });
    expect(told(made(), sim, 30), 'after a reload').toEqual([]);
    // The card is still there for the first need that it can come for.
    needs.hunger = 25.01;
    expect(words(told(cards, sim, 30))).toEqual([`card ${NEED_CARDS.hunger.title}`]);
  });

  /** Of something to drink, to eat or to burn: to read it, and to get to a fire that is some way off, or to light a torch. */
  const TO_ACT = 15;
  /** As fast as it can fall on the island. For the cold that is a night in the rain without a fire. */
  const falling = (need: Need) => {
    const sim = low({ [need]: 25.05 });
    if (need === 'warmth') {
      sim.state.tick += Math.round((TIME.nightStarts + 30 - dayTime(sim)) * TICK_RATE);
      Object.assign(sim.state.weather, { now: 'rain', next: null, until: null });
      sim.state.structures = [];
      sim.base.refresh();
    }
    return sim;
  };
  /** What its card is called then: in the rain it says why. */
  const titleOf = (need: Need) => (need === 'warmth' ? RAIN_CARD : NEED_CARDS[need]).title;
  /** From the first words about it until it hurts, in seconds, and what those words were. */
  function ahead(need: Need, all: [number, string][]): [number, string] {
    const about = all.filter(([, w]) => w === `card ${titleOf(need)}` || w.startsWith(need));
    expect(words(about)).toEqual([expect.not.stringMatching(/ 2$/), `${need} 2`]);
    return [about[1]![0] - about[0]![0], about[0]![1]];
  }
  /** A little longer than each of them lasts from there on. */
  const LAST: Record<Need, number> = { thirst: 160, warmth: 25, hunger: 220 };

  describe.each(NEED_IDS)('is told in time to do something about it: %s', (need) => {
    it('by its card to somebody who stands still', () => {
      const [seconds, by] = ahead(need, told(made(), falling(need), LAST[need]));
      expect(by).toBe(`card ${titleOf(need)}`);
      expect(seconds).toBeGreaterThan(TO_ACT);
    });

    it.each<[string, Parameters<typeof told>[3], (cards: Cards, sim: Sim) => void]>([
      ['there is something in hand', { busy: true }, () => {}],
      ['one of them is near', { each: () => {} }, (_, s) => { const p = s.state.player; spawnKept(s, 'watcher', p.x + 15, p.y).mode = 'watch'; }],
      ['they walk all the time', { input: { move: { x: 1, y: 0 } } }, () => {}],
      ['another page was open just now', {}, (c) => c.begin(false)],
      ['another card was there a while ago', { busy: true }, (c) => (c.begin(true), waits(c, calm(), CARD_RULE.apart - 10))],
      ['something was explained just now', { busy: true }, (c) => c.spoke()],
    ])('while %s', (_, how, before) => {
      const cards = made();
      const sim = falling(need);
      before(cards, sim);
      const kept = structuredClone(sim.state.kept);
      const [seconds] = ahead(need, told(cards, sim, LAST[need], { ...how, each: () => void (sim.state.kept = structuredClone(kept)) }));
      expect(seconds).toBeGreaterThan(TO_ACT - 0.1);
    });

    it('also if the game is closed again and again while the card is on its way', () => {
      const sim = falling(need);
      const all: [number, string][] = [];
      for (let t = 0; t < LAST[need]; t += 4) all.push(...told(made(), sim, 4, { busy: true }).map(([at, w]): [number, string] => [t + at, w]));
      expect(ahead(need, all)[0]).toBeGreaterThan(TO_ACT - 0.1);
    });
  });

  it('keeps its card for as long as that is on its way, also if another one gets lower meanwhile, which is then said at once', () => {
    const cards = made();
    const sim = low({ thirst: 25.05 });
    expect(told(cards, sim, 3, { busy: true })).toEqual([]);
    // Lower than the one that waits, from one moment to the next.
    sim.state.player.needs.hunger = 22;
    expect(words(told(cards, sim, 1, { busy: true }))).toEqual(['hunger 1']);
    expect(cards.wordsOf(sim, 'need').title).toBe(NEED_CARDS.thirst.title);
    expect(words(told(cards, sim, 60))).toEqual([`card ${NEED_CARDS.thirst.title}`]);
  });

  it('has its card also for somebody who walks all the time and has only just closed another page', () => {
    const cards = made();
    const sim = low({ thirst: 25.05 });
    cards.begin(false);
    expect(words(told(cards, sim, 30, { input: { move: { x: 1, y: 0 } } }))).toEqual([`card ${NEED_CARDS.thirst.title}`]);
  });

  it('is said at once where no card comes, and then not told again outside', () => {
    const cards = made();
    const sim = low({ thirst: 25.05 });
    const p = sim.state.player;
    const home = p.area;
    const all = told(cards, sim, 90, { each: (t) => (p.area = t < 3 ? 'tidewell' : home) });
    expect(words(all)).toEqual(['thirst 1']);
    expect(all[0]![0]).toBeLessThan(1);
  });

  it.each<[string, Waits]>([['the scene of the raid is still to come', 'open'], ['the raid has a card of its own first', 'missed']])('is said at once while %s, and not again after it', (_, scene) => {
    const cards = made();
    const sim = calm((s) => (HAPPENS.raid(s, cards), (s.state.player.needs.thirst = 25.05)));
    const all = told(cards, sim, 2, { scene });
    expect(words(all).filter((w) => !w.startsWith('card'))).toEqual(['thirst 1']);
    expect(words(told(cards, sim, 20, { scene: 'seen' }))).toEqual([]);
    sim.state.attention.raid = null;
    expect(words(told(cards, sim, 90)).filter((w) => w !== `card ${CARDS.raid.title}`)).toEqual([]);
  });

  it('is said at once for a while after another card, when none may come', () => {
    const cards = made();
    const sim = low({ thirst: 25.05 });
    cards.begin(true);
    const all = told(cards, sim, 90);
    expect(words(all)).toEqual(['thirst 1']);
    expect(all[0]![0]).toBeLessThan(1);
  });

  it('is said each time that it happens again, and when it begins to hurt', () => {
    const cards = made();
    const sim = low({ thirst: 25.05 });
    expect(words(told(cards, sim, 20))).toEqual([`card ${NEED_CARDS.thirst.title}`]);
    const { needs } = sim.state.player;
    needs.thirst = 60;
    told(cards, sim, 1);
    needs.thirst = 25.05;
    expect(words(told(cards, sim, 5))).toEqual(['thirst 1']);
    needs.thirst = 0.01;
    expect(words(told(cards, sim, 5))).toEqual(['thirst 2']);
    // Also if that comes before anything else was said, which is then not made up for.
    kept = {};
    expect(words(told(made(), low({ thirst: 0 }), 30))).toEqual(['thirst 2']);
  });

  it('is told once with the tips turned off, and has no card when they are turned on again', () => {
    const cards = made();
    cards.off = true;
    const sim = low({ thirst: 25.05 });
    expect(words(told(cards, sim, 5))).toEqual(['thirst 1']);
    cards.off = false;
    expect(told(cards, sim, 90)).toEqual([]);
  });
});

describe('what fog does', () => {
  const foggy = (change: (s: Sim) => void = () => {}) => calm((s) => { s.state.structures = []; setWeather(s, 'fog'); change(s); });

  it('is said once in a game, also after the tab was closed, and in another game again', () => {
    const cards = made();
    const sim = foggy();
    waits(cards, sim, LINES.apart + 1);
    expect(cards.line(sim, false, 'missed')).toBe(IN_FOG);
    expect(cards.line(sim, false, 'missed')).toBeNull();
    const later = made();
    waits(later, sim, LINES.apart + 1);
    expect(later.line(sim, false, 'missed')).toBeNull();
    const other = foggy((s) => void (s.state.seed += 1));
    waits(later, other, LINES.apart + 1);
    expect(later.line(other, false, 'missed')).toBe(IN_FOG);
  });

  it('waits until the fog is all there and nobody is near, and is not said in rain or with the tips turned off', () => {
    const cards = made();
    const thin = foggy((s) => (s.state.weather.since = s.state.tick));
    waits(cards, thin, LINES.apart + 1);
    expect(cards.line(thin, false, 'missed')).toBeNull();
    const rain = calm((s) => { s.state.structures = []; setWeather(s, 'rain'); });
    expect(cards.line(rain, false, 'missed')).toBeNull();
    const chased = foggy((s) => { const p = s.state.player; Object.assign(spawnKept(s, 'watcher', p.x + 3, p.y), { mode: 'charge' }); });
    expect(cards.line(chased, false, 'missed')).toBeNull();
    expect(cards.line(foggy(), true, 'missed')).toBeNull();
    cards.off = true;
    expect(cards.line(foggy(), false, 'missed')).toBeNull();
    cards.off = false;
    expect(cards.line(foggy(), false, 'missed')).toBe(IN_FOG);
  });

  it('is short and plain', () => {
    expect(wordsIn(IN_FOG)).toBeLessThan(12);
  });
});

describe('that pieces can come down again', () => {
  const pieces = (n: number) => calm((s) => { s.state.structures = s.state.structures.filter((o) => o.done).slice(0, n); });

  it('is said once, after a few are up', () => {
    expect(base.state.structures.filter((s) => s.done).length).toBeGreaterThanOrEqual(TAKE_DOWN.pieces);
    const cards = made();
    waits(cards, pieces(3), 5);
    expect(cards.line(pieces(TAKE_DOWN.pieces - 1), false, 'missed')).toBeNull();
    expect(cards.line(pieces(TAKE_DOWN.pieces), true, 'missed')).toBeNull();
    expect(cards.line(pieces(TAKE_DOWN.pieces), false, 'missed')).toBe(TAKE_DOWN.text);
    expect(cards.line(pieces(TAKE_DOWN.pieces), false, 'missed')).toBeNull();
  });

  it.each<SimEvent>([{ type: 'relocated', id: 1, kind: 'storage', x: 0, y: 0 } as SimEvent, { type: 'pieceGone', id: 1, kind: 'wall', x: 0, y: 0, broken: false } as SimEvent])('is not said to somebody who has found it: $type', (e) => {
    const cards = made();
    const sim = pieces(5);
    waits(cards, sim, 5);
    cards.onEvents(sim, [e]);
    expect(cards.line(sim, false, 'missed')).toBeNull();
  });

  it('keeps a minute away from a card, before and after it', () => {
    const cards = made();
    const sim = pieces(5);
    waits(cards, sim, 5);
    cards.begin(true);
    waits(cards, calm(), CARD_RULE.apart - 1);
    expect(cards.line(sim, false, 'missed')).toBeNull();
    waits(cards, calm(), 2);
    expect(cards.line(sim, false, 'missed')).toBe(TAKE_DOWN.text);
    cards.spoke();
    HAPPENS.flag(sim, cards);
    const [card, at] = waits(cards, sim, 90)!;
    expect(card).toBe('flag');
    expect(at).toBeGreaterThanOrEqual(CARD_RULE.apart - 0.1);
  });

  it('holds up no words about a need, which has a message then, and the card about a raid neither', () => {
    const cards = made();
    const sim = pieces(5);
    waits(cards, sim, 5);
    // A raid is decided on at dusk, and its card may be due at once.
    const { tick } = sim.state;
    sim.state.tick += Math.round((TIME.duskStarts - 30 - dayTime(sim)) * TICK_RATE);
    expect(cards.line(sim, false, 'missed')).toBeNull();
    sim.state.tick = tick;
    expect(cards.line(sim, false, 'missed')).toBe(TAKE_DOWN.text);
    sim.state.player.needs.thirst = 20;
    expect(cards.tell(sim, 'missed').filter((e) => e.type === 'need')).toEqual([{ type: 'need', need: 'thirst', level: 1 }]);
  });

  it('waits for a quiet moment', () => {
    const cards = made();
    const sim = pieces(5);
    waits(cards, sim, 5);
    cards.spoke();
    expect(cards.line(sim, false, 'missed')).toBeNull();
    waits(cards, sim, LINES.apart + 1);
    sim.state.player.sinceHurt = 1;
    expect(cards.line(sim, false, 'missed')).toBeNull();
    sim.state.player.sinceHurt = 100;
    expect(cards.line(sim, false, 'missed')).not.toBeNull();
  });
});

it('a flag that the Kept really leave is one that a card is about', () => {
  const cards = made();
  const sim = calm();
  const p = sim.state.player;
  let left = false;
  for (let i = 0; i < 40 && !left; i++) left = leaveTrace(sim, 'flag', { x: p.x + Math.cos(i) * (1 + i / 12), y: p.y + Math.sin(i) * (1 + i / 12) }, 0);
  expect(left).toBe(true);
  expect(waits(cards, sim, 5)?.[0]).toBe('flag');
});
