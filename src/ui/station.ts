import { DOES, LEVER_IDS, LEVERS, ROUND, SAID, SHIFT, SUMP, type LeverId } from '../data/puzzles.ts';
import { ago, PEOPLE, type PersonId } from '../data/story.ts';
import { TERMINALS, type TerminalId } from '../data/terminals.ts';
import type { SimEvent } from '../sim/types.ts';
import { lampDrawing, LEVER_DRAWINGS, LID_DRAWING, ROOM_DRAWINGS, strokesDrawing } from './drawings.ts';
import { make } from './make.ts';
import { behindName } from './people.ts';
import { onTap } from './tap.ts';

/**
 * The page of the stations (docs/PUZZLES.md, section 8). What stands there is on the side away from the thumb, and beside it are the buttons, in the same frame as a note: "Back" is always the lowest of them.
 */
const frame = (kind: string, screen: string, beside: string) => `
  <section class="page solid reading station ${kind}">
    <article class="screen">${screen}</article>
    <aside>${beside}</aside>
  </section>`;

const BACK = '<button class="go quiet" data-act="back">Back</button>';

/** What a button of a page does, and what it says. */
interface Act {
  does: string;
  says: string;
}
/** Something to be read on a screen. `acts` are the buttons over "Back", if there are any, with what most people want as the lowest, and `first` what stands above it all. */
export function screenPage(id: TerminalId, acts: Act | readonly Act[] = [], first = ''): string {
  const { by, date, year, to, text } = TERMINALS[id];
  return frame('read', `<div class="scroll">${first && `<p class="first">${first}</p>`}<p class="from"><b>${PEOPLE[by].name}${behindName(by)}</b><br>${date}${to ? `. ${to}` : ''}</p>${text.map((p) => `<p>${p}</p>`).join('')}</div>`,
    `<p class="dim">Written ${ago(year)}</p>${[acts].flat().map((a, i, all) => `<button class="go${i < all.length - 1 ? ' quiet' : ''}" data-act="${a.does}">${a.says}</button>`).join('')}${BACK}`);
}

