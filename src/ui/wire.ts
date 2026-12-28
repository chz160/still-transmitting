import { FIGURE_SECONDS, type Figure } from '../data/music.ts';
import { make } from './hud.ts';

/** Three short strokes and one that is late; a high one and a low one; seven that swell and sink. As they are played. */
const TRACES: Record<Figure, string> = {
  ticks: '<path d="M2 12h12v-7M14 12h12v-7M26 12h12v-7M38 12h42v-9M80 12h40"/>',
  answer: '<path d="M2 12h12V4h32v8h16v8h38v-8h20"/>',
  carrier: '<path d="M2 12h6l3-4 6 8 6-10 6 12 6-15 6 18 6-20 6 20 6-20 6 20 6-18 6 15 6-12 6 10 6-8 4 4h9"/>',
};

/**
 * The trace of what the radio in the pack picks up, at the lower edge of the screen: the same figure as in the music, in the moment in which it is played. So
 * whoever plays on mute can tell what the others hear. It is there only while it sounds, and it is a figure, not a number.
 */
export class Wire {
  readonly root = make('<div class="wire" aria-hidden="true"></div>');

  show(f: Figure): void {
    const svg = make(`<svg viewBox="0 0 122 24" data-figure="${f}" style="--ms:${FIGURE_SECONDS[f] * 1000}ms">${TRACES[f]}</svg>`);
    this.root.replaceChildren(svg);
  }

  clear(): void {
    this.root.replaceChildren();
  }
}
