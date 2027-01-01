import { defineConfig, devices } from '@playwright/test';

// E2E runs against a running standalone server: BASE_URL (default http://127.0.0.1:3000).
// CHROMIUM_PATH lets a locally supplied Chromium (e.g. tools/e2e-browser) be used when
// `npx playwright install` cannot reach its CDN; it is unset in CI.
const localChromium = process.env.CHROMIUM_PATH;

export default defineConfig({
  testDir: 'e2e',
  timeout: 120_000, // login may wait out the demo-SMS rate limit (3 requests/minute)
  retries: process.env.CI ? 1 : 0,
  // CI writes an HTML report (playwright-report/) so the workflow can upload it as an artifact on failure.
  reporter: process.env.CI ? [['dot'], ['html', { open: 'never' }]] : 'line',
  // one at a time: several specs change global settings (geofence) and share one database
  workers: 1,
  use: {
    baseURL: process.env.BASE_URL || 'http://127.0.0.1:3000',
    locale: 'fa-IR',
    trace: 'retain-on-failure',
    ...(localChromium
      ? { launchOptions: { executablePath: localChromium, args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage'] } }
      : {}),
  },
  projects: [
    { name: 'mobile', use: { ...devices['Pixel 7'] } },
    // a real desktop profile (not an enlarged phone): desktop UA, no touch, mouse hover
    { name: 'desktop', use: { ...devices['Desktop Chrome'], viewport: { width: 1366, height: 900 } }, testIgnore: /smoke|geofence/ },
  ],
});
