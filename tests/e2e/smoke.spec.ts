import { expect, test } from '@playwright/test';

test('the page loads without errors', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Still Transmitting' })).toBeVisible();
  expect(errors).toEqual([]);
});
