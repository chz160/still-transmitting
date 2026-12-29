import { expect, test } from '@playwright/test';
import { SIZES } from '../../src/data/controls.ts';
import { PAGE_NAMES } from '../../src/ui/pages.ts';
import { audit, NO_INSET, NOTCH } from '../helpers/audit.ts';
import { ON_ISLAND } from '../helpers/page.ts';
import { HUD_SCREENS, MENU_SCREENS, PAGE_SCREENS, SCREENS, settle, show, stage, WIDE } from '../helpers/screens.ts';

/** Every page and every state of the controls, on the narrowest phone, for either hand and with the smallest and the largest buttons. The list is in helpers/screens.ts. */

test.use(ON_ISLAND);
test.describe.configure({ timeout: 240_000 });

for (const [group, screens] of Object.entries({ play: HUD_SCREENS, menus: MENU_SCREENS, pages: PAGE_SCREENS })) {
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

test('on the lowest phone of all, 568x260, nothing in play lies on top of anything else either', async ({ page }) => {
  for (const [inset, font] of [[NOTCH, ''], [NO_INSET, ''], [NOTCH, WIDE], [NO_INSET, WIDE]] as const) {
    await stage(page, 568, 260, inset, font);
    for (const screen of HUD_SCREENS) {
      await show(page, screen, { lessFlash: true });
      for (const left of [false, true]) {
        for (const buttons of SIZES) {
          await settle(page, { left, buttons });
          expect.soft(await audit(page, { inset, needs: screen.sees ? [screen.sees] : [] }), `${screen.name}, ${inset.left ? 'notch, ' : ''}${font && 'wide font, '}${left ? 'left' : 'right'}-handed, ${buttons} buttons`).toEqual([]);
        }
      }
    }
  }
});

// 640x300: a home bar takes height from a phone that is hardly larger. 568x320: a notch on both sides takes width from the narrowest, which is not low.
for (const [width, height] of [[640, 300], [568, 320]] as const) {
  test(`with a notch, a home bar and a wide font nothing in play lies on top of anything else at ${width}x${height}`, async ({ page }) => {
    await stage(page, width, height, NOTCH, WIDE);
    for (const screen of HUD_SCREENS) {
      await show(page, screen, { lessFlash: true });
      for (const left of [false, true]) {
        for (const buttons of SIZES) {
          await settle(page, { left, buttons });
          expect.soft(await audit(page, { inset: NOTCH, needs: screen.sees ? [screen.sees] : [] }), `${screen.name}, ${left ? 'left' : 'right'}-handed, ${buttons} buttons`).toEqual([]);
        }
      }
    }
  });
}

test('the pages of the settings fit the lowest phone, for either hand and in a wide font', async ({ page }) => {
  for (const [inset, font] of [[NOTCH, ''], [NO_INSET, WIDE], [NOTCH, WIDE]] as const) {
    await stage(page, 568, 260, inset, font);
    for (const screen of PAGE_SCREENS.filter((s) => s.name.startsWith('settings'))) {
      await show(page, screen);
      for (const left of [false, true]) {
        await settle(page, { left });
        expect.soft(await audit(page, { inset, needs: screen.sees ? [screen.sees] : [] }), `${screen.name}, ${inset.left ? 'notch, ' : ''}${font && 'wide font, '}${left ? 'left' : 'right'}-handed`).toEqual([]);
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
  for (const screen of SCREENS) {
    pages.add(await show(page, screen, { left: true, lessFlash: true, lessShake: true }));
    const seen = await look();
    rules = seen.map(([s]) => s);
    for (const [s, there] of seen) if (there) used.add(s);
  }
  expect(PAGE_NAMES.filter((n) => !pages.has(n)), 'pages that no line opens').toEqual([]);
  expect(rules.length).toBeGreaterThan(300);
  expect(rules.filter((s) => !used.has(s)), 'states that no line shows').toEqual([]);
});
