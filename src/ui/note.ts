import { CLUES, type ClueId } from '../data/clues.ts';
import { ago, OPENING, PEOPLE } from '../data/story.ts';

/** What has been scratched or drawn on something that is not paper. */
const STONE: ReadonlySet<string> = new Set(['wall', 'names', 'pencil']);

/** Who wrote it and when, as they would put it. */
function signature(id: ClueId): string {
  const { by, date } = CLUES[id];
  const { name, as } = PEOPLE[by];
  return [`<b>${name}</b>${as && `, ${as}`}`, date].filter(Boolean).join('<br>');
}

/** One of the notes from the caves, to be read in peace. `back` is what the button leads to. */
export const notePage = (id: ClueId, back: string) => {
  const { name, about, note, look, year } = CLUES[id];
  return `
  <section class="page solid reading">
    <article class="paper${STONE.has(look) ? ' stone' : ''}"><div class="scroll">${note.map((p) => `<p>${p}</p>`).join('')}<p class="by">${signature(id)}</p></div></article>
    <aside><h2>${name}</h2><p>${about}</p><p class="dim">Written ${ago(year)}</p><button class="go" data-act="back">${back}</button></aside>
  </section>`;
};

/** Why the player is here and what they are to do. Only before the first step of a new game. */
export const openingPage = () => `
  <section class="page solid opening">
    ${OPENING.map((p) => `<p>${p}</p>`).join('')}
    <button class="go" data-act="go">Get up</button>
  </section>`;
