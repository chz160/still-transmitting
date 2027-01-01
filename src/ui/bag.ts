import { DECOY, GEAR } from '../data/gear.ts';
import { ITEMS, type Consumable, type ItemId } from '../data/items.ts';
import { NEEDS } from '../data/needs.ts';
import { PLAYER } from '../data/tuning.ts';
import { count, drinksIn, has, mostDrinks, packSize, secondsLeft } from '../sim/pack.ts';
import { burningTorch } from '../sim/systems/light.ts';
import { staminaCap } from '../sim/systems/needs.ts';
import { tooWet } from '../sim/systems/weather.ts';
import type { Player, Stack } from '../sim/types.ts';
import { make, refusal } from './hud.ts';
import { icon, itemIcon, type IconName } from './icons.ts';
import type { Shell, Tab } from './menu.ts';
import { justCarry, useVerb } from './recipes.ts';
import { ringOf } from './ring.ts';
import { Roll } from './roll.ts';

/** Tells the style how many rows so many places take. It chooses how many are beside each other: five, or on a small phone as many as are large enough for a thumb. */
export function setRows(tiles: HTMLElement, places: number): void {
  for (const across of [3, 4, 5]) tiles.style.setProperty(`--rows-${across}`, `${Math.ceil(places / across)}`);
}

type Gauge = 'health' | 'thirst' | 'warmth' | 'hunger';
const GAUGES: Record<Gauge, { icon: IconName; name: string }> = {
  health: { icon: 'heart', name: 'Health' },
  thirst: { icon: 'thirst', name: 'Water' },
  warmth: { icon: 'warmth', name: 'Warmth' },
  hunger: { icon: 'hunger', name: 'Food' },
};
const GAUGE_IDS = Object.keys(GAUGES) as Gauge[];
const FULL: Record<Gauge, number> = { health: PLAYER.maxHealth, thirst: NEEDS.full, warmth: NEEDS.full, hunger: NEEDS.full };
const level = (p: Player, g: Gauge) => (g === 'health' ? p.hp : p.needs[g]);

const clock = (seconds: number) => `${Math.floor(Math.ceil(seconds) / 60)}:${String(Math.ceil(seconds) % 60).padStart(2, '0')}`;

/** The head of a panel: what this is, large, with its name. */
export const heading = (item: ItemId, note: string) => `<div class="head"><div class="pic">${itemIcon(item)}</div><div><h2>${ITEMS[item].name}</h2>${note && `<p>${note}</p>`}</div></div>`;

/** For every tab with such a button: takes it in the hand, or says why that does not work. */
export function takeInHand(shell: Shell, item: ItemId): void {
  if (item === 'torch' && tooWet(shell.sim)) return shell.say(refusal('tooWet'), true);
  shell.send({ type: 'equip', item });
  shell.say(`${ITEMS[item].name} in hand${item === 'bow' && !count(shell.sim.state.player.pack, 'arrow') ? ', but no arrows' : ''}`);
}

/** The number on a stack in the bag. Drinks share their room, so each kind says how much of it is taken up by it. */
export const amount = (p: Player, { item, n }: Stack): string => (ITEMS[item].stack === 1 ? '' : GEAR.drinks.has(item) ? `<b class="of">${n}/${mostDrinks(p)}</b>` : `<b>${n}</b>`);
/** The same for a screen reader. */
export const sayAmount = (p: Player, { item, n }: Stack): string => (ITEMS[item].stack === 1 ? '' : GEAR.drinks.has(item) ? `${n}. ${drinksIn(p.pack)} drinks, room for ${mostDrinks(p)}` : `${n}`);

/** Where the room for drinks comes from, on the page of a drink, and on that of the waterskin what becomes of them without it. How many there are stands over the bag. */
function aboutRoom(p: Player, item: ItemId): string {
  const { waterskin, bare } = GEAR.carries;
  if (GEAR.drinks.has(item)) return `${has(p.pack, 'waterskin') ? 'Your' : 'A'} waterskin holds ${waterskin}.`;
  const n = drinksIn(p.pack);
  return item === 'waterskin' && n > bare && count(p.pack, item) === 1 ? `Without it you keep your ${n} drinks, but can take no more.` : '';
}

/** What is carried, and what can be done with it. */
export class ItemsTab implements Tab {
  readonly id = 'bag';
  readonly label = 'Bag';
  readonly icon = 'bag';
  private roll = new Roll('places');
  readonly list = this.roll.root;
  /** What takes none of the places. Not there at all while there is nothing on it. */
  private ring = make('<div class="parts" hidden></div>');
  private tiles = make('<div class="tiles"></div>');
  readonly panel = make('<div class="about"></div>');
  private chosen: Stack | null = null;
  /** What the panel is about. */
  private told: Stack | null = null;

