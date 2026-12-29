/** How large the buttons of the game are, as a part of the size they were drawn for. The smallest button is 60 px then, and none may be under 48. */
export const BUTTON_SIZES = { small: 0.85, normal: 1, large: 1.25 } as const;
export type ButtonSize = keyof typeof BUTTON_SIZES;
export const SIZES = Object.keys(BUTTON_SIZES) as ButtonSize[];

/** How the controls lie over the picture. Whoever wants to be seen has to know. */
export interface Layout {
  /** For the left hand: everything changes sides. */
  left: boolean;
  buttons: ButtonSize;
}
export const LAYOUT: Layout = { left: false, buttons: 'normal' };
