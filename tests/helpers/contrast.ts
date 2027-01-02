import { test, type Page, type TestInfo } from '@playwright/test';

/** One text as it is drawn: how strongly it stands out from what is behind and close around it. */
export interface Drawn {
  text: string;
  ratio: number;
  /** For whatever is weak: the ratio in a second pair of pictures. If that is another one, the page was not drawn the same twice. It excuses nothing. */
  again?: number;
  /** And if so, which of the two pictures had changed there, and from where to where, in its own pixels. */
  moved?: string;
}

/** Text that stands out less than this is hard to read. */
export const LEAST = 4.5;

/** What is weak among them, in words. Only what was measured first counts. */
export const weakOf = (all: readonly Drawn[]): string[] => all.filter((d) => d.ratio < LEAST).map(({ text, ratio, again = ratio, moved }) => `"${text}" ${ratio.toFixed(2)}${Math.abs(again - ratio) < 0.3 ? '' : `, but ${again.toFixed(2)} when it was drawn again (${moved})`}`);

/** So many weak screens of a test have their pictures in the report. With nearly everything weak they came to 125 MB, and the first few say as much. */
export const PICTURED = 10;
const pictured = new WeakMap<TestInfo, Set<string>>();

/**
 * Measures the contrast of all text on the screen by two pictures of it, one with the letters and one without. So it counts what is really drawn: see-through
 * panels, outlines and faded parts too. In place of the world there is one colour, because the worst that can lie behind is white or black.
 *
 * Once in many thousand pictures one line was weak on a page that had not changed (#243). Nobody could say why, because the pictures were gone. So whatever is weak is measured a second time, and all four
 * pictures go into the report. That is no second chance: it fails all the same.
 *
 * The message also says which picture had changed and where, because the log is kept for longer than the pictures. The browser draws the page in pieces of 254 pixels: a change that begins and ends at the edge of one
 * of them is a fault in drawing, and one that follows the words is a fault in the page.
 *
 * `screen` is its name in the report.
 */
export async function contrasts(page: Page, behind: string, screen = 'the page'): Promise<Drawn[]> {
  const first = await measure(page, behind);
  if (first.drawn.every((d) => d.ratio >= LEAST)) return first.drawn;
  const second = await measure(page, behind);
  const info = test.info();
  const kept = pictured.get(info) ?? new Set();
  pictured.set(info, kept);
  if (kept.size < PICTURED) kept.add(screen);
  if (kept.has(screen)) for (const [when, { pictures }] of Object.entries({ first, second })) {
    for (const [what, body] of Object.entries(pictures)) await info.attach(`weak: ${screen}, over ${behind}, ${when} ${what}`, { body: Buffer.from(body, 'base64'), contentType: 'image/png' });
  }
  const moved = await page.evaluate(changes, [[first.pictures, second.pictures], first.boxes] as const);
  // The same words in the same order, unless something has come or gone.
  return first.drawn.map((d, i) => (d.ratio < LEAST && second.drawn[i]?.text === d.text ? { ...d, again: second.drawn[i].ratio, moved: moved[i]! } : d));
}

interface Pictures { inked: string; bare: string }
/** Of each line that was measured: from left and top to right and bottom, in pixels of the picture. */
type Box = readonly [number, number, number, number];

/** Runs in the page. Says for every line what is no longer the same in the second pair of pictures. */
async function changes([pairs, boxes]: readonly [readonly [Pictures, Pictures], readonly Box[]]): Promise<string[]> {
  const read = async (s: string) => {
    const map = await createImageBitmap(await (await fetch(`data:image/png;base64,${s}`)).blob());
    const c = new OffscreenCanvas(map.width, map.height).getContext('2d')!;
    c.drawImage(map, 0, 0);
    return c.getImageData(0, 0, map.width, map.height);
  };
  const said: string[][] = boxes.map(() => []);
  for (const [which, name] of [['inked', 'with letters'], ['bare', 'without letters']] as const) {
    const [{ width, data: a }, { data: b }] = await Promise.all([read(pairs[0][which]), read(pairs[1][which])]);
    boxes.forEach(([x0, y0, x1, y1], n) => {
      const at = [Infinity, Infinity, 0, 0];
      for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
        const i = (y * width + x) * 4;
        // The same thing drawn twice may be off by a little at its edges.
        if (Math.abs(a[i]! - b[i]!) + Math.abs(a[i + 1]! - b[i + 1]!) + Math.abs(a[i + 2]! - b[i + 2]!) < 24) continue;
        at[0] = Math.min(at[0]!, x);
        at[1] = Math.min(at[1]!, y);
        at[2] = Math.max(at[2]!, x + 1);
        at[3] = Math.max(at[3]!, y + 1);
      }
      if (at[2]) said[n]!.push(`${name}, ${at[0]},${at[1]} to ${at[2]},${at[3]} of ${x0},${y0} to ${x1},${y1} changed`);
    });
  }
  return said.map((s) => s.join('; ') || 'nothing changed in either picture');
}

