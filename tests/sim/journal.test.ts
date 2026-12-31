import { describe, expect, it } from 'vitest';
import { play } from '../../src/bot/play.ts';
import { CALLED, JOURNAL, TELLS, type LineId } from '../../src/data/journal.ts';
import { CAPTURE } from '../../src/data/caves.ts';
import { TIME } from '../../src/data/light.ts';
import { PLACES } from '../../src/data/places.ts';
import { REGIONS } from '../../src/data/regions.ts';
import { FIRST_NAMES, LAST_NAMES } from '../../src/data/survivors.ts';
import { TICK_RATE } from '../../src/data/tuning.ts';
import { journalLines, journalOf, restsOf } from '../../src/sim/journal.ts';
import { newGame } from '../../src/sim/newGame.ts';
import { cloneState } from '../../src/sim/save.ts';
import type { Sim } from '../../src/sim/sim.ts';
import { defeat } from '../../src/sim/systems/needs.ts';
import { endRaid, planRaid } from '../../src/sim/systems/raid.ts';
import { dayOf } from '../../src/sim/systems/time.ts';
import { idleInput, type AreaId, type Cause, type Fallen } from '../../src/sim/types.ts';
import { getArea, mouthOf } from '../../src/sim/world/world.ts';
import { atStage } from '../helpers/attention.ts';
import { Ledger, lies, readLine } from '../helpers/ledger.ts';
import { LOUD, live } from '../helpers/lives.ts';
import { CAVE_IDS } from '../helpers/reach.ts';
import { die, next, plant, put, reload } from '../helpers/ruins.ts';

const words = (s: string) => s.split(/\s+/).filter(Boolean).length;
/** All that the page shows of a journal, with what the game says around it. */
const whole = (f: Fallen) => journalLines(f).join(' ');

/** Plays with the bot and takes the life of whoever is there after so many seconds, each time from a cause of its own. Gives back every journal, with what really happened. */
function lives(seed: number, style: 'careful' | 'careless' | 'wakeful', every: readonly number[], days: number): { f: Fallen; ledger: Ledger; others: string[] }[] {
  const all: { f: Fallen; ledger: Ledger; others: string[] }[] = [];
  const watching = new Ledger();
  const names: string[] = [];
  const causes = ['thirst', 'hunger', 'warmth'] as const;
  let last = 0;
  /** Ticks that were played since the last save that is being compared, and how often this one was to die and did not: nobody freezes on a warm day. */
  let saved = 0;
  let tries = 0;
  const r = play({
    seed, days, style,
    each(sim: Sim) {
      const { player: p, tick, fallen } = sim.state;
      const done = watching.watch(sim, dayOf);
      if (done) {
        all.push({ f: structuredClone(fallen.at(-1)!), ledger: done, others: [...names] });
        names.push(done.name);
        last = tick;
      }
      // Not in the ten seconds after a save that is being compared with this game, or the other one would know nothing of it. Not by the clock: whoever is taken in those seconds loses hours.
      saved = tick % (150 * TICK_RATE) === 0 ? 0 : saved + 1;
      if (p.defeated) tries = 0;
      if (p.defeated || p.waking || tick - last < every[(p.nth * 2 + Number(p.held)) % every.length]! * TICK_RATE || saved < 20 * TICK_RATE) return;
      last = tick;
      p.hp = 0.001;
      p.needs[causes[(p.nth + tries++) % 3]!] = 0;
    },
  });
  expect(r.broken).toBeNull();
  return all;
}

