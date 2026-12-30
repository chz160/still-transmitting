import { journalOf, restsOf, whereIs, type Rest } from '../sim/journal.ts';
import type { Sim } from '../sim/sim.ts';
import type { Fallen } from '../sim/types.ts';

/** Where the remains are and what is still there, and that the map shows it. Not in the hand of the one who wrote the rest. */
function found(sim: Sim, f: Fallen): string {
  const rests = restsOf(sim, f);
  // The line before this one has just said where they fell.
  const where = (o: Rest) => (o.at === (f.region ?? f.area) ? 'there' : whereIs(o.at));
  const bags = [...new Set(rests.filter((o) => o.bag).map(where))];
  if (bags.length > 1) return `The bags still lie ${bags.join(' and ')}. The map shows both.`;
  if (bags.length) return `The bag still lies ${bags[0]!}. ${rests.length > 1 ? 'The map shows it, and the remains.' : 'It is on your map now.'}`;
  return `The remains lie ${where(rests[0]!)}. They are on your map now.`;
}

/** The page of a journal. The words come from `sim/journal.ts`. `map` says whether there is a map to show it on: under the ground there is none. */
export function journalPage(sim: Sim, f: Fallen, map: boolean): string {
  const { name, lines, end } = journalOf(f);
  return `
  <section class="page solid journal" role="dialog" aria-label="The journal of ${name}">
    <div class="sheet"><div class="scroll">
      <h2>${name}</h2>
      <p>${lines.map((o) => o.text).join(' ')}</p>
      <p class="end">${end} ${found(sim, f)}</p>
    </div></div>
    <div class="side"><button class="go" data-act="up">Close</button>${map ? '<button class="go quiet" data-act="map">See the map</button>' : ''}</div>
  </section>`;
}
