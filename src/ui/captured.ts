import type { Cause } from '../sim/types.ts';

/** Why the survivor remembers nothing of the way here. */
const FALLS: Record<Cause, string> = {
  kept: 'They did not kill you. They carried you off.',
  boar: 'The boar left you lying there. Then they found you.',
  thirst: 'You collapsed from thirst. Then they found you.',
  hunger: 'You collapsed from hunger. Then they found you.',
  warmth: 'You collapsed from the cold. Then they found you.',
  spores: 'The spores took your breath. Then they found you.',
};

/** Between the first defeat and the cell. All that a player has to know to get out, because nothing else explains it. */
export const capturedPage = (cause: Cause) => `
  <section class="page solid captured">
    <h2>Taken alive</h2>
    <p>${FALLS[cause]} Half a day later you wake in a cell in a cave. Your pack cannot be far.</p>
    <p class="dim">The guards are blind but hear steps. Push the stick only a little to walk quietly. Fall again, and you will not wake.</p>
    <button class="go" data-act="up">Get up</button>
  </section>`;
