// Lighthouse CI (U7): mobile Lighthouse on the public login page and the primary screen of every role, against a
// running production build behind the CSP proxy. Budgets follow the UX targets: Performance >= 85, Accessibility >= 95
// (Lighthouse default mobile preset: simulated slow 4G + 4x CPU throttling).
// Run with `npm run audit:lighthouse` (scripts/lighthouse.mjs creates the role sessions and sets LHCI_TOKEN_*).
// The server must already be running: LHCI_BASE_URL defaults to the local CSP proxy on 3005 (CI uses 3000).
const baseUrl = (process.env.LHCI_BASE_URL || 'http://127.0.0.1:3005').replace(/\/+$/, '');
const chromePath = process.env.CHROME_PATH || process.env.CHROMIUM_PATH;

module.exports = {
  ci: {
    collect: {
      url: [`${baseUrl}/login`, `${baseUrl}/`, `${baseUrl}/use`, `${baseUrl}/attendance`, `${baseUrl}/send`],
      numberOfRuns: Number(process.env.LHCI_RUNS || (process.env.CI ? 3 : 1)),
      puppeteerScript: 'scripts/lhci-auth.cjs',
      puppeteerLaunchOptions: { args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage'] },
      ...(chromePath ? { chromePath } : {}),
    },
    assert: {
      assertions: {
        'categories:performance': ['error', { minScore: 0.85 }],
        'categories:accessibility': ['error', { minScore: 0.95 }],
      },
    },
    upload: { target: 'filesystem', outputDir: 'lighthouse-report' },
  },
};
