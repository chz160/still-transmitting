import { BUTTON_SIZES, SIZES, type ButtonSize } from '../data/controls.ts';
import type { Bus } from '../data/sounds.ts';
import { canVibrate } from '../platform/screen.ts';
import { QUALITIES, settings, type Quality, type Settings } from '../platform/settings.ts';
import { make } from './hud.ts';
import { onTap } from './input.ts';
import { VolumeRows } from './volumes.ts';

type Switch = { [K in keyof Settings]: Settings[K] extends boolean ? K : never }[keyof Settings];

/** One button, so that a thumb can hit it anywhere. */
const flip = (key: Switch, words: string) => `<button class="switch" role="switch" data-flip="${key}"><span>${words}</span><i></i></button>`;
const choice = (key: 'buttons' | 'quality', name: string, options: readonly (readonly [string, string])[]) => `
  <div class="choice" role="radiogroup" aria-label="${name}">
    <span>${name}</span>
    <div>${options.map(([to, word]) => `<button role="radio" data-choose="${key}" data-to="${to}">${word}</button>`).join('')}</div>
  </div>`;

const SIZE_WORDS: Record<ButtonSize, string> = { small: 'Small', normal: 'Normal', large: 'Large' };
const QUALITY_WORDS: Record<Quality, string> = { auto: 'Auto', low: 'Low', medium: 'Medium', high: 'High' };

/** The three sides of the page. None of them may need to scroll on the smallest phone. */
const TABS = {
  controls: () => `
    ${flip('left', 'Left-handed')}
    ${choice('buttons', 'Button size', SIZES.map((s) => [s, SIZE_WORDS[s]]))}
    ${canVibrate() ? flip('vibration', 'Vibration') : '<p class="missing">Vibration is not possible in this browser.</p>'}
    <div class="sample" aria-hidden="true"><i class="thumb"></i><i class="one"></i><i class="two"></i><i class="three"></i><i class="four"></i></div>`,
  picture: () => `
    ${choice('quality', 'Quality', QUALITIES.map((q) => [q, QUALITY_WORDS[q]]))}
    ${flip('smooth', 'Smoother picture,<br>uses more battery')}
    ${flip('lessShake', 'Less shaking')}
    ${flip('lessFlash', 'Less flashing')}`,
  sound: () => '',
};
export type SettingsTab = keyof typeof TABS;
export const SETTINGS_TABS = Object.keys(TABS) as SettingsTab[];
const TAB_WORDS: Record<SettingsTab, string> = { controls: 'Controls', picture: 'Picture', sound: 'Sound' };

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
    </section>`);
  tab: SettingsTab = 'controls';
  private list = this.root.querySelector<HTMLElement>('.list')!;
  private volumes: VolumeRows;

  /** `louder` when one of the volumes was changed. */
  constructor(louder: (bus: Bus) => void, back: () => void, tapped: () => void) {
    this.volumes = new VolumeRows((volumes, bus) => {
      settings.set({ volumes });
      louder(bus);
    });
    onTap(this.root, (b) => {
      const { act, tab, flip, choose, to } = b.dataset;
      // It makes a sound of its own, and only if there is something to hear.
      if (b.dataset.by) return this.volumes.press(b);
      tapped();
      if (act) return back();
      if (tab) return this.open(tab as SettingsTab);
      if (flip) settings.set({ [flip]: !settings.now[flip as Switch] });
      if (choose) settings.set({ [choose]: to });
    });
  }

  open(tab = this.tab): void {
    this.tab = tab;
    if (tab === 'sound') {
      this.volumes.show(settings.now.volumes);
      this.list.replaceChildren(this.volumes.root);
    } else this.list.innerHTML = TABS[tab]();
    for (const b of this.root.querySelectorAll<HTMLElement>('[data-tab]')) b.setAttribute('aria-pressed', `${b.dataset.tab === tab}`);
    this.update();
  }

  /** Shows what counts now. */
  update(): void {
    const now = settings.now;
    for (const b of this.list.querySelectorAll<HTMLElement>('[data-flip]')) b.setAttribute('aria-checked', `${now[b.dataset.flip as Switch]}`);
    for (const b of this.list.querySelectorAll<HTMLElement>('[data-choose]')) b.setAttribute('aria-checked', `${now[b.dataset.choose as 'buttons' | 'quality'] === b.dataset.to}`);
    this.list.querySelector<HTMLElement>('.sample')?.style.setProperty('--part', `${BUTTON_SIZES[now.buttons]}`);
  }
}
