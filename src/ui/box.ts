import { ITEMS } from '../data/items.ts';
import { BOX, STRUCTURES } from '../data/structures.ts';
import { vibrate } from '../platform/screen.ts';
import { count, drinksIn, excessWithout, keepsOut, mostDrinks, packSize } from '../sim/pack.ts';
import type { Sim } from '../sim/sim.ts';
import { repairNeeds } from '../sim/systems/build.ts';
import { isRuin, pieceById } from '../sim/systems/structures.ts';
import type { Loot, LostPack, Stack } from '../sim/types.ts';
import { amount, sayAmount, setRows } from './bag.ts';
import { nudge } from './craft.ts';
import { make, refusal } from './hud.ts';
import { icon, itemIcon } from './icons.ts';
import { onTap } from './input.ts';
import { haveNeed, sayNeeds } from './materials.ts';
import type { GameLink } from './menu.ts';
import { nameOfPack } from './packs.ts';
import { picture } from './pictures.ts';
import { Roll } from './roll.ts';

type Side = 'bag' | 'box';
const HINTS: Record<Side, string> = { bag: 'Tap to put in the box', box: 'Tap to take out' };
/** The same at a pack that lies on the ground, which has room for anything. */
const DOWN: Record<Side, string> = { bag: 'Tap to put down here', box: 'Tap to take' };
/** The places that there are always at least at a pack, so that it looks as if there were room. */
const PLACES = 16;
/** How long, in ms, the place of a stack that has just been moved sleeps. The next stack slides into it, and the second half of a double tap would take that too. */
const AGAIN = 350;

/** A box and the bag next to each other, or what is left of a lost pack and the bag. One tap moves a stack to the other side. The game is paused while it is open. */
export class BoxPage {
  readonly root = make(`
    <section class="menu chest" role="dialog" aria-label="Storage box">
      <nav class="rail"><button data-do="mend" hidden></button><button data-do="close" class="close">${icon('close')}<span>Close</span></button></nav>
      ${(['bag', 'box'] as const).map((side) => `<div class="hold ${side}" data-side="${side}"><header><i></i><h2>${side === 'bag' ? 'Your bag' : ''}</h2><b><span></span></b></header><p aria-live="polite"></p><div class="body"></div></div>`).join('')}
    </section>`);
  private sim!: Sim;
  private id = 0;
  /** Whether it is a pack. It may be gone, because the last thing has been taken out of it. */
  private atPack = false;
  private hints = HINTS;
  private sides = Object.fromEntries((['bag', 'box'] as const).map((side) => [side, this.root.querySelector<HTMLElement>(`[data-side=${side}]`)!])) as Record<Side, HTMLElement>;
  private rolls = { bag: new Roll('places'), box: new Roll('places') };
  private mender = this.root.querySelector<HTMLElement>('[data-do=mend]')!;
  /** The stacks that something was just put on, so that it can be found on the other side. */
  private moved = new Set<Stack>();
  private last = { side: 'bag' as Side, i: -1, at: 0 };

  constructor(private game: GameLink) {
    this.sides.bag.querySelector('i')!.innerHTML = icon('bag');
    for (const side of ['bag', 'box'] as const) {
      this.rolls[side].scroller.append(make('<div class="tiles"></div>'));
      this.sides[side].querySelector('.body')!.append(this.rolls[side].root);
    }
    onTap(this.root, (b, at) => {
      if (b.dataset.do === 'close') this.game.close();
      else if (b.dataset.do === 'mend') this.mend();
      else if (b.dataset.tile) this.move(b.closest<HTMLElement>('[data-side]')!.dataset.side as Side, Number(b.dataset.tile), b, at);
    });
  }

