import { CLUES, type ClueId } from '../data/clues.ts';
import { ago, PEOPLE } from '../data/story.ts';
import { behindName, withBoats } from './people.ts';

/** What has been scratched or drawn on something that is not paper. Nobody does that in two kinds of letters, so the names of boats in such a text look like the rest of it. */
const STONE: ReadonlySet<string> = new Set(['wall', 'names', 'pencil']);

/** Who wrote it and when, as they would put it. */
function signature(id: ClueId): string {
  const { by, date } = CLUES[id];
  return [`<b>${PEOPLE[by].name}</b>${behindName(by)}`, date].filter(Boolean).join('<br>');
}

/** One of the notes from the caves, to be read in peace. `back` is what the button leads to. */
export const notePage = (id: ClueId, back: string) => {
  const { name, about, note, look, year } = CLUES[id];
  const stone = STONE.has(look);
  return `
  <section class="page solid reading">
    <article class="paper${stone ? ' stone' : ''}"><div class="scroll">${note.map((p) => `<p>${stone ? p : withBoats(p)}</p>`).join('')}<p class="by">${signature(id)}</p></div></article>
    <aside><h2>${name}</h2><p>${about}</p><p class="dim">Written ${ago(year)}</p><button class="go" data-act="back">${back}</button></aside>
  </section>`;
};
