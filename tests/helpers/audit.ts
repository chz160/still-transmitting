import type { Page } from '@playwright/test';

export interface Inset {
  left: number;
  right: number;
  top: number;
  bottom: number;
}
export const NO_INSET: Inset = { left: 0, right: 0, top: 0, bottom: 0 };
/** A notch on the long side and a home bar, as on an iPhone held sideways. */
export const NOTCH: Inset = { left: 47, right: 47, top: 0, bottom: 21 };

export interface Asked {
  inset?: Inset;
  /** What to look at. Left out, it is the page that lies on top, or else the controls and all that is told in play. */
  root?: string;
  /** What has to be there, by selector. */
  needs?: string[];
  /** The widest font of all has no room for 26 letters beside the panel, so there the line above a list may end in dots. */
  dots?: boolean;
  /** On the smallest phones what is said about a thing may scroll above its buttons. Elsewhere all of it has to be seen at once. */
  scrolls?: boolean;
}

declare global {
  interface Window {
    __audit(asked: Asked): string[];
  }
}

/**
 * The one check of what is on the screen. It answers with everything that is wrong: a target under 48 px or covered, words under 16 px, cut off or outside
 * their box, anything outside the safe area, and things on top of each other. What is in a list is scrolled to first. All else has to be there as it is.
 */
export async function audit(page: Page, asked: Asked = {}): Promise<string[]> {
  await install(page);
  return page.evaluate((asked) => window.__audit(asked), asked);
}

