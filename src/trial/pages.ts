import { CAP } from '../render/pace.ts';
import { TRIALS, type TrialName } from '../platform/apart.ts';
import { BUDGET, type Summary } from './meter.ts';

// The pages of the measured scenes. `start.ts` shows the first one before the game is there, so import nothing large here. Preview builds only: what players get has none of this, not even its styles.

export const TITLES: Record<TrialName, string> = { raid: 'A raid at night in heavy rain', forest: 'The thickest wood', warden: 'The last fight' };

/** Seconds: left out while the phone settles, played as always, drawn as fast as the screen asks, each step of `MORE`, and with nothing to draw, to see how fast the screen itself is. */
export const PARTS = { settles: 3, plays: 50, free: 10, more: 5, looks: 0.5 } as const;

/** How many times the pixels of play are drawn, one step after the other. The cap is on again, so what this tells does not depend on how fast the screen is. */
export const MORE = [2, 3] as const;

const STYLE = `<style>
.trial { justify-items: stretch; align-content: safe center; gap: 8px; padding-top: calc(var(--st) + 8px); padding-bottom: calc(var(--sb) + 8px); font-size: 16px; line-height: 1.3; }
.trial h2 { font-size: 21px; display: flex; flex-wrap: wrap; justify-content: space-between; gap: 0 16px; }
.trial h2 small { color: var(--dim); font-size: 16px; font-weight: 400; }
.trial p { max-width: none; line-height: 1.3; text-align: left; }
.trial .cols { display: grid; grid-template-columns: 1fr 1fr; gap: 0 22px; }
.trial dl { margin: 0; }
.trial dl div { display: flex; justify-content: space-between; gap: 10px; padding: 1px 0; border-bottom: 1px solid #ffffff1f; }
.trial dt { text-align: left; color: var(--dim); }
.trial dd { margin: 0; text-align: right; font-weight: 650; }
.trial dd.told { font-weight: 400; }
.trial .row { display: flex; flex-wrap: wrap; gap: 8px; }
.trial .go { display: grid; place-items: center; min-width: 0; min-height: 48px; height: 48px; padding: 0 18px; font-size: 17px; color: inherit; text-decoration: none; }
.trial .go:not(.quiet) { color: var(--signal-ink); }
@media (max-width: 760px) { .trial .cols { gap: 0 14px; } .trial dl div { gap: 6px; } .trial .go { padding: 0 11px; font-size: 16px; } }
@media (max-height: 380px) { .trial.numbers { gap: 4px; padding-top: calc(var(--st) + 2px); padding-bottom: calc(var(--sb) + 2px); } .trial.numbers p { line-height: 1.2; } .trial.numbers dl div { padding: 0; line-height: 1.2; } }
.trial.card { align-content: end; justify-items: start; background: linear-gradient(75deg, #081013e8 32%, #081013bf 62%, transparent 86%); }
.trial.card p { max-width: 58ch; }
</style>`;

const link = (to: TrialName, words = TITLES[to]) => `<a class="go quiet" href="?scene=${to}">${words}</a>`;
const HOME = '<a class="go quiet" href="/">To the game</a>';

/** `note` if a run has just been broken off. */
export function startCard(what: TrialName | 'list', note = ''): string {
  if (what === 'list') {
    return `<section class="page title trial card">${STYLE}
      <h2>Three scenes to measure this phone with</h2>
      <p>Each plays by itself for a minute and ends with one page of numbers. Your own game, its settings and its backup are not touched.</p>
      <div class="row">${TRIALS.map((t) => link(t)).join('')}${HOME}</div>
    </section>`;
  }
  return `<section class="page title trial card">${STYLE}
    <h2>${TITLES[what]}</h2>
    ${note ? `<p class="note">${note}</p>` : ''}
    <p>This plays by itself for about a minute. Leave the phone lying there, then take a picture of the page of numbers that comes after it.</p>
    <p>It is no part of your own game: that, its settings and its backup are not touched.</p>
    <div class="row"><button class="go" data-act="play">Start</button>${HOME}</div>
  </section>`;
}

