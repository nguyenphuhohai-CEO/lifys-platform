import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

const PASSWORD = 'supersecret';
const unique = () => `${Date.now()}-${Math.floor(Math.random() * 1e6)}`;

async function register(request, email, mode = 'amical') {
  const created = await request.post('/api/auth/register', { data: { email, password: PASSWORD, name: 'Testeur', acceptTerms: true, mode } });
  if (created.status() === 201) return (await created.json()).token ?? (await created.json()).accessToken;
  expect(created.status()).toBe(409);
  const login = await request.post('/api/auth/login', { data: { email, password: PASSWORD, mode } });
  expect(login.ok()).toBeTruthy();
  const body = await login.json();
  return body.token ?? body.accessToken;
}

async function login(page, email, site = 'Amical') {
  await page.goto(`/${site}`);
  await page.getByRole('button', { name: /already have an account|déjà un compte/i }).click();
  await page.locator('input[name="email"]').fill(email);
  await page.locator('input[name="password"]').fill(PASSWORD);
  await page.locator('form button[type="submit"]').last().click();
  await expect(page.locator('#main-content')).toBeVisible({ timeout: 15_000 });
  const welcome = page.getByRole('dialog', { name: /welcome|bienvenue/i });
  if (await welcome.waitFor({ timeout: 8_000 }).then(() => true, () => false)) {
    await welcome.getByRole('button', { name: /^(later|plus tard)$/i }).click();
    await expect(welcome).toBeHidden();
  }
}

async function openTab(page, name) {
  const direct = page.getByRole('button', { name, exact: true }).or(page.getByRole('tab', { name, exact: true })).first();
  if (!(await direct.isVisible().catch(() => false))) {
    const menu = page.getByRole('button', { name: /menu/i }).first();
    if (await menu.isVisible().catch(() => false)) await menu.click();
  }
  await direct.click();
}

async function expectAccessible(page) {
  await page.waitForLoadState('networkidle');
  const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze();
  const serious = violations.filter((item) => ['serious', 'critical'].includes(item.impact));
  expect(serious.map((item) => `${item.id}: ${item.nodes.map((n) => n.target.join(' ')).join(' ## ')}`)).toEqual([]);
}

test('événement : inscription, discussion de groupe, accessibilité', async ({ page, request }) => {
  const email = `e2e-event-${unique()}@example.com`;
  const token = await register(request, email);
  const title = `Randonnée ${unique()}`;
  const startsAt = new Date(Date.now() + 86_400_000).toISOString();
  const created = await request.post('/api/events', {
    headers: { Authorization: `Bearer ${token}` },
    data: { title, city: 'Lyon', startsAt, capacity: 5 },
  });
  expect(created.status()).toBe(201);

  await login(page, email);
  await openTab(page, /^(outings|sorties)$/i);
  await expect(page.getByRole('heading', { name: title })).toBeVisible();
  await page.getByRole('button', { name: /group chat|discussion du groupe/i }).click();
  await page.getByRole('textbox', { name: /message to the group|message au groupe/i }).fill('Bonjour à tous');
  await page.getByRole('button', { name: /^(send|envoyer)$/i }).click();
  await expect(page.locator('.event-chat-list')).toContainText('Bonjour à tous');
  await expectAccessible(page);
});

test('code promo : activation puis refus de réutilisation', async ({ page, request }) => {
  const email = `e2e-promo-${unique()}@example.com`;
  await register(request, email);
  await login(page, email);
  await openTab(page, /^(plans|offres)$/i);
  const field = page.getByLabel(/promo code|code promo/i);
  await field.fill('E2EPROMO');
  await page.getByRole('button', { name: /^(apply|appliquer)$/i }).click();
  await expect(page.getByRole('status')).toContainText(/7/);
  await field.fill('E2EPROMO');
  await page.getByRole('button', { name: /^(apply|appliquer)$/i }).click();
  await expect(page.getByRole('status')).toContainText(/already|déjà/i);
  await expectAccessible(page);
});

test('administration : profils à risque et mesures visibles pour un admin', async ({ page, request }, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop', 'compte admin partagé');
  await register(request, 'e2e-admin@example.com');
  await login(page, 'e2e-admin@example.com');
  await openTab(page, /^(moderation|modération)$/i);
  await expect(page.getByRole('heading', { name: /at-risk profiles|profils à risque/i })).toBeVisible();
  await expect(page.getByRole('heading', { name: /metrics and a\/b|mesures et tests/i })).toBeVisible();
  await expectAccessible(page);
});