/** Puts `__audit` on the page, for a test that looks at many things in one go. */
export const install = (page: Page): Promise<void> =>
  page.evaluate(() => {
    window.__audit ??= ({ inset = { left: 0, right: 0, top: 0, bottom: 0 }, root: asked, needs = [], dots = false, scrolls = false }) => {
      const out: string[] = [];
      // What slides or jumps is looked at once it has come to rest. A message or a mark that goes by is looked at while it is there.
      for (const a of document.getAnimations()) {
        const { endTime, duration } = a.effect!.getComputedTiming() as { endTime: number; duration: number };
        if (/^(toast|mark|wire)/.test((a as CSSAnimation).animationName ?? '')) {
          a.pause();
          a.currentTime = duration * 0.4;
        } else if (endTime !== Infinity) a.finish();
      }

      const faint = (e: Element | null): boolean => e !== null && (getComputedStyle(e).opacity === '0' || faint(e.parentElement));
      // The readout is only for those who test the game.
      const shown = (e: Element) => e.checkVisibility({ visibilityProperty: true }) && !e.closest('.readout') && !faint(e);
      const root = asked ? document.querySelector(asked) : ['.turn', '.dark', '.scene', '.layer > .page, .layer > .menu', '.hud'].map((s) => document.querySelector(s)).find((e) => e && shown(e));
      if (!root) return [`nothing there${asked ? `: ${asked}` : ''}`];
      const all = [...root.querySelectorAll<HTMLElement>('*')].filter(shown);
      for (const s of needs) if (!all.some((e) => e.matches(s))) out.push(`${s} is missing`);

      type Box = Pick<DOMRect, 'left' | 'right' | 'top' | 'bottom'>;
      const safe: Box = { left: inset.left, right: innerWidth - inset.right, top: inset.top, bottom: innerHeight - inset.bottom };
      const name = (e: Element) => e.getAttribute('aria-label') ?? (e.textContent!.trim().slice(0, 40) || e.className);
      const says = (r: Box) => [r.left, r.top, r.right, r.bottom].map(Math.round).join();
      const wide = (r: Box, o: Box) => r.left >= o.left - 0.6 && r.right <= o.right + 0.6;
      const inside = (r: Box, o: Box) => wide(r, o) && r.top >= o.top - 0.6 && r.bottom <= o.bottom + 0.6;
      const over = (a: Box, b: Box, by = 1) => Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > by;

      const lists = all.filter((e) => e.matches('.scroll'));
      for (const list of lists) {
        const { overflowY, touchAction } = getComputedStyle(list);
        if (list.scrollHeight > list.clientHeight + 1 && (overflowY !== 'auto' || touchAction !== 'pan-y')) out.push(`${name(list)} does not scroll by touch`);
        if (list.scrollWidth > list.clientWidth) out.push(`${name(list)} scrolls sideways`);
      }
      const was = lists.map((l) => l.scrollTop);

      const TARGETS = 'button, .tile, .pull, input';
      const parts = all.filter((e) => e.matches(`${TARGETS}, h1, h2, p, .code, .choice > span, .volume > span, .sample, .home, .panel, .hold, .caption, .roll, .map, .vitals, .bar, .clock, .sky, .need, .prompt, .toast, .tag, .banner, .ring, .unsaved, .wire, .stick, .strokes, .inside svg, .dial > svg`));
      for (const e of parts) {
        const list = e.closest<HTMLElement>('.scroll');
        const target = e.matches(TARGETS);
        // What is only read is as high as it needs in there, and its words are looked at below.
        if (list && !target) continue;
        if (list) e.scrollIntoView({ block: 'nearest' });
        const r = e.getBoundingClientRect();
        // The joystick comes to where the thumb is, and may hang over the edge there.
        if (!inside(r, safe) && !e.matches('.stick.on')) out.push(`${name(e)} leaves the safe area: ${says(r)}`);
        if (list && !inside(r, list.getBoundingClientRect())) out.push(`${name(e)} cannot be scrolled into view: ${says(r)}`);
        if (!target) continue;
        if (r.width < 47.95 || r.height < 47.95) out.push(`${name(e)} is ${r.width.toFixed(1)}x${r.height.toFixed(1)}`);
        // Two marks on the map may lie under one thumb, and a second tap goes on to the other. An empty place takes no taps.
        if (e.matches('.pin, i')) continue;
        const box = e.closest('label') ?? e;
        for (const [dx, dy] of [[0, 0], [23, 0], [-23, 0], [0, 23], [0, -23]] as const) {
          if (!box.contains(document.elementFromPoint(r.left + r.width / 2 + dx, r.top + r.height / 2 + dy))) out.push(`${name(e)} is covered at ${dx},${dy}`);
        }
      }
      lists.forEach((l, i) => (l.scrollTop = was[i]!));

      // Nothing on top of anything else, unless it is in it. Marks and names on the map are looked at below.
      const solid = parts.filter((e) => !e.matches('.pin, .roll') && !e.closest('.scroll'));
      /** Where the joystick rests is only a hint: the words about a piece may cover it, and on the lowest phones there is no room for it below the bars. */
      const hint = (e: Element, o: Element) => e.matches('.stick') && (o.matches('.tag') || (innerHeight < 300 && o.closest('.vitals') !== null));
      // The two lines of the title are not equally long.
      const rects = (e: Element) => (e.matches('h1') && e.children.length ? [...e.children] : [e]).map((c) => c.getBoundingClientRect());
      solid.forEach((a, i) => {
        for (const b of solid.slice(i + 1)) if (!hint(a, b) && !hint(b, a) && !a.contains(b) && !b.contains(a) && rects(a).some((r) => rects(b).some((o) => over(r, o)))) out.push(`${name(a)} overlaps ${name(b)}`);
      });

      const texts: { text: string; lines: DOMRect[]; list: Element | null; title: Element | null }[] = [];
      const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      while (walk.nextNode()) {
        const node = walk.currentNode;
        const e = node.parentElement!;
        const text = node.textContent!.trim();
        if (!text || !shown(e)) continue;
        if (parseFloat(getComputedStyle(e).fontSize) < 16) out.push(`"${text}" is under 16 px`);
        const range = document.createRange();
        range.selectNodeContents(node);
        const r = range.getBoundingClientRect();
        // Line by line, because the end of one text and the beginning of the next can share a line.
        const lines = [...range.getClientRects()];
        const list = e.closest('.scroll');
        // How many there are of the quick item stands on the rim of its button.
        const box = e.matches('.quick b') ? null : e.closest('button, .panel, .hold, .caption, .map, .toast, .tag, .banner, .part, .unsaved, .need, .note, .code');
        if (box && !(box.matches('.caption') && dots)) {
          const fits = list && !box.matches('button') ? wide : inside;
          const o = box.getBoundingClientRect();
          if (!fits(r, o)) out.push(`"${text}" ${says(r)} leaves its box ${says(o)}`);
        }
        if (!box && !list && !inside(r, safe)) out.push(`"${text}" leaves the safe area: ${says(r)}`);
        // The arrow at the N reaches over its circle on purpose.
        if (e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).display !== 'inline' && !e.matches('.north') && !(e.matches('.caption') && dots)) out.push(`"${text}" is cut off`);
        if (e.matches('.hold p') && e.scrollHeight > e.clientHeight + 1) out.push(`"${text}" has too many lines`);
        // On a page that is too full the words run out of their own box, which the boxes do not show.
        if (!list && e.closest('.page p')) for (const t of solid) if (t.matches(TARGETS) && !t.contains(e) && lines.some((l) => over(l, t.getBoundingClientRect(), 4))) out.push(`"${text}" runs under ${name(t)}`);
        for (const o of texts) if (o.list === list && !(o.title && o.title === e.closest('h1')) && o.lines.some((a) => lines.some((b) => over(a, b, 4)))) out.push(`"${o.text}" overlaps "${text}"`);
        // The two lines of the title stand closer than their boxes.
        texts.push({ text, lines, list, title: e.closest('h1') });
      }

      // The last line of what is said must end above the buttons below it.
      const acts = root.querySelector('.acts')?.getBoundingClientRect();
      if (acts) for (const e of root.querySelectorAll('.about > :not(.acts), .recipe > *')) if (!(scrolls && e.parentElement!.closest('.scroll')) && e.getBoundingClientRect().bottom > acts.top + 0.6) out.push(`"${e.textContent!.trim()}" runs into the buttons`);

      for (const n of root.querySelectorAll('.map .name')) {
        for (const o of root.querySelectorAll('.map .worked')) if (over(n.getBoundingClientRect(), o.getBoundingClientRect(), 1)) out.push(`the name ${n.textContent} is on what has been worked at`);
        for (const o of root.querySelectorAll('.map :is(.pin, .north, .me)')) {
          const r = o.getBoundingClientRect();
          // Of a mark only the middle is to be seen. The rest is for the thumb.
          const rim = o.matches('.pin') ? 15 : 4;
          if (over(n.getBoundingClientRect(), new DOMRect(r.x + rim, r.y + rim, r.width - 2 * rim, r.height - 2 * rim), 0)) out.push(`the name ${n.textContent} is on ${name(o)}`);
        }
      }
      return out;
    };
  });
