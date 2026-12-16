/**
 * Playwright E2E & Responsive RTL Verification Config
 * Usage (in an environment with @playwright/test & Chromium installed):
 *   npx playwright install --with-deps chromium
 *   npm run build && npm run test:e2e
 */
export default {
  testDir: './tests/e2e',
  timeout: 30_000,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['html', { open: 'never' }], ['list']] : 'list',
  use: {
    baseURL: process.env.E2E_BASE_URL || 'http://127.0.0.1:4173',
    locale: 'fa-IR',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [
    { name: 'desktop-rtl', use: { viewport: { width: 1440, height: 900 } } },
    { name: 'mobile-rtl', use: { viewport: { width: 390, height: 844 }, hasTouch: true } },
  ],
  webServer: {
    command: 'npm run preview',
    url: 'http://127.0.0.1:4173',
    reuseExistingServer: !process.env.CI,
    timeout: 60_000,
  },
};