  /** Call once `root` is in the page. `taken` is what somebody else has taken out since it was last open. */
  open(sim: Sim, id: number, taken?: Loot): void {
    this.sim = sim;
    this.id = id;
    this.moved.clear();
    const heap = this.heap();
    this.atPack = heap !== undefined;
    this.hints = heap ? DOWN : HINTS;
    this.root.classList.toggle('pack', this.atPack);
    const name = !heap ? STRUCTURES.storage.name : heap.opened ? 'What is left' : nameOfPack(sim, heap);
    this.root.setAttribute('aria-label', name);
    this.sides.box.querySelector('h2')!.textContent = name;
    this.sides.box.querySelector('i')!.replaceChildren(make(heap ? icon('openPack') : `<img src="${picture('storage')}" alt="">`));
    for (const side of ['bag', 'box'] as const) this.tell(side, this.hints[side]);
    // It stays until something is moved, because this is the only time that it is said. Its room stays as long as the page is open, or the places
    // would move away from under the thumb with the first tap.
    const { dataset } = this.sides.box.querySelector('p')!;
    delete dataset.room;
    if (taken) this.tell('box', (dataset.room = `Someone was here. ${taken.n} ${ITEMS[taken.item].name.toLowerCase()} gone`), 'why');
    this.update();
    for (const { scroller } of Object.values(this.rolls)) scroller.scrollTop = 0;
  }

  private heap(): LostPack | undefined {
    return this.sim.state.packs.find((k) => k.id === this.id);
  }

  private stacks(side: Side): Stack[] {
    return side === 'bag' ? this.sim.state.player.pack : (this.atPack ? this.heap()?.pack : pieceById(this.sim, this.id)?.box) ?? [];
  }

  private room(side: Side): number {
    return side === 'bag' ? packSize(this.sim.state.player) : this.atPack ? Infinity : BOX;
  }

  private update(): void {
    for (const side of ['bag', 'box'] as const) {
      const el = this.sides[side];
      const stacks = this.stacks(side);
      const room = this.room(side);
      // On the ground there is always one more, so that nobody thinks it is full.
      const size = Number.isFinite(room) ? Math.max(room, stacks.length) : Math.max(PLACES, stacks.length + 1);
      const tiles = el.querySelector<HTMLElement>('.tiles')!;
      // Four in a row are large enough for a thumb. A bag with a satchel then has too many rows for a small phone.
      tiles.classList.toggle('few', size <= 16);
      setRows(tiles, size);
      tiles.innerHTML = stacks.map((s, i) => this.tile(side, s, i)).join('') + '<i class="tile"></i>'.repeat(size - stacks.length);
      this.rolls[side].mark();
      const full = stacks.length >= room;
      el.classList.toggle('full', full);
      el.querySelector('header span')!.textContent = full ? 'Full' : Number.isFinite(room) ? `${stacks.length}/${room}` : `${stacks.length}`;
    }
    this.mender.hidden = true;
    if (this.atPack) return;
    const s = pieceById(this.sim, this.id);
    // In one line also on the smallest phone, or everything below would move up as soon as it is mended.
    this.sides.box.querySelector('h2')!.textContent = s && isRuin(s) ? 'Ruined box' : STRUCTURES.storage.name;
    const needs = s ? repairNeeds(s) : [];
    const { pack } = this.sim.state.player;
    this.mender.hidden = !needs.length;
    if (!needs.length) return;
    this.mender.innerHTML = `${icon('repair')}<span>Repair</span>${haveNeed(pack, needs)}`;
    this.mender.setAttribute('aria-label', `Repair the box. You have ${sayNeeds(pack, needs)}`);
    this.mender.classList.toggle('off', needs.every(({ item }) => !count(pack, item)));
  }

  private tile(side: Side, s: Stack, i: number): string {
    const { name, stack, tool } = ITEMS[s.item];
    const p = this.sim.state.player;
    const held = side === 'bag' && p.weapon === s.item;
    // Only the bag has less room for drinks than for other things.
    const [html, says] = side === 'bag' ? [amount(p, s), sayAmount(p, s)] : stack > 1 ? [`<b>${s.n}</b>`, `${s.n}`] : ['', ''];
    const left = s.wear !== undefined && tool?.burns ? s.wear / tool.burns : null;
    return `<button class="tile${this.moved.has(s) ? ' fresh' : ''}" data-tile="${i}" data-item="${s.item}" aria-label="${[name, says, held && 'in your hand'].filter(Boolean).join(', ')}">
      ${itemIcon(s.item)}${held ? `<span>${icon('hand')}</span>` : ''}${html}${left === null ? '' : `<u style="--left:${left.toFixed(3)}"></u>`}</button>`;
  }

