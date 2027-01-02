import { BUTTON_SIZES, SIZES, type ButtonSize } from '../data/controls.ts';
import { DIFFICULTIES, type Difficulty } from '../data/difficulty.ts';
import type { Bus } from '../data/sounds.ts';
import { canVibrate } from '../platform/screen.ts';
import { QUALITIES, settings, type Quality, type Settings } from '../platform/settings.ts';
import { DIFFICULTY_WORDS } from './difficulty.ts';
import { homeSteps, needsHome, type Takes } from './homeGuide.ts';
import { make } from './hud.ts';
import { onTap } from './input.ts';
import { VolumeRows } from './volumes.ts';

type Switch = { [K in keyof Settings]: Settings[K] extends boolean ? K : never }[keyof Settings];

/** One button, so that a thumb can hit it anywhere. */
const flip = (key: Switch, words: string) => `<button class="switch" role="switch" data-flip="${key}"><span>${words}</span><i></i></button>`;
const choice = (key: 'buttons' | 'quality' | 'difficulty', name: string, options: readonly (readonly [string, string])[]) => `
  <div class="choice" role="radiogroup" aria-label="${name}">
    <span>${name}</span>
    <div>${options.map(([to, word]) => `<button role="radio" data-choose="${key}" data-to="${to}">${word}</button>`).join('')}</div>
  </div>`;

const SIZE_WORDS: Record<ButtonSize, string> = { small: 'Small', normal: 'Normal', large: 'Large' };
const QUALITY_WORDS: Record<Quality, string> = { auto: 'Auto', low: 'Low', medium: 'Medium', high: 'High' };

/** The sides of the page. None of them may need to scroll on the smallest phone. */
const TABS = {
  controls: () => `
    ${flip('left', 'Left-handed')}
    ${choice('buttons', 'Button size', SIZES.map((s) => [s, SIZE_WORDS[s]]))}
    <p class="missing low" hidden>This screen is too small for larger buttons.</p>
    ${canVibrate() ? flip('vibration', 'Vibration') : '<p class="missing">Vibration is not possible in this browser.</p>'}
    ${flip('tips', 'Tips<b> for new players</b>')}
    <div class="sample" aria-hidden="true"><i class="thumb"></i><i class="one"></i><i class="two"></i><i class="three"></i><i class="four"></i></div>`,
  picture: () => `
    ${choice('quality', 'Quality', QUALITIES.map((q) => [q, QUALITY_WORDS[q]]))}
    ${flip('smooth', 'Smoother picture,<br>uses more battery')}
    ${flip('lessShake', 'Less shaking')}
    ${flip('lessFlash', 'Less flashing')}
    ${needsHome() ? '<button class="switch" data-act="home"><span>Play in full screen</span><b aria-hidden="true">›</b></button>' : ''}
    <button class="switch" data-act="credits"><span>Credits</span><b aria-hidden="true">›</b></button>`,
  sound: () => '',
  /** How hard it is belongs to the game and not to the phone, so it is there only with a game. */
  more: (game: boolean) => `${game ? `${choice('difficulty', 'Difficulty', DIFFICULTIES.map((d) => [d, DIFFICULTY_WORDS[d].name]))}
    <p class="missing hard"></p>` : ''}
    ${flip('stats', 'Send anonymous play statistics<small>How far games get, how long they take and how smoothly they run.</small>')}`,
};
export type SettingsTab = keyof typeof TABS;
export const SETTINGS_TABS = Object.keys(TABS) as SettingsTab[];
const TAB_WORDS: Record<SettingsTab, string> = { controls: 'Controls', picture: 'Picture', sound: 'Sound', more: 'More' };

/** Under this much more than the normal ones nobody sees that the largest buttons are larger. */
const LARGER = 1.05;