it('counts a raid that they have lived through, and not one that has taken them', () => {
  const sim = newGame({ seed: 3, area: 'island' });
  const s = sim.state;
  const ledger = new Ledger();
  s.animals = [];
  const wait = (seconds: number, done: () => boolean = () => false) => {
    for (let i = 0; i < seconds * TICK_RATE && !done(); i++) {
      if (!s.player.defeated) Object.assign(s.player, { hp: 100, needs: { hunger: 100, thirst: 100, warmth: 100 } });
      sim.step(idleInput());
      ledger.watch(sim, dayOf);
    }
  };
  const raid = () => {
    atStage(sim, 'raid', 90);
    s.attention.raid = { ...planRaid(sim), at: s.tick + 10 };
    wait(60, () => sim.events.some((e) => e.type === 'raid'));
    expect(s.attention.raid.group).toBeGreaterThan(0);
  };
  s.tick = Math.round((3 * TIME.day + TIME.nightStarts + 5 - TIME.start) * TICK_RATE);
  raid();
  endRaid(sim);
  wait(1);
  expect([s.player.deeds.raids, ledger.raids]).toEqual([1, 1]);
  s.kept = [];
  s.groups = {};
  raid();
  defeat(sim, 'kept');
  wait(CAPTURE.fall + 2, () => s.player.held);
  wait(1);
  expect(s.player.held).toBe(true);
  expect([s.player.deeds.raids, ledger.raids]).toEqual([1, 1]);
  // They come out, live on for a while, and die elsewhere.
  put(sim, 'island', getArea('island').spawn);
  wait(2);
  expect([s.player.deeds.raids, ledger.raids]).toEqual([1, 1]);
  const said = JOURNAL.raids.map((way) => way.replace('{times}', 'once').replace('{Times}', 'Once'));
  die(sim);
  next(sim);
  const f = s.fallen.at(-1)!;
  // Whether a journal says it is a matter of chance, but it is never said otherwise.
  const lines = Array.from({ length: 12 }, (_, nth) => journalOf({ ...f, nth }).lines.find((o) => o.id === 'raids')?.text).filter((o) => o !== undefined);
  expect(lines.length).toBeGreaterThan(0);
  for (const line of lines) expect(said).toContain(line);
});

