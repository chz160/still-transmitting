import { BOATS, PEOPLE, type PersonId } from '../data/story.ts';

/** The name of a boat is set apart from the words around it, as in print. Without that nobody can tell it from the name of a person or of a place. */
const boatName = (name: string): string => `<em>${name}</em>`;

/** What stands behind the name of somebody, with its comma: the job, or what boat they came with. */
export function behindName(id: PersonId): string {
  const { as, boat } = PEOPLE[id];
  if (!boat) return as && `, ${as}`;
  const { kind, name } = BOATS[boat];
  return `, ${[as && `${as} on`, !as && 'of', 'the', kind, boatName(name)].filter(Boolean).join(' ')}`;
}

const NAMED = new RegExp(`\\b(?:${Object.values(BOATS).map((b) => b.name).join('|')})\\b`, 'g');
/** A text of theirs, with the boats in it set apart. */
export const withBoats = (text: string): string => text.replace(NAMED, boatName);
