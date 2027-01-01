import { beforeAll, describe, expect, it } from 'vitest';
import { AnimalSigns } from '../../src/audio/animalSigns.ts';
import { Signs } from '../../src/audio/signs.ts';
import { play, type PlayOptions, type Result } from '../../src/bot/play.ts';
import { failures, story } from '../../src/bot/report.ts';
import { ANIMALS } from '../../src/data/animals.ts';
import { CAVES } from '../../src/data/caves.ts';
import { KEPT } from '../../src/data/enemies.ts';
import { TICK_RATE } from '../../src/data/tuning.ts';
import { WEATHERS } from '../../src/data/weather.ts';
import type { Sim } from '../../src/sim/sim.ts';
import { idleInput, type GameState } from '../../src/sim/types.ts';

/**
 * The game from its first moment to the credits and on (#35). CI plays 26 games like these on every merge (`story` in ci.yml); here are two of them, one for each ending, so that `npm run check` finds
 * a game that cannot be finished as well.
 */
const EARS = () => [new Signs(), new AnimalSigns()];
const FRAME = [...Object.keys(idleInput()), 'view'].sort();

interface Whole {
  r: Result;
  /** The state after the last tick, and what the game was like when it was decided and some time after. */
  last: GameState;
  ticks: number;
  odd: string[];
  names: string[];
}

function whole(options: Pick<PlayOptions, 'seed' | 'style' | 'end'>): Whole {
  const out = { ticks: 0, odd: [] as string[], names: [] as string[] };
  let last!: Sim;
  const r = play({
    ...options, days: 40, after: 1, ears: EARS(),
    each: (sim, input) => {
      last = sim;
      out.ticks++;
      const { name } = sim.state.player;
      if (out.names.at(-1) !== name) out.names.push(name);
      // Nothing but what a stick, three buttons and the pages of the bag can send.
      if (Object.keys(input).sort().join() !== FRAME.join() || Math.hypot(input.move.x, input.move.y) > 1 + 1e-9) out.odd.push(`${sim.state.tick}: ${JSON.stringify(input)}`);
    },
  });
  return { ...out, r, last: last.state };
}

