import { ITEMS } from '../data/items.ts';
import { FIRE } from '../data/structures.ts';
import { TICK_RATE } from '../data/tuning.ts';
import { RECIPE_IDS, RECIPES, type RecipeId } from '../data/recipes.ts';
import { vibrate } from '../platform/screen.ts';
import { count } from '../sim/pack.ts';
import { fuelLeft, fuelProblem } from '../sim/systems/build.ts';
import { fireNear, recipeList, recipeState, type RecipeState } from '../sim/systems/crafting.ts';
import { heading } from './bag.ts';
import { make } from './hud.ts';
import { icon, itemIcon } from './icons.ts';
import type { Shell, Tab } from './menu.ts';
import { atStation, firstChoice, inOrder, justCarry, STATIONS, whyNot, worthMaking } from './recipes.ts';
import { Roll } from './roll.ts';

/** Holding the button makes one at once, the next after the first wait, and then one after each of the shorter ones. In ms. */
const HOLD = { first: 450, then: 170 };
/** How long Make does nothing after the button in play has opened the page, in ms. */
const ASLEEP = 350;

/** Minutes and seconds. */
const clock = (seconds: number) => `${Math.floor(seconds / 60)}:${`${Math.floor(seconds % 60)}`.padStart(2, '0')}`;

/** A small jump, to show that something happened here. */
export function nudge(el: Element, frames: Keyframe[], duration: number): void {
  if (!matchMedia('(prefers-reduced-motion: reduce)').matches) el.animate(frames, { duration, easing: 'ease-out' });
}

/** What can be made, and what is missing for the rest. */
export class CraftTab implements Tab {
  readonly id = 'craft';
  readonly label = 'Craft';
  readonly icon = 'craft';
  private roll = new Roll();
  readonly list = this.roll.root;
  readonly panel = make(`<div class="about"><div class="recipe scroll"></div><div class="acts"><button class="go" data-do="make">${icon('craft')}Make</button></div></div>`);
  private scroller = this.roll.scroller;
  private recipe = this.panel.querySelector<HTMLElement>('.recipe')!;
  private button = this.panel.querySelector<HTMLElement>('[data-do=make]')!;
  /** Only in the page at a fire. */
  private feeder = make(`<button class="go quiet" data-do="feed">${icon('feed')}Add wood<b></b></button>`);
  private rows = new Map<RecipeId, HTMLElement>();
  private chosen: RecipeId | null = null;
  private ready = '';
  private timer = 0;
  /** Until then Make sleeps, in ms. The page came up under a thumb, and the second half of a double tap must not cook anything. */
  private asleep = 0;
  /** A press did not work, so the reason stands in the panel until something else happens. */
  private refused = false;

