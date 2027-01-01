import { expect, test } from '@playwright/test';
import { SIZES } from '../../src/data/controls.ts';
import { PROMPTS, type Points } from '../../src/data/teaching.ts';
import { PAGE_NAMES } from '../../src/ui/pages.ts';
import { audit, NO_INSET, NOTCH } from '../helpers/audit.ts';
import { ON_ISLAND } from '../helpers/page.ts';
import { BACKUP_SCREENS, CAVE_SCREENS, HUD_SCREENS, MENU_SCREENS, PAGE_SCREENS, PUZZLE_SCREENS, SCREENS, settle, show, stage, WIDE } from '../helpers/screens.ts';

/** Every page and every state of the controls, on the narrowest phone, for either hand and with the smallest and the largest buttons. The list is in helpers/screens.ts. */

test.use(ON_ISLAND);
test.describe.configure({ timeout: 240_000 });

for (const [group, screens] of Object.entries({ play: HUD_SCREENS, caves: CAVE_SCREENS, menus: MENU_SCREENS, pages: PAGE_SCREENS, puzzles: PUZZLE_SCREENS })) {
  for (const inset of [NOTCH, NO_INSET]) {
    test(`${group}: everything can be hit and read at 740x360 with ${inset.left ? 'a notch and home bar' : 'no insets'}, whatever the layout`, async ({ page }) => {
      const errors: string[] = [];
      page.on('pageerror', (e) => errors.push(String(e)));
      await stage(page, 740, 360, inset);
      for (const screen of screens) {
        await show(page, screen, { lessFlash: true });
        for (const left of [false, true]) {
          for (const buttons of SIZES) {
            await settle(page, { left, buttons });
            expect.soft(await audit(page, { inset, needs: screen.sees ? [screen.sees] : [] }), `${screen.name}, ${left ? 'left' : 'right'}-handed, ${buttons} buttons`).toEqual([]);
          }
        }
      }
      expect(errors).toEqual([]);
    });
  }
}

/** 568x260 is the lowest phone of all. 640x300: a home bar takes height from a phone that is hardly larger. 568x320: a notch on both sides takes width from the narrowest, which is not low. 915x412: the phone that most is made for. */
const PHONES = [
  [915, 412, NOTCH, ''],
  [568, 260, NOTCH, ''], [568, 260, NO_INSET, ''], [568, 260, NOTCH, WIDE], [568, 260, NO_INSET, WIDE], [640, 300, NOTCH, WIDE], [568, 320, NOTCH, WIDE],
] as const;
for (const [group, screens] of Object.entries({ play: HUD_SCREENS, caves: CAVE_SCREENS, puzzles: PUZZLE_SCREENS })) {
  for (const [width, height, inset, font] of PHONES) {
    test(`${group}: at ${width}x${height} with ${inset.left ? 'a notch and home bar' : 'no insets'}${font && ' and a wide font'} nothing lies on top of anything else`, async ({ page }) => {
      await stage(page, width, height, inset, font);
      for (const screen of screens) {
        await show(page, screen, { lessFlash: true });
        for (const left of [false, true]) {
          for (const buttons of SIZES) {
            await settle(page, { left, buttons });
            expect.soft(await audit(page, { inset, needs: screen.sees ? [screen.sees] : [] }), `${screen.name}, ${left ? 'left' : 'right'}-handed, ${buttons} buttons`).toEqual([]);
          }
        }
      }
    });
  }
}

/** What each of the prompts puts its ring around. */
const POINTED: Record<Points, string> = { stick: '.stick.hint', action: '[data-b=action]', rotate: '[data-b=rotate]', bag: '[data-b=bag]', place: '[data-b=place]' };
/** From the rim of the cross to the rim of what the words ask for, in CSS px: as much as a whole target for a thumb. */
const CLEAR = 48;
for (const [width, height, inset, font] of [[740, 360, NOTCH, ''], [740, 360, NO_INSET, ''], ...PHONES] as const) {
  test(`first steps: at ${width}x${height} with ${inset.left ? 'a notch and home bar' : 'no insets'}${font && ' and a wide font'} a thumb that misses what the words ask for does not end them`, async ({ page }) => {
    await stage(page, width, height, inset, font);
    for (const [id, { points }] of Object.entries(PROMPTS)) {
      if (!points) continue;
      await show(page, HUD_SCREENS.find((s) => s.name === `first steps: ${id}`)!);
      for (const left of [false, true]) {
        for (const buttons of SIZES) {
          await settle(page, { left, buttons });
          const apart = await page.evaluate((to) => {
            const [a, b] = ['.prompt button', to].map((s) => document.querySelector(s)!.getBoundingClientRect()) as [DOMRect, DOMRect];
            // One of the two is not there, and nothing would be measured.
            if (!a.width || !b.width) return -1;
            return Math.hypot(Math.max(0, a.left - b.right, b.left - a.right), Math.max(0, a.top - b.bottom, b.top - a.bottom));
          }, POINTED[points]);
          expect.soft(apart, `${id}, ${left ? 'left' : 'right'}-handed, ${buttons} buttons`).toBeGreaterThanOrEqual(CLEAR);
        }
      }
    }
  });
}