/** How often a second the screen calls for a picture. A phone that is too slow for its screen is called less often, so the calls in play alone do not tell which of the two is slow. */
export interface Screen {
  /** The fastest that was ever seen. */
  most: number;
  /** Right after the last picture, with nothing to draw. Zero if it was not seen. */
  idle: number;
  /** In the measured part. */
  play: number;
}

/** What came of drawing more pixels than in play. */
export interface Extra {
  /** How many times as many there really were: a browser may not make the canvas as large as it was asked to. */
  times: number;
  /** Pictures in a usual second, and as many as the cap allows on this screen. */
  fps: number;
  cap: number;
}

/** What the page has to say besides the times. */
export interface Circumstances {
  scene: TrialName;
  play: Summary;
  free: Summary;
  more: readonly Extra[];
  rate: Screen;
  screen: { width: number; height: number; density: number };
  /** The canvas in play. */
  drawn: { width: number; height: number };
  version: string;
  when: string;
}

const ms = (n: number) => `${n.toFixed(1)} ms`;
const times = (n: number) => `${Math.round(n * 10) / 10}`;
const row = (name: string, value: string, told = false) => `<div><dt>${name}</dt><dd${told ? ' class="told"' : ''}>${value}</dd></div>`;

/** Everything on one screen, so that one screenshot of it is enough. */
export function numbersPage({ scene, play, free, more, rate, screen, drawn, version, when }: Circumstances): string {
  const main = play.whole ?? play.work;
  const share = (n: number) => `${Math.round((100 * n) / BUDGET)}%`;
  const next = TRIALS[(TRIALS.indexOf(scene) + 1) % TRIALS.length]!;
  return `<section class="page solid trial numbers">${STYLE}
    <h2>${TITLES[scene]} <small>${when}, version ${version}</small></h2>
    <div class="cols">
      <dl>
        ${row('Frames a second, average', play.fps.toFixed(1))}
        ${row('In the slowest second', `${play.slowest}`)}
        ${row('Slowest 1%, longest', `${ms(play.gap.p99)}, ${Math.round(play.gap.longest)}`)}
        ${row('Late frames', `${play.late} of ${play.frames}`)}
        ${row('Without the cap', `${free.fps.toFixed(0)} a second`)}
        ${row('Screen, asked in play', `${rate.most.toFixed(0)}, ${rate.play.toFixed(0)}`)}
        ${row(`At ${more.map((m) => times(m.times)).join(', ')} times the pixels`, more.map((m) => m.fps).join(', '))}
        ${row('Quality', play.levels.map(([name, s]) => `${name} ${Math.round(s)} s`).slice(-3).join(', '))}
      </dl>
      <dl>
        ${row('Main thread, of 16.7 ms', `${ms(main.mean)}, ${share(main.mean)}`)}
        ${row('Slowest 1% of it', `${ms(main.p99)}, ${share(main.p99)}`)}
        ${row('Of that, the game', `${ms(play.work.mean)}, ${ms(play.work.p99)}`)}
        ${row('Graphics chip', play.chip ? `${ms(play.chip.mean)}, ${ms(play.chip.p99)}` : 'browser does not say', !play.chip)}
        ${row('Draw calls, most', `${play.calls.most}`)}
        ${row('Triangles, most', `${Math.round(play.triangles / 1000)}k`)}
        ${row('Size', `${screen.width}×${screen.height} at ${(drawn.width / screen.width).toFixed(2)} of ${screen.density.toFixed(2)}`)}
      </dl>
    </div>
    <p class="dim">${cannot(play, free, rate, more)}</p>
    <div class="row"><button class="go" data-act="again">Once more</button>${link(next, `Next: ${TITLES[next]}`)}${HOME}</div>
  </section>`;
}

/** What these numbers do not tell, in plain words. */
export function cannot(play: Summary, free: Summary, rate: Screen, more: readonly Extra[] = []): string {
  const chip = play.chip ? 'The time of the graphics chip is what the browser says, and rough.' : 'This browser does not tell how busy the graphics chip is.';
  return `${[chip, room(play, more), left(free.fps, rate, hasRoom(more))].filter(Boolean).join(' ')} Not measured: heat, battery, and how it is after half an hour.`;
}

