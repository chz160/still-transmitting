import { describe, expect, it } from 'vitest';
import { PARTS, PUZZLE_LINES, SAID, STATION_IDS, STATIONS } from '../../src/data/puzzles.ts';
import { BOATS, NOW, PEOPLE } from '../../src/data/story.ts';
import { behindName } from '../../src/ui/people.ts';
import { TERMINAL_IDS, TERMINALS, type TerminalId } from '../../src/data/terminals.ts';

/** The same that is asked of the notes (`clues.test.ts`), for what stands on the screens, and for what the stations say. */
const words = (text: string) => text.split(/\s+/).filter(Boolean).length;
/** Words of a page without what sets some of them apart. */
const plain = (html: string) => html.replace(/<\/?em>/g, '');
const textOf = (id: TerminalId) => TERMINALS[id].text.join(' ');
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const YEARS = ['first', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh', 'eighth', 'ninth', 'tenth', 'eleventh'];
const SHORT = [...Object.values(SAID), ...Object.values(PUZZLE_LINES).flat(), ...Object.values(PARTS).map((p) => p.back)];

describe('the pages on the screens', () => {
  it('have under seventy words each, and something to say', () => {
    for (const id of TERMINAL_IDS) {
      const { by, date, to = '' } = TERMINALS[id];
      // Of the two together nobody has to read more than of a note. The signature is a line of its own above.
      expect(words(textOf(id)), id).toBeLessThan(70);
      expect(words([PEOPLE[by].name + plain(behindName(by)), date, to].join(' ')), id).toBeLessThan(16);
      expect(words(textOf(id)), id).toBeGreaterThan(40);
    }
  });

  it('were written by people who were there and could still write, on a day of their own years', () => {
    for (const id of TERMINAL_IDS) {
      const { by, date, year } = TERMINALS[id];
      expect(year, id).toBeGreaterThanOrEqual(PEOPLE[by].came);
      expect(year, id).toBeLessThanOrEqual(Math.min(PEOPLE[by].kept, NOW));
      const [, day, month, counted] = /^(\d{1,2}) (\w+), (\w+) year$/.exec(date)!;
      expect(MONTHS, id).toContain(month);
      expect(Number(day), id).toBeLessThanOrEqual(31);
      expect(YEARS.indexOf(counted!) + 1, id).toBe(year);
    }
  });

  it('name nobody and no boat that is not on the list', () => {
    const known = new Set([...Object.values(PEOPLE).flatMap((p) => p.name.split(' ')), ...Object.values(BOATS).flatMap((b) => b.name.split(' ')), ...MONTHS, 'I', 'Tidewell', 'Rootcellar', 'Sump']);
    // Who signs for something in a hurry is one of them as well.
    const signed = new Set(Object.values(PEOPLE).map((p) => p.name.replace(/^(\p{L})\p{L}*/u, '$1.')));
    for (const text of [...TERMINAL_IDS.flatMap((id) => TERMINALS[id].text), ...SHORT]) {
      for (const m of text.matchAll(/(?<=[\p{L},;] )\p{Lu}\p{L}*/gu)) expect(known.has(m[0]) || signed.has(/^\p{L}\. \p{L}+/u.exec(text.slice(m.index))?.[0] ?? ''), `${text}: ${m[0]}`).toBe(true);
    }
    // The last round was walked the day before the lamps went out, by somebody who was still there.
    expect(SAID.right).toContain(PEOPLE.agnes.name.split(' ')[1]);
    expect(TERMINALS.rennPower.date).toBe('6 May, fifth year');
    expect(SAID.right).toContain('5 May, fifth year');
    expect(PEOPLE.agnes.kept).toBeGreaterThanOrEqual(5);
  });
});

describe('what the stations say', () => {
  it('is short, in whole sentences, and gives no order', () => {
    for (const line of SHORT) {
      expect(words(line), line).toBeLessThanOrEqual(17);
      expect(line, line).toMatch(/^[A-Z].*[.?!]$/);
      // Nobody tells them what to do next.
      if (line !== SAID.wrong) expect(line, line).not.toMatch(/^(Go|Find|Use|Clean|Wipe|Throw|Count|Look|Turn|Take|Press)\b(?!\.)/);
    }
    for (const id of STATION_IDS) expect(words(STATIONS[id].label), id).toBe(1);
  });

  it('has no number in it that could be the answer', () => {
    for (const text of [...SHORT, ...TERMINAL_IDS.map(textOf)]) expect(text).not.toMatch(/\b(one|two|three|four|[0-4])\b.*lamps?/i);
  });
});
