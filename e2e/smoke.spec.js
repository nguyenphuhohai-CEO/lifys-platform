import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

const PAGES = ['/', '/rencontres/paris', '/cgu', '/confidentialite'];

for (const path of PAGES) {
  test(`${path} se charge sans erreur JavaScript`, async ({ page }) => {
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    const response = await page.goto(path);
    expect(response?.status()).toBe(200);
    await expect(page.locator('body')).not.toBeEmpty();
    expect(errors).toEqual([]);
  });

  test(`${path} n'a pas de violation d'accessibilité grave`, async ({ page }) => {
    await page.goto(path);
    await page.waitForLoadState('networkidle');
    const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze();
    const serious = violations.filter((item) => ['serious', 'critical'].includes(item.impact));
    expect(serious.map((item) => `${item.id}: ${item.nodes.length}`)).toEqual([]);
  });
}
