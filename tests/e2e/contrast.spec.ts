import { expect, test } from '@playwright/test';
import { audit, NOTCH } from '../helpers/audit.ts';
import { contrasts } from '../helpers/contrast.ts';
import { ON_ISLAND } from '../helpers/page.ts';
import { CAVE_SCREENS, HUD_SCREENS, MENU_SCREENS, PAGE_SCREENS, show, stage, WIDE } from '../helpers/screens.ts';

/** The contrast of all text, as it is drawn, on every page and in every state of helpers/screens.ts. */

test.use({ ...ON_ISLAND, deviceScaleFactor: 3 });
test.describe.configure({ timeout: 300_000 });

const LEAST = 4.5;

const half = Math.ceil(PAGE_SCREENS.length / 2);
for (const [group, screens] of Object.entries({ play: HUD_SCREENS, caves: CAVE_SCREENS, menus: MENU_SCREENS, 'first pages': PAGE_SCREENS.slice(0, half), 'other pages': PAGE_SCREENS.slice(half) })) {
  test(`${group}: all text stands out from what is behind it, whether that is white or black`, async ({ page }) => {
    await stage(page);
    let read = 0;
    for (const screen of screens) {
      await show(page, screen);
      for (const behind of ['white', 'black']) {
        const all = await contrasts(page, behind);
        read += all.length;
        const weak = all.filter((d) => d.ratio < LEAST).map((d) => `"${d.text}" ${d.ratio.toFixed(2)}`);
        expect.soft(weak, `${screen.name}, over ${behind}`).toEqual([]);
      }
    }
    expect(read).toBeGreaterThan(screens.length * 2);
  });
}

test('the words on the title page stand out on every phone and in a wide font, where they reach farther across the picture', async ({ page }) => {
  for (const [width, height, font] of [[568, 260, ''], [640, 360, ''], [667, 331, ''], [568, 260, WIDE], [667, 331, WIDE], [740, 360, WIDE], [915, 412, WIDE]] as const) {
    await stage(page, width, height, NOTCH, font);
    for (const screen of PAGE_SCREENS.filter((s) => s.name.startsWith('title'))) {
      await show(page, screen);
      expect.soft(await audit(page, { inset: NOTCH }), `${screen.name}, ${width}x${height} ${font}`).toEqual([]);
      const weak = (await contrasts(page, 'white')).filter((d) => d.ratio < LEAST);
      expect.soft(weak, `${screen.name}, ${width}x${height} ${font}`).toEqual([]);
    }
  }
});

test('the measure itself: finds pale letters, and knows an outline and a see-through panel', async ({ page }) => {
  await stage(page);
  await page.evaluate(() => {
    document.querySelector('#app')!.innerHTML = [
      ['grey on grey', 'color:#777;background:#888'],
      ['white on nothing', 'color:#fff'],
      ['white with a line', 'color:#fff;font-weight:700;text-shadow:1.5px 0 #000,-1.5px 0 #000,0 1.5px #000,0 -1.5px #000,1px 1px #000,-1px 1px #000,1px -1px #000,-1px -1px #000'],
      ['white on a veil', 'color:#fff;background:#000c'],
      ['half gone', 'color:#fff;background:#666;opacity:0.5'],
    ].map(([text, css], i) => `<p style="position:absolute;top:${i * 40}px;left:20px;margin:0;font:20px sans-serif;${css}">${text}</p>`).join('');
  });
  const seen = Object.fromEntries((await contrasts(page, 'white')).map((d) => [d.text, d.ratio]));
  expect(seen['grey on grey']).toBeLessThan(1.5);
  expect(seen['white on nothing']).toBe(1);
  expect(seen['white with a line']).toBeGreaterThan(10);
  expect(seen['white on a veil']).toBeGreaterThan(8);
  expect(seen['half gone']).toBeLessThan(4);
});
