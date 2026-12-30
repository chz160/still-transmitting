import { expect, test } from '@playwright/test';
import { audit, NO_INSET, NOTCH } from '../helpers/audit.ts';
import { ON_ISLAND } from '../helpers/page.ts';
import { PAGE_SCREENS, settle, show, stage, WIDE } from '../helpers/screens.ts';

/** All that has to do with a new version, and the version in the settings, on the smallest phones and on a large one. What it does is in offline.spec.ts. */

test.use(ON_ISLAND);
test.describe.configure({ timeout: 240_000 });

const SCREENS = PAGE_SCREENS.filter((s) => /new version|updat|open itself|settings/.test(s.name));

for (const [width, height, inset, font] of [[568, 260, NO_INSET, ''], [568, 260, NO_INSET, WIDE], [568, 260, NOTCH, ''], [568, 260, NOTCH, WIDE], [640, 320, NOTCH, ''], [640, 320, NOTCH, WIDE], [915, 412, NOTCH, '']] as const) {
  test(`fits ${width}x${height}${inset.left ? ' with a notch' : ''}${font && ' in a wide font'}, for either hand`, async ({ page }, info) => {
    await stage(page, width, height, inset, font);
    expect(SCREENS).toHaveLength(15);
    for (const screen of SCREENS) {
      await show(page, screen);
      for (const left of [false, true]) {
        await settle(page, { left });
        const name = `${screen.name}, ${left ? 'left' : 'right'}`;
        await page.screenshot({ path: info.outputPath(`${name}.png`) });
        expect.soft(await audit(page, { inset, needs: screen.sees ? [screen.sees] : [] }), name).toEqual([]);
        // It is not where the button for a pause was, or a second tap would hit it.
        const update = page.locator('.update');
        if (await update.isVisible()) expect.soft((await update.boundingBox())!.x < width / 2, name).toBe(!left);
      }
    }
  });
}
