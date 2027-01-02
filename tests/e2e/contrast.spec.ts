import { expect, test } from '@playwright/test';
import { audit, NOTCH } from '../helpers/audit.ts';
import { contrasts, LEAST, PICTURED, weakOf } from '../helpers/contrast.ts';
import { ON_ISLAND, type TestWindow } from '../helpers/page.ts';
import { CAVE_SCREENS, HUD_SCREENS, MENU_SCREENS, PAGE_SCREENS, PUZZLE_SCREENS, show, stage, WIDE } from '../helpers/screens.ts';

declare const window: Window & TestWindow;

/** The contrast of all text, as it is drawn, on every page and in every state of helpers/screens.ts. */

test.use({ ...ON_ISLAND, deviceScaleFactor: 3 });
test.describe.configure({ timeout: 300_000 });

/** The longest lists go in two halves: in one piece they needed all of their time on a slow machine. */
const halves = <T>(all: readonly T[]): [T[], T[]] => [all.slice(0, Math.ceil(all.length / 2)), all.slice(Math.ceil(all.length / 2))];
const [play, more] = halves(HUD_SCREENS);
const [first, other] = halves(PAGE_SCREENS);
for (const [group, screens] of Object.entries({ play, 'more of play': more, caves: CAVE_SCREENS, menus: MENU_SCREENS, 'first pages': first, 'other pages': other, puzzles: PUZZLE_SCREENS })) {
  test(`${group}: all text stands out from what is behind it, whether that is white or black`, async ({ page }) => {
    await stage(page);
    let read = 0;
    for (const screen of screens) {
      // A hit flashes for half a second, and that has gone before anything can be measured. With less flashing the bar shows it instead, for longer.
      await show(page, screen, { lessFlash: screen.sees?.includes('.health.struck') ?? false });
      const words: string[][] = [];
      for (const behind of ['white', 'black']) {
        const all = await contrasts(page, behind, screen.name);
        read += all.length;
        words.push(all.map((d) => d.text));
        expect.soft(weakOf(all), `${screen.name}, over ${behind}`).toEqual([]);
      }
      // Words that have gone cannot be told from words that are easy to read.
      expect.soft(words[1], `${screen.name}: the same words over both`).toEqual(words[0]);
      if (screen.sees) expect.soft(await page.locator(screen.sees).filter({ visible: true }).count(), `${screen.name}: ${screen.sees}`).toBeGreaterThan(0);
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
      expect.soft(weakOf(await contrasts(page, 'white', `${screen.name}, ${width}x${height} ${font}`)), `${screen.name}, ${width}x${height} ${font}`).toEqual([]);
    }
  }
});

test('what is said waits to be measured, however long a slow machine takes for its pictures', async ({ page }) => {
  await stage(page);
  await show(page, HUD_SCREENS.find((s) => s.name === 'needs empty, health low, not saved')!);
  for (const behind of ['white', 'black']) {
    // Longer than a message lasts in the game.
    await page.waitForTimeout(2200);
    const all = await contrasts(page, behind);
    for (const text of ['Hunger is hurting you', 'No room to save your game']) expect(all.find((d) => d.text === text)?.ratio, `${text}, over ${behind}`).toBeGreaterThan(LEAST);
  }
});

