import { ITEMS, type ItemId } from '../data/items.ts';
import { ROUND, SAID } from '../data/puzzles.ts';
import { ago, PEOPLE } from '../data/story.ts';
import { TERMINALS, type TerminalId } from '../data/terminals.ts';
import { lampDrawing, LID_DRAWING, ROOM_DRAWINGS, safeDrawing, strokesDrawing } from './drawings.ts';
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

/** Something to be read on a screen. `act` is what the larger button does, if there is one, and `first` a line that stands above it all. */
export function screenPage(id: TerminalId, act?: { does: string; says: string }, first = ''): string {
  const { by, date, year, to, text } = TERMINALS[id];
  return frame('read', `<div class="scroll">${first && `<p class="first">${first}</p>`}<p class="from"><b>${PEOPLE[by].name}${behindName(by)}</b><br>${date}${to ? `. ${to}` : ''}</p>${text.map((p) => `<p>${p}</p>`).join('')}</div>`,
    `<p class="dim">Written ${ago(year)}</p>${act ? `<button class="go" data-act="${act.does}">${act.says}</button>` : ''}${BACK}`);
}

/** After the right answer, before anything else can be read. */
export const relievedPage = (by: string): string => frame('read', `<div class="scroll"><p>${relieved(by)}</p></div>`, '<button class="go" data-act="on">Go on</button>');
/** The name is one of the game's own, but it comes out of a saved file. */
export const relieved = (by: string): string => SAID.right.replace('{name}', () => by.replace(/[^\p{L}\p{M}' .-]/gu, ''));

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

/** What is in the safe once it is open. The rifles stay in there, whatever becomes of the rest. */
export const safePage = (holds?: ItemId): string => frame('safe', `<p class="asks">${holds ? SAID.safeFull : SAID.safeLeft}</p><div class="inside" role="img" aria-label="A drawing of an open safe with three rusted rifles in it, one of them in pieces${holds ? ', and a clean machete on a cloth' : ''}">${safeDrawing(holds !== undefined)}</div>`,
  `${holds ? `<button class="go" data-act="take">Take the ${ITEMS[holds].name.toLowerCase()}</button>` : ''}${BACK}`);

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