  constructor(private shell: Shell) {
    this.roll.scroller.append(this.ring, this.tiles);
  }

  caption(): string {
    const p = this.shell.sim.state.player;
    const size = packSize(p);
    const drinks = drinksIn(p.pack);
    const full = p.pack.length >= size;
    // Both together have to fit into one line on the smallest phone.
    if (drinks) return `${full ? 'Full:' : `${p.pack.length} of`} ${size} places. Drinks ${drinks}/${mostDrinks(p)}`;
    return `${full ? `Full: ${size}` : p.pack.length} of ${size} places used`;
  }

  /** With nothing chosen. What was chosen last time is hardly what the player comes for, and a tap on it would only let go of it. */
  open(): void {
    this.chosen = this.told = null;
    this.panel.replaceChildren();
    this.update();
    this.roll.scroller.scrollTop = 0;
  }

  release(): void {}

  begin(): void {}

  update(): void {
    const p = this.shell.sim.state.player;
    // Gone from its place: more of the same is the next best thing.
    if (this.chosen && !p.pack.includes(this.chosen)) this.chosen = p.pack.findLast((s) => s.item === this.chosen!.item) ?? null;
    this.ring.innerHTML = ringOf(this.shell.sim);
    this.ring.hidden = !this.ring.childElementCount;
    const size = Math.max(packSize(p), p.pack.length);
    setRows(this.tiles, size);
    this.tiles.innerHTML = p.pack.map((s, i) => this.tile(p, s, i)).join('') + '<i class="tile"></i>'.repeat(size - p.pack.length);
    this.roll.mark();
    // Pressing one of the buttons changes a few words. The player goes on reading where they were.
    const from = this.told === this.chosen ? this.panel.querySelector('.scroll')?.scrollTop : 0;
    this.told = this.chosen;
    this.panel.innerHTML = this.chosen ? this.about(p, this.chosen) : this.condition(p);
    if (from) this.panel.querySelector('.scroll')!.scrollTop = from;
  }

  private tile(p: Player, s: Stack, i: number): string {
    const { name, tool } = ITEMS[s.item];
    const held = s === inHand(p);
    const quick = p.quick === s.item;
    const left = s.wear !== undefined && tool?.burns ? s.wear / tool.burns : null;
    const says = [name, sayAmount(p, s), held && 'in your hand', quick && 'on the quick button', left !== null && `${clock(s.wear!)} left`].filter(Boolean).join(', ');
    return `<button class="tile${this.shell.fresh.has(s.item) ? ' fresh' : ''}" data-tile="${i}" data-item="${s.item}" aria-pressed="${s === this.chosen}" aria-label="${says}">
      ${itemIcon(s.item)}${held || quick ? `<span>${icon(held ? 'hand' : 'star')}</span>` : ''}${amount(p, s)}
      ${left === null ? '' : `<u style="--left:${left.toFixed(3)}"></u>`}</button>`;
  }

  /** With nothing chosen: how the player is, because that is what most things in the bag are for. */
  private condition(p: Player): string {
    const rows = GAUGE_IDS.map((g) => {
      const v = level(p, g);
      return `<div class="gauge" data-gauge="${g}"${v < NEEDS.weakBelow ? ' data-low' : ''}>${icon(GAUGES[g].icon)}<span>${GAUGES[g].name}</span><b>${Math.ceil(v)}</b><i style="--left:${(v / FULL[g]).toFixed(3)}"></i></div>`;
    });
    return `<div class="scroll"><h2>You</h2>${rows.join('')}<p>${p.pack.length ? 'Tap something to see what you can do with it.' : 'Your bag is empty. Look for driftwood, stones and reeds.'}</p></div>`;
  }

  private about(p: Player, s: Stack): string {
    const def = ITEMS[s.item];
    const buttons: string[] = [];
    if (def.use) buttons.push(`<button class="go" data-do="use">${useVerb(s.item)}</button>`);
    if (def.tool?.damage) buttons.push(p.weapon === s.item ? '<button class="go quiet" data-do="away">Put away</button>' : `<button class="go${justCarry(s.item) && ' quiet'}" data-do="equip">Take in hand</button>`);
    const small: string[] = [];
    if (def.use) small.push(`<button class="go quiet" data-do="quick" aria-pressed="${p.quick === s.item}" aria-label="Quick button">${icon('star')}Quick</button>`);
    // Key gear that is left lying somewhere could be forgotten, and the game cannot be finished without it.
    if (!def.required) small.push(`<button class="go quiet" data-do="drop" aria-label="Drop ${s.n > 1 ? `all ${s.n}` : 'it'}">Drop${s.n > 1 ? ` ${s.n}` : ''}</button>`);
    if (small.length) buttons.push(`<div class="pair">${small.join('')}</div>`);
    return `<div class="scroll">${heading(s.item, '')}<p>${def.about}</p>${this.facts(p, s)}</div><div class="acts">${buttons.join('')}</div>`;
  }

