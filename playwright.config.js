import { defineConfig, devices } from '@playwright/test';

const port = 4400;

export default defineConfig({
  testDir: 'e2e',
  timeout: 30_000,
  retries: process.env.CI ? 1 : 0,
  use: { baseURL: `http://localhost:${port}` },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'] } },
    { name: 'mobile', use: { ...devices['Pixel 7'] } },
  ],
  webServer: {
    command: 'node server/index.js',
    url: `http://localhost:${port}/healthz`,
    reuseExistingServer: !process.env.CI,
    env: {
      PORT: String(port),
      NODE_ENV: 'development',
      DATABASE_FILE: 'data/e2e.sqlite',
      UPLOAD_DIR: 'data/e2e-uploads',
      ADMIN_EMAILS: 'e2e-admin@example.com',
      PROMO_CODES: 'E2EPROMO:7',
    },
  },
});
