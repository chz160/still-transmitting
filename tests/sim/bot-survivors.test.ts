import { expect, it } from 'vitest';
import { play } from '../../src/bot/play.ts';
import { summary, table } from '../../src/bot/report.ts';
import { TIME } from '../../src/data/light.ts';
import { TICK_RATE } from '../../src/data/tuning.ts';

/** The bot is good at staying alive. So here it is brought down, as by thirst, each time that it has had so many seconds on the island. */
const EVERY = 200;

it('the bot goes on with the next survivor, from the shore on, and the books tell the first from the rest', { timeout: 240_000 }, () => {
  let last = 0;
  const ends: { name: string; days: number }[] = [];
  const worked = new Map<string, Set<string>>();
  const r = play({
    seed: 2, days: 3,
    each: ({ state: { player: p, tick } }, input) => {
      if (p.defeated) {
        // Only with the button of the page, like anybody else.
        if (p.captured && ends.at(-1)?.name !== p.name) throw new Error('fell without being pushed');
        return;
      }
      if (input.commands.length || input.action) worked.set(p.name, (worked.get(p.name) ?? new Set()).add(`${Math.round(p.x)},${Math.round(p.y)}`));
      // Not in the ten seconds after a save that is being compared with this game, or the other one would know nothing of it.
      if (p.area !== 'island' || p.waking || tick - last < EVERY * TICK_RATE || (tick / TICK_RATE) % 150 < 20) return;
      last = tick;
      p.hp = 0.001;
      p.needs.thirst = 0;
      if (p.captured) ends.push({ name: p.name, days: (tick - p.ashore.tick) / TICK_RATE / TIME.day });
    },
  });
  expect(r.broken).toBeNull();
  expect(ends.length).toBeGreaterThanOrEqual(2);
  expect(r).toMatchObject({ survived: false, survivors: ends.length + 1, cause: 'thirst' });
  // Each of them was in the cell first, and got out by themselves.
  expect(Math.min(r.captured, r.escaped)).toBeGreaterThanOrEqual(ends.length);
  // How long the first lived, so that the tables can be compared with those of before there were others.
  expect(r.days).toBeCloseTo(ends[0]!.days, 1);
  expect(new Set(worked.keys()).size).toBe(ends.length + 1);
  for (const [name, places] of worked) expect(places.size, name).toBeGreaterThan(10);
  expect(table([r])).toMatch(/\| survivors \|/);
  expect(summary([r], 'One')).toContain(`most ${ends.length + 1}`);
});