  private tell(side: Side, text: string, how: 'said' | 'why' | '' = ''): void {
    const line = this.sides[side].querySelector('p')!;
    line.textContent = text;
    line.className = how;
  }

  /** `at` is when the finger did it. A slow page may get to the second tap of two much later. */
  private move(from: Side, i: number, button: HTMLElement, at: number): void {
    const s = this.stacks(from)[i];
    const { last } = this;
    if (!s || (last.side === from && last.i === i && at - last.at < AGAIN)) return;
    const to: Side = from === 'bag' ? 'box' : 'bag';
    // What does not fit without the satchel would lie on the ground behind this page. The player should choose what goes into the box instead.
    const excess = from === 'bag' && this.stacks('box').length < this.room('box') ? excessWithout(this.sim.state.player, s) : 0;
    if (excess) {
      this.tell('box', this.hints.box);
      this.tell('bag', `${excess} would fall out without it`, 'why');
      return this.refuse(button);
    }
    // Read before it goes: the sim empties the stack.
    const { item, n } = s;
    const before = count(this.stacks(from), item);
    const had = new Map(this.stacks(to).map((o) => [o, o.n]));
    this.game.send([{ type: from === 'bag' ? 'stash' : 'fetch', id: this.id, from: i }]);
    const gone = before - count(this.stacks(from), item);
    this.tell(from, this.hints[from]);
    if (!gone) {
      this.tell(to, to === 'box' ? (this.atPack ? 'Nothing lies here any more' : 'The box is full') : refusal(keepsOut(this.sim.state.player, item, s.wear) ?? 'bagFull'), 'why');
      this.refuse(button);
      return;
    }
    // What is left of a stack keeps its place, and nothing slides in.
    if (gone === n) this.last = { side: from, i, at };
    // One of many is said as a number, or "only herb tea" would sound like all of it.
    const what = `${gone > 1 || gone < n ? `${gone} ` : ''}${ITEMS[item].name.toLowerCase()}`;
    this.tell(to, gone < n ? `Full. Only ${what} fitted` : `${to === 'bag' ? 'Took' : this.atPack ? 'Put down' : 'Put in'} ${what}`, gone < n ? 'why' : 'said');
    // Whoever takes the last thing need not look for more.
    if (this.atPack && !this.heap()) this.tell('box', 'That was all of it', 'said');
    const p = this.sim.state.player;
    const drinks = drinksIn(p.pack);
    // They stay in the bag. It is said here, because it is the waterskin that has gone.
    if (from === 'bag' && item === 'waterskin' && drinks > mostDrinks(p)) this.tell('bag', `Kept ${drinks} drinks, room for ${mostDrinks(p)}`, 'why');
    this.moved = new Set(this.stacks(to).filter((o) => had.get(o) !== o.n));
    this.game.sound(to === 'box' ? 'rustle' : 'pickup');
    this.update();
    this.sides[to].querySelector('.fresh')?.scrollIntoView({ block: 'nearest' });
  }

  /** One material at a time, like the button outside. The sim makes the sound. */
  private mend(): void {
    const s = pieceById(this.sim, this.id);
    if (!s) return;
    const [was, ruined] = [s.hp, isRuin(s)];
    const need = repairNeeds(s)[0]!;
    this.game.send([{ type: 'mend', id: this.id }]);
    if (s.hp === was) {
      this.tell('box', `You need ${ITEMS[need.item].name.toLowerCase()}`, 'why');
      return this.refuse(this.mender);
    }
    this.moved.clear();
    this.tell('box', repairNeeds(s).length ? 'Repaired a little' : ruined ? 'It is yours now' : 'As good as new', 'said');
    this.update();
  }

  private refuse(el: HTMLElement): void {
    nudge(el, [0, -6, 6, -4, 0].map((x) => ({ transform: `translateX(${x}px)` })), 220);
    this.game.sound('tap', { as: ['ui/no'] });
    vibrate('refused');
  }
}