async function measure(page: Page, behind: string): Promise<{ drawn: Drawn[]; boxes: Box[]; pictures: Pictures }> {
  const style = await page.addStyleTag({ content: `#view { visibility: hidden } #app { background: ${behind} !important } .no-ink *, .no-ink *::before, .no-ink *::after { -webkit-text-fill-color: transparent !important }` });
  const texts = await page.evaluate(() => {
    for (const a of document.getAnimations()) {
      const { endTime, duration } = a.effect!.getComputedTiming() as { endTime: number; duration: number };
      if (endTime !== Infinity && !/^(toast|mark|wire)/.test((a as CSSAnimation).animationName ?? '')) a.finish();
      else {
        a.pause();
        a.currentTime = duration * 0.4;
      }
    }
    const out: { text: string; x: number; y: number; w: number; h: number }[] = [];
    // What a page covers is not there to be read.
    const top = ['.turn', '.dark', '.layer > .page, .layer > .menu', '#app'].map((s) => document.querySelector(s)).find((e) => e?.checkVisibility());
    const walk = document.createTreeWalker(top!, NodeFilter.SHOW_TEXT);
    while (walk.nextNode()) {
      const e = walk.currentNode.parentElement!;
      const text = walk.currentNode.textContent!.trim();
      if (!text || e.closest('.readout') || !e.checkVisibility({ visibilityProperty: true, opacityProperty: true })) continue;
      const range = document.createRange();
      range.selectNodeContents(walk.currentNode);
      for (const r of range.getClientRects()) {
        // Only what a list shows now, and what is not under the fade at its end.
        const list = e.closest('.scroll')?.getBoundingClientRect();
        const end = list && list.bottom - (e.closest('.below') ? 46 : 0);
        if (r.width < 3 || (list && (r.top < list.top || r.bottom > end!))) continue;
        out.push({ text, x: r.x, y: r.y, w: r.width, h: r.height });
      }
    }
    return out;
  });
  const take = async () => (await page.screenshot({ animations: 'allow' })).toString('base64');
  const inked = await take();
  await page.evaluate(() => document.documentElement.classList.add('no-ink'));
  const bare = await take();
  await page.evaluate(() => document.documentElement.classList.remove('no-ink'));
  await style.evaluate((e) => (e as Element).remove());
  const all = await page.evaluate(async ([pair, texts]) => {
    const [inked, bare] = await Promise.all(pair.map(async (s) => {
      const map = await createImageBitmap(await (await fetch(`data:image/png;base64,${s}`)).blob());
      const c = new OffscreenCanvas(map.width, map.height).getContext('2d')!;
      c.drawImage(map, 0, 0);
      return c.getImageData(0, 0, map.width, map.height);
    }));
    const { width, height, data: a } = inked!;
    const b = bare!.data;
    const k = width / innerWidth;
    const light = (r: number, g: number, bl: number) => [r, g, bl].reduce((n, v, i) => n + [0.2126, 0.7152, 0.0722][i]! * (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4), 0);
    return texts.flatMap(({ text, x, y, w, h }) => {
      const [x0, y0, x1, y1] = [Math.max(0, Math.floor(x * k)), Math.max(0, Math.floor(y * k)), Math.min(width, Math.ceil((x + w) * k)), Math.min(height, Math.ceil((y + h) * k))];
      const differs = (i: number) => Math.abs(a[i]! - b[i]!) + Math.abs(a[i + 1]! - b[i + 1]!) + Math.abs(a[i + 2]! - b[i + 2]!);
      const changed: number[] = [];
      for (let py = y0; py < y1; py++) for (let px = x0; px < x1; px++) changed.push(differs((py * width + px) * 4));
      if (x1 <= x0 || y1 <= y0) return [];
      const box = [x0, y0, x1, y1] as const;
      // Not the very most: a single odd pixel at the rim of a box would pass for the colour of the letters.
      const strong = changed.filter((d) => d >= 12).sort((p, q) => p - q);
      const most = strong[Math.floor(strong.length * 0.95)] ?? 0;
      if (most < 12) return [{ box, drawn: { text, ratio: 1 } }];
      const ink = [0, 0, 0];
      let n = 0;
      // The letters and a rim of one CSS pixel around them.
      const near = new Set<number>();
      const rim = Math.round(k);
      for (let py = y0; py < y1; py++) for (let px = x0; px < x1; px++) {
        const i = (py * width + px) * 4;
        const d = differs(i);
        if (d < most * 0.5) continue;
        for (let dy = -rim; dy <= rim; dy++) for (let dx = -rim; dx <= rim; dx++) if (px + dx >= 0 && px + dx < width && py + dy >= 0 && py + dy < height) near.add(((py + dy) * width + px + dx) * 4);
        if (d < most * 0.92) continue;
        n++;
        for (let c = 0; c < 3; c++) ink[c]! += a[i + c]!;
      }
      const own = light(ink[0]! / n, ink[1]! / n, ink[2]! / n);
      const all = [...near].map((i) => {
        const back = light(b[i]!, b[i + 1]!, b[i + 2]!);
        return (Math.max(own, back) + 0.05) / (Math.min(own, back) + 0.05);
      }).sort((p, q) => p - q);
      // A single pixel of a line that runs behind makes nothing hard to read.
      return [{ box, drawn: { text, ratio: all[Math.floor(all.length * 0.05)]! } }];
    });
  }, [[inked, bare], texts] as const);
  return { drawn: all.map((d) => d.drawn), boxes: all.map((d) => d.box), pictures: { inked, bare } };
}
