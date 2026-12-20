import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

test('inscription par l’API, connexion par l’interface, écran principal accessible', async ({ page, request }) => {
  const email = `e2e-${Date.now()}-${Math.floor(Math.random() * 1e6)}@example.com`;
  const created = await request.post('/api/auth/register', {
    data: { email, password: 'supersecret', name: 'Testeur', acceptTerms: true, mode: 'amical' },
  });
  expect(created.status()).toBe(201);

  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto('/Amical');
  await page.getByRole('button', { name: /already have an account|déjà un compte/i }).click();
  await page.locator('input[name="email"]').fill(email);
  await page.locator('input[name="password"]').fill('supersecret');
  await page.locator('form button[type="submit"]').last().click();
  await expect(page.locator('#main-content')).toBeVisible({ timeout: 15_000 });
  await page.waitForLoadState('networkidle');

  const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze();
  const serious = violations.filter((item) => ['serious', 'critical'].includes(item.impact));
  expect(serious.map((item) => `${item.id}: ${item.nodes.map((n) => n.target.join(' ') + ' ' + (n.any[0]?.message ?? '')).join(' ## ')}`)).toEqual([]);
  expect(errors).toEqual([]);
});

