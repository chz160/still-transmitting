import type { PlayOptions, SoundName } from '../audio/sound.ts';
import type { ClueId } from '../data/clues.ts';
import type { ItemId } from '../data/items.ts';
import type { Sim } from '../sim/sim.ts';
import type { Command } from '../sim/types.ts';
import type { RecipeId } from '../data/recipes.ts';
import { ItemsTab } from './bag.ts';
import { CraftTab } from './craft.ts';
import { BuildTab } from './blueprints.ts';
import { make } from './hud.ts';
import { icon, type IconName } from './icons.ts';
import { onTap } from './input.ts';
import { JournalTab } from './journalTab.ts';
import { MapTab } from './map.ts';
import { ASLEEP } from './pages.ts';
import type { Tool } from './placing.ts';

/** How long a message stands in the line above the list, in ms, before the line says again what it usually does. */
const SAID = 3000;

/** What the menu needs from the game. It reads the sim, and only `send` changes it. */
export interface GameLink {
  send(commands: Command[]): void;
  close(): void;
  /** Closes the menu and puts a tool in the player's hands. */
  place(tool: Tool): void;
  /** Opens a note over the menu, and comes back to it. */
  read(id: ClueId): void;
  sound(name: SoundName, options?: PlayOptions): void;
  /** Where the camera stands around the player, so that the map can be turned the same way. */
  yaw(): number;
}

/** What a tab gets from the menu around it. */
export interface Shell {
  readonly sim: Sim;
  /** What has been made since the menu was opened, so that it stands out in the bag. */
  readonly fresh: Set<ItemId>;
  send(...commands: Command[]): void;
  /** Tells the player what just happened, or with `not` why it did not. The line is short: about 27 letters fit on a small phone with a wide font. */
  say(text: string, not?: boolean): void;
  /** Takes back what was last said, because it is no longer the news. */
  unsay(): void;
  close(): void;
  place(tool: Tool): void;
  read(id: ClueId): void;
  sound(name: SoundName, options?: PlayOptions): void;
  yaw(): number;
}

/** One side of the menu: a list to choose from, and a panel under the other thumb with what can be done. */
export interface Tab {
  readonly id: string;
  readonly label: string;
  readonly icon: IconName;
  readonly list: HTMLElement;
  readonly panel: HTMLElement;
  /** The line above the list. */
  caption(): string;
  /** Comes into view. Called with `list` and `panel` in the page. */
  open(): void;
  /** Something may have changed. */
  update(): void;
  press(button: HTMLElement): void;
  /** Lets go of a held button: the phone was turned, a call came, or the menu closes. */
  release(): void;
  /** The page has been opened, whichever tab comes into view. Not called when the player turns from one tab to another. */
  begin(): void;
  /** It comes into view again after a page that lay over it, for one that opens such pages. */
  back?(): void;
  /** Whether there is something in it that the player has not seen. Its button has a dot then. */
  hasNews?(): boolean;
}

/** The page behind the bag button. The game is paused while it is open. */
export class Menu implements Shell {
  readonly root = make(`
    <section class="menu" role="dialog" aria-label="Bag and crafting">
      <nav class="rail"><button data-do="close" class="close">${icon('close')}<span>Close</span></button></nav>
      <div class="side"><p class="caption" aria-live="polite"></p><div class="body"></div></div>
      <aside class="panel"></aside>
    </section>`);
  readonly fresh = new Set<ItemId>();
  sim!: Sim;
  private craft = new CraftTab(this);
  private map = new MapTab(this);
  readonly tabs: Tab[] = [new ItemsTab(this), this.craft, new BuildTab(this), this.map, new JournalTab(this)];
  private tab = this.tabs[0]!;
  /** Where the player left it, while it is only open for cooking. */
  private left: Tab | null = null;
  private buttons: HTMLElement[];
  private line = this.root.querySelector<HTMLElement>('.caption')!;
  private saying = 0;
  /** A touch from before this moment does nothing, in ms. */
  private asleep = 0;

  constructor(private game: GameLink) {
    this.buttons = this.tabs.map((t) => make(`<button data-tab="${t.id}">${icon(t.icon)}<span>${t.label}</span></button>`));
    this.root.querySelector('.rail')!.prepend(...this.buttons);
    // Before any button hears of it. A slow phone may be late with it, so what counts is when the thumb came down.
    this.root.addEventListener('pointerdown', (e) => e.timeStamp < this.asleep && e.stopPropagation(), { capture: true });
    onTap(this.root, (b) => {
      const to = this.tabs.find((t) => t.id === b.dataset.tab);
      if (to) this.turnTo(to);
      else if (b.dataset.do === 'close') this.close();
      else this.tab.press(b);
    });
  }

  /** Call once `root` is in the page. It comes back on the side where it was left. With something to cook, or somebody to look for on the map by their number, it shows that, and the next time the side from before. */
  open(sim: Sim, cook?: { recipe: RecipeId; fire: number }, rest?: number): void {
    this.sim = sim;
    this.asleep = cook ? Infinity : 0;
    // The next frame comes once this one has been drawn. On a slow phone that takes a while, and whoever presses again until then still means the button that was there.
    if (cook) requestAnimationFrame(() => this.asleep && (this.asleep = performance.now() + ASLEEP));
    for (const t of this.tabs) t.begin();
    if (cook) {
      this.left = this.tab;
      this.craft.choose(cook.recipe, cook.fire);
    }
    if (rest !== undefined) {
      this.left = this.tab;
      this.map.choose(rest);
    }
    this.show(cook ? this.craft : rest !== undefined ? this.map : this.tab);
  }

  private turnTo(tab: Tab): void {
    if (tab === this.tab) return this.tab.release();
    this.sound('tap');
    this.left = null;
    this.show(tab);
  }

  private show(tab: Tab): void {
    this.tab.release();
    this.tab = tab;
    this.tabs.forEach((t, i) => this.buttons[i]!.setAttribute('aria-pressed', `${t === tab}`));
    this.root.querySelector('.body')!.replaceChildren(tab.list);
    this.root.querySelector('.panel')!.replaceChildren(tab.panel);
    this.quiet();
    tab.open();
    this.tabs.forEach((t, i) => this.buttons[i]!.classList.toggle('news', t.hasNews?.() ?? false));
    this.caption();
  }

  private caption(): void {
    if (!this.saying) this.line.textContent = this.tab.caption();
  }

  private quiet(): void {
    clearTimeout(this.saying);
    this.saying = 0;
    this.line.classList.remove('said', 'not');
  }

  /** It comes into view again after something that lay over it. */
  back(): void {
    this.tab.update();
    this.tab.back?.();
  }

  release(): void {
    this.tab.release();
  }

  /** The page is gone. */
  closed(): void {
    this.release();
    this.quiet();
    this.fresh.clear();
    this.tab = this.left ?? this.tab;
    this.left = null;
  }

  send(...commands: Command[]): void {
    this.game.send(commands);
    this.tab.update();
    this.caption();
  }

  say(text: string, not = false): void {
    this.quiet();
    this.line.textContent = text;
    this.line.classList.add('said');
    this.line.classList.toggle('not', not);
    this.saying = window.setTimeout(() => this.unsay(), SAID);
  }

  unsay(): void {
    this.quiet();
    this.caption();
  }

  close(): void {
    this.game.close();
  }

  place(tool: Tool): void {
    this.game.place(tool);
  }

  read(id: ClueId): void {
    this.game.read(id);
  }

  sound(name: SoundName, options?: PlayOptions): void {
    this.game.sound(name, options);
  }

  yaw(): number {
    return this.game.yaw();
  }
}
