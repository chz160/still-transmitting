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
  /** Calls per second, over those looked at, from which a screen is surely faster than the cap. One of 60 Hz can seem to reach 64, if the first of them was very late. */
  proof: 66,
  /** How many calls that came after an idle one are looked at, and by how much the middle one must be longer than the known refresh. */
  idle: 5,
  slower: 1.4,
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
  /** The latest times from a call without a picture to the next. */
  private idle: number[] = [];
  private skipped = false;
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
    if (this.capped && this.every > 1 && since >= 0 && since < (this.every - 0.5) * this.refresh) return !(this.skipped = true);
    this.drawn = now;
    this.skipped = false;
    return true;
  }

  /** The time between two pictures that the cap leads to, in ms. Zero while it holds nothing back. */
  get step(): number {
    return this.capped && this.every > 1 ? this.every * this.refresh : 0;
  }

  /** How often a second the screen refreshes, as far as is known. Zero until then. */
  get rate(): number {
    return this.refresh && 1000 / this.refresh;
  }

  private learn(ms: number): void {
    if (!(ms > RULES.blink && ms < RULES.gap)) return;
    this.recent[this.count++ % RULES.recent] = ms;
    // Nothing was done in a call without a picture, so the next one had nothing to wait for but the screen. If it is long in coming, the screen is slower.
    if (this.skipped) {
      this.idle.push(ms);
      if (this.idle.length > RULES.idle) this.idle.shift();
      const middle = this.idle.length < RULES.idle ? 0 : [...this.idle].sort((a, b) => a - b)[RULES.idle >> 1]!;
      if (middle > this.refresh * RULES.slower) return this.know(meanNear(this.idle, middle));
    }
    // Until the rate is known, everything is drawn.
    if (this.count < RULES.recent) return;
    this.sorted.set(this.recent);
    const found = refreshOf(this.sorted.sort());
    // Some browsers give the time at which the call really ran. On a 60 Hz screen one that had to wait for the picture before it is then late, and the next
    // seems early: 20 ms and 13 in turn. The 13 alone would pass for a faster screen, but no screen asks more often than it refreshes.
    if (found < this.refresh || !this.refresh) {
      const all = this.recent.reduce((sum, ms) => sum + ms, 0);
      if (everyOf(found) > 1 && (RULES.recent * 1000) / all < RULES.proof) return;
    }
    const times = found / this.refresh;
    // A little more or less is jitter.
    if (Math.abs(times - 1) < RULES.same) this.know(this.refresh + (found - this.refresh) * RULES.follow, false);
    // Pictures that take longer than a refresh make the calls come at every second or third one. That is no slower screen, or the quality would be
    // blamed for the cap. If it is one after all, some calls get no picture and tell so, or all of them get one, as they should.
    else if (!(times > 1.5 && Math.abs(times - Math.round(times)) < RULES.whole)) this.know(found);
  }

  private know(refresh: number, changed = true): void {
    this.refresh = refresh;
    this.every = everyOf(refresh);
    if (changed) this.idle.length = 0;
  }
}
