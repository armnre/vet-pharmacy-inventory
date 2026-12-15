import { defineConfig, devices } from '@playwright/test';

// E2E runs against a running standalone server: BASE_URL (default http://127.0.0.1:3000).
export default defineConfig({
  testDir: 'e2e',
  timeout: 30_000,
  retries: process.env.CI ? 1 : 0,
  use: { baseURL: process.env.BASE_URL || 'http://127.0.0.1:3000', locale: 'fa-IR', trace: 'retain-on-failure' },
  projects: [{ name: 'mobile', use: { ...devices['Pixel 7'] } }],
});
