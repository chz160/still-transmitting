import { describe, expect, it } from 'vitest';
import { CAVES } from '../../src/data/caves.ts';
import { CLUE_COUNT, CLUE_IDS, CLUES, type ClueId } from '../../src/data/clues.ts';
import { ITEMS } from '../../src/data/items.ts';
import { PLACES, type CaveId } from '../../src/data/places.ts';
import { OPENING } from '../../src/data/scenes.ts';
import { SIGNAL_WORDS } from '../../src/data/signal.ts';
import { ago, BOATS, GOALS, NOW, PEOPLE, type PersonId } from '../../src/data/story.ts';
import { FIRST_NAMES, LAST_NAMES } from '../../src/data/survivors.ts';
import { getArea } from '../../src/sim/world/world.ts';
import { notePage } from '../../src/ui/note.ts';
import { behindName } from '../../src/ui/people.ts';

/** What the opening says, line after line. */
const FIRST_WORDS = OPENING.shots.flatMap((o) => o.words ?? []).map((w) => w.text);
const words = (text: string) => text.split(/\s+/).filter(Boolean).length;
const textOf = (id: ClueId) => CLUES[id].note.join(' ');
/** Everything that is written on it, with the signature. */
const wholeOf = (id: ClueId) => [textOf(id), PEOPLE[CLUES[id].by].name + behindName(CLUES[id].by).replace(/<\/?em>/g, ''), CLUES[id].date].join(' ');
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const YEARS = ['first', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh', 'eighth', 'ninth', 'tenth', 'eleventh'];

describe('the notes', () => {
  it('are fifteen, three in the first cave and four in each other, and lie nowhere else', () => {
    expect(CLUE_IDS).toHaveLength(15);
    expect(CLUE_COUNT).toBe(15);
    const inCave = (cave: CaveId) => CLUE_IDS.filter((id) => CLUES[id].cave === cave);
    expect((['tidewell', 'rootcellar', 'sump', 'choir'] as const).map((c) => inCave(c).length)).toEqual([3, 4, 4, 4]);
    // The plan of each cave has exactly its own, so each lies there once.
    for (const [cave, plan] of Object.entries(CAVES) as [CaveId, (typeof CAVES)[CaveId]][]) expect(Object.values(plan.clues).sort(), cave).toEqual(inCave(cave).sort());
  });

  it('have under seventy words each, with the signature, and something to say', () => {
    for (const id of CLUE_IDS) {
      expect(words(wholeOf(id)), id).toBeLessThan(70);
      expect(words(textOf(id)), id).toBeGreaterThan(40);
      expect(words(CLUES[id].about), id).toBeLessThanOrEqual(12);
    }
    // No two of them begin alike or look alike.
    expect(new Set(CLUE_IDS.map((id) => CLUES[id].note[0])).size).toBe(15);
    expect(new Set(CLUE_IDS.map((id) => CLUES[id].name)).size).toBe(15);
  });

  it('were written by people who were there, and could still write', () => {
    for (const id of CLUE_IDS) {
      const { by, year } = CLUES[id];
      const { came, kept } = PEOPLE[by];
      expect(year, id).toBeGreaterThanOrEqual(came);
      expect(year, id).toBeLessThanOrEqual(Math.min(kept, NOW));
    }
    // Only one of the expedition is left, and nobody who comes is still to come.
    expect((Object.keys(PEOPLE) as PersonId[]).filter((id) => PEOPLE[id].kept > NOW)).toEqual(['vale']);
    expect(new Set(CLUE_IDS.map((id) => CLUES[id].by)).size).toBeGreaterThanOrEqual(9);
  });

  it('have dates that agree with each other and with the years of the expedition', () => {
    for (const id of CLUE_IDS) {
      const { date, year, note } = CLUES[id];
      if (date) {
        expect(date, id).toMatch(new RegExp(`^\\d{1,2} (${MONTHS.join('|')})(, (${YEARS.join('|')}) year)?$`));
        const counted = /, (\w+) year/.exec(date)?.[1];
        // Those of the expedition count from its landing. Whoever came later knows nothing of that.
        expect(counted ? YEARS.indexOf(counted) + 1 : null, id).toBe(PEOPLE[CLUES[id].by].came === 1 ? year : null);
      }
      // Entries of one page follow each other, and the last is that of the signature. From autumn on the new year comes after the old one.
      const days = note.flatMap((p) => /^(\d{1,2}) (\w+)\./.exec(p) ?? []).filter((_, i) => i % 3 === 0).map((s) => s.slice(0, -1));
      const at = (s: string) => ((n) => (n < 700 ? n + 1200 : n))(MONTHS.indexOf(/[A-Z]\w+/.exec(s)![0]) * 100 + Number.parseInt(s, 10));
      const all = [...days, ...(date && days.length ? [date] : [])].map(at);
      expect([...all].sort((a, b) => a - b), id).toEqual(all);
      if (date && days.length) expect(date.startsWith(days.at(-1)!), id).toBe(true);
    }
  });

  it('name nobody and no boat that is not on the list, and everybody by one name', () => {
    const known = new Set([...Object.values(PEOPLE).flatMap((p) => p.name.split(' ')), ...Object.values(BOATS).flatMap((b) => b.name.split(' '))]);
    const plain = new Set([...MONTHS, 'Tide', 'Tuesday', 'I']);
    for (const id of CLUE_IDS) {
      for (const p of CLUES[id].note) {
        // A capital that is not at the beginning of a sentence is a name.
        for (const m of p.matchAll(/(?<=[\p{L},:;] )\p{Lu}\p{L}*/gu)) expect(known.has(m[0]) || plain.has(m[0]), `${id}: ${m[0]}`).toBe(true);
      }
      for (const [who, { name, came }] of Object.entries(PEOPLE)) {
        // Nobody writes of somebody who has not come yet.
        if (new RegExp(`\\b${name.split(' ')[0]}\\b`).test(textOf(id))) expect(CLUES[id].year, `${id} of ${who}`).toBeGreaterThanOrEqual(came);
      }
    }
    // The wall in the last cave has all of them, but for her who wrote it.
    for (const [id, { name }] of Object.entries(PEOPLE)) expect(textOf('nameRows').includes(name), name).toBe(id !== 'vale');
    // And none of them could be taken for a survivor.
    for (const { name } of Object.values(PEOPLE)) {
      expect(FIRST_NAMES as readonly string[]).not.toContain(name.split(' ')[0]);
      expect(LAST_NAMES as readonly string[]).not.toContain(name.split(' ')[1]);
    }
  });

  it('say between them what somebody has to know to understand the end, also with some of them missing', () => {
    const said = (re: RegExp) => CLUE_IDS.filter((id) => re.test([textOf(id), CLUES[id].about].join(' ')));
    // The beacon calls people by mistake, in every cave but one.
    expect(new Set(said(/beacon|carrier|the note\b/i).map((id) => CLUES[id].cave)).size).toBeGreaterThanOrEqual(3);
    // The Kept are the people who came.
    expect(said(/does not know me|stop talking|without a word|kept|She will not come out|when they stopped|did not hurt me/i).length).toBeGreaterThanOrEqual(5);
    // What the part is that is needed for one of the two ends, where it lies, and that the other one takes fire.
    expect(textOf('wiringPlan')).toMatch(/modulator.*mended/s);
    expect(CLUES.wiringPlan.cave).toBe((Object.keys(CAVES) as CaveId[]).find((id) => Object.values(CAVES[id].gear).includes('modulator')));
    expect(said(/\bfire\b/)).toContain('cutCoat');
    // The torn chart says that there is nothing to look for, because somebody took it for a part of a map.
    expect(textOf('chart')).toMatch(/^Do not look for the other half\. I tore it off/);
  });

  it('fit the place in which they are found: whoever was locked up tells of it from outside the cell', () => {
    const { w, cave } = getArea('tidewell');
    const roomsAt = ({ x, y }: { x: number; y: number }) => cave!.rooms[Math.floor(y) * w + Math.floor(x)]!;
    const wall = roomsAt(cave!.clues.find((c) => c.id === 'marks')!);
    expect(wall).not.toBe(0);
    expect(wall & roomsAt(cave!.wake!)).toBe(0);
    expect(CLUES.marks.note[0]).toMatch(/^I got out of the cell\b/);
    // No day after day from within, which would have to stand on the wall of the cell.
    expect(textOf('marks')).not.toMatch(/Tide \d/);
  });

  it('and every other word of the story keep to people, and to what is ours', () => {
    const all = [...CLUE_IDS.flatMap((id) => [wholeOf(id), CLUES[id].name, CLUES[id].about]), ...FIRST_WORDS, ...Object.values(GOALS), SIGNAL_WORDS, ...CLUE_IDS.map((id) => notePage(id, 'Back')).map((html) => html.replace(/<[^>]*>/g, ' '))].join('\n');
    // The Kept are colleagues who did not get to leave. Nobody may be taken for a people of the island, or for a monster.
    expect(all).not.toMatch(/\b(trib\w*|nativ\w*|savage\w*|primitiv\w*|ritual\w*|totem\w*|mask(s|ed)? of|shaman\w*|cannibal\w*|villag\w*|idol\w*|sacrific\w*|worship\w*|chant\w*|drum\w*|cult\w*|zombie\w*|monster\w*|undead|infected|demon\w*|curse\w*)\b/i);
    // Nor is this a story that somebody has told before.
    expect(all).not.toMatch(/\b(hive|cordyceps|clicker\w*|annihilation|area x|cthulhu|dharma|the numbers|pandora|umbrella|raccoon|rapture|hatch|crawler)\b/i);
    // Plain words, as everywhere in the game.
    expect(all).not.toMatch(/[—–"]|\.\.\.|!/);
  });
});

describe('the first words of a game', () => {
  it('say the wreck, the beacon and whom to find in under sixty words', () => {
    const all = FIRST_WORDS.join(' ');
    expect(words(all)).toBeLessThan(60);
    for (const said of [/The sea took every boat/, /radio beacon/, /Imogen Vale/, /to look for her/]) expect(all).toMatch(said);
  });

  it('are made up for by the first signal and the goal, if they were skipped', () => {
    for (const said of [SIGNAL_WORDS, ...Object.values(GOALS)]) expect(said).toMatch(/^Find Vale\. /);
  });
});

it('how long ago something was written is said in words, and fits what the title says', () => {
  expect([1, 8, 11, 12].map(ago)).toEqual(['eleven years ago', 'four years ago', 'one year ago', 'not long ago']);
  expect(PLACES.mast.about).toContain('eleven years');
  // What the story calls by a name is called that in the bag.
  expect(ITEMS.modulator.name).toBe('Modulator');
});