/** Everything that can be set for this phone. It opens from the title page and from the pause page, on the side where it was left. */
export class SettingsPage {
  readonly root = make(`
    <section class="page veil settings" role="dialog" aria-label="Settings">
      <div class="side">
        <h2>Settings</h2>
        ${SETTINGS_TABS.map((t) => `<button data-tab="${t}">${TAB_WORDS[t]}</button>`).join('')}
        <button class="go" data-act="back">Back</button>
      </div>
      <div class="list"></div>
      <p class="version">Version ${__COMMIT__ || 'unknown'}</p>
    </section>`);
  tab: SettingsTab = 'controls';
  private list = this.root.querySelector<HTMLElement>('.list')!;
  private volumes: VolumeRows;

  /** `louder` when one of the volumes was changed. `takes` and `backup` are for whoever takes a game to the home screen; without one it is null. `credits` opens a page of its own. `game` is the one that is open, and how hard it is; null without one. */
  constructor(louder: (bus: Bus) => void, back: () => void, tapped: () => void, private takes: () => Takes | null, backup: () => void, credits: () => void, private game: { difficulty(): Difficulty | null; set(to: Difficulty): void }) {
    this.volumes = new VolumeRows((volumes, bus) => {
      settings.set({ volumes });
      louder(bus);
    });
    onTap(this.root, (b) => {
      const { act, tab, flip, choose, to } = b.dataset;
      // It makes a sound of its own, and only if there is something to hear.
      if (b.dataset.by) return this.volumes.press(b);
      tapped();
      if (act === 'home') return this.showHome();
      if (act === 'credits') return credits();
      if (act) return act === 'backup' ? backup() : back();
      if (tab) return this.open(tab as SettingsTab);
      if (flip) settings.set({ [flip]: !settings.now[flip as Switch] });
      if (choose === 'difficulty') {
        game.set(to as Difficulty);
        return this.update();
      }
      if (choose) settings.set({ [choose]: to });
    });
  }

  open(tab = this.tab): void {
    this.tab = tab;
    if (tab === 'sound') {
      this.volumes.show(settings.now.volumes, this.game.difficulty());
      this.list.replaceChildren(this.volumes.root);
    } else this.list.innerHTML = TABS[tab](this.game.difficulty() !== null);
    for (const b of this.root.querySelectorAll<HTMLElement>('[data-tab]')) b.setAttribute('aria-pressed', `${b.dataset.tab === tab}`);
    this.update();
  }

  /** How to play in full screen, in the place of the list under Picture. */
  showHome(): void {
    this.open('picture');
    this.list.innerHTML = homeSteps(this.takes());
  }

  /** Shows what counts now. */
  update(): void {
    const now = settings.now;
    const hard = this.game.difficulty();
    const line = this.list.querySelector('.hard');
    if (line && hard) line.textContent = DIFFICULTY_WORDS[hard].line;
    for (const b of this.list.querySelectorAll<HTMLElement>('[data-flip]')) b.setAttribute('aria-checked', `${now[b.dataset.flip as Switch]}`);
    for (const b of this.list.querySelectorAll<HTMLElement>('[data-choose]')) b.setAttribute('aria-checked', `${(b.dataset.choose === 'difficulty' ? hard : now[b.dataset.choose as 'buttons' | 'quality']) === b.dataset.to}`);
    this.list.querySelector<HTMLElement>('.sample')?.style.setProperty('--part', `${BUTTON_SIZES[now.buttons]}`);
    const low = this.list.querySelector<HTMLElement>('.low');
    if (low?.isConnected) low.hidden = this.hasRoom();
  }

  /** Whether the largest buttons would be larger than the normal ones here. Only the stylesheet knows how much room there is, so both are tried out. */
  private hasRoom(): boolean {
    const { style } = document.documentElement;
    const was = style.getPropertyValue('--buttons');
    const probe = make('<i style="position: absolute; width: calc(100 * var(--u))"></i>');
    this.list.append(probe);
    const [normal, large] = [BUTTON_SIZES.normal, BUTTON_SIZES.large].map((size) => {
      style.setProperty('--buttons', `${size}`);
      return probe.getBoundingClientRect().width;
    }) as [number, number];
    probe.remove();
    style.setProperty('--buttons', was);
    return large > normal * LARGER;
  }
}
