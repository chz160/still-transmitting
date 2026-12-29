/** The page's side of playing without a connection. `sw.js` does the work. Without service workers, as in some private windows, the game just plays online. */

/** How long a reload waits for a new version, in ms. */
const PATIENCE = 15_000;
/** Its name has a hash, so it stands for the version. */
const OWN_SCRIPT = new URL(import.meta.url).pathname;

/** There is a new version for the next start. */
let renewed = false;
/** Whom to tell that. */
let tell = () => {};

/**
 * Listens to what the browser says by itself. Call it before anything that takes long: the browser says each of these once, as early as when the page has
 * loaded, and the game may not be there yet. What is said about a new version is kept for `keepOffline`.
 */
export function hearBrowser(): void {
  // Chrome would lay an offer to install over the title or the running game. Whoever wants the game on the home screen finds that in the browser's menu.
  window.addEventListener('beforeinstallprompt', (e) => e.preventDefault());
  try {
    const found = (other: boolean) => {
      if (!other) return;
      renewed = true;
      tell();
    };
    navigator.serviceWorker.addEventListener('controllerchange', () => void startsOther().then(found, () => {}));
  } catch {
    // Without service workers nothing new comes in while the page is open.
  }
}

/** Stores the game on the phone, and looks for a new version. For a game that has started. `onNew` is called once one is there for the next start, also if that was before this call. */
export async function keepOffline(onNew: () => void): Promise<void> {
  // The dev server has nothing to store.
  if (!import.meta.env.PROD) return;
  tell = onNew;
  if (renewed) onNew();
  try {
    const { serviceWorker } = navigator;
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
 * Whether the next start gets another version than the one that is running. Usually the first worker to take over has the same one, but not if a new version came
 * out in between, or if the page went past the worker, as it does in a hard reload.
 */
async function startsOther(): Promise<boolean> {
  return !(await (await fetch('/')).text()).includes(OWN_SCRIPT);
}

/** Gets the newest version, if there is a connection, and starts it. Only for a page where no game is running. */
export async function reloadNewest(): Promise<void> {
  try {
    await Promise.race([newest(), new Promise((done) => setTimeout(done, PATIENCE))]);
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
