import { startPlace, wasPlayed } from './platform/place.ts';
import { canTurnScreen, enterFullscreen, isPortrait } from './platform/screen.ts';
import { closeHomeGuide } from './ui/homeGuide.ts';
import { make } from './ui/make.ts';
import { onTap } from './ui/tap.ts';
import { starting, titlePage, turnPage } from './ui/title.ts';

/*
 * The title, on the screen with the first paint, while the game is still on its way. The build writes this file with all that it imports into
 * index.html (see vite.config.ts), so keep it small. The pages come from the functions that the game uses, and the game takes over these very
 * elements, so nothing can jump.
 */

/** How long after the tap a phone that did not refuse gets to turn the screen, in ms, before the page says how to do it by hand. */
const TURN_TIME = 1500;

/** What the game finds here. */
export interface Early {
  /** Holds the open page, for now the title. */
  layer: HTMLElement;
  /** Asks to turn the phone, and looks after itself. */
  turn: HTMLElement;
  /** Buttons that were tapped before the game was there to answer. */
  tapped: HTMLElement[];
  /** The code of the game is there and runs. From then on it takes care of its own errors. */
  arrived: boolean;
  /** The game did not arrive or could not start, and the title says so. */
  failed: boolean;
  /** Says that, with a button to try it again. `loaded` if it did arrive. */
  fail: (loaded: boolean) => void;
  /** Answers a tap on the title. The game puts its own answer here. */
  tap: (b: HTMLElement) => void;
}

declare global {
  interface Window {
    early: Early;
  }
}

const title = make(titlePage(wasPlayed(startPlace().name) !== false));
const layer = make('<div class="layer"></div>');
layer.append(title);

const turn = make(turnPage(canTurnScreen()));
const hint = turn.querySelector<HTMLElement>('.dim')!;

function layout(): void {
  turn.hidden = !isPortrait();
  // The next time starts with the button alone again, if there is one.
  if (turn.hidden) hint.hidden = canTurnScreen();
}

async function turnScreen(): Promise<void> {
  const late = new Promise((done) => setTimeout(done, TURN_TIME));
  // Only a refusal ends the wait early. Chrome answers a lock once the screen has turned, so on a phone that stays upright it never does.
  await Promise.race([late, enterFullscreen().then((agreed) => agreed && late)]);
  if (isPortrait()) hint.hidden = false;
}

const early: Early = {
  layer,
  turn,
  tapped: [],
  arrived: false,
  failed: false,
  fail(loaded) {
    early.failed = true;
    const again = make(titlePage(false, `The game could not be ${loaded ? 'started. Tap' : 'loaded. Check your connection, then tap'} Play to try again.`, false));
    onTap(again, () => location.reload());
    layer.replaceChildren(again);
  },
  tap(b) {
    early.tapped.push(b);
    if (b.dataset.act === 'closeGuide') return closeHomeGuide(layer);
    starting(b);
    // Only a tap may ask for this, and it may be long over by the time that the game is there.
    if (b.dataset.act === 'play') void enterFullscreen();
  },
};
window.early = early;

document.getElementById('app')!.append(layer, turn);
onTap(title, (b) => early.tap(b));
onTap(turn, () => void turnScreen());
layout();
window.addEventListener('resize', layout);
// Without the game nothing here would ever answer. An error of loading does not rise, so it is caught on its way down.
window.addEventListener('error', (e) => {
  if (e.target instanceof HTMLScriptElement) early.fail(false);
  // A browser that is too old gets no further than this. Not every error is the game's: extensions make some too.
  else if (!early.arrived && e instanceof ErrorEvent && e.filename.startsWith(location.origin)) early.fail(true);
}, true);