  constructor(private shell: Shell) {
    for (const id of RECIPE_IDS) this.rows.set(id, make(`<button class="row" data-recipe="${id}"></button>`));
    // Acts on the press and not on the release, and must not count again when the menu sees the release.
    this.button.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      e.stopPropagation();
      this.release();
      if (performance.now() < this.asleep) return;
      this.button.setPointerCapture(e.pointerId);
      this.button.classList.add('down');
      // One tool is enough: holding a moment too long must not cost the materials for a second.
      if (this.make() && ITEMS[RECIPES[this.chosen!].makes].stack > 1) this.timer = window.setTimeout(this.again, HOLD.first);
    });
    for (const t of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) this.button.addEventListener(t, () => this.release());
  }

  caption(): string {
    const all = recipeList(this.shell.sim);
    const n = all.filter(worthMaking).length;
    // What belongs to the station fills a small screen. The rest is easily missed below it.
    const here = all.filter((r) => worthMaking(r) && atStation(r)).length;
    const split = n > here && all.some(atStation);
    const blocked = all.filter((r) => r.full && r.near && !r.missing.length);
    const full = blocked.some((r) => r.station !== 'dryingRack') ? '. Bag full' : blocked.length ? '. Rack full' : '';
    return `${split ? `Ready: ${here} here, ${n - here} below` : n ? `Ready to make: ${n}` : 'Nothing ready yet'}${full}`;
  }

  open(): void {
    this.refused = false;
    this.sort();
    this.update();
    this.scroller.scrollTop = 0;
    this.showChosen();
  }

  /** The panel tells about the chosen recipe, so it must be seen in the list too: whole, and not under the fade at the end. */
  private showChosen(): void {
    this.rows.get(this.chosen!)!.scrollIntoView({ block: 'nearest' });
    this.roll.mark();
  }

  begin(): void {
    this.asleep = 0;
    if (!this.chosen) return;
    // What can no longer be made is hardly what the player comes for, and would hide what is at the top of the list. The same goes for anything else once they stand at a station.
    const r = recipeState(this.shell.sim, this.chosen);
    if (!firstChoice(r) || (!atStation(r) && recipeList(this.shell.sim).some(atStation))) this.chosen = null;
  }

  /** Comes up with this one chosen, because the button at the fire was pressed. */
  choose(recipe: RecipeId): void {
    this.chosen = recipe;
    this.asleep = performance.now() + ASLEEP;
  }

  private sort(keep?: RecipeId): void {
    const order = inOrder(recipeList(this.shell.sim), keep);
    this.chosen ??= order[0]!;
    this.scroller.append(...order.map((id) => this.rows.get(id)!));
  }

  update(): void {
    const { sim } = this.shell;
    for (const r of recipeList(sim)) {
      const el = this.rows.get(r.id)!;
      const needs = r.needs.map((n) => `<span class="${n.have < n.need ? 'short' : 'enough'}">${itemIcon(n.item)}${Math.min(99, n.have)}/${n.need}</span>`).join('');
      const says = [`${ITEMS[r.recipe.makes].name}: ${whyNot(r) ?? 'can be made now'}`, r.station && `At a ${STATIONS[r.station].name.toLowerCase()}`, r.early && `You have no ${ITEMS[r.recipe.goesWith!].name.toLowerCase()} for it`].filter(Boolean).join('. ');
      const html = `<div class="pic">${itemIcon(r.recipe.makes)}${worthMaking(r) ? `<span>${icon('check')}</span>` : ''}</div>
        <div><b>${ITEMS[r.recipe.makes].name}${r.recipe.n > 1 ? ` ×${r.recipe.n}` : ''}</b>${r.station ? `<span class="place ${r.near ? 'enough' : 'short'}">${icon(r.station)}${STATIONS[r.station].name}</span>` : r.early ? `<span class="place short">${itemIcon(r.recipe.goesWith!)}No ${ITEMS[r.recipe.goesWith!].name.toLowerCase()} yet</span>` : ''}<div class="needs-row">${needs}</div></div>`;
      if (el.dataset.html !== html) {
        el.dataset.html = html;
        el.innerHTML = html;
      }
      el.classList.toggle('ready', worthMaking(r));
      el.setAttribute('aria-pressed', `${r.id === this.chosen}`);
      el.setAttribute('aria-label', says);
    }
    this.detail(recipeState(sim, this.chosen!));
  }

  private detail(r: RecipeState): void {
    const p = this.shell.sim.state.player;
    const { makes, n } = r.recipe;
    const { name, about, tool } = ITEMS[makes];
    const why = whyNot(r);
    const lines = r.needs.map((m) => {
      const enough = m.have >= m.need;
      return `<div class="line ${enough ? 'enough' : 'short'}">${itemIcon(m.item)}<span>${ITEMS[m.item].name}</span><b>${m.have}/${m.need}</b>${icon(enough ? 'check' : 'close')}</div>`;
    });
    const fire = r.station === 'fire' ? fireNear(this.shell.sim) : null;
    const burns = fire && r.near ? clock(fuelLeft(this.shell.sim, fire) / TICK_RATE) : '';
    if (r.station) lines.push(`<div class="line ${r.near ? 'enough' : 'short'}">${icon(r.station)}<span>${STATIONS[r.station].name}</span><b>${burns}</b>${icon(r.near ? 'check' : 'close')}</div>`);
    const take = !this.refused && r.owned > 0 && tool?.damage && p.weapon !== makes;
    // A full bag is the one reason that the lines below do not show, so it does not wait for a press.
    const said = this.refused || (r.full && !r.missing.length && r.near);
    // Which of them matters most now. The button to hold it comes with the word that an axe or a pick does its work without.
    const line = said && why ? why : r.owned && p.weapon === makes ? 'In your hand.' : [take ? '' : r.early ? `Of no use without a ${ITEMS[r.recipe.goesWith!].name.toLowerCase()}.` : about, justCarry(makes)].join(' ').trim();
    const text = `${line && `<p${said && why ? ' class="why"' : ''}>${line}</p>`}${take ? `<button class="go quiet" data-do="equip">${icon('hand')}Take in hand</button>` : ''}`;
    this.recipe.innerHTML = `${heading(makes, `${n > 1 ? `Makes ${n}. ` : ''}You have ${r.owned}`)}${text}<div class="lines">${lines.join('')}</div>`;
    this.button.classList.toggle('off', !r.ready);
    if (!fire) this.feeder.remove();
    else {
      if (!this.feeder.isConnected) this.button.before(this.feeder);
      const wood = count(p.pack, FIRE.fuel);
      this.feeder.classList.toggle('off', fuelProblem(this.shell.sim, fire) !== null);
      this.feeder.querySelector('b')!.textContent = `${wood}`;
      this.feeder.setAttribute('aria-label', `Add wood to the fire. You have ${wood}`);
    }
    this.button.setAttribute('aria-label', `Make ${name.toLowerCase()}${why ? `. ${why}` : ''}`);
  }

  /** Makes one, or says why not. */
  private make(): boolean {
    const { shell } = this;
    const id = this.chosen!;
    const { makes, n, station } = RECIPES[id];
    if (!recipeState(shell.sim, id).ready) {
      this.refused = true;
      shell.unsay();
      this.update();
      const why = this.recipe.querySelector('.why')!;
      why.scrollIntoView({ block: 'nearest' });
      nudge(why, [0, -6, 6, -4, 0].map((x) => ({ transform: `translateX(${x}px)` })), 220);
      shell.sound('tap', { as: ['ui/no'] });
      vibrate(25);
      return false;
    }
    this.refused = false;
    this.keep();
    shell.send({ type: 'craft', recipe: id });
    nudge(this.recipe.querySelector('.pic')!, [{ transform: 'scale(1.35)', background: 'var(--good)' }, { transform: 'none' }], 260);
    vibrate(12);
    // Meat stays on the rack until it is dry.
    if (station === 'dryingRack') shell.say('Hung up to dry');
    else {
      shell.fresh.add(makes);
      shell.say(`Made ${n > 1 ? `${n} × ` : ''}${ITEMS[makes].name.toLowerCase()}. Now ${count(shell.sim.state.player.pack, makes)}`);
    }
    return true;
  }

  /** Wood for the fire without closing the page. The sim makes the sound. */
  private feed(): void {
    const { shell } = this;
    const fire = fireNear(shell.sim);
    if (!fire) return;
    const why = fuelProblem(shell.sim, fire);
    if (why) {
      shell.say(why === 'enough' ? 'The fire has enough wood' : 'You need wood');
      nudge(this.feeder, [0, -6, 6, -4, 0].map((x) => ({ transform: `translateX(${x}px)` })), 220);
      shell.sound('tap', { as: ['ui/no'] });
      vibrate(25);
      return;
    }
    const lit = fuelLeft(shell.sim, fire) > 0;
    this.keep();
    shell.send({ type: 'feed', id: fire.id });
    shell.say(lit ? 'Wood on the fire' : 'The fire burns again');
    // It may be the last wood of something else, or a fire to cook at again.
    this.release();
  }

  private again = (): void => {
    this.timer = 0;
    if (this.make()) this.timer = window.setTimeout(this.again, HOLD.then);
    else this.release();
  };

  /** Remembers what could be made before, so that the release can tell whether the list has to be sorted again. */
  private keep(): void {
    this.ready ||= this.canMake();
  }

  private canMake(): string {
    return `=${recipeList(this.shell.sim).filter((r) => r.ready).map((r) => r.id)}`;
  }

  /** Makes no more, although the finger may still be on the button. */
  private stop(): void {
    clearTimeout(this.timer);
    this.timer = 0;
    this.button.classList.remove('down');
  }

  /** The list keeps still while something is being made, and only then brings to the top what has become possible. What was made stays in view. */
  release(): void {
    this.stop();
    const before = this.ready;
    this.ready = '';
    if (!before || before === this.canMake()) return;
    const were = before.slice(1).split(',');
    this.sort(this.chosen!);
    const now = recipeList(this.shell.sim).filter((r) => r.ready && !were.includes(r.id));
    if (now.length) this.scroller.scrollTop = 0;
    for (const r of now) nudge(this.rows.get(r.id)!, [{ background: '#8fd69480' }, {}], 900);
    this.showChosen();
  }

  press(b: HTMLElement): void {
    const { shell } = this;
    // The other thumb can tap while this one holds Make. What is held was meant for the recipe that was chosen then, never for the next one.
    this.stop();
    if (b.dataset.do === 'make') {
      // Only a keyboard or a screen reader gets here.
      this.make();
      return this.release();
    }
    if (b.dataset.do === 'feed') {
      this.refused = false;
      return this.feed();
    }
    if (b.dataset.do === 'equip') {
      const item = RECIPES[this.chosen!].makes;
      shell.send({ type: 'equip', item });
      shell.say(`${ITEMS[item].name} in hand`);
    }
    if (b.dataset.recipe) this.chosen = b.dataset.recipe as RecipeId;
    this.refused = false;
    shell.sound('tap');
    this.update();
    if (b.dataset.recipe) {
      this.recipe.scrollTop = 0;
      this.showChosen();
    }
  }
}