describe('the journal of a survivor', () => {
  // What the games together had in them, or all of this would mean little.
  const said = new Set<LineId>();
  it.each([
    ['one lives for a day, and the next for half of one', 2, 'careless', [260, 400], 4, 2],
    ['they live long enough to have a camp', 5, 'careful', [1000, 60], 5, 1],
    ['each of them comes to the ruins of the others', 11, 'careless', [180, 40], 6, 3],
  ] as const)('says nothing that has not happened, in a game of the bot in which %s', { timeout: 240_000 }, (_, seed, style, every, days, least) => {
    const all = lives(seed, style, every, days);
    expect(all.length).toBeGreaterThanOrEqual(least);
    for (const { f, ledger, others } of all) {
      const j = journalOf(f);
      expect(lies(j, ledger, others)).toEqual([]);
      for (const { id } of j.lines) said.add(id);
      expect(words(whole(f)), whole(f)).toBeLessThan(82);
      expect(j.lines.length).toBeGreaterThanOrEqual(2);
      // No place that they never saw, by any of its names.
      const seen = new Set<string>([...ledger.regions, ...ledger.caves]);
      for (const [id, { name }] of [...Object.entries(REGIONS), ...Object.entries(PLACES)]) if (!seen.has(id)) expect(whole(f)).not.toContain(name.replace('The ', ''));
      if (process.env.TELL) console.log(whole(f));
    }
  });
  it('had a good deal to tell in those games', () => {
    expect([...said].sort()).toEqual(expect.arrayContaining(['camp', 'cell', 'out', 'ruins', 'shore']));
    expect(said.size).toBeGreaterThan(8);
  });

  it('counts the nights in which they were raided, and those whom they put down, as they were', { timeout: 200_000 }, () => {
    const ledger = new Ledger();
    let sim!: Sim;
    const life = live(1, LOUD, 4, (s) => {
      sim = s;
      // They have had enough of the noise by the second evening.
      s.state.attention.value = 100;
      ledger.watch(s, dayOf);
    });
    // They were put into their base, and came from the shore like anybody else.
    ledger.shore = 'coast';
    expect(life.raids.length).toBeGreaterThan(0);
    const after = ledger.raids;
    expect(after).toBeGreaterThan(0);
    die(sim);
    ledger.watch(sim, dayOf);
    next(sim);
    const j = journalOf(sim.state.fallen[0]!);
    expect(lies(j, ledger, [])).toEqual([]);
    expect(j.lines.map((o) => o.id)).toEqual(expect.arrayContaining(['raids', 'beaten']));
    expect(ledger.beaten).toBeGreaterThan(0);
  });

  /** Somebody who has done a good deal. */
  const rich = (more: Partial<Fallen['deeds']> = {}, nth = 1): Fallen => {
    const sim = newGame({ seed: 4, area: 'island', peaceful: true });
    die(sim, 'warmth');
    next(sim);
    const f = sim.state.fallen[0]!;
    f.nth = nth;
    f.name = `${FIRST_NAMES[nth % FIRST_NAMES.length]!} ${LAST_NAMES[(nth * 3) % LAST_NAMES.length]!}`;
    f.until = Math.round(9.4 * TIME.day * TICK_RATE);
    f.home = { area: 'island', x: 118, y: 104, r: 9, region: 'pinewood', kinds: ['shelter', 'wall', 'campfire', 'gate'] };
    f.deeds = {
      ...f.deeds, beaten: 14, hunted: 23, built: 40, nights: 8, regions: ['coast', 'pinewood', 'fen', 'ridge'], caves: ['tidewell', 'rootcellar', 'sump'], read: ['logbook'], opened: ['island rootcellar'], taken: 5 * TIME.day * TICK_RATE, out: true,
      first: { built: { kind: 'campfire', tick: 500 }, beaten: 9000 }, raids: 3, mended: 12, ruins: ['Maren Quist'], ...more,
    };
    return f;
  };

  it('is short enough for a phone however much somebody has done, and tells the most telling of it', () => {
    for (let nth = 1; nth <= 40; nth++) {
      const f = rich({}, nth);
      const j = journalOf(f);
      expect(words(whole(f)), whole(f)).toBeLessThan(82);
      expect(j.lines.map((o) => o.id)).toEqual(expect.arrayContaining(['shore', 'camp', 'cell', 'raids']));
      // In the order in which one would tell it.
      const order = Object.keys(JOURNAL);
      expect(j.lines.map((o) => order.indexOf(o.id))).toEqual(j.lines.map((o) => order.indexOf(o.id)).sort((a, b) => a - b));
      expect(j.days).toBe(dayOf(f.until) - dayOf(f.ashore.tick) + 1);
    }
  });

  it('always has room for the landing, the camp, the cell and the raids, whatever they had built and wherever', () => {
    const kinds = Object.keys(CALLED) as (keyof typeof CALLED)[];
    for (let nth = 1; nth <= 60; nth++) for (const region of ['coast', 'fen'] as const) {
      const f = rich({ taken: 20 * TIME.day * TICK_RATE }, nth);
      Object.assign(f, { shore: 'coast', until: 21.4 * TIME.day * TICK_RATE });
      // Three in a row, from each place in the list.
      Object.assign(f.home!, { region, kinds: kinds.slice(nth % (kinds.length - 2)).slice(0, 3) });
      expect(journalOf(f).lines.map((o) => o.id), whole(f)).toEqual(expect.arrayContaining(['shore', 'camp', 'cell', 'out', 'raids']));
    }
  });

  it('differs from one to the next, although they have done the same, and is the same every time that it is read', () => {
    const all = Array.from({ length: 12 }, (_, i) => whole(rich({}, i + 1)));
    expect(new Set(all).size).toBeGreaterThan(9);
    for (let i = 1; i < 12; i++) expect(all[i]).not.toBe(all[i - 1]);
    for (let i = 0; i < 12; i++) expect(whole(rich({}, i + 1))).toBe(all[i]);
    // And no more than a few of them begin alike.
    const starts = all.map((s) => s.split(' ').slice(0, 4).join(' '));
    for (const s of starts) expect(starts.filter((o) => o === s).length).toBeLessThan(9);
  });

  it('changes nothing in the game when it is read, and holds no words in it', () => {
    const f = rich();
    const was = structuredClone(f);
    whole(f);
    expect(f).toEqual(was);
    const text = JSON.stringify(f);
    for (const { text: t } of journalOf(f).lines) expect(text).not.toContain(t);
  });

  it('has something true to say of somebody who died at once', () => {
    for (let seed = 1; seed <= 12; seed++) {
      const sim = newGame({ seed, area: 'island', peaceful: true });
      const ledger = new Ledger();
      ledger.watch(sim, dayOf);
      die(sim, 'boar');
      ledger.watch(sim, dayOf);
      next(sim);
      const j = journalOf(sim.state.fallen[0]!);
      expect(j.lines.map((o) => o.id)).toEqual(['shore', 'here']);
      expect(lies(j, ledger, [])).toEqual([]);
      expect(j.end).toBe('Killed by a boar on the first day, on the Wreck Coast.');
    }
  });

  it('leaves out what nobody knows of somebody from an older game', () => {
    const f = rich({ since: 4 * TIME.day * TICK_RATE, taken: 4 * TIME.day * TICK_RATE, first: { built: null, beaten: null } });
    f.shore = null;
    const ids = journalOf(f).lines.map((o) => o.id);
    expect(ids).toContain('cellOn');
    for (const id of ['shore', 'first', 'cell']) expect(ids).not.toContain(id);
  });

  it('knows a day from the next: they count them like the sign on the screen', () => {
    const f = rich();
    const day = TIME.day * TICK_RATE;
    f.ashore.tick = 3 * day;
    for (const [taken, said] of [[3 * day, 'first'], [4 * day, 'second'], [9 * day, 'seventh'], [30 * day, '28th'], [24 * day, '22nd']] as const) {
      const g = structuredClone(f);
      Object.assign(g.deeds, { since: 3 * day, taken });
      const text = journalOf(g).lines.find((o) => o.id === 'cell')!.text;
      expect(readLine('cell', text), text).toEqual({ day: said });
    }
  });

  it('is written by nobody but themselves: it calls nobody he or she, and gives nothing away', () => {
    // What is to be found out in the caves, and the words that belong to it (sections 1 and 12).
    const secrets = /\b(choir|root|signal|vale|sela|lenn|doctor|expedition|radio|beacon|modulator|kept|orange|sing|singing|hum|heal|leave|rescue|boat|ferryman|clue|raid|game|player|level|health)\b/i;
    const pronouns = /\b(he|she|his|her|hers|him|himself|herself|man|woman|girl|boy)\b/i;
    for (const line of Object.values(JOURNAL).flat()) {
      expect(line).not.toMatch(secrets);
      expect(line).not.toMatch(pronouns);
      expect(line).toMatch(/^[A-Z{].*[.]$/);
      expect(line).not.toMatch(/[!?;]/);
      expect(words(line)).toBeLessThanOrEqual(20);
    }
    expect([...TELLS, 'here'].sort()).toEqual(Object.keys(JOURNAL).sort());
  });

  it('says in which way it ended, whatever that was', () => {
    for (const cause of ['kept', 'boar', 'thirst', 'hunger', 'warmth', 'spores'] as Cause[]) {
      const f = rich();
      f.cause = cause;
      f.region = null;
      f.area = 'sump';
      expect(journalOf(f).end).toMatch(/^(Killed|Died) .+ on the tenth day, in the Sump\.$/);
    }
  });
});

describe('the place on the map', () => {
  it('is where the remains lie, and one mark for a bag beside them', () => {
    const sim = newGame({ seed: 4, area: 'island', peaceful: true });
    put(sim, 'island', { x: 118.5, y: 104.5 });
    sim.state.player.pack = [{ item: 'wood', n: 2 }];
    die(sim);
    next(sim);
    const [f] = sim.state.fallen;
    expect(restsOf(sim, f!)).toEqual([{ at: 'pinewood', remains: true, bag: true, area: 'island', x: f!.x, y: f!.y }]);
    sim.state.packs = [];
    expect(restsOf(reload(sim), f!)).toMatchObject([{ remains: true, bag: false }]);
  });

  it('says so if what lies beside the remains was never theirs, and whether it is the bag of the player', () => {
    const dead = (id: AreaId, at: { x: number; y: number }) => {
      const sim = newGame({ seed: 4, area: 'island', peaceful: true });
      put(sim, id, at);
      die(sim);
      next(sim);
      return { sim, f: sim.state.fallen[0]! };
    };
    const heap = (sim: Sim, area: AreaId, x: number, y: number) => {
      const k = { id: sim.id(), area, x, y, pack: [{ item: 'wood' as const, n: 3 }], weapon: null, quick: null };
      sim.state.packs.push(k);
      return k;
    };
    const { sim, f } = dead('island', { x: 118.5, y: 104.5 });
    expect(restsOf(sim, f)).toEqual([expect.not.objectContaining({ other: expect.anything() })]);
    heap(sim, 'island', f.x + 6, f.y);
    heap(sim, 'tidewell', f.x, f.y);
    expect(restsOf(sim, f)[0]!.other).toBeUndefined();
    const k = heap(sim, 'island', f.x + 1.5, f.y);
    expect(restsOf(sim, f)).toMatchObject([{ remains: true, bag: false, other: 'stranger' }]);
    sim.state.player.lost = { pack: k.id, carried: k.pack };
    expect(restsOf(sim, f)).toMatchObject([{ remains: true, bag: false, other: 'player' }]);
    // Their own is what counts, whoever else has left something there.
    f.bags = [{ pack: heap(sim, 'island', f.x - 1.5, f.y).id, carried: [] }];
    expect(restsOf(sim, f)).toMatchObject([{ remains: true, bag: true }]);
    expect(restsOf(sim, f)[0]!.other).toBeUndefined();
    // A cave is one place on the map.
    const under = dead('tidewell', getArea('tidewell').spawn);
    heap(under.sim, 'tidewell', 51.5, 19.5);
    expect(restsOf(under.sim, under.f)).toMatchObject([{ at: 'tidewell', bag: false, other: 'stranger' }]);
  });

  it('is the way into a cave for whoever lies in one, and that of the bag as well if it is somewhere else', () => {
    for (const id of CAVE_IDS) {
      const sim = newGame({ seed: 4, area: 'island', peaceful: true });
      plant(sim, 'campfire', 118, 104);
      put(sim, 'island', { x: 118.5, y: 102.5 });
      sim.state.packs.push({ id: 900, area: 'island', x: 90.5, y: 150.5, pack: [{ item: 'wood', n: 3 }], tick: 0 } as never);
      put(sim, id, getArea(id).spawn);
      die(sim, 'thirst');
      next(sim);
      const [f] = sim.state.fallen;
      f!.bags = [{ pack: 900, carried: [] }] as never;
      const rests = restsOf(sim, f!);
      expect(rests[0]).toMatchObject({ at: id, remains: true, area: mouthOf(id).area, x: mouthOf(id).x, y: mouthOf(id).y });
      expect(rests[1]).toMatchObject({ remains: false, bag: true, area: 'island', x: 90.5, y: 150.5 });
    }
  });
});

it('reading does not touch the state, so the same game with and without it stays the same', () => {
  const sim = newGame({ seed: 4, area: 'island', peaceful: true });
  die(sim);
  next(sim);
  const was = cloneState(sim.state);
  for (const f of sim.state.fallen) {
    journalOf(f);
    restsOf(sim, f);
  }
  expect(cloneState(sim.state)).toEqual(was);
});
