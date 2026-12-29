import { scriptOf } from './renewal.ts';

/** The page's side of playing without a connection. `sw.js` does the work. Without service workers, as in some private windows, the game just plays online. */

/** How long anything here waits for the browser or the server, in ms. */
const PATIENCE = 15_000;
/** Its name has a hash, so it stands for the version. */
export const OWN_SCRIPT = new URL(import.meta.url).pathname;

/**
 * Listens to what the browser says only once, as early as when the page has loaded. Call it before anything that takes long: the game may not be there yet. A new version that takes
 * over meanwhile needs no listener, because `keepOffline` asks for it.
 */
export function hearBrowser(): void {
  // Chrome would lay an offer to install over the title or the running game. Whoever wants the game on the home screen finds that in the browser's menu.
  window.addEventListener('beforeinstallprompt', (e) => e.preventDefault());
}

/**
 * Stores the game on the phone, and looks for a new version. For a game that has started. `onNew` is told what `nextVersion` says whenever that may have changed. It can also go
 * back to null: while a new version goes online, a server may answer with the new one and then with the old one again.
 */
export async function keepOffline(onNew: (next: string | null) => void): Promise<void> {
  // The dev server has nothing to store.
  if (!import.meta.env.PROD) return;
  try {
    const { serviceWorker } = navigator;
    const look = () => void nextVersion().then(onNew);
    serviceWorker.addEventListener('controllerchange', look);
    // A page that comes back as it was, by the back button, has heard of nothing in the meantime.
    window.addEventListener('pageshow', (e) => e.persisted && look());
    // One may have come in while this page was still on its way.
    if (serviceWorker.controller) look();
    // The game is there, so nothing of its own is still coming in. Do not wait for `load`: a script that somebody else has put into the page can hold that back for minutes, or for good.
    const registration = await serviceWorker.register('/sw.js', { updateViaCache: 'none' });
    // Not if another version is on its way in: the browser answers above only when that one is stored, and wants to put it in charge just then. An old worker that is woken at
    // that moment stays for another half a minute, and it would take nothing away.
    if (!registration.installing && !registration.waiting) registration.active?.postMessage({ started: OWN_SCRIPT });
    // From the home screen the page may stay open for days.
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden) registration.update().catch(() => {});
    });
  } catch {
    // Not offered, refused, no room, or cut off. The next start tries again.
  }
}

/**
 * The script of the version that the next start gets, or null if that is the one that is running, or if it would not start. Usually the first worker to take over has
 * the same one, but not if a new version came out in between, or if the page went past the worker, as it does in a hard reload.
 */
export async function nextVersion(): Promise<string | null> {
  try {
    const page = await fetch('/');
    const script = page.ok ? scriptOf(await page.text()) : null;
    // A browser that is short of room may have thrown away what was stored. Then both come from the server, which in the middle of a deploy may have only one of them.
    return script && script !== OWN_SCRIPT && (await fetch(script)).ok ? script : null;
  } catch {
    return null;
  }
}

const late = (): Promise<null> => new Promise((done) => setTimeout(() => done(null), PATIENCE));

/** The same for whoever waits for the answer: a server that never gives one counts as none. */
export const nextInTime = (): Promise<string | null> => Promise.race([nextVersion(), late()]);

/** Starts the new version that is on the phone. Returns only if there is none, or if the browser does not do it. */
export async function startNext(): Promise<void> {
  if (!(await nextInTime())) return;
  location.reload();
  await late();
}

/** Gets the newest version, if there is a connection, and starts it. Only for a page where no game is running. */
export async function reloadNewest(): Promise<void> {
  try {
    await Promise.race([newest(), late()]);
  } catch {
    // Then the one that is there has to do.
  }
  location.reload();
}

async function newest(): Promise<void> {
  const registration = await navigator.serviceWorker.getRegistration();
  await registration?.update();
  const worker = registration?.installing ?? registration?.waiting;
  if (worker) await new Promise<void>((done) => worker.addEventListener('statechange', () => /activated|redundant/.test(worker.state) && done()));
}
