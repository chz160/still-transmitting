import type { Page } from '@playwright/test';

/** One text as it is drawn: how strongly it stands out from what is behind and close around it. */
export interface Drawn {
  text: string;
  ratio: number;
}

/**
 * Measures the contrast of all text on the screen by two pictures of it, one with the letters and one without. So it counts what is really drawn: see-through
 * panels, outlines and faded parts too. In place of the world there is one colour, because the worst that can lie behind is white or black.
 */
export async function contrasts(page: Page, behind: string): Promise<Drawn[]> {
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
  return page.evaluate(async ([pair, texts]) => {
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
      // Not the very most: a single odd pixel at the rim of a box would pass for the colour of the letters.
      const strong = changed.filter((d) => d >= 12).sort((p, q) => p - q);
      const most = strong[Math.floor(strong.length * 0.95)] ?? 0;
      if (most < 12) return [{ text, ratio: 1 }];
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
      return [{ text, ratio: all[Math.floor(all.length * 0.05)]! }];
    });
  }, [[inked, bare], texts] as const);
}
