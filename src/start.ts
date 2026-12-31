// First of all, before the settings are read: see there.
import { TRIAL } from './platform/apart.ts';
import { startPlace, wasPlayed } from './platform/place.ts';
import { openingSeen } from './platform/scenes.ts';
import { canTurnScreen, enterFullscreen, isPortrait, onLeaveFullscreen } from './platform/screen.ts';
import { settings } from './platform/settings.ts';
import { startCard } from './trial/pages.ts';
import { dress } from './ui/dress.ts';
import { closeHomeGuide } from './ui/homeGuide.ts';
import { make } from './ui/make.ts';
import { blockGestures, onTap } from './ui/tap.ts';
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
  /** The button that was tapped before the game was there to answer. Only the last one counts, as on a page that answers at once. */
  tapped: HTMLElement | null;
  /** Browsers only give sound for a tap, and that may be over by the time that the game is there. */
  audio: AudioContext | null;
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

// Before anything is on the screen that could move or be small.
dress(settings.now);

const title = make(__PREVIEW__ && TRIAL ? startCard(TRIAL) : titlePage(wasPlayed(startPlace().name) !== false, '', true, openingSeen()));
const layer = make('<div class="layer"></div>');
layer.append(title);

const turn = make(turnPage(canTurnScreen()));
const hint = turn.querySelector<HTMLElement>('.dim')!;

function layout(): void {
  turn.hidden = !isPortrait();
  if (!turn.hidden) forget();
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
  tapped: null,
  audio: null,
  arrived: false,
  failed: false,
  fail(loaded) {
    // The first reason is the one that counts.
    if (early.failed) return;
    early.failed = true;
    const again = make(titlePage(false, `The game could not be ${loaded ? 'started. Tap' : 'loaded. Check your connection, then tap'} Play to try again.`, false));
    onTap(again, () => location.reload());
    layer.replaceChildren(again);
  },
  tap(b) {
    if (b.dataset.act === 'closeGuide') return closeHomeGuide(layer);
    if (early.tapped) starting(early.tapped, false);
    early.tapped = b;
    starting(b);
    if (!isPlay(b)) return;
    // Only a tap may ask for these, and it may be long over by the time that the game is there.
    void enterFullscreen();
    try {
      if (early.audio) early.audio.resume().catch(() => {});
      else early.audio = new AudioContext({ latencyHint: 'interactive' });
    } catch {
      // Then the game asks for it with the next tap.
    }
  },
};
window.early = early;

const isPlay = (b: HTMLElement | null) => b?.dataset.act === 'play';
/** The player has turned to something else since, and the world must not start behind that. The game does the same once it is there (`Game.forget`). */
function forget(): void {
  if (!isPlay(early.tapped)) return;
  starting(early.tapped!, false);
  early.tapped = null;
  early.audio?.suspend().catch(() => {});
}

const app = document.getElementById('app')!;
app.append(layer, turn);
// Without this a thumb could zoom the title, and the game would be left like that.
blockGestures(app);
onTap(title, (b) => early.tap(b));
onTap(turn, () => void turnScreen());
layout();
window.addEventListener('resize', layout);
document.addEventListener('visibilitychange', () => document.hidden && forget());
onLeaveFullscreen(forget);

/**
 * Whether a file is one of the game's: the build puts them all into /assets, and the dev server has them in /src. The page is not always as it was built. Cloudflare adds a script for
 * its statistics to the live one, extensions add theirs, and whatever refuses or breaks those must not keep anybody from the game.
 */
const own = (url: string) => ['assets', 'src'].some((dir) => url.startsWith(`${location.origin}/${dir}/`));

// Without the game nothing here would ever answer. An error of loading does not rise, so it is caught on its way down.
window.addEventListener('error', (e) => {
  // What the game fetches later is told by the game.
  if (early.arrived) return;
  if (e.target instanceof HTMLScriptElement && own(e.target.src)) early.fail(false);
  // A browser that is too old gets no further than this.
  else if (e instanceof ErrorEvent && own(e.filename)) early.fail(true);
}, true);

/*
 * Nobody could play without the game's style sheet. The browser holds this script back until that is there or lost, so one of its values tells which. Nothing else does: the error may
 * have come before anybody here could hear it, there is none if some other page was sent in its place, and the link has a sheet in any case, which may not even be read.
 * What little there is to read and to press should still be dark, and large enough for a thumb.
 */
if (!getComputedStyle(document.documentElement).getPropertyValue('--ink')) {
  early.fail(false);
  document.head.append(make('<style>body{margin:24px;background:#0c1518;color:#eef3ee;font:20px sans-serif}h1 span{display:block}button{min-width:160px;min-height:56px;font:inherit}svg{width:64px}</style>'));
}