/** From 660 px on most pages have room for the wide layout, and that of the three numbers only from 680: in between its dials lay on top of each other. */
test('the pages of the stations fit where the narrow layout ends, for either hand and in a wide font', async ({ page }) => {
  for (const width of [660, 661, 668, 675, 680, 681, 700]) {
    await stage(page, width, 340, NOTCH, WIDE);
    for (const screen of PUZZLE_SCREENS.filter((s) => s.sees?.startsWith('.station'))) {
      await show(page, screen);
      for (const left of [false, true]) {
        await settle(page, { left });
        expect.soft(await audit(page, { inset: NOTCH, needs: [screen.sees!] }), `${screen.name} at ${width}, ${left ? 'left' : 'right'}-handed`).toEqual([]);
      }
    }
  }
});

/** With a notch, a home bar and a font that is wider than that of any phone, all at once, these words have no room: why no copy was made, under all that is said about a backup before there is one. */
const TOO_MUCH = 'backup, off, and no copy was made';
for (const [inset, font] of [[NOTCH, ''], [NO_INSET, WIDE], [NOTCH, WIDE]] as const) {
  test(`every page fits the lowest phone with ${inset.left ? 'a notch and home bar' : 'no insets'}${font && ' and a wide font'}, for either hand`, async ({ page }) => {
    await stage(page, 568, 260, inset, font);
    for (const screen of [...PAGE_SCREENS, ...BACKUP_SCREENS.filter((s) => !(inset.left && font) || s.name !== TOO_MUCH)]) {
      await show(page, screen);
      for (const left of [false, true]) {
        await settle(page, { left });
        expect.soft(await audit(page, { inset, needs: screen.sees ? [screen.sees] : [] }), `${screen.name}, ${left ? 'left' : 'right'}-handed`).toEqual([]);
      }
    }
  });
}

/** In the phone's own font. What is said about a thing may scroll here, and small.spec.ts has the wide ones. */
test('the bag and the boxes fit the lowest phone in every state, for either hand', async ({ page }) => {
  for (const inset of [NOTCH, NO_INSET]) {
    await stage(page, 568, 260, inset);
    for (const screen of MENU_SCREENS) {
      await show(page, screen);
      for (const left of [false, true]) {
        await settle(page, { left });
        expect.soft(await audit(page, { inset, needs: screen.sees ? [screen.sees] : [], scrolls: true }), `${screen.name}, ${inset.left ? 'notch, ' : ''}${left ? 'left' : 'right'}-handed`).toEqual([]);
      }
    }
  }
});

/** Rules in the stylesheet for what no line of the list shows, because it is over in a moment or depends on the phone: names in two lines are for narrower ones (small.spec.ts), the guide for an iPhone (home-guide.spec.ts). */
const ELSEWHERE = /\.down\b|:active|:focus|::selection|\.home\b|\.readout|\.name\.two/;

test('the list has every page and every state that the stylesheet knows', async ({ page }) => {
  await stage(page);
  const pages = new Set<string>();
  const used = new Set<string>();
  const look = () => page.evaluate((elsewhere) => {
    const all: string[] = [];
    const read = (rules: CSSRuleList) => {
      for (const r of rules) {
        if (r instanceof CSSStyleRule) all.push(r.selectorText);
        else if ('cssRules' in r && !(r instanceof CSSKeyframesRule)) read(r.cssRules as CSSRuleList);
      }
    };
    for (const s of document.styleSheets) read(s.cssRules);
    // What a part draws before or after itself is there when the part is.
    const parts = [...new Set(all.flatMap((s) => s.split(/,(?![^(]*\))/)).map((s) => s.trim()))].filter((s) => !new RegExp(elsewhere).test(s));
    return parts.map((s) => [s, document.querySelector(s.replace(/::(before|after)/g, '') || '*') !== null] as const);
  }, ELSEWHERE.source);
  let rules: string[] = [];
  for (const screen of [...SCREENS, ...BACKUP_SCREENS]) {
    pages.add(await show(page, screen, { left: true, lessFlash: true, lessShake: true }));
    const seen = await look();
    rules = seen.map(([s]) => s);
    for (const [s, there] of seen) if (there) used.add(s);
  }
  expect(PAGE_NAMES.filter((n) => !pages.has(n)), 'pages that no line opens').toEqual([]);
  expect(rules.length).toBeGreaterThan(300);
  expect(rules.filter((s) => !used.has(s)), 'states that no line shows').toEqual([]);
});
