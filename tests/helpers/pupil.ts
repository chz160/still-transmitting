import type { NodeKind } from '../../src/data/nodes.ts';
import type { Sim } from '../../src/sim/sim.ts';

/**
 * Somebody who has never played and does what the screen says, word for word, and nothing that it does not say. They see what stands around them, and know what a tree and a stone look like. How they
 * walk, hold and tap is up to the test: tests/sim/first-steps.test.ts gives it to the game as an `Input`, and tests/e2e/tips.spec.ts puts fingers on the glass.
 */
export type Intent =
  | { do: 'wander' }
  /** Goes to the nearest of these, and takes it as they have learned to. */
  | { do: 'fetch'; kinds: readonly NodeKind[]; take: boolean }
  | { do: 'hold' }
  | { do: 'turn' }
  | { do: 'bag'; tab: 'craft' | 'build'; then: string }
  | { do: 'mark' }
  | { do: 'back' };

const TREES: readonly NodeKind[] = ['pine', 'birch', 'deadTree'];

/** What the words ask for. It throws at words that it does not understand, so nobody can change them without looking in here. */
export function intentOf(text: string, have: (item: 'wood' | 'stone') => number): Intent {
  if (/^Drag the ring|^Walk on to a free place/.test(text)) return { do: 'wander' };
  if (/driftwood or stones/.test(text)) return { do: 'fetch', kinds: ['driftwood', 'stones'], take: false };
  if (/^Hold the big button/.test(text)) return { do: 'hold' };
  if (/walk up to a tree/.test(text)) return { do: 'fetch', kinds: TREES, take: false };
  if (/this arrow/.test(text)) return { do: 'turn' };
  if (/^Open the bag: Craft, then Make$/.test(text)) return { do: 'bag', tab: 'craft', then: '[data-do=make]' };
  if (/^Open the bag: Build, Campfire$/.test(text)) return { do: 'bag', tab: 'build', then: '[data-plan=campfire]' };
  if (/^Mark a place/.test(text)) return { do: 'mark' };
  if (/your outline/.test(text)) return { do: 'back' };
  const wood = Number(/(\d+) wood/.exec(text)?.[1]);
  if (!wood) throw new Error(`Nobody would know what to do: ${text}`);
  const stones = Number(/(\d+) stones/.exec(text)?.[1] ?? 0);
  return { do: 'fetch', kinds: have('wood') < wood ? ['driftwood'] : have('stone') < stones ? ['stones'] : [], take: true };
}

/**
 * The next few steps to the nearest of these things, or to an outline, as a direction on the map, or null for whoever is there. It has to be all in one piece, because a page of the game gets it as text.
 */
export function stepsTo(sim: Sim, kinds: readonly string[] | 'outline'): { x: number; y: number } | null {
  const { player: p, structures } = sim.state;
  const area = sim.area;
  const outline = structures.find((s) => !s.done);
  const far = (o: { x: number; y: number }) => Math.hypot(o.x - p.x, o.y - p.y);
  const all: { x: number; y: number }[] = kinds === 'outline' ? (outline ? [{ x: outline.x + 0.5, y: outline.y + 0.5 }] : []) : area.nodes.filter((n) => kinds.includes(n.kind) && far(n) < 40 && sim.nodeOn(area, n.tile));
  for (const at of all.sort((a, b) => far(a) - far(b)).slice(0, 12)) {
    const way = sim.paths.find(area, p, at, { near: 1, who: 'player' });
    if (!way) continue;
    const next = way.find((o) => far(o) > 0.35) ?? at;
    const d = far(next) || 1;
    return { x: (next.x - p.x) / d, y: (next.y - p.y) / d };
  }
  return null;
}

export const wordsIn = (text: string): number => text.split(/\s+/).filter((w) => /[\p{L}\d]/u.test(w)).length;
