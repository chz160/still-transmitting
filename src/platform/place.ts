import type { AreaId } from '../sim/types.ts';
import { TRIAL } from './apart.ts';

// Known before the game is there (`src/start.ts`), so import nothing here that is large.

/** Of the database, and in front of every key in localStorage. */
export const NAME = 'still-transmitting';

/** The game takes place on the island. In preview builds a test can ask for the small map that it was written for: `?map=test`, or the same in storage. */
function startMap(): AreaId {
  if (!__PREVIEW__) return 'island';
  let asked = new URLSearchParams(location.search).get('map');
  try {
    asked ??= localStorage.getItem('map');
  } catch {
    // Storage is switched off in this browser.
  }
  return asked === 'test' ? 'test' : 'island';
}

export const startPlace = (): { map: AreaId; name: string } => {
  // Such a page has a storage of its own already. It still hears what others write into the real one, and must not take that for its own game.
  if (__PREVIEW__ && TRIAL) return { map: 'island', name: `${NAME}/scene` };
  const map = startMap();
  // Games on the small map are kept apart, or a look at it would put an end to the one on the island.
  return { map, name: map === 'island' ? NAME : `${NAME}/${map}` };
};

/** Whether a game was ever played here, as far as that can be told at once. Null if the browser does not say. */
export function wasPlayed(name: string): boolean | null {
  try {
    return localStorage.getItem(`${name}/open`) !== null;
  } catch {
    return null;
  }
}