describe('two whole games, with nothing but inputs', () => {
  let calm!: Whole;
  let grim!: Whole;
  beforeAll(() => {
    calm = whole({ seed: 1, style: 'careful', end: 'silence' });
    grim = whole({ seed: 6, style: 'reckless', end: 'transmit' });
  }, 600_000);

  it('come to the end of the story, one with each ending, and go on after it', () => {
    for (const { r, last, odd } of [calm, grim]) {
      // `play` holds every moment to `wrongWith` and `gearWrong`, and at the end plays all inputs once more from a new game without the bot: that has to come out the same to the last digit.
      expect(r.broken, story([r], 'One')).toBeNull();
      expect(failures([r], 0)).toEqual([]);
      expect(odd.slice(0, 3)).toEqual([]);
      expect(last.finale.end).toMatchObject({ at: 'back', choice: r.end });
      expect(last.tick - last.finale.end!.tick).toBeGreaterThan(200 * TICK_RATE);
    }
    expect([calm.r.end, grim.r.end]).toEqual(['silence', 'transmit']);
    expect(calm.r).toMatchObject({ survived: true, deaths: [], finished: { nth: 1 } });
  });

  it('one of them is finished by somebody who came ashore after a death', () => {
    const { r, names, last } = grim;
    expect(r.deaths.length).toBeGreaterThanOrEqual(1);
    // Taken alive first, as everybody is, and dead for good the second time.
    expect(r.captured).toBeGreaterThanOrEqual(r.deaths.length);
    expect(r.finished!.nth).toBe(r.deaths.length + 1);
    expect(r.finished!.minute).toBeGreaterThan(r.deaths[0]!.minute);
    expect(names.length).toBe(r.deaths.length + 1);
    expect(last.fallen.map((f) => f.name)).toEqual(names.slice(0, -1));
    expect(last.finale.end!.by).toEqual({ nth: r.finished!.nth, name: names.at(-1) });
  });

  /**
   * The numbers are those of PROMPT.md, section 8. What is counted is who and what stood in the picture, and which caves were walked into, in these two games. So one that is only in a list, or that never turns
   * up, is missing here, and so is one that was added to the lists without ever coming into a game.
   */
  it('have all that the game is said to have: 4 caves, 4 kinds of Kept and the last fight, 4 animals, 3 kinds of weather', () => {
    const all = (of: (r: Result) => string[]) => [...new Set([...of(calm.r), ...of(grim.r)])].sort();
    const caves = all((r) => Object.keys(r.caves));
    expect(caves).toEqual(Object.keys(CAVES).sort());
    expect(caves).toHaveLength(4);
    // Each of them has given what it is there for, and the last one its end.
    for (const { r } of [calm, grim]) for (const [id, at] of Object.entries(r.caves)) expect(at.cleared, `${id}, seed ${r.seed}`).toBeDefined();
    const kept = all((r) => r.met.kept);
    expect(kept).toEqual(Object.keys(KEPT).sort());
    // The fifth is one man who is no danger to anybody.
    expect(kept.filter((type) => type !== 'warden' && type !== 'steward')).toHaveLength(4);
    expect(kept).toEqual(expect.arrayContaining(['warden', 'steward']));
    expect(all((r) => r.met.animals)).toEqual(Object.keys(ANIMALS).sort());
    expect(all((r) => r.met.animals)).toHaveLength(4);
    expect(all((r) => r.met.weather)).toEqual([...WEATHERS].sort());
    expect(all((r) => r.met.weather)).toHaveLength(3);
  });

  it('tell what the balance is measured by', () => {
    for (const { r } of [calm, grim]) {
      const days = (['tidewell', 'rootcellar', 'sump', 'choir'] as const).map((id) => r.caves[id]!.day);
      expect(days).toEqual([...days].sort((a, b) => a - b));
      expect(r.finished!.day).toBeGreaterThanOrEqual(days.at(-1)!);
      // Nights are slept through in a moment, so it is less than what the clock of the game says.
      expect(r.played).toBeGreaterThan(r.finished!.minute);
      const lost = Object.values(r.harm).reduce((a, b) => a + b, 0);
      expect(lost).toBeCloseTo(r.hurt.kept + r.hurt.other, 0);
      expect(Object.values(r.ate).reduce((a, b) => a + b, 0)).toBeGreaterThan(10);
      expect(Object.keys(r.hitWith).length).toBeGreaterThan(0);
    }
    const text = story([calm.r, grim.r], 'Two games');
    expect(text).toContain('2 of 2 came to the end');
    expect(text).toContain('1 with silence and 1 with transmit, 1 of them by somebody who came after a death');
    expect(text).toContain(`day ${grim.r.deaths[0]!.day}: ${grim.r.deaths[0]!.cause}`);
  });
});

describe('what does not count as finishing', () => {
  const short = { seed: 3, end: 'silence', after: 1, ears: EARS() } as const;

  it('a game that does not come to the end in its time', () => {
    const r = play({ ...short, days: 1 });
    expect(r).toMatchObject({ stood: true, end: null, finished: null });
    expect(r.broken).toMatch(/did not finish the story in 1 days/);
    expect(failures([r], 0)).toHaveLength(1);
    expect(story([r], 'One')).toContain('NOT FINISHED');
  });

  it('a game in which something was done by any other way than the inputs', () => {
    // A stone in the bag that nobody picked up, and a step that nobody took.
    for (const cheat of [(s: GameState) => void s.player.pack.push({ item: 'stone', n: 1 }), (s: GameState) => void (s.player.x += 0.01)]) {
      const r = play({ ...short, days: 1, each: ({ state }) => void (state.tick === 400 && cheat(state)) });
      expect(r.broken).toMatch(/the same inputs lead somewhere else without the bot/);
      expect(r.stood).toBe(false);
    }
  });

  it('a game in which something was done and undone again, so that the end is the same', () => {
    // Nothing that the game or the bot goes by, so nothing else is different on the way.
    let name = '';
    const ticks: number[] = [];
    const r = play({ ...short, days: 1, each: ({ state: { player, tick } }) => {
      if (tick === 400) [name, player.name] = [player.name, 'Somebody Else'];
      if (tick === 2000) player.name = name;
      if (tick === 400 || tick === 2000) ticks.push(tick);
    } });
    expect(ticks).toEqual([400, 2000]);
    expect(r.broken).toMatch(/the same inputs lead somewhere else without the bot, seen after 900 of/);
    expect(r.stood).toBe(false);
  });

  it('a game in which the clock stands still, which would go on for ever', () => {
    const r = play({ ...short, days: 1, each: (sim) => {
      if (sim.state.tick === 300) sim.step = () => {};
    } });
    expect(r.broken).toMatch(/no time goes by any more/);
  });
});
