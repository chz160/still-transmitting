/** The switch for more than 60 pictures a second. It is one button, so that it can stand in any row or list of settings. */
export const smoothSwitch = (on: boolean) =>
  `<button class="switch" role="switch" aria-checked="${on}" data-act="smooth"><span>Smoother picture,<br>uses more battery</span><i></i></button>`;

export function showSmooth(root: HTMLElement, on: boolean): void {
  root.querySelector('.switch')?.setAttribute('aria-checked', `${on}`);
}
