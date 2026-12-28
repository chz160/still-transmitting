/** Pictures per second that the cap allows. */
export const CAP = 60;

/** Times in ms. */
const RULES = {
  /** Calls of the screen that are looked at to tell its rate: about 0.3 s at 60 Hz. */
  recent: 16,
  /** Which of them counts, from the shortest. Slow pictures only make some longer, and one that comes early by chance is not enough. */
  short: 4,
  /** Those within these bounds of it are taken for one refresh of the screen, and averaged, so that jitter cancels out. */
  near: [0.7, 1.4],
  rounds: 4,
  /** Longer gaps are a hidden page or a load, shorter ones two calls for one refresh. Neither says anything about the screen. */
  gap: 250,
  blink: 1.5,
  /** Part of the cap that a rate may be over it: screens are not exact, and nor is this measurement. */
  over: 0.1,
  /** How near to a whole number of refreshes a slower rate must be to be taken for slow pictures. */
  whole: 0.1,
  /** How near to the known rate a new measurement must be to be the same, and how fast it then draws the known one along. */
  same: 0.15,
  follow: 0.1,
} as const;

/** The mean of the times that are near one of them. */
function meanNear(times: ArrayLike<number>, one: number): number {
  const [from, to] = RULES.near;
  let sum = 0;
  let n = 0;
  for (let i = 0; i < times.length; i++) {
    const ms = times[i]!;
    if (ms < one * from || ms > one * to) continue;
    sum += ms;
    n++;
  }
  return sum / n;
}

/** The time between two refreshes, from the latest times between calls, sorted by length. The short one to begin with is too short by the jitter, so this closes in on the middle. */
export function refreshOf(sorted: ArrayLike<number>): number {
  let ms = sorted[RULES.short]!;
  for (let i = 0; i < RULES.rounds; i++) ms = meanNear(sorted, ms);
  return ms;
}

/** How many refreshes there are to a picture, so that there are at most `CAP` a second. Always the same number, because uneven steps are seen as stutter. */
export const everyOf = (refresh: number) => Math.max(1, Math.ceil(1000 / refresh / CAP - RULES.over));

/**
 * Decides which calls of the screen get a picture. It knows nothing but the times that it is given.
 *
 * It goes by the time since the last picture and not by counting calls, so a slow picture is followed by the next one at the first chance.
 */
export class Pace {
  /** Off if the player wants every picture that the screen can show. */
  capped = true;
  private recent = new Float64Array(RULES.recent);
  private sorted = new Float64Array(RULES.recent);
  private count = 0;
  private last = -Infinity;
  private drawn = -Infinity;
  private refresh = 0;
  private every = 1;

  /** Whether to draw now. `now` is the time that the browser gives with the call. */
  draws(now: number): boolean {
    this.learn(now - this.last);
    this.last = now;
    const since = now - this.drawn;
    // Half a refresh early is on time: the calls are never exact. A clock that has gone back must not stop the picture.
    if (this.capped && this.every > 1 && since >= 0 && since < (this.every - 0.5) * this.refresh) return false;
    this.drawn = now;
    return true;
  }

  /** The time between two pictures that the cap leads to, in ms. Zero while it holds nothing back. */
  get step(): number {
    return this.capped && this.every > 1 ? this.every * this.refresh : 0;
  }

  private learn(ms: number): void {
    if (!(ms > RULES.blink && ms < RULES.gap)) return;
    this.recent[this.count++ % RULES.recent] = ms;
    // Until the rate is known, everything is drawn.
    if (this.count < RULES.recent) return;
    this.sorted.set(this.recent);
    const found = refreshOf(this.sorted.sort());
    // Pictures that take longer than a refresh make the calls come at every second or third one. That is no slower screen, or the quality would be
    // blamed for the cap. If the screen really has changed to such a rate, the pictures fall on the same moments either way.
    const times = found / this.refresh;
    if (times > 1.5 && Math.abs(times - Math.round(times)) < RULES.whole) return;
    // A little more or less is jitter. A real change is taken at once.
    this.refresh = Math.abs(times - 1) < RULES.same ? this.refresh + (found - this.refresh) * RULES.follow : found;
    this.every = everyOf(this.refresh);
  }
}
