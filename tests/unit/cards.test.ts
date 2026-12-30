import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { RADIO_SAID, type RadioWord } from '../../src/data/music.ts';
import { CARD_IDS, CARD_RULE, CARDS, LINES, NEED_CARDS, PROMPTS, TAKE_DOWN, type CardId } from '../../src/data/teaching.ts';
import { TIME } from '../../src/data/light.ts';
import { TICK_RATE } from '../../src/data/tuning.ts';
import { keepTold, readTold } from '../../src/platform/told.ts';
import { cloneState, hashState } from '../../src/sim/save.ts';
import { Sim } from '../../src/sim/sim.ts';
import { spawnAnimal } from '../../src/sim/systems/animals.ts';
import { spawnKept } from '../../src/sim/systems/kept.ts';
import { leaveTrace } from '../../src/sim/systems/traces.ts';
import { idleInput, type Input, type SimEvent } from '../../src/sim/types.ts';
import { Cards, wordsOf, type Waits } from '../../src/ui/cards.ts';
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
    for (const { title, text } of [...Object.values(CARDS), ...Object.values(NEED_CARDS)]) expect(wordsIn(`${title} ${text}`), text).toBeLessThan(25);
    expect(wordsIn(TAKE_DOWN.text)).toBeLessThan(12);
  });

  it('explain nothing that is for the player to find out', () => {
    const all = JSON.stringify([PROMPTS, CARDS, NEED_CARDS, TAKE_DOWN]);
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
    expect(wordsOf(sim, 'need').title).toBe(NEED_CARDS.warmth.title);
  });

  it('stays away with the tips turned off, and then the needs and the radio say what they always did', () => {
    const cards = made();
    cards.off = true;
    const sim = calm((s) => CARD_IDS.forEach((id) => id !== 'probe' && HAPPENS[id](s, cards)));
    expect(waits(cards, sim, 60)).toBeNull();
    expect(cards.takes(sim, { type: 'need', need: 'thirst', level: 1 }, 'missed')).toBe(false);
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

  it('take the place of the first need that is said in a few words, and of no other', () => {
    const cards = made();
    const low = (need: 'thirst' | 'hunger', level: 1 | 2 = 1): SimEvent => ({ type: 'need', need, level });
    const sim = calm((s) => HAPPENS.need(s, cards));
    expect(cards.takes(sim, low('thirst'), 'missed')).toBe(true);
    expect(cards.takes(sim, low('thirst', 2), 'missed')).toBe(false);
    cards.read(sim, 'need');
    expect(cards.takes(sim, low('hunger'), 'missed')).toBe(false);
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