/** So near to what the cap allows, all of it came but for a picture or two. */
const ALL = 0.97;
/** Fewer times the pixels than this are no load worth speaking of. */
const LARGER = 1.5;

const holds = (m: Extra) => m.fps >= m.cap * ALL;
/** The steps that really had more to draw. */
const larger = (more: readonly Extra[]) => more.filter((m) => m.times >= LARGER);
/** Whoever has room for twice the pixels at 60 could draw those of play at 120, so it is not the chip that keeps the pictures back. */
const hasRoom = (more: readonly Extra[]): boolean => larger(more).some(holds);

/**
 * What more pixels say about the graphics chip. A step that got all the pictures that the cap allows had room for its pixels, whatever came before it. One that did not shows only that there is no room for that many: a chip that is busy half of the time fails at twice the pixels, like one that is full. And it shows that only if all pictures had come in play.
 * Otherwise nobody knows what held them back, and it may be the same thing.
 */
function room(play: Summary, more: readonly Extra[]): string {
  const steps = larger(more);
  if (!steps.length) return more.length ? 'The browser gave no larger picture, so the graphics chip could not be tried with more pixels.' : '';
  const at = `the pixels of ${play.levels.at(-1)?.[0] ?? 'this'} quality`;
  const best = steps.findLastIndex(holds);
  const [held, short] = [steps[best], steps[best + 1]];
  if (held && !short) return `With ${times(held.times)} times ${at} ${held.fps} a second still came, so the graphics chip has clear room left.`;
  if (held && short) return `With ${times(held.times)} times ${at} ${held.fps} still came, with ${times(short.times)} times only ${short.fps}, so the graphics chip has some room left.`;
  if (play.fps < steps[0]!.cap * ALL) return 'Too few pictures came in play already, so more pixels do not tell what the graphics chip has left.';
  return `With ${times(short!.times)} times ${at} only ${short!.fps} came, so there is no room for so many. How much less there is this does not tell.`;
}

/** From this part of a rate on, it is that rate: a picture is missed now and then. */
const NEAR = 0.92;
/** Pictures a second from which on there were surely more than the cap allows. */
const OVER_CAP = 66;

/** What the pictures without the cap say about what is left. They can be held back by the screen or by the phone, and only the first may pass for "tells nothing". */
function left(fps: number, { most, idle }: Screen, chipHasRoom: boolean): string {
  if (!most) return 'How fast this screen is could not be seen, so the frames without the cap tell nothing.';
  const [came, can] = [fps.toFixed(0), most.toFixed(0)];
  if (fps >= most * NEAR) {
    return most < OVER_CAP
      ? `This screen shows no more than ${can}, so the frames without the cap tell nothing either.`
      : `The ${came} without the cap are all that this screen shows, so there may be more left than that.`;
  }
  if (fps >= OVER_CAP) return `Only the ${came} without the cap of 60 tell what it has left.`;
  // Many screens slow down by themselves when nobody touches them.
  if (idle && fps >= idle * NEAR) return `This screen can show ${can}, but at the end it asked for only ${idle.toFixed(0)}, even with nothing to draw. So the frames without the cap do not tell whether the screen or the phone was slow.`;
  // The full 60 on a faster screen may still leave up to half of the time for each: they only just missed the refresh before.
  return `This screen can show ${can}, but without the cap only ${came} came: ${chipHasRoom ? 'probably something other than the graphics chip' : 'the phone'} was too slow for more${fps < CAP * ALL ? ', so little or nothing is left' : ''}.`;
}

/** In the place of the words about a game that waits, when the browser has taken the graphics away. */
export function lostInScene(tries: number): string {
  const how = tries ? `Still no picture after ${tries} ${tries === 1 ? 'try' : 'tries'}. The page keeps trying, and closing other apps may help.` : 'The browser has taken the graphics away. This is usually short.';
  return `${how} A minute that was not over has to be started again.`;
}