const named = (said: string, by: string): string => said.replace('{name}', () => by.replace(/[^\p{L}\p{M}' .-]/gu, ''));
/** After the right answer, before anything else can be read. */
export const relievedPage = (by: string): string => frame('read', `<div class="scroll"><p>${relieved(by)}</p></div>`, '<button class="go" data-act="on">Go on</button>');
/** The name is one of the game's own, but it comes out of a saved file. */
export const relieved = (by: string): string => named(SAID.right, by);
/** The same for her who has stood in the pit: to whoever has just relieved her, and above all that is read there afterwards. */
export const relievedShift = (by: string): string => named(SAID.relieved, by);
export const wasOnShift = (by: string): string => named(SAID.relievedBy, by);

/**
 * The question of the watch: a drawing of each room with a number under it. It keeps itself up to date, so that a thumb that turns a dial quickly never loses the button from under it. `told` are the numbers, which are
 * there again for whoever has gone round once more.
 */
export function countPage(told: number[], does: { report: () => void; again: () => void; back: () => void; turned: (on: boolean) => void }): HTMLElement {
  const arrow = (i: number, by: number) => `<button data-turn="${by}" data-room="${i}" aria-label="${by < 0 ? 'Fewer' : 'More'}: ${ROOM_DRAWINGS[ROUND.rooms[i]!]!.name.toLowerCase()}"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.500" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${by < 0 ? 'm15 5-7 7 7 7' : 'm9 5 7 7-7 7'}"/></svg></button>`;
  const page = make(frame('count', `
    <p class="asks" role="status">${lampDrawing(true)}<span>${SAID.ask}</span></p>
    <div class="dials">${ROUND.rooms.map((digit, i) => `<div class="dial" role="group" aria-label="${ROOM_DRAWINGS[digit]!.name}">${ROOM_DRAWINGS[digit]!.svg}<output></output>${arrow(i, -1)}${arrow(i, 1)}</div>`).join('')}</div>`,
  `<button class="go quiet again" data-act="again">Read again</button><button class="go" data-act="report">Report</button>${BACK}`));
  const update = () => page.querySelectorAll<HTMLElement>('.dial').forEach((d, i) => {
    d.querySelector('output')!.textContent = `${told[i]}`;
    d.querySelector('[data-turn="-1"]')!.classList.toggle('off', told[i] === 0);
    d.querySelector('[data-turn="1"]')!.classList.toggle('off', told[i] === ROUND.each);
  });
  update();
  onTap(page, (b) => {
    if (b.dataset.turn) {
      const i = Number(b.dataset.room);
      const n = Math.max(0, Math.min(ROUND.each, told[i]! + Number(b.dataset.turn)));
      does.turned(n !== told[i]);
      told[i] = n;
      update();
    } else if (b.dataset.act === 'report') does.report();
    else if (b.dataset.act === 'again') does.again();
    else if (b.dataset.act === 'back') does.back();
  });
  return page;
}

/** The screen has not seen what it was told. It says so in the place of the question, and with a frame around it, for whoever does not hear it. */
export function sayWrong(page: HTMLElement): void {
  const asks = page.querySelector<HTMLElement>('.asks')!;
  asks.classList.add('wrong');
  asks.innerHTML = `${lampDrawing(false)}<span>${SAID.wrong}</span>`;
}

/** What is drawn inside the lid of the box: the one thing on the island that looks like that, and what is up there. */
export const lidPage = (): string => frame('lid', `<p class="asks">${SAID.burnt}</p><div class="inside" role="img" aria-label="A drawing of something with four legs and a ladder, and beside it three small fuses">${LID_DRAWING}</div><p>${SAID.lid}</p>`, BACK);

/**
 * The page of the supper bell. Each ring is done at once and takes the next place, and the last one tells. `rung` is called with each of them, `told` with all. What tells the two buttons apart is their shape, as it was
 * with what they were learnt from.
 */
export function bellPage(does: { back: () => void; rung: (long: boolean) => void; told: (rhythm: boolean[]) => void }): HTMLElement {
  const page = make(frame('bell', `
    <p class="asks" role="status"><span>${SAID.rhythm}</span></p>
    ${strokesDrawing([null, null, null, null])}
    <div class="knobs"><button class="dah" data-long="1" aria-label="A long ring"><i></i></button><button class="dit" aria-label="A short ring"><i></i></button></div>`, BACK));
  let rhythm: boolean[] = [];
  onTap(page, (b) => {
    if (b.dataset.act === 'back') return does.back();
    const long = b.dataset.long === '1';
    rhythm.push(long);
    does.rung(long);
    page.querySelector('.strokes')!.outerHTML = strokesDrawing([0, 1, 2, 3].map((i) => rhythm[i] ?? null));
    if (rhythm.length < STROKES) return unsay(page);
    const all = rhythm;
    rhythm = [];
    does.told(all);
  });
  return page;
}
const STROKES = 4;
function unsay(page: HTMLElement): void {
  const asks = page.querySelector<HTMLElement>('.asks')!;
  asks.classList.remove('wrong');
  asks.innerHTML = `<span>${SAID.rhythm}</span>`;
}
/** Nobody has come. What was rung stays there to be looked at, until the next ring begins anew. */
export function sayNobody(page: HTMLElement): void {
  const asks = page.querySelector<HTMLElement>('.asks')!;
  asks.classList.add('wrong');
  asks.innerHTML = `<span>${SAID.nobody}</span>`;
}

/** What a tap on the board has done. */
export type Did = Extract<SimEvent, { type: 'board' }>['did'];
/** The board as it is now. `left` is how much of its time the lever of the mast still has before it goes up by itself, from 1 to 0, or null while it is up. */
export interface BoardNow {
  up: readonly LeverId[];
  wire: boolean;
  left: number | null;
}
/** What the line on the board says about it. Without one it goes on saying what the board carries. */
const boardSays = (lever: LeverId | 'wire', did: Did): string =>
  did === 'drops' ? SAID.tooMuch : did === 'wired' ? SAID.wired : did === 'unwound' ? SAID.unwound : did === 'keeps' ? SAID.mastKeeps : lever === 'mast' ? (did === 'up' ? SAID.mastUp : SAID.mastDown) : SAID.board;

/**
 * The board of the Sump. A lever is the whole of its column, with what hangs on it drawn above it and a bar below it as long as what that takes, in the same units as the long bar over all of them. It is tapped and not
 * dragged. The button for the wire stands apart from the levers, and its place stays empty when it is gone, so that a thumb that taps on meets nothing.
 */
export function boardPage(now: () => BoardNow, does: { back: () => void; pull: (lever: LeverId | 'wire') => Did | undefined }): HTMLElement {
  const page = make(frame('board', `
    <div class="load" role="img"><span>${'<i></i>'.repeat(SUMP.carries)}</span><output></output></div>
    <p class="asks" role="status"><span>${SAID.board}</span></p>
    <div class="levers">${LEVER_IDS.map((id) => `<button data-lever="${id}" role="switch" aria-label="${LEVERS[id].word}, takes ${LEVERS[id].takes}">${LEVER_DRAWINGS[id]}<b>${LEVERS[id].word}</b><span class="track"><i></i>${id === 'mast' ? '<u></u><s></s>' : ''}</span><em>${'<i></i>'.repeat(LEVERS[id].takes)}</em></button>`).join('')}</div>`,
  `<button class="go quiet unwind" data-act="wire">${DOES.unwind}</button>${BACK}`));
  const levers = [...page.querySelectorAll<HTMLElement>('[data-lever]')];
  const update = () => {
    const { up, wire, left } = now();
    const sum = up.reduce((n, id) => n + LEVERS[id].takes, 0);
    const load = page.querySelector<HTMLElement>('.load')!;
    load.setAttribute('aria-label', `${sum} of ${SUMP.carries}`);
    load.querySelectorAll('i').forEach((cell, i) => cell.classList.toggle('on', i < sum));
    load.querySelector('output')!.textContent = `${sum}`;
    for (const b of levers) {
      const on = up.includes(b.dataset.lever as LeverId);
      b.classList.toggle('up', on);
      b.setAttribute('aria-checked', `${on}`);
      if (b.dataset.lever !== 'mast') continue;
      b.classList.toggle('wired', wire);
      b.classList.toggle('back', left !== null);
      b.style.setProperty('--left', `${left ?? 0}`);
    }
    page.querySelector('.unwind')!.classList.toggle('gone', !wire);
  };
  update();
  onTap(page, (b) => {
    if (b.dataset.act === 'back') return does.back();
    const lever = b.dataset.act === 'wire' ? 'wire' : (b.dataset.lever as LeverId);
    const did = does.pull(lever);
    if (!did) return;
    const asks = page.querySelector<HTMLElement>('.asks')!;
    asks.classList.toggle('wrong', did === 'drops' || did === 'wired');
    asks.innerHTML = `<span>${boardSays(lever, did)}</span>`;
    // It goes up under the thumb and comes down again.
    b.classList.remove('falls');
    if (did === 'drops') {
      void b.offsetWidth;
      b.classList.add('falls');
    }
    update();
  });
  return page;
}

/** The question of the screen in the pit, and the names of all who were ever on shift there. */
export function shiftPage(does: { back: () => void; again: () => void; name: (who: PersonId) => void }): HTMLElement {
  const page = make(frame('shift', `
    <p class="asks" role="status"><span>${SAID.shift}</span></p>
    <div class="names">${SHIFT.names.map((id) => `<button data-name="${id}">${PEOPLE[id].name}</button>`).join('')}</div>`, `<button class="go quiet" data-act="again">Read again</button>${BACK}`));
  onTap(page, (b) => {
    if (b.dataset.name) does.name(b.dataset.name as PersonId);
    else if (b.dataset.act === 'again') does.again();
    else if (b.dataset.act === 'back') does.back();
  });
  return page;
}
/** Somebody has not been on that shift for a long time, or never was. */
export function sayNotOn(page: HTMLElement, who: PersonId): void {
  const asks = page.querySelector<HTMLElement>('.asks')!;
  asks.classList.add('wrong');
  asks.innerHTML = `<span>${PEOPLE[who].name}. ${SAID.notOn}</span>`;
}
/** Who is on shift, and for how long. Nothing has happened yet. */
export const onShiftPage = (who: PersonId): string => frame('read', `<div class="scroll"><p class="from"><b>${PEOPLE[who].name}</b></p><p>${SAID.isOn}</p></div>`, `<button class="go" data-act="relieve">${DOES.relieve}</button>${BACK}`);
