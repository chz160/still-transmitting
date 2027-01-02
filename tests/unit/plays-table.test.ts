import { expect, it } from 'vitest';
import { idFor, report, time, type Row } from '../../scripts/playsTable.ts';
import type { Play } from '../../src/platform/playsBody.ts';

/** What `npm run plays` prints (#202). */

const hour = Date.UTC(2026, 11, 31, 20) / 3_600_000;
const row = (id: string, o: Partial<Play>, last = hour): Row => {
  const play: Play = { v: 2, id, n: 9, build: '2f3efc0', began: true, play: 7500, pages: 600, day: 3, area: 'island', region: 'ridge', nth: 1, difficulty: 'normal', quality: 'auto', level: 'high', fps: 60, moments: [], ...o };
  return { id, first: hour - 30, last, n: play.n, body: JSON.stringify(play) };
};
const [A, B, C] = ['a1', 'b2', 'c3'].map((s) => s.repeat(16)) as [string, string, string];
const rows = [
  row(A, { moments: [['begun', '', 1, 1, 0], ['region', 'coast', 1, 1, 0], ['region', 'ridge', 1, 2, 3000], ['raid', '', 1, 2, 3900], ['raidEnd', 'held', 1, 3, 4300]] }),
  row(B, { play: 20_000, difficulty: 'hard', day: 9, nth: 2, area: 'choir', region: '', moments: [['begun', '', 1, 1, 0], ['region', 'ridge', 1, 1, 1800], ['taken', 'kept', 1, 2, 4000], ['death', 'thirst', 1, 4, 6000], ['next', '', 2, 4, 6010], ['choice', 'silence', 2, 9, 19_000], ['ending', '', 2, 9, 19_200]] }, hour + 1),
  row(C, { began: false, moments: [['region', 'ridge', 1, null, null], ['death', 'boar', 1, 3, 7400]], v: 1, difficulty: undefined, quality: 'low', level: 'lowest', fps: 0 }, hour - 2),
];

it('has a line for each game, its course, and all of them together', () => {
  const text = report(rows, 'preview');
  const lines = text.split('\n').map((l) => l.replace(/ {2,}/g, ' | '));
  expect(lines.slice(0, 6)).toEqual([
    'Play statistics from preview: 3 games. Times are hours:minutes of play, dates are UTC.', '',
    'Game | Last seen | Played | Pages | Day | Survivor | Deaths | Stopped in | Last thing reached | State | Version | Difficulty | Quality | Pictures/s',
    'b2b2b2b2 | 2026-12-31 21h | 5:33 | 0:10 | 9 | 2 | 1 | The Choir | Saw the ending | ended: silence | 2f3efc0 | hard | auto, high | 60',
    'a1a1a1a1 | 2026-12-31 20h | 2:05 | 0:10 | 3 | 1 | 0 | Cinder Ridge | First raid over, still standing | open | 2f3efc0 | normal | auto, high | 60',
    'c3c3c3c3 | 2026-12-31 18h | 2:05 | 0:10 | 3 | 1 | 1 | Cinder Ridge | Killed by a boar | stopped dead | 2f3efc0 | - | low | ?',
  ]);
  expect(lines).toContain(' | 0:50 | day 2 | Cinder Ridge');
  expect(lines).toContain(' | c3c3c3c3, first seen 2026-12-30 14h, begun before that or on another phone');
  expect(lines).toContain(' | before | Cinder Ridge');
  // The time of a game that nobody saw begin does not count.
  expect(lines).toContain(' | Cinder Ridge | 3 of 3 | 0:30 | 0:30 to 0:50');
  expect(lines).toContain(' | Killed by a boar | 1 of 3 | - | -');
  expect(lines).toContain(' | Deaths 2, taken alive 1, endings seen 1');
  // The third is from before there was a choice.
  expect(lines).toContain(' | Difficulty: normal 1 (2:05, deaths 0), hard 1 (5:33, deaths 1), not told 1 (2:05, deaths 1)');
});

it('calls a game stopped only where the one who died was the last', () => {
  const death = ['death', 'boar', 1, 3, 7000] as const;
  const state = (o: Partial<Play>) => report([row(A, { moments: [[...death]], ...o })], 'preview').split('\n')[3]!;
  expect(state({})).toContain('stopped dead');
  const next = state({ nth: 2, moments: [[...death], ['next', '', 2, 3, 7010]] });
  expect(next).toMatch(/ open /);
  expect(next).not.toContain('stopped dead');
});

it('prints nothing that the Worker would not have let in', () => {
  const text = report([rows[0]!, { ...rows[1]!, body: '{"v":1,"build":"\u001b[2J"}' }, { ...rows[2]!, body: 'no' }], 'preview');
  expect(text).toContain('2 more cannot be read by this version.');
  expect(text).not.toContain('\u001b');
  expect(report([], 'preview')).toContain('0 games');
});

it('finds the one game that is meant, or none', () => {
  expect(idFor(rows, 'a1a1a1a1')).toBe(A);
  expect(() => idFor(rows, 'a1')).toThrow('at least');
  expect(() => idFor(rows, "a1a1a1a1' OR 1=1")).toThrow('not a game');
  expect(() => idFor(rows, 'dddddddd')).toThrow('No game');
  expect(() => idFor([{ id: A }, { id: `${A.slice(0, 20)}${'0'.repeat(12)}` }], 'a1a1a1a1')).toThrow('More than one');
});

it('tells time in hours and minutes', () => expect([0, 59, 60, 3599, 3600, 90_000].map(time)).toEqual(['0:00', '0:00', '0:01', '0:59', '1:00', '25:00']));
