import { FIGURE_SECONDS, FIGURES, type Figure, type Stroke } from '../data/music.ts';
import { make } from './hud.ts';
import { icon } from './icons.ts';

/** The line of a whole figure, in CSS px: how wide it is, where it lies while there is only static, how far it goes up and down, and from one tooth of a crackle to the next. */
const LINE = { width: 100, middle: 12, reach: 10, tooth: 3.4 };

/** A key goes both ways, a set that is near goes up, one that is far goes down, and each as long and as high as it is heard. */
function drawn({ at, lasts, of, loud }: Stroke, seconds: number): string {
  const { width, middle, reach, tooth } = LINE;
  const x = (t: number) => ((t / seconds) * width).toFixed(1);
  const h = reach * loud;
  if (of === 'key') return `M${x(at)} ${middle - h}V${middle + h}`;
  const teeth = Math.max(1, Math.round(((lasts / seconds) * width) / tooth));
  const way = of === 'near' ? -1 : 1;
  let d = `M${x(at)} ${middle}`;
  for (let i = 0; i < teeth; i++) d += `L${x(at + ((i + 0.5) / teeth) * lasts)} ${(middle + way * h * (i % 2 ? 0.65 : 1)).toFixed(1)}L${x(at + ((i + 1) / teeth) * lasts)} ${i < teeth - 1 ? middle + way * 2 : middle}`;
  return d;
}

/**
 * The trace of what the radio in the pack picks up, at the lower edge of the screen, behind the sign of a radio: the same figure as in the music, in the moment in which it is played. So
 * whoever plays on mute can tell what the others hear. It is there only while it sounds, and it is a figure, not a number.
 */
export class Wire {
  readonly root = make('<div class="wire" aria-hidden="true"></div>');

  show(f: Figure): void {
    const seconds = FIGURE_SECONDS[f];
    const path = `M0 ${LINE.middle}H${LINE.width}${FIGURES[f].map((s) => drawn(s, seconds)).join('')}`;
    this.root.replaceChildren(make(`<div class="trace" data-figure="${f}" style="--ms:${seconds * 1000}ms">${icon('radio')}<svg class="line" viewBox="0 0 ${LINE.width} 24"><path d="${path}"/></svg></div>`));
  }

  clear(): void {
    this.root.replaceChildren();
  }
}
