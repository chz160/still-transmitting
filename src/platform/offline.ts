/** The page's side of playing without a connection. `sw.js` does the work. Without service workers, as in some private windows, the game just plays online. */

/** How long a reload waits for a new version, in ms. */
const PATIENCE = 15_000;
/** Its name has a hash, so it stands for the version. */
const OWN_SCRIPT = new URL(import.meta.url).pathname;

/** Stores the game on the phone, and looks for a new version. `onNew` is called once one is there for the next start. */
export async function keepOffline(onNew: () => void): Promise<void> {
  // Chrome would lay an offer to install over the running game. Whoever wants the game on the home screen finds that in the browser's menu.
  window.addEventListener('beforeinstallprompt', (e) => e.preventDefault());
  // The dev server has nothing to store.
  if (!import.meta.env.PROD) return;
  try {
    const { serviceWorker } = navigator;
    serviceWorker.addEventListener('controllerchange', () => void startsOther().then((other) => other && onNew(), () => {}));
    // Not while the game itself is still coming in.
    if (document.readyState !== 'complete') await new Promise((done) => window.addEventListener('load', done, { once: true }));
    const registration = await serviceWorker.register('/sw.js', { updateViaCache: 'none' });
    registration.active?.postMessage({ started: OWN_SCRIPT });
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