test('the time to read a message or a mark begins when it can be seen, not in the slow frame in which it is said', async ({ page }) => {
  await stage(page);
  await show(page, { name: '', open: () => {} });
  const there = await page.evaluate(async () => {
    const { hud } = window.__game;
    const busy = (ms: number) => {
      for (const end = performance.now() + ms; performance.now() < end; );
    };
    const now = () => ({ said: document.querySelectorAll('.toast').length, marks: document.querySelectorAll('.cues i').length });
    hud.toast('Your bag is full');
    hud.cue(1, 0, 'threat');
    // The rest of the frame takes longer than either of them lasts.
    busy(2200);
    window.__frames(1);
    // Whatever was due by now has its turn first. Without a delay of its own this would go ahead of it.
    await new Promise((done) => setTimeout(done, 20));
    const drawn = now();
    for (const a of document.getAnimations()) a.pause();
    // And so does drawing it.
    busy(1000);
    window.__frames(1);
    const next = now();
    busy(1000);
    window.__frames(1);
    return { drawn, next, later: now() };
  });
  expect(there).toEqual({ drawn: { said: 1, marks: 1 }, next: { said: 1, marks: 1 }, later: { said: 1, marks: 0 } });
  // Then it goes by itself.
  await page.evaluate(() => document.getAnimations().forEach((a) => a.play()));
  await expect(page.locator('.toast')).toHaveCount(0);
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

test('the measure itself: what is weak stays weak, whatever a second look says, and the report has the pictures', async ({ page }, info) => {
  await stage(page);
  await page.evaluate(() => {
    document.querySelector('#app')!.innerHTML = ['always pale', 'gone for a moment', 'plain'].map((text, i) => `<p style="position:absolute;top:${i * 40}px;left:20px;margin:0;font:20px sans-serif;background:#132024;color:${i ? '#b4c4bb' : '#2a3a3e'}">${text}</p>`).join('');
    // As if the browser had left it out of the first picture.
    const p = document.querySelectorAll<HTMLElement>('#app p')[1]!;
    p.style.webkitTextFillColor = 'transparent';
    new MutationObserver(() => document.documentElement.classList.contains('no-ink') || (p.style.webkitTextFillColor = '')).observe(document.documentElement, { attributeFilter: ['class'] });
  });
  const all = await contrasts(page, 'black');
  expect(weakOf(all)).toEqual([expect.stringMatching(/^"always pale" 1\.\d\d$/), expect.stringMatching(/^"gone for a moment" 1\.00, but \d\.\d\d when it was drawn again \(with letters, \d+,\d+ to \d+,\d+ of 60,120 to \d+,\d+ changed\)$/)]);
  expect(all.find((d) => d.text === 'plain')).toEqual({ text: 'plain', ratio: expect.any(Number) });
  expect(info.attachments.map((a) => a.name)).toEqual(['first inked', 'first bare', 'second inked', 'second bare'].map((n) => `weak: the page, over black, ${n}`));
});

test('the measure itself: when a piece of a picture was wrong, the message says which picture and where', async ({ page }) => {
  await stage(page);
  await page.evaluate(() => {
    const line = (text: string, css: string) => `<p style="position:absolute;margin:0;font:20px/24px sans-serif;white-space:nowrap;background:#132024;color:#b9c6bf;${css}">${text}</p>`;
    document.querySelector('#app')!.innerHTML = line('One piece is marked out', 'left:20px;top:0;width:300px') + line('Another line', 'left:20px;top:40px;width:300px');
    // As if the browser had put other words there, once: into the picture that should have none, from pixel 300 to 540.
    const wrong = document.createElement('i');
    wrong.style.cssText = 'position:absolute;left:100px;top:0;width:80px;height:24px;background:#b9c6bf;visibility:hidden';
    document.querySelector('#app')!.append(wrong);
    let times = 0;
    new MutationObserver(() => {
      const bare = document.documentElement.classList.contains('no-ink');
      wrong.style.visibility = bare && !times++ ? 'visible' : 'hidden';
    }).observe(document.documentElement, { attributeFilter: ['class'] });
  });
  expect(weakOf(await contrasts(page, 'black'))).toEqual([expect.stringMatching(/^"One piece is marked out" 1\.\d\d, but 9\.\d\d when it was drawn again \(without letters, 300,\d+ to 540,\d+ of 60,\d+ to \d+,\d+ changed\)$/)]);
});

test('the measure itself: with very much weak every line is named, and only the first screens have their pictures', async ({ page }, info) => {
  await stage(page);
  const names = Array.from({ length: PICTURED + 2 }, (_, i) => `screen ${i + 1}`);
  const named: string[] = [];
  for (const name of names) {
    await page.evaluate((name) => void (document.querySelector('#app')!.innerHTML = `<p style="margin:0;font:20px sans-serif;background:#888;color:#777">${name}</p>`), name);
    for (const behind of ['white', 'black']) named.push(...weakOf(await contrasts(page, behind, name)));
  }
  expect(named.map((n) => n.split('"')[1])).toEqual(names.flatMap((n) => [n, n]));
  // Of each of them both, over white and over black.
  expect(info.attachments.map((a) => a.name.split(',')[0])).toEqual(names.slice(0, PICTURED).flatMap((n) => Array<string>(8).fill(`weak: ${n}`)));
});
