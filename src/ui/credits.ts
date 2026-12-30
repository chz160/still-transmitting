import type { EndId } from '../data/after.ts';
import { CLUE_COUNT } from '../data/clues.ts';
import { CREDITS, NAMED } from '../data/credits.ts';
import { TIME } from '../data/light.ts';
import { TICK_RATE } from '../data/tuning.ts';
import type { Sim } from '../sim/sim.ts';
import { dayOf } from '../sim/systems/time.ts';

const DID: Record<EndId, string> = { silence: 'silenced the beacon', transmit: 'gave the beacon a voice' };
const lived = (ticks: number): string => {
  const days = Math.floor(ticks / (TIME.day * TICK_RATE));
  return days < 1 ? 'less than a day' : days === 1 ? 'one day' : `${days} days`;
};

/** What this game has come to. Nothing for one that has not been brought to its end. */
function story({ state: { finale, fallen, known } }: Sim): string {
  const { end } = finale;
  if (!end) return '';
  const before = fallen.filter((o) => o.nth < end.by.nth);
  const named = before.slice(-NAMED);
  const more = before.length - named.length;
  return `<p><b>Day ${dayOf(end.tick)}. ${end.by.name} ${DID[end.choice]}.</b></p>
      ${named.length ? `<p>Before ${end.by.name}: ${named.map((o) => `${o.name}, ${lived(o.until - o.ashore.tick)}`).join('; ')}${more ? `; and ${more} more` : ''}.</p>` : '<p>Nobody lived here before them.</p>'}
      <p>Notes found: ${known.clues.length} of ${CLUE_COUNT}</p>`;
}

/** One page, and one tap ends it. `sim` is the game that has come to its end, or null for whoever only wants to know what the game is made of. */
export const creditsPage = (sim: Sim | null, back: string): string => `
  <section class="page solid credits" role="dialog" aria-label="Credits">
    <div>
      <h2>${CREDITS.title}</h2>
      ${sim ? story(sim) : ''}
      <button class="go" data-act="on">${back}</button>
    </div>
    <div class="made">${CREDITS.made.map((p) => `<p>${p}</p>`).join('')}${CREDITS.uses.map((o) => `<p>${o.name} ${o.for} (${o.licence} licence).</p>`).join('')}</div>
  </section>`;

/** What is different from now on, said once. The rules are in `data/after.ts` and `sim/systems/after.ts`. */
export const AFTERWARDS: Record<EndId, readonly string[]> = {
  silence: [
    'The mast is dark. Nobody follows it here any more.',
    'Nobody leads the Kept. They notice you half as much, and no more than three come in a raid.',
    'The root is dead, and Vale is gone.',
  ],
  transmit: [
    'The beacon speaks, and people stay away.',
    'The Kept hear it too. None of them comes near the mast: there you are safe.',
    'Vale is still down there, if you want to talk to her.',
  ],
};
export const TURNED = 'The boat holds you and little fuel, and there is only open sea. You can turn it round.';

export const afterPage = (end: EndId): string => `
  <section class="page solid after" role="dialog" aria-label="What is different now">
    <h2>What is different now</h2>
    <ul>${AFTERWARDS[end].map((p) => `<li>${p}</li>`).join('')}</ul>
    <p>${TURNED}</p>
    <div class="row"><button class="go" data-act="back">Back to the island</button><button class="go quiet" data-act="title">To the title</button></div>
  </section>`;
