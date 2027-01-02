import { describe, expect, it } from 'vitest';
import { CLUE_IDS, CLUES, type ClueId } from '../../src/data/clues.ts';
import { BOATS, PEOPLE, type BoatId, type PersonId } from '../../src/data/story.ts';
import { TERMINAL_IDS, TERMINALS } from '../../src/data/terminals.ts';
import { notePage } from '../../src/ui/note.ts';
import { behindName } from '../../src/ui/people.ts';
import { screenPage } from '../../src/ui/station.ts';

/** Noah read "Bette Harrow, salvage boat Constance" and could not tell what the last word was (#238). */
const IDS = Object.keys(PEOPLE) as PersonId[];
const NAMES = Object.values(BOATS).map((b) => b.name);
const signed = (id: ClueId) => /<p class="by">(.*?)<\/p>/.exec(notePage(id, 'Back'))![1]!;
const writing = (id: ClueId) => notePage(id, 'Back').split('<p class="by">')[0]!;

describe('what stands behind a name', () => {
  it('says of everybody from a boat that it was one, with its name set apart', () => {
    expect(Object.fromEntries(IDS.filter((id) => PEOPLE[id].boat).map((id) => [id, behindName(id)]))).toEqual({
      bette: ', of the salvage boat <em>Constance</em>',
      dan: ', of the salvage boat <em>Constance</em>',
      clara: ', passenger on the <em>Marigold</em>',
      edmund: ', of the cutter <em>Good Intent</em>',
      peter: ', of the fishing boat <em>Linnet</em>',
      joss: ', of the fishing boat <em>Linnet</em>',
    });
    // A boat without its kind could be a place, unless somebody was a passenger on it.
    for (const id of IDS) if (PEOPLE[id].boat && !BOATS[PEOPLE[id].boat].kind) expect(PEOPLE[id].as, id).toBe('passenger');
  });

  it('is the job alone for those of the expedition, who came with no boat of their own', () => {
    for (const id of IDS) expect(!PEOPLE[id].boat, id).toBe(PEOPLE[id].came === 1);
    expect(IDS.filter((id) => !PEOPLE[id].boat).map(behindName)).toEqual(['', ', engineer', ', surveyor', ', radio', ', doctor', ', stores']);
  });

  it('is the same under a note and on a screen', () => {
    for (const id of CLUE_IDS) expect(signed(id), id).toContain(`<b>${PEOPLE[CLUES[id].by].name}</b>${behindName(CLUES[id].by)}`);
    for (const id of TERMINAL_IDS) expect(screenPage(id), id).toContain(`<b>${PEOPLE[TERMINALS[id].by].name}${behindName(TERMINALS[id].by)}</b>`);
  });
});

describe('the name of a boat', () => {
  it('is set apart in what was written by hand, and looks like the rest of it where it was scratched into something', () => {
    const named = CLUE_IDS.filter((id) => NAMES.some((name) => CLUES[id].note.join(' ').includes(name)));
    expect(named).toContain('openRadio');
    for (const id of named) for (const name of NAMES) expect(writing(id).replaceAll(`<em>${name}</em>`, ''), id).not.toContain(name);
    for (const id of CLUE_IDS) if (['wall', 'names', 'pencil'].includes(CLUES[id].look)) expect(writing(id), id).not.toContain('<em>');
  });

  it('is a field of its own in the data, and nothing there is written for a page', () => {
    expect(JSON.stringify([CLUES, PEOPLE, BOATS, TERMINALS])).not.toMatch(/[<>]/);
    for (const { as } of Object.values(PEOPLE)) for (const name of NAMES) expect(as).not.toContain(name);
    // Each of them brought somebody who is known by name.
    expect(new Set(IDS.flatMap((id) => PEOPLE[id].boat ?? []))).toEqual(new Set(Object.keys(BOATS) as BoatId[]));
  });
});
