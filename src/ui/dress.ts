import { BUTTON_SIZES } from '../data/controls.ts';
import type { Settings } from '../platform/settings.ts';

/** What the settings of this phone say to the stylesheet. The title needs it before the game is there, so import nothing large here. */
export function dress({ buttons, lessShake, lessFlash }: Settings): void {
  const page = document.documentElement;
  page.classList.toggle('less-shake', lessShake);
  page.classList.toggle('less-flash', lessFlash);
  page.style.setProperty('--buttons', `${BUTTON_SIZES[buttons]}`);
}