  private facts(p: Player, s: Stack): string {
    const { tool, kind, required, use } = ITEMS[s.item];
    const out: string[] = [];
    if (use) out.push(...effects(p, use));
    if (use?.breath) out.push(`<span class="better">${icon('bolt')}${staminaCap(p) < PLAYER.maxStamina ? `Stamina up to ${staminaCap(p)}: you are hungry` : 'Full stamina'}</span>`);
    if (aboutRoom(p, s.item)) out.push(`<span class="wide">${aboutRoom(p, s.item)}</span>`);
    if (kind === 'gadget') out.push(`<span class="wide">Rattles for ${DECOY.rattles} seconds. Fools them once, the blind every time.</span>`);
    if (tool?.damage) out.push(`<span>${icon('attack')}${tool.damage} damage</span>`);
    if (tool?.ranged) out.push(`<span>${itemIcon('arrow')}${count(p.pack, 'arrow')} arrows</span>`);
    if (tool?.burns) out.push(`<span>${icon('fire')}${clock(secondsLeft(s))} of light</span>`);
    if (justCarry(s.item)) out.push(`<span class="wide">${justCarry(s.item)}</span>`);
    if (kind === 'worn' || (tool && !tool.damage)) out.push('<span class="wide">Works while you carry it.</span>');
    if (required) out.push('<span class="wide">You need this. It stays with you.</span>');
    return out.length ? `<div class="facts">${out.join('')}</div>` : '';
  }

  press(b: HTMLElement): void {
    const { shell } = this;
    const p = shell.sim.state.player;
    if (b.dataset.tile) {
      const s = p.pack[Number(b.dataset.tile)] ?? null;
      this.chosen = s === this.chosen ? null : s;
      shell.sound('tap');
      return this.update();
    }
    const s = this.chosen;
    if (!s) return;
    const { name } = ITEMS[s.item];
    switch (b.dataset.do) {
      case 'use':
        // Eating takes a moment of play, so the game goes on at once and shows it.
        shell.send({ type: 'use', item: s.item });
        return shell.close();
      case 'equip':
        takeInHand(shell, s.item);
        break;
      case 'away':
        shell.send({ type: 'equip', item: null });
        shell.say('Your hands are free');
        break;
      case 'quick': {
        const on = p.quick !== s.item;
        shell.send({ type: 'setQuick', item: on ? s.item : null });
        shell.say(`Quick button: ${on ? name.toLowerCase() : 'automatic'}`);
        break;
      }
      case 'drop': {
        // Read before it goes: the sim empties the stack.
        const { n } = s;
        const before = p.pack.length;
        // Not on to the next stack of the same: the button is still under the thumb, and a double tap would drop that too.
        this.chosen = null;
        // Dropping takes from the end of the bag, so the chosen one goes there first. Two torches need not have burned equally long.
        shell.send({ type: 'move', from: p.pack.indexOf(s), to: p.pack.length }, { type: 'drop', item: s.item, count: n });
        // Without a satchel there is less room, and what does not fit goes too.
        const more = before - 1 - p.pack.length;
        // Drinks stay, but there is suddenly less room for them than there are.
        const drinks = drinksIn(p.pack);
        const kept = s.item === 'waterskin' && drinks > mostDrinks(p);
        shell.say(kept ? `Dropped it, kept ${drinks} drinks` : `Dropped ${n > 1 ? `${n} ` : ''}${name.toLowerCase()}${more ? `, ${more} fell out` : ''}`);
        break;
      }
    }
    shell.sound('tap');
  }
}

/** The very stack that is in use, where there are several of the same. */
function inHand(p: Player): Stack | undefined {
  return p.weapon === 'torch' ? burningTorch(p) ?? undefined : p.pack.find((s) => s.item === p.weapon);
}

/** From what to what each thing would go, so that the best choice can be seen before it is eaten. */
function effects(p: Player, use: Consumable): string[] {
  return GAUGE_IDS.filter((g) => use[g]).map((g) => {
    const now = level(p, g);
    const then = Math.max(g === 'health' ? Math.min(now, 1) : 0, Math.min(FULL[g], now + use[g]!));
    return `<span class="${use[g]! < 0 ? 'worse' : 'better'}" role="img" aria-label="${GAUGES[g].name} from ${Math.ceil(now)} to ${Math.ceil(then)}">${icon(GAUGES[g].icon)}${Math.ceil(now)}${Math.ceil(now) === Math.ceil(then) ? '' : `→${Math.ceil(then)}`}</span>`;
  });
}
