import { defineConfig } from '@playwright/test';

// End-to-end tests run against the production build in headless Chrome.
// Set E2E_BASE_URL to test a server that's already running instead.
const port = Number(process.env.E2E_PORT ?? 5839);
const baseURL = process.env.E2E_BASE_URL ?? `http://127.0.0.1:${port}`;

export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 120_000,
  expect: { timeout: 20_000 },
  workers: 2,
  reporter: [['list']],
  use: {
    baseURL,
    headless: true,
    channel: 'chrome',
    viewport: { width: 1440, height: 900 },
    acceptDownloads: true
  },
  webServer: process.env.E2E_BASE_URL
    ? undefined
    : {
        command: `pnpm build && pnpm exec vite preview --port ${port} --strictPort --host 127.0.0.1`,
        url: baseURL,
        reuseExistingServer: true,
        timeout: 600_000
      }
});
