import { defineConfig, devices } from '@playwright/test';

const apiMode = process.env.PLAYWRIGHT_API === '1' || process.env.PLAYWRIGHT_PARTNER_API === '1';
const serverScript = process.env.PLAYWRIGHT_PREVIEW === '1' ? 'preview' : apiMode ? 'dev:api' : 'dev';
const apiTests = ['**/partner-api.spec.ts', '**/guest-api.spec.ts', '**/catalog-api.spec.ts'];

export default defineConfig({
  testMatch: apiMode ? apiTests : undefined,
  testIgnore: apiMode ? undefined : apiTests,
  use: { baseURL: 'http://127.0.0.1:4173' },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'] } },
    { name: 'tablet', use: { ...devices['Desktop Chrome'], viewport: { width: 1180, height: 820 }, hasTouch: true, isMobile: true } },
    { name: 'mobile', use: { ...devices['Pixel 7'] } },
  ],
  webServer: {
    command: `npm run ${serverScript} -- --host 127.0.0.1 --port 4173 --strictPort`,
    url: 'http://127.0.0.1:4173',
  },
});
