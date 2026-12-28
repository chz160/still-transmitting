/** Whether this phone is to draw as many pictures as its screen can show. It has nothing to do with the game that is played, so it is not in the save, and a new game does not change it. */
const KEY = 'still-transmitting/smooth';

/** Off, unless exactly this was kept: whatever lies there may be damaged or from another version. */
export function readSmooth(): boolean {
  try {
    return localStorage.getItem(KEY) === 'true';
  } catch {
    // Nothing is kept in this browser.
    return false;
  }
}

export function keepSmooth(on: boolean): void {
  try {
    localStorage.setItem(KEY, `${on}`);
  } catch {
    // It lasts until the page is closed.
  }
}
