import type { ItemId } from '../data/items.ts';
import { STRUCTURE_IDS, STRUCTURES, type StructureKind } from '../data/structures.ts';
import { count } from '../sim/pack.ts';
import { missing } from '../sim/systems/build.ts';
import { isRuin } from '../sim/systems/structures.ts';
import type { Sim } from '../sim/sim.ts';
import { make } from './hud.ts';
import { icon } from './icons.ts';
import { haveNeed, sayNeeds } from './materials.ts';
import type { Shell, Tab } from './menu.ts';
import { picture } from './pictures.ts';
import { Roll } from './roll.ts';

type Needs = { item: ItemId; n: number }[];

const costOf = (kind: StructureKind): Needs => (Object.entries(STRUCTURES[kind].cost) as [ItemId, number][]).map(([item, n]) => ({ item, n }));

/** What all that is marked out here still needs, added up. */
export function openNeeds(sim: Sim): { pieces: number; needs: Needs } {
  const open = sim.state.structures.filter((s) => !s.done && s.area === sim.area.id);
  const needs: Needs = [];
  for (const { item, n } of open.flatMap(missing)) {
    const known = needs.find((o) => o.item === item);
    if (known) known.n += n;
    else needs.push({ item, n });
  }
  return { pieces: open.length, needs };
}

/** What can be built. One tap closes the bag and starts placing: marking out costs nothing, so there is nothing to confirm. */
export class BuildTab implements Tab {
  readonly id = 'build';
  readonly label = 'Build';
  readonly icon = 'plan';
  private roll = new Roll('plans');
  readonly list = this.roll.root;
  readonly panel = make('<div class="about"></div>');
  private rows = new Map<StructureKind, HTMLElement>();

  constructor(private shell: Shell) {}

  caption(): string {
    return 'Choose one, then its place';
  }

  open(): void {
    // The pictures take a moment to draw, so they wait until somebody looks.
    if (!this.rows.size) {
      for (const kind of STRUCTURE_IDS) this.rows.set(kind, this.tile(kind));
      this.roll.scroller.append(...this.rows.values());
    }
    this.update();
    this.roll.mark();
  }

  private tile(kind: StructureKind): HTMLElement {
    const { name, about, size } = STRUCTURES[kind];
    const by = size.join('×');
    return make(`<button class="row plan" data-plan="${kind}">
      <img src="${picture(kind)}" alt="" draggable="false">
      <div><b>${name}</b><span class="size">${by}</span><div class="needs-row"></div><p>${about}</p></div></button>`);
  }

  update(): void {
    const { sim } = this.shell;
    const { pack } = sim.state.player;
    for (const [kind, el] of this.rows) {
      const { name, about, size } = STRUCTURES[kind];
      const needs = costOf(kind);
      const html = haveNeed(pack, needs);
      if (el.dataset.html !== html) {
        el.dataset.html = html;
        el.querySelector('.needs-row')!.innerHTML = html;
      }
      el.classList.toggle('ready', needs.every(({ item, n }) => count(pack, item) >= n));
      el.setAttribute('aria-label', `${name}, ${size.join(' by ')}. ${about} You have ${sayNeeds(pack, needs)}.`);
    }
    const { pieces, needs } = openNeeds(sim);
    const here = sim.state.structures.filter((s) => s.area === sim.area.id);
    const acts = [
      here.some((s) => STRUCTURES[s.kind].movable && !isRuin(s)) && `<button class="go quiet" data-do="move">${icon('move')}Move</button>`,
      here.length > 0 && `<button class="go quiet" data-do="clear">${icon('clear')}Take down</button>`,
    ].filter(Boolean).join('');
    const open = pieces
      ? `<p>${pieces === 1 ? 'One piece is' : `${pieces} pieces are`} marked out. Still needed:</p><div class="needs-row wrap">${haveNeed(pack, needs)}</div>`
      : '<p>Marking out is free. Then hold the big button to put materials in.</p>';
    this.panel.innerHTML = `<div class="scroll"><h2>Build</h2>${open}</div>${acts && `<div class="acts tools">${acts}</div>`}`;
  }

  press(b: HTMLElement): void {
    const tool = b.dataset.do === 'clear' || b.dataset.do === 'move' ? b.dataset.do : (b.dataset.plan as StructureKind | undefined);
    if (!tool) return;
    this.shell.sound('tap');
    this.shell.place(tool);
  }

  release(): void {}

  begin(): void {}
}
