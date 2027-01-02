import { CLUE_COUNT, CLUE_IDS, CLUES, type ClueId } from '../data/clues.ts';
import { tells } from '../data/difficulty.ts';
import { PLACES } from '../data/places.ts';
import { PEOPLE } from '../data/story.ts';
import { ROUND } from '../data/puzzles.ts';
import { SIGNAL_AGAIN } from '../data/signal.ts';
import { isDone, partBack, puzzleLine, roundSeen } from '../sim/systems/puzzles.ts';
import { strokesSeen } from '../sim/systems/supper.ts';
import { comesAgain, goalOf } from '../sim/systems/signal.ts';
import { settings } from '../platform/settings.ts';
import { lampDrawing, ROOM_DRAWINGS, strokesDrawing } from './drawings.ts';
import { make } from './hud.ts';
import { icon } from './icons.ts';
import type { Shell, Tab } from './menu.ts';
import { Roll } from './roll.ts';

/** One heading in the journal and what is under it. */
interface Section {
  title: string;
  rows: string[];
}

/** What the survivors know: the notes from the caves, and what there is to do. It belongs to the world, so whoever comes ashore next finds all of it in here. */
export class JournalTab implements Tab {
  readonly id = 'journal';
  readonly label = 'Journal';
  readonly icon = 'journal';
  private roll = new Roll('notes');
  readonly list = this.roll.root;
  readonly panel = make('<div class="about"></div>');
  /** Found since the journal was last looked at. They stay marked for as long as the menu is open. */
  private fresh = new Set<ClueId>();

  /** How far down the list was when a note was opened from it. A list that leaves the page forgets that. */
  private at = 0;

  constructor(private shell: Shell) {}

  caption(): string {
    return `${this.found.length} of ${CLUE_COUNT} notes found`;
  }

  private get found(): readonly ClueId[] {
    return this.shell.sim.state.known.clues;
  }

  hasNews(): boolean {
    return this.found.length > this.shell.sim.state.story.noted;
  }

  begin(): void {
    this.fresh.clear();
    this.roll.scroller.scrollTop = 0;
  }

  open(): void {
    for (const id of this.found.slice(this.shell.sim.state.story.noted)) this.fresh.add(id);
    // Draws the page as well.
    this.shell.send({ type: 'noted' });
    // What is new may be far down. Its heading stands above it if it is the first of its cave.
    const { scroller } = this.roll;
    // Not with `:has()`: a browser that does not know it throws, and the journal would never open.
    const first = scroller.querySelector('.entry i')?.closest('.entry');
    if (first) {
      const on = first.previousElementSibling?.matches('h3') ? first.previousElementSibling : first;
      scroller.scrollTop += on.getBoundingClientRect().top - scroller.getBoundingClientRect().top;
    }
    this.roll.mark();
  }

  release(): void {}

  /** Every part of the journal, in the order in which it stands there. One with nothing in it is left out, heading and all. The journals of those who came before (#30) are one more. */
  private sections(): Section[] {
    const caves = [...new Set(CLUE_IDS.map((id) => CLUES[id].cave))];
    return caves.map((cave) => ({ title: PLACES[cave].name, rows: CLUE_IDS.filter((id) => CLUES[id].cave === cave && this.found.includes(id)).map((id) => this.row(id)) }));
  }

  private row(id: ClueId): string {
    const { name, by } = CLUES[id];
    return `<button class="row entry" data-clue="${id}"><b>${name}</b>${this.fresh.has(id) ? '<i>New</i>' : ''}<span>${PEOPLE[by].name}</span></button>`;
  }

  update(): void {
    const { sim } = this.shell;
    const html = this.sections().filter((s) => s.rows.length).map((s) => `<h3>${s.title}</h3>${s.rows.join('')}`).join('');
    const { scroller } = this.roll;
    const at = scroller.scrollTop;
    scroller.innerHTML = html || `<p class="none">${icon('journal')}Notes that you find are kept here.</p>`;
    scroller.scrollTop = at;
    this.roll.mark();
    // Without an arrow nobody would notice it with the effects turned off.
    const again = !tells(sim.state.difficulty, 'beacon') && settings.now.volumes.effects > 0 && comesAgain(sim);
    this.panel.innerHTML = `<div class="scroll"><h2>What now</h2><p class="goal">${goalOf(sim)}</p>${again ? `<p class="again">${SIGNAL_AGAIN}</p>` : ''}${[partBack(sim), puzzleLine(sim)].map((line) => line && `<p class="puzzle">${line}</p>`).join('')}${this.round()}${this.strokes()}</div>`;
  }

  /** What they have been asked to count, as far as somebody has looked at it: one lamp for each that hangs there. Nobody has to write anything down, and whoever comes next has it as well. */
  private round(): string {
    const { sim } = this.shell;
    const seen = isDone(sim, 'tideCount') ? null : roundSeen(sim, 'tidewell');
    if (!seen) return '';
    return `<div class="round">${seen.map((lamps, i) => {
      const { name, svg } = ROOM_DRAWINGS[ROUND.rooms[i]!]!;
      const says = `${name}: ${lamps.filter((l) => l).length} burn, ${lamps.filter((l) => l === false).length} are broken, ${lamps.filter((l) => l === null).length} not looked at`;
      return `<div role="img" aria-label="${says}">${svg}<span>${lamps.map((l) => (l === null ? '<i></i>' : lampDrawing(l))).join('')}</span></div>`;
    }).join('')}</div>`;
  }

  /** What they have seen somebody tap, as far as they have seen it. It is there from the first time on, before anybody knows what it is good for. */
  private strokes(): string {
    const { sim } = this.shell;
    const seen = isDone(sim, 'rootBell') ? [] : strokesSeen(sim);
    return seen.some((l) => l !== null) ? `<div class="heard">${icon('spoon')}${strokesDrawing(seen)}</div>` : '';
  }

  press(b: HTMLElement): void {
    if (!b.dataset.clue) return;
    this.at = this.roll.scroller.scrollTop;
    this.shell.read(b.dataset.clue as ClueId);
  }

  back(): void {
    this.roll.scroller.scrollTop = this.at;
    this.roll.mark();
  }
}
